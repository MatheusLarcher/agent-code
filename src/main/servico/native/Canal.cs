using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;

namespace AgentCode.Vigia;

/// <summary>
/// O canal do app com o vigia: `\\.\pipe\&lt;nome do serviço&gt;` (AgentCodeVigia no Agent Code),
/// aberto só para o SYSTEM, os administradores e a conta configurada. Uma linha JSON de
/// ida, uma de volta (windows.ts › pedirAoVigia). Pedidos: estado, senha, desligar e, no
/// suporte, elevado e trocar. O pedido chega com `clientePid` posto AQUI (nunca o do cliente).
/// </summary>
internal sealed class Canal(string nome, Func<JsonObject, JsonObject> atender)
{
    private const int LinhaMax = 8 * 1024;

    internal static PipeSecurity Seguranca(string usuarioSid)
    {
        var s = new PipeSecurity();
        s.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        s.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        s.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(usuarioSid), PipeAccessRights.ReadWrite | PipeAccessRights.Synchronize, AccessControlType.Allow));
        return s;
    }

    /// <summary>
    /// Sempre há uma instância esperando: a próxima nasce antes de a atual ser descartada,
    /// então o nome nunca fica livre (outro processo não toma) e o cliente que chega durante
    /// um atendimento espera na fila em vez de dar "não encontrado". Instância com erro vai
    /// para o lixo — reaproveitar uma instância quebrada a deixa presa em "fechando".
    /// </summary>
    internal async Task Rodar(string usuarioSid, CancellationToken ct)
    {
        var seguranca = Seguranca(usuarioSid);
        NamedPipeServerStream Criar(bool primeira) => NamedPipeServerStreamAcl.Create(nome, PipeDirection.InOut, 2, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous | (primeira ? PipeOptions.FirstPipeInstance : 0), LinhaMax, LinhaMax, seguranca);
        var atual = Criar(primeira: true);
        try
        {
            while (!ct.IsCancellationRequested)
            {
                NamedPipeServerStream? proxima = null;
                try
                {
                    await atual.WaitForConnectionAsync(ct);
                    proxima = Criar(primeira: false);
                    await Atender(atual, ct);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception erro)
                {
                    Log.Escrever($"canal: conexão perdida ({erro.Message})");
                    await Task.Delay(200, CancellationToken.None); // erro em série não vira laço quente
                }
                var velha = atual;
                while (proxima is null)
                {
                    try { proxima = Criar(primeira: false); }
                    catch (Exception erro) when (!ct.IsCancellationRequested)
                    {
                        Log.Escrever($"canal: não deu para abrir o pipe ({erro.Message})");
                        await Task.Delay(1000, CancellationToken.None);
                    }
                }
                atual = proxima;
                velha.Dispose();
            }
        }
        finally
        {
            atual.Dispose();
        }
    }

    private async Task Atender(NamedPipeServerStream pipe, CancellationToken ct)
    {
        using var prazo = CancellationTokenSource.CreateLinkedTokenSource(ct);
        prazo.CancelAfter(TimeSpan.FromSeconds(10));
        var linha = await LerLinha(pipe, prazo.Token);
        JsonObject resposta;
        try
        {
            var pedido = linha is null ? null : JsonNode.Parse(linha) as JsonObject;
            if (pedido is not null)
                pedido["clientePid"] = Nativo.GetNamedPipeClientProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out var pid) ? pid : -1;
            resposta = pedido is null ? Falha("pedido-invalido") : atender(pedido);
        }
        catch (Exception erro)
        {
            Log.Escrever($"canal: {erro.GetType().Name}: {erro.Message}");
            resposta = Falha("erro", erro.Message);
        }
        var bytes = Encoding.UTF8.GetBytes(resposta.ToJsonString() + "\n");
        await pipe.WriteAsync(bytes, prazo.Token);
        // Desconectar descarta o que o cliente ainda não leu: espera ele fechar (com prazo).
        await EsperarCliente(pipe, prazo.Token);
    }

    private static async Task EsperarCliente(Stream stream, CancellationToken ct)
    {
        var resto = new byte[256];
        try
        {
            while (await stream.ReadAsync(resto, ct) > 0) { }
        }
        catch (OperationCanceledException)
        {
            // Cliente que não fecha: o prazo da conexão encerra.
        }
        catch (IOException)
        {
            // Cliente já fechou.
        }
    }

    internal static JsonObject Falha(string codigo, string? mensagem = null) =>
        new() { ["ok"] = false, ["codigo"] = codigo, ["mensagem"] = mensagem };

    private static async Task<string?> LerLinha(Stream stream, CancellationToken ct)
    {
        var buffer = new byte[LinhaMax];
        try
        {
            var total = 0;
            while (total < buffer.Length)
            {
                var lidos = await stream.ReadAsync(buffer.AsMemory(total, buffer.Length - total), ct);
                if (lidos == 0) return null;
                var fim = Array.IndexOf(buffer, (byte)'\n', total, lidos);
                total += lidos;
                if (fim >= 0) return Encoding.UTF8.GetString(buffer, 0, fim);
            }
            return null;
        }
        finally
        {
            Array.Clear(buffer); // o pedido "senha" passa por aqui
        }
    }
}
