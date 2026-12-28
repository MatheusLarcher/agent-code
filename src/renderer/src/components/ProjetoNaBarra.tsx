/**
 * Um projeto na barra lateral no modelo projeto → worktrees: cabeçalho com selo de iniciais e, embaixo, as linhas de
 * worktree — "main" (a pasta do projeto, com as conversas sem tarefa) e cada tarefa (SidebarTarefas). Sem caixa
 * em volta. Sandbox e projetos de outro PC continuam no desenho antigo (Sidebar.tsx).
 */
import { useState, type ReactNode } from 'react'
import type { Conversation } from '../types'
import { SidebarTarefas, separarPorTarefa, type AcaoTarefa, type GrupoTarefa } from './SidebarTarefas'
import type { EstadoTarefa, TarefaWorktree } from '@shared/tarefaWorktree'
import './projetoNaBarra.css'
import { useTemOrigem } from './temOrigem'

export interface TarefasDaBarra {
  estadoDe(g: GrupoTarefa): EstadoTarefa
  onNovaTarefa(path: string): void
  onNovaConversa(path: string, t: TarefaWorktree): void
  onAcao(path: string, acao: AcaoTarefa, t: TarefaWorktree, convs: Conversation[]): void
  github(path: string): boolean
  naoLida?(path: string, g: GrupoTarefa): boolean
}

export function iniciaisDoProjeto(nome: string): string {
  const partes = nome.trim().split(/[\s\-_.]+/).filter(Boolean)
  const ini = partes.length >= 2 ? partes[0][0] + partes[1][0] : (partes[0] ?? '?').slice(0, 2)
  return ini.toUpperCase()
}

/** Cor estável por nome (o mesmo projeto sempre com a mesma cor). */
function corDoProjeto(nome: string): string {
  let h = 0
  for (const ch of nome) h = (h * 31 + ch.charCodeAt(0)) % 360
  return `hsl(${h} 55% 42%)`
}

/** Logo do projeto quando a pasta tem uma; sem logo (ou imagem quebrada), o selo de iniciais. */
function SeloDoProjeto({ nome, icone }: { nome: string; icone?: string | null }): JSX.Element {
  const [quebrada, setQuebrada] = useState(false)
  if (icone && !quebrada) {
    return (
      <span className="projeto-selo logo" aria-hidden="true">
        <img src={icone} alt="" onError={() => setQuebrada(true)} />
      </span>
    )
  }
  return (
    <span className="projeto-selo" style={{ background: corDoProjeto(nome) }} aria-hidden="true">
      {iniciaisDoProjeto(nome)}
    </span>
  )
}

export function quandoCurto(ms: number, agora: number): string {
  const s = Math.max(0, (agora - ms) / 1000)
  if (s < 60) return 'agora'
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86_400) return `${Math.floor(s / 3600)} h`
  return `${Math.floor(s / 86_400)} d`
}

