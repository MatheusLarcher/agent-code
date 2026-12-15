using System.Windows;
using Application = System.Windows.Application;

namespace AgentCode.Suporte;

/// <summary>
/// As peças do exe, ligadas entre si: sessão, comandos, automação, ferramentas,
/// servidor MCP e o elo com o relay.
/// </summary>
internal sealed class Nucleo : IDisposable
{
    private readonly CancellationTokenSource vida = new();
    private volatile bool encerrando;

    internal Sessao Sessao { get; } = new();
    /// <summary>Código fixo e confianças deste computador.</summary>
    internal Estado Estado { get; }
    internal Comandos Comandos { get; } = new();
    internal Automacao Automacao { get; } = new();
    internal Extras Extras { get; }
    internal Ferramentas Ferramentas { get; }
    internal Mcp Mcp { get; }
    internal Elo Elo { get; }
    internal Atualizacao Atualizacao { get; }

    /// <summary>O exe reaberto como administrador assumiu a sessão: este deve sair.</summary>
    internal event Action? Sair;
    /// <summary>Ficou no Chrome uma extensão que não pôde ser removida: avisar o cliente.</summary>
    internal event Action? SobrouExtensao;

    /// <param name="raizDosExtras">Só nos testes: onde os recursos extras gravam, no lugar da pasta do suporte.</param>
    /// <param name="portasDoChrome">Só nos testes: portas da ponte (0 = qualquer porta livre).</param>
    /// <param name="origemDoAdb">Só nos testes: de onde baixar o adb e quem o assina. No exe é sempre o endereço oficial do Google.</param>
    /// <param name="adbFalso">Só nos testes: um adb que anota os argumentos, no lugar do processo de verdade.</param>
    internal Nucleo(string? raizDosExtras = null, int[]? portasDoChrome = null, OrigemDoAdb? origemDoAdb = null, ExecutorAdb? adbFalso = null)
    {
        Estado = new Estado(Sessao.Registrar);
        Extras = new Extras(raizDosExtras, portasDoChrome, origemDoAdb, adbFalso, (recurso) => Sessao.Recurso(recurso) == EstadoRecurso.Ligado);
        Ferramentas = new Ferramentas(Sessao,
        [
            .. new FerramentasSistema(Sessao, SairDepoisDeElevar, Extras.AoPermitirAsync).Criar(),
            .. new FerramentasJanelas(Automacao).Criar(),
            .. new FerramentasComando(Comandos).Criar(),
            .. FerramentasArquivos.Criar(),
            .. new FerramentasChrome(Extras.Chrome).Criar(),
            .. new FerramentasAndroid(Extras.Celular).Criar()
        ]);
        Mcp = new Mcp(Sessao, Ferramentas);
        Elo = new Elo(Sessao, Estado, Mcp.AtenderAsync);
        Atualizacao = new Atualizacao(Sessao, SairParaReabrir);
        Elo.PedidoAtualizar += () => _ = Atualizacao.TentarAsync(vida.Token);
        // A sessão segura a troca de versão: quando ela acaba, tenta na hora (não só em 6 h).
        Sessao.Acabou += () => _ = Atualizacao.TentarAsync(vida.Token);
        // Nada do que o técnico iniciou ou instalou sobrevive ao fim da sessão nem à chave desligada.
        Sessao.Acabou += Comandos.PararTudo;
        Sessao.Acabou += () => { if (!encerrando) Desfazer(null); };
        Sessao.RecursoMudou += (recurso, estado) =>
        {
            if (estado == EstadoRecurso.Ligado) return;
            if (recurso == Contrato.RecursoComandos) Comandos.PararTudo();
            if (Contrato.RecursosExtras.Contains(recurso)) Desfazer(recurso);
        };
    }

    internal void Iniciar()
    {
        _ = Task.Run(() => Elo.RodarAsync(vida.Token));
        Atualizacao.Iniciar(vida.Token);
    }

    /// <summary>Segundo plano: sai sem encerrar nada no relay; o vigia reabre (versão nova ou modo certo de administrador).</summary>
    internal void SairParaReabrir()
    {
        Elo.SairSemEncerrar();
        Sair?.Invoke();
    }

    /// <summary>Desfaz um recurso extra (ou todos) sem segurar quem chamou; avisa se sobrou algo.</summary>
    private void Desfazer(string? recurso) => _ = Task.Run(async () =>
    {
        if (!await Extras.LimparAsync(recurso)) return;
        Sessao.Registrar("Ficou no Chrome uma extensão sem função: pode ser removida em chrome://extensions");
        SobrouExtensao?.Invoke();
    });

