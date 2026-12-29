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

describe('suporte v2 — queda no meio da sessão', () => {
  const DONO = 'D'.repeat(43)
  const CODIGO = '482917305'
  const mcp = (sessao, corpo = { jsonrpc: '2.0', id: 7, method: 'tools/call' }) =>
    http('POST', `/suporte/mcp/${sessao}`, { headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(corpo) })
  const responde = (texto) => (ws, rid) => {
    ws.send(JSON.stringify({ type: 'head', rid, status: 200, headers: {} }))
    ws.send(JSON.stringify({ type: 'data', rid, b64: Buffer.from(texto).toString('base64') }))
    ws.send(JSON.stringify({ type: 'end', rid }))
  }

  /** Exe que sabe voltar, já pareado e com o fluxo de eventos aberto. */
  async function emSessao(opts, onOpen) {
    await start(opts)
    const exe = await conectarExe(CODIGO, { hello: { dono: DONO, retoma: true }, onOpen })
    const { json: { sessao } } = await parear(CODIGO)
    const fluxo = await ouvir(sessao)
    await wait(20)
    const { segredo } = exe.frames.find((f) => f.type === 'retomar')
    return { exe, sessao, fluxo, segredo }
  }
  const voltar = (sessao, segredo, onOpen) =>
    conectarExe(CODIGO, { hello: { dono: DONO, retoma: true, retomar: { sessao, segredo, reconexao: true } }, onOpen })
  const eventosDe = (fluxo) => fluxo.dados.map((d) => d.evento)

  it('o exe cai e volta: a mesma sessão continua, e a chamada feita durante a queda espera por ele', async () => {
    const { exe, sessao, fluxo, segredo } = await emSessao()
    exe.ws.terminate()
    await wait(30)
    expect(eventosDe(fluxo)).toEqual(['conectado', 'reconectando'])
    const durante = mcp(sessao)
    await wait(30)
    const volta = await voltar(sessao, segredo, responde('voltei'))
    expect(volta.primeira).toEqual({ type: 'ready', sessao })
    expect(await durante).toMatchObject({ status: 200, body: 'voltei' })
    expect(eventosDe(fluxo)).toEqual(['conectado', 'reconectando', 'conectado'])
    expect(suporte.stats()).toEqual({ exes: 1, sessoes: 1 })
    // O código continua dele depois da volta e a sessão seguinte funciona.
    await encerrar(sessao)
    expect((await parear(CODIGO)).status).toBe(200)
  })

  it('a chamada que estava no meio recebe um erro JSON-RPC no próprio fluxo, não só o corte', async () => {
    const { exe, sessao } = await emSessao({}, (ws, rid) => {
      ws.send(JSON.stringify({ type: 'head', rid, status: 200, headers: { 'content-type': 'text/event-stream' } }))
      ws.send(JSON.stringify({ type: 'data', rid, b64: Buffer.from('event: message\ndata: {"pela met').toString('base64') }))
    })
    const pendente = mcp(sessao)
    await wait(40)
    exe.ws.terminate()
    const { status, body } = await pendente
    expect(status).toBe(200)
    const ultimo = body.trimEnd().split('\n\n').at(-1).split('\n').find((l) => l.startsWith('data: '))
    expect(JSON.parse(ultimo.slice(6))).toMatchObject({ jsonrpc: '2.0', id: 7, error: { message: expect.stringContaining('A sessão continua') } })
  })

  it('volta antes de o relay notar a queda: toma o lugar da conexão velha e solta o que ela devia', async () => {
    const { exe, sessao, segredo } = await emSessao()
    const pendente = mcp(sessao)
    await wait(30)
    await voltar(sessao, segredo, responde('nova'))
    expect((await pendente).status).toBe(502)
    await wait(30)
    expect(exe.ws.readyState).toBe(WebSocket.CLOSED)
    expect((await mcp(sessao)).body).toBe('nova')
    expect(suporte.stats()).toEqual({ exes: 1, sessoes: 1 })
  })

  it('não voltou a tempo: a chamada recebe 503 e a sessão segue; passado o limite, "caiu" e o código fica livre', async () => {
    const { exe, sessao, fluxo } = await emSessao({ esperaVoltaMs: 30, voltaMs: 60_000 })
    exe.ws.terminate()
    await wait(20)
    expect(await mcp(sessao)).toMatchObject({ status: 503, json: { erro: expect.stringContaining('sem conexão') } })
    relogio += 59_000
    suporte.sweep()
    expect(suporte.sessoes.has(sessao)).toBe(true)
    relogio += 2_000
    suporte.sweep()
    await wait(20)
    expect(eventosDe(fluxo).at(-1)).toBe('caiu')
    expect((await mcp(sessao)).status).toBe(404)
    expect(suporte.exes.has(CODIGO)).toBe(false)
  })

  it('exe mudo (a VPS travou, o cliente suspendeu o PC) também só espera a volta', async () => {
    const { sessao, segredo } = await emSessao()
    relogio += 66_000
    suporte.sweep()
    expect(suporte.stats()).toEqual({ exes: 0, sessoes: 1 })
    expect((await voltar(sessao, segredo)).primeira).toEqual({ type: 'ready', sessao })
  })

  it('durante a queda ninguém toma a sessão nem o código: segredo errado, outro PC e outro técnico são recusados', async () => {
    const { exe, sessao } = await emSessao()
    exe.ws.terminate()
    await wait(20)
    expect((await voltar(sessao, 'x'.repeat(43))).primeira).toEqual({ type: 'negado', motivo: 'invalido' })
    expect((await conectarExe(CODIGO, { hello: { dono: 'E'.repeat(43) } })).primeira).toEqual({ type: 'negado', motivo: 'codigo' })
    expect(await parear(CODIGO)).toMatchObject({ status: 409, json: { erro: 'ocupado' } })
    expect(suporte.sessoes.has(sessao)).toBe(true)
  })

  it('o técnico encerra durante a queda, ou o programa volta sem a sessão: ela acaba e quem esperava é solto', async () => {
    const primeira = await emSessao()
    primeira.exe.ws.terminate()
    await wait(20)
    const esperando = mcp(primeira.sessao)
    await wait(20)
    await encerrar(primeira.sessao)
    expect((await esperando).status).toBe(404)
    expect((await voltar(primeira.sessao, primeira.segredo)).primeira).toEqual({ type: 'negado', motivo: 'invalido' })
    await broker.close()

    const segunda = await emSessao()
    segunda.exe.ws.terminate()
    await wait(20)
    expect((await conectarExe(CODIGO, { hello: { dono: DONO, retoma: true } })).primeira).toEqual({ type: 'ready' })
    await wait(20)
    expect(eventosDe(segunda.fluxo).at(-1)).toBe('caiu')
    expect((await parear(CODIGO)).status).toBe(200)
  })

  it('técnico que desiste da chamada durante a queda: ela não é executada quando o exe volta', async () => {
    const { exe, sessao, segredo } = await emSessao()
    exe.ws.terminate()
    await wait(20)
    const req = httpRequest(`http://127.0.0.1:${port}/suporte/mcp/${sessao}`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })
    req.on('error', () => {})
    req.end('{"id":1}')
    await wait(30)
    req.destroy()
    await wait(30)
    const volta = await voltar(sessao, segredo)
    await wait(30)
    expect(volta.frames.some((f) => f.type === 'open')).toBe(false)
  })

  it('exe antigo (sem `retoma`): a queda continua acabando a sessão', async () => {
    await start()
    const exe = await conectarExe(CODIGO, { hello: { dono: DONO } })
    const { json: { sessao } } = await parear(CODIGO)
    const fluxo = await ouvir(sessao)
    exe.ws.terminate()
    await wait(40)
    expect(eventosDe(fluxo)).toEqual(['conectado', 'caiu'])
    expect(suporte.stats()).toEqual({ exes: 0, sessoes: 0 })
  })
})
