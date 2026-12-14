using System.Text;
using System.Text.Json.Nodes;

namespace AgentCode.Vigia;

/// <summary>
/// O `vigia.json` gravado na instalação (windowsScripts.ts › configDoVigia; no suporte,
/// Servico.cs › ConfigDoVigia). Campos só do suporte, com o padrão do Agent Code:
/// `elevado` (abre com o token de administrador da conta), `prioridade` (Tempo Real na
/// árvore do app) e `atualizar` (aceita o pedido "trocar" do próprio app).
/// </summary>
internal sealed record Config(
    string Exe,
    string[] Args,
    string Cwd,
    IReadOnlyDictionary<string, string> Ambiente,
    string MarcaTroca,
    string[] PastasAlta,
    string Usuario,
    string Dominio,
    string UsuarioSid,
    bool Elevado = false,
    bool Prioridade = true,
    bool Atualizar = false)
{
    internal const string Arquivo = "vigia.json";

    internal static Config Ler(string pasta) => Interpretar(File.ReadAllText(Path.Combine(pasta, Arquivo), Encoding.UTF8));

    /// <summary>Muda só o `elevado` no arquivo (gravação atômica), mantendo o resto como está.</summary>
    internal static void GravarElevado(string pasta, bool elevado)
    {
        var caminho = Path.Combine(pasta, Arquivo);
        var raiz = JsonNode.Parse(File.ReadAllText(caminho, Encoding.UTF8))?.AsObject() ?? throw new InvalidDataException("vigia.json vazio");
        raiz["elevado"] = elevado;
        File.WriteAllText(caminho + ".tmp", raiz.ToJsonString(), new UTF8Encoding(false));
        File.Move(caminho + ".tmp", caminho, true);
    }

    internal static Config Interpretar(string json)
    {
        var raiz = JsonNode.Parse(json)?.AsObject() ?? throw new InvalidDataException("vigia.json vazio");
        string Texto(string campo) => raiz[campo]?.GetValue<string>() is { Length: > 0 } v
            ? v : throw new InvalidDataException($"vigia.json sem \"{campo}\"");
        string[] Lista(string campo) => raiz[campo] is JsonArray a ? a.Select((n) => n?.GetValue<string>() ?? "").Where((s) => s.Length > 0).ToArray() : [];
        var ambiente = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (raiz["ambiente"] is JsonObject amb)
            foreach (var (chave, valor) in amb)
                if (valor?.GetValue<string>() is { } texto) ambiente[chave] = texto;
        bool Sim(string campo, bool padrao) => raiz[campo] is JsonValue v && v.TryGetValue<bool>(out var b) ? b : padrao;
        var cwd = raiz["cwd"]?.GetValue<string>();
        var exe = Texto("exe");
        return new Config(exe, Lista("args"), string.IsNullOrEmpty(cwd) ? Path.GetDirectoryName(exe) ?? "C:\\" : cwd, ambiente,
            raiz["marcaTroca"]?.GetValue<string>() ?? "", Lista("pastasAlta"), Texto("usuario"), raiz["dominio"]?.GetValue<string>() ?? ".",
            Texto("usuarioSid"), Sim("elevado", false), Sim("prioridade", true), Sim("atualizar", false));
    }
}

/// <summary>
/// `estado.json`: o que o vigia mudou no sistema e os valores de antes, para desfazer
/// mesmo depois de uma queda (o `limpar` do plano B lê o mesmo arquivo). Nunca guarda senha.
/// </summary>
internal sealed class Estado
{
    internal const string Arquivo = "estado.json";

    /// <summary>Valores anteriores das chaves do Winlogon (null = não existia). Presente = o vigia ligou o logon automático.</summary>
    public Dictionary<string, string?>? WinlogonAntes { get; set; }
    public string? EnergiaEsquema { get; set; }
    public uint? EnergiaStandby { get; set; }
    public uint? EnergiaHiberna { get; set; }

    internal static Estado Ler(string pasta)
    {
        var caminho = Path.Combine(pasta, Arquivo);
        if (!File.Exists(caminho)) return new Estado();
        try
        {
            var raiz = JsonNode.Parse(File.ReadAllText(caminho, Encoding.UTF8))?.AsObject();
            if (raiz is null) return new Estado();
            var e = new Estado
            {
                EnergiaEsquema = raiz["energiaEsquema"]?.GetValue<string>(),
                EnergiaStandby = raiz["energiaStandby"]?.GetValue<uint>(),
                EnergiaHiberna = raiz["energiaHiberna"]?.GetValue<uint>()
            };
            if (raiz["winlogonAntes"] is JsonObject w)
            {
                e.WinlogonAntes = new Dictionary<string, string?>();
                foreach (var (chave, valor) in w) e.WinlogonAntes[chave] = valor?.GetValue<string>();
            }
            return e;
        }
        catch (Exception erro)
        {
            Log.Escrever($"estado.json ilegível ({erro.Message}); seguindo sem ele");
            return new Estado();
        }
    }

    internal void Gravar(string pasta)
    {
        var raiz = new JsonObject
        {
            ["energiaEsquema"] = EnergiaEsquema,
            ["energiaStandby"] = EnergiaStandby,
            ["energiaHiberna"] = EnergiaHiberna
        };
        if (WinlogonAntes is not null)
        {
            var w = new JsonObject();
            foreach (var (chave, valor) in WinlogonAntes) w[chave] = valor;
            raiz["winlogonAntes"] = w;
        }
        var destino = Path.Combine(pasta, Arquivo);
        var temp = destino + ".tmp";
        File.WriteAllText(temp, raiz.ToJsonString(), new UTF8Encoding(false));
        File.Move(temp, destino, true);
    }
}

/// <summary>Registro em `vigia.log` (na pasta do vigia), limitado. Nunca recebe senha.</summary>
internal static class Log
{
    private const long Limite = 256 * 1024;
    private static readonly object Trava = new();
    internal static string? Pasta { get; set; }

    internal static void Escrever(string linha)
    {
        if (Pasta is null) return;
        lock (Trava)
        {
            try
            {
                var caminho = Path.Combine(Pasta, "vigia.log");
                if (File.Exists(caminho) && new FileInfo(caminho).Length > Limite) File.Move(caminho, caminho + ".1", true);
                File.AppendAllText(caminho, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {linha}{Environment.NewLine}", new UTF8Encoding(false));
            }
            catch
            {
                // Sem log não é motivo para o vigia parar.
            }
        }
    }
}
