using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

/// <summary>
/// A volta do vigia (a cada 2 s): acha a sessão da conta, bloqueia a tela logo depois
/// do logon automático, abre o app se ele não estiver rodando (menos durante a troca de
/// versão) e reaplica a prioridade na árvore do app.
/// </summary>
internal sealed class Vigia
{
    internal static readonly TimeSpan Intervalo = TimeSpan.FromSeconds(2);
    internal static readonly TimeSpan TrocaMax = TimeSpan.FromMinutes(15);

    private readonly string pasta;
    private Config cfg;
    private readonly Estado estado;
    private readonly CancellationTokenSource fim;
    private readonly Prioridade prioridade = new();
    private readonly object trava = new();
    private readonly List<DateTime> lancamentos = [];
    private DateTime marco = DateTime.UtcNow;
    private DateTime? bloqueioDoMarco;
    private DateTime pausaAte = DateTime.MinValue;
    private int? sessaoVista;
    private int? appPid;
    private bool removido;
    /// <summary>Desligar em andamento ou feito: a volta não reaplica nada (senão o Tempo Real volta antes de o vigia sair).</summary>
    private bool desligando;

    internal Vigia(string pasta, CancellationTokenSource fim)
    {
        this.pasta = pasta;
        this.fim = fim;
        cfg = Config.Ler(pasta);
        estado = Estado.Ler(pasta);
    }

    /// <summary>Volta da hibernação (o "desligar" com inicialização rápida não reinicia o serviço).</summary>
    internal void Retomou()
    {
        lock (trava) marco = DateTime.UtcNow;
    }

    internal async Task Rodar()
    {
        Log.Escrever($"vigia ligado (pid {Environment.ProcessId}) para {cfg.Dominio}\\{cfg.Usuario}: {cfg.Exe}");
        Prioridade.LigarPrivilegio("SeIncreaseBasePriorityPrivilege");
        try { Sistema.LigarEnergia(estado, pasta); }
        catch (Exception e) { Log.Escrever($"energia: {e.Message}"); }
        var canal = Task.Run(() => new Canal(HostServico.Nome, Atender).Rodar(cfg.UsuarioSid, fim.Token));
        while (!fim.IsCancellationRequested)
        {
            lock (trava)
            {
                try { Passo(); }
                catch (Exception e) { Log.Escrever($"volta: {e.GetType().Name}: {e.Message}"); }
            }
            try { await Task.Delay(Intervalo, fim.Token); }
            catch (OperationCanceledException) { }
        }
        lock (trava) if (!removido && cfg.Prioridade) prioridade.Normalizar(cfg);
        try { await canal; }
        catch (Exception e) { Log.Escrever($"canal parou: {e.Message}"); }
        Log.Escrever("vigia parado");
    }

    private void Passo()
    {
        if (desligando) return;
        var sessao = Sessao.DoUsuario(cfg.UsuarioSid);
        if (sessao is null)
        {
            sessaoVista = null;
            appPid = null;
            return;
        }
        if (sessao.Id != sessaoVista)
        {
            sessaoVista = sessao.Id;
            if (DeveBloquear(Sistema.LogonLigado(estado), sessao.Logon, marco, bloqueioDoMarco))
            {
                bloqueioDoMarco = marco;
                Log.Escrever($"logon automático na sessão {sessao.Id}: bloqueando a tela antes de abrir o app");
                try
                {
                    Sessao.Bloquear(sessao.Id);
                    Thread.Sleep(3000); // a área de trabalho pode não estar pronta no primeiro pedido
                    Sessao.Bloquear(sessao.Id);
                }
                catch (Exception e)
                {
                    Log.Escrever($"bloqueio: {e.Message}");
                }
            }
        }
        var lista = Processos.Listar();
        var principal = Processos.AcharPrincipal(lista, cfg, sessao.Id, appPid);
        if (principal is { } pid)
        {
            appPid = pid;
            if (cfg.Prioridade) prioridade.Aplicar(lista, cfg, pid, sessao.Id);
            return;
        }
        appPid = null;
        var agora = DateTime.UtcNow;
        if (TrocaEmAndamento(cfg.MarcaTroca, agora) || !PodeLancar(agora)) return;
        lancamentos.Add(agora); // conta antes: abrir que sempre falha também entra no limite
        if (cfg.Atualizar) try { File.Delete(cfg.Exe + ".velho"); } catch { /* ainda em uso: fica para a próxima */ }
        appPid = Sessao.Lancar(sessao.Id, cfg.Exe, [.. cfg.Args, "--minimizado"], cfg.Cwd, cfg.Ambiente, cfg.Elevado);
        Log.Escrever($"app aberto (pid {appPid}) na sessão {sessao.Id}");
    }

