// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { AdminRunReply } from '../adminRun/adminRun'
import { ADMIN_HELPER_PATH } from '../adminRun/adminRunLinux'
import type { AlvoApp } from './contrato'
import { PlataformaLinux, type Exec, type LinuxDeps } from './linux'
import { AJUDANTE_PRIORIDADE, CONF_SERVICO, DESLIGADO_OK, LIGADO_OK, lerChavesGdm } from './linuxArquivos'

const GDM = '[daemon]\nAutomaticLoginEnable=False\n\n[security]\n'
const HOME = '/home/matheus'
const UNIDADE = `${HOME}/.config/systemd/user/agent-code-vigia.service`
const alvo: AlvoApp = { exe: '/opt/Agent Code/agent-code', args: [], cwd: '/opt/Agent Code', ambiente: {}, marcaTroca: '/x/troca', pastasAlta: ['/opt/pg'] }

/** Sistema Linux de mentira: arquivos num Map, o administrador roda o script "de verdade" sobre o Map. */
function sistema(o: { dm?: string | null; admin?: (script: string) => AdminRunReply; sessaoUs?: number; uptime?: number } = {}) {
  const fs = new Map<string, string>([
    [ADMIN_HELPER_PATH, '#!'],
    ['/etc/gdm3', ''],
    ['/etc/gdm3/custom.conf', GDM]
  ])
  const comandos: string[] = []
  const scripts: string[] = []
  const ida = vi.fn(async () => ({ ok: true }))
  const voltar = vi.fn()
  const aplicarScript = (script: string): void => {
    for (const m of script.matchAll(/^escrever '([^']+)' \d+ '([^']+)'/gm)) fs.set(m[1], Buffer.from(m[2], 'base64').toString('utf8'))
    for (const m of script.matchAll(/^rm -f -- '([^']+)'/gm)) fs.delete(m[1])
  }
  const deps: LinuxDeps = {
    admin: async (script) => {
      scripts.push(script)
      const r = o.admin?.(script) ?? { ok: true, text: script.includes(LIGADO_OK) ? LIGADO_OK : DESLIGADO_OK }
      if (r.ok) aplicarScript(script)
      return r
    },
    rodar: async (cmd, args): Promise<Exec> => {
      comandos.push([cmd, ...args].join(' '))
      if (args.includes('is-active')) return { code: 0, stdout: fs.has(UNIDADE) ? 'active\n' : 'inactive\n' }
      if (args.includes('Display')) return { code: 0, stdout: '2\n' }
      if (args.includes('TimestampMonotonic')) return { code: 0, stdout: `${o.sessaoUs ?? 40_000_000}\n` }
      return { code: 0, stdout: '' }
    },
    ler: (a) => fs.get(a) ?? null,
    gravar: (a, c) => void fs.set(a, c),
    apagar: (a) => void fs.delete(a),
    existe: (a) => fs.has(a),
    listar: (pasta) => [...fs.keys()].filter((k) => k.startsWith(`${pasta}/`) && !k.slice(pasta.length + 1).includes('/')).map((k) => k.slice(pasta.length + 1)),
    gerenciadorAlvo: () => (o.dm === undefined ? '/usr/lib/systemd/system/gdm3.service' : o.dm),
    usuario: () => ({ nome: 'matheus', uid: 1000 }),
    home: HOME,
    recursos: () => ({ ajudante: '#!/bin/bash\n# ajudante', politica: '<policyconfig/>' }),
    pastaServico: '/home/matheus/.config/Agent Code/servico',
    segredos: { ida, voltar },
    pid: 4242,
    bootId: () => 'boot-1',
    uptimeS: () => o.uptime ?? 120
  }
  return { fs, comandos, scripts, ida, voltar, p: new PlataformaLinux(deps) }
}

describe('modo serviço Linux: disponível?', () => {
  it('sem o pacote .deb (sem o ajudante de administrador): indisponível', async () => {
    const s = sistema()
    s.fs.delete(ADMIN_HELPER_PATH)
    expect(await s.p.indisponivel()).toMatch(/pacote \.deb/)
  })

  it('outro gerenciador de login: para e avisa, sem mexer em nada', async () => {
    const s = sistema({ dm: '/usr/lib/systemd/system/lightdm.service' })
    expect(await s.p.indisponivel()).toMatch(/"lightdm".*Nada foi mudado/)
    expect((await s.p.ligar('', alvo)).ok).toBe(false)
    expect(s.scripts).toEqual([])
  })
})

