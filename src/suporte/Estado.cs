using System.IO;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AgentCode.Suporte;

/// <summary>Um PC de técnico que entra sem perguntar. <c>Hash</c> = SHA-256 do segredo dele, em hex.</summary>
internal sealed record Confianca(
    string Id, string Hash, string PcTecnico, string Tecnico, string[] Recursos, DateTime Desde, DateTime? UltimoAcesso);

/// <summary>
/// O que o exe guarda NESTE computador, para todos os usuários do Windows: o código
/// fixo e as confianças. Fica em <c>%ProgramData%\AgentCode\Suporte\estado.json</c>,
/// cifrado com DPAPI da máquina (nunca em texto puro) e gravado de forma atômica.
/// </summary>
internal sealed partial class Estado
{
    /// <summary>Só para teste: troca a pasta, e só vale dentro da pasta temporária do usuário.</summary>
    internal const string VariavelPastaTeste = "AGENT_CODE_SUPORTE_ESTADO";
    private const string NomeArquivo = "estado.json";
    private static readonly byte[] Entropia = "AgentCode.Suporte/estado"u8.ToArray();
    /// <summary><c>Dono</c>: segredo deste PC; arquivos antigos não têm e ganham um ao abrir.</summary>
    private sealed record Dados(string Codigo, List<Confianca>? Confiancas, string? Dono = null);

    private readonly object trava = new();
    private readonly string pasta;
    private readonly Action<string> anotar;
    private string codigo = "";
    private string dono = "";
    private List<Confianca> confiancas = [];

    /// <param name="anotar">Registro do exe: recebe só o problema, nunca código, segredo ou hash.</param>
    /// <param name="pasta">Só nos testes; no exe é sempre <see cref="Pasta"/>.</param>
    internal Estado(Action<string> anotar, string? pasta = null)
    {
        this.anotar = anotar;
        this.pasta = pasta ?? Pasta();
        lock (trava)
        {
            if (Ler() && DonoRe().IsMatch(dono)) return;
            if (codigo.Length == 0) codigo = NovoCodigo();
            dono = NovoDono();
            Gravar();
        }
    }

    internal static string Pasta()
    {
        var teste = Environment.GetEnvironmentVariable(VariavelPastaTeste);
        if (!string.IsNullOrWhiteSpace(teste))
        {
            var cheio = Path.GetFullPath(teste.Trim());
            if (cheio.StartsWith(Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase)) return cheio;
        }
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AgentCode", "Suporte");
    }

    internal string Codigo { get { lock (trava) return codigo; } }

    /// <summary>
    /// Segredo aleatório deste PC, que vai junto com o código no hello: o relay deixa o
    /// mesmo PC tomar o lugar da conexão velha que ficou pendurada, em vez de recusar o código.
    /// </summary>
    internal string Dono { get { lock (trava) return dono; } }

    internal IReadOnlyList<Confianca> Confiancas { get { lock (trava) return [.. confiancas]; } }

    /// <summary>Gera outro código e invalida o anterior. As confianças ficam.</summary>
    internal string TrocarCodigo()
    {
        lock (trava)
        {
            codigo = NovoCodigo();
            Gravar();
            return codigo;
        }
    }

    /// <summary>Guarda (ou substitui, pelo id) a confiança num PC de técnico.</summary>
    internal void Confiar(Confianca nova)
    {
        lock (trava)
        {
            confiancas = [.. confiancas.Where((c) => c.Id != nova.Id), nova];
            Gravar();
        }
    }

    /// <summary>Tira a confiança. Devolve a que saiu, se havia.</summary>
    internal Confianca? Desativar(string id)
    {
        lock (trava)
        {
            var saiu = confiancas.FirstOrDefault((c) => c.Id == id);
            if (saiu is null) return null;
            confiancas = [.. confiancas.Where((c) => c.Id != id)];
            Gravar();
            return saiu;
        }
    }

    /// <summary>Marca o último acesso de quem entrou sem perguntar.</summary>
    internal void Acessou(string id, DateTime quando)
    {
        lock (trava)
        {
            confiancas = [.. confiancas.Select((c) => c.Id == id ? c with { UltimoAcesso = quando } : c)];
            Gravar();
        }
    }

