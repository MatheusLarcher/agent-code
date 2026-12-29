using System.Collections.Concurrent;
using System.IO;
using System.Net.WebSockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace AgentCode.Suporte;

/// <summary>Uma requisição HTTP do técnico, descida pelo relay em frames.</summary>
internal sealed class PedidoHttp
{
    internal required long Rid { get; init; }
    internal required string Metodo { get; init; }
    internal required string Url { get; init; }
    internal required Dictionary<string, string> Cabecalhos { get; init; }
    internal required RespostaHttp Resposta { get; init; }
    internal MemoryStream Corpo { get; } = new();
    internal CancellationTokenSource Cancelar { get; } = new();
}

/// <summary>A resposta sobe pelos frames <c>head</c>/<c>data</c>/<c>end</c> do relay.</summary>
internal sealed class RespostaHttp(Func<object, Task> enviar, long rid)
{
    private const int Pedaco = 192 * 1024;
    private int fim;
    internal bool CabecalhoEnviado { get; private set; }

    internal Task CabecalhoAsync(int status, Dictionary<string, string>? cabecalhos = null)
    {
        if (CabecalhoEnviado) return Task.CompletedTask;
        CabecalhoEnviado = true;
        return enviar(new { type = "head", rid, status, headers = cabecalhos ?? new Dictionary<string, string>() });
    }

    internal async Task DadosAsync(ReadOnlyMemory<byte> dados)
    {
        for (var inicio = 0; inicio < dados.Length; inicio += Pedaco)
        {
            var parte = dados.Slice(inicio, Math.Min(Pedaco, dados.Length - inicio));
            await enviar(new { type = "data", rid, b64 = Convert.ToBase64String(parte.Span) });
        }
    }

    internal Task FimAsync()
        => Interlocked.Exchange(ref fim, 1) == 0 ? enviar(new { type = "end", rid }) : Task.CompletedTask;

    internal async Task JsonAsync(int status, object corpo, Dictionary<string, string>? extras = null)
    {
        var cabecalhos = new Dictionary<string, string> { ["content-type"] = "application/json; charset=utf-8", ["cache-control"] = "no-store" };
        foreach (var (nome, valor) in extras ?? []) cabecalhos[nome] = valor;
        await CabecalhoAsync(status, cabecalhos);
        await DadosAsync(JsonSerializer.SerializeToUtf8Bytes(corpo));
        await FimAsync();
    }
}

/// <summary>
/// Liga o exe ao relay por um WebSocket DE SAÍDA (o exe nunca abre porta). Anuncia o
/// código, entrega os pedidos de acesso à janela, remonta as requisições HTTP que
/// descem em frames e devolve as respostas. Reconecta sozinho, sempre com o código fixo
/// deste computador (<see cref="Estado"/>), e com a sessão aberta quando havia uma.
/// </summary>
internal sealed class Elo(Sessao sessao, Estado estado, Func<PedidoHttp, Task> atender)
{
    private const int MaximoMensagem = 64 * 1024 * 1024;
    /// <summary>
    /// "Código em uso" logo depois de uma queda costuma ser a conexão antiga deste mesmo exe,
    /// que o relay só larga em até ~95 s: insiste no mesmo código, sem prazo. O código só
    /// muda pelo botão "Trocar código", com a confirmação do cliente.
    /// </summary>
    private const int InsistirCodigoMs = 15_000;
    private const int SubstituidoMs = 60_000;
    private static readonly JsonSerializerOptions Json = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    private readonly SemaphoreSlim envio = new(1, 1);
    private readonly ConcurrentDictionary<long, PedidoHttp> pedidos = new();
    private ClientWebSocket? ws;
    private long ultimoSinal;
    private int espera = 1000;
    private int codigoOcupado;
    private volatile bool encerrando;
    /// <summary>Esta conexão pediu a volta da sessão que estava aberta quando a anterior caiu.</summary>
    private bool voltando;

