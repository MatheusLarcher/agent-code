using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace AgentCode.Suporte;

/// <summary>A conta do Windows conferida pelo vigia (validar-senha).</summary>
internal sealed record ContaWindows(string Usuario, string Dominio, string Sid);

/// <summary>
/// "Abrir sozinho com o Windows" (card Modo Serviço No Exe Do Cliente): o mesmo vigia do
/// Agent Code, embutido neste exe, vira o serviço <see cref="Nome"/> com pipe próprio. Ele
/// liga o logon automático (senha como segredo LSA), bloqueia a tela e abre a cópia deste
/// exe em <c>%ProgramData%\AgentCode\Suporte\bin</c> na conta do cliente. A senha só passa
/// pela entrada padrão do vigia e pelo pipe dele: nunca em arquivo, argumento ou registro.
/// </summary>
internal static partial class Servico
{
    internal const string Nome = "AgentCodeSuporteVigia";
    /// <summary>O serviço do Agent Code (o logon automático é um só por computador).</summary>
    internal const string NomeAgentCode = "AgentCodeVigia";
    internal const string Argumento = "--servico";
    internal const string ArgumentoInstalar = "--instalar-servico";
    internal const string ArgumentoRemover = "--remover-servico";
    internal const string ArgumentoContinuar = "--continuar";
    internal const string NomeDoExe = "AgentCode-Suporte.exe";
    internal const string NomeDoVigia = "AgentCode.Vigia.exe";
    private const string RecursoVigia = "vigia/AgentCode.Vigia.exe";

    /// <summary>Esta abertura veio do vigia (ou foi religada nele): fechar esconde, atualiza sozinho.</summary>
    internal static bool NoServico { get; set; }

    internal static string PastaBin() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AgentCode", "Suporte", "bin");

    internal static bool Instalado(string nome = Nome)
    {
        using var chave = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{nome}");
        return chave is not null;
    }

    internal static bool VigiaEmbutido() => typeof(Servico).Assembly.GetManifestResourceInfo(RecursoVigia) is not null;

    internal static void ExtrairVigia(string destino)
    {
        using var origem = typeof(Servico).Assembly.GetManifestResourceStream(RecursoVigia)
            ?? throw new InvalidOperationException("o vigia não veio nesta versão");
        using var saida = new FileStream(destino, FileMode.Create, FileAccess.Write, FileShare.None);
        origem.CopyTo(saida);
    }

    /// <summary>O vigia.json: abre a cópia deste exe com --servico, sem Tempo Real, aceitando a troca de versão.</summary>
    internal static string ConfigDoVigia(string bin, ContaWindows conta, bool elevado) => new JsonObject
    {
        ["exe"] = Path.Combine(bin, NomeDoExe),
        ["args"] = new JsonArray(Argumento),
        ["cwd"] = bin,
        ["usuario"] = conta.Usuario,
        ["dominio"] = conta.Dominio,
        ["usuarioSid"] = conta.Sid,
        ["elevado"] = elevado,
        ["prioridade"] = false,
        ["atualizar"] = true
    }.ToJsonString();

    /// <summary>Abre como administrador só se algum PC de confiança tem Administrador marcado.</summary>
    internal static bool DeveElevar(IEnumerable<Confianca> confiancas) =>
        confiancas.Any((c) => c.Recursos.Contains(Contrato.RecursoAdministrador));

    /// <summary>Este exe virou administrador pelo UAC (<c>--retomar</c>), não por como o vigia o abriu.</summary>
    internal static bool ElevadoPeloUac { get; set; }

    /// <summary>
    /// Sair para o vigia reabrir no outro modo (com ou sem administrador)? Só se reabrir muda
    /// algo: a conta eleva e desce (UAC), ou o administrador veio do UAC. Conta sempre
    /// administradora (Administrator nativa, UAC desligado) reabriria igual, sem parar.
    /// </summary>
    internal static bool DeveReabrir(bool quer, bool admin, bool elevavel, bool peloUac) =>
        quer != admin && (elevavel || (!quer && peloUac));

    /// <summary>
    /// Reabrir agora? Nunca no meio de sessão/pergunta, nem com a janela na frente do cliente
    /// (sumiria logo depois do clique em Desativar, parecendo que fechou): espera ir para a barra.
    /// </summary>
    internal static bool PodeReabrirAgora(bool emUso, bool janelaNaFrente) => !emUso && !janelaNaFrente;

    /// <summary>O aviso fixo da janela quando roda elevado por causa de uma confiança.</summary>
    internal static string? AvisoAdmin(IEnumerable<Confianca> confiancas, bool elevado)
    {
        var pcs = confiancas.Where((c) => c.Recursos.Contains(Contrato.RecursoAdministrador)).Select((c) => c.PcTecnico).Distinct().ToList();
        if (!elevado || pcs.Count == 0) return null;
        var quem = pcs.Count == 1 ? pcs[0] : $"{string.Join(", ", pcs[..^1])} e {pcs[^1]}";
        return $"Roda como administrador porque {quem} {(pcs.Count == 1 ? "tem" : "têm")} permissão de Administrador";
    }

    internal const string TextoConflito =
        "O Agent Code deste computador já abre sozinho com outra conta do Windows, e só uma conta pode entrar sozinha. Entre nessa conta e ligue por lá, ou desligue o modo serviço do Agent Code antes.";

    /// <summary>O Agent Code abre sozinho com OUTRA conta: o logon automático é um só, então recusa.</summary>
    internal static string? Conflito(string meuSid, string? sidDoAgentCode) =>
        sidDoAgentCode is { Length: > 0 } outro && !string.Equals(outro, meuSid, StringComparison.OrdinalIgnoreCase) ? TextoConflito : null;

