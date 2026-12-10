// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  conteudoConfDir, desktopBloquear, editarGdm, gerenciadorDoServico, lerChavesGdm, regraPolkit, scriptBloquear,
  scriptDesligarSistema, scriptLigarSistema, scriptVigia, shq, unidadeSystemd, LIGADO_OK
} from './linuxArquivos'

const UBUNTU = [
  '# GDM configuration storage',
  '#',
  '# See /usr/share/gdm/gdm.schemas for a list of available options.',
  '',
  '[daemon]',
  '# Uncomment the line below to force the login screen to use Xorg',
  '#WaylandEnable=false',
  '',
  '# Enabling automatic login',
  '#  AutomaticLoginEnable = true',
  '#  AutomaticLogin = user1',
  '',
  '[security]',
  '',
  '[debug]',
  '# Uncomment the line below to turn on debugging',
  '#Enable=true',
  ''
].join('\n')

const dir = mkdtempSync(join(tmpdir(), 'servico-linux-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** `bash -n` (só sintaxe) quando há bash na máquina (Git Bash no Windows, o próprio no Linux). */
function sintaxeBash(conteudo: string): string | null {
  const arquivo = join(dir, `s${Math.random().toString(36).slice(2)}.sh`)
  writeFileSync(arquivo, conteudo)
  const r = spawnSync('bash', ['-n', arquivo], { encoding: 'utf8' })
  if (r.error) return null
  return r.status === 0 ? 'ok' : r.stderr
}

describe('modo serviço Linux: gerenciador de login', () => {
  it('reconhece GDM, SDDM e Plasma Login pelo serviço; o resto não', () => {
    expect(gerenciadorDoServico('/usr/lib/systemd/system/gdm3.service')).toBe('gdm')
    expect(gerenciadorDoServico('/lib/systemd/system/gdm.service')).toBe('gdm')
    expect(gerenciadorDoServico('/usr/lib/systemd/system/sddm.service')).toBe('sddm')
    expect(gerenciadorDoServico('/usr/lib/systemd/system/plasmalogin.service')).toBe('plasmalogin')
    expect(gerenciadorDoServico('/usr/lib/systemd/system/lightdm.service')).toBeNull()
    expect(gerenciadorDoServico(null)).toBeNull()
  })

  it('GDM: liga só as duas chaves de [daemon], deixa os comentários e o resto como estavam', () => {
    expect(lerChavesGdm(UBUNTU)).toEqual({ AutomaticLoginEnable: null, AutomaticLogin: null })
    const ligado = editarGdm(UBUNTU, { AutomaticLoginEnable: 'True', AutomaticLogin: 'matheus' })
    expect(lerChavesGdm(ligado)).toEqual({ AutomaticLoginEnable: 'True', AutomaticLogin: 'matheus' })
    expect(ligado).toContain('#  AutomaticLogin = user1')
    expect(ligado.split('\n').filter((l) => !/^Automatic/.test(l))).toEqual(UBUNTU.split('\n'))
    // As chaves entram dentro de [daemon], antes de [security].
    expect(ligado.indexOf('AutomaticLogin=matheus')).toBeLessThan(ligado.indexOf('[security]'))
    // Desligar devolve o arquivo exatamente como era.
    expect(editarGdm(ligado, lerChavesGdm(UBUNTU))).toBe(UBUNTU)
  })

  it('GDM: devolve o valor anterior que existia, troca duplicadas e cria [daemon] se faltar', () => {
    const antes = '[daemon]\nAutomaticLoginEnable = false\nAutomaticLogin=outra\nAutomaticLogin=dup\n[security]\n'
    const valores = lerChavesGdm(antes)
    expect(valores).toEqual({ AutomaticLoginEnable: 'false', AutomaticLogin: 'dup' })
    const ligado = editarGdm(antes, { AutomaticLoginEnable: 'True', AutomaticLogin: 'matheus' })
    expect(ligado).toBe('[daemon]\nAutomaticLoginEnable=True\nAutomaticLogin=matheus\n[security]\n')
    expect(lerChavesGdm(editarGdm(ligado, valores))).toEqual(valores)
    expect(editarGdm('[security]\n', { AutomaticLoginEnable: 'True', AutomaticLogin: 'm' })).toBe('[security]\n\n[daemon]\nAutomaticLoginEnable=True\nAutomaticLogin=m\n')
    expect(editarGdm('', { AutomaticLoginEnable: null, AutomaticLogin: null })).toBe('')
  })

  it('SDDM / Plasma Login: arquivo próprio com o usuário e a última sessão', () => {
    expect(conteudoConfDir('matheus')).toMatch(/\[Autologin\]\nUser=matheus\nSession=\nRelogin=false/)
  })
})

describe('modo serviço Linux: arquivos do usuário', () => {
  const alvo = {
    exe: "/opt/Agent Code/agent-code",
    args: [],
    cwd: '/opt/Agent Code',
    ambiente: { AGENT_CODE_DEV_DATA_DIR: "/tmp/it's here", 'mal-nome': 'x' },
    marcaTroca: '/home/m/.config/Agent Code/servico/troca-em-andamento',
    pastasAlta: []
  }

  it('vigia: caminhos com espaço e aspas protegidos, abre minimizado, respeita a troca e reaplica a prioridade', () => {
    const s = scriptVigia(alvo)
    expect(s).toContain(`EXE=${shq('/opt/Agent Code/agent-code')}`)
    expect(s).toContain(`export AGENT_CODE_DEV_DATA_DIR='/tmp/it'\\''s here'`)
    expect(s).not.toContain('mal-nome')
    expect(s).toMatch(/--minimizado/)
    expect(s).toMatch(/pkexec "\$AJUDANTE" aplicar "\$pid"/)
    expect(s).toMatch(/< 900 \)\)/)
    const sintaxe = sintaxeBash(s)
    if (sintaxe !== null) expect(sintaxe).toBe('ok')
  })

  it('bloqueio só logo depois do boot; autostart e unidade apontam para os scripts', () => {
    expect(scriptBloquear()).toMatch(/-lt 300/)
    expect(desktopBloquear('/home/m/x "y"/bloquear.sh')).toContain('Exec=/bin/sh "/home/m/x \\"y\\"/bloquear.sh"')
    const u = unidadeSystemd('/home/m/100%/vigia.sh')
    expect(u).toContain('ExecStart=/bin/bash "/home/m/100%%/vigia.sh"')
    expect(u).toMatch(/Restart=always/)
    expect(u).toMatch(/KillMode=process/)
    expect(u).toMatch(/WantedBy=graphical-session.target/)
    const sintaxe = sintaxeBash(scriptBloquear())
    if (sintaxe !== null) expect(sintaxe).toBe('ok')
  })
})

