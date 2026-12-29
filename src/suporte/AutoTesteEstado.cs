using System.IO;
using System.Text;
using static AgentCode.Suporte.AutoTeste;

namespace AgentCode.Suporte;

/// <summary>Parte do <c>--self-test</c>: código fixo e confianças gravados neste computador.</summary>
internal static class AutoTesteEstado
{
    private static Confianca Exemplo(string id) => new(
        id, Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(id))).ToLowerInvariant(),
        "PC-TECNICO", "Maria", [Contrato.RecursoTela], DateTime.Now, null);

    /// <summary>Fechar e abrir de novo mostra o mesmo código; o arquivo não é texto puro.</summary>
    internal static Task Persiste()
    {
        var pasta = PastaDeTeste();
        try
        {
            var avisos = new List<string>();
            var primeiro = new Estado(avisos.Add, pasta);
            Confere(primeiro.Codigo.Length == Contrato.CodigoDigitos && primeiro.Codigo.All(char.IsAsciiDigit), "código fora do formato");
            Confere(new Estado(avisos.Add, pasta).Codigo == primeiro.Codigo, "reabrir trocou o código");
            Confere(avisos.Count == 0, $"avisou sem problema: {string.Join(" | ", avisos)}");
            var bytes = File.ReadAllBytes(Path.Combine(pasta, "estado.json"));
            var texto = Encoding.UTF8.GetString(bytes) + Encoding.Unicode.GetString(bytes);
            Confere(!texto.Contains(primeiro.Codigo) && !texto.Contains("Codigo"), "o estado foi gravado em texto puro");
            Confere(Directory.GetFiles(pasta, "*.tmp").Length == 0, "sobrou arquivo temporário");

            // A pasta de teste só vale dentro da pasta temporária.
            var antes = Environment.GetEnvironmentVariable(Estado.VariavelPastaTeste);
            try
            {
                Environment.SetEnvironmentVariable(Estado.VariavelPastaTeste, @"C:\Windows\Temp\desvio");
                Confere(!Estado.Pasta().Contains("desvio"), "aceitou pasta de estado fora da pasta temporária");
                Environment.SetEnvironmentVariable(Estado.VariavelPastaTeste, pasta);
                Confere(Estado.Pasta() == Path.GetFullPath(pasta), "não aceitou a pasta temporária de teste");
            }
            finally { Environment.SetEnvironmentVariable(Estado.VariavelPastaTeste, antes); }
        }
        finally { Directory.Delete(pasta, true); }
        return Task.CompletedTask;
    }

    /// <summary>"Trocar código" gera outro, que fica gravado, e mantém as confianças.</summary>
    internal static Task Trocar()
    {
        var pasta = PastaDeTeste();
        try
        {
            var estado = new Estado((_) => { }, pasta);
            var confianca = Exemplo("tecnico-de-teste-0001");
            estado.Confiar(confianca);
            var antigo = estado.Codigo;
            var novo = estado.TrocarCodigo();
            Confere(novo != antigo && novo == estado.Codigo, "não trocou o código");
            var reaberto = new Estado((_) => { }, pasta);
            Confere(reaberto.Codigo == novo, "o código trocado não ficou gravado");
            Confere(reaberto.Confiancas is [{ } unica] && unica.Id == confianca.Id && unica.Hash == confianca.Hash, "trocar o código mexeu nas confianças");
            var bytes = Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(pasta, "estado.json")));
            Confere(!bytes.Contains(confianca.Hash) && !bytes.Contains(confianca.Id), "a confiança foi gravada em texto puro");
            Confere(reaberto.Desativar(confianca.Id) is not null && new Estado((_) => { }, pasta).Confiancas.Count == 0, "desativar não tirou a confiança");
        }
        finally { Directory.Delete(pasta, true); }
        return Task.CompletedTask;
    }

    /// <summary>Estado ilegível: código novo e uma linha no registro, sem derrubar o exe.</summary>
    internal static Task Ilegivel()
    {
        var pasta = PastaDeTeste();
        try
        {
            File.WriteAllText(Path.Combine(pasta, "estado.json"), "isto não é um estado");
            var avisos = new List<string>();
            var estado = new Estado(avisos.Add, pasta);
            Confere(estado.Codigo.Length == Contrato.CodigoDigitos && avisos.Count == 1, "estado ilegível não virou código novo com aviso");
            Confere(new Estado(avisos.Add, pasta).Codigo == estado.Codigo && avisos.Count == 1, "o código novo não substituiu o ilegível");
        }
        finally { Directory.Delete(pasta, true); }
        return Task.CompletedTask;
    }

    /// <summary>
    /// O segredo do PC fica gravado, sobrevive a trocar o código, e o arquivo de uma
    /// versão antiga (sem ele) ganha um sem perder código nem confianças.
    /// </summary>
    internal static Task Dono()
    {
        var pasta = PastaDeTeste();
        try
        {
            var avisos = new List<string>();
            var estado = new Estado(avisos.Add, pasta);
            Confere(estado.Dono.Length >= 32 && estado.Dono.All((c) => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'), "segredo do PC fora do formato");
            Confere(new Estado(avisos.Add, pasta).Dono == estado.Dono, "reabrir trocou o segredo do PC");
            var dono = estado.Dono;
            estado.TrocarCodigo();
            Confere(new Estado(avisos.Add, pasta).Dono == dono, "trocar o código trocou o segredo do PC");
            var bytes = File.ReadAllBytes(Path.Combine(pasta, "estado.json"));
            Confere(!(Encoding.UTF8.GetString(bytes) + Encoding.Unicode.GetString(bytes)).Contains(dono), "o segredo do PC foi gravado em texto puro");

            // Arquivo de versão antiga: só código e confianças.
            var confianca = Exemplo("tecnico-de-teste-0002");
            var antigo = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(new { Codigo = "123456789", Confiancas = new[] { confianca } });
            File.WriteAllBytes(Path.Combine(pasta, "estado.json"), System.Security.Cryptography.ProtectedData.Protect(
                antigo, "AgentCode.Suporte/estado"u8.ToArray(), System.Security.Cryptography.DataProtectionScope.LocalMachine));
            var migrado = new Estado(avisos.Add, pasta);
            Confere(migrado.Codigo == "123456789" && migrado.Confiancas is [{ } unica] && unica.Id == confianca.Id, "arquivo antigo perdeu código ou confiança");
            Confere(migrado.Dono.Length >= 32 && new Estado(avisos.Add, pasta).Dono == migrado.Dono, "arquivo antigo não ganhou segredo gravado");
            Confere(avisos.Count == 0, $"avisou sem problema: {string.Join(" | ", avisos)}");
        }
        finally { Directory.Delete(pasta, true); }
        return Task.CompletedTask;
    }

    /// <summary>A conexão com o relay cai no meio da sessão: só alguém encerrar acaba com ela.</summary>
    internal static async Task Queda()
    {
        var sessao = new Sessao();
        var token = await Ativar(sessao);
        Confere(sessao.ParaRetomada() is null, "quis retomar antes de o relay mandar o segredo");
        sessao.GuardarRetomada("sessao", "segredo");
        sessao.Alternar(Contrato.RecursoArquivos, false);
        var acabou = false;
        sessao.Acabou += () => acabou = true;
        sessao.MarcarQueda(true);
        sessao.UsarCodigo("482917305"); // o que toda conexão nova faz
        Confere(sessao.Fase == Fase.Ativa && sessao.Reconectando && !acabou, "a queda encerrou a sessão");
        Confere(sessao.ParaRetomada() is { Sessao: "sessao", Segredo: "segredo" }, "perdeu com o que voltar");
        sessao.MarcarQueda(false);
        Confere(!sessao.Reconectando && sessao.ConfereToken(token), "o token não valeu depois da volta");
        Confere(sessao.Recurso(Contrato.RecursoArquivos) == EstadoRecurso.Desligado, "a volta religou o que o cliente desligou");
        sessao.MarcarQueda(true);
        sessao.Encerrar("teste");
        Confere(acabou && !sessao.Reconectando && sessao.ParaRetomada() is null && !sessao.ConfereToken(token), "encerrar durante a queda não acabou a sessão");
    }
}
