/** O painel da direita configurável: quais painéis viram abas e em que ordem. Guardado só neste PC. */
export type PainelId = 'board' | 'scrum' | 'preview' | 'memorias' | 'skillado' | 'arquivos' | 'po' | 'assistentes' | 'integracoes'

export const CATALOGO_PAINEIS: readonly { id: PainelId; nome: string; dica: string }[] = [
  { id: 'preview', nome: 'Preview', dica: 'Ver sites, páginas e arquivos sem sair do app' },
  { id: 'board', nome: 'Quadro', dica: 'Os pedidos do projeto e o que espera você' },
  { id: 'memorias', nome: 'Memórias', dica: 'O que o app buscou de memória para a mensagem' },
  { id: 'skillado', nome: 'Skillado', dica: 'As skills indicadas para a mensagem' },
  { id: 'scrum', nome: 'Scrum Master', dica: 'As cobranças de hoje em todos os projetos' },
  { id: 'arquivos', nome: 'Arquivos', dica: 'Os arquivos da pasta do projeto' },
  { id: 'po', nome: 'PO', dica: 'Conversar com o PO sobre os pedidos do projeto' },
  { id: 'assistentes', nome: 'Assistentes', dica: 'Memorista, Bibliotecário, PO e Scrum: ligar e ajustar' },
  { id: 'integracoes', nome: 'Integrações', dica: 'GitHub e outras contas ligadas ao app' }
]
export const PAINEL_PADRAO: readonly PainelId[] = ['preview', 'memorias', 'skillado']

const CHAVE = 'agentcode.painelDireito'
const VALIDOS = new Set<string>(CATALOGO_PAINEIS.map((p) => p.id))

export function lerAbas(): PainelId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as unknown
    if (!Array.isArray(raw)) return [...PAINEL_PADRAO]
    const abas = [...new Set(raw.filter((x): x is PainelId => typeof x === 'string' && VALIDOS.has(x)))]
    return abas.length > 0 ? abas : [...PAINEL_PADRAO]
  } catch {
    return [...PAINEL_PADRAO]
  }
}

export function gravarAbas(abas: readonly PainelId[]): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(abas))
  } catch {
    // sem armazenamento, a escolha dura até fechar o app
  }
}

export function alternarAba(abas: readonly PainelId[], id: PainelId): PainelId[] {
  if (!abas.includes(id)) return [...abas, id]
  return abas.length > 1 ? abas.filter((a) => a !== id) : [...abas]
}

export function moverAba(abas: readonly PainelId[], id: PainelId, passo: -1 | 1): PainelId[] {
  const i = abas.indexOf(id)
  const j = i + passo
  if (i < 0 || j < 0 || j >= abas.length) return [...abas]
  const nova = [...abas]
  ;[nova[i], nova[j]] = [nova[j], nova[i]]
  return nova
}

export function abaAtiva(abas: readonly PainelId[], ativa: PainelId): PainelId {
  return abas.includes(ativa) ? ativa : abas[0]
}
