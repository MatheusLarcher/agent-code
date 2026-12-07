import { avaliar, type FatosFundo, type Situacao } from './avaliar'
import { coletarFatos } from './fatos'
import type { FundoStore } from './fundoStore'
import type { TrabalhoFundo } from './tipos'

/**
 * Confere de tempos em tempos (e logo ao abrir o app) os trabalhos em segundo
 * plano registrados e, quando um terminou, parou ou travou, ACORDA a conversa
 * dona com uma mensagem para ela relatar ou retomar. Nada roda antes da tela
 * estar pronta para receber a mensagem.
 */
export interface FundoMonitorDeps {
  store: FundoStore
  /** Entrega a mensagem na conversa. */
  acordar(convId: string, texto: string): void
  /** Aviso do Windows ao usuário. */
  notificar?(convId: string, titulo: string, mensagem: string): void
  /** Turno ativo agora: adia sem contar. */
  ocupada?(convId: string): boolean
  /** Padrão: coletarFatos. */
  fatos?(t: TrabalhoFundo): Promise<FatosFundo>
  agora?(): number
  /** Padrão 120_000. */
  intervaloMs?: number
  log?(linha: string): void
}

export interface FundoMonitor {
  iniciar(): void
  rendererPronto(): void
  parar(): void
  checarAgora(boot?: boolean): Promise<void>
}

export const PREFIXO_FUNDO = '[Agent Code · trabalho em segundo plano] '
const COOLDOWN_MS = 30 * 60_000
const MAX_RETOMADAS = 5
const MAX_INCERTO = 3
const MAX_AVISOS_FIM = 2
const LINHAS_LOG = 15
const LARGURA_LINHA = 200

/** Últimas linhas do log, cada uma cortada, para caber na mensagem. */
export function ultimasLinhas(fim: string, n = LINHAS_LOG): string {
  const linhas = fim.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd())
  while (linhas.length && !linhas[linhas.length - 1]) linhas.pop()
  return linhas
    .slice(-n)
    .map((l) => (l.length > LARGURA_LINHA ? `${l.slice(0, LARGURA_LINHA)}…` : l))
    .join('\n')
}

function blocoLog(t: TrabalhoFundo, f: FatosFundo): string {
  if (!t.log) return ''
  if (!f.logExiste) return `\nO log ${t.log} não foi encontrado.`
  const fim = ultimasLinhas(f.logFim)
  return fim ? `\nÚltimas linhas de ${t.log}:\n\`\`\`\n${fim}\n\`\`\`` : `\nO log ${t.log} está vazio.`
}

/** Identifica uma parada: o pid morto ou, sem pid, o momento em que o log parou. */
export function chaveParada(t: TrabalhoFundo, f: FatosFundo): string {
  return t.pid !== null ? `pid:${t.pid}` : `log:${f.logMtimeMs ?? ''}`
}

export function textoAcordar(t: TrabalhoFundo, s: Situacao, f: FatosFundo, boot: boolean): string {
  const quem = `"${t.titulo}" (id ${t.id})`
  const reiniciou = boot ? 'O Agent Code reiniciou. ' : ''
  if (s.tipo === 'terminou') {
    return (
      `${PREFIXO_FUNDO}${reiniciou}O trabalho ${quem} terminou segundo o log.${blocoLog(t, f)}\n` +
      `Objetivo: ${t.objetivo}\n` +
      'Confira se o resultado está mesmo pronto, avise o usuário do que saiu e chame mcp__fundo__fundo_concluir com este id.'
    )
  }
  if (s.tipo === 'incerto') {
    return (
      `${PREFIXO_FUNDO}O Agent Code reiniciou; confira se ${quem} ainda está rodando e, se não estiver, retome: ${t.retomar}\n` +
      `Objetivo: ${t.objetivo}\n` +
      'Não refaça o que já foi feito. Ao relançar, chame mcp__fundo__fundo_registrar com o mesmo id e o pid novo; se já terminou ou não dá para continuar, explique ao usuário e chame mcp__fundo__fundo_concluir.'
    )
  }
  if (s.tipo === 'rodando') return `${PREFIXO_FUNDO}O trabalho ${quem} segue rodando.`
  const oque = s.tipo === 'parou' ? 'parou' : 'parece travado'
  return (
    `${PREFIXO_FUNDO}${reiniciou}O trabalho ${quem} ${oque}: ${s.motivo}.${blocoLog(t, f)}\n` +
    `Objetivo: ${t.objetivo}\n` +
    `Como retomar: ${t.retomar}\n` +
    'Não refaça o que já foi feito; confira primeiro se não está rodando. Ao relançar, chame mcp__fundo__fundo_registrar com o mesmo id e o pid novo. ' +
    'Se não der para continuar, explique ao usuário e chame mcp__fundo__fundo_concluir.'
  )
}

