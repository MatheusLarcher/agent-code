// agent-code broker — canal de suporte remoto.
//
// O exe do cliente DISCA pra cá por WebSocket (/__suporte), anuncia um código de
// 9 dígitos e espera. O Agent Code do técnico chama POST /suporte/parear com o
// código; o broker pergunta ao exe (que pergunta ao cliente na tela) e,
// no aceite, devolve o token que o próprio exe gerou. Daí em diante as chamadas
// MCP do técnico entram por HTTP em /suporte/mcp/<sessão> e descem ao exe pelos
// mesmos frames open/data/end do relay do celular (broker.js), com a resposta
// subindo por head/data/end. Estado só em memória: código→exe e sessão→exe.
//
// Protocolo no WebSocket (frames JSON), além dos de transporte do broker.js:
//   exe→broker: {type:'hello', v, codigo, dono?, pc, sistema, versaoSistema, versao, capacidades, admin, confiaEm?}
//   exe→broker: {type:'hello', v, retomar:{sessao, segredo}, ...}   (exe reaberto como admin)
//   broker→exe: {type:'ready', sessao?} | {type:'atualize', url} | {type:'negado', motivo}
//   broker→exe: {type:'pedido', id, tecnico, pcTecnico?, credencial?:{id, hash}} | {type:'cancelado', id}
//   exe→broker: {type:'aceite', id, ok, token?}
//   broker→exe: {type:'retomar', sessao, segredo}
//   exe→broker: {type:'evento', evento:'recurso'|'admin'|'confianca', recurso?, estado?, confianca?}
//   exe→broker: {type:'confiaEm', confiaEm:[{id, hash}]}   (v2: a lista mudou)
//   qualquer lado: {type:'encerrar', motivo?}
//
// v1: o código vale uma sessão; no fim o exe é desconectado e volta com outro, e
// sem técnico por SEM_TECNICO_MS recebe 'ocioso'. v2: o código é fixo do PC, fica
// no mapa enquanto o exe estiver conectado (também durante a sessão, que responde
// 'ocupado'), o encerrar não derruba a conexão e não há 'ocioso'. Confiança e
// presença: src/suportePresenca.js.
//
// Duas travas independentes: o código de 9 dígitos (aqui) e o clique Permitir do
// cliente (no exe, que pula a pergunta só para técnico em quem confia), mais o
// bloqueio do endereço que erra o código várias vezes.
// Não há chave da equipe: o cabeçalho legado dos apps antigos é ignorado e nunca
// desce ao exe. O log nunca traz conteúdo de chamada, token nem código.
//
// As constantes abaixo espelham src/shared/suporteRemoto.ts (conferidas por teste).
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { bearer, criarTentativas, enderecoDe, filtrar, igual, json, lerDono, lerJson, limpo, mesmoDono, recusarBloqueado, send, sha256 } from './suporteUtil.js'
import { credencialParaExe, lerAvisoConfianca, lerConfiaEm, lerCredencial, presenca } from './suportePresenca.js'

export const PROTOCOLO = 2
export const PROTOCOLO_MINIMO = 1
export const DOWNLOAD_URL = 'https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-Suporte.exe'
export const CHAMADA_BYTES = 32 * 1024 * 1024
export const MORTO_MS = 65_000
export const SEM_TECNICO_MS = 15 * 60_000
export const PEDIDO_ACESSO_MS = 60_000
export const CODIGO_DIGITOS = 9
export const TENTATIVAS_POR_MINUTO = 5
export const BLOQUEIO_MS = 10 * 60_000
export const MAXIMO_EXES = 2000
export const MAXIMO_POR_ENDERECO = 100
export const PRESENCA_CODIGOS = 200

const CAMINHO_WS = '/__suporte'
const CAMINHO_DOWNLOAD = '/suporte'
const CAMINHO_PAREAR = '/suporte/parear'
const CAMINHO_PRESENCA = '/suporte/presenca'
const ROTAS_SESSAO = ['/suporte/mcp', '/suporte/eventos', '/suporte/encerrar']
const ROTA_RE = /^\/suporte\/(mcp|eventos|encerrar)\/([A-Za-z0-9_-]{16,64})$/
const CODIGO_RE = new RegExp(`^\\d{${CODIGO_DIGITOS}}$`)
const TOKEN_RE = /^[A-Za-z0-9_-]{32,256}$/
const RECURSOS = ['tela', 'comandos', 'arquivos', 'chrome', 'celular', 'administrador']
const ESTADOS = ['ligado', 'desligado', 'travado']
/** Cabeçalho da antiga chave da equipe: apps de técnico antigos ainda mandam; é ignorado. */
const CABECALHO_LEGADO = 'x-suporte-chave'
/** Cabeçalhos do técnico que não descem ao exe (o legado da chave nunca sai daqui). */
const NAO_REPASSAR = new Set(['host', 'cookie', CABECALHO_LEGADO])
/**
 * Cria o canal de suporte (sempre ligado).
 * Os tempos e limites são injetáveis para os testes.
 * Retorna { handleHttp, handleUpgrade, sweep, close, stats, exes, sessoes }.
 */