    /// <summary>
    /// Botão Encerrar: só a sessão acaba (o token morre na hora, o que rodava para e o que
    /// foi instalado é desfeito); o programa fica aberto, aguardando com o mesmo código.
    /// </summary>
    internal async Task EncerrarSessaoAsync()
    {
        if (Sessao.Fase != Fase.Ativa) return;
        Sessao.Encerrar("O cliente encerrou a sessão", Elo.Conectado);
        try { await Elo.EncerrarSessaoAsync(); } catch { /* sem conexão: o relay larga sozinho */ }
    }

    /// <summary>Uma confiança entrou ou saiu: a faixa e a bandeja se redesenham.</summary>
    internal event Action? ConfiancasMudaram;

    /// <summary>
    /// "Confiar" no segundo diálogo: guarda o hash (nunca o segredo) do técnico desta sessão
    /// com os recursos marcados, e avisa o técnico e o relay.
    /// </summary>
    internal async Task ConfiarAsync(IEnumerable<string> marcados)
    {
        if (Sessao.Fase != Fase.Ativa || Sessao.Credencial is not { } credencial) return;
        var recursos = Contrato.Recursos.Where(marcados.Contains).ToArray();
        var pc = Sessao.NomeDoPc;
        var agora = DateTime.Now;
        Estado.Confiar(new Confianca(credencial.Id, credencial.Hash, pc, Sessao.Tecnico, recursos, agora, agora));
        Sessao.Registrar($"O cliente passou a confiar em {pc} ({Sessao.Tecnico}): {string.Join(", ", recursos.Select(Sessao.Rotulo))}");
        Sessao.LiberarMarcados(recursos); // o que ele marcou já vale agora, não só na próxima entrada
        ConfiancasMudaram?.Invoke();
        await Elo.AvisarConfiancaAsync("ligada", recursos, pc);
        await Elo.EnviarConfiaEmAsync();
    }

    /// <summary>
    /// Desativar: um clique, sem confirmação. A confiança sai; se aquele PC está na sessão,
    /// o técnico é avisado e a sessão cai.
    /// </summary>
    internal async Task DesativarAsync(string id)
    {
        if (Estado.Desativar(id) is not { } saiu) return;
        Sessao.Registrar($"O cliente desativou o acesso sem perguntar de {saiu.PcTecnico} ({saiu.Tecnico})");
        ConfiancasMudaram?.Invoke();
        await Elo.EnviarConfiaEmAsync();
        if (Sessao.Fase != Fase.Ativa || Sessao.Credencial?.Id != id) return;
        await Elo.AvisarConfiancaAsync("desligada", saiu.Recursos, saiu.PcTecnico); // antes do encerrar: o relay só avisa com a sessão viva
        await EncerrarSessaoAsync();
    }

    /// <summary>
    /// O cliente fechou o programa: avisa o técnico, derruba a sessão, para tudo e desfaz o
    /// que foi instalado, antes de o exe sair. Devolve verdadeiro se ficou uma extensão no Chrome.
    /// </summary>
    internal async Task<bool> EncerrarAsync()
    {
        encerrando = true;
        try { await Elo.EncerrarAsync(); } catch { /* sem conexão: encerra do mesmo jeito */ }
        Sessao.Encerrar("O cliente encerrou a sessão");
        var sobrou = false;
        try { sobrou = await Extras.LimparAsync().WaitAsync(TimeSpan.FromSeconds(15)); } catch { /* sai mesmo assim */ }
        vida.Cancel();
        return sobrou;
    }

    private void SairDepoisDeElevar() => _ = Task.Run(async () =>
    {
        await Task.Delay(1500); // a resposta da chamada sobe antes de este exe sair
        Extras.Largar(); // pastas, extensão e ponte passam para o exe elevado
        Elo.SairSemEncerrar();
        Sair?.Invoke();
    });

    public void Dispose()
    {
        vida.Cancel();
        Comandos.Dispose();
        Automacao.Dispose();
        Extras.Dispose();
    }
}

