using System.Diagnostics;
using System.Security.Cryptography;

namespace AgentCode.Vigia;

/// <summary>
/// Pedido "trocar" do suporte (config `atualizar`): o próprio app baixou e conferiu a versão
/// nova; o vigia copia para a pasta protegida, confere DE NOVO a cópia (o arquivo de origem
/// fica numa pasta do usuário e pode ter mudado) e só então troca o exe. O exe em uso pode
/// ser renomeado: vira `.velho`, apagado no próximo lançamento.
/// </summary>
internal static class Troca
{
    internal const long Minimo = 1L << 20, Maximo = 200L << 20;

    /// <summary>Devolve null se trocou; senão o motivo (o exe atual fica intacto).</summary>
    internal static string? Aplicar(string origem, string sha256, string exe)
    {
        if (!Path.IsPathFullyQualified(origem) || !File.Exists(origem)) return "arquivo-ausente";
        var novo = exe + ".novo";
        try
        {
            File.Copy(origem, novo, true);
            if (Conferir(novo, sha256, exe) is { } motivo)
            {
                File.Delete(novo);
                return motivo;
            }
            File.Move(exe, exe + ".velho", true);
            File.Move(novo, exe);
            return null;
        }
        catch (Exception e)
        {
            try { File.Delete(novo); } catch { /* nada a limpar */ }
            if (!File.Exists(exe) && File.Exists(exe + ".velho")) File.Move(exe + ".velho", exe); // desfaz a meia troca
            return $"erro: {e.Message}";
        }
    }

    /// <summary>Tamanho, hash do que o app conferiu, mesmo produto e versão maior que a atual.</summary>
    internal static string? Conferir(string arquivo, string sha256, string atual)
    {
        var tamanho = new FileInfo(arquivo).Length;
        if (tamanho is < Minimo or > Maximo) return "tamanho";
        string hash;
        using (var f = File.OpenRead(arquivo)) hash = Convert.ToHexString(SHA256.HashData(f));
        if (!string.Equals(hash, sha256, StringComparison.OrdinalIgnoreCase)) return "hash";
        var novo = FileVersionInfo.GetVersionInfo(arquivo);
        var velho = FileVersionInfo.GetVersionInfo(atual);
        if (string.IsNullOrEmpty(novo.ProductName) || novo.ProductName != velho.ProductName) return "produto";
        return Versao(novo) > Versao(velho) ? null : "versao";
    }

    private static Version Versao(FileVersionInfo v) => new(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart, v.FilePrivatePart);
}
