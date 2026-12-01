import { describe, expect, it } from 'vitest'
import { Channels } from '../../shared/ipc'
import type { LinuxSistemaEstado } from '../../shared/linuxSistema'
import type { LinuxAdminDeps } from './adminRunLinux'
import type { ExecResult } from './limites'
import { registrarCanaisLinux } from './canaisLinux'

type Handler = (e: unknown, ...args: unknown[]) => Promise<unknown>

function montar(linux: boolean, pkcheck: number[], pkexec = 0, chaveiroSemCifra = false) {
  const handlers = new Map<string, Handler>()
  const enviados: LinuxSistemaEstado[] = []
  const calls: string[] = []
  const codigos = [...pkcheck]
  const exec = async (file: string): Promise<ExecResult> => {
    calls.push(file)
    const code = file === 'pkcheck' ? (codigos.length > 1 ? codigos.shift()! : codigos[0]) : pkexec
    return { code, stderr: '', timedOut: false, stdout: '' }
  }
  const admin = (): LinuxAdminDeps => ({ exec, tmpRoot: '/tmp', helperExists: () => true, uid: () => 1000, pid: 7, esperar: async () => undefined })
  registrarCanaisLinux({
    ipcMain: { handle: (canal: string, fn: Handler) => void handlers.set(canal, fn) } as never,
    linux,
    admin,
    chaveiroSemCifra: () => chaveiroSemCifra,
    enviar: (_c, e) => enviados.push(e)
  })
  const chamar = (canal: string, ...args: unknown[]) => handlers.get(canal)!({}, ...args)
  return { chamar, enviados, calls }
}

describe('canais do sistema Linux', () => {
  it('fora do Linux: indisponível, sem chamar nada', async () => {
    const t = montar(false, [0])
    expect(await t.chamar(Channels.linuxSistemaEstado, true)).toEqual({ adminSemSenha: 'indisponivel', chaveiroSemCifra: false })
    expect(await t.chamar(Channels.linuxAdminSemSenhaDefinir, true)).toMatchObject({ ok: false, estado: 'indisponivel' })
    expect(t.calls).toEqual([])
  })

  it('estado vem do polkit; sem renovar usa o último lido; com renovar relê; chaveiro sem cifra aparece', async () => {
    const t = montar(true, [2, 0], 0, true)
    expect(await t.chamar(Channels.linuxSistemaEstado)).toEqual({ adminSemSenha: 'desligado', chaveiroSemCifra: true })
    expect(await t.chamar(Channels.linuxSistemaEstado)).toMatchObject({ adminSemSenha: 'desligado' })
    expect(t.calls).toEqual(['pkcheck'])
    expect(await t.chamar(Channels.linuxSistemaEstado, true)).toMatchObject({ adminSemSenha: 'ligado' })
  })

  it('definir: valida o argumento, liga, guarda e avisa a tela', async () => {
    const t = montar(true, [0])
    expect(await t.chamar(Channels.linuxAdminSemSenhaDefinir, 'sim')).toMatchObject({ ok: false, mensagem: 'Pedido inválido.' })
    expect(t.calls).toEqual([])
    expect(await t.chamar(Channels.linuxAdminSemSenhaDefinir, true)).toMatchObject({ ok: true, estado: 'ligado' })
    expect(t.enviados).toEqual([{ adminSemSenha: 'ligado', chaveiroSemCifra: false }])
    expect(await t.chamar(Channels.linuxSistemaEstado)).toMatchObject({ adminSemSenha: 'ligado' })
  })

  it('um pedido por vez: o segundo, com o primeiro aberto, é recusado', async () => {
    const t = montar(true, [0])
    const primeiro = t.chamar(Channels.linuxAdminSemSenhaDefinir, true)
    expect(await t.chamar(Channels.linuxAdminSemSenhaDefinir, false)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/pedido de senha aberto/) })
    await primeiro
  })
})
