import { describe, it, expect, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { WebSocket } from 'ws'
import { createBroker } from '../src/broker.js'
import { createSuporte } from '../src/suporte.js'

// Protocolo v2: código fixo (a conexão sobrevive à sessão), sem 'ocioso',
// credencial do técnico repassada como hash e presença. Valores de mentira.

const TOKEN = 'token-de-teste-0123456789abcdefghijklmnopqrstuvwxyz'
const CREDENCIAL = { id: 'tecnico-id-0123456789', segredo: 'S'.repeat(43) }
const HASH = createHash('sha256').update(CREDENCIAL.segredo).digest('hex')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

let broker = null
let suporte = null
let port = 0
let relogio = 0
const sockets = []

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate()
  if (broker) await broker.close()
  broker = null
})

async function start(opts = {}) {
  relogio = 1_000_000
  suporte = createSuporte({ now: () => relogio, ...opts })
  broker = createBroker({ suporte })
  await new Promise((resolve) => broker.listen(0, resolve))
  port = broker.server.address().port
}

function http(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`http://127.0.0.1:${port}${path}`, { method, headers }, (res) => {
      let texto = ''
      res.on('data', (d) => (texto += d))
      res.on('end', () => {
        let json = null
        try {
          json = JSON.parse(texto)
        } catch {
          /* não é JSON */
        }
        resolve({ status: res.statusCode, body: texto, json })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

const post = (path, corpo, ip) =>
  http('POST', path, { headers: { 'content-type': 'application/json', ...(ip ? { 'x-real-ip': ip } : {}) }, body: JSON.stringify(corpo) })
const parear = (codigo, extra = {}) => post('/suporte/parear', { codigo, tecnico: 'Matheus', ...extra })
const presenca = (codigos, credencial = CREDENCIAL, ip) => post('/suporte/presenca', { ...credencial, codigos }, ip)
const encerrar = (sessao) => http('POST', `/suporte/encerrar/${sessao}`, { headers: { authorization: `Bearer ${TOKEN}` } })

/** Exe fake (v2 por padrão) que aceita todo pedido; `calado` = não responde às chamadas. */
function conectarExe(codigo, { v = 2, hello = {}, onOpen } = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/__suporte`)
    sockets.push(ws)
    const exe = { ws, primeira: null, frames: [], pedidos: [] }
    ws.on('open', () =>
      ws.send(JSON.stringify({ type: 'hello', v, codigo, pc: 'PC-CLIENTE', sistema: 'windows', versaoSistema: '10.0', versao: '2.0.0', capacidades: ['tela'], admin: false, ...hello })))
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString())
      exe.frames.push(msg)
      if (!exe.primeira) return resolve((exe.primeira = msg) && exe)
      if (msg.type === 'pedido') {
        exe.pedidos.push(msg)
        ws.send(JSON.stringify({ type: 'aceite', id: msg.id, ok: true, token: TOKEN }))
      } else if (msg.type === 'end') onOpen?.(ws, msg.rid)
    })
  })
}

function ouvir(sessao) {
  return new Promise((resolve) => {
    const dados = []
    const req = httpRequest(`http://127.0.0.1:${port}/suporte/eventos/${sessao}`, { headers: { authorization: `Bearer ${TOKEN}` } }, (res) => {
      res.on('data', (d) => {
        for (const linha of d.toString().split('\n')) if (linha.startsWith('data: ')) dados.push(JSON.parse(linha.slice(6)))
      })
      res.on('error', () => {})
      resolve({ dados, fechar: () => req.destroy() })
    })
    req.end()
  })
}

