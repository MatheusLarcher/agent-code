import { useMemo, useState } from 'react'
import type { GithubRepoView } from '@shared/githubRepos'
import { IconFolder } from '../../components/Icons'
import { IconGitAlert, IconGitLock, IconGitX } from '../../git/GitIcons'
import { useGitModalFocus } from '../../git/useGitModalFocus'
import { GithubIcon } from '../GithubIcon'
import { openGithubDialog, useGithub } from '../githubStore'
import { closeGithubRepos, pushedLabel } from './projectOrigin'
import { cloneErrorText, useGithubRepos } from './useGithubRepos'
import '../../git/git.css'
import './githubRepos.css'

interface Props {
  /** Abre a pasta como projeto e cria/volta para a conversa vazia dele. */
  onOpen(path: string): void
  notify(kind: 'sucesso' | 'aviso', text: string): void
}

const orgHelpUrl = (clientId: string): string =>
  clientId ? `https://github.com/settings/connections/applications/${encodeURIComponent(clientId)}` : 'https://github.com/settings/applications'

/** Tela D: "Seus projetos do GitHub". Abrir copia (clona) e abre como projeto. */
export function GithubReposDialog({ onOpen, notify }: Props): JSX.Element {
  const github = useGithub()
  const connected = !!github.status?.connected
  const { list, root, clientId, cloning, reload, loadMore, clone, pickRoot } = useGithubRepos(connected)
  const [query, setQuery] = useState('')
  const [rowError, setRowError] = useState<{ fullName: string; text: string } | null>(null)
  const card = useGitModalFocus(!!cloning, closeGithubRepos)

  const shown = useMemo(() => {
    if (list.kind !== 'ready') return []
    const q = query.trim().toLowerCase()
    return q ? list.repos.filter((r) => r.fullName.toLowerCase().includes(q)) : list.repos
  }, [list, query])

  const open = async (repo: GithubRepoView): Promise<void> => {
    if (cloning) return
    setRowError(null)
    const r = await clone(repo)
    if (r.ok) {
      closeGithubRepos()
      onOpen(r.path)
      notify('sucesso', r.existed ? `Projeto ${repo.name} aberto.` : `Projeto ${repo.name} copiado e aberto.`)
    } else if (r.reason === 'canceled') {
      notify('aviso', 'Cópia cancelada. Nada ficou pela metade.')
    } else {
      setRowError({ fullName: repo.fullName, text: cloneErrorText(r) })
    }
  }
  const connect = (): void => { closeGithubRepos(); openGithubDialog() }

  return (
    <div className="modal-overlay" onClick={() => !cloning && closeGithubRepos()}>
      <div ref={card} tabIndex={-1} className="modal-card git-modal repos-dialog" role="dialog" aria-modal="true" aria-labelledby="repos-title" aria-busy={!!cloning} onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head">
          <GithubIcon /><h3 id="repos-title">Seus projetos do GitHub <span className="git-term">(repositórios)</span></h3>
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={!!cloning} onClick={closeGithubRepos}><IconGitX /></button>
        </div>
        <div className="git-modal-body">
          {!connected ? (
            github.loading ? <RepoSkeleton /> : <div className="repos-state">
              <p className="strong">Conecte sua conta do GitHub para ver seus projetos.</p>
              <button type="button" className="git-btn primary" onClick={connect}>Conectar GitHub</button>
            </div>
          ) : list.kind === 'loading' ? <RepoSkeleton /> : list.kind === 'error' ? (
            <div className="repos-state" role="alert">
              <p className="strong">{list.reason === 'disconnected' ? 'A conexão com o GitHub expirou. Conecte de novo para ver seus projetos.' : 'Não deu para carregar seus projetos. Confira sua conexão.'}</p>
              {list.reason === 'disconnected'
                ? <button type="button" className="git-btn primary" onClick={connect}>Conectar GitHub</button>
                : <button type="button" className="git-btn" onClick={reload}>Tentar de novo</button>}
            </div>
          ) : list.repos.length === 0 ? (
            <div className="repos-state"><p className="strong">Você ainda não tem projetos no GitHub.</p></div>
          ) : (
            <>
              <input className="repos-search" type="search" placeholder="Buscar pelo nome…" aria-label="Buscar projeto pelo nome" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="git-files repos-list">
                {shown.map((repo) => {
                  const busy = cloning?.fullName === repo.fullName
                  return (
                    <div className="repo-row" key={repo.fullName}>
                      <div className="col">
                        <div className="name">
                          <span className="repo-name">{repo.name}</span>
                          {repo.private && <span className="repo-tag"><IconGitLock size={11} />privado</span>}
                          {!repo.mine && <span className="repo-tag">de {repo.owner}</span>}
                        </div>
                        {busy ? <>
                          <div className="meta" role="status">Copiando para esta máquina <span className="git-term">(clonando)</span>… {cloning.percent}%</div>
                          <div className="repo-progress" role="progressbar" aria-label={`Copiando ${repo.name}`} aria-valuenow={cloning.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${cloning.percent}%` }} /></div>
                        </> : <div className="meta">{[repo.local && 'Já está nesta máquina', pushedLabel(repo.pushedAt)].filter(Boolean).join(' · ')}</div>}
                        {rowError?.fullName === repo.fullName && <div className="repo-error" role="alert"><IconGitAlert size={13} />{rowError.text}</div>}
                      </div>
                      {busy
                        ? <button type="button" className="git-btn ghost" onClick={() => void window.api.githubCloneCancel()}>Cancelar</button>
                        : <button type="button" className="git-btn" disabled={!!cloning} data-tip={repo.local ? 'Abrir o projeto que já está nesta máquina' : 'Copiar para esta máquina (clonar) e abrir'} onClick={() => void open(repo)}>Abrir</button>}
                    </div>
                  )
                })}
                {shown.length === 0 && <p className="repos-none">Nenhum projeto com esse nome{list.hasMore ? ' entre os carregados' : ''}.</p>}
              </div>
              {list.hasMore && <button type="button" className="git-btn ghost repos-more" disabled={list.more === 'loading'} onClick={loadMore}>{list.more === 'loading' ? 'Carregando…' : list.more === 'error' ? 'Não deu para carregar. Tentar de novo' : 'Carregar mais'}</button>}
            </>
          )}
          {connected && <p className="repos-org">Não achou um projeto de empresa? Peça ao dono da organização para liberar o Agent Code. <a href={orgHelpUrl(clientId)} target="_blank" rel="noopener noreferrer">Ver acesso no GitHub</a></p>}
        </div>
        <div className="git-modal-foot">
          <div className="repos-folder left"><IconFolder size={14} />Guardando em <code data-tip={root}>{root || '…'}</code></div>
          <button type="button" className="git-btn ghost" disabled={!!cloning} onClick={() => void pickRoot()}>Trocar pasta</button>
        </div>
      </div>
    </div>
  )
}

function RepoSkeleton(): JSX.Element {
  return (
    <div className="git-files repos-list" aria-busy="true" aria-label="Carregando seus projetos">
      {[0, 1, 2, 3].map((i) => <div className="repo-row sk" key={i}><div className="col"><i className="sk-line w40" /><i className="sk-line w25" /></div><i className="sk-btn" /></div>)}
    </div>
  )
}
