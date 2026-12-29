// agent-code broker — confiança e presença do suporte remoto (protocolo v2).
//
// O exe v2 declara no hello (e no frame `confiaEm`) em quais técnicos confia:
// [{ id, hash }], hash = SHA-256 do segredo do técnico em hex. O relay NÃO decide
// confiança: só usa a lista para a presença e calcula o hash que desce no `pedido`,
// para o segredo nunca chegar ao computador do cliente.
//
// POST /suporte/presenca { id, segredo, codigos[] } → { online: [códigos] }: só
// entram códigos cujo exe conectado declarou aquele id com o hash daquele segredo.
// Segredo que não bate conta como tentativa errada (mesmo bloqueio do parear).
// O segredo não é guardado nem vai para o log.
import { timingSafeEqual } from 'node:crypto'
import { enderecoDe, json, lerJson, limpo, recusarBloqueado, sha256 } from './suporteUtil.js'

const ID_RE = /^[A-Za-z0-9_-]{16,64}$/
const HASH_RE = /^[0-9a-f]{64}$/
const SEGREDO_RE = /^[A-Za-z0-9_-]{32,256}$/
const ESTADOS_CONFIANCA = ['ligada', 'desligada']
/** shortcut: teto local de técnicos confiáveis por exe; subir se algum cliente precisar de mais. */
const MAXIMO_CONFIANCAS = 100

/** Lista de confiança vinda do exe, validada: [{ id, hash: Buffer }]. Item inválido cai fora. */
export function lerConfiaEm(lista) {
  if (!Array.isArray(lista)) return []
  const out = []
  for (const c of lista.slice(0, MAXIMO_CONFIANCAS)) {
    if (c && ID_RE.test(c.id) && HASH_RE.test(c.hash)) out.push({ id: c.id, hash: Buffer.from(c.hash, 'hex') })
  }
  return out
}

/** Credencial do técnico: undefined se ausente, null se malformada. */
export function lerCredencial(c) {
  if (c == null) return undefined
  if (typeof c !== 'object' || typeof c.id !== 'string' || typeof c.segredo !== 'string') return null
  return ID_RE.test(c.id) && SEGREDO_RE.test(c.segredo) ? { id: c.id, segredo: c.segredo } : null
}

/** O que desce ao exe no `pedido`: o id e o hash, nunca o segredo. */
export const credencialParaExe = (c) => ({ id: c.id, hash: sha256(c.segredo).toString('hex') })

/** Evento `confianca` do exe validado, ou null. */
export function lerAvisoConfianca(c, recursos) {
  if (!c || typeof c !== 'object' || !ESTADOS_CONFIANCA.includes(c.estado)) return null
  const lista = Array.isArray(c.recursos) ? recursos.filter((r) => c.recursos.includes(r)) : []
  return { estado: c.estado, recursos: lista, pc: limpo(c.pc, 64) }
}

/**
 * Atende POST /suporte/presenca. `exes` é o mapa código → exe conectado;
 * `tentativas` o bloqueio compartilhado com o parear.
 */
export async function presenca(req, res, { exes, tentativas, codigoRe, maximo }) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'invalido' })
  const endereco = enderecoDe(req)
  const espera = tentativas.bloqueado(endereco)
  if (espera) return recusarBloqueado(res, espera)
  const pedido = await lerJson(req, 16 * 1024)
  const credencial = lerCredencial(pedido && { id: pedido.id, segredo: pedido.segredo })
  const codigos = pedido?.codigos
  const validos = Array.isArray(codigos) && codigos.length <= maximo && codigos.every((c) => typeof c === 'string' && codigoRe.test(c))
  if (!credencial || !validos) return json(res, 400, { erro: 'invalido' })
  const hash = sha256(credencial.segredo)
  const online = []
  let errou = false
  for (const codigo of new Set(codigos)) {
    const exe = exes.get(codigo)
    if (exe?.sessao?.caiuEm) continue // a sessão espera a volta dele, mas agora ele está sem conexão
    const confia = exe?.confiaEm.find((c) => c.id === credencial.id)
    if (!confia) continue
    if (timingSafeEqual(confia.hash, hash)) online.push(codigo)
    else errou = true
  }
  if (errou) tentativas.falha(endereco)
  json(res, 200, { online })
}