    /// <summary>Id e hash no formato que o relay manda (o hash nunca é anotado).</summary>
    internal static bool CredencialValida(string id, string hash) => IdRe().IsMatch(id) && HashRe().IsMatch(hash);

    /// <summary>A confiança deste id, só se o hash do pedido bate (comparação em tempo constante).</summary>
    internal Confianca? Confere(string id, string hash)
    {
        if (!CredencialValida(id, hash)) return null;
        Confianca? achada;
        lock (trava) achada = confiancas.FirstOrDefault((c) => c.Id == id);
        return achada is not null && CryptographicOperations.FixedTimeEquals(Convert.FromHexString(achada.Hash), Convert.FromHexString(hash))
            ? achada
            : null;
    }

    private static string NovoCodigo()
        => RandomNumberGenerator.GetInt32(0, (int)Math.Pow(10, Contrato.CodigoDigitos)).ToString($"D{Contrato.CodigoDigitos}");

    private static string NovoDono() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private bool Ler()
    {
        var arquivo = Path.Combine(pasta, NomeArquivo);
        if (!File.Exists(arquivo)) return false;
        try
        {
            var claro = ProtectedData.Unprotect(File.ReadAllBytes(arquivo), Entropia, DataProtectionScope.LocalMachine);
            var dados = JsonSerializer.Deserialize<Dados>(claro);
            if (dados is null || !CodigoRe().IsMatch(dados.Codigo ?? "")) throw new InvalidDataException();
            codigo = dados.Codigo!;
            dono = dados.Dono ?? "";
            confiancas = [.. (dados.Confiancas ?? []).Where(Valida)];
            return true;
        }
        catch (Exception)
        {
            anotar("O código salvo neste computador não pôde ser lido; foi criado um novo");
            return false;
        }
    }

    private static bool Valida(Confianca? c)
        => c is not null && IdRe().IsMatch(c.Id ?? "") && HashRe().IsMatch(c.Hash ?? "")
            && (c.PcTecnico?.Length ?? 99) <= 64 && (c.Tecnico?.Length ?? 99) <= 64
            && c.Recursos is not null && c.Recursos.All((r) => Contrato.Recursos.Contains(r));

    /// <summary>Grava em um arquivo temporário (com escrita direta no disco) e troca de uma vez.</summary>
    private void Gravar()
    {
        var temporario = Path.Combine(pasta, $"{NomeArquivo}.{Environment.ProcessId}.tmp");
        try
        {
            CriarPasta();
            var claro = JsonSerializer.SerializeToUtf8Bytes(new Dados(codigo, confiancas, dono));
            var cifrado = ProtectedData.Protect(claro, Entropia, DataProtectionScope.LocalMachine);
            using (var saida = new FileStream(temporario, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
            {
                saida.Write(cifrado);
                saida.Flush(true);
            }
            File.Move(temporario, Path.Combine(pasta, NomeArquivo), overwrite: true);
        }
        catch (Exception)
        {
            try { File.Delete(temporario); } catch { /* nada a limpar */ }
            anotar("Não foi possível salvar o código neste computador; ele vale só até fechar o programa");
        }
    }

    /// <summary>Pasta nova: todo usuário do Windows pode alterá-la, para ver o mesmo código.</summary>
    private void CriarPasta()
    {
        if (Directory.Exists(pasta)) return;
        var info = Directory.CreateDirectory(pasta);
        try
        {
            var regras = info.GetAccessControl();
            regras.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null), FileSystemRights.Modify,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            info.SetAccessControl(regras);
        }
        catch { /* sem permissão para mudar a pasta: vale só para este usuário */ }
    }

    [GeneratedRegex(@"^\d{9}$")]
    private static partial Regex CodigoRe();
    [GeneratedRegex("^[A-Za-z0-9_-]{32,64}$")]
    private static partial Regex DonoRe();
    [GeneratedRegex("^[A-Za-z0-9_-]{16,64}$")]
    private static partial Regex IdRe();
    [GeneratedRegex("^[0-9a-f]{64}$")]
    private static partial Regex HashRe();
}
