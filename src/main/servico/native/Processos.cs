using System.Runtime.InteropServices;
using System.Text;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

internal sealed record Proc(int Pid, int Pai, string Nome);

/// <summary>Lista e consulta processos (Toolhelp + consultas limitadas: funciona como SYSTEM e como admin).</summary>
internal static class Processos
{
    internal static List<Proc> Listar()
    {
        var lista = new List<Proc>();
        var snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return lista;
        try
        {
            var e = new PROCESSENTRY32W { dwSize = Marshal.SizeOf<PROCESSENTRY32W>(), szExeFile = "" };
            if (!Process32FirstW(snap, ref e)) return lista;
            do lista.Add(new Proc(e.th32ProcessID, e.th32ParentProcessID, e.szExeFile));
            while (Process32NextW(snap, ref e));
        }
        finally
        {
            CloseHandle(snap);
        }
        return lista;
    }

    internal static IntPtr Abrir(int pid, bool escrever = false) =>
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | (escrever ? PROCESS_SET_INFORMATION : 0), false, pid);

    internal static string? Imagem(IntPtr h)
    {
        var tamanho = 1024;
        var sb = new StringBuilder(tamanho);
        return QueryFullProcessImageNameW(h, 0, sb, ref tamanho) ? sb.ToString() : null;
    }

    internal static long Criacao(IntPtr h) => GetProcessTimes(h, out var criado, out _, out _, out _) ? criado : 0;

    internal static int? Sessao(int pid) => ProcessIdToSessionId(pid, out var s) ? s : null;

    /// <summary>Linha de comando de outro processo (Windows 8.1+, basta a consulta limitada).</summary>
    internal static string? LinhaDeComando(IntPtr h)
    {
        NtQueryInformationProcess(h, ProcessCommandLineInformation, IntPtr.Zero, 0, out var tamanho);
        if (tamanho <= 0 || tamanho > 1 << 20) return null;
        var buffer = Marshal.AllocHGlobal(tamanho);
        try
        {
            if (NtQueryInformationProcess(h, ProcessCommandLineInformation, buffer, tamanho, out _) != 0) return null;
            var bytes = (ushort)Marshal.ReadInt16(buffer);
            var texto = Marshal.ReadIntPtr(buffer, IntPtr.Size);
            return texto == IntPtr.Zero ? "" : Marshal.PtrToStringUni(texto, bytes / 2);
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    internal static bool MesmoCaminho(string? a, string? b)
    {
        if (string.IsNullOrEmpty(a) || string.IsNullOrEmpty(b)) return false;
        try
        {
            return string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    internal static bool DentroDe(string? caminho, string pasta)
    {
        if (string.IsNullOrEmpty(caminho) || string.IsNullOrEmpty(pasta)) return false;
        var base_ = pasta.TrimEnd('\\', '/') + "\\";
        return caminho.StartsWith(base_, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// O processo principal do app: a imagem configurada, sem `--type=` (os filhos do
    /// Electron sempre têm) e com cada argumento configurado (no modo dev, a pasta do app).
    /// </summary>
    internal static bool EhPrincipal(string? imagem, string? linha, Config cfg)
    {
        if (!MesmoCaminho(imagem, cfg.Exe) || linha is null) return false;
        if (linha.Contains("--type=", StringComparison.OrdinalIgnoreCase)) return false;
        return cfg.Args.All((a) => linha.Contains(a, StringComparison.OrdinalIgnoreCase));
    }

    internal static int? AcharPrincipal(List<Proc> lista, Config cfg, int sessao, int? conhecido)
    {
        var nomeExe = Path.GetFileName(cfg.Exe);
        var candidatos = lista.Where((p) => string.Equals(p.Nome, nomeExe, StringComparison.OrdinalIgnoreCase)).Select((p) => p.Pid);
        if (conhecido is { } k) candidatos = candidatos.OrderByDescending((pid) => pid == k);
        foreach (var pid in candidatos)
        {
            if (Sessao(pid) != sessao) continue;
            var h = Abrir(pid);
            if (h == IntPtr.Zero) continue;
            try
            {
                if (EhPrincipal(Imagem(h), LinhaDeComando(h), cfg)) return pid;
            }
            finally
            {
                CloseHandle(h);
            }
        }
        return null;
    }

    /// <summary>Descendentes do processo (cuidando de PID reaproveitado: o filho nasce depois do pai).</summary>
    internal static List<int> Descendentes(List<Proc> lista, int raiz)
    {
        var filhos = lista.GroupBy((p) => p.Pai).ToDictionary((g) => g.Key, (g) => g.Select((p) => p.Pid).ToList());
        var criacao = new Dictionary<int, long>();
        long Nasceu(int pid)
        {
            if (criacao.TryGetValue(pid, out var c)) return c;
            var h = Abrir(pid);
            c = h == IntPtr.Zero ? 0 : Criacao(h);
            if (h != IntPtr.Zero) CloseHandle(h);
            return criacao[pid] = c;
        }
        var resultado = new List<int>();
        var fila = new Queue<int>([raiz]);
        var vistos = new HashSet<int> { raiz };
        while (fila.Count > 0)
        {
            var pai = fila.Dequeue();
            if (!filhos.TryGetValue(pai, out var lista2)) continue;
            foreach (var filho in lista2)
            {
                if (!vistos.Add(filho) || filho == 0) continue;
                var (cp, cf) = (Nasceu(pai), Nasceu(filho));
                if (cp != 0 && cf != 0 && cf < cp) continue;
                resultado.Add(filho);
                fila.Enqueue(filho);
            }
        }
        return resultado;
    }
}
