using System.Diagnostics;

namespace AgentCode.Vigia;

/// <summary>`--self-test`: confere as regras puras e as leituras do Windows sem mudar nada no sistema.</summary>
internal static class SelfTest
{
    private static int falhas;

    private static void Conferir(bool ok, string oque)
    {
        if (ok) return;
        falhas++;
        Console.Error.WriteLine($"FALHOU: {oque}");
    }

    internal static int Rodar()
    {
        LinhaDeComandoIdaEVolta();
        ConfigLida();
        ConfigDoSuporte();
        NomesDoServico();
        PedidosSoDoApp();
        TrocaConferida();
        Classificacao();
        Principal();
        Bloqueio();
        MarcaDeTroca();
        LeiturasDoWindows();
        Console.WriteLine(falhas == 0 ? "SELF-TEST OK" : $"SELF-TEST: {falhas} falha(s)");
        return falhas == 0 ? 0 : 1;
    }

    private static void LinhaDeComandoIdaEVolta()
    {
        string[] partes = [@"C:\Program Files\Agent Code\Agent Code.exe", "simples", "", "com espaço", "aspas\"no meio", @"barra\final\", @"C:\pasta com espaço\", "--minimizado"];
        var linha = LinhaDeComando.Montar(partes);
        var volta = LinhaDeComando.Separar(linha);
        Conferir(volta.SequenceEqual(partes), $"linha de comando ida e volta: {linha}");
        Conferir(LinhaDeComando.Citar("x") == "x", "argumento simples sem aspas");
    }

    private static void ConfigLida()
    {
        var cfg = Config.Interpretar("""
            {"exe":"C:\\app\\a.exe","args":["C:\\repo"],"cwd":"","ambiente":{"AGENT_CODE_DEV_DATA_DIR":"C:\\d"},
             "marcaTroca":"C:\\m","pastasAlta":["C:\\pg\\bin"],"usuario":"ana","dominio":"PC","usuarioSid":"S-1-5-21-1-2-3-1001"}
            """);
        Conferir(cfg.Exe == @"C:\app\a.exe" && cfg.Cwd == @"C:\app", "config: exe e cwd padrão");
        Conferir(cfg.Args.SequenceEqual([@"C:\repo"]) && cfg.PastasAlta.Length == 1, "config: listas");
        Conferir(cfg.Ambiente["agent_code_dev_data_dir"] == @"C:\d", "config: ambiente sem diferenciar maiúsculas");
        var falhou = false;
        try { Config.Interpretar("""{"exe":"a"}"""); }
        catch (InvalidDataException) { falhou = true; }
        Conferir(falhou, "config incompleta é recusada");
        Conferir(!cfg.Elevado && cfg.Prioridade && !cfg.Atualizar, "config do Agent Code: sem elevar, com prioridade, sem troca");
    }

    private static void ConfigDoSuporte()
    {
        var cfg = Config.Interpretar("""
            {"exe":"C:\\ProgramData\\AgentCode\\Suporte\\bin\\AgentCode-Suporte.exe","args":["--servico"],"usuario":"ana",
             "usuarioSid":"S-1-5-21-1-2-3-1001","elevado":true,"prioridade":false,"atualizar":true}
            """);
        Conferir(cfg.Elevado && !cfg.Prioridade && cfg.Atualizar, "config do suporte: elevado, sem prioridade, com troca");
        var pasta = Directory.CreateTempSubdirectory("vigia-cfg-").FullName;
        try
        {
            File.WriteAllText(Path.Combine(pasta, Config.Arquivo), """{"exe":"C:\\a.exe","usuario":"a","usuarioSid":"S-1-5-21-1-2-3-4","atualizar":true}""");
            Config.GravarElevado(pasta, true);
            var lida = Config.Ler(pasta);
            Conferir(lida.Elevado && lida.Atualizar && lida.Exe == @"C:\a.exe", "gravar elevado mantém o resto");
        }
        finally
        {
            Directory.Delete(pasta, true);
        }
    }

    private static void NomesDoServico()
    {
        Conferir(HostServico.NomeValido("AgentCodeVigia") && HostServico.NomeValido("AgentCodeSuporteVigia"), "nomes conhecidos aceitos");
        Conferir(!HostServico.NomeValido("Outro") && !HostServico.NomeValido(null) && !HostServico.NomeValido("agentcodevigia"), "nome desconhecido recusado");
        Conferir(HostServico.Nome == HostServico.Padrao, "sem argumento, o nome é o do Agent Code");
        Conferir(Vigia.PastaApagavel(@"C:\ProgramData\AgentCode\Suporte\bin") && Vigia.PastaApagavel(@"C:\ProgramData\AgentCode\Vigia"), "pastas dos vigias apagáveis");
        Conferir(!Vigia.PastaApagavel(@"C:\ProgramData\AgentCode\Suporte") && !Vigia.PastaApagavel(@"C:\Windows"), "outras pastas nunca");
    }

    private static void PedidosSoDoApp()
    {
        Conferir(Vigia.DoApp(new System.Text.Json.Nodes.JsonObject { ["clientePid"] = 42 }, 42), "pedido do app aceito");
        Conferir(!Vigia.DoApp(new System.Text.Json.Nodes.JsonObject { ["clientePid"] = 43 }, 42), "pedido de outro processo recusado");
        Conferir(!Vigia.DoApp(new System.Text.Json.Nodes.JsonObject { ["clientePid"] = 42 }, null), "sem app aberto, recusado");
    }

    private static void TrocaConferida()
    {
        var pasta = Directory.CreateTempSubdirectory("vigia-troca-").FullName;
        try
        {
            var falso = Path.Combine(pasta, "falso.exe");
            File.WriteAllBytes(falso, new byte[4096]);
            Conferir(Troca.Conferir(falso, new string('0', 64), Environment.ProcessPath!) == "tamanho", "arquivo pequeno demais recusado");
            File.WriteAllBytes(falso, new byte[Troca.Minimo + 10]);
            Conferir(Troca.Conferir(falso, new string('0', 64), Environment.ProcessPath!) == "hash", "hash diferente recusado");
            var mesmo = Path.Combine(pasta, "mesmo.exe");
            File.Copy(Environment.ProcessPath!, mesmo);
            string hash;
            using (var f = File.OpenRead(mesmo)) hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(f));
            Conferir(Troca.Conferir(mesmo, hash, Environment.ProcessPath!) is "versao" or "tamanho", "a mesma versão não troca");
            var exe = Path.Combine(pasta, "app.exe");
            File.WriteAllBytes(exe, [1, 2, 3]);
            Conferir(Troca.Aplicar(mesmo, hash, exe) is not null && File.ReadAllBytes(exe).Length == 3, "troca recusada deixa o exe intacto");
            Conferir(!File.Exists(exe + ".novo"), "troca recusada não deixa sobra");
        }
        finally
        {
            Directory.Delete(pasta, true);
        }
    }

