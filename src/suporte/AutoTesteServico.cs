using System.Diagnostics;
using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls.Primitives;
using static AgentCode.Suporte.AutoTeste;

namespace AgentCode.Suporte;

/// <summary>Parte do <c>--self-test</c>: o segundo plano ("Abrir sozinho com o Windows"), sem instalar nada.</summary>
internal static class AutoTesteServico
{
    private static readonly ContaWindows Ana = new("ana", "PC-ANA", "S-1-5-21-111-222-333-1001");

    private static Confianca Confia(string pc, params string[] recursos) =>
        new(Guid.NewGuid().ToString("N"), new string('a', 64), pc, "Técnico", recursos, DateTime.Now, null);

    internal static Task VigiaJson()
    {
        var bin = @"C:\ProgramData\AgentCode\Suporte\bin";
        var cfg = JsonNode.Parse(Servico.ConfigDoVigia(bin, Ana, elevado: true))!.AsObject();
        Confere(cfg["exe"]!.GetValue<string>() == Path.Combine(bin, "AgentCode-Suporte.exe"), "o vigia abre a cópia protegida do exe");
        Confere(cfg["args"]!.AsArray().Select((a) => a!.GetValue<string>()).SequenceEqual(["--servico"]), "o exe aberto pelo vigia recebe --servico");
        Confere(cfg["usuarioSid"]!.GetValue<string>() == Ana.Sid && cfg["usuario"]!.GetValue<string>() == "ana" && cfg["dominio"]!.GetValue<string>() == "PC-ANA", "conta no vigia.json");
        Confere(cfg["elevado"]!.GetValue<bool>() && !cfg["prioridade"]!.GetValue<bool>() && cfg["atualizar"]!.GetValue<bool>(),
            "suporte: elevado conforme a confiança, sem Tempo Real, aceita troca de versão");
        Confere(!JsonNode.Parse(Servico.ConfigDoVigia(bin, Ana, elevado: false))!["elevado"]!.GetValue<bool>(), "sem Administrador confiado não eleva");
        Confere(Servico.Nome == "AgentCodeSuporteVigia" && Servico.Nome != Servico.NomeAgentCode, "nome de serviço (e de pipe) próprio, separado do Agent Code");
        Confere(Servico.PastaBin().EndsWith(@"\AgentCode\Suporte\bin", StringComparison.OrdinalIgnoreCase), "binário fora da pasta de estado gravável");
        Confere(Servico.SidRe().IsMatch(Ana.Sid) && !Servico.SidRe().IsMatch("S-1-5-18") && !Servico.SidRe().IsMatch("x' ; rm"), "só SID de conta de verdade");
        Confere(ServicoInstalar.Instalar(["--instalar-servico", "ana", "PC", "S-1-5-18", "1"]) == ServicoInstalar.SaidaArgumentos, "instalar recusa SID de sistema");
        Confere(ServicoInstalar.Instalar(["--instalar-servico", "an'a", "PC", Ana.Sid, "1"]) == ServicoInstalar.SaidaArgumentos, "instalar recusa nome com aspas");
        Confere(ServicoInstalar.Instalar(["--instalar-servico", "ana", "PC", Ana.Sid, "talvez"]) == ServicoInstalar.SaidaArgumentos, "instalar recusa modo inválido");
        return Task.CompletedTask;
    }

