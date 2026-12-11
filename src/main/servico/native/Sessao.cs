using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

internal sealed record SessaoUsuario(int Id, DateTime? Logon);

/// <summary>A sessão de quem ligou o modo serviço e o lançamento de processos nela, com o token dele.</summary>
internal static class Sessao
{
    /// <summary>A sessão (ativa de preferência) cujo token é da conta configurada.</summary>
    internal static SessaoUsuario? DoUsuario(string sid)
    {
        if (!WTSEnumerateSessionsW(IntPtr.Zero, 0, 1, out var lista, out var total)) return null;
        SessaoUsuario? achada = null;
        try
        {
            var tamanho = Marshal.SizeOf<WTS_SESSION_INFO>();
            for (var i = 0; i < total; i++)
            {
                var info = Marshal.PtrToStructure<WTS_SESSION_INFO>(lista + i * tamanho);
                if (info.SessionId == 0 || !WTSQueryUserToken(info.SessionId, out var token)) continue;
                try
                {
                    if (!string.Equals(SidDoToken(token), sid, StringComparison.OrdinalIgnoreCase)) continue;
                }
                finally
                {
                    CloseHandle(token);
                }
                var s = new SessaoUsuario(info.SessionId, Horarios(info.SessionId)?.Logon);
                if (info.State == WTSActive) return s;
                achada ??= s;
            }
        }
        finally
        {
            WTSFreeMemory(lista);
        }
        return achada;
    }

    internal static string? SidDoToken(IntPtr token)
    {
        GetTokenInformation(token, TokenUser, IntPtr.Zero, 0, out var tamanho);
        if (tamanho <= 0) return null;
        var buffer = Marshal.AllocHGlobal(tamanho);
        try
        {
            return GetTokenInformation(token, TokenUser, buffer, tamanho, out _)
                ? new SecurityIdentifier(Marshal.ReadIntPtr(buffer)).Value
                : null;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    /// <summary>LogonTime e CurrentTime da sessão (WTSINFOW), em UTC.</summary>
    internal static (DateTime? Logon, DateTime Atual)? Horarios(int sessao)
    {
        if (!WTSQuerySessionInformationW(IntPtr.Zero, sessao, WTSSessionInfo, out var buffer, out var bytes)) return null;
        try
        {
            if (bytes < WTSINFO_TAMANHO) return null;
            var logon = Marshal.ReadInt64(buffer, WTSINFO_LOGON);
            var atual = Marshal.ReadInt64(buffer, WTSINFO_ATUAL);
            return (logon > 0 ? DateTime.FromFileTimeUtc(logon) : null, DateTime.FromFileTimeUtc(atual));
        }
        finally
        {
            WTSFreeMemory(buffer);
        }
    }

    /// <summary>Cria o processo na sessão, com o token (não elevado) e o ambiente do usuário. Devolve o PID.</summary>
    internal static int Lancar(int sessao, string exe, IEnumerable<string> args, string? cwd, IReadOnlyDictionary<string, string>? extra)
    {
        if (!WTSQueryUserToken(sessao, out var token)) throw new Win32Exception(Marshal.GetLastWin32Error(), "sem token da sessão");
        var ambiente = IntPtr.Zero;
        var desktop = Marshal.StringToHGlobalUni("winsta0\\default");
        try
        {
            var bloco = CreateEnvironmentBlock(out var original, token, false)
                ? LerBloco(original, true)
                : new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (extra is not null) foreach (var (k, v) in extra) bloco[k] = v;
            ambiente = EscreverBloco(bloco);
            var linha = new StringBuilder(LinhaDeComando.Montar([exe, .. args]));
            var si = new STARTUPINFO { cb = Marshal.SizeOf<STARTUPINFO>(), lpDesktop = desktop };
            var dir = cwd is { Length: > 0 } && Directory.Exists(cwd) ? cwd : Path.GetDirectoryName(exe);
            if (!CreateProcessAsUserW(token, exe, linha, IntPtr.Zero, IntPtr.Zero, false, CREATE_UNICODE_ENVIRONMENT | CREATE_NEW_PROCESS_GROUP,
                    ambiente, dir, ref si, out var pi))
                throw new Win32Exception(Marshal.GetLastWin32Error(), $"CreateProcessAsUser({Path.GetFileName(exe)})");
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            return pi.dwProcessId;
        }
        finally
        {
            if (ambiente != IntPtr.Zero) Marshal.FreeHGlobal(ambiente);
            Marshal.FreeHGlobal(desktop);
            CloseHandle(token);
        }
    }

    /// <summary>Bloqueia a estação da sessão (o LockWorkStation precisa rodar dentro dela).</summary>
    internal static void Bloquear(int sessao)
    {
        var rundll = Path.Combine(Environment.SystemDirectory, "rundll32.exe");
        Lancar(sessao, rundll, ["user32.dll,LockWorkStation"], Environment.SystemDirectory, null);
    }

    private static Dictionary<string, string> LerBloco(IntPtr bloco, bool liberar)
    {
        var resultado = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var p = bloco;
        while (true)
        {
            var item = Marshal.PtrToStringUni(p);
            if (string.IsNullOrEmpty(item)) break;
            var igual = item.IndexOf('=', 1);
            if (igual > 0) resultado[item[..igual]] = item[(igual + 1)..];
            p += (item.Length + 1) * 2;
        }
        if (liberar) DestroyEnvironmentBlock(bloco);
        return resultado;
    }

    private static IntPtr EscreverBloco(Dictionary<string, string> vars)
    {
        var sb = new StringBuilder();
        foreach (var (k, v) in vars.OrderBy((kv) => kv.Key, StringComparer.OrdinalIgnoreCase)) sb.Append(k).Append('=').Append(v).Append('\0');
        sb.Append('\0');
        return Marshal.StringToHGlobalUni(sb.ToString());
    }
}

/// <summary>Monta a linha de comando com as regras do CommandLineToArgvW.</summary>
internal static class LinhaDeComando
{
    internal static string Montar(IEnumerable<string> partes) => string.Join(' ', partes.Select(Citar));

    internal static string Citar(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny([' ', '\t', '\n', '\v', '"']) < 0) return arg;
        var sb = new StringBuilder("\"");
        var barras = 0;
        foreach (var c in arg)
        {
            if (c == '\\') { barras++; continue; }
            if (c == '"') { sb.Append('\\', barras * 2 + 1).Append('"'); barras = 0; continue; }
            sb.Append('\\', barras).Append(c);
            barras = 0;
        }
        return sb.Append('\\', barras * 2).Append('"').ToString();
    }

    internal static string[] Separar(string linha)
    {
        var argv = CommandLineToArgvW(linha, out var total);
        if (argv == IntPtr.Zero) return [];
        try
        {
            return Enumerable.Range(0, total).Select((i) => Marshal.PtrToStringUni(Marshal.ReadIntPtr(argv, i * IntPtr.Size)) ?? "").ToArray();
        }
        finally
        {
            LocalFree(argv);
        }
    }
}