    private static void Classificacao()
    {
        Conferir(Prioridade.Classificar(true, true, null, "a.exe", false) == Nivel.TempoReal, "principal = Tempo Real");
        Conferir(Prioridade.Classificar(false, true, "a.exe --type=renderer --x", "a.exe", true) == Nivel.TempoReal, "janela = Tempo Real");
        Conferir(Prioridade.Classificar(false, true, "a.exe --type=gpu-process", "a.exe", true) == Nivel.Alta, "GPU = Alta");
        Conferir(Prioridade.Classificar(false, false, null, "claude.exe", true) == Nivel.TempoReal, "CLI do agente = Tempo Real");
        Conferir(Prioridade.Classificar(false, false, null, "claude.exe", false) == Nivel.Alta, "claude.exe neto (comando) = Alta");
        Conferir(Prioridade.Classificar(false, false, null, "chrome.exe", true) == Nivel.Alta, "Chrome do agente = Alta");
        Conferir(Prioridade.Classe(Nivel.Normal) == Nativo.NORMAL_PRIORITY_CLASS, "normal");
        Conferir(Processos.DentroDe(@"C:\pg\bin\postgres.exe", @"C:\pg\bin\") && !Processos.DentroDe(@"C:\pg\bin2\x.exe", @"C:\pg\bin"), "pasta do Postgres");
    }

    private static void Principal()
    {
        var cfg = Config.Interpretar("""{"exe":"C:\\e\\electron.exe","args":["C:\\repo"],"usuario":"a","usuarioSid":"S-1-5-21-1-2-3-4"}""");
        Conferir(Processos.EhPrincipal(@"c:\E\electron.exe", @"""C:\e\electron.exe"" C:\repo --minimizado", cfg), "principal reconhecido");
        Conferir(!Processos.EhPrincipal(@"C:\e\electron.exe", @"electron.exe --type=renderer C:\repo", cfg), "filho do Electron não é o principal");
        Conferir(!Processos.EhPrincipal(@"C:\e\electron.exe", @"electron.exe C:\outro", cfg), "outra cópia (outra pasta) não é o principal");
        Conferir(!Processos.EhPrincipal(@"C:\x\electron.exe", @"electron.exe C:\repo", cfg), "outro executável não é o principal");
    }

    private static void Bloqueio()
    {
        var marco = new DateTime(2026, 12, 10, 8, 0, 0, DateTimeKind.Utc);
        Conferir(Vigia.DeveBloquear(true, marco.AddSeconds(40), marco, null), "logon logo depois do boot bloqueia");
        Conferir(!Vigia.DeveBloquear(false, marco.AddSeconds(40), marco, null), "sem logon automático não bloqueia");
        Conferir(!Vigia.DeveBloquear(true, marco.AddHours(-3), marco, null), "sessão antiga (ao ligar o modo) não bloqueia");
        Conferir(!Vigia.DeveBloquear(true, marco.AddMinutes(30), marco, null), "entrar sozinho mais tarde não bloqueia");
        Conferir(!Vigia.DeveBloquear(true, marco.AddSeconds(40), marco, marco), "bloqueia uma vez só por boot");
        Conferir(!Vigia.DeveBloquear(true, null, marco, null), "sem hora de logon não bloqueia");
    }

    private static void MarcaDeTroca()
    {
        var marca = Path.Combine(Path.GetTempPath(), $"vigia-troca-{Guid.NewGuid():N}");
        var agora = DateTime.UtcNow;
        Conferir(!Vigia.TrocaEmAndamento(marca, agora), "sem marca não segura");
        File.WriteAllText(marca, "");
        Conferir(Vigia.TrocaEmAndamento(marca, agora), "marca nova segura o relançamento");
        File.SetLastWriteTimeUtc(marca, agora.AddMinutes(-20));
        Conferir(!Vigia.TrocaEmAndamento(marca, agora), "marca velha não segura");
        File.Delete(marca);
        Conferir(!Vigia.TrocaEmAndamento("", agora), "marca vazia não segura");
    }

    private static void LeiturasDoWindows()
    {
        var eu = Process.GetCurrentProcess();
        var lista = Processos.Listar();
        var euNaLista = lista.FirstOrDefault((p) => p.Pid == eu.Id);
        Conferir(euNaLista is not null, "o próprio processo aparece na lista");
        var h = Processos.Abrir(eu.Id);
        Conferir(Processos.LinhaDeComando(h)?.Contains("--self-test") == true, "lê a linha de comando de um processo");
        Conferir(Processos.MesmoCaminho(Processos.Imagem(h), Environment.ProcessPath), "lê o caminho do executável");
        Conferir(Processos.Criacao(h) > 0, "lê a hora de criação");
        Nativo.CloseHandle(h);
        if (euNaLista is not null)
            Conferir(Processos.Descendentes(lista, euNaLista.Pai).Contains(eu.Id), "árvore: sou descendente do meu pai");
        if (Processos.Sessao(eu.Id) is { } sessao && sessao != 0 && Sessao.Horarios(sessao) is { } horarios)
        {
            // Confere os deslocamentos de WTSINFOW na máquina real.
            Conferir(Math.Abs((horarios.Atual - DateTime.UtcNow).TotalMinutes) < 5, $"WTSINFO CurrentTime coerente ({horarios.Atual:o})");
            Conferir(horarios.Logon is { } l && l <= DateTime.UtcNow.AddMinutes(1) && l > DateTime.UtcNow.AddDays(-400), "WTSINFO LogonTime coerente");
        }
        Conferir(!Senha.ContaMicrosoft("conta-que-nao-existe-vigia"), "conta inexistente não é conta Microsoft");
        Console.WriteLine($"(info) conta atual ligada a conta Microsoft: {Senha.ContaMicrosoft(Environment.UserName)}");
        Conferir(Sistema.LerAc(new Guid("381b4222-f694-41f0-9685-ff5bb260df2e"), Nativo.GUID_STANDBY_TIMEOUT) is not null, "lê o tempo para suspender (plano Equilibrado)");
    }
}
