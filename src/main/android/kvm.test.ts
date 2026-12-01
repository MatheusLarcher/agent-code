import { describe, expect, it } from 'vitest'
import { avisoKvm, estadoKvm, type KvmDeps } from './kvm'

const deps = (over: Partial<KvmDeps>): KvmDeps => ({ platform: 'linux', existe: () => true, podeUsar: () => true, ...over })

describe('KVM do emulador no Linux', () => {
  it('Windows e Mac não são afetados: sem aviso nenhum', () => {
    expect(estadoKvm(deps({ platform: 'win32', existe: () => false }))).toBe('nao-se-aplica')
    expect(estadoKvm(deps({ platform: 'darwin', existe: () => false }))).toBe('nao-se-aplica')
    expect(avisoKvm('nao-se-aplica')).toBeNull()
  })

  it('com /dev/kvm liberado para o usuário, o emulador usa aceleração e não há aviso', () => {
    expect(estadoKvm(deps({}))).toBe('ok')
    expect(avisoKvm('ok')).toBeNull()
  })

  it('sem permissão no /dev/kvm, o aviso diz o comando do grupo kvm (o app não roda sozinho)', () => {
    expect(estadoKvm(deps({ podeUsar: () => false }))).toBe('sem-permissao')
    expect(avisoKvm('sem-permissao')).toMatch(/sudo usermod -aG kvm \$USER/)
  })

  it('sem /dev/kvm, o aviso manda ligar a virtualização na BIOS', () => {
    expect(estadoKvm(deps({ existe: () => false }))).toBe('sem-kvm')
    expect(avisoKvm('sem-kvm')).toMatch(/BIOS/)
  })
})