    /// <summary>Bloqueia só no primeiro logon logo depois do boot/volta (não quando o usuário entra sozinho mais tarde).</summary>
    internal static bool DeveBloquear(bool logonAutomatico, DateTime? logon, DateTime marco, DateTime? bloqueioDoMarco) =>
        logonAutomatico && logon is { } l && bloqueioDoMarco != marco && l >= marco.AddMinutes(-3) && l <= marco.AddMinutes(5);

    /// <summary>A troca de versão marca o arquivo antes de fechar o app; marca velha (app que não voltou) não segura.</summary>
    internal static bool TrocaEmAndamento(string marca, DateTime agora)
    {
        if (string.IsNullOrEmpty(marca)) return false;
        try
        {
            return File.Exists(marca) && agora - File.GetLastWriteTimeUtc(marca) <= TrocaMax;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>App que cai sem parar: no máximo 5 aberturas em 2 min, depois 1 min de pausa.</summary>
    private bool PodeLancar(DateTime agora)
    {
        if (agora < pausaAte) return false;
        lancamentos.RemoveAll((t) => agora - t > TimeSpan.FromMinutes(2));
        if (lancamentos.Count > 0 && agora - lancamentos[^1] < TimeSpan.FromSeconds(3)) return false;
        if (lancamentos.Count < 5) return true;
        pausaAte = agora.AddMinutes(1);
        Log.Escrever("o app caiu 5 vezes em 2 minutos: esperando 1 minuto antes de abrir de novo");
        return false;
    }

    private JsonObject Atender(JsonObject pedido)
    {
        lock (trava)
        {
            switch (pedido["acao"]?.GetValue<string>())
            {
                case "estado":
                    return new JsonObject { ["ok"] = true, ["logonAutomatico"] = Sistema.LogonLigado(estado), ["app"] = appPid, ["sessao"] = sessaoVista };
                case "senha":
                    return LigarLogon(pedido["senha"]?.GetValue<string>());
                case "desligar":
                    var falhas = Desligar();
                    return falhas.Count == 0 ? new JsonObject { ["ok"] = true } : Canal.Falha("erro", string.Join("; ", falhas));
                case "elevado" when cfg.Atualizar:
                    return MudarElevado(pedido);
                case "trocar" when cfg.Atualizar:
                    return Trocar(pedido);
                default:
                    return Canal.Falha("pedido-invalido");
            }
        }
    }

    /// <summary>
    /// "elevado" e "trocar" só valem vindos do processo que o vigia abriu: um programa
    /// qualquer da conta não consegue fazer o vigia abrir outro exe nem elevá-lo sem UAC.
    /// </summary>
    internal static bool DoApp(JsonObject pedido, int? appPid) =>
        appPid is { } pid && pedido["clientePid"] is JsonValue v && v.TryGetValue<int>(out var cliente) && cliente == pid;

    private JsonObject MudarElevado(JsonObject pedido)
    {
        if (!DoApp(pedido, appPid)) return Canal.Falha("negado");
        if (pedido["valor"] is not JsonValue v || !v.TryGetValue<bool>(out var valor)) return Canal.Falha("pedido-invalido");
        if (valor != cfg.Elevado)
        {
            Config.GravarElevado(pasta, valor);
            cfg = cfg with { Elevado = valor };
            Log.Escrever(valor ? "o app passa a abrir como administrador" : "o app passa a abrir sem elevar");
        }
        return new JsonObject { ["ok"] = true, ["elevavel"] = sessaoVista is { } s && Sessao.Elevavel(s) };
    }

    private JsonObject Trocar(JsonObject pedido)
    {
        if (!DoApp(pedido, appPid)) return Canal.Falha("negado");
        var arquivo = pedido["arquivo"]?.GetValue<string>() ?? "";
        var sha = pedido["sha256"]?.GetValue<string>() ?? "";
        if (sha.Length != 64) return Canal.Falha("pedido-invalido");
        if (Troca.Aplicar(arquivo, sha, cfg.Exe) is { } motivo)
        {
            Log.Escrever($"versão nova recusada ({motivo})");
            return Canal.Falha("recusado", motivo);
        }
        Log.Escrever("versão nova instalada; o app reabre ao sair");
        return new JsonObject { ["ok"] = true };
    }

    private JsonObject LigarLogon(string? senha)
    {
        if (string.IsNullOrEmpty(senha) || senha.Length > 256) return Canal.Falha("senha-errada");
        var c = Senha.Conferir(cfg.Usuario, cfg.Dominio, senha);
        if (!c.Ok) return Canal.Falha(c.Codigo ?? "erro", c.Mensagem);
        if (!string.Equals(c.Sid, cfg.UsuarioSid, StringComparison.OrdinalIgnoreCase)) return Canal.Falha("outra-conta");
        Sistema.LigarLogon(estado, pasta, cfg.Usuario, cfg.Dominio, senha);
        Log.Escrever("logon automático ligado (senha guardada como segredo LSA)");
        return new JsonObject { ["ok"] = true };
    }

    /// <summary>Saída de emergência: prioridade normal, desfaz tudo e se remove (sem UAC: dá para pedir do celular).</summary>
    private List<string> Desligar()
    {
        desligando = true;
        if (cfg.Prioridade) prioridade.Normalizar(cfg);
        // O outro vigia (mesma conta) ainda depende do logon automático e da energia: ficam.
        var outro = HostServico.OutroVigia(HostServico.Nome);
        if (outro) Log.Escrever("outro vigia segue instalado: logon automático e energia ficam com ele");
        var falhas = outro ? new List<string>() : Sistema.DesfazerTudo(estado, pasta);
        if (falhas.Count > 0)
        {
            // Continua ligado (o app cai no plano B como administrador); a volta segue cuidando do app.
            desligando = false;
            Log.Escrever($"desligar incompleto: {string.Join("; ", falhas)}");
            return falhas;
        }
        RemoverServico();
        removido = true;
        AgendarApagarPasta(pasta);
        Log.Escrever("modo serviço desligado: logon automático, segredo e energia desfeitos; serviço removido");
        fim.CancelAfter(500); // dá tempo da resposta sair pelo canal
        return falhas;
    }

    private static void RemoverServico()
    {
        var scm = OpenSCManagerW(null, null, SC_MANAGER_CONNECT);
        if (scm == IntPtr.Zero) throw new InvalidOperationException($"SCM indisponível (erro {Marshal.GetLastWin32Error()})");
        try
        {
            var servico = OpenServiceW(scm, HostServico.Nome, DELETE);
            if (servico == IntPtr.Zero) return;
            if (!DeleteService(servico)) Log.Escrever($"remover serviço: erro {Marshal.GetLastWin32Error()}");
            CloseServiceHandle(servico);
        }
        finally
        {
            CloseServiceHandle(scm);
        }
    }

    /// <summary>Só a pasta de um vigia nosso pode ser apagada (a do Agent Code ou a bin do suporte).</summary>
    internal static bool PastaApagavel(string alvo) =>
        alvo.EndsWith(@"\AgentCode\Vigia", StringComparison.OrdinalIgnoreCase) || alvo.EndsWith(@"\AgentCode\Suporte\bin", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// O exe em uso não se apaga: um cmd espera o vigia sair e apaga a pasta. No suporte, o
    /// exe que pediu o desligar segue aberto e fica na pasta até a próxima instalação.
    /// </summary>
    internal static void AgendarApagarPasta(string pasta)
    {
        var alvo = Path.GetFullPath(pasta).TrimEnd('\\');
        if (!PastaApagavel(alvo)) return;
        var pai = Path.GetDirectoryName(alvo)!;
        Process.Start(new ProcessStartInfo("cmd.exe", $"/d /c ping -n 4 127.0.0.1 >nul & rd /s /q \"{alvo}\" & rd \"{pai}\"")
        {
            CreateNoWindow = true,
            UseShellExecute = false,
            WorkingDirectory = Environment.SystemDirectory
        });
    }
}
