/**
 * O que a tela do Linux sabe do sistema: o acesso de administrador sem senha
 * (lido do próprio polkit, não de configuração salva) e se o chaveiro cifra de
 * verdade. Canais em main/adminRun/canaisLinux.ts.
 */

export type EstadoAdminSemSenha = 'ligado' | 'desligado' | 'indisponivel'

export interface LinuxSistemaEstado {
  adminSemSenha: EstadoAdminSemSenha
  /** Sem chaveiro (KWallet/GNOME) o Electron cai no `basic_text`: o login das contas não é guardado. */
  chaveiroSemCifra: boolean
}

export interface ResultadoAdminSemSenha {
  ok: boolean
  estado: EstadoAdminSemSenha
  /** O usuário fechou a janela da senha: não é erro, só volta ao estado anterior. */
  cancelado?: boolean
  mensagem: string
}

export interface LinuxSistemaApi {
  /** `renovar`: relê o polkit agora (a tela de Configurações); sem ele, o último valor lido. */
  getLinuxSistema(renovar?: boolean): Promise<LinuxSistemaEstado>
  definirAdminSemSenha(ligar: boolean): Promise<ResultadoAdminSemSenha>
  onLinuxSistemaMudou(cb: (estado: LinuxSistemaEstado) => void): () => void
}

export const LINUX_SISTEMA_PADRAO: LinuxSistemaEstado = { adminSemSenha: 'indisponivel', chaveiroSemCifra: false }
