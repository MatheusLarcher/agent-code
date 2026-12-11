using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using static AgentCode.Vigia.Nativo;

namespace AgentCode.Vigia;

/// <summary>
/// O que o modo serviço muda no Windows e como desfazer: logon automático (chaves do
/// Winlogon + senha como segredo LSA, nunca em texto puro) e o plano de energia (sem
/// suspender na tomada). Os valores de antes ficam no estado.json.
/// </summary>
internal static class Sistema
{
    private const string Winlogon = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon";
    private static readonly string[] ChavesWinlogon = ["AutoAdminLogon", "DefaultUserName", "DefaultDomainName"];
    internal const string SegredoLogon = "DefaultPassword";

    // ---- Logon automático ----

    internal static void LigarLogon(Estado estado, string pasta, string usuario, string dominio, string senha)
    {
        using var chave = Registry.LocalMachine.OpenSubKey(Winlogon, writable: true) ?? throw new InvalidOperationException("Winlogon ausente");
        if (estado.WinlogonAntes is null)
        {
            estado.WinlogonAntes = ChavesWinlogon.ToDictionary((k) => k, (k) => chave.GetValue(k) as string);
            estado.Gravar(pasta); // grava ANTES de mudar: uma queda no meio ainda sabe desfazer
        }
        GravarSegredo(SegredoLogon, senha);
        chave.SetValue("DefaultUserName", usuario, RegistryValueKind.String);
        chave.SetValue("DefaultDomainName", dominio, RegistryValueKind.String);
        chave.SetValue("AutoAdminLogon", "1", RegistryValueKind.String);
    }

    internal static bool LogonLigado(Estado estado) => estado.WinlogonAntes is not null;

    internal static void DesligarLogon(Estado estado, string pasta)
    {
        if (estado.WinlogonAntes is not { } antes) return;
        using (var chave = Registry.LocalMachine.OpenSubKey(Winlogon, writable: true))
        {
            if (chave is not null)
            {
                // Logon automático desligado sempre: o segredo some, então "1" de antes não valeria mais.
                chave.SetValue("AutoAdminLogon", "0", RegistryValueKind.String);
                foreach (var k in new[] { "DefaultUserName", "DefaultDomainName" })
                {
                    if (antes.GetValueOrDefault(k) is { } valor) chave.SetValue(k, valor, RegistryValueKind.String);
                    else chave.DeleteValue(k, throwOnMissingValue: false);
                }
            }
        }
        ApagarSegredo(SegredoLogon);
        estado.WinlogonAntes = null;
        estado.Gravar(pasta);
    }

    // ---- Segredo LSA ----

