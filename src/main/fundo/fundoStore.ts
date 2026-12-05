import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { PARADO_MIN_PADRAO, type TrabalhoFundo } from './tipos'

/**
 * Registro durável dos trabalhos em segundo plano DESTE PC: um arquivo JSON
 * local (pids só valem aqui, por isso não vai para o Postgres compartilhado).
 * Lê uma vez; grava síncrono e atômico (tmp + rename) a cada mudança.
 */
export interface FundoStore {
  listar(): TrabalhoFundo[]
  obter(id: string): TrabalhoFundo | null
  /** Com id existente da MESMA conversa: atualiza, volta a 'ativo' e limpa pendente. */
  registrar(input: {
    convId: string; cwd: string; titulo: string; objetivo: string; retomar: string
    pid?: number | null; log?: string | null; marcaFim?: string | null; paradoMin?: number; id?: string
  }): TrabalhoFundo
  atualizar(id: string, patch: Partial<TrabalhoFundo>): TrabalhoFundo | null
}

const SETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000

function valido(x: unknown): x is TrabalhoFundo {
  if (!x || typeof x !== 'object') return false
  const t = x as Record<string, unknown>
  return typeof t.id === 'string' && typeof t.convId === 'string' && typeof t.estado === 'string'
}

/** Encerrados (concluído/cancelado/desistiu) há mais de 7 dias saem do arquivo. */
function podar(lista: TrabalhoFundo[], agoraMs: number): TrabalhoFundo[] {
  return lista.filter((t) => {
    if (t.estado === 'ativo') return true
    const quando = Date.parse(t.atualizadoEm)
    return !Number.isFinite(quando) || agoraMs - quando <= SETE_DIAS_MS
  })
}

function ler(file: string, log: (l: string) => void): TrabalhoFundo[] {
  if (!existsSync(file)) return []
  try {
    const dados = JSON.parse(readFileSync(file, 'utf8')) as unknown
    const lista = Array.isArray(dados) ? dados : (dados as { trabalhos?: unknown })?.trabalhos
    if (!Array.isArray(lista)) throw new Error('formato inesperado')
    return lista.filter(valido)
  } catch (e) {
    const destino = `${file}.corrompido-${Date.now()}`
    try { renameSync(file, destino) } catch { /* se nem renomear der, começa vazio mesmo */ }
    log(`[fundo] registro corrompido (${(e as Error).message}); guardado em ${destino}, começando vazio`)
    return []
  }
}

export function createFundoStore(file: string, log: (l: string) => void = (l) => console.warn(l)): FundoStore {
  let itens = podar(ler(file, log), Date.now())

  const gravar = (): void => {
    try {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, JSON.stringify({ versao: 1, trabalhos: itens }, null, 2), 'utf8')
      renameSync(tmp, file)
    } catch (e) {
      log(`[fundo] não deu para gravar o registro: ${(e as Error).message}`)
    }
  }

  const copia = (t: TrabalhoFundo): TrabalhoFundo => ({ ...t, pendente: t.pendente ? { ...t.pendente } : null })

  return {
    listar: () => itens.map(copia),
    obter: (id) => {
      const t = itens.find((x) => x.id === id)
      return t ? copia(t) : null
    },
    registrar(input) {
      const agora = new Date().toISOString()
      const existente = input.id ? itens.find((x) => x.id === input.id) : undefined
      if (existente && existente.convId === input.convId) {
        const novo: TrabalhoFundo = {
          ...existente,
          cwd: input.cwd,
          titulo: input.titulo,
          objetivo: input.objetivo,
          retomar: input.retomar,
          pid: input.pid !== undefined ? input.pid : existente.pid,
          log: input.log !== undefined ? input.log : existente.log,
          marcaFim: input.marcaFim !== undefined ? input.marcaFim : existente.marcaFim,
          paradoMin: input.paradoMin ?? existente.paradoMin,
          estado: 'ativo',
          pendente: null,
          avisoParou: null,
          atualizadoEm: agora
        }
        itens = itens.map((x) => (x.id === novo.id ? novo : x))
        gravar()
        return copia(novo)
      }
      // id de outra conversa (ou nenhum): nunca sobrescreve, cria um novo.
      const id = input.id && !existente ? input.id : randomUUID().slice(0, 8)
      const novo: TrabalhoFundo = {
        id,
        convId: input.convId,
        cwd: input.cwd,
        titulo: input.titulo,
        objetivo: input.objetivo,
        retomar: input.retomar,
        pid: input.pid ?? null,
        log: input.log ?? null,
        marcaFim: input.marcaFim ?? null,
        paradoMin: input.paradoMin ?? PARADO_MIN_PADRAO,
        estado: 'ativo',
        criadoEm: agora,
        atualizadoEm: agora,
        retomadas: 0,
        acordadoEm: null,
        ultimoMotivo: null,
        pendente: null
      }
      itens = [...podar(itens, Date.now()), novo]
      gravar()
      return copia(novo)
    },
    atualizar(id, patch) {
      const atual = itens.find((x) => x.id === id)
      if (!atual) return null
      // id e conversa dona não mudam por patch.
      const novo: TrabalhoFundo = { ...atual, ...patch, id: atual.id, convId: atual.convId, atualizadoEm: new Date().toISOString() }
      itens = itens.map((x) => (x.id === id ? novo : x))
      gravar()
      return copia(novo)
    }
  }
}