describe('suporte v2 — código fixo', () => {
  it('técnico encerra: a conexão fica e o mesmo código aceita um novo parear', async () => {
    await start()
    const exe = await conectarExe('482917305')
    const primeira = await parear('482917305')
    expect(primeira.status).toBe(200)
    expect((await parear('482917305')).json).toEqual({ erro: 'ocupado' }) // código segue no mapa durante a sessão
    expect((await encerrar(primeira.json.sessao)).json).toEqual({ ok: true })
    await wait(40)
    expect(exe.frames.at(-1)).toEqual({ type: 'encerrar', motivo: 'tecnico' })
    expect(exe.ws.readyState).toBe(WebSocket.OPEN)
    expect(suporte.stats()).toEqual({ exes: 1, sessoes: 0 })
    const segunda = await parear('482917305')
    expect(segunda.status).toBe(200)
    expect(segunda.json.sessao).not.toBe(primeira.json.sessao)
    expect(exe.pedidos).toHaveLength(2)
  })

  it('cliente encerra: a chamada pendente recebe 502 e o código volta a aceitar parear', async () => {
    await start()
    const exe = await conectarExe('482917305') // não responde às chamadas
    const { json: sessao } = await parear('482917305')
    const pendente = http('POST', `/suporte/mcp/${sessao.sessao}`, { headers: { authorization: `Bearer ${TOKEN}` }, body: '{}' })
    await wait(40)
    exe.ws.send(JSON.stringify({ type: 'encerrar' }))
    expect((await pendente).status).toBe(502)
    expect((await parear('482917305')).status).toBe(200)
  })

  it('"ocioso" não chega ao v2; o v1 ao lado continua recebendo', async () => {
    await start()
    const fixo = await conectarExe('100000001')
    const antigo = await conectarExe('100000002', { v: 1 })
    relogio += 15 * 60_000 + 1
    for (const exe of suporte.exes.values()) exe.lastSeen = relogio
    suporte.sweep()
    await wait(40)
    expect(fixo.frames).toEqual([{ type: 'ready' }])
    expect(suporte.exes.has('100000001')).toBe(true)
    expect(antigo.frames.at(-1)).toEqual({ type: 'negado', motivo: 'ocioso' })
  })

  it('exe reaberto como admin fica com o código: depois da sessão, o parear chega nele', async () => {
    await start()
    const original = await conectarExe('482917305')
    const { json: sessao } = await parear('482917305')
    await wait(20)
    const { segredo } = original.frames.find((f) => f.type === 'retomar')
    const elevado = await conectarExe('482917305', { hello: { retomar: { sessao: sessao.sessao, segredo }, admin: true } })
    expect(elevado.primeira).toEqual({ type: 'ready', sessao: sessao.sessao })
    original.ws.terminate()
    await wait(30)
    await encerrar(sessao.sessao)
    expect((await parear('482917305')).status).toBe(200)
    expect(elevado.pedidos).toHaveLength(1)
  })
})

