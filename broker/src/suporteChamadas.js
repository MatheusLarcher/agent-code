// agent-code broker — chamadas MCP do técnico no suporte remoto: descem ao exe pelos frames
// open/data/end e a resposta (JSON ou SSE em streaming) sobe por head/data/end/error.
// Se o exe caiu e a sessão espera a volta dele, a chamada nova aguarda; a que estava no meio
// recebe um erro de verdade, nunca só a conexão cortada.
import { filtrar, json, send } from './suporteUtil.js'

/** Cabeçalho da antiga chave da equipe: apps de técnico antigos ainda mandam; é ignorado. */
const CABECALHO_LEGADO = 'x-suporte-chave'
/** Cabeçalhos do técnico que não descem ao exe (o legado da chave nunca sai daqui). */
const NAO_REPASSAR = new Set(['host', 'cookie', CABECALHO_LEGADO])
const SEM_CONEXAO = 'o computador do cliente está sem conexão. A sessão continua e ele volta sozinho: tente de novo em instantes'

/** O `id` JSON-RPC do corpo de uma chamada, ou undefined (aviso sem id, corpo torto). */
function lerIdRpc(partes) {
  try {
    const id = JSON.parse(Buffer.concat(partes).toString('utf8'))?.id
    return typeof id === 'string' || typeof id === 'number' ? id : undefined
  } catch {
    return undefined
  }
}

/** Responde com erro uma chamada que o exe não vai mais terminar. */
function falhar(entry, status, texto) {
  if (entry.timer) clearTimeout(entry.timer)
  const { res, idRpc } = entry
  if (!res.headersSent) return json(res, status, { erro: texto })
  if (!entry.sse || idRpc === undefined) return res.destroy()
  // Fluxo já começado: só cortar deixaria a chamada do técnico esperando até o limite dela
  // (10 min). O erro vai como resposta; as quebras antes fecham um evento cortado no meio.
  try {
    res.end(`\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: idRpc, error: { code: -32000, message: texto } })}\n\n`)
  } catch {
    /* cliente foi embora */
  }
}

/**
 * `sessoes`: o mapa id → sessão do canal; `proximo`: o próximo número de chamada.
 * Retorna { repassar, responder, largar }.
 */
export function criarChamadas({ sessoes, proximo, headTimeoutMs, chamadaBytes, esperaVoltaMs }) {
  /** Espera o exe que caiu voltar. Falso: não voltou a tempo, a sessão acabou ou quem chamou desistiu. */
  function esperarVolta(sessao, res) {
    return new Promise((resolve) => {
      let desistiu = false
      const seguir = () => {
        clearTimeout(timer)
        sessao.esperando.delete(seguir)
        res.off('close', largar)
        resolve(!desistiu && !sessao.caiuEm && sessoes.has(sessao.id))
      }
      const largar = () => {
        desistiu = true
        seguir()
      }
      const timer = setTimeout(seguir, esperaVoltaMs)
      sessao.esperando.add(seguir)
      res.on('close', largar)
    })
  }

  /** Desce a requisição HTTP ao exe e sobe a resposta (JSON ou SSE em streaming). */
  async function repassar(sessao, req, res) {
    if (sessao.caiuEm && !(await esperarVolta(sessao, res))) {
      return sessoes.has(sessao.id) ? json(res, 503, { erro: SEM_CONEXAO }) : json(res, 404, { erro: 'sessao' })
    }
    const exe = sessao.exe
    const rid = proximo()
    const entry = { res, enviado: 0, timer: null, sse: false, idRpc: undefined }
    const partes = []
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
      partes.push(chunk)
      send(exe.ws, { type: 'data', rid, b64: chunk.toString('base64') })
    })
    req.on('end', () => {
      entry.idRpc = lerIdRpc(partes.splice(0))
      send(exe.ws, { type: 'end', rid })
    })
    req.on('error', () => send(exe.ws, { type: 'abort', rid }))
    res.on('close', largar)
  }

  /** Um frame do exe com um pedaço (ou o fim) da resposta de uma chamada. */
  function responder(exe, msg) {
    const entry = exe.reqs.get(msg.rid)
    if (!entry) return
    const { res } = entry
    if (msg.type === 'head') {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = null
      if (!res.headersSent) {
        entry.sse = String(msg.headers?.['content-type'] ?? '').startsWith('text/event-stream')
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

  /** Responde com erro tudo o que estava pendente num exe que saiu. */
  function largar(exe, texto) {
    for (const entry of exe.reqs.values()) falhar(entry, 502, texto)
    exe.reqs.clear()
  }

  return { repassar, responder, largar }
}
