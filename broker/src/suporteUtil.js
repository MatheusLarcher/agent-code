// agent-code broker — utilitários do canal de suporte (src/suporte.js): comparação
// em tempo constante, limpeza de texto, cabeçalhos, endereço de quem chamou e corpo.
import { createHash, timingSafeEqual } from 'node:crypto'

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'])

export const sha256 = (texto) => createHash('sha256').update(String(texto)).digest()
/** Comparação em tempo constante (os dois lados passam pelo mesmo hash). */
export const igual = (a, b) => timingSafeEqual(sha256(a), sha256(b))
/** Segredo do PC (v2, opcional): quem o repete com o mesmo código toma o lugar da conexão velha. */
export const lerDono = (valor) => (typeof valor === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(valor) ? valor : null)
export const mesmoDono = (salvo, dado) => salvo !== null && lerDono(dado) !== null && igual(salvo, dado)
export const limpo = (valor, max) => (typeof valor === 'string' ? valor.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '')

export function filtrar(headers, fora = HOP_BY_HOP) {
  const out = {}
  for (const [k, v] of Object.entries(headers || {})) {
    const lk = k.toLowerCase()
    if (HOP_BY_HOP.has(lk) || fora.has(lk) || v == null) continue
    out[k] = v
  }
  return out
}

export function json(res, status, corpo) {
  try {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(corpo))
  } catch {
    /* cliente foi embora */
  }
}

export function send(ws, obj) {
  if (ws.readyState !== ws.OPEN) return
  try {
    ws.send(JSON.stringify(obj))
  } catch {
    /* ignore */
  }
}

/** O que o exe conta de si no hello, já limpo. `recursos`: os nomes aceitos, na ordem do contrato. */
export const lerInfo = (msg, recursos) => ({
  pc: limpo(msg.pc, 64) || 'PC',
  sistema: limpo(msg.sistema, 32) || 'desconhecido',
  versaoSistema: limpo(msg.versaoSistema, 64),
  versao: limpo(msg.versao, 32),
  capacidades: Array.isArray(msg.capacidades) ? recursos.filter((r) => msg.capacidades.includes(r)) : [],
  admin: msg.admin === true
})

/** Manda um evento a todos os fluxos (SSE) que ouvem a sessão. */
export function emitir(sessao, dado) {
  const linha = `data: ${JSON.stringify(dado)}\n\n`
  for (const res of sessao.ouvintes) {
    try {
      res.write(linha)
    } catch {
      /* ignore */
    }
  }
}

export function bearer(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')
  return m ? m[1] : ''
}

/** O broker fica atrás do Nginx (e do Cloudflare): a conexão vem do proxy, e o
 *  endereço de quem chamou está no cabeçalho. Fora de rede local, vale o socket. */
export function enderecoDe(req) {
  const remoto = (req.socket.remoteAddress || '').replace(/^::ffff:/, '')
  const local = remoto === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(remoto) || /^f[cd]/i.test(remoto)
  if (local) {
    const h = req.headers
    const visto = h['cf-connecting-ip'] || h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0]
    const ip = String(visto || '').trim()
    if (/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return ip
  }
  return remoto || 'desconhecido'
}

/**
 * Bloqueio do endereço que erra demais (código no parear, segredo na presença):
 * `porMinuto` falhas em 60 s bloqueiam por `bloqueioMs`.
 */
export function criarTentativas({ now, log, porMinuto, bloqueioMs }) {
  /** endereço → { falhas: [instantes], ate } */
  const tentativas = new Map()
  return {
    /** Milissegundos que ainda faltam de bloqueio (0 = livre). */
    bloqueado(endereco) {
      const e = tentativas.get(endereco)
      return e && e.ate > now() ? e.ate - now() : 0
    },
    falha(endereco) {
      const t = now()
      const e = tentativas.get(endereco) || { falhas: [], ate: 0 }
      e.falhas = e.falhas.filter((x) => t - x < 60_000)
      e.falhas.push(t)
      if (e.falhas.length >= porMinuto) {
        e.ate = t + bloqueioMs
        e.falhas = []
        log('[suporte] endereço bloqueado por tentativas erradas')
      }
      if (tentativas.size > 10_000) tentativas.delete(tentativas.keys().next().value)
      tentativas.set(endereco, e)
    },
    limpar(agora) {
      for (const [endereco, e] of tentativas) {
        if (e.ate <= agora && e.falhas.every((x) => agora - x >= 60_000)) tentativas.delete(endereco)
      }
    }
  }
}

/** 429 com quanto falta para o endereço poder tentar de novo. */
export function recusarBloqueado(res, espera) {
  const seg = Math.ceil(espera / 1000)
  res.setHeader('retry-after', String(seg))
  json(res, 429, { erro: 'bloqueado', esperaSeg: seg })
}

/** Corpo JSON de até `max` bytes, ou null (grande demais ou malformado). */
export async function lerJson(req, max) {
  const corpo = await lerCorpo(req, max)
  try {
    return corpo ? JSON.parse(corpo.toString('utf8')) : null
  } catch {
    return null
  }
}

export function lerCorpo(req, max) {
  return new Promise((resolve) => {
    const partes = []
    let total = 0
    req.on('data', (c) => {
      total += c.length
      if (total > max) {
        resolve(null)
        req.destroy()
      } else partes.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(partes)))
    req.on('error', () => resolve(null))
  })
}