export function createSuporte({
  now = Date.now,
  log = () => {},
  mortoMs = MORTO_MS,
  semTecnicoMs = SEM_TECNICO_MS,
  pedidoMs = PEDIDO_ACESSO_MS,
  headTimeoutMs = 60_000,
  chamadaBytes = CHAMADA_BYTES,
  maximoExes = MAXIMO_EXES,
  maximoPorEndereco = MAXIMO_POR_ENDERECO,
  tentativasPorMinuto = TENTATIVAS_POR_MINUTO,
  bloqueioMs = BLOQUEIO_MS
} = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 })
  /** Toda conexão de exe viva (com código, em sessão ou substituída). */
  const conexoes = new Set()
  /** código → exe. v1: só sem técnico (sai ao parear). v2: enquanto estiver conectado. */
  const exes = new Map()
  /** id da sessão → { id, segredo, tokenHash, exe, info, ouvintes } */
  const sessoes = new Map()
  const tentativas = criarTentativas({ now, log, porMinuto: tentativasPorMinuto, bloqueioMs })
  let seq = 0

  // ---- exe (WebSocket) ----------------------------------------------------

  function handleUpgrade(req, socket, head) {
    if (req.url.split('?')[0] !== CAMINHO_WS) return false
    const endereco = enderecoDe(req)
    wss.handleUpgrade(req, socket, head, (ws) => onExe(ws, endereco))
    return true
  }

  function onExe(ws, endereco) {
    let exe = null
    const semHello = setTimeout(() => ws.terminate(), 15_000)
    ws.on('error', () => {})
    ws.on('close', () => {
      clearTimeout(semHello)
      if (exe) soltar(exe, 'caiu')
    })
    ws.once('message', (raw) => {
      clearTimeout(semHello)
      const negar = (motivo) => {
        send(ws, { type: 'negado', motivo })
        ws.close()
      }
      let msg
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return negar('invalido')
      }
      if (!msg || msg.type !== 'hello') return negar('invalido')
      if (!Number.isInteger(msg.v) || msg.v < PROTOCOLO_MINIMO) {
        send(ws, { type: 'atualize', url: DOWNLOAD_URL })
        ws.close()
        return
      }
      const info = {
        pc: limpo(msg.pc, 64) || 'PC',
        sistema: limpo(msg.sistema, 32) || 'desconhecido',
        versaoSistema: limpo(msg.versaoSistema, 64),
        versao: limpo(msg.versao, 32),
        capacidades: Array.isArray(msg.capacidades) ? RECURSOS.filter((r) => msg.capacidades.includes(r)) : [],
        admin: msg.admin === true
      }
      const v = msg.v
      const confiaEm = v >= 2 ? lerConfiaEm(msg.confiaEm) : []
      const novo = { ws, v, codigo: null, dono: v >= 2 ? lerDono(msg.dono) : null, confiaEm, info, endereco, desde: now(), lastSeen: now(), reqs: new Map(), sessao: null, pedido: null, substituido: false }
      if (msg.retomar) {
        // Exe reaberto como administrador: reassume a sessão com o segredo que só ele recebeu.
        const r = msg.retomar
        const sessao = r && typeof r.sessao === 'string' ? sessoes.get(r.sessao) : null
        if (!sessao || typeof r.segredo !== 'string' || !igual(r.segredo, sessao.segredo)) return negar('invalido')
        const antigo = sessao.exe
        antigo.sessao = null
        antigo.substituido = true // responde o que estava pendente e sai sozinho
        antigo.desde = now()
        if (v >= 2 && antigo.codigo && exes.get(antigo.codigo) === antigo) {
          // v2: o código fixo passa para o exe novo, que fica com ele depois da sessão.
          novo.codigo = antigo.codigo
          exes.set(novo.codigo, novo)
        }
        novo.sessao = sessao
        sessao.exe = novo
        sessao.info = info
        if (info.admin) emitir(sessao, { evento: 'admin' })
        log('[suporte] sessão retomada')
      } else {
        if (typeof msg.codigo !== 'string' || !CODIGO_RE.test(msg.codigo)) return negar('invalido')
        const atual = exes.get(msg.codigo)
        if (atual && !mesmoDono(atual.dono, novo.dono)) return negar('codigo')
        if (atual) soltar(atual, 'caiu', undefined, 'substituido') // mesmo PC voltando; a conexão velha ficou pendurada
        const doEndereco = [...conexoes].filter((c) => c.endereco === endereco).length
        if (conexoes.size >= maximoExes || doEndereco >= maximoPorEndereco) return negar('cheio')
        novo.codigo = msg.codigo
        exes.set(msg.codigo, novo)
      }
      exe = novo
      conexoes.add(exe)
      send(ws, novo.sessao ? { type: 'ready', sessao: novo.sessao.id } : { type: 'ready' })
      ws.on('message', (d) => onFrame(exe, d))
      ws.on('pong', () => {
        exe.lastSeen = now()
      })
    })
  }

  /** Tira o exe do ar: responde o que estava pendente e, se ele era o dono, acaba a sessão. */
  function soltar(exe, evento, motivo, aviso) {
    if (!conexoes.delete(exe)) return
    if (aviso) send(exe.ws, { type: 'negado', motivo: aviso })
    if (exe.codigo && exes.get(exe.codigo) === exe) exes.delete(exe.codigo)
    if (exe.pedido) exe.pedido.responder({ ok: false })
    largarChamadas(exe, 'o computador do cliente desconectou')
    if (exe.sessao && exe.sessao.exe === exe) encerrarSessao(exe.sessao, evento, motivo)
    try {
      exe.ws.terminate()
    } catch {
      /* ignore */
    }
  }

  function encerrarSessao(sessao, evento, motivo) {
    if (!sessoes.delete(sessao.id)) return
    sessao.exe.sessao = null
    emitir(sessao, motivo ? { evento, motivo } : { evento })
    for (const res of sessao.ouvintes) {
      try {
        res.end()
      } catch {
        /* ignore */
      }
    }
    sessao.ouvintes.clear()
    log(`[suporte] sessão ${evento === 'caiu' ? 'caiu' : 'encerrada'}`)
  }

  function emitir(sessao, dado) {
    const linha = `data: ${JSON.stringify(dado)}\n\n`
    for (const res of sessao.ouvintes) {
      try {
        res.write(linha)
      } catch {
        /* ignore */
      }
    }
  }

  function largarChamadas(exe, texto) {
    for (const entry of exe.reqs.values()) falhar(entry, 502, texto)
    exe.reqs.clear()
  }

  function falhar(entry, status, texto) {
    if (entry.timer) clearTimeout(entry.timer)
    const { res } = entry
    // Resposta já começada (SSE): cortar a conexão é o erro claro; texto solto viraria lixo no fluxo.
    if (res.headersSent) res.destroy()
    else json(res, status, { erro: texto })
  }

  function onFrame(exe, raw) {
    exe.lastSeen = now()
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'ping') return send(exe.ws, { type: 'pong' })
    if (msg.type === 'aceite') {
      if (exe.pedido && String(msg.id) === exe.pedido.id) exe.pedido.responder(msg)
      return
    }
    if (msg.type === 'evento') {
      const sessao = exe.sessao
      if (!sessao) return
      const confianca = msg.evento === 'confianca' ? lerAvisoConfianca(msg.confianca, RECURSOS) : null
      if (msg.evento === 'admin') {
        sessao.info.admin = true
        emitir(sessao, { evento: 'admin' })
      } else if (msg.evento === 'recurso' && RECURSOS.includes(msg.recurso) && ESTADOS.includes(msg.estado)) {
        emitir(sessao, { evento: 'recurso', recurso: msg.recurso, estado: msg.estado })
      } else if (confianca) {
        emitir(sessao, { evento: 'confianca', confianca })
      }
      return
    }
    if (msg.type === 'confiaEm') {
      if (exe.v >= 2) exe.confiaEm = lerConfiaEm(msg.confiaEm)
      return
    }
    if (msg.type === 'encerrar') {
      if (exe.sessao) encerrarSessao(exe.sessao, 'encerrado', 'cliente')
      // v1 desconecta logo depois; o v2 fica, então o que estava pendente acaba aqui.
      if (exe.v >= 2) largarChamadas(exe, 'a sessão foi encerrada')
      return
    }
    const entry = exe.reqs.get(msg.rid)
    if (!entry) return
    const { res } = entry
    if (msg.type === 'head') {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = null
      if (!res.headersSent) {
        res.writeHead(Number(msg.status) || 200, filtrar(msg.headers))
        if (typeof res.flushHeaders === 'function') res.flushHeaders()
      }
    } else if (msg.type === 'data' && typeof msg.b64 === 'string') {
      const pedaco = Buffer.from(msg.b64, 'base64')
      entry.enviado += pedaco.length
      if (entry.enviado > chamadaBytes) {
        exe.reqs.delete(msg.rid)
        send(exe.ws, { type: 'abort', rid: msg.rid })
        return falhar(entry, 502, 'resposta grande demais')
      }
      try {
        res.write(pedaco)
      } catch {
        /* cliente foi embora */
      }
    } else if (msg.type === 'end') {
      exe.reqs.delete(msg.rid)
      try {
        res.end()
      } catch {
        /* ignore */
      }
    } else if (msg.type === 'error') {
      exe.reqs.delete(msg.rid)
      falhar(entry, 502, 'o computador do cliente não conseguiu responder')
    }
  }

  // ---- técnico (HTTP) -----------------------------------------------------

  /** Atende /suporte e /suporte/*. Devolve false para o que não é deste canal. */
  function handleHttp(req, res) {
    const caminho = new URL(req.url, 'http://x').pathname
    if (caminho !== CAMINHO_DOWNLOAD && !caminho.startsWith(CAMINHO_DOWNLOAD + '/')) return false
    if (caminho === CAMINHO_DOWNLOAD) {
      res.writeHead(302, { location: DOWNLOAD_URL, 'cache-control': 'no-store' })
      res.end()
      return true
    }
    if (caminho === CAMINHO_PAREAR) {
      void parear(req, res)
      return true
    }
    if (caminho === CAMINHO_PRESENCA) {
      void presenca(req, res, { exes, tentativas, codigoRe: CODIGO_RE, maximo: PRESENCA_CODIGOS })
      return true
    }
    const m = ROTA_RE.exec(caminho)
    const sessao = m ? sessoes.get(m[2]) : null
    if (!m || !ROTAS_SESSAO.includes(`/suporte/${m[1]}`)) json(res, 404, { erro: 'rota' })
    else if (!sessao) json(res, 404, { erro: 'sessao' })
    else if (!bearer(req)) json(res, 401, { erro: 'token' })
    else if (m[1] === 'mcp') repassar(sessao, req, res)
    else if (!timingSafeEqual(sha256(bearer(req)), sessao.tokenHash)) json(res, 401, { erro: 'token' })
    else if (m[1] === 'eventos') eventos(sessao, req, res)
    else encerrar(sessao, req, res)
    return true
  }

  async function parear(req, res) {
    if (req.method !== 'POST') return json(res, 405, { erro: 'invalido' })
    const endereco = enderecoDe(req)
    const espera = tentativas.bloqueado(endereco)
    if (espera) return recusarBloqueado(res, espera)
    const pedido = await lerJson(req, 4096)
    const codigo = typeof pedido?.codigo === 'string' ? pedido.codigo.replace(/[\s.\-]/g, '') : ''
    const tecnico = limpo(pedido?.tecnico, 40)
    const pcTecnico = limpo(pedido?.pcTecnico, 64)
    const credencial = lerCredencial(pedido?.credencial)
    if (!CODIGO_RE.test(codigo) || !tecnico || credencial === null) return json(res, 400, { erro: 'invalido' })
    const exe = exes.get(codigo)
    if (!exe) {
      tentativas.falha(endereco)
      return json(res, 404, { erro: 'codigo' })
    }
    if (exe.pedido || exe.sessao) return json(res, 409, { erro: 'ocupado' })

    const id = String(++seq)
    let aberto = true
    const resposta = await new Promise((resolve) => {
      const desistir = () => {
        send(exe.ws, { type: 'cancelado', id })
        resolve({ ok: false })
      }
      const timer = setTimeout(desistir, pedidoMs + 5000)
      exe.pedido = {
        id,
        responder: (m) => {
          clearTimeout(timer)
          resolve(m)
        }
      }
      res.on('close', () => {
        if (!aberto) return
        clearTimeout(timer)
        desistir()
      })
      const frame = { type: 'pedido', id, tecnico }
      if (exe.v >= 2 && pcTecnico) frame.pcTecnico = pcTecnico
      if (exe.v >= 2 && credencial) frame.credencial = credencialParaExe(credencial)
      send(exe.ws, frame)
    })
    aberto = false
    exe.pedido = null
    const token = resposta && resposta.ok === true && typeof resposta.token === 'string' ? resposta.token : ''
    if (!TOKEN_RE.test(token) || !conexoes.has(exe)) {
      log('[suporte] recusou')
      return json(res, 403, { erro: 'recusado' })
    }
    const sessao = {
      id: randomBytes(16).toString('base64url'),
      segredo: randomBytes(32).toString('base64url'),
      tokenHash: sha256(token), // o token em si não fica guardado aqui
      exe,
      info: exe.info,
      ouvintes: new Set()
    }
    sessoes.set(sessao.id, sessao)
    exe.sessao = sessao
    // v1: um técnico por código, e o código vale para uma sessão só. v2: o código
    // fica (outro parear recebe 'ocupado' até o fim da sessão).
    if (exe.v < 2) exes.delete(codigo)
    send(exe.ws, { type: 'retomar', sessao: sessao.id, segredo: sessao.segredo })
    log('[suporte] pareou')
    json(res, 200, { sessao: sessao.id, token, info: sessao.info })
  }

  /** Desce a requisição HTTP ao exe e sobe a resposta (JSON ou SSE em streaming). */
  function repassar(sessao, req, res) {
    const exe = sessao.exe
    const rid = ++seq
    const entry = { res, enviado: 0, timer: null }
    const largar = () => {
      if (exe.reqs.get(rid) !== entry) return false
      if (entry.timer) clearTimeout(entry.timer)
      exe.reqs.delete(rid)
      send(exe.ws, { type: 'abort', rid })
      return true
    }
    entry.timer = setTimeout(() => {
      if (largar()) json(res, 504, { erro: 'o computador do cliente não respondeu a tempo' })
    }, headTimeoutMs)
    exe.reqs.set(rid, entry)
    send(exe.ws, { type: 'open', rid, method: req.method, url: req.url, headers: filtrar(req.headers, NAO_REPASSAR) })
    let recebido = 0
    req.on('data', (chunk) => {
      recebido += chunk.length
      if (recebido > chamadaBytes) {
        if (largar()) json(res, 413, { erro: 'chamada grande demais' })
        req.destroy()
        return
      }
      send(exe.ws, { type: 'data', rid, b64: chunk.toString('base64') })
    })
    req.on('end', () => send(exe.ws, { type: 'end', rid }))
    req.on('error', () => send(exe.ws, { type: 'abort', rid }))
    res.on('close', largar)
  }

  function eventos(sessao, req, res) {
    if (req.method !== 'GET') return json(res, 405, { erro: 'invalido' })
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    res.flushHeaders()
    res.write(`data: ${JSON.stringify({ evento: 'conectado', admin: sessao.info.admin })}\n\n`)
    sessao.ouvintes.add(res)
    res.on('close', () => sessao.ouvintes.delete(res))
  }

  function encerrar(sessao, req, res) {
    if (req.method !== 'POST') return json(res, 405, { erro: 'invalido' })
    const exe = sessao.exe
    send(exe.ws, { type: 'encerrar', motivo: 'tecnico' })
    encerrarSessao(sessao, 'encerrado', 'tecnico')
    // v1: o código daquele exe já foi usado; ele reconecta com outro. close() entrega o frame antes.
    // v2: a conexão e o código ficam, prontos para o próximo parear.
    if (exe.v < 2) conexoes.delete(exe)
    largarChamadas(exe, 'a sessão foi encerrada')
    if (exe.v < 2) exe.ws.close()
    json(res, 200, { ok: true })
  }

  // ---- manutenção ---------------------------------------------------------

  /** Derruba exe mudo, exe sem técnico há tempo demais e mantém os fluxos vivos. */
  function sweep(agora = now()) {
    for (const exe of [...conexoes]) {
      if (agora - exe.lastSeen > mortoMs || (exe.substituido && agora - exe.desde > 60_000)) {
        soltar(exe, 'caiu')
      } else if (exe.v < 2 && !exe.sessao && !exe.substituido && agora - exe.desde > semTecnicoMs) {
        send(exe.ws, { type: 'negado', motivo: 'ocioso' })
        soltar(exe, 'caiu')
      } else if (exe.ws.readyState === exe.ws.OPEN) {
        try {
          exe.ws.ping()
        } catch {
          /* ignore */
        }
      }
    }
    for (const sessao of sessoes.values()) {
      for (const res of sessao.ouvintes) {
        try {
          res.write(': vivo\n\n')
        } catch {
          /* ignore */
        }
      }
    }
    tentativas.limpar(agora)
  }

  function close() {
    for (const exe of [...conexoes]) soltar(exe, 'caiu')
    wss.close()
  }

  return { handleHttp, handleUpgrade, sweep, close, exes, sessoes, stats: () => ({ exes: conexoes.size, sessoes: sessoes.size }) }
}