describe('modo serviço Linux: ligar', () => {
  it('GDM: UMA confirmação de administrador, login automático e prioridade no sistema; vigia, bloqueio e logins do lado do usuário', async () => {
    const s = sistema()
    const r = await s.p.ligar('', alvo)
    expect(r).toMatchObject({ ok: true, reabrir: true })
    expect(s.scripts).toHaveLength(1)
    expect(lerChavesGdm(s.fs.get('/etc/gdm3/custom.conf')!)).toEqual({ AutomaticLoginEnable: 'True', AutomaticLogin: 'matheus' })
    expect(s.fs.get(CONF_SERVICO)).toBe('UID_DONO=1000\nAPP_EXE=/opt/Agent Code/agent-code\nPASTA_ALTA=/opt/pg\n')
    expect(s.fs.get(AJUDANTE_PRIORIDADE)).toContain('# ajudante')
    expect(s.fs.get('/etc/polkit-1/rules.d/49-agent-code-prioridade-1000.rules')).toMatch(/subject\.user == "matheus"/)
    expect(s.fs.get(UNIDADE)).toMatch(/Restart=always/)
    expect(s.fs.get(`${HOME}/.local/share/agent-code/servico/vigia.sh`)).toMatch(/--minimizado/)
    expect(s.fs.get(`${HOME}/.config/autostart/agent-code-bloquear.desktop`)).toMatch(/bloquear\.sh/)
    expect(s.comandos).toEqual(['systemctl --user daemon-reload', 'systemctl --user enable --now agent-code-vigia.service'])
    expect(s.ida).toHaveBeenCalledTimes(1)
    expect(await s.p.situacao()).toEqual({ instalado: true, rodando: true })
  })

  it('SDDM: arquivo próprio em /etc/sddm.conf.d, custom.conf do GDM intocado', async () => {
    const s = sistema({ dm: '/usr/lib/systemd/system/sddm.service' })
    expect((await s.p.ligar('', alvo)).ok).toBe(true)
    expect(s.fs.get('/etc/sddm.conf.d/zz-agent-code-servico.conf')).toMatch(/User=matheus/)
    expect(s.fs.get('/etc/gdm3/custom.conf')).toBe(GDM)
  })

  it('SDDM que já entrava sozinho nesta conta (sddm.conf ou conf.d do KDE): não instala o bloqueio da tela', async () => {
    const s = sistema({ dm: '/usr/lib/systemd/system/sddm.service' })
    s.fs.set('/etc/sddm.conf.d/20-kubuntu.conf', '[Autologin]\nUser=\n')
    s.fs.set('/etc/sddm.conf', '[Autologin]\nUser=matheus\nSession=plasma\n')
    s.fs.set(`${HOME}/.config/autostart/agent-code-bloquear.desktop`, 'antigo')
    const r = await s.p.ligar('', alvo)
    expect(r.ok).toBe(true)
    expect(r.mensagem).toMatch(/sem bloquear a tela/)
    expect(s.fs.has(`${HOME}/.config/autostart/agent-code-bloquear.desktop`)).toBe(false)
    expect(s.fs.has(`${HOME}/.local/share/agent-code/servico/bloquear.sh`)).toBe(false)
    expect(s.fs.get(UNIDADE)).toMatch(/Restart=always/)
    // Ligar de novo por cima: o nosso arquivo não conta como "já entrava sozinho" de outro jeito.
    expect((await s.p.ligar('', alvo)).mensagem).toMatch(/sem bloquear a tela/)
  })

  it('SDDM com login automático de outra conta ou desligado no último arquivo: bloqueia', async () => {
    const s = sistema({ dm: '/usr/lib/systemd/system/sddm.service' })
    s.fs.set('/etc/sddm.conf.d/kde_settings.conf', '[Autologin]\nUser=matheus\n')
    s.fs.set('/etc/sddm.conf', '[Autologin]\nUser=\n')
    expect((await s.p.ligar('', alvo)).ok).toBe(true)
    expect(s.fs.get(`${HOME}/.config/autostart/agent-code-bloquear.desktop`)).toMatch(/bloquear\.sh/)
  })

  it('GDM que já tinha login automático nesta conta: não bloqueia', async () => {
    const s = sistema()
    s.fs.set('/etc/gdm3/custom.conf', '[daemon]\nAutomaticLoginEnable=true\nAutomaticLogin=matheus\n')
    expect((await s.p.ligar('', alvo)).ok).toBe(true)
    expect(s.fs.has(`${HOME}/.config/autostart/agent-code-bloquear.desktop`)).toBe(false)
  })

  it('senha de administrador cancelada: nada muda, nem os logins', async () => {
    const s = sistema({ admin: () => ({ ok: false, text: 'O usuário recusou a senha de administrador do sistema.' }) })
    const r = await s.p.ligar('', alvo)
    expect(r).toMatchObject({ ok: false, cancelado: true })
    expect(s.ida).not.toHaveBeenCalled()
    expect(s.fs.has(UNIDADE)).toBe(false)
    expect(s.fs.get('/etc/gdm3/custom.conf')).toBe(GDM)
  })

  it('os logins não migraram: desfaz tudo e diz que nada se perdeu', async () => {
    const s = sistema()
    s.ida.mockResolvedValueOnce({ ok: false, mensagem: 'disco cheio' } as never)
    const r = await s.p.ligar('', alvo)
    expect(r.ok).toBe(false)
    expect(r.mensagem).toMatch(/disco cheio.*nenhum login foi perdido/)
    expect(s.fs.has(UNIDADE)).toBe(false)
    expect(s.fs.has(CONF_SERVICO)).toBe(false)
    expect(s.fs.get('/etc/gdm3/custom.conf')).toBe(GDM)
  })
})