    /// <summary>Preenchido quando o exe foi reaberto como administrador (<c>--retomar</c>).</summary>
    internal EstadoRetomada? Retomada { get; set; }
    /// <summary>Resultado da retomada: o relay aceitou reassumir a sessão?</summary>
    internal event Action<bool>? RetomadaConcluida;
    /// <summary>O relay disse que este exe é antigo demais ("atualize").</summary>
    internal event Action? PedidoAtualizar;

    internal static string Versao => Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";

    internal bool Conectado => ws?.State == WebSocketState.Open;

    /// <summary>Botão "Trocar código": grava outro código e reconecta já com ele.</summary>
    internal void TrocarCodigo()
    {
        estado.TrocarCodigo();
        sessao.UsarCodigo(estado.Codigo);
        try { ws?.Abort(); } catch { /* já caiu */ }
    }

    internal async Task RodarAsync(CancellationToken ct)
    {
        sessao.RecursoMudou += (recurso, estado) =>
            _ = EnviarAsync(new { type = "evento", evento = "recurso", recurso, estado = estado.ToString().ToLowerInvariant() });
        sessao.Acabou += LargarChamadas;

        while (!ct.IsCancellationRequested && !encerrando)
        {
            // Exe velho demais: fica no aviso "Baixar" até o cliente fechar.
            if (sessao.Fase == Fase.Atualizar) await Task.Delay(Timeout.Infinite, ct).ContinueWith((_) => { });
            if (ct.IsCancellationRequested) break;
            var pausa = espera;
            try { pausa = await ConexaoAsync(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            // Em sessão insiste mais: o relay segura as chamadas do técnico por 30 s à espera deste exe.
            catch { espera = Math.Min(espera * 2, sessao.Fase == Fase.Ativa ? 8_000 : 30_000); }
            Caiu();
            if (encerrando) break;
            if (sessao.Fase == Fase.Conectando && pausa > 3000 && codigoOcupado == 0) sessao.DefinirFase(Fase.Indisponivel);
            try { await Task.Delay(pausa, ct); } catch (OperationCanceledException) { break; }
        }
    }

    /// <summary>Uma conexão inteira. Devolve quanto esperar antes da próxima.</summary>
    private async Task<int> ConexaoAsync(CancellationToken ct)
    {
        using var socket = new ClientWebSocket();
        socket.Options.KeepAliveInterval = TimeSpan.FromMilliseconds(Contrato.BatimentoMs);
        sessao.UsarCodigo(estado.Codigo);
        using (var prazo = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            prazo.CancelAfter(15_000);
            await socket.ConnectAsync(Contrato.RelayUrl(), prazo.Token);
        }
        ws = socket;
        ultimoSinal = Environment.TickCount64;
        var retomada = Retomada ?? sessao.ParaRetomada();
        voltando = Retomada is null && retomada is not null;
        using var vida = CancellationTokenSource.CreateLinkedTokenSource(ct);
        try
        {
            await EnviarAsync(new
            {
                type = "hello",
                v = Contrato.Protocolo,
                codigo = sessao.Codigo, // v2: vai também na retomada (o relay mantém o mesmo)
                dono = estado.Dono, // o relay troca a conexão velha deste PC pela nova, sem recusar o código
                retoma = true, // a queda da conexão não acaba a sessão: o relay espera a volta deste exe
                retomar = retomada is null ? null : new { sessao = retomada.Sessao, segredo = retomada.Segredo, reconexao = voltando },
                pc = Environment.MachineName,
                sistema = "windows",
                versaoSistema = Environment.OSVersion.Version.ToString(),
                versao = Versao,
                capacidades = Sessao.Disponiveis,
                admin = sessao.Admin,
                confiaEm = ListaConfiaEm()
            });
            _ = BatimentoAsync(socket, vida.Token);
            while (await ReceberAsync(socket, vida.Token) is { } texto)
            {
                ultimoSinal = Environment.TickCount64;
                JsonNode? frame;
                try { frame = JsonNode.Parse(texto); } catch { continue; }
                if (frame is JsonObject objeto && Tratar(objeto) is { } pausa) return pausa;
            }
            return espera;
        }
        finally
        {
            vida.Cancel();
            ws = null;
            try { socket.Abort(); } catch { /* já fechado */ }
        }
    }

    /// <summary>Trata um frame. Devolve um tempo de espera quando a conexão deve acabar.</summary>
    private int? Tratar(JsonObject frame)
    {
        var tipo = Texto(frame, "type");
        switch (tipo)
        {
            case "ready":
                espera = 1000;
                codigoOcupado = 0;
                if (Retomada is not null)
                {
                    Retomada = null; // daqui em diante é um exe como outro qualquer, só que elevado
                    RetomadaConcluida?.Invoke(true);
                }
                else if (sessao.Fase != Fase.Ativa) sessao.DefinirFase(Fase.Aguardando);
                sessao.MarcarQueda(false);
                return null;
            case "negado":
                if (Retomada is not null) { RetomadaConcluida?.Invoke(false); return 0; }
                if (voltando)
                {
                    // O relay já não tem a sessão (o técnico encerrou, ou passou do prazo): volta ao código.
                    sessao.Encerrar("A sessão terminou enquanto a conexão estava caída");
                    return 0;
                }
                switch (Texto(frame, "motivo"))
                {
                    case "codigo": return CodigoOcupado();
                    case "substituido": return CodigoDeOutroPc();
                    case "ocioso": return 0; // relay v1: reconecta com o mesmo código
                    default: sessao.DefinirFase(Fase.Indisponivel); return 30_000;
                }
            case "atualize":
                sessao.DefinirFase(Fase.Atualizar);
                PedidoAtualizar?.Invoke(); // no segundo plano, tenta trocar de versão na hora
                return 0;
            case "pedido":
                _ = ResponderPedidoAsync(Texto(frame, "id"), Limpar(Texto(frame, "tecnico"), 40), Limpar(Texto(frame, "pcTecnico"), 64), LerCredencial(frame));
                return null;
            case "cancelado":
                sessao.FecharPedido(Texto(frame, "id"));
                return null;
            case "retomar":
                if (Texto(frame, "sessao") is { Length: > 0 } id && Texto(frame, "segredo") is { Length: > 0 } segredo)
                    sessao.GuardarRetomada(id, segredo);
                return null;
            case "encerrar":
                // v2: a conexão fica e o mesmo código volta a aguardar.
                sessao.Encerrar("O técnico encerrou a sessão", aindaConectado: true);
                return null;
            case "open": Abrir(frame); return null;
            case "data": Dados(frame); return null;
            case "end":
                if (pedidos.TryRemove(Rid(frame), out var pronto)) _ = Task.Run(() => AtenderSeguro(pronto));
                return null;
            case "abort":
                if (pedidos.TryRemove(Rid(frame), out var largado)) largado.Cancelar.Cancel();
                else if (emCurso.TryGetValue(Rid(frame), out var rodando)) rodando.Cancelar.Cancel();
                return null;
            default:
                return null;
        }
    }

    private readonly ConcurrentDictionary<long, PedidoHttp> emCurso = new();

    /// <summary>PC em quem o cliente confia entrou sem perguntar: a janela mostra o aviso de canto.</summary>
    internal event Action<Confianca>? EntrouSemPerguntar;

    private async Task ResponderPedidoAsync(string id, string tecnico, string pcTecnico, Credencial? credencial)
    {
        if (id.Length == 0 || tecnico.Length == 0) return;
        if (EntrarSeConfia(tecnico, credencial) is { } entrou)
        {
            await EnviarAsync(new { type = "aceite", id, ok = true, token = entrou.Token });
            EntrouSemPerguntar?.Invoke(entrou.Confia);
            return;
        }
        var clique = sessao.PedirAcesso(id, tecnico, pcTecnico, credencial);
        var primeiro = await Task.WhenAny(clique, Task.Delay(Contrato.PedidoAcessoMs));
        if (primeiro != clique) sessao.FecharPedido(id); // sem resposta no prazo = recusado
        if (await clique) await EnviarAsync(new { type = "aceite", id, ok = true, token = sessao.Ativar() });
        else await EnviarAsync(new { type = "aceite", id, ok = false });
    }

    private void Abrir(JsonObject frame)
    {
        var rid = Rid(frame);
        var cabecalhos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (frame["headers"] is JsonObject brutos)
        {
            foreach (var (nome, valor) in brutos)
            {
                if (valor is JsonValue simples && simples.TryGetValue<string>(out var texto)) cabecalhos[nome] = texto;
                else if (valor is JsonArray lista) cabecalhos[nome] = string.Join(", ", lista.Select((item) => item?.ToString() ?? ""));
            }
        }
        pedidos[rid] = new PedidoHttp
        {
            Rid = rid,
            Metodo = Texto(frame, "method").ToUpperInvariant(),
            Url = Texto(frame, "url"),
            Cabecalhos = cabecalhos,
            Resposta = new RespostaHttp(EnviarAsync, rid)
        };
    }

    private void Dados(JsonObject frame)
    {
        var rid = Rid(frame);
        if (!pedidos.TryGetValue(rid, out var pedido)) return;
        byte[] pedaco;
        try { pedaco = Convert.FromBase64String(Texto(frame, "b64")); } catch { return; }
        if (pedido.Corpo.Length + pedaco.Length > Contrato.ChamadaBytes)
        {
            pedidos.TryRemove(rid, out _);
            _ = pedido.Resposta.JsonAsync(413, new { erro = "chamada grande demais" });
            return;
        }
        pedido.Corpo.Write(pedaco);
    }

    private async Task AtenderSeguro(PedidoHttp pedido)
    {
        emCurso[pedido.Rid] = pedido;
        try
        {
            pedido.Corpo.Position = 0;
            await atender(pedido);
        }
        catch
        {
            try
            {
                if (!pedido.Resposta.CabecalhoEnviado) await pedido.Resposta.JsonAsync(500, new { erro = "falha ao atender a chamada" });
                else await pedido.Resposta.FimAsync();
            }
            catch { /* conexão caiu */ }
        }
        finally { emCurso.TryRemove(pedido.Rid, out _); }
    }

    private async Task BatimentoAsync(ClientWebSocket socket, CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                await Task.Delay(Contrato.BatimentoMs, ct);
                var agora = Environment.TickCount64;
                if (agora - ultimoSinal > Contrato.MortoMs) { socket.Abort(); return; }
                await EnviarAsync(new { type = "ping" });
            }
        }
        catch { /* conexão acabou */ }
    }