    internal static Task QuandoElevar()
    {
        var comum = Confia("MATHEUS-2D", Contrato.RecursoTela, Contrato.RecursoComandos);
        var admin = Confia("SUPORTE-1", Contrato.RecursoTela, Contrato.RecursoAdministrador);
        Confere(!Servico.DeveElevar([]) && !Servico.DeveElevar([comum]), "sem Administrador confiado, abre normal");
        Confere(Servico.DeveElevar([comum, admin]), "com Administrador confiado, abre elevado");
        Confere(Servico.AvisoAdmin([comum, admin], elevado: true) == "Roda como administrador porque SUPORTE-1 tem permissão de Administrador", "aviso fixo com o PC");
        Confere(Servico.AvisoAdmin([admin, Confia("OUTRO", Contrato.RecursoAdministrador)], elevado: true)!.Contains("SUPORTE-1 e OUTRO têm"), "aviso com dois PCs");
        Confere(Servico.AvisoAdmin([admin], elevado: false) is null && Servico.AvisoAdmin([comum], elevado: true) is null, "sem elevar (ou sem Administrador) não há aviso");
        Confere(!Servico.DeveReabrir(quer: false, admin: true, elevavel: false, peloUac: false), "conta sempre administradora (Administrator nativa, UAC desligado) não fica reabrindo sem parar");
        Confere(Servico.DeveReabrir(quer: false, admin: true, elevavel: true, peloUac: false) && Servico.DeveReabrir(quer: false, admin: true, elevavel: false, peloUac: true),
            "administrador que veio da conta elevável ou do UAC volta ao normal");
        Confere(Servico.DeveReabrir(quer: true, admin: false, elevavel: true, peloUac: false) && !Servico.DeveReabrir(quer: true, admin: false, elevavel: false, peloUac: false),
            "só sobe para administrador em conta que pode elevar");
        Confere(!Servico.DeveReabrir(quer: true, admin: true, elevavel: true, peloUac: false) && !Servico.DeveReabrir(quer: false, admin: false, elevavel: true, peloUac: false), "já no modo certo, fica aberto");
        Confere(!Servico.PodeReabrirAgora(emUso: false, janelaNaFrente: true), "Desativar com a janela na frente não fecha o programa na cara do cliente");
        Confere(!Servico.PodeReabrirAgora(emUso: true, janelaNaFrente: false), "com sessão ou pergunta aberta não reabre");
        Confere(Servico.PodeReabrirAgora(emUso: false, janelaNaFrente: false), "minimizado e sem sessão, reabre no modo certo");
        return Task.CompletedTask;
    }

    internal static Task ContaDiferente()
    {
        Confere(Servico.Conflito(Ana.Sid, null) is null, "Agent Code sem modo serviço: liga");
        Confere(Servico.Conflito(Ana.Sid, Ana.Sid.ToLowerInvariant()) is null, "mesma conta: os dois convivem");
        Confere(Servico.Conflito(Ana.Sid, "S-1-5-21-111-222-333-1002") == Servico.TextoConflito, "outra conta: recusa com mensagem clara");
        Confere(!Servico.TextoConflito.Contains("Claude"), "mensagem sem nome de terceiro");
        return Task.CompletedTask;
    }

    internal static Task ConferirAtualizacao()
    {
        var pasta = Directory.CreateTempSubdirectory("suporte-atualizacao-").FullName;
        try
        {
            var atual = Environment.ProcessPath!;
            var pequeno = Path.Combine(pasta, "pequeno.exe");
            File.WriteAllBytes(pequeno, new byte[4096]);
            Confere(Atualizacao.Conferir(pequeno, atual) == "tamanho", "arquivo falso pequeno é recusado");
            var semVersao = Path.Combine(pasta, "sem-versao.exe");
            File.WriteAllBytes(semVersao, new byte[Atualizacao.Minimo + 1]);
            Confere(Atualizacao.Conferir(semVersao, atual) == "produto", "arquivo sem a marca do produto é recusado");
            var mesma = Path.Combine(pasta, "mesma.exe");
            File.Copy(atual, mesma);
            Confere(Atualizacao.Conferir(mesma, atual) is "versao" or "tamanho", "a mesma versão não conta como nova");
            Confere(Atualizacao.Intervalo == TimeSpan.FromHours(6), "falhou: tenta de novo em 6 h");
            Confere(Contrato.DownloadUrl.StartsWith("https://github.com/", StringComparison.Ordinal), "só baixa do endereço fixo, por HTTPS");
            var sessao = new Sessao();
            var tentativa = new Atualizacao(sessao, () => throw new InvalidOperationException("não podia sair"));
            Confere(tentativa.PodeAgora(), "sem sessão nem pedido, pode atualizar (aberto à mão também)");
            sessao.DefinirFase(Fase.Aguardando);
            sessao.PedirAcesso("pedido", "Teste");
            Confere(!tentativa.PodeAgora(), "com pedido de acesso na tela não troca de versão");
            var emUso = Path.Combine(pasta, "em-uso.exe");
            var novo = Path.Combine(pasta, "novo.exe");
            File.WriteAllText(emUso, "velho");
            File.WriteAllText(novo, "novo");
            Atualizacao.Trocar(novo, emUso);
            Confere(File.ReadAllText(emUso) == "novo" && File.ReadAllText(emUso + ".antigo") == "velho" && !File.Exists(novo), "aberto à mão: o novo entra no lugar e o antigo fica de lado");
            return Task.CompletedTask;
        }
        finally
        {
            Directory.Delete(pasta, true);
        }
    }