    internal static void GravarSegredo(string nome, string valor) => ComPolitica((politica) =>
    {
        var chave = Texto(nome);
        var dado = Marshal.StringToHGlobalUni(valor);
        try
        {
            var lsa = new LSA_UNICODE_STRING { Buffer = dado, Length = (ushort)(valor.Length * 2), MaximumLength = (ushort)(valor.Length * 2 + 2) };
            var ptr = Marshal.AllocHGlobal(Marshal.SizeOf<LSA_UNICODE_STRING>());
            try
            {
                Marshal.StructureToPtr(lsa, ptr, false);
                Conferir(LsaStorePrivateData(politica, ref chave, ptr), "gravar o segredo");
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }
        finally
        {
            Marshal.ZeroFreeGlobalAllocUnicode(dado);
            Marshal.FreeHGlobal(chave.Buffer);
        }
    });

    internal static void ApagarSegredo(string nome) => ComPolitica((politica) =>
    {
        var chave = Texto(nome);
        try
        {
            var status = LsaStorePrivateData(politica, ref chave, IntPtr.Zero);
            if (status != STATUS_OBJECT_NAME_NOT_FOUND) Conferir(status, "apagar o segredo");
        }
        finally
        {
            Marshal.FreeHGlobal(chave.Buffer);
        }
    });

    /// <summary>Só para conferir (teste): o segredo existe? Nunca devolve o valor.</summary>
    internal static bool SegredoExiste(string nome, out int tamanho)
    {
        var achou = false;
        var t = 0;
        ComPolitica((politica) =>
        {
            var chave = Texto(nome);
            try
            {
                if (LsaRetrievePrivateData(politica, ref chave, out var dado) != 0 || dado == IntPtr.Zero) return;
                achou = true;
                t = Marshal.PtrToStructure<LSA_UNICODE_STRING>(dado).Length / 2;
                LsaFreeMemory(dado);
            }
            finally
            {
                Marshal.FreeHGlobal(chave.Buffer);
            }
        });
        tamanho = t;
        return achou;
    }

    private static void ComPolitica(Action<IntPtr> acao)
    {
        var atributos = new LSA_OBJECT_ATTRIBUTES { Length = Marshal.SizeOf<LSA_OBJECT_ATTRIBUTES>() };
        Conferir(LsaOpenPolicy(IntPtr.Zero, ref atributos, POLICY_ALL_ACCESS, out var politica), "abrir a política LSA");
        try
        {
            acao(politica);
        }
        finally
        {
            LsaClose(politica);
        }
    }

    private static LSA_UNICODE_STRING Texto(string s) => new()
    {
        Buffer = Marshal.StringToHGlobalUni(s),
        Length = (ushort)(s.Length * 2),
        MaximumLength = (ushort)(s.Length * 2 + 2)
    };

    private static void Conferir(uint status, string oque)
    {
        if (status != 0) throw new Win32Exception(LsaNtStatusToWinError(status), $"LSA: não deu para {oque}");
    }

    // ---- Energia: na tomada, nunca suspender nem hibernar ----

    internal static void LigarEnergia(Estado estado, string pasta)
    {
        if (PowerGetActiveScheme(IntPtr.Zero, out var ptr) != 0) return;
        Guid esquema;
        try { esquema = Marshal.PtrToStructure<Guid>(ptr); }
        finally { LocalFree(ptr); }
        if (estado.EnergiaEsquema is null)
        {
            estado.EnergiaEsquema = esquema.ToString();
            estado.EnergiaStandby = LerAc(esquema, GUID_STANDBY_TIMEOUT);
            estado.EnergiaHiberna = LerAc(esquema, GUID_HIBERNATE_TIMEOUT);
            estado.Gravar(pasta);
        }
        EscreverAc(esquema, GUID_STANDBY_TIMEOUT, 0);
        EscreverAc(esquema, GUID_HIBERNATE_TIMEOUT, 0);
        PowerSetActiveScheme(IntPtr.Zero, ref esquema);
    }

    internal static void DesligarEnergia(Estado estado, string pasta)
    {
        if (estado.EnergiaEsquema is null || !Guid.TryParse(estado.EnergiaEsquema, out var esquema)) return;
        if (estado.EnergiaStandby is { } s) EscreverAc(esquema, GUID_STANDBY_TIMEOUT, s);
        if (estado.EnergiaHiberna is { } h) EscreverAc(esquema, GUID_HIBERNATE_TIMEOUT, h);
        if (PowerGetActiveScheme(IntPtr.Zero, out var ptr) == 0)
        {
            var ativo = Marshal.PtrToStructure<Guid>(ptr);
            LocalFree(ptr);
            if (ativo == esquema) PowerSetActiveScheme(IntPtr.Zero, ref esquema);
        }
        estado.EnergiaEsquema = null;
        estado.EnergiaStandby = null;
        estado.EnergiaHiberna = null;
        estado.Gravar(pasta);
    }

    internal static uint? LerAc(Guid esquema, Guid ajuste)
    {
        var sub = GUID_SLEEP_SUBGROUP;
        return PowerReadACValueIndex(IntPtr.Zero, ref esquema, ref sub, ref ajuste, out var valor) == 0 ? valor : null;
    }

    private static void EscreverAc(Guid esquema, Guid ajuste, uint valor)
    {
        var sub = GUID_SLEEP_SUBGROUP;
        var r = PowerWriteACValueIndex(IntPtr.Zero, ref esquema, ref sub, ref ajuste, valor);
        if (r != 0) Log.Escrever($"energia: não deu para gravar {ajuste} (erro {r})");
    }

    /// <summary>Desfaz tudo (desligar e plano B `limpar`): logon automático, segredo, energia.</summary>
    internal static List<string> DesfazerTudo(Estado estado, string pasta)
    {
        var falhas = new List<string>();
        try { DesligarLogon(estado, pasta); } catch (Exception e) { falhas.Add($"logon automático: {e.Message}"); }
        try { DesligarEnergia(estado, pasta); } catch (Exception e) { falhas.Add($"energia: {e.Message}"); }
        return falhas;
    }
}
