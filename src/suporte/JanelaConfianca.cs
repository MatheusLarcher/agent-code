using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using Brush = System.Windows.Media.Brush;
using Button = System.Windows.Controls.Button;
using CheckBox = System.Windows.Controls.CheckBox;
using Formularios = System.Windows.Forms;

namespace AgentCode.Suporte;

/// <summary>
/// "Confiar neste PC" na janela do cliente: a caixa do pedido, a segunda confirmação com
/// os recursos, a faixa de quem entra sem perguntar (com o Desativar), o aviso de canto
/// e o ícone da bandeja enquanto houver alguém de confiança.
/// </summary>
public partial class Janela
{
    private const int TamanhoMaximoDaDica = 127; // limite do Windows para a dica do ícone da bandeja
    private readonly Dictionary<string, CheckBox> marcas = new();
    private Formularios.NotifyIcon? bandeja;
    private Entrada? entrada;

    private void MontarConfianca()
    {
        foreach (var recurso in Contrato.Recursos)
        {
            var marca = new CheckBox { Style = (Style)FindResource("Marca"), Background = (Brush)FindResource("Alerta"), Content = Sessao.Rotulo(recurso) };
            marca.Checked += (_, _) => AtualizarMarcas();
            marca.Unchecked += (_, _) => AtualizarMarcas();
            marcas[recurso] = marca;
            MarcasConfiar.Children.Add(marca);
        }
        nucleo.ConfiancasMudaram += () => Dispatcher.BeginInvoke(AtualizarConfiancas);
        nucleo.Elo.EntrouSemPerguntar += (confia) => Dispatcher.BeginInvoke(() => MostrarEntrada(confia));
        PreviewKeyDown += (_, evento) =>
        {
            if (evento.Handled || evento.Key != Key.Escape || Veu.Visibility != Visibility.Visible) return;
            evento.Handled = true;
            FecharVeu();
        };
        Loaded += (_, _) => AtualizarConfiancas(); // a bandeja só nasce com a janela de verdade
        AtualizarConfiancas();
    }

    /// <summary>Pedido de acesso de quem tem credencial: a caixa "Deixar ... sem perguntar".</summary>
    private void AtualizarPedido()
    {
        var pc = sessao.NomeDoPc;
        TituloPedido.Text = sessao.PcTecnico.Length > 0
            ? $"{sessao.PcTecnico} ({sessao.Tecnico}) Quer Acessar Este Computador"
            : $"{sessao.Tecnico} Quer Acessar Este Computador";
        MarcaConfiar.Visibility = sessao.Credencial is not null ? Visibility.Visible : Visibility.Collapsed;
        TextoMarcaConfiar.Text = $"Deixar {pc} entrar das próximas vezes sem perguntar";
    }

    // ---- Segunda confirmação ---------------------------------------------------------

    /// <summary>Permitir com a caixa marcada: a sessão já começou; agora "Confiar em ...?".</summary>
    private void AbrirVeu()
    {
        var pc = sessao.NomeDoPc;
        TituloConfiar.Text = $"Confiar em {pc}?";
        TextoConfiar.Text = $"{pc} poderá entrar neste computador a qualquer hora, sem pedir. Isso só para quando você clicar em Desativar.";
        foreach (var (recurso, marca) in marcas) marca.IsChecked = Contrato.RecursosBasicos.Contains(recurso);
        AtualizarMarcas();
        Veu.Visibility = Visibility.Visible;
        // Nada atrás do véu responde a mouse nem a teclado até ele escolher.
        Paineis.IsEnabled = false;
        Faixa.IsEnabled = false;
        marcas[Contrato.RecursoTela].Focus();
    }