describe('suporte v2 — dono do código', () => {
  const DONO = 'd'.repeat(43)

  it('mesmo PC (mesmo dono) volta enquanto a conexão velha segue pendurada: toma o lugar e o código continua o mesmo', async () => {
    await start()
    const velho = await conectarExe('482917305', { hello: { dono: DONO } })
    const primeira = await parear('482917305')
    expect(primeira.status).toBe(200)
    const novo = await conectarExe('482917305', { hello: { dono: DONO } })
    expect(novo.primeira).toEqual({ type: 'ready' })
    await wait(40)
    expect(velho.frames.at(-1)).toEqual({ type: 'negado', motivo: 'substituido' })
    expect(suporte.stats()).toEqual({ exes: 1, sessoes: 0 }) // a sessão da conexão velha caiu junto
    const segunda = await parear('482917305')
    expect(segunda.status).toBe(200)
    expect(novo.pedidos).toHaveLength(1)
  })

  it('dono diferente, ausente ou malformado continua recusado com "codigo"; o exe que estava fica', async () => {
    await start()
    const dono = await conectarExe('482917305', { hello: { dono: DONO } })
    for (const outro of ['e'.repeat(43), undefined, 'curto', 42]) {
      const intruso = await conectarExe('482917305', { hello: { dono: outro } })
      expect(intruso.primeira).toEqual({ type: 'negado', motivo: 'codigo' })
    }
    expect(dono.ws.readyState).toBe(WebSocket.OPEN)
    expect((await parear('482917305')).status).toBe(200)
    expect(dono.pedidos).toHaveLength(1)
  })

  it('exe sem dono (versão antiga) não pode ser substituído nem por quem manda um dono', async () => {
    await start()
    const antigo = await conectarExe('482917305')
    const outro = await conectarExe('482917305', { hello: { dono: DONO } })
    expect(outro.primeira).toEqual({ type: 'negado', motivo: 'codigo' })
    expect(antigo.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('v1 nunca usa o dono', async () => {
    await start()
    await conectarExe('482917305', { v: 1, hello: { dono: DONO } })
    const outro = await conectarExe('482917305', { v: 1, hello: { dono: DONO } })
    expect(outro.primeira).toEqual({ type: 'negado', motivo: 'codigo' })
  })
})

describe('suporte v2 — confiança', () => {
  it('pedido leva pcTecnico e o hash da credencial (nunca o segredo); v1 não recebe nenhum dos dois', async () => {
    await start()
    const novo = await conectarExe('100000001')
    const velho = await conectarExe('100000002', { v: 1 })
    await parear('100000001', { pcTecnico: 'MATHEUS-2D', credencial: CREDENCIAL })
    await parear('100000002', { pcTecnico: 'MATHEUS-2D', credencial: CREDENCIAL })
    expect(novo.pedidos[0]).toMatchObject({ tecnico: 'Matheus', pcTecnico: 'MATHEUS-2D', credencial: { id: CREDENCIAL.id, hash: HASH } })
    expect(JSON.stringify(novo.pedidos[0])).not.toContain(CREDENCIAL.segredo)
    expect(velho.pedidos[0]).toEqual({ type: 'pedido', id: velho.pedidos[0].id, tecnico: 'Matheus' })
    expect((await parear('100000002')).status).toBe(404) // v1: o código valeu uma sessão só
  })

  it('credencial malformada → 400 sem contar como tentativa', async () => {
    await start()
    await conectarExe('100000001')
    for (let i = 0; i < 6; i++) {
      expect((await parear('100000001', { credencial: { id: 'curto', segredo: 'x' } })).status).toBe(400)
    }
    expect((await parear('100000001')).status).toBe(200)
  })

  it('evento "confianca" do exe chega ao técnico validado', async () => {
    await start()
    const exe = await conectarExe('100000001')
    const { json: sessao } = await parear('100000001')
    const fluxo = await ouvir(sessao.sessao)
    await wait(20)
    exe.ws.send(JSON.stringify({ type: 'evento', evento: 'confianca', confianca: { estado: 'ligada', recursos: ['tela', 'inventado', 'comandos'], pc: 'MATHEUS-2D' } }))
    exe.ws.send(JSON.stringify({ type: 'evento', evento: 'confianca', confianca: { estado: 'talvez' } }))
    await wait(40)
    expect(fluxo.dados.slice(1)).toEqual([{ evento: 'confianca', confianca: { estado: 'ligada', recursos: ['tela', 'comandos'], pc: 'MATHEUS-2D' } }])
    fluxo.fechar()
  })
})

describe('suporte v2 — presença', () => {
  it('responde online só para quem declarou o par id+hash; o frame confiaEm atualiza a lista', async () => {
    await start()
    await conectarExe('100000001', { hello: { confiaEm: [{ id: CREDENCIAL.id, hash: HASH }] } })
    const outro = await conectarExe('100000002')
    await conectarExe('100000003', { v: 1, hello: { confiaEm: [{ id: CREDENCIAL.id, hash: HASH }] } })
    const r = await presenca(['100000001', '100000002', '100000003', '999999999'])
    expect(r.json).toEqual({ online: ['100000001'] })
    outro.ws.send(JSON.stringify({ type: 'confiaEm', confiaEm: [{ id: CREDENCIAL.id, hash: HASH }] }))
    await wait(30)
    expect((await presenca(['100000001', '100000002'])).json).toEqual({ online: ['100000001', '100000002'] })
  })

  it('em sessão continua online (o código fica no mapa)', async () => {
    await start()
    await conectarExe('100000001', { hello: { confiaEm: [{ id: CREDENCIAL.id, hash: HASH }] } })
    await parear('100000001')
    expect((await presenca(['100000001'])).json).toEqual({ online: ['100000001'] })
  })

  it('segredo errado não mostra nada e conta como tentativa: 5 erros bloqueiam o endereço', async () => {
    await start()
    await conectarExe('100000001', { hello: { confiaEm: [{ id: CREDENCIAL.id, hash: HASH }] } })
    const errada = { id: CREDENCIAL.id, segredo: 'E'.repeat(43) }
    for (let i = 0; i < 5; i++) expect((await presenca(['100000001'], errada, '203.0.113.9')).json).toEqual({ online: [] })
    const bloqueada = await presenca(['100000001'], CREDENCIAL, '203.0.113.9')
    expect(bloqueada.status).toBe(429)
    expect(bloqueada.json.erro).toBe('bloqueado')
    expect((await presenca(['100000001'], CREDENCIAL, '203.0.113.10')).json).toEqual({ online: ['100000001'] })
  })

  it('mais de 200 códigos, código inválido, sem segredo ou GET → recusado', async () => {
    await start()
    const muitos = Array.from({ length: 201 }, (_, i) => String(100000000 + i))
    expect((await presenca(muitos)).status).toBe(400)
    expect((await presenca(muitos.slice(0, 200))).status).toBe(200)
    expect((await presenca(['12ab'])).status).toBe(400)
    expect((await presenca(['100000001'], { id: CREDENCIAL.id })).status).toBe(400)
    expect((await http('GET', '/suporte/presenca')).status).toBe(405)
  })
})
