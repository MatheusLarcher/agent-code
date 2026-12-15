using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json.Nodes;

namespace AgentCode.Suporte;

/// <summary>
/// Ligar e desligar o segundo plano. Ligar: senha conferida pelo vigia (como o cliente),
/// UMA confirmação do UAC para este mesmo exe instalar (<see cref="Instalar"/>), e a senha
/// segue pelo pipe protegido do vigia. Desligar: o vigia se desfaz sozinho; se não
/// responder, o plano B é <see cref="Remover"/> como administrador.
/// </summary>
internal static class ServicoInstalar
{
    private const int UacCancelado = 1223;
    // Códigos de saída do exe elevado.
    internal const int SaidaOk = 0, SaidaArgumentos = 2, SaidaConflito = 3, SaidaSemAdmin = 4, SaidaFalhou = 5;

    /// <summary>Exe comum: liga. Devolve null se ligou; senão o que dizer ao cliente.</summary>
    internal static async Task<string?> LigarAsync(string senha, bool elevado, Action<string> andamento)
    {
        if (!Servico.VigiaEmbutido()) return "Esta versão do programa não traz o segundo plano. Baixe a versão nova.";
        andamento("Conferindo a senha…");
        var (conta, erro) = await Servico.ValidarSenhaAsync(senha);
        if (conta is null) return erro;
        if (Servico.Conflito(conta.Sid, Servico.SidDoAgentCode()) is { } conflito) return conflito;
        andamento("Confirme no aviso do Windows…");
        var saida = await ElevarAsync(Servico.ArgumentoInstalar, conta.Usuario, conta.Dominio, conta.Sid, elevado ? "1" : "0");
        if (saida != SaidaOk) return TextoDaSaida(saida);
        andamento("Guardando a senha no Windows…");
        var pronto = false;
        for (var i = 0; i < 30 && !pronto; i++)
        {
            pronto = Servico.Ok(await Servico.PedirAsync(new JsonObject { ["acao"] = "estado" }, 1000));
            if (!pronto) await Task.Delay(500);
        }
        var resposta = pronto ? await Servico.PedirAsync(new JsonObject { ["acao"] = "senha", ["senha"] = senha }, 20_000) : null;
        if (Servico.Ok(resposta)) return null;
        await DesligarAsync(); // nada fica meio ligado
        return pronto
            ? Servico.TextoDoCodigo(resposta?["codigo"]?.GetValue<string>(), resposta?["mensagem"]?.GetValue<string>())
            : "O segundo plano foi instalado mas não respondeu. Nada ficou ligado; tente de novo.";
    }

    /// <summary>Desliga: serviço, logon automático e segredo. Devolve null se desligou.</summary>
    internal static async Task<string?> DesligarAsync()
    {
        if (!Servico.Instalado()) return null;
        if (Servico.Ok(await Servico.PedirAsync(new JsonObject { ["acao"] = "desligar" }, 15_000)))
        {
            for (var i = 0; i < 30; i++)
            {
                if (!Servico.Instalado()) return null;
                await Task.Delay(500);
            }
        }
        // Plano B (o vigia não respondeu): a limpeza como administrador.
        var saida = await ElevarAsync(Servico.ArgumentoRemover);
        return saida == SaidaOk ? null : TextoDaSaida(saida);
    }

    private static string TextoDaSaida(int saida) => saida switch
    {
        UacCancelado => "Você não confirmou no aviso do Windows. Nada mudou.",
        SaidaConflito => Servico.TextoConflito,
        SaidaSemAdmin => "O Windows não deu a permissão de administrador. Nada mudou.",
        _ => $"Não foi possível concluir (código {saida}). Nada mudou."
    };

