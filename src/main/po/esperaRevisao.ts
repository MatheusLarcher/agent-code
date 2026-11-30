/**
 * Revisão dos cartões que ESPERAM O USUÁRIO (plano do PO, passo 2 — 30/11). Medido no histórico real:
 * 16 dos 18 "espera você" estavam parados há ~3 dias e vários já resolvidos ou obsoletos, sem o PO saber.
 * As memórias não registram o que foi feito (servem para achar decisão que mudou: "acesso ao GitHub foi
 * descartado" × cartão "Criar organização no GitHub"); o que foi feito mora nas respostas do agente.
 *
 * Matemática primeiro, IA só na dúvida:
 * 1. parado há 24 h ou mais → entra no aviso (sem IA);
 * 2. as frases das respostas posteriores que falam do cartão são separadas (sem IA; `trechosDoCartao`);
 * 3. o cartão parado vai a um modelo pequeno, uma vez por dia por cartão (cache), com as 3 memórias mais
 *    parecidas e esses trechos: RESOLVIDO, OBSOLETO ou CONTINUA, com uma frase de motivo.
 * O resultado vai para a tela antes de o agente rodar (mostra e segue: decisão do Erick, 30/11).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { boardItemAwaitsUser, boardItemTitle, type BoardItem } from '../../shared/ipc'
import type { ItemEsperaRevisao, SinalEspera } from '../../shared/poEspera'

export const ESPERA_LEMBRETE_MS = 24 * 60 * 60_000
/** Teto de chamadas à IA por revisão (custo previsível: ~1,5 mil tokens cada). */
export const ESPERA_MAX_IA = 6
export const ESPERA_MODELO = 'claude-haiku-5-5'

