import { useState } from 'react'
import type { SkillRepetidasGrupo } from '@shared/ipc'
import { ipcErrorMessage } from '../ipcError'

interface Props {
  /** Depois de juntar: a lista de skills da tela relê o disco. */
  onMudou: () => void
}

type Estado = { fase: 'parado' } | { fase: 'procurando' } | { fase: 'pronto'; grupos: SkillRepetidasGrupo[]; analisadas: number }

const vezes = (n: number): string => (n === 0 ? 'nunca usada' : n === 1 ? 'usada 1 vez' : `usada ${n} vezes`)

/**
 * Configurações › Skills › Skills repetidas: o Sonnet aponta os grupos (só quando o usuário clica) e cada
 * grupo pode virar uma skill só, escrita pela IA, com prévia antes de gravar. As antigas vão para o backup.
 */
export function SkillRepetidas({ onMudou }: Props): JSX.Element {
  const [estado, setEstado] = useState<Estado>({ fase: 'parado' })
  const [erro, setErro] = useState<string | null>(null)
  const [feito, setFeito] = useState<string | null>(null)

  const procurar = async (): Promise<void> => {
    setErro(null)
    setFeito(null)
    setEstado({ fase: 'procurando' })
    try {
      const r = await window.api.skillRepetidasProcurar()
      if (r.ok) setEstado({ fase: 'pronto', grupos: r.grupos, analisadas: r.analisadas })
      else {
        setErro(r.message)
        setEstado({ fase: 'parado' })
      }
    } catch (e) {
      setErro(ipcErrorMessage(e, 'erro desconhecido'))
      setEstado({ fase: 'parado' })
    }
  }

  const juntou = (grupo: SkillRepetidasGrupo, manter: string, backup: string): void => {
    const outras = grupo.skills.filter((s) => s.name !== manter).map((s) => s.name)
    setFeito(`${manter} agora reúne ${outras.join(', ')}. As skills antigas estão guardadas em ${backup}.`)
    setEstado((e) => (e.fase === 'pronto' ? { ...e, grupos: e.grupos.filter((g) => g !== grupo) } : e))
    onMudou()
  }

  return (
    <section className="settings-section" aria-labelledby="skill-rep-titulo">
      <div className="settings-row">
        <span>
          <strong id="skill-rep-titulo">Skills repetidas</strong>
          <span className="settings-desc">
            O Claude lê o nome e a descrição das skills que você instalou e aponta as que fazem o mesmo trabalho, com quantas vezes
            cada uma foi usada. Cada busca gasta perto de 10 mil tokens.
          </span>
        </span>
        <button type="button" className="btn ghost" onClick={() => void procurar()} disabled={estado.fase === 'procurando'}>
          {estado.fase === 'procurando' ? 'Procurando…' : 'Procurar repetidas'}
        </button>
      </div>
      {erro && (
        <span className="settings-warn" role="alert">
          {erro}
        </span>
      )}
      {feito && (
        <span className="settings-hint" role="status">
          {feito}
        </span>
      )}
      {estado.fase === 'pronto' && estado.grupos.length === 0 && (
        <span className="settings-hint">Nenhuma repetida entre as {estado.analisadas} skills que você instalou.</span>
      )}
      {estado.fase === 'pronto' && estado.grupos.map((g) => <GrupoRepetido key={g.skills.map((s) => s.name).join('|')} grupo={g} onJuntou={juntou} />)}
    </section>
  )
}

type Juncao = { fase: 'escolhendo' } | { fase: 'escrevendo' } | { fase: 'previa'; texto: string } | { fase: 'gravando'; texto: string }

function GrupoRepetido({ grupo, onJuntou }: { grupo: SkillRepetidasGrupo; onJuntou: (g: SkillRepetidasGrupo, manter: string, backup: string) => void }): JSX.Element {
  const [manter, setManter] = useState(grupo.recomendada)
  const [j, setJ] = useState<Juncao>({ fase: 'escolhendo' })
  const [erro, setErro] = useState<string | null>(null)
  const nomes = grupo.skills.map((s) => s.name)
  const travado = j.fase !== 'escolhendo'

  const escrever = async (): Promise<void> => {
    setErro(null)
    setJ({ fase: 'escrevendo' })
    try {
      const r = await window.api.skillJuncaoPrevia(nomes, manter)
      if (r.ok) setJ({ fase: 'previa', texto: r.texto })
      else {
        setErro(r.message)
        setJ({ fase: 'escolhendo' })
      }
    } catch (e) {
      setErro(ipcErrorMessage(e, 'erro desconhecido'))
      setJ({ fase: 'escolhendo' })
    }
  }

  const gravar = async (texto: string): Promise<void> => {
    setErro(null)
    setJ({ fase: 'gravando', texto })
    try {
      const r = await window.api.skillJuncaoAplicar(nomes, manter, texto)
      if (r.ok) onJuntou(grupo, manter, r.backup)
      else {
        setErro(r.message)
        setJ({ fase: 'previa', texto })
      }
    } catch (e) {
      setErro(ipcErrorMessage(e, 'erro desconhecido'))
      setJ({ fase: 'previa', texto })
    }
  }

  return (
    <div className="skill-rep" aria-label={`Grupo ${grupo.tipo}`}>
      <h4 className="skill-cat-head">
        <span>{grupo.tipo}</span>
        <small>{grupo.skills.length} skills</small>
      </h4>
      {grupo.motivo && <p className="skill-rep-motivo">{grupo.motivo}</p>}
      <fieldset className="skill-rep-lista" disabled={travado}>
        <legend>Qual nome fica</legend>
        {grupo.skills.map((s) => (
          <label key={s.name} className="skill-rep-item" title={s.description}>
            <input type="radio" name={`manter-${nomes.join('|')}`} value={s.name} checked={manter === s.name} onChange={() => setManter(s.name)} />
            <code>{s.name}</code>
            <span className="skill-rep-usos">{vezes(s.usos)}</span>
            {s.name === grupo.recomendada && <span className="skill-tier-badge on">mais usada</span>}
          </label>
        ))}
      </fieldset>
      {erro && (
        <span className="settings-warn" role="alert">
          {erro}
        </span>
      )}
      {j.fase === 'escolhendo' && (
        <button type="button" className="btn ghost" onClick={() => void escrever()}>
          Juntar com IA
        </button>
      )}
      {j.fase === 'escrevendo' && <span className="settings-hint">O Claude está escrevendo a skill juntada. Pode levar um ou dois minutos…</span>}
      {(j.fase === 'previa' || j.fase === 'gravando') && (
        <div className="skill-rep-previa">
          <label className="settings-desc" htmlFor={`previa-${manter}`}>
            Prévia de {manter} (dá para editar antes de gravar). As outras {grupo.skills.length - 1} saem da pasta de skills e ficam guardadas.
          </label>
          <textarea
            id={`previa-${manter}`}
            className="settings-input skill-rep-texto"
            value={j.texto}
            readOnly={j.fase === 'gravando'}
            onChange={(e) => setJ({ fase: 'previa', texto: e.target.value })}
            spellCheck={false}
          />
          <div className="skill-rep-acoes">
            <button type="button" className="btn" onClick={() => void gravar(j.texto)} disabled={j.fase === 'gravando'}>
              {j.fase === 'gravando' ? 'Gravando…' : 'Gravar skill juntada'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setJ({ fase: 'escolhendo' })} disabled={j.fase === 'gravando'}>
              Descartar prévia
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