    /// <summary>Reabre este exe como administrador (UAC) só para instalar ou remover; devolve o código de saída.</summary>
    private static async Task<int> ElevarAsync(params string[] args)
    {
        var info = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = true, Verb = "runas" };
        foreach (var a in args) info.ArgumentList.Add(a);
        try
        {
            using var filho = Process.Start(info);
            if (filho is null) return SaidaFalhou;
            await filho.WaitForExitAsync().WaitAsync(TimeSpan.FromMinutes(3));
            return filho.ExitCode;
        }
        catch (Win32Exception erro) when (erro.NativeErrorCode == UacCancelado)
        {
            return UacCancelado;
        }
        catch
        {
            return SaidaFalhou;
        }
    }

    // ---- Lado elevado ---------------------------------------------------------------

    /// <summary>
    /// <c>--instalar-servico usuário domínio sid 0|1</c>, como administrador: copia este exe e o
    /// vigia para a pasta protegida (só SYSTEM e administradores escrevem: o serviço roda como
    /// SYSTEM), grava o vigia.json e cria o serviço com recuperação automática.
    /// </summary>
    internal static int Instalar(string[] args)
    {
        if (args is not [_, var usuario, var dominio, var sid, var elevado and ("0" or "1")]
            || !Servico.SidRe().IsMatch(sid) || !Nome(usuario) || !Nome(dominio))
            return SaidaArgumentos;
        if (!Nativo.EhAdministrador()) return SaidaSemAdmin;
        if (Servico.Conflito(sid, Servico.SidDoAgentCode()) is not null) return SaidaConflito;
        try
        {
            var bin = Servico.PastaBin();
            PowerShell($"$s = Get-Service -Name '{Servico.Nome}' -ErrorAction SilentlyContinue\n" +
                $"if ($s) {{ if ($s.Status -ne 'Stopped') {{ Stop-Service -Name '{Servico.Nome}' -Force -ErrorAction SilentlyContinue }}; sc.exe delete '{Servico.Nome}' | Out-Null; Start-Sleep -Milliseconds 800 }}\nexit 0");
            PastaProtegida(bin);
            var exe = Path.Combine(bin, Servico.NomeDoExe);
            if (!string.Equals(Path.GetFullPath(Environment.ProcessPath!), Path.GetFullPath(exe), StringComparison.OrdinalIgnoreCase))
                Gravar(exe, (destino) => File.Copy(Environment.ProcessPath!, destino, true));
            var vigia = Path.Combine(bin, Servico.NomeDoVigia);
            Gravar(vigia, Servico.ExtrairVigia);
            File.WriteAllText(Path.Combine(bin, "vigia.json"), Servico.ConfigDoVigia(bin, new ContaWindows(usuario, dominio, sid), elevado == "1"), new UTF8Encoding(false));
            PowerShell($"$ErrorActionPreference = 'Stop'\n" +
                $"New-Service -Name '{Servico.Nome}' -BinaryPathName ('\"' + '{Aspas(vigia)}' + '\" servico {Servico.Nome}') " +
                "-DisplayName 'Agent Code Suporte - segundo plano' " +
                "-Description 'Abre o Agent Code Suporte sozinho na conta do cliente, mesmo sem ninguém entrar no Windows.' -StartupType Automatic | Out-Null\n" +
                $"sc.exe failure '{Servico.Nome}' reset= 86400 actions= restart/3000/restart/3000/restart/10000 | Out-Null\n" +
                $"Start-Service -Name '{Servico.Nome}'");
            return SaidaOk;
        }
        catch
        {
            return SaidaFalhou;
        }
    }

    /// <summary><c>--remover-servico</c>, como administrador: o plano B do desligar.</summary>
    internal static int Remover()
    {
        if (!Nativo.EhAdministrador()) return SaidaSemAdmin;
        var bin = Servico.PastaBin();
        var vigia = Path.Combine(bin, Servico.NomeDoVigia);
        try
        {
            PowerShell($"$s = Get-Service -Name '{Servico.Nome}' -ErrorAction SilentlyContinue\n" +
                $"if ($s) {{ Stop-Service -Name '{Servico.Nome}' -Force -ErrorAction SilentlyContinue; sc.exe delete '{Servico.Nome}' | Out-Null }}\nexit 0");
            if (File.Exists(vigia))
            {
                using var limpar = Process.Start(new ProcessStartInfo(vigia) { ArgumentList = { "limpar", bin, Servico.Nome }, CreateNoWindow = true, UseShellExecute = false });
                limpar?.WaitForExit(60_000);
                if (limpar?.ExitCode is not 0) return SaidaFalhou;
            }
            try { Directory.Delete(bin, true); } catch { /* o exe aberto fica até a próxima instalação */ }
            return Servico.Instalado() ? SaidaFalhou : SaidaOk;
        }
        catch
        {
            return SaidaFalhou;
        }
    }

    private static bool Nome(string s) => s.Length is > 0 and <= 256 && !s.Any(char.IsControl) && !s.Contains('\'');

    private static string Aspas(string s) => s.Replace("'", "''");

    /// <summary>Grava no destino; se o arquivo antigo estiver em uso, ele é renomeado antes (exe aberto pode ser renomeado).</summary>
    private static void Gravar(string destino, Action<string> escrever)
    {
        try { escrever(destino); return; }
        catch (IOException) { File.Move(destino, destino + ".velho", true); }
        escrever(destino);
    }

    /// <summary>Sem herança: SYSTEM e Administradores com controle total, Usuários só leem e executam.</summary>
    private static void PastaProtegida(string pasta)
    {
        var info = Directory.CreateDirectory(pasta);
        var regras = new DirectorySecurity();
        regras.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        void Dar(WellKnownSidType quem, FileSystemRights direitos) => regras.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(quem, null),
            direitos, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        Dar(WellKnownSidType.LocalSystemSid, FileSystemRights.FullControl);
        Dar(WellKnownSidType.BuiltinAdministratorsSid, FileSystemRights.FullControl);
        Dar(WellKnownSidType.BuiltinUsersSid, FileSystemRights.ReadAndExecute);
        info.SetAccessControl(regras);
    }

    // Sem serviço instalado o Get-Service falha calado e o powershell sairia com 1: por isso os
    // roteiros que só limpam terminam em "exit 0".
    private static void PowerShell(string script)
    {
        var codificado = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"))
        {
            ArgumentList = { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", codificado },
            CreateNoWindow = true, UseShellExecute = false
        };
        using var ps = Process.Start(info) ?? throw new InvalidOperationException("o PowerShell não abriu");
        if (!ps.WaitForExit(120_000) || ps.ExitCode != 0) throw new InvalidOperationException($"o PowerShell falhou ({(ps.HasExited ? ps.ExitCode : -1)})");
    }
}
