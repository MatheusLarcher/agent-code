using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace AgentCode.Suporte;

/// <summary>
/// Atualização automática: baixa SOMENTE de <see cref="Contrato.DownloadUrl"/> por HTTPS (nunca
/// de endereço vindo da rede), só sem sessão e sem pedido aberto; confere tamanho, produto,
/// versão maior e o autoteste da versão nova. No segundo plano pede ao vigia a troca (ele
/// confere de novo a cópia, já na pasta protegida); aberto à mão, troca o próprio arquivo e
/// reabre. Falhou: fica nesta versão e tenta de novo em 6 h. O relay mandando "atualize" e o
/// fim de uma sessão tentam na hora.
/// </summary>
internal sealed class Atualizacao(Sessao sessao, Action sair)
{
    internal static readonly TimeSpan Intervalo = TimeSpan.FromHours(6);
    private static readonly TimeSpan Primeira = TimeSpan.FromMinutes(5);
    /// <summary>Aberto à mão é a hora do atendimento: confere logo, antes de o técnico chegar.</summary>
    private static readonly TimeSpan PrimeiraAMao = TimeSpan.FromSeconds(5);
    private const string Antigo = ".antigo";
    private static readonly TimeSpan PrazoDoAutoTeste = TimeSpan.FromMinutes(5);
    internal const long Minimo = 1L << 20, Maximo = 200L << 20;
    private readonly SemaphoreSlim uma = new(1, 1);

    internal void Iniciar(CancellationToken ct) => _ = Task.Run(async () =>
    {
        try
        {
            await Task.Delay(Servico.NoServico ? Primeira : PrimeiraAMao, ct);
            try { File.Delete(Environment.ProcessPath + Antigo); } catch { /* sobra da troca anterior: some na próxima */ }
            while (!ct.IsCancellationRequested)
            {
                await TentarAsync(ct);
                await Task.Delay(Intervalo, ct);
            }
        }
        catch (OperationCanceledException) { /* o programa está fechando */ }
    });

    /// <summary>Sem técnico na sessão nem pergunta na tela.</summary>
    internal bool PodeAgora() => sessao.Fase is not (Fase.Ativa or Fase.PedidoAcesso) && !sessao.PedidoAberto;

    internal async Task<bool> TentarAsync(CancellationToken ct)
    {
        if (!PodeAgora() || !await uma.WaitAsync(0, ct)) return false;
        var pasta = Path.Combine(Path.GetTempPath(), "AgentCodeSuporte-atualizacao");
        try
        {
            if (await MesmoTamanhoAsync(ct)) return false;
            Directory.CreateDirectory(pasta);
            var arquivo = Path.Combine(pasta, Servico.NomeDoExe);
            await BaixarAsync(arquivo, ct);
            var motivo = Conferir(arquivo, Environment.ProcessPath!) ?? await AutoTesteAsync(arquivo, ct);
            if (motivo is not null)
            {
                if (motivo != "versao") sessao.Registrar($"A versão nova do suporte não passou na conferência ({motivo}); esta continua");
                return false;
            }
            if (!PodeAgora()) return false; // um técnico chegou durante o download: fica para a próxima
            if (Servico.NoServico)
            {
                string sha;
                using (var f = File.OpenRead(arquivo)) sha = Convert.ToHexString(SHA256.HashData(f));
                var r = await Servico.PedirAsync(new JsonObject { ["acao"] = "trocar", ["arquivo"] = arquivo, ["sha256"] = sha }, 60_000);
                if (!Servico.Ok(r))
                {
                    sessao.Registrar($"O segundo plano recusou a versão nova ({r?["mensagem"]?.GetValue<string>() ?? "sem resposta"}); esta continua");
                    return false;
                }
            }
            else
            {
                // Aberto à mão não há vigia: troca o próprio arquivo e abre o novo, que espera este sair.
                var atual = Environment.ProcessPath!;
                Trocar(arquivo, atual);
                Process.Start(new ProcessStartInfo(atual, Servico.ArgumentoContinuar) { UseShellExecute = false })?.Dispose();
            }
            sessao.Registrar("Versão nova do suporte instalada; o programa reabre sozinho");
            sair();
            return true;
        }
        catch (Exception erro) when (erro is not OperationCanceledException)
        {
            return false; // sem internet ou GitHub fora: tenta de novo em 6 h
        }
        finally
        {
            try { Directory.Delete(pasta, true); } catch { /* a temporária limpa depois */ }
            uma.Release();
        }
    }