describe('modo serviço Linux: desligar', () => {
  it('prioridade normal primeiro (sem senha), depois devolve o GDM exatamente como era e apaga o resto', async () => {
    const s = sistema()
    await s.p.ligar('', alvo)
    s.comandos.length = 0
    const r = await s.p.desligar()
    expect(r.ok).toBe(true)
    expect(s.comandos.slice(0, 2)).toEqual(['systemctl --user disable --now agent-code-vigia.service', `pkexec ${AJUDANTE_PRIORIDADE} normal 4242`])
    expect(s.voltar).toHaveBeenCalledTimes(1)
    expect(s.fs.get('/etc/gdm3/custom.conf')).toBe(GDM)
    for (const a of [UNIDADE, CONF_SERVICO, AJUDANTE_PRIORIDADE, `${HOME}/.config/autostart/agent-code-bloquear.desktop`]) expect(s.fs.has(a)).toBe(false)
    expect(await s.p.situacao()).toEqual({ instalado: false, rodando: false })
  })

  it('pelo celular sem ninguém para a senha: prioridade e vigia saem, o aviso diz que o login automático ficou', async () => {
    let n = 0
    const s = sistema({ admin: () => (n++ === 0 ? { ok: true, text: LIGADO_OK } : { ok: false, text: 'O usuário recusou a senha de administrador do sistema.' }) })
    await s.p.ligar('', alvo)
    const r = await s.p.desligar()
    expect(r).toMatchObject({ ok: false, cancelado: true })
    expect(r.mensagem).toMatch(/prioridade voltou ao normal.*login automático continua/)
    expect(s.fs.has(UNIDADE)).toBe(false)
  })
})

describe('modo serviço Linux: depois de reiniciar', () => {
  it('sessão aberta logo após o boot: tudo certo; aberta 6 min depois: avisa que alguém digitou a senha', async () => {
    const ok = sistema({ sessaoUs: 50_000_000 })
    await ok.p.ligar('', alvo)
    expect(await ok.p.avisoDoReinicio()).toBeNull()
    const ruim = sistema({ sessaoUs: 360_000_000 })
    await ruim.p.ligar('', alvo)
    expect(await ruim.p.avisoDoReinicio()).toMatch(/não entrou sozinho/)
    // Um aviso por boot.
    expect(await ruim.p.avisoDoReinicio()).toBeNull()
  })

  it('o arquivo do GDM foi mudado por fora: avisa que o login automático foi desfeito', async () => {
    const s = sistema()
    await s.p.ligar('', alvo)
    s.fs.set('/etc/gdm3/custom.conf', GDM)
    expect(await s.p.avisoDoReinicio()).toMatch(/desfeito fora do Agent Code/)
  })
})
