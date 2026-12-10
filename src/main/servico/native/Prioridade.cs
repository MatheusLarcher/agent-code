using System.Runtime.InteropServices;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

internal enum Nivel { Normal, Alta, TempoReal }

/// <summary>
/// Prioridade do modo serviço (card dec-tempo-real): Tempo Real no núcleo do app
/// (Electron principal, janelas e o CLI do agente); Alta no que o agente dispara, no
/// Chrome do agente e no Postgres embutido. Tempo Real não passa para os filhos, então
/// o vigia percorre a árvore a cada volta e reaplica.
/// </summary>
internal sealed class Prioridade
{
    private readonly HashSet<int> aplicados = [];

    internal static int Classe(Nivel n) => n switch
    {
        Nivel.TempoReal => REALTIME_PRIORITY_CLASS,
        Nivel.Alta => HIGH_PRIORITY_CLASS,
        _ => NORMAL_PRIORITY_CLASS
    };

    /// <summary>Regra pura (testada no --self-test).</summary>
    internal static Nivel Classificar(bool principal, bool imagemDoApp, string? linha, string nome, bool filhoDoPrincipal)
    {
        if (principal) return Nivel.TempoReal;
        if (imagemDoApp) return linha?.Contains("--type=renderer", StringComparison.OrdinalIgnoreCase) == true ? Nivel.TempoReal : Nivel.Alta;
        if (filhoDoPrincipal && string.Equals(nome, "claude.exe", StringComparison.OrdinalIgnoreCase)) return Nivel.TempoReal;
        return Nivel.Alta;
    }

    /// <summary>O mapa pid → nível da árvore do app nesta volta.</summary>
    internal static Dictionary<int, Nivel> Alvos(List<Proc> lista, Config cfg, int principal, int sessao)
    {
        var alvos = new Dictionary<int, Nivel> { [principal] = Nivel.TempoReal };
        var porPid = lista.ToDictionary((p) => p.Pid);
        foreach (var pid in Processos.Descendentes(lista, principal))
        {
            var h = Processos.Abrir(pid);
            if (h == IntPtr.Zero) continue;
            try
            {
                var imagem = Processos.Imagem(h);
                var linha = Processos.MesmoCaminho(imagem, cfg.Exe) ? Processos.LinhaDeComando(h) : null;
                var p = porPid[pid];
                alvos[pid] = Classificar(false, Processos.MesmoCaminho(imagem, cfg.Exe), linha, p.Nome, p.Pai == principal);
            }
            finally
            {
                CloseHandle(h);
            }
        }
        // O Postgres embutido sai da árvore (o pg_ctl solta o servidor): vale a pasta dele.
        if (cfg.PastasAlta.Length > 0)
        {
            foreach (var p in lista)
            {
                if (alvos.ContainsKey(p.Pid) || !p.Nome.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) continue;
                if (Processos.Sessao(p.Pid) != sessao) continue;
                var h = Processos.Abrir(p.Pid);
                if (h == IntPtr.Zero) continue;
                try
                {
                    var imagem = Processos.Imagem(h);
                    if (cfg.PastasAlta.Any((pasta) => Processos.DentroDe(imagem, pasta))) alvos[p.Pid] = Nivel.Alta;
                }
                finally
                {
                    CloseHandle(h);
                }
            }
        }
        return alvos;
    }

    internal int Aplicar(List<Proc> lista, Config cfg, int principal, int sessao)
    {
        var mudou = 0;
        foreach (var (pid, nivel) in Alvos(lista, cfg, principal, sessao))
        {
            var novo = aplicados.Add(pid);
            if (Ajustar(pid, nivel, novo)) mudou++;
        }
        aplicados.IntersectWith(lista.Select((p) => p.Pid));
        return mudou;
    }

    /// <summary>Saída de emergência: tudo de volta ao normal na hora.</summary>
    internal void Normalizar(Config? cfg)
    {
        var pids = new HashSet<int>(aplicados);
        if (cfg is not null)
        {
            var lista = Processos.Listar();
            foreach (var p in lista)
            {
                if (!string.Equals(p.Nome, Path.GetFileName(cfg.Exe), StringComparison.OrdinalIgnoreCase)) continue;
                var h = Processos.Abrir(p.Pid);
                if (h == IntPtr.Zero) continue;
                bool principal;
                try { principal = Processos.EhPrincipal(Processos.Imagem(h), Processos.LinhaDeComando(h), cfg); }
                finally { CloseHandle(h); }
                if (!principal || Processos.Sessao(p.Pid) is not { } sessao) continue;
                pids.UnionWith(Alvos(lista, cfg, p.Pid, sessao).Keys);
            }
        }
        foreach (var pid in pids) Ajustar(pid, Nivel.Normal, true);
        aplicados.Clear();
    }

    /// <summary>Aplica a classe (se diferente) e, na primeira vez, prioridade de memória e sem estrangulamento de energia.</summary>
    private static bool Ajustar(int pid, Nivel nivel, bool primeiraVez)
    {
        var h = Processos.Abrir(pid, escrever: true);
        if (h == IntPtr.Zero) return false;
        try
        {
            var classe = Classe(nivel);
            var mudou = false;
            if (GetPriorityClass(h) != classe)
            {
                mudou = SetPriorityClass(h, classe);
                if (!mudou) Log.Escrever($"prioridade: pid {pid} recusou {nivel} (erro {Marshal.GetLastWin32Error()})");
            }
            if (primeiraVez)
            {
                // Normal = deixa o Windows decidir de novo; Alta/Tempo Real = sem EcoQoS em segundo plano.
                var energia = new PROCESS_POWER_THROTTLING_STATE
                {
                    Version = PROCESS_POWER_THROTTLING_CURRENT_VERSION,
                    ControlMask = nivel == Nivel.Normal ? 0u : PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
                    StateMask = 0
                };
                SetProcessInformation(h, ProcessPowerThrottling, ref energia, Marshal.SizeOf<PROCESS_POWER_THROTTLING_STATE>());
                var memoria = MEMORY_PRIORITY_NORMAL;
                SetProcessInformation(h, ProcessMemoryPriority, ref memoria, sizeof(uint));
            }
            return mudou;
        }
        finally
        {
            CloseHandle(h);
        }
    }

    /// <summary>Tempo Real exige SeIncreaseBasePriorityPrivilege ligado no token (sem ele o Windows dá Alta calado).</summary>
    internal static void LigarPrivilegio(string nome)
    {
        if (!OpenProcessToken(System.Diagnostics.Process.GetCurrentProcess().Handle, 0x20 | 0x8, out var token)) return;
        try
        {
            if (!LookupPrivilegeValueW(null, nome, out var luid)) return;
            var tp = new TOKEN_PRIVILEGES { PrivilegeCount = 1, Luid = luid, Attributes = 0x2 };
            AdjustTokenPrivileges(token, false, ref tp, 0, IntPtr.Zero, IntPtr.Zero);
        }
        finally
        {
            CloseHandle(token);
        }
    }
}
