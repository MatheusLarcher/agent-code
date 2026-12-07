/** A janela "Nova tarefa": nome (ou uma issue do GitHub) e a branch base. Cria a worktree pelo app. */
import { useEffect, useState } from 'react'
import type { TarefaWorktree } from '@shared/tarefaWorktree'
import type { WorktreeApi, WorktreeIssue } from '@shared/worktreeIpc'
import './novaTarefaDialog.css'

export function NovaTarefaDialog({
  projeto,
  github,
  api,
  onCriada,
  onFechar
}: {
  projeto: string
  github: boolean
  api: Pick<WorktreeApi, 'worktreeCriar' | 'worktreeIssues'>
  onCriada(t: TarefaWorktree): void
  onFechar(): void
}): JSX.Element {
  const [aba, setAba] = useState<'nome' | 'issue'>('nome')
  const [nome, setNome] = useState('')
  const [base, setBase] = useState('main')
  const [issue, setIssue] = useState<WorktreeIssue | null>(null)
  const [issues, setIssues] = useState<WorktreeIssue[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)

  useEffect(() => {
    if (aba !== 'issue' || issues) return
    void api.worktreeIssues({ projeto }).then((r) => (r.ok ? setIssues(r.valor) : setErro(r.mensagem)))
  }, [aba, issues, api, projeto])

  const criar = async (): Promise<void> => {
    setCriando(true)
    setErro(null)
    const r = await api.worktreeCriar({ projeto, nome: nome.trim(), base: base.trim() || 'main', ...(issue ? { issue } : {}) })
    setCriando(false)
    if (!r.ok) return setErro(r.mensagem)
    onCriada(issue ? { ...r.valor, issue } : r.valor)
  }

  return (
    <div className="nova-tarefa-fundo" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="nova-tarefa" role="dialog" aria-modal="true" aria-labelledby="nova-tarefa-titulo">
        <h2 id="nova-tarefa-titulo">Nova tarefa</h2>
        <p className="nova-tarefa-ajuda">A tarefa ganha uma cópia própria do código, numa branch nova, para o agente trabalhar sem atrapalhar as outras conversas.</p>
        {github && (
          <div className="nova-tarefa-abas" role="tablist">
            <button type="button" role="tab" aria-selected={aba === 'nome'} onClick={() => setAba('nome')}>Pelo nome</button>
            <button type="button" role="tab" aria-selected={aba === 'issue'} onClick={() => setAba('issue')}>Da issue do GitHub</button>
          </div>
        )}
        {aba === 'issue' && (
          <div className="nova-tarefa-issues">
            {issues === null && !erro && <p className="nova-tarefa-ajuda">Carregando as issues…</p>}
            {issues?.length === 0 && <p className="nova-tarefa-ajuda">Nenhuma issue aberta neste repositório.</p>}
            {issues?.map((i) => (
              <button
                key={i.numero}
                type="button"
                className={issue?.numero === i.numero ? 'escolhida' : ''}
                onClick={() => {
                  setIssue(i)
                  setNome(i.titulo)
                }}
              >
                #{i.numero} {i.titulo}
              </button>
            ))}
          </div>
        )}
        <label>
          Nome da tarefa
          <input autoFocus value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Tela de login" />
        </label>
        <label>
          Branch base
          <input value={base} maxLength={200} onChange={(e) => setBase(e.target.value)} />
        </label>
        {erro && <p className="nova-tarefa-erro" role="alert">{erro}</p>}
        <div className="nova-tarefa-botoes">
          <button type="button" onClick={onFechar}>Cancelar</button>
          <button type="button" className="primario" disabled={!nome.trim() || criando} onClick={() => void criar()}>
            {criando ? 'Criando…' : 'Criar tarefa'}
          </button>
        </div>
      </div>
    </div>
  )
}
