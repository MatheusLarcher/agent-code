using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Threading;

namespace AgentCode.Suporte;

/// <summary>
/// Aviso pequeno no canto, acima da bandeja, quando um PC de confiança entra sem
/// perguntar. Não rouba o foco, some sozinho e tem o Desativar à mão.
/// </summary>
public partial class Entrada : Window
{
    private const int SomeEmSegundos = 12;
    private readonly Action desativar;
    private readonly DispatcherTimer prazo = new() { Interval = TimeSpan.FromSeconds(SomeEmSegundos) };

    internal Entrada(string pc, Action desativar)
    {
        this.desativar = desativar;
        InitializeComponent();
        Titulo.Text = $"{pc} entrou neste computador";
        AutomationProperties.SetName(LinkDesativar, $"Desativar {pc}");
        Loaded += (_, _) =>
        {
            var area = SystemParameters.WorkArea;
            Left = area.Right - ActualWidth - 4;
            Top = area.Bottom - ActualHeight - 64; // acima da barra pequena do suporte ativo
            prazo.Start();
            // Sem foco, a janela não é lida sozinha: o leitor de tela anuncia o título.
            UIElementAutomationPeer.CreatePeerForElement(Titulo)?.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        };
        // O cliente está lendo: o aviso não some debaixo do mouse.
        MouseEnter += (_, _) => prazo.Stop();
        MouseLeave += (_, _) => prazo.Start();
        prazo.Tick += (_, _) => Close();
        Closed += (_, _) => prazo.Stop();
        PreviewKeyDown += (_, evento) => { if (Automacao.Injetando) evento.Handled = true; };
    }

    private void AoDesativar(object sender, RoutedEventArgs e)
    {
        desativar();
        Close();
    }
}
