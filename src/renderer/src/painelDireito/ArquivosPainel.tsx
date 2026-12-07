/** Os arquivos da pasta do projeto (a mesma leitura do Mapa), em árvore. Clicar abre o arquivo. */
import { useMemo, useState } from 'react'
import type { ProjectNode } from '@shared/ipc'

export interface NoArvore extends ProjectNode {
  nivel: number
}

/** Ordena como um explorador: dentro de cada pasta, as pastas primeiro e depois os arquivos, por nome. */
export function arvoreDe(nodes: readonly ProjectNode[]): NoArvore[] {
  const filhos = new Map<string, ProjectNode[]>()
  for (const n of nodes) {
    const pai = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : ''
    filhos.set(pai, [...(filhos.get(pai) ?? []), n])
  }
  const out: NoArvore[] = []
  const visitar = (pai: string, nivel: number): void => {
    const lista = [...(filhos.get(pai) ?? [])].sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1))
    for (const n of lista) {
      out.push({ ...n, nivel })
      if (n.isDir) visitar(n.path, nivel + 1)
    }
  }
  visitar('', 0)
  return out
}

export function ArquivosPainel({ nodes, projeto, onAbrir }: { nodes: readonly ProjectNode[]; projeto: string; onAbrir(caminho: string): void }): JSX.Element {
  const [fechadas, setFechadas] = useState<Set<string>>(() => new Set())
  const arvore = useMemo(() => arvoreDe(nodes), [nodes])
  if (!projeto) return <p className="arquivos-vazio">Abra uma conversa num projeto para ver os arquivos dele.</p>
  const escondido = (p: string): boolean => [...fechadas].some((f) => p.startsWith(`${f}/`))
  return (
    <div className="arquivos" role="tree" aria-label="Arquivos do projeto">
      {arvore.filter((n) => !escondido(n.path)).map((n) => (
        <button
          key={n.path}
          type="button"
          role="treeitem"
          className={`arquivos-item${n.isDir ? ' pasta' : ''}`}
          style={{ paddingLeft: 8 + n.nivel * 14 }}
          aria-expanded={n.isDir ? !fechadas.has(n.path) : undefined}
          title={n.path}
          onClick={() =>
            n.isDir
              ? setFechadas((s) => {
                  const nova = new Set(s)
                  if (nova.has(n.path)) nova.delete(n.path)
                  else nova.add(n.path)
                  return nova
                })
              : onAbrir(`${projeto.replace(/[\/]+$/, '')}/${n.path}`)
          }
        >
          <span className="arquivos-ico" aria-hidden="true">{n.isDir ? (fechadas.has(n.path) ? '▸' : '▾') : '·'}</span>
          {n.name}
        </button>
      ))}
    </div>
  )
}