    private void FecharVeu()
    {
        Veu.Visibility = Visibility.Collapsed;
        Paineis.IsEnabled = true;
        Faixa.IsEnabled = true;
        Paineis.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); // o foco não fica preso no véu fechado
    }

    private void AtualizarMarcas()
    {
        BotaoConfiar.IsEnabled = marcas.Values.Any((marca) => marca.IsChecked == true);
        AvisoAdmin.Visibility = marcas[Contrato.RecursoAdministrador].IsChecked == true && !sessao.Admin ? Visibility.Visible : Visibility.Collapsed;
    }

    private void AoSoDestaVez(object sender, RoutedEventArgs e) => FecharVeu();

    private void AoConfiar(object sender, RoutedEventArgs e)
    {
        var marcados = marcas.Where((par) => par.Value.IsChecked == true).Select((par) => par.Key).ToArray();
        FecharVeu();
        if (marcados.Length > 0) _ = nucleo.ConfiarAsync(marcados);
    }

    // ---- Faixa e bandeja ---------------------------------------------------------------

    private void AtualizarConfiancas()
    {
        var lista = nucleo.Estado.Confiancas;
        Faixa.Visibility = lista.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        ListaConfiancas.Children.Clear();
        var agora = DateTime.Now;
        foreach (var confia in lista) ListaConfiancas.Children.Add(LinhaDaFaixa(confia, agora));
        AtualizarBandeja(lista);
    }

    private DockPanel LinhaDaFaixa(Confianca confia, DateTime agora)
    {
        var linha = new DockPanel { Margin = new Thickness(0, 10, 0, 0) };
        var botao = new Button
        {
            Style = (Style)FindResource("Botao"), Content = "Desativar", MinHeight = 32, FontSize = 13,
            Padding = new Thickness(12, 0, 12, 0), Margin = new Thickness(10, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center
        };
        AutomationProperties.SetName(botao, $"Desativar {confia.PcTecnico}");
        var id = confia.Id;
        botao.Click += (_, _) => _ = nucleo.DesativarAsync(id);
        DockPanel.SetDock(botao, Dock.Right);
        linha.Children.Add(botao);

        var quem = new TextBlock { TextWrapping = TextWrapping.Wrap, FontSize = 13.5 };
        quem.Inlines.Add(new Run(confia.PcTecnico) { FontWeight = FontWeights.SemiBold });
        quem.Inlines.Add(new Run($" ({confia.Tecnico}) pode entrar a qualquer hora"));
        // Com Inlines o Text fica vazio: o leitor de tela (e o teste de ponta a ponta) lê este nome.
        AutomationProperties.SetName(quem, $"{confia.PcTecnico} ({confia.Tecnico}) pode entrar a qualquer hora");
        var textos = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        textos.Children.Add(quem);
        textos.Children.Add(new TextBlock
        {
            Text = DetalheDaConfianca(confia, agora), Foreground = (Brush)FindResource("Mudo"),
            FontSize = 12, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 2, 0, 0)
        });
        linha.Children.Add(textos);
        return linha;
    }

    /// <summary>"Tela, Comandos, Arquivos · desde 14/12 · último acesso hoje 15:02".</summary>
    internal static string DetalheDaConfianca(Confianca confia, DateTime agora)
    {
        var recursos = string.Join(", ", confia.Recursos.Select(Sessao.Rotulo));
        var texto = $"{recursos} · desde {confia.Desde:dd'/'MM}";
        if (confia.UltimoAcesso is not { } ultimo) return texto;
        var dia = ultimo.Date == agora.Date ? "hoje" : ultimo.Date == agora.Date.AddDays(-1) ? "ontem" : ultimo.ToString("dd'/'MM");
        return $"{texto} · último acesso {dia} {ultimo:HH':'mm}";
    }

    /// <summary>A dica do ícone da bandeja: o mesmo aviso da faixa, no limite do Windows.</summary>
    internal static string TextoDaBandeja(IReadOnlyList<Confianca> lista)
    {
        var texto = "Acesso Sem Perguntar Ativo: " + string.Join(", ", lista.Select((c) => $"{c.PcTecnico} ({c.Tecnico})"));
        return texto.Length <= TamanhoMaximoDaDica ? texto : texto[..(TamanhoMaximoDaDica - 1)] + "…";
    }

    private void AtualizarBandeja(IReadOnlyList<Confianca> lista)
    {
        if ((lista.Count == 0 && !Servico.NoServico) || saindo)
        {
            bandeja?.Dispose();
            bandeja = null;
            return;
        }
        // Autoteste: a janela nunca aparece, a bandeja também não. No segundo plano ela nasce sem janela.
        if (!IsLoaded && !Servico.NoServico) return;
        if (bandeja is null)
        {
            var menu = new Formularios.ContextMenuStrip();
            menu.Items.Add("Abrir", null, (_, _) => MostrarJanela());
            menu.Items.Add("Sair do Suporte", null, (_, _) => Encerrar());
            bandeja = new Formularios.NotifyIcon { Icon = IconeDoPrograma(), ContextMenuStrip = menu };
            bandeja.DoubleClick += (_, _) => MostrarJanela();
        }
        bandeja.Text = lista.Count > 0 ? TextoDaBandeja(lista) : "Agent Code Suporte: aberto em segundo plano";
        bandeja.Visible = true;
    }

    private static System.Drawing.Icon IconeDoPrograma()
    {
        try { return System.Drawing.Icon.ExtractAssociatedIcon(Environment.ProcessPath!) ?? System.Drawing.SystemIcons.Application; }
        catch { return System.Drawing.SystemIcons.Application; }
    }

    internal void MostrarJanela()
    {
        if (saindo) return;
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
    }

    /// <summary>
    /// O X com alguém de confiança: o programa fica (na bandeja) para ele poder entrar. Com a
    /// sessão ativa, minimiza: a barra pequena segue mostrando que há alguém no computador.
    /// </summary>
    private void Esconder()
    {
        if (sessao.Fase == Fase.Ativa) WindowState = WindowState.Minimized;
        else Hide();
    }

    /// <summary>Entrou sem perguntar: aviso de canto, e a barra pequena se a janela estava escondida.</summary>
    private void MostrarEntrada(Confianca confia)
    {
        AtualizarConfiancas(); // o "último acesso" mudou
        if (saindo) return;
        if (!IsVisible)
        {
            WindowState = WindowState.Minimized;
            Show();
            AtualizarPilula();
        }
        entrada?.Close();
        var aviso = new Entrada(confia.PcTecnico, () => _ = nucleo.DesativarAsync(confia.Id));
        aviso.Closed += (_, _) => { if (ReferenceEquals(entrada, aviso)) entrada = null; };
        entrada = aviso;
        aviso.Show();
    }

    private void FecharConfianca()
    {
        entrada?.Close();
        entrada = null;
        bandeja?.Dispose();
        bandeja = null;
    }
}
