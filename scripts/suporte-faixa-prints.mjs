/**
 * Prints da faixa do Suporte Remoto (seletor aberto, aguardando, conectado com selo) numa
 * CÓPIA ISOLADA do app em modo DEV: pasta de dados, HOME e banco temporários, sem as
 * variáveis CLAUDE e ANTHROPIC do app pai, sem login e sem mandar mensagem a agente.
 * O relay é falso, local (127.0.0.1), e responde como o broker: parear, eventos, encerrar
 * e presença. Não toca no app em uso.
 *
 *   node scripts/suporte-faixa-prints.mjs [--keep]
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const repo = resolve(import.meta.dirname, '..')
const keep = process.argv.includes('--keep')
const tmp = mkdtempSync(join(tmpdir(), 'agent-code-suporte-'))
const shots = join(tmp, 'shots')
mkdirSync(shots, { recursive: true })
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms))

// ---- Relay falso ----------------------------------------------------------
const MAQUINAS = {
  482917305: { pc: 'RECEPCAO-01', versao: '11', confia: true },
  731004218: { pc: 'FIN-NOTE', versao: '11', confia: true },
  905377661: { pc: 'DESKTOP-7Q2K', versao: '10', confia: false }
}
const ONLINE = new Set(['482917305'])
const fluxos = new Map()
let segurar = null
let soltar = null
const json = (res, status, corpo) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(corpo))
}
const lerCorpo = (req) =>
  new Promise((ok) => {
    let t = ''
    req.on('data', (d) => (t += d))
    req.on('end', () => {
      try {
        ok(t ? JSON.parse(t) : {})
      } catch {
        ok({})
      }
    })
  })
const relay = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const corpo = req.method === 'POST' ? await lerCorpo(req) : {}
  if (url.pathname === '/suporte/parear') {
    const m = MAQUINAS[corpo.codigo]
    if (!m) return json(res, 404, { erro: 'codigo' })
    if (segurar === corpo.codigo) await new Promise((ok) => (soltar = ok))
    const sessao = `sessao${randomBytes(8).toString('hex')}`
    fluxos.set(sessao, { m, res: null })
    return json(res, 200, {
      sessao,
      token: `tok_${randomBytes(24).toString('hex')}`,
      info: { pc: m.pc, sistema: 'windows', versaoSistema: m.versao, versao: '2.0.0', capacidades: ['tela', 'comandos', 'arquivos'], admin: false }
    })
  }
  if (url.pathname.startsWith('/suporte/eventos/')) {
    const s = fluxos.get(url.pathname.split('/').pop())
    if (!s) return json(res, 404, { erro: 'sessao' })
    s.res = res
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const enviar = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`)
    enviar({ evento: 'conectado', admin: false })
    for (const recurso of ['tela', 'comandos', 'arquivos']) enviar({ evento: 'recurso', recurso, estado: 'ligado' })
    if (s.m.confia) enviar({ evento: 'confianca', confianca: { estado: 'ligada', recursos: ['tela', 'comandos', 'arquivos'], pc: 'PC-DO-TECNICO' } })
    return
  }
  if (url.pathname.startsWith('/suporte/encerrar/')) {
    fluxos.get(url.pathname.split('/').pop())?.res?.end()
    return json(res, 200, { ok: true })
  }
  if (url.pathname === '/suporte/presenca') return json(res, 200, { online: (corpo.codigos ?? []).filter((c) => ONLINE.has(c)) })
  return json(res, 404, { erro: 'rota' })
})
await new Promise((ok) => relay.listen(0, '127.0.0.1', ok))
const portaRelay = relay.address().port

// ---- Cópia isolada do app -------------------------------------------------
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|AGENT_CODE)/i.test(k)))
const home = join(tmp, 'home')
mkdirSync(home, { recursive: true })
Object.assign(env, {
  USERPROFILE: home,
  HOME: home,
  AGENT_CODE_HOME: join(tmp, 'agent-home'),
  AGENT_CODE_DEV_DATA_DIR: join(tmp, 'dados'),
  AGENT_CODE_SUPORTE_RELAY: `http://127.0.0.1:${portaRelay}`,
  AGENT_CODE_SKILLADO: '0',
  ELECTRON_ENABLE_LOGGING: '0'
})
const PORT = 9300 + Math.floor(Math.random() * 500)
const child = spawn(process.execPath, [join(repo, 'node_modules/electron-vite/bin/electron-vite.js'), 'dev', '--remoteDebuggingPort', String(PORT), '--', `--user-data-dir=${join(tmp, 'ud')}`], {
  cwd: repo,
  env,
  stdio: ['ignore', 'pipe', 'pipe']
})
let saida = ''
child.stdout.on('data', (d) => (saida += d))
child.stderr.on('data', (d) => (saida += d))
const parar = () => {
  if (keep) return
  try {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  } catch {}
  relay.close()
}
process.on('exit', parar)

async function conectarCdp() {
  for (let i = 0; i < 240; i++) {
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
      for (let k = 0; k < 120; k++) {
        for (const c of b.contexts()) for (const p of c.pages()) if (await p.evaluate(() => !!window.api?.getSuporteHistorico).catch(() => false)) return p
        await pausa(500)
      }
    } catch {}
    await pausa(500)
  }
  throw new Error('o app não subiu:\n' + saida.slice(-3000))
}

const page = await conectarCdp()
page.on('dialog', (d) => d.accept().catch(() => {}))
await page.setViewportSize({ width: 1600, height: 900 }).catch(() => {})
const foto = async (nome) => {
  const faixa = page.locator('.suporte-faixa')
  const caixa = await faixa.boundingBox()
  const clip = caixa ? { x: Math.max(0, caixa.x - 1), y: Math.max(0, caixa.y - 40), width: caixa.width + 2, height: Math.min(460, caixa.height + 420) } : undefined
  const caminho = join(shots, `${nome}.png`)
  await page.screenshot({ path: caminho, clip })
  console.log(`[foto] ${caminho}`)
}
const ate = async (cond, oQue, prazo = 20_000) => {
  const fim = Date.now() + prazo
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error(`tempo esgotado: ${oQue}`)
    await pausa(150)
  }
}
const estado = () => page.locator('.suporte-faixa').getAttribute('data-estado').catch(() => null)

try {
  // Instância nova: boas-vindas, aviso do banco e os primeiros passos saem da frente.
  await page.getByText('Começar do Zero').click({ timeout: 120_000 })
  await page.getByRole('button', { name: 'Agora não' }).click({ timeout: 10_000 }).catch(() => {})
  await page.locator('.pp-pular').waitFor({ timeout: 10_000 }).catch(() => {})
  // O botão fica atrás da caixa de mensagem na janela de teste: o clique vai pelo DOM.
  await page.evaluate(() => document.querySelector('.pp-pular')?.click())
  await page.getByRole('button', { name: 'Lembrar em 7 Dias' }).click({ timeout: 5_000 }).catch(() => {})
  await pausa(800)
  await page.screenshot({ path: join(shots, '00-inicio.png') })
  await page.evaluate(() => window.api.salvarSuporteAjustes({ ativado: true, tecnico: 'Matheus' }))
  await page.locator('.suporte-faixa').waitFor({ timeout: 30_000 })

  // Três atendimentos de verdade pela faixa, para encher o histórico.
  for (const codigo of Object.keys(MAQUINAS)) {
    await page.getByRole('button', { name: 'Conectar a…' }).click()
    await page.getByLabel('Código do cliente').fill(codigo)
    await page.getByRole('button', { name: 'Conectar', exact: true }).click()
    await ate(async () => (await estado()) === 'conectado', `conectar ${codigo}`)
    await page.getByRole('button', { name: 'Encerrar' }).click()
    await ate(async () => (await estado()) === 'desligado', `encerrar ${codigo}`)
  }
  for (const [codigo, apelido] of [['482917305', 'Recepção — Dra. Ana'], ['731004218', 'Financeiro'], ['905377661', 'Seu Joaquim (casa)']]) {
    await page.evaluate(([c, a]) => window.api.renomearMaquinaSuporte(c, a), [codigo, apelido])
  }
  await pausa(500)

  // Cena 1: seletor aberto (ponto verde na Recepção, cinza no Financeiro, sem ponto no Joaquim).
  await page.getByRole('button', { name: 'Conectar a…' }).click()
  await page.getByLabel('Online agora').waitFor({ timeout: 10_000 })
  await foto('1-seletor-aberto')
  await page.getByLabel('Buscar máquina').fill('recepcao')
  await foto('1b-busca-sem-acento')
  await page.keyboard.press('Escape')

  // Cena 2: máquina sem confiança, o cliente ainda não clicou em Permitir.
  segurar = '905377661'
  await page.getByRole('button', { name: 'Conectar a…' }).click()
  await page.getByRole('option', { name: /Seu Joaquim/ }).click()
  await ate(async () => (await estado()) === 'aguardando', 'aguardando')
  await foto('2-aguardando')
  segurar = null
  soltar?.()
  await ate(async () => (await estado()) === 'conectado', 'Joaquim conectado')
  await page.getByRole('button', { name: 'Encerrar' }).click()
  await ate(async () => (await estado()) === 'desligado', 'encerrar Joaquim')

  // Cena 3: confiável, conecta sem perguntar: selo e chips.
  await page.getByRole('button', { name: 'Conectar a…' }).click()
  await page.getByRole('option', { name: /Recepção/ }).click()
  await ate(async () => (await estado()) === 'conectado', 'Recepção conectada')
  await page.getByText('Sem perguntar').first().waitFor({ timeout: 10_000 })
  await foto('3-conectado-sem-perguntar')
  await page.getByRole('button', { name: 'Trocar máquina' }).click()
  await page.getByRole('option', { name: /Financeiro/ }).click()
  await page.getByText(/Encerrar a sessão com/).waitFor({ timeout: 10_000 })
  await page.screenshot({ path: join(shots, '3b-trocar-confirmacao.png') })
  console.log(`[foto] ${join(shots, '3b-trocar-confirmacao.png')}`)
  await page.getByRole('button', { name: 'Continuar aqui' }).click()
  await page.getByRole('button', { name: 'Encerrar' }).click()
  await ate(async () => (await estado()) === 'desligado', 'encerrar Recepção')

  // Cena 4: vários ao mesmo tempo. Outra conversa atende a Recepção; esta pode dividir ou escolher outra.
  await page.evaluate(() => window.api.conectarSuporte('outra-conversa-1', '482917305'))
  await page.getByText('em outra conversa').waitFor({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Conectar a…' }).click()
  await page.getByText('Conectada', { exact: true }).waitFor({ timeout: 10_000 })
  await foto('4-uma-em-outra-conversa')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.api.conectarSuporte('outra-conversa-2', '731004218'))
  await page.getByText('2 máquinas conectadas em outras conversas').waitFor({ timeout: 10_000 })
  await foto('5-duas-em-outras-conversas')
  await page.getByRole('button', { name: 'Conectar a…' }).click()
  await page.getByRole('option', { name: /Seu Joaquim/ }).click()
  await ate(async () => (await estado()) === 'conectado' && (await page.getByRole('button', { name: 'Trocar máquina' }).count()) === 1, 'terceira máquina aqui')
  await foto('6-terceira-nesta-conversa')
  const abertas = await page.evaluate(async () => (await window.api.getSuporteStatus()).filter((s) => s.estado === 'conectado').map((s) => s.pc))
  if (abertas.length !== 3) throw new Error(`esperava 3 máquinas conectadas, vieram ${abertas.join(', ')}`)
  await page.getByRole('button', { name: 'Encerrar' }).click()
  await page.getByText('2 máquinas conectadas em outras conversas').waitFor({ timeout: 10_000 })
  console.log(JSON.stringify({ ok: true, shots }))
} catch (erro) {
  await page.screenshot({ path: join(shots, 'erro.png') }).catch(() => {})
  console.error(String(erro?.stack ?? erro))
  console.error(saida.slice(-2000))
  process.exitCode = 1
} finally {
  if (!keep) process.exit()
}