    /// <summary>A conta do modo serviço do Agent Code, se ele estiver ligado (vigia.json é legível por todos).</summary>
    internal static string? SidDoAgentCode()
    {
        if (!Instalado(NomeAgentCode)) return null;
        try
        {
            var caminho = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AgentCode", "Vigia", "vigia.json");
            return JsonNode.Parse(File.ReadAllText(caminho, Encoding.UTF8))?["usuarioSid"]?.GetValue<string>();
        }
        catch
        {
            return null;
        }
    }

    [GeneratedRegex(@"^S-1-5-21(-\d+){4}$")]
    internal static partial Regex SidRe();

    /// <summary>Os códigos do vigia em português de leigo (mesmos de windows.ts › textoDoCodigo).</summary>
    internal static string TextoDoCodigo(string? codigo, string? detalhe = null) => codigo switch
    {
        "senha-errada" => "Senha incorreta. Digite a senha que você usa para entrar no Windows (não o PIN).",
        "sem-senha" => "Sua conta do Windows não tem senha, e sem senha o Windows não entra nela sozinho. Crie uma senha em Configurações do Windows › Contas › Opções de entrada e tente de novo.",
        "hello" => "Este Windows só deixa entrar com o Windows Hello (PIN, rosto ou digital), e assim ele não entra sozinho na conta. Em Configurações do Windows › Contas › Opções de entrada, desligue \"Permitir somente a entrada do Windows Hello\" e tente de novo.",
        "outra-conta" => "O segundo plano foi ligado por outra conta deste computador. Desligue por ela antes.",
        _ => $"Não deu para concluir{(string.IsNullOrEmpty(detalhe) ? "." : $": {detalhe}")}"
    };

    /// <summary><c>validar-senha</c> do vigia, como o cliente (sem elevar): a senha vai pela entrada padrão.</summary>
    internal static async Task<(ContaWindows? Conta, string? Erro)> ValidarSenhaAsync(string senha)
    {
        var pasta = Directory.CreateTempSubdirectory("AgentCodeSuporte-vigia-").FullName;
        try
        {
            var vigia = Path.Combine(pasta, NomeDoVigia);
            ExtrairVigia(vigia);
            var info = new ProcessStartInfo(vigia, "validar-senha")
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true,
                StandardInputEncoding = new UTF8Encoding(false), StandardOutputEncoding = new UTF8Encoding(false)
            };
            using var filho = Process.Start(info) ?? throw new InvalidOperationException("o vigia não abriu");
            await filho.StandardInput.WriteLineAsync(senha);
            filho.StandardInput.Close();
            var saida = await filho.StandardOutput.ReadToEndAsync().WaitAsync(TimeSpan.FromSeconds(20));
            await filho.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
            var linha = saida.Trim().Split('\n').LastOrDefault()?.Trim() ?? "";
            var v = JsonNode.Parse(linha) as JsonObject;
            if (v?["ok"]?.GetValue<bool>() == true && v["usuario"]?.GetValue<string>() is { } u && v["dominio"]?.GetValue<string>() is { } d
                && v["sid"]?.GetValue<string>() is { } sid && SidRe().IsMatch(sid))
                return (new ContaWindows(u, d, sid), null);
            return (null, TextoDoCodigo(v?["codigo"]?.GetValue<string>(), v?["mensagem"]?.GetValue<string>()));
        }
        catch (Exception erro)
        {
            return (null, TextoDoCodigo("erro", erro.Message));
        }
        finally
        {
            try { Directory.Delete(pasta, true); } catch { /* o vigia ainda saindo: fica na temporária */ }
        }
    }

    /// <summary>Uma linha JSON pelo pipe do vigia do suporte, uma de volta. null = não respondeu.</summary>
    internal static async Task<JsonObject?> PedirAsync(JsonObject pedido, int prazoMs)
    {
        try
        {
            using var prazo = new CancellationTokenSource(prazoMs);
            await using var cano = new NamedPipeClientStream(".", Nome, PipeDirection.InOut, PipeOptions.Asynchronous);
            await cano.ConnectAsync(prazo.Token);
            var bytes = Encoding.UTF8.GetBytes(pedido.ToJsonString() + "\n");
            await cano.WriteAsync(bytes, prazo.Token);
            await cano.FlushAsync(prazo.Token);
            using var leitor = new StreamReader(cano, new UTF8Encoding(false));
            var linha = await leitor.ReadLineAsync(prazo.Token);
            return linha is null ? null : JsonNode.Parse(linha) as JsonObject;
        }
        catch
        {
            return null;
        }
    }

    internal static bool Ok(JsonObject? resposta) => resposta?["ok"] is JsonValue v && v.TryGetValue<bool>(out var ok) && ok;

    /// <summary>
    /// Segundo plano desligado com este exe rodando da pasta protegida: uma cópia na pasta
    /// temporária continua (mesmo código) e este sai, para o vigia conseguir apagar a pasta.
    /// </summary>
    internal static bool ContinuarForaDaPasta()
    {
        var atual = Environment.ProcessPath!;
        if (!string.Equals(Path.GetDirectoryName(Path.GetFullPath(atual)), PastaBin(), StringComparison.OrdinalIgnoreCase)) return false;
        try
        {
            var destino = Path.Combine(Path.GetTempPath(), "AgentCodeSuporte", NomeDoExe);
            Directory.CreateDirectory(Path.GetDirectoryName(destino)!);
            File.Copy(atual, destino, true);
            Process.Start(new ProcessStartInfo(destino, ArgumentoContinuar) { UseShellExecute = false })?.Dispose();
            return true;
        }
        catch
        {
            return false; // fica aberto daqui; o exe sobra na pasta até a próxima instalação
        }
    }
}
