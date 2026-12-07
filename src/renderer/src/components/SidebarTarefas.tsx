/**
 * As tarefas com worktree dentro do projeto na barra lateral (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md).
 * Encaixado ANTES da lista atual de conversas do projeto; a lista atual recebe só as conversas sem tarefa.
 */
import { useState } from 'react'
import type { EstadoTarefa, TarefaWorktree } from '@shared/tarefaWorktree'
import type { Conversation } from '../types'
import './sidebarTarefas.css'

export interface GrupoTarefa {
  tarefa: TarefaWorktree
  convs: Conversation[]
}
export type AcaoTarefa = 'abrir-pr' | 'juntar' | 'abrir-pasta' | 'remover'

export function separarPorTarefa(convs: readonly Conversation[]): { tarefas: GrupoTarefa[]; semTarefa: Conversation[] } {
  const grupos = new Map<string, GrupoTarefa>()
  const semTarefa: Conversation[] = []
  for (const c of convs) {
    if (!c.tarefa) {
      semTarefa.push(c)
      continue
    }
    const g = grupos.get(c.tarefa.slug)
    if (g) g.convs.push(c)
    else grupos.set(c.tarefa.slug, { tarefa: c.tarefa, convs: [c] })
  }
  return { tarefas: [...grupos.values()], semTarefa }
}

const ROTULO: Record<EstadoTarefa, string> = { fazendo: 'fazendo', 'em-revisao': 'em revisão', concluida: 'concluída' }
const PR_MARCA: Record<NonNullable<TarefaWorktree['pr']>['estado'], string> = { aberto: '', aprovado: ' ✓', juntado: ' juntado', fechado: ' fechado' }

export function SidebarTarefas({
  grupos,
  estadoDe,
  renderConv,
  onNovaConversa,
  onAcao,
  github,
  ativaId,
  naoLida
}: {
  grupos: readonly GrupoTarefa[]
  estadoDe(g: GrupoTarefa): EstadoTarefa
  renderConv(c: Conversation): JSX.Element
  onNovaConversa(t: TarefaWorktree): void
  onAcao(acao: AcaoTarefa, t: TarefaWorktree, convs: Conversation[]): void
  /** GitHub conectado e projeto no GitHub: mostra "Abrir PR". */
  github: boolean
  ativaId: string | null
  /** Mudou depois da última vez que você abriu a tarefa: nome em negrito e um ponto. */
  naoLida?(g: GrupoTarefa): boolean
}): JSX.Element | null {
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set())
  const [menu, setMenu] = useState<string | null>(null)
  if (grupos.length === 0) return null
  return (
    <div className="tarefas-lista">
      {grupos.map((g) => {
        const { tarefa: t } = g
        const aberta = abertas.has(t.slug) || g.convs.some((c) => c.id === ativaId)
        const estado = estadoDe(g)
        const alternar = (): void =>
          setAbertas((s) => {
            const n = new Set(s)
            if (n.has(t.slug)) n.delete(t.slug)
            else n.add(t.slug)
            return n
          })
        const acao = (a: AcaoTarefa): void => {
          setMenu(null)
          onAcao(a, t, g.convs)
        }
        return (
          <div key={t.slug} className={`tarefa ${estado}${aberta ? ' aberta' : ''}${naoLida?.(g) ? ' nao-lida' : ''}`}>
            <div className="tarefa-linha">
              <button type="button" className="tarefa-principal" onClick={alternar} title={`${t.branch} · ${t.pasta}`}>
                <span className="tarefa-icone" aria-hidden="true">⎇</span>
                <span className="tarefa-nome">{t.nome}</span>
                <span className="tarefa-estado">{ROTULO[estado]}</span>
                {t.pr && <span className="tarefa-pr">PR #{t.pr.numero}{PR_MARCA[t.pr.estado]}</span>}
              </button>
              <button type="button" className="tarefa-mais" aria-label={`Nova conversa na tarefa ${t.nome}`} title="Nova conversa nesta tarefa" onClick={() => onNovaConversa(t)}>
                +
              </button>
              <button type="button" className="tarefa-mais" aria-label={`Ações da tarefa ${t.nome}`} aria-haspopup="menu" aria-expanded={menu === t.slug} onClick={() => setMenu(menu === t.slug ? null : t.slug)}>
                ⋯
              </button>
            </div>
            {menu === t.slug && (
              <div className="tarefa-menu" role="menu">
                {github && !t.pr && <button type="button" role="menuitem" onClick={() => acao('abrir-pr')}>Abrir PR</button>}
                {t.pr && <button type="button" role="menuitem" onClick={() => window.open(t.pr!.url)}>Ver PR no GitHub</button>}
                <button type="button" role="menuitem" onClick={() => acao('juntar')}>Juntar na main</button>
                <button type="button" role="menuitem" onClick={() => acao('abrir-pasta')}>Abrir a pasta</button>
                <button type="button" role="menuitem" className="perigo" onClick={() => acao('remover')}>Remover tarefa</button>
              </div>
            )}
            {aberta && <div className="tarefa-convs">{g.convs.map((c) => renderConv(c))}</div>}
          </div>
        )
      })}
    </div>
  )
}