describe('modo serviço Linux: scripts de administrador', () => {
  it('ligar: cada arquivo vai em base64 (nada de conteúdo solto no shell) e a marca sai no fim', () => {
    const conteudo = "linha com 'aspas' e $(nada)\n"
    const s = scriptLigarSistema([{ destino: '/etc/x y.conf', modo: '0644', conteudo }])
    expect(s).toContain(`escrever '/etc/x y.conf' 0644 '${Buffer.from(conteudo).toString('base64')}'`)
    expect(s).not.toContain('$(nada)')
    expect(s.trim().split('\n').pop()).toBe(`echo ${LIGADO_OK}`)
    const sintaxe = sintaxeBash(s)
    if (sintaxe !== null) expect(sintaxe).toBe('ok')
  })

  it('desligar: tolera já desfeito e só dá a marca se tudo passou', () => {
    const s = scriptDesligarSistema({ gravar: [{ destino: '/etc/gdm3/custom.conf', modo: '0644', conteudo: 'x' }], apagar: ['/etc/agent-code/servico.conf'] })
    expect(s).toMatch(/rm -f -- '\/etc\/agent-code\/servico.conf' \|\| falhou=1/)
    expect(s).toMatch(/\[ "\$falhou" = 0 \] && echo AGENTCODE-SERVICO-DESLIGADO/)
    const sintaxe = sintaxeBash(s)
    if (sintaxe !== null) expect(sintaxe).toBe('ok')
  })

  it('regra polkit vale só para a conta e só para a ação de prioridade', () => {
    expect(regraPolkit('matheus')).toMatch(/action\.id == "com\.larchertech\.agentcode\.prioridade" && subject\.user == "matheus"/)
  })

  it('o ajudante de prioridade do pacote tem sintaxe válida', () => {
    const sintaxe = sintaxeBash(readFileSync(join(__dirname, '../../../resources/linux/servico/prioridade-helper'), 'utf8'))
    if (sintaxe !== null) expect(sintaxe).toBe('ok')
  })
})