    /// <summary>O publicado tem o tamanho deste exe: é o mesmo arquivo, nem baixa. Sem resposta clara, baixa e confere.</summary>
    // shortcut: versão nova com exatamente o mesmo tamanho só entra na publicação seguinte; se acontecer, guardar o ETag.
    private static async Task<bool> MesmoTamanhoAsync(CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        using var pedido = new HttpRequestMessage(HttpMethod.Head, Contrato.DownloadUrl);
        using var resposta = await http.SendAsync(pedido, ct);
        return resposta.IsSuccessStatusCode && resposta.Content.Headers.ContentLength == new FileInfo(Environment.ProcessPath!).Length;
    }

    /// <summary>O exe em uso pode ser renomeado: vira <c>.antigo</c> (apagado na próxima abertura) e o novo entra no lugar.</summary>
    internal static void Trocar(string novo, string atual)
    {
        File.Move(atual, atual + Antigo, true);
        try { File.Move(novo, atual); }
        catch
        {
            File.Move(atual + Antigo, atual); // desfaz a meia troca
            throw;
        }
    }

    /// <summary>Baixa o exe do endereço fixo, recusando qualquer passo fora do HTTPS e arquivo grande demais.</summary>
    private static async Task BaixarAsync(string destino, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        using var resposta = await http.GetAsync(Contrato.DownloadUrl, HttpCompletionOption.ResponseHeadersRead, ct);
        resposta.EnsureSuccessStatusCode();
        if (resposta.RequestMessage?.RequestUri?.Scheme != Uri.UriSchemeHttps) throw new InvalidOperationException("download fora do HTTPS");
        if (resposta.Content.Headers.ContentLength > Maximo) throw new InvalidDataException("arquivo grande demais");
        await using var entrada = await resposta.Content.ReadAsStreamAsync(ct);
        await using var saida = File.Create(destino);
        var buffer = new byte[81920];
        long total = 0;
        int lidos;
        while ((lidos = await entrada.ReadAsync(buffer, ct)) > 0)
        {
            total += lidos;
            if (total > Maximo) throw new InvalidDataException("arquivo grande demais");
            await saida.WriteAsync(buffer.AsMemory(0, lidos), ct);
        }
    }

    /// <summary>Tamanho, mesmo produto e versão de arquivo maior que a deste exe. null = pode seguir.</summary>
    internal static string? Conferir(string arquivo, string atual)
    {
        var tamanho = new FileInfo(arquivo).Length;
        if (tamanho is < Minimo or > Maximo) return "tamanho";
        var novo = FileVersionInfo.GetVersionInfo(arquivo);
        var este = FileVersionInfo.GetVersionInfo(atual);
        if (string.IsNullOrEmpty(novo.ProductName) || novo.ProductName != este.ProductName) return "produto";
        return Versao(novo) > Versao(este) ? null : "versao";
    }

    private static Version Versao(FileVersionInfo v) => new(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart, v.FilePrivatePart);

    /// <summary>O autoteste da versão nova, sem os testes que precisam da tela desbloqueada (no segundo plano ela costuma estar).</summary>
    internal static async Task<string?> AutoTesteAsync(string arquivo, CancellationToken ct)
    {
        using var teste = Process.Start(new ProcessStartInfo(arquivo)
        {
            ArgumentList = { "--self-test", AutoTeste.SemTela },
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true
        }) ?? throw new InvalidOperationException("o autoteste não abriu");
        _ = teste.StandardOutput.ReadToEndAsync(ct);
        _ = teste.StandardError.ReadToEndAsync(ct);
        try
        {
            await teste.WaitForExitAsync(ct).WaitAsync(PrazoDoAutoTeste, ct);
        }
        catch (TimeoutException)
        {
            try { teste.Kill(true); } catch { /* já saiu */ }
            return "autoteste";
        }
        return teste.ExitCode == 0 ? null : "autoteste";
    }
}