    private static async Task<string?> ReceberAsync(ClientWebSocket socket, CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        using var mensagem = new MemoryStream();
        while (true)
        {
            var lido = await socket.ReceiveAsync(buffer.AsMemory(), ct);
            if (lido.MessageType == WebSocketMessageType.Close) return null;
            mensagem.Write(buffer, 0, lido.Count);
            if (mensagem.Length > MaximoMensagem) return null;
            if (lido.EndOfMessage) return Encoding.UTF8.GetString(mensagem.GetBuffer(), 0, (int)mensagem.Length);
        }
    }

    internal async Task EnviarAsync(object frame)
    {
        var socket = ws;
        if (socket is null || socket.State != WebSocketState.Open) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(frame, Json);
        await envio.WaitAsync();
        try
        {
            if (socket.State == WebSocketState.Open)
                await socket.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch { /* conexão caiu: o laço de leitura percebe */ }
        finally { envio.Release(); }
    }

    /// <summary>A conexão acabou: as chamadas em curso acabam junto; a sessão aceita espera a próxima conexão.</summary>
    private void Caiu()
    {
        LargarChamadas();
        if (encerrando) return;
        if (sessao.ParaRetomada() is not null)
        {
            sessao.FecharPedido(); // a pergunta aberta era de uma chamada que acabou de cair
            sessao.MarcarQueda(true);
            return;
        }
        if (sessao.Fase is Fase.Ativa or Fase.PedidoAcesso or Fase.Aguardando) sessao.Encerrar("A conexão caiu");
    }

    /// <summary>Fim da sessão ou da conexão: nenhuma chamada do técnico segue rodando.</summary>
    private void LargarChamadas()
    {
        foreach (var pedido in pedidos.Values) pedido.Cancelar.Cancel();
        pedidos.Clear();
        foreach (var pedido in emCurso.Values) pedido.Cancelar.Cancel();
    }

    /// <summary>Código recusado por estar em uso: insiste no mesmo, para sempre (nunca troca sozinho).</summary>
    private int CodigoOcupado()
    {
        if (++codigoOcupado == 1) sessao.Registrar("O código deste computador está em uso; tentando de novo");
        return InsistirCodigoMs;
    }

    /// <summary>
    /// Outro exe com o mesmo código E o mesmo segredo deste tomou o lugar desta conexão viva:
    /// só acontece com uma cópia deste PC (máquina clonada). Não troca o código: avisa e
    /// tenta de novo mais devagar; quem resolve é o cliente, com "Trocar código".
    /// </summary>
    private int CodigoDeOutroPc()
    {
        codigoOcupado = 0;
        sessao.Registrar("Outro computador está usando o mesmo código; use \"Trocar código\" em um deles");
        return SubstituidoMs;
    }

    /// <summary>
    /// O PC do pedido é confiável e o hash do segredo bate: a sessão nasce sem pergunta.
    /// Segredo errado ou desconhecido devolve nulo e o pedido segue para a pergunta normal.
    /// </summary>
    internal (string Token, Confianca Confia)? EntrarSeConfia(string tecnico, Credencial? credencial)
    {
        if (credencial is null || estado.Confere(credencial.Id, credencial.Hash) is not { } confia) return null;
        if (sessao.EntrarSemPerguntar(tecnico, confia.PcTecnico, credencial, confia.Recursos) is not { } token) return null;
        estado.Acessou(confia.Id, DateTime.Now);
        return (token, confia);
    }

    /// <summary>A lista que o relay usa na presença: id e hash de cada PC confiável.</summary>
    private object[] ListaConfiaEm() => [.. estado.Confiancas.Select((c) => new { id = c.Id, hash = c.Hash })];

    /// <summary>As confianças mudaram: o relay passa a usar a lista nova.</summary>
    internal Task EnviarConfiaEmAsync() => EnviarAsync(new { type = "confiaEm", confiaEm = ListaConfiaEm() });

    /// <summary>Avisa o técnico da sessão (o relay só repassa com a sessão viva).</summary>
    internal Task AvisarConfiancaAsync(string estadoDaConfianca, string[] recursos, string pc)
        => EnviarAsync(new { type = "evento", evento = "confianca", confianca = new { estado = estadoDaConfianca, recursos, pc } });

    private static Credencial? LerCredencial(JsonObject frame)
        => frame["credencial"] is JsonObject c && Texto(c, "id") is var id && Texto(c, "hash") is var hash && Estado.CredencialValida(id, hash)
            ? new Credencial(id, hash)
            : null;

    /// <summary>O cliente encerrou só a sessão: avisa o relay, que mantém o código aguardando.</summary>
    internal Task EncerrarSessaoAsync() => EnviarAsync(new { type = "encerrar", motivo = "cliente" });

    /// <summary>O cliente encerrou: avisa o relay e fecha. Depois disso o processo sai.</summary>
    internal async Task EncerrarAsync()
    {
        encerrando = true;
        var socket = ws;
        if (socket is null) return;
        await EnviarAsync(new { type = "encerrar", motivo = "cliente" });
        try
        {
            using var prazo = new CancellationTokenSource(1500);
            await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "encerrado", prazo.Token);
        }
        catch { /* já caiu */ }
    }

    /// <summary>Exe comum saindo depois de entregar a sessão ao exe elevado: sem avisar "encerrar".</summary>
    internal void SairSemEncerrar()
    {
        encerrando = true;
        try { ws?.Abort(); } catch { /* ignore */ }
    }

    private static string Texto(JsonObject frame, string nome)
        => frame[nome] is JsonValue valor ? valor.ToString() : "";

    private static long Rid(JsonObject frame)
        => frame["rid"] is JsonValue valor && valor.TryGetValue<long>(out var rid) ? rid : -1;

    private static string Limpar(string texto, int maximo)
    {
        var limpo = new string(texto.Where((c) => !char.IsControl(c)).ToArray()).Trim();
        return limpo.Length > maximo ? limpo[..maximo] : limpo;
    }
}