export function ProjetoNaBarra({
  path,
  nome,
  convs,
  aberto,
  onAlternar,
  onAlternarMain,
  agora,
  ocupadas,
  ativaId,
  renderConv,
  sinais,
  onNovaConversa,
  onNovoPlanejamento,
  rodape,
  tarefas,
  icone,
  onTrocarLogo,
  local
}: {
  path: string
  nome: string
  /** Logo da pasta do projeto (data URL) ou null — sem logo fica o selo de iniciais. */
  icone?: string | null
  /** Botão direito no cabeçalho: menu de logo e pasta do projeto. */
  onTrocarLogo?(path: string): void
  convs: readonly Conversation[]
  aberto: boolean
  onAlternar(): void
  /** A linha "main" foi aberta ou recolhida. */
  onAlternarMain?(): void
  agora: number
  ocupadas: ReadonlySet<string>
  ativaId: string | null
  renderConv(c: Conversation): JSX.Element
  /** Os sinais do git (●N ↑N ↓N) do projeto. */
  sinais?: ReactNode
  onNovaConversa(path: string): void
  onNovoPlanejamento?(path: string): void
  /** "Mostrar mais" das conversas do projeto. */
  rodape?: ReactNode
  tarefas: TarefasDaBarra
  /** Só local (sem repositório remoto): outra cor. `undefined` = descobre pelo git. */
  local?: boolean
}): JSX.Element {
  const origem = useTemOrigem(path)
  const soLocal = local ?? origem === false
  const [mainAberta, setMainAberta] = useState(true)
  const { tarefas: grupos, semTarefa } = separarPorTarefa(convs)
  const ocupado = convs.some((c) => ocupadas.has(c.id))
  const mainOcupada = semTarefa.some((c) => ocupadas.has(c.id))
  const ultima = Math.max(0, ...semTarefa.map((c) => c.updatedAt ?? 0))
  return (
    <div className={`projeto-projeto${aberto ? ' aberto' : ''}${soLocal ? ' local' : ''}`}>
      <div className="projeto-cab">
        <button
          type="button"
          className="projeto-cab-principal"
          onClick={onAlternar}
          title={onTrocarLogo ? `${path}\nBotão direito: trocar a logo ou a pasta do projeto` : path}
          aria-expanded={aberto}
          onContextMenu={
            onTrocarLogo
              ? (e) => {
                  e.preventDefault()
                  onTrocarLogo(path)
                }
              : undefined
          }
        >
          <SeloDoProjeto key={icone ?? 'iniciais'} nome={nome} icone={icone} />
          <span className="projeto-nome">{nome}</span>
          {soLocal && <span className="projeto-local" title="Projeto só deste computador (sem repositório no GitHub)">local</span>}
          {ocupado && <span className="projeto-rodando" aria-label="agente trabalhando" />}
        </button>
        {sinais}
        <span className="projeto-acoes">
          <button type="button" className="projeto-icone" aria-label={`Nova tarefa em ${nome}`} title="Nova tarefa: cópia própria do código (worktree) e branch nova" onClick={() => tarefas.onNovaTarefa(path)}>
            ⎇
          </button>
          {onNovoPlanejamento && (
            <button type="button" className="projeto-icone" aria-label="Novo planejamento" title="Novo planejamento neste projeto" onClick={() => onNovoPlanejamento(path)}>
              ▤
            </button>
          )}
          <button type="button" className="projeto-icone" aria-label={`Nova conversa em ${nome}`} title="Nova conversa neste projeto" onClick={() => onNovaConversa(path)}>
            +
          </button>
        </span>
      </div>
      {aberto && (
        <div className="projeto-linhas">
          <button type="button" className={`projeto-linha main${mainOcupada ? ' ocupada' : ''}`} aria-expanded={mainAberta} onClick={() => { setMainAberta((v) => !v); onAlternarMain?.() }}>
            <span className="projeto-linha-icone" aria-hidden="true">⌂</span>
            <span className="projeto-linha-nome">main</span>
            <span className="projeto-linha-info">{semTarefa.length > 0 ? quandoCurto(ultima, agora) : ''}</span>
          </button>
          {mainAberta && (
            <div className="projeto-convs">
              {semTarefa.map((c) => renderConv(c))}
              {rodape}
            </div>
          )}
          <SidebarTarefas
            grupos={grupos}
            estadoDe={tarefas.estadoDe}
            renderConv={renderConv}
            onNovaConversa={(t) => tarefas.onNovaConversa(path, t)}
            onAcao={(acao, t, cs) => tarefas.onAcao(path, acao, t, cs)}
            github={tarefas.github(path)}
            ativaId={ativaId}
            naoLida={tarefas.naoLida ? (g) => tarefas.naoLida!(path, g) : undefined}
          />
          <button type="button" className="projeto-linha nova" onClick={() => tarefas.onNovaTarefa(path)}>
            <span className="projeto-linha-icone" aria-hidden="true">+</span>
            <span className="projeto-linha-nome">Nova tarefa</span>
          </button>
        </div>
      )}
    </div>
  )
}
