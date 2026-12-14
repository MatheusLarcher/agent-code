using Microsoft.Win32;

namespace AgentCode.Vigia;

/// <summary>
/// AgentCode.Vigia.exe —
///   servico [nome]          o serviço do Windows (LocalSystem); nome = serviço e pipe (padrão AgentCodeVigia)
///   validar-senha           confere a senha da conta (lida da entrada padrão), roda como o usuário
///   limpar &lt;pasta&gt; [nome]   plano B do desligar, como administrador: desfaz o que o vigia mudou
///   --teste-lsa             (administrador) grava, confere e apaga um segredo LSA de teste
///   --self-test             testes sem efeito no sistema
/// </summary>
internal static class Program
{
    private static int Main(string[] args)
    {
        var modo = args.Length > 0 ? args[0] : "";
        try
        {
            return modo switch
            {
                "servico" => HostServico.Rodar(args.Length > 1 ? args[1] : null),
                "validar-senha" => Senha.Validar(),
                "limpar" when args.Length > 1 => Limpar(args[1], args.Length > 2 ? args[2] : HostServico.Padrao),
                "--teste-lsa" => TesteLsa(),
                "--self-test" => SelfTest.Rodar(),
                _ => Uso()
            };
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"{e.GetType().Name}: {e.Message}");
            return 1;
        }
    }

    private static int Uso()
    {
        Console.Error.WriteLine("Uso: AgentCode.Vigia.exe servico [nome] | validar-senha | limpar <pasta> [nome] | --self-test");
        return 2;
    }

    /// <summary>Plano B do desligar (o vigia não respondeu): prioridade normal, logon automático e energia desfeitos.</summary>
    private static int Limpar(string pasta, string nome)
    {
        if (!HostServico.NomeValido(nome)) return Uso();
        Config? cfg = null;
        try { cfg = Config.Ler(pasta); }
        catch (Exception e) { Console.WriteLine($"sem vigia.json ({e.Message})"); }
        if (cfg?.Prioridade != false) new Prioridade().Normalizar(cfg);
        if (HostServico.OutroVigia(nome))
        {
            // O outro vigia (mesma conta) ainda usa o logon automático e a energia.
            Console.WriteLine("limpo (outro vigia segue instalado: logon automático e energia mantidos)");
            return 0;
        }
        var estado = Estado.Ler(pasta);
        if (estado.WinlogonAntes is null && cfg is not null && LogonApontaPara(cfg))
        {
            // estado.json perdido, mas o logon automático aponta para a conta do vigia: desfaz assim mesmo.
            estado.WinlogonAntes = new Dictionary<string, string?> { ["DefaultUserName"] = cfg.Usuario, ["DefaultDomainName"] = cfg.Dominio };
        }
        var falhas = Directory.Exists(pasta) ? Sistema.DesfazerTudo(estado, pasta) : DesfazerSemPasta(estado);
        foreach (var f in falhas) Console.WriteLine($"falhou: {f}");
        Console.WriteLine(falhas.Count == 0 ? "limpo" : "limpeza incompleta");
        return falhas.Count == 0 ? 0 : 1;
    }

    private static List<string> DesfazerSemPasta(Estado estado)
    {
        var temp = Directory.CreateTempSubdirectory("agentcode-vigia-").FullName;
        try { return Sistema.DesfazerTudo(estado, temp); }
        finally { Directory.Delete(temp, true); }
    }

    private static bool LogonApontaPara(Config cfg)
    {
        using var chave = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon");
        return chave?.GetValue("AutoAdminLogon") as string == "1"
            && string.Equals(chave.GetValue("DefaultUserName") as string, cfg.Usuario, StringComparison.OrdinalIgnoreCase);
    }

    private static int TesteLsa()
    {
        const string nome = "AgentCodeVigiaTeste";
        var valor = Guid.NewGuid().ToString("N");
        Sistema.GravarSegredo(nome, valor);
        var gravou = Sistema.SegredoExiste(nome, out var tamanho) && tamanho == valor.Length;
        Sistema.ApagarSegredo(nome);
        var apagou = !Sistema.SegredoExiste(nome, out _);
        Console.WriteLine($"LSA gravar={gravou} apagar={apagou}");
        return gravou && apagou ? 0 : 1;
    }
}
