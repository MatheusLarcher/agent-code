using System.Runtime.InteropServices;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

/// <summary>Host de serviço do Windows direto no SCM (sem pacote NuGet).</summary>
internal static class HostServico
{
    internal const string Nome = "AgentCodeVigia";

    // Os delegates vão para código nativo: precisam viver enquanto o processo viver.
    private static ServiceMainProc? principal;
    private static HandlerEx? controle;
    private static IntPtr status;
    private static int checkpoint;
    private static Vigia? vigia;
    private static readonly CancellationTokenSource Fim = new();

    internal static int Rodar()
    {
        principal = ServiceMain;
        var tabela = new[]
        {
            new SERVICE_TABLE_ENTRY { lpServiceName = Nome, lpServiceProc = Marshal.GetFunctionPointerForDelegate(principal) },
            new SERVICE_TABLE_ENTRY()
        };
        if (StartServiceCtrlDispatcherW(tabela)) return 0;
        var erro = Marshal.GetLastWin32Error();
        Console.Error.WriteLine(erro == ERROR_FAILED_SERVICE_CONTROLLER_CONNECT
            ? "Este modo só roda como serviço do Windows (instalado pelo Agent Code)."
            : $"Falha ao iniciar o serviço (erro {erro}).");
        return 1;
    }

    private static void ServiceMain(int argc, IntPtr argv)
    {
        controle = Controle;
        status = RegisterServiceCtrlHandlerExW(Nome, controle, IntPtr.Zero);
        if (status == IntPtr.Zero) return;
        Informar(SERVICE_START_PENDING, 0, 10_000);
        var pasta = AppContext.BaseDirectory.TrimEnd('\\');
        Log.Pasta = pasta;
        try
        {
            vigia = new Vigia(pasta, Fim);
        }
        catch (Exception e)
        {
            Log.Escrever($"não deu para iniciar: {e.Message}");
            Informar(SERVICE_STOPPED, 0, 0, 1);
            return;
        }
        Informar(SERVICE_RUNNING, SERVICE_ACCEPT_STOP | SERVICE_ACCEPT_SHUTDOWN | SERVICE_ACCEPT_SESSIONCHANGE | SERVICE_ACCEPT_POWEREVENT, 0);
        try
        {
            vigia.Rodar().GetAwaiter().GetResult();
        }
        catch (Exception e)
        {
            Log.Escrever($"vigia caiu: {e}");
        }
        Informar(SERVICE_STOPPED, 0, 0);
    }

    private static int Controle(int codigo, int tipo, IntPtr dados, IntPtr contexto)
    {
        switch (codigo)
        {
            case SERVICE_CONTROL_STOP:
            case SERVICE_CONTROL_SHUTDOWN:
                Informar(SERVICE_STOP_PENDING, 0, 15_000);
                Fim.Cancel();
                return 0;
            case SERVICE_CONTROL_POWEREVENT:
                if (tipo == PBT_APMRESUMEAUTOMATIC) vigia?.Retomou();
                return 0;
            case SERVICE_CONTROL_SESSIONCHANGE:
            case SERVICE_CONTROL_INTERROGATE:
                return 0;
            default:
                return 120; // ERROR_CALL_NOT_IMPLEMENTED
        }
    }

    private static void Informar(int estado, int aceita, int espera, int saida = 0)
    {
        var s = new SERVICE_STATUS
        {
            dwServiceType = SERVICE_WIN32_OWN_PROCESS,
            dwCurrentState = estado,
            dwControlsAccepted = aceita,
            dwWin32ExitCode = saida == 0 ? 0 : 1066, // ERROR_SERVICE_SPECIFIC_ERROR
            dwServiceSpecificExitCode = saida,
            dwCheckPoint = estado is SERVICE_RUNNING or SERVICE_STOPPED ? 0 : ++checkpoint,
            dwWaitHint = espera
        };
        SetServiceStatus(status, ref s);
    }
}