const PARADAS = new Set('para pela pelo como mais sobre entre quando onde porque esse essa este esta isso aqui agora ainda tambem muito fazer feito deixar quero preciso pode seria tudo nada cada antes depois site versao projeto'.split(' '))
const termos = (t: string): string[] => (t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
const raiz = (t: string): string => (t.length > 5 ? t.slice(0, 5) : t)

/**
 * As frases das respostas que FALAM do cartão (≥ 2 palavras do título), as mais recentes por último — o
 * que a IA lê. Não decide nada sozinha: medido nos 18 cartões reais (30/11), "palavra do título + verbo de
 * conclusão" marcou 6 e acertou 1 ("o banco ainda NÃO foi feito", "é só me responder pronto",
 * "recomendo trocar"…). Negação e intenção a matemática não separa; a IA lê.
 */
export function trechosDoCartao(titulo: string, textos: readonly string[], max = 6): string[] {
  const chave = new Set(termos(titulo).filter((t) => t.length >= 4 && !PARADAS.has(t)).map(raiz))
  if (chave.size === 0) return []
  const out: string[] = []
  for (const texto of textos) {
    for (const frase of texto.split(/(?<=[.!?\n])\s+/)) {
      const comuns = new Set(termos(frase).filter((t) => chave.has(raiz(t))).map(raiz))
      if (comuns.size >= Math.min(2, chave.size)) out.push(frase.trim().slice(0, 300))
    }
  }
  return out.slice(-max)
}

/** Os textos do agente respondendo a pedidos feitos DEPOIS de `desdeMs` (as mensagens não guardam a hora da
 *  resposta: vale a do pedido que veio antes dela). */
export function respostasDepois(mensagens: ReadonlyArray<{ kind?: string; ts?: number; text?: string; injected?: boolean }>, desdeMs: number): string[] {
  let pedidoEm = 0
  const out: string[] = []
  for (const m of mensagens) {
    if (m.kind === 'user' && !m.injected && typeof m.ts === 'number') pedidoEm = m.ts
    else if (m.kind === 'assistant-text' && m.text && pedidoEm > desdeMs) out.push(m.text)
  }
  return out
}

export function perguntaRevisao(card: BoardItem, horas: number, memorias: ReadonlyArray<{ titulo: string; texto: string }>, trecho: readonly string[]): string {
  return [
    'Você é o PO de um quadro de tarefas, especialista em gestão de projetos. Um cartão espera o usuário há ' + `${horas} h.`,
    `CARTÃO: ${boardItemTitle(card)}`,
    `O QUE ELE PEDE AO USUÁRIO: ${card.poUserAction ?? card.poReason ?? '-'}`,
    'MEMÓRIAS MAIS PARECIDAS (regras e decisões do usuário):',
    ...(memorias.length ? memorias.map((m) => `- ${m.titulo}: ${m.texto.replace(/\s+/g, ' ').slice(0, 300)}`) : ['- (nenhuma)']),
    'O QUE O AGENTE ESCREVEU SOBRE ESTE CARTÃO DEPOIS QUE ELE PASSOU A ESPERAR (mais recente por último; atenção a negações como "ainda não foi feito"):',
    ...(trecho.length ? trecho.slice(-6).map((t) => `- ${t.replace(/\s+/g, ' ').slice(0, 400)}`) : ['- (nada)']),
    '',
    'Responda numa linha só, exatamente num destes formatos:',
    'RESOLVIDO | <frase curta: a evidência de que já foi feito>',
    'OBSOLETO | <frase curta: a decisão ou memória que tornou o cartão desnecessário>',
    'CONTINUA | <frase curta: por que ainda espera o usuário>',
    'Na dúvida, CONTINUA. Não invente: use só o que está acima.'
  ].join('\n')
}

export function lerVeredito(texto: string): { sinal: SinalEspera; motivo: string } | null {
  const m = /^\s*(RESOLVIDO|OBSOLETO|CONTINUA)\s*\|\s*(.+)$/im.exec(texto ?? '')
  if (!m) return null
  const sinal: SinalEspera = m[1].toUpperCase() === 'RESOLVIDO' ? 'resolvido' : m[1].toUpperCase() === 'OBSOLETO' ? 'obsoleto' : 'parado'
  return { sinal, motivo: m[2].trim().slice(0, 200) }
}

interface Cache { [cardId: string]: { dia: string; atualizado: string; sinal: SinalEspera; motivo: string } }

export interface RevisaoDeps {
  cartoes(convId: string, cwd: string): Promise<BoardItem[] | null>
  mensagens(convId: string): Promise<ReadonlyArray<{ kind?: string; ts?: number; text?: string; injected?: boolean }>>
  memorias(texto: string): Promise<Array<{ titulo: string; texto: string }>>
  /** null = sem resposta (conta, erro): o cartão fica com o sinal da matemática. */
  perguntar(prompt: string, convId: string): Promise<string | null>
  enviar(convId: string, itens: ItemEsperaRevisao[]): void
  arquivoCache: string
  agora?(): number
  log?(linha: string): void
}

export class RevisaoEspera {
  private rodando = new Set<string>()
  constructor(private readonly deps: RevisaoDeps) {}

  /** Chamada a cada pedido do usuário. Nunca lança nem segura o envio. */
  async revisar(convId: string, cwd: string): Promise<void> {
    if (this.rodando.has(convId)) return
    this.rodando.add(convId)
    try {
      const agora = this.deps.agora?.() ?? Date.now()
      const cards = ((await this.deps.cartoes(convId, cwd)) ?? []).filter((c) => boardItemAwaitsUser(c))
      if (!cards.length) return
      const msgs = await this.deps.mensagens(convId)
      const cache = this.lerCache()
      const dia = new Date(agora).toISOString().slice(0, 10)
      const itens: ItemEsperaRevisao[] = []
      let chamadas = 0
      for (const card of cards) {
        const desde = Date.parse(card.updatedAt)
        const horas = Math.max(0, Math.round((agora - desde) / 3_600_000))
        if (agora - desde < ESPERA_LEMBRETE_MS) continue
        const trechos = trechosDoCartao(boardItemTitle(card), respostasDepois(msgs, desde))
        const base: ItemEsperaRevisao = { cardId: card.id, titulo: boardItemTitle(card), horas, sinal: 'parado', motivo: `espera você há ${horas} h` }
        const guardado = cache[card.id]
        if (guardado && guardado.dia === dia && guardado.atualizado === card.updatedAt) {
          itens.push({ ...base, sinal: guardado.sinal === 'parado' ? base.sinal : guardado.sinal, motivo: guardado.sinal === 'parado' ? base.motivo : guardado.motivo, ia: true })
          continue
        }
        if (chamadas < ESPERA_MAX_IA) {
          chamadas++
          const mems = await this.deps.memorias(`${boardItemTitle(card)}. ${card.poUserAction ?? ''}`).catch(() => [])
          const v = lerVeredito((await this.deps.perguntar(perguntaRevisao(card, horas, mems, trechos), convId).catch(() => null)) ?? '')
          if (v) {
            cache[card.id] = { dia, atualizado: card.updatedAt, ...v }
            if (v.sinal !== 'parado') {
              itens.push({ ...base, ...v, ia: true })
              continue
            }
          }
        }
        itens.push(base)
      }
      this.gravarCache(cache)
      if (itens.length) this.deps.enviar(convId, itens)
      this.deps.log?.(`[po] revisão dos que esperam você: ${itens.length} no aviso, ${chamadas} chamada(s) à IA`)
    } catch (e) {
      this.deps.log?.(`[po] revisão dos que esperam você falhou: ${(e as Error)?.message ?? e}`)
    } finally {
      this.rodando.delete(convId)
    }
  }

  private lerCache(): Cache {
    try {
      return JSON.parse(readFileSync(this.deps.arquivoCache, 'utf8')) as Cache
    } catch {
      return {}
    }
  }

  private gravarCache(c: Cache): void {
    try {
      mkdirSync(dirname(this.deps.arquivoCache), { recursive: true })
      writeFileSync(this.deps.arquivoCache, JSON.stringify(c))
    } catch {
      // sem cache: a próxima revisão pergunta de novo
    }
  }
}
