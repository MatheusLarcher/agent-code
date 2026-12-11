using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

internal sealed record Conferencia(bool Ok, string? Codigo = null, string? Mensagem = null, string? Sid = null);

/// <summary>
/// Confere a senha da conta com o próprio Windows (LogonUser). Códigos que o app
/// traduz (windows.ts › textoDoCodigo): senha-errada, sem-senha, hello, outra-conta.
/// </summary>
internal static class Senha
{
    private const int ERROR_LOGON_FAILURE = 1326, ERROR_ACCOUNT_RESTRICTION = 1327;

    internal static Conferencia Conferir(string usuario, string dominio, string senha)
    {
        if (TentarLogon(usuario, dominio, senha, out var sid, out var erro)) return new Conferencia(true, Sid: sid);
        if (erro == ERROR_LOGON_FAILURE)
        {
            // Só depois de errar: a conta aceita senha vazia? Então ela não tem senha.
            var vazia = TentarLogon(usuario, dominio, "", out _, out var erroVazia) || erroVazia == ERROR_ACCOUNT_RESTRICTION;
            return new Conferencia(false, vazia ? "sem-senha" : "senha-errada");
        }
        if (erro == ERROR_ACCOUNT_RESTRICTION) return new Conferencia(false, "sem-senha");
        return new Conferencia(false, "erro", new System.ComponentModel.Win32Exception(erro).Message);
    }

    private static bool TentarLogon(string usuario, string dominio, string senha, out string? sid, out int erro)
    {
        sid = null;
        erro = 0;
        if (!LogonUserW(usuario, dominio, senha, LOGON32_LOGON_INTERACTIVE, LOGON32_PROVIDER_DEFAULT, out var token))
        {
            erro = Marshal.GetLastWin32Error();
            return false;
        }
        try
        {
            sid = Sessao.SidDoToken(token);
            return true;
        }
        finally
        {
            CloseHandle(token);
        }
    }

    /// <summary>
    /// "Só Windows Hello" para conta Microsoft: o Windows esconde a entrada por senha e o
    /// logon automático não funciona. Conta local não é afetada pela opção.
    /// </summary>
    internal static bool SoHello(string usuario)
    {
        using var chave = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device");
        if (chave?.GetValue("DevicePasswordLessBuildVersion") is not int versao || versao != 2) return false;
        return ContaMicrosoft(usuario);
    }

    /// <summary>
    /// Conta local ligada a uma conta Microsoft (USER_INFO_24.internet_identity). Não usar
    /// rastros de login em apps (IdentityCRL): aparecem em conta local que só entrou no Office/Store.
    /// </summary>
    internal static bool ContaMicrosoft(string usuario)
    {
        if (NetUserGetInfo(null, usuario, 24, out var buffer) != 0 || buffer == IntPtr.Zero) return false;
        try
        {
            return Marshal.ReadInt32(buffer) != 0;
        }
        finally
        {
            NetApiBufferFree(buffer);
        }
    }

    /// <summary>
    /// `validar-senha`: roda como o usuário (sem elevação), lê a senha da entrada padrão
    /// e responde uma linha JSON com a conta. A senha nunca vai para argumento nem log.
    /// </summary>
    internal static int Validar()
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        var senha = (Console.In.ReadLine() ?? "").TrimEnd('\r');
        var eu = WindowsIdentity.GetCurrent();
        var nome = eu.Name;
        var barra = nome.IndexOf('\\');
        var dominio = barra > 0 ? nome[..barra] : ".";
        var usuario = barra > 0 ? nome[(barra + 1)..] : nome;
        var sid = eu.User?.Value ?? "";
        JsonObject resposta;
        if (SoHello(usuario))
            resposta = new JsonObject { ["ok"] = false, ["codigo"] = "hello" };
        else if (senha.Length == 0)
            resposta = new JsonObject { ["ok"] = false, ["codigo"] = "senha-errada" };
        else
        {
            var c = Conferir(usuario, dominio, senha);
            resposta = c.Ok && string.Equals(c.Sid, sid, StringComparison.OrdinalIgnoreCase)
                ? new JsonObject { ["ok"] = true, ["usuario"] = usuario, ["dominio"] = dominio, ["sid"] = sid }
                : new JsonObject { ["ok"] = false, ["codigo"] = c.Ok ? "outra-conta" : c.Codigo, ["mensagem"] = c.Mensagem };
        }
        Console.Out.WriteLine(resposta.ToJsonString());
        Console.Out.Flush();
        return 0;
    }
}