internal static class Program
{
    /// <summary>
    /// Argumentos: <c>--self-test [--sem-tela]</c> (autoteste, sem rede e sem janela);
    /// <c>--retomar</c>, usado pelo próprio exe ao se reabrir como administrador numa sessão
    /// que o cliente JÁ aceitou; <c>--servico --minimizado</c>, de quem o vigia abre (direto
    /// para a bandeja); e <c>--instalar-servico</c>/<c>--remover-servico</c>, que o próprio exe
    /// roda como administrador depois do UAC. Nenhum argumento e nenhuma variável aceita uma
    /// sessão: isso só acontece no clique do cliente (ou numa confiança que ele deu).
    /// </summary>
    [STAThread]
    private static int Main(string[] args)
    {
        if (args is ["--self-test"]) return AutoTeste.Rodar();
        if (args is ["--self-test", AutoTeste.SemTela]) return AutoTeste.Rodar(pularTela: true);
        if (args is [Servico.ArgumentoInstalar, ..]) return ServicoInstalar.Instalar(args);
        if (args is [Servico.ArgumentoRemover]) return ServicoInstalar.Remover();

        var retomar = args is [Elevacao.Argumento, _, ..];
        var continuar = args is [Servico.ArgumentoContinuar];
        Servico.NoServico = args.Contains(Servico.Argumento);
        Servico.ElevadoPeloUac = retomar;
        // Uma abertura por sessão do Windows: duas disputariam o mesmo código. A do vigia (e a
        // que continua depois de desligar o segundo plano) espera a anterior sair; a aberta à
        // mão só pede à que já está aberta que mostre a janela.
        using var unica = new Mutex(false, @"Local\AgentCodeSuporte");
        using var mostrar = Sinal();
        if (!retomar && !Pegar(unica, continuar ? 30_000 : 0))
        {
            if (!Servico.NoServico)
            {
                if (!continuar) mostrar?.Set();
                return 0;
            }
            if (!EsperarAVez(unica)) return 0; // trocou de versão enquanto esperava: o vigia abre a nova
        }

        using var nucleo = new Nucleo();
        if (retomar)
        {
            if (!Retomar(nucleo, args[1])) return 1;
        }
        else Extras.LimparSobras(); // sessão anterior derrubada sem o Encerrar

        var app = CriarApp();
        // Um erro de tela não pode tirar do cliente o botão Encerrar.
        app.DispatcherUnhandledException += (_, erro) => erro.Handled = true;
        var janela = new Janela(nucleo);
        if (Servico.NoServico && args.Contains("--minimizado")) janela.ComecarNaBandeja();
        else janela.Show();
        if (mostrar is not null)
            new Thread(() => { while (mostrar.WaitOne()) app.Dispatcher.BeginInvoke(janela.MostrarJanela); }) { IsBackground = true }.Start();
        nucleo.Iniciar();
        return app.Run();
    }

    private static bool Pegar(Mutex unica, int esperaMs)
    {
        try { return unica.WaitOne(esperaMs); }
        catch (AbandonedMutexException) { return true; } // a abertura anterior caiu sem soltar: agora é desta
    }

    /// <summary>
    /// Cópia do vigia com outra aberta à mão: em vez de sair e ser reaberta a cada 30 s (e
    /// nunca chegar à atualização), fica esperando sem tela e se atualiza no horário normal.
    /// Verdadeiro = a vez chegou (a outra fechou); falso = trocou de versão e deve sair.
    /// </summary>
    private static bool EsperarAVez(Mutex unica)
    {
        using var fim = new CancellationTokenSource();
        new Atualizacao(new Sessao(), fim.Cancel).Iniciar(fim.Token);
        while (!fim.IsCancellationRequested)
        {
            if (!Pegar(unica, 1000)) continue;
            fim.Cancel();
            return true;
        }
        return false;
    }

    /// <summary>"Mostre a janela": a abertura à mão avisa a que já está aberta (no segundo plano, escondida).</summary>
    private static EventWaitHandle? Sinal()
    {
        try { return new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\AgentCodeSuporte-mostrar"); }
        catch { return null; } // criado por uma abertura elevada: esta não alcança, e tudo bem
    }

    /// <summary>O aplicativo WPF com o tema (cores, botões, chaves) carregado.</summary>
    internal static Application CriarApp()
    {
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        app.Resources.MergedDictionaries.Add(new ResourceDictionary
        {
            Source = new Uri("/AgentCode.Suporte;component/Tema.xaml", UriKind.Relative)
        });
        return app;
    }

    /// <summary>Exe elevado: recebe a sessão do exe comum e a reassume no relay.</summary>
    private static bool Retomar(Nucleo nucleo, string canal)
    {
        var recebido = Task.Run(() => Elevacao.ReceberEstadoAsync(canal, CancellationToken.None)).GetAwaiter().GetResult();
        if (recebido is not { } entrega) return false;
        nucleo.Sessao.Assumir(entrega.Estado);
        nucleo.Extras.Retomar(nucleo.Sessao);
        nucleo.Elo.Retomada = entrega.Estado;
        nucleo.Elo.RetomadaConcluida += (ok) =>
        {
            _ = entrega.Responder(ok);
            // O relay não devolveu a sessão: o exe comum segue com ela, este sai.
            if (!ok) Application.Current?.Dispatcher.BeginInvoke(() => Application.Current.Shutdown(1));
        };
        return true;
    }
}
