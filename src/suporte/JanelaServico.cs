using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Input;

namespace AgentCode.Suporte;

/// <summary>
/// "Abrir sozinho com o Windows" na janela do cliente: a chave, a senha do Windows (digitada
/// por ele, nunca guardada aqui), o aviso fixo de administrador e o reabrir no modo certo
/// quando uma confiança com Administrador entra ou sai.
/// </summary>
public partial class Janela
{
    private bool sincronizandoServico;
    private bool ocupadoServico;
    private bool reabrirPendente;

    private void MontarServico()
    {
        MarcarChave(Servico.Instalado());
        nucleo.ConfiancasMudaram += () => Dispatcher.BeginInvoke(() => _ = AjustarElevacaoAsync());
        StateChanged += (_, _) => TalvezReabrir(); // foi para a barra: agora pode reabrir no modo certo
        if (Servico.NoServico) _ = AjustarElevacaoAsync();
        AtualizarServico();
    }

    /// <summary>Aberto pelo vigia: janela minimizada na barra de tarefas, mais o ícone da bandeja.</summary>
    internal void ComecarNaBandeja()
    {
        WindowState = WindowState.Minimized;
        Show();
        AtualizarConfiancas();
    }

    private void AtualizarServico()
    {
        var emSessao = sessao.Fase is Fase.Ativa or Fase.PedidoAcesso;
        ChaveServico.IsEnabled = !ocupadoServico && !emSessao && Servico.VigiaEmbutido();
        var aviso = Servico.NoServico ? Servico.AvisoAdmin(nucleo.Estado.Confiancas, sessao.Admin) : null;
        AvisoElevado.Text = aviso ?? "";
        AvisoElevado.Visibility = aviso is null ? Visibility.Collapsed : Visibility.Visible;
        TalvezReabrir();
    }

    private void MarcarChave(bool ligada)
    {
        sincronizandoServico = true;
        ChaveServico.IsChecked = ligada;
        sincronizandoServico = false;
    }

    private void MostrarServico(string texto)
    {
        SituacaoServico.Text = texto;
        SituacaoServico.Visibility = texto.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void AoLigarServico(object sender, RoutedEventArgs e)
    {
        if (sincronizandoServico) return;
        MostrarServico("");
        CampoSenha.Clear();
        PainelSenha.Visibility = Visibility.Visible;
        CampoSenha.Focus();
    }

    private void FecharSenha()
    {
        CampoSenha.Clear();
        PainelSenha.Visibility = Visibility.Collapsed;
    }

    private void AoCancelarSenha(object sender, RoutedEventArgs e)
    {
        FecharSenha();
        MostrarServico("");
        MarcarChave(false);
    }

    private void AoTeclaNaSenha(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Enter) { e.Handled = true; AoConfirmarSenha(sender, e); }
        else if (e.Key == Key.Escape) { e.Handled = true; AoCancelarSenha(sender, e); }
    }

    private async void AoConfirmarSenha(object sender, RoutedEventArgs e)
    {
        if (ocupadoServico) return;
        var senha = CampoSenha.Password;
        if (senha.Length == 0)
        {
            MostrarServico("Digite a senha que você usa para entrar no Windows.");
            CampoSenha.Focus();
            return;
        }
        ocupadoServico = true;
        PainelSenha.IsEnabled = false;
        AtualizarServico();
        var elevar = Servico.DeveElevar(nucleo.Estado.Confiancas);
        var erro = await Task.Run(() => ServicoInstalar.LigarAsync(senha, elevar, (t) => Dispatcher.BeginInvoke(() => MostrarServico(t))));
        senha = "";
        CampoSenha.Clear();
        ocupadoServico = false;
        PainelSenha.IsEnabled = true;
        if (erro is not null)
        {
            MostrarServico(erro);
            AtualizarServico();
            CampoSenha.Focus();
            return;
        }
        FecharSenha();
        MostrarServico("Ligado. O programa passa a abrir sozinho e fica no ícone perto do relógio.");
        sessao.Registrar("O cliente ligou o segundo plano (abrir sozinho com o Windows)");
        await Task.Delay(2500);
        nucleo.SairParaReabrir(); // a cópia instalada (aberta pelo vigia) assume com o mesmo código
    }

    private async void AoDesligarServico(object sender, RoutedEventArgs e)
    {
        if (sincronizandoServico) return;
        if (PainelSenha.Visibility == Visibility.Visible)
        {
            FecharSenha(); // ainda não tinha ligado: só desiste
            MostrarServico("");
            return;
        }
        ocupadoServico = true;
        AtualizarServico();
        MostrarServico("Desligando…");
        var erro = await Task.Run(ServicoInstalar.DesligarAsync);
        ocupadoServico = false;
        if (erro is not null)
        {
            MarcarChave(Servico.Instalado());
            MostrarServico(erro);
            AtualizarServico();
            return;
        }
        Servico.NoServico = false;
        reabrirPendente = false;
        sessao.Registrar("O cliente desligou o segundo plano");
        if (Servico.ContinuarForaDaPasta())
        {
            nucleo.SairParaReabrir(); // a cópia temporária assume já; a pasta protegida some com o vigia
            return;
        }
        MostrarServico("Desligado. O programa não abre mais sozinho.");
        AtualizarConfiancas(); // a bandeja fica só se houver alguém de confiança
        AtualizarServico();
    }

    /// <summary>
    /// Confiança com Administrador entrou ou saiu: o vigia grava o modo; se este exe está no
    /// modo errado (e a conta é administradora), ele reabre fora de sessão.
    /// </summary>
    private async Task AjustarElevacaoAsync()
    {
        if (!Servico.NoServico) return;
        var quer = Servico.DeveElevar(nucleo.Estado.Confiancas);
        JsonObject? r = null;
        // Recém-reaberto como administrador: o vigia leva uma volta (2 s) para reconhecer este exe.
        for (var i = 0; i < 4; i++)
        {
            r = await Task.Run(() => Servico.PedirAsync(new JsonObject { ["acao"] = "elevado", ["valor"] = quer }, 5000));
            if (Servico.Ok(r) || r?["codigo"]?.GetValue<string>() != "negado") break;
            await Task.Delay(3000);
        }
        if (!Servico.Ok(r)) return;
        var elevavel = r!["elevavel"] is JsonValue v && v.TryGetValue<bool>(out var sim) && sim;
        reabrirPendente = Servico.DeveReabrir(quer, sessao.Admin, elevavel, Servico.ElevadoPeloUac);
        AtualizarServico();
    }

    private void TalvezReabrir()
    {
        var emUso = sessao.Fase is Fase.Ativa or Fase.PedidoAcesso || sessao.PedidoAberto || Veu.Visibility == Visibility.Visible;
        var naFrente = IsVisible && WindowState != WindowState.Minimized;
        if (!reabrirPendente || saindo || !Servico.PodeReabrirAgora(emUso, naFrente)) return;
        reabrirPendente = false;
        sessao.Registrar(sessao.Admin ? "Reabrindo sem administrador (nenhum PC de confiança tem essa permissão)" : "Reabrindo como administrador (um PC de confiança tem essa permissão)");
        nucleo.SairParaReabrir();
    }
}
