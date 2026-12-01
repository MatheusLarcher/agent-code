import { accessSync, constants, existsSync } from 'node:fs'

/**
 * Aceleração do emulador Android no Linux: o qemu do emulador usa o KVM do kernel
 * (/dev/kvm). Sem acesso, o emulador ainda sobe, mas fica muito lento. O app só AVISA
 * com o que fazer; nunca roda o comando sozinho (mexe em grupo de usuário do sistema).
 * Windows e Mac usam outro acelerador (WHPX / Hypervisor.framework): nada muda neles.
 */
export type EstadoKvm = 'ok' | 'sem-kvm' | 'sem-permissao' | 'nao-se-aplica'

export interface KvmDeps {
  platform: NodeJS.Platform
  existe(path: string): boolean
  podeUsar(path: string): boolean
}

const KVM = '/dev/kvm'

const depsPadrao: KvmDeps = {
  platform: process.platform,
  existe: existsSync,
  podeUsar(path) {
    try {
      accessSync(path, constants.R_OK | constants.W_OK)
      return true
    } catch {
      return false
    }
  }
}

export function estadoKvm(deps: KvmDeps = depsPadrao): EstadoKvm {
  if (deps.platform !== 'linux') return 'nao-se-aplica'
  if (!deps.existe(KVM)) return 'sem-kvm'
  return deps.podeUsar(KVM) ? 'ok' : 'sem-permissao'
}

/** Texto para o usuário quando o emulador vai rodar sem aceleração; null se está tudo certo. */
export function avisoKvm(estado: EstadoKvm = estadoKvm()): string | null {
  if (estado === 'sem-permissao') {
    return (
      'Aviso: o emulador vai ficar lento, porque seu usuário ainda não pode usar a aceleração do computador (KVM). ' +
      'Para liberar, rode no terminal: sudo usermod -aG kvm $USER — depois saia da sessão e entre de novo.'
    )
  }
  if (estado === 'sem-kvm') {
    return (
      'Aviso: o emulador vai ficar lento, porque a aceleração do computador (KVM) não está ligada. ' +
      'Ligue a virtualização (VT-x ou AMD-V) na configuração da placa-mãe (BIOS) e reinicie o computador.'
    )
  }
  return null
}