export function createFundoMonitor(deps: FundoMonitorDeps): FundoMonitor {
  const agora = deps.agora ?? Date.now
  const fatosDe = deps.fatos ?? coletarFatos
  const log = deps.log ?? ((l: string) => console.warn(l))
  const intervaloMs = deps.intervaloMs ?? 120_000
  let iniciado = false
  let pronto = false
  let parado = false
  let comecou = false
  let timer: ReturnType<typeof setInterval> | null = null
  let checando = false

  const iso = (): string => new Date(agora()).toISOString()
  const ocupada = (convId: string): boolean => {
    try {
      return deps.ocupada?.(convId) ?? false
    } catch {
      return false
    }
  }
  const notificar = (convId: string, titulo: string, mensagem: string): void => {
    try {
      deps.notificar?.(convId, titulo, mensagem)
    } catch (e) {
      log(`[fundo] aviso ao usuário falhou: ${(e as Error).message}`)
    }
  }

  const acordar = (t: TrabalhoFundo, s: Situacao, f: FatosFundo, boot: boolean, patch: Partial<TrabalhoFundo>): void => {
    deps.acordar(t.convId, textoAcordar(t, s, f, boot))
    deps.store.atualizar(t.id, { ...patch, acordadoEm: iso(), ultimoMotivo: s.tipo, pendente: null })
    log(`[fundo] acordei a conversa ${t.convId} por ${s.tipo} (${t.id})`)
  }

  const emCooldown = (t: TrabalhoFundo, tipo: string): boolean => {
    if (t.ultimoMotivo !== tipo || !t.acordadoEm) return false
    const quando = Date.parse(t.acordadoEm)
    return Number.isFinite(quando) && agora() - quando < COOLDOWN_MS
  }

  async function processar(t: TrabalhoFundo, boot: boolean): Promise<void> {
    const f = await fatosDe(t)
    const s = avaliar(t, f, agora())
    if (s.tipo === 'rodando') {
      if (t.pendente) deps.store.atualizar(t.id, { pendente: null })
      return
    }
    if (s.tipo === 'incerto') {
      // Sem pid nem log não há o que medir: só pergunta à conversa ao abrir o app.
      if (!boot || t.retomadas >= MAX_INCERTO || ocupada(t.convId) || emCooldown(t, s.tipo)) return
      acordar(t, s, f, boot, { retomadas: t.retomadas + 1 })
      return
    }
    // Fora do boot, só age se a mesma situação já foi vista na checagem anterior.
    if (t.pendente?.motivo !== s.tipo && (!boot || ocupada(t.convId))) {
      deps.store.atualizar(t.id, { pendente: { motivo: s.tipo, desde: iso() } })
      return
    }
    if (ocupada(t.convId) || emCooldown(t, s.tipo)) return
    if (s.tipo === 'terminou') {
      const avisos = t.avisosFim ?? 0
      if (avisos >= MAX_AVISOS_FIM) {
        deps.store.atualizar(t.id, { estado: 'concluido', pendente: null, ultimoMotivo: 'terminou (fechado pelo app)' })
        notificar(t.convId, 'Trabalho em segundo plano concluído', `"${t.titulo}" terminou segundo o log; marquei como concluído.`)
        return
      }
      acordar(t, s, f, boot, { avisosFim: avisos + 1 })
      return
    }
    // A mesma parada (mesmo pid morto / mesmo log parado) só é avisada UMA vez:
    // se a conversa não relançou nem registrou o pid novo, repetir não ajuda e
    // virava a mesma mensagem a cada 30 min e a cada abertura do app.
    const chave = s.tipo === 'parou' ? chaveParada(t, f) : null
    if (chave !== null && t.avisoParou === chave) {
      deps.store.atualizar(t.id, { estado: 'desistiu', pendente: null, ultimoMotivo: 'parou (já avisado; não foi retomado)' })
      log(`[fundo] ${t.id} segue parado depois do aviso; encerrado sem avisar de novo`)
      return
    }
    if (t.retomadas >= MAX_RETOMADAS) {
      deps.store.atualizar(t.id, { estado: 'desistiu', pendente: null, ultimoMotivo: s.tipo })
      notificar(t.convId, 'Trabalho em segundo plano parado', `Parei de tentar retomar "${t.titulo}"; veja a conversa.`)
      log(`[fundo] desisti de retomar ${t.id} depois de ${t.retomadas} tentativas`)
      return
    }
    acordar(t, s, f, boot, { retomadas: t.retomadas + 1, ...(chave !== null ? { avisoParou: chave } : {}) })
  }

  async function checarAgora(boot = false): Promise<void> {
    if (checando) return
    checando = true
    try {
      let ativos: TrabalhoFundo[] = []
      try {
        ativos = deps.store.listar().filter((t) => t.estado === 'ativo')
      } catch (e) {
        log(`[fundo] não deu para ler o registro: ${(e as Error).message}`)
      }
      for (const t of ativos) {
        try {
          await processar(t, boot)
        } catch (e) {
          log(`[fundo] erro ao checar ${t.id}: ${(e as Error).message}`)
        }
      }
    } finally {
      checando = false
    }
  }

  const comecar = (): void => {
    if (comecou || parado || !iniciado || !pronto) return
    comecou = true
    void checarAgora(true)
    timer = setInterval(() => void checarAgora(false), intervaloMs)
    timer.unref?.()
  }

  return {
    iniciar() {
      iniciado = true
      comecar()
    },
    rendererPronto() {
      pronto = true
      comecar()
    },
    parar() {
      parado = true
      if (timer) clearInterval(timer)
      timer = null
    },
    checarAgora
  }
}
