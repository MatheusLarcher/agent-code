using System.Security.Cryptography;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using static AgentCode.Suporte.AutoTeste;
using static AgentCode.Suporte.AutoTesteJanela;
using CheckBox = System.Windows.Controls.CheckBox;
using Size = System.Windows.Size;

namespace AgentCode.Suporte;

/// <summary>
/// Parte do <c>--self-test</c>: "confiar neste PC". Entra sem perguntar só com o segredo
/// certo e só com os recursos marcados; segredo errado cai na pergunta normal; Desativar
/// derruba a sessão daquele PC; e a janela leva cada clique até o estado gravado.
/// </summary>
internal static class AutoTesteConfianca
{
    private const string Id = "tecnico-de-teste-0123456789";
    private const string Segredo = "segredo-do-tecnico-de-teste_0123456789-abcdef";
    private const string Tela = Contrato.RecursoTela, Comandos = Contrato.RecursoComandos, Arquivos = Contrato.RecursoArquivos;

    private static string Hash(string segredo) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(segredo))).ToLowerInvariant();
    private static Credencial Certa => new(Id, Hash(Segredo));
    private static Confianca Nova(string[] recursos, string id = Id)
        => new(id, Hash(Segredo), "PC-TECNICO", "Maria", recursos, DateTime.Now.AddDays(-2), null);

    /// <summary>Os testes dividem a pasta de estado: cada um sai sem deixar confiança.</summary>
    private static void Limpar(Nucleo nucleo)
    {
        foreach (var confia in nucleo.Estado.Confiancas) nucleo.Estado.Desativar(confia.Id);
    }

    internal static Task Aceita()
    {
        using var nucleo = new Nucleo();
        try
        {
            var sessao = nucleo.Sessao;
            nucleo.Estado.Confiar(Nova([Tela, Arquivos, Contrato.RecursoChrome, Contrato.RecursoAdministrador]));
            sessao.DefinirFase(Fase.Aguardando);
            var entrou = nucleo.Elo.EntrarSeConfia("Maria", Certa);
            Confere(entrou is { } e && sessao.Fase == Fase.Ativa && sessao.ConfereToken(e.Token) && !sessao.PedidoAberto, "o segredo certo não abriu a sessão sem perguntar");
            Confere(sessao.Recurso(Tela) == EstadoRecurso.Ligado && sessao.Recurso(Arquivos) == EstadoRecurso.Ligado, "recurso marcado não veio ligado");
            Confere(sessao.Recurso(Comandos) == EstadoRecurso.Desligado, "básico não marcado deveria vir desligado");
            Confere(sessao.Recurso(Contrato.RecursoChrome) == EstadoRecurso.Ligado && sessao.Recurso(Contrato.RecursoCelular) == EstadoRecurso.Travado, "extras fora do que foi marcado");
            Confere(sessao.Recurso(Contrato.RecursoAdministrador) == (sessao.Admin ? EstadoRecurso.Ligado : EstadoRecurso.Travado),
                "administrador sem perguntar só vale com o programa já elevado");
            Confere(sessao.NomeDoPc == "PC-TECNICO" && nucleo.Estado.Confiancas.Single().UltimoAcesso is not null, "não marcou o último acesso");
            var registro = string.Join("\n", sessao.LerRegistro().Select((linha) => linha.Texto));
            Confere(registro.Contains("PC-TECNICO (Maria) entrou sem perguntar: Tela, Arquivos, Chrome, Administrador"), $"o registro não anotou a entrada: {registro}");
            Confere(!registro.Contains(Hash(Segredo)) && !registro.Contains(Segredo) && !registro.Contains(Id), "o registro anotou a credencial");
            Confere(nucleo.Elo.EntrarSeConfia("Maria", Certa) is null, "entrou por cima de uma sessão em curso");
        }
        finally { Limpar(nucleo); }
        return Task.CompletedTask;
    }

    internal static async Task SegredoErrado()
    {
        using var nucleo = new Nucleo();
        try
        {
            var sessao = nucleo.Sessao;
            nucleo.Estado.Confiar(Nova([Tela, Comandos, Arquivos]));
            sessao.DefinirFase(Fase.Aguardando);
            var errada = new Credencial(Id, Hash(Segredo + "x"));
            Confere(nucleo.Elo.EntrarSeConfia("Maria", errada) is null && sessao.Fase == Fase.Aguardando, "segredo errado entrou sem perguntar");
            Confere(nucleo.Elo.EntrarSeConfia("Maria", new Credencial("outro-tecnico-0123456789", Hash(Segredo))) is null, "id desconhecido entrou");
            Confere(nucleo.Elo.EntrarSeConfia("Maria", null) is null, "sem credencial entrou");
            Confere(nucleo.Estado.Confere(Id, Hash(Segredo).ToUpperInvariant()) is null, "aceitou hash fora do formato");
            Confere(nucleo.Estado.Confiancas.Single().UltimoAcesso is null, "tentativa errada contou como acesso");
            // Errado não é recusa: o cliente decide na pergunta de sempre.
            var pergunta = sessao.PedirAcesso("p", "Maria", "PC-TECNICO", errada);
            Confere(sessao.Fase == Fase.PedidoAcesso && sessao.PedidoAberto, "segredo errado não caiu na pergunta normal");
            sessao.Responder(false);
            Confere(!await pergunta && sessao.Credencial is null && sessao.PcTecnico == "", "a recusa guardou a credencial do pedido");
        }
        finally { Limpar(nucleo); }
    }

    internal static async Task Desativar()
    {
        using var nucleo = new Nucleo();
        try
        {
            var sessao = nucleo.Sessao;
            const string outro = "outro-tecnico-0123456789";
            nucleo.Estado.Confiar(Nova([Tela, Comandos, Arquivos]));
            nucleo.Estado.Confiar(Nova([Tela], outro));
            sessao.DefinirFase(Fase.Aguardando);
            var token = nucleo.Elo.EntrarSeConfia("Maria", Certa)?.Token ?? "";
            await nucleo.DesativarAsync(outro);
            Confere(sessao.Fase == Fase.Ativa && sessao.ConfereToken(token), "desativar outro PC derrubou esta sessão");
            await nucleo.DesativarAsync(Id);
            Confere(nucleo.Estado.Confiancas.Count == 0 && sessao.Fase != Fase.Ativa && !sessao.ConfereToken(token), "Desativar não derrubou a sessão daquele PC");
            Confere(sessao.LerRegistro().Any((linha) => linha.Texto == "O cliente desativou o acesso sem perguntar de PC-TECNICO (Maria)"), "o registro não anotou o Desativar");

            // Confiar guarda o hash do pedido, com o que foi marcado, e sobrevive a reabrir.
            sessao.DefinirFase(Fase.Aguardando);
            var clique = sessao.PedirAcesso("p", "Maria", "PC-TECNICO", Certa);
            sessao.Responder(true);
            Confere(await clique, "Permitir não permitiu");
            sessao.Ativar();
            await nucleo.ConfiarAsync([Arquivos, Tela]);
            var salva = nucleo.Estado.Confiancas.Single();
            Confere(salva.Id == Id && salva.Hash == Certa.Hash && salva.PcTecnico == "PC-TECNICO" && salva.Tecnico == "Maria"
                && salva.Recursos.SequenceEqual([Tela, Arquivos]) && salva.UltimoAcesso is not null, "Confiar não guardou o que o cliente escolheu");
            Confere(new Estado((_) => { }).Confere(Id, Certa.Hash) is not null, "a confiança não sobreviveu a reabrir");
            sessao.Encerrar("teste");

            // Extra marcado no Confiar já vale nesta sessão, não só na próxima.
            sessao.DefinirFase(Fase.Aguardando);
            var outroClique = sessao.PedirAcesso("p2", "Maria", "PC-TECNICO", Certa);
            sessao.Responder(true);
            await outroClique;
            sessao.Ativar();
            await nucleo.ConfiarAsync([Tela, Contrato.RecursoChrome, Contrato.RecursoAdministrador]);
            Confere(sessao.Recurso(Contrato.RecursoChrome) == EstadoRecurso.Ligado && sessao.Recurso(Contrato.RecursoCelular) == EstadoRecurso.Travado,
                "Chrome marcado no Confiar não ligou na sessão atual");
            Confere(sessao.Recurso(Contrato.RecursoAdministrador) == (sessao.Admin ? EstadoRecurso.Ligado : EstadoRecurso.Travado),
                "Administrador marcado no Confiar não seguiu o modo do programa");
            sessao.Encerrar("teste");
        }
        finally { Limpar(nucleo); }
    }

    internal static Task NaJanela() => NaThreadDeTela(TestarJanela);

    private static void TestarJanela()
    {
        using var nucleo = new Nucleo();
        try
        {
            var sessao = nucleo.Sessao;
            var janela = new Janela(nucleo);
            var raiz = (FrameworkElement)janela.Content;
            void Assentar()
            {
                Dispatcher.CurrentDispatcher.Invoke(() => { }, DispatcherPriority.ApplicationIdle);
                raiz.Measure(new Size(340, double.PositiveInfinity));
                raiz.Arrange(new Rect(raiz.DesiredSize));
                raiz.UpdateLayout();
            }
            bool Visivel(UIElement elemento) => elemento.Visibility == Visibility.Visible;

            Assentar();
            Confere(!Visivel(janela.Faixa), "faixa sem ninguém de confiança");
            sessao.UsarCodigo(nucleo.Estado.Codigo);
            sessao.DefinirFase(Fase.Aguardando);

            // Sem credencial não há como confiar: sem a caixa.
            _ = sessao.PedirAcesso("a", "Maria");
            Assentar();
            Confere(!Visivel(janela.MarcaConfiar) && janela.TituloPedido.Text == "Maria Quer Acessar Este Computador", "pedido sem credencial mostrou a caixa");
            Clicar(janela.PainelPedido, "Recusar");

            // Com credencial: a caixa vem marcada e o título diz o PC.
            var acesso = sessao.PedirAcesso("b", "Maria", "PC-TECNICO", Certa);
            Assentar();
            Confere(Visivel(janela.MarcaConfiar) && janela.MarcaConfiar.IsChecked == true
                && janela.TextoMarcaConfiar.Text == "Deixar PC-TECNICO entrar das próximas vezes sem perguntar", "a caixa de confiar não apareceu marcada");
            Confere(janela.TituloPedido.Text == "PC-TECNICO (Maria) Quer Acessar Este Computador", $"título do pedido: {janela.TituloPedido.Text}");
            Clicar(janela.PainelPedido, "Permitir");
            Confere(acesso.Result, "Permitir não permitiu");
            sessao.Ativar();
            Assentar();
            Confere(Visivel(janela.Veu) && janela.TituloConfiar.Text == "Confiar em PC-TECNICO?" && !janela.Paineis.IsEnabled, "a segunda confirmação não apareceu");
            var marcas = Todos<CheckBox>(janela.MarcasConfiar).ToList();
            Confere(marcas.Count == 6 && marcas.Take(3).All((m) => m.IsChecked == true) && marcas.Skip(3).All((m) => m.IsChecked == false),
                "Tela, Comandos e Arquivos marcados; Chrome, Celular e Administrador não");
            marcas[5].IsChecked = true;
            Assentar();
            Confere(Visivel(janela.AvisoAdmin) != sessao.Admin, "aviso do administrador errado");
            marcas[5].IsChecked = false;
            marcas[1].IsChecked = false; // o cliente tira Comandos
            Clicar(janela.Veu, "Confiar");
            Assentar();
            var salva = nucleo.Estado.Confiancas.Single();
            Confere(salva.Recursos.SequenceEqual([Tela, Arquivos]) && !Visivel(janela.Veu) && janela.Paineis.IsEnabled, "Confiar não guardou só o que foi marcado");

            // A faixa mostra quem entra sem perguntar; a bandeja diz o mesmo.
            Confere(Visivel(janela.Faixa), "a faixa não apareceu");
            var faixa = string.Join(" | ", Todos<TextBlock>(janela.ListaConfiancas).Select((t) => t.Text.Length > 0 ? t.Text : System.Windows.Automation.AutomationProperties.GetName(t)));
            Confere(faixa.Contains("PC-TECNICO (Maria) pode entrar a qualquer hora") && faixa.Contains("Tela, Arquivos · desde ") && faixa.Contains("último acesso hoje"),
                $"faixa: {faixa}");
            Confere(Janela.TextoDaBandeja(nucleo.Estado.Confiancas) == "Acesso Sem Perguntar Ativo: PC-TECNICO (Maria)", "dica da bandeja errada");

            // Desativar na faixa: um clique, sem confirmação, e a sessão daquele PC cai.
            Clicar(janela.ListaConfiancas, "Desativar");
            Assentar();
            Confere(nucleo.Estado.Confiancas.Count == 0 && sessao.Fase != Fase.Ativa && !Visivel(janela.Faixa), "Desativar na faixa não desativou");

            // "Só desta vez": a sessão segue e nada fica guardado.
            sessao.DefinirFase(Fase.Aguardando);
            acesso = sessao.PedirAcesso("c", "Maria", "PC-TECNICO", Certa);
            Assentar();
            Clicar(janela.PainelPedido, "Permitir");
            sessao.Ativar();
            Assentar();
            Clicar(janela.Veu, "Só Desta Vez");
            Assentar();
            Confere(nucleo.Estado.Confiancas.Count == 0 && sessao.Fase == Fase.Ativa && !Visivel(janela.Veu), "\"Só desta vez\" guardou a confiança");

            // Caixa desmarcada: sem segunda pergunta; o pedido seguinte volta marcado.
            sessao.Encerrar("teste", aindaConectado: true);
            Assentar();
            _ = sessao.PedirAcesso("d", "Maria", "PC-TECNICO", Certa);
            Assentar();
            janela.MarcaConfiar.IsChecked = false;
            Clicar(janela.PainelPedido, "Permitir");
            sessao.Ativar();
            Assentar();
            Confere(!Visivel(janela.Veu), "caixa desmarcada abriu a segunda confirmação");
            sessao.Encerrar("teste", aindaConectado: true);
            Assentar();
            _ = sessao.PedirAcesso("e", "Maria", "PC-TECNICO", Certa);
            Assentar();
            Confere(janela.MarcaConfiar.IsChecked == true, "o pedido seguinte não começou marcado");
            sessao.Encerrar("teste");

            var agora = new DateTime(2026, 12, 14, 15, 30, 0);
            var exemplo = new Confianca(Id, Certa.Hash, "PC", "M", [Tela, Comandos, Arquivos], new DateTime(2026, 12, 1), new DateTime(2026, 12, 14, 15, 2, 0));
            Confere(Janela.DetalheDaConfianca(exemplo, agora) == "Tela, Comandos, Arquivos · desde 01/12 · último acesso hoje 15:02", "detalhe da faixa fora do mockup");
            Confere(Janela.DetalheDaConfianca(exemplo with { UltimoAcesso = new DateTime(2026, 12, 13, 9, 5, 0) }, agora).EndsWith("último acesso ontem 09:05"), "\"ontem\" errado");

            var aviso = new Entrada("PC-TECNICO", () => { });
            ((FrameworkElement)aviso.Content).Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            Confere(aviso.Titulo.Text == "PC-TECNICO entrou neste computador", "aviso de canto errado");
        }
        finally { Limpar(nucleo); }
    }
}