    internal static async Task VigiaDentroDoExe()
    {
        if (!Servico.VigiaEmbutido())
        {
            Console.WriteLine("        (vigia não embutido neste build: rode npm run servico-vigia:build antes)");
            return;
        }
        var pasta = Directory.CreateTempSubdirectory("suporte-vigia-").FullName;
        try
        {
            var vigia = Path.Combine(pasta, Servico.NomeDoVigia);
            Servico.ExtrairVigia(vigia);
            using var teste = Process.Start(new ProcessStartInfo(vigia, "--self-test") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true })!;
            var saida = await teste.StandardOutput.ReadToEndAsync();
            await teste.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(45));
            Confere(teste.ExitCode == 0 && saida.Contains("SELF-TEST OK"), $"o vigia embutido passa no autoteste dele: {saida.Trim()}");
            var (conta, erro) = await Servico.ValidarSenhaAsync("");
            Confere(conta is null && (erro == Servico.TextoDoCodigo("senha-errada") || erro == Servico.TextoDoCodigo("hello")), $"senha vazia recusada pelo vigia: {erro}");
        }
        finally
        {
            try { Directory.Delete(pasta, true); } catch { /* o vigia ainda saindo */ }
        }
    }

    internal static Task ChaveNaJanela() => AutoTesteJanela.NaThreadDeTela(() =>
    {
        using var nucleo = new Nucleo();
        var janela = new Janela(nucleo);
        var raiz = (FrameworkElement)janela.Content;
        var textos = AutoTesteJanela.Todos<System.Windows.Controls.TextBlock>(raiz).Select((t) => t.Text).ToList();
        Confere(textos.Contains("Abrir sozinho com o Windows"), "chave com o texto do mockup");
        Confere(textos.Contains("Fica em segundo plano, mesmo sem ninguém usar o computador. Pede a senha do Windows uma vez."), "explicação do mockup");
        var chave = (ToggleButton)raiz.FindName("ChaveServico");
        Confere(chave.IsChecked == Servico.Instalado(), "a chave mostra se o segundo plano está ligado");
        var senha = (UIElement)raiz.FindName("PainelSenha");
        if (chave.IsEnabled && chave.IsChecked != true)
        {
            chave.IsChecked = true;
            Confere(senha.Visibility == Visibility.Visible, "ligar a chave pede a senha do Windows");
            AutoTesteJanela.Clicar(senha, "Cancelar");
            Confere(senha.Visibility == Visibility.Collapsed && chave.IsChecked == false, "cancelar a senha volta a chave");
        }
        nucleo.Sessao.DefinirFase(Fase.Aguardando);
        nucleo.Sessao.PedirAcesso("pedido", "Teste");
        System.Windows.Threading.Dispatcher.CurrentDispatcher.Invoke(() => { }, System.Windows.Threading.DispatcherPriority.ApplicationIdle);
        Confere(!chave.IsEnabled, "durante um pedido de acesso a chave fica travada");
    });
}
