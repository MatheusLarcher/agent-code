/**
 * Skillado — o roteador: um modelo pequeno lê o catálogo inteiro das skills (fica em cache no prompt de
 * sistema: muda só quando uma skill muda), as regras do usuário, o fim da conversa, os arquivos que o
 * agente mexeu e o pedido, e devolve as skills para indicar e, com certeza, a que vale carregar.
 *
 * Por que modelo e não só conta (medido em 01/12, docs/SKILLADO.md): nos 83 pedidos reais com skill,
 * palavras + sentido punham a certa entre as 3 primeiras em só 13 — escolher skill é entender o TIPO de
 * trabalho ("vamos pensar" → brainstorming), não achar o mesmo assunto, como nas memórias.
 */
import type { EntradaSkillado, FichaSkill } from './indice'

export const SKILLADO_MODELO = 'claude-haiku-5-5'
/** No máximo quantas skills ele indica. */
export const SKILLADO_MAX = 3

export interface DecisaoSkillado {
  indicar: string[]
  /** A skill cujo SKILL.md vai junto do pedido (null = nenhuma com certeza). */
  carregar: string | null
  /** Uma frase: por que (vai para o painel e para a dica ao agente). */
  motivo: string
}

const resumo = (t: string, max = 220): string => {
  const limpo = t.replace(/\s+/g, ' ').trim()
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo
}

/** O prompt de sistema: instrução + catálogo + regras do usuário. Estável entre mensagens (cache). */
export function promptSistema(fichas: readonly FichaSkill[]): string {
  const catalogo = [...fichas]
    .sort((a, b) => a.nome.localeCompare(b.nome))
    .map((f) => `- ${f.nome}: ${resumo(f.descricao)}`)
    .join('\n')
  const regras = fichas.flatMap((f) => f.regras.map((r) => `- ${r} → ${f.nome}`)).join('\n')
  return `Você é o Skillado: escolhe quais skills o agente de programação deve usar na próxima mensagem do usuário.

Uma skill é um manual de COMO fazer um tipo de trabalho (desenhar tela, revisar código, planejar, escrever teste, montar planilha…). Escolha pelo TIPO de trabalho que a mensagem pede agora — leia a conversa e os arquivos: "pode seguir" continua o trabalho em andamento.

Responda SÓ com JSON: {"indicar": ["nome", ...], "carregar": "nome" | null, "motivo": "uma frase curta em português"}
- "indicar": até ${SKILLADO_MAX} skills do catálogo que ajudam de verdade neste pedido; [] quando nenhuma ajuda (conversa solta, pergunta simples, tarefa que nenhuma skill cobre). Na dúvida, menos.
- "carregar": uma das indicadas SÓ quando você tem certeza de que ela é o manual central deste pedido; senão null.
- Use só nomes que estão no catálogo, escritos igual.
${regras ? `\nRegras do usuário (valem mais que o seu palpite):\n${regras}\n` : ''}
Catálogo:
${catalogo}`
}

/** A mensagem da vez: conversa antes, arquivos mexidos e o pedido. */
export function promptPedido(e: EntradaSkillado, historico: ReadonlyArray<{ skill: string; vezes: number }> = []): string {
  const arquivos = (e.arquivos ?? []).map((a) => a.split(/[\\/]/).slice(-2).join('/')).slice(-8)
  return [
    e.conversa?.trim() ? `# CONVERSA ANTES (fim)\n${e.conversa.slice(-900)}` : '# CONVERSA ANTES\n(início da conversa)',
    arquivos.length ? `# ARQUIVOS QUE O AGENTE MEXEU\n${arquivos.join('\n')}` : '',
    // Dica, não ordem: o que os pedidos mais parecidos do usuário usaram. Diz QUAL costuma ser usada
    // quando o trabalho é desse tipo; SE precisa de skill, quem decide é o modelo.
    historico.length
      ? `# PEDIDOS PARECIDOS DO USUÁRIO USARAM (dica: só vale se este pedido precisar de skill)\n${historico.slice(0, 5).map((h) => `${h.skill} (${h.vezes}×)`).join(', ')}`
      : '',
    `# MENSAGEM AGORA\n${e.pedido.slice(0, 1500)}`
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Lê a resposta do modelo; nomes fora do catálogo são descartados. null = resposta inválida. */
export function lerDecisao(texto: string | null, nomes: ReadonlySet<string>): DecisaoSkillado | null {
  const m = texto ? /\{[\s\S]*\}/.exec(texto) : null
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { indicar?: unknown; carregar?: unknown; motivo?: unknown }
    const indicar = (Array.isArray(j.indicar) ? j.indicar : []).filter((n): n is string => typeof n === 'string' && nomes.has(n)).slice(0, SKILLADO_MAX)
    const carregar = typeof j.carregar === 'string' && indicar.includes(j.carregar) ? j.carregar : null
    return { indicar, carregar, motivo: typeof j.motivo === 'string' ? resumo(j.motivo, 160) : '' }
  } catch {
    return null
  }
}
