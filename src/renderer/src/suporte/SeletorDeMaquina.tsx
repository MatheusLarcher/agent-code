import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type SVGProps } from 'react'
import {
  SUPORTE_HISTORICO_LIMITES,
  SUPORTE_LIMITES,
  codigoSuporteValido,
  formatarCodigoSuporte,
  maquinaCasaComBusca,
  nomeDaMaquina,
  type SuporteMaquina
} from '@shared/suporteRemoto'
import { IconChevronDown, IconTrash } from '../components/Icons'
import { useUI } from '../ui/UiProvider'
import { haQuanto } from './useMaquinasSuporte'
import { suporteApi } from './useSuporteRemoto'

const DIGITOS = SUPORTE_LIMITES.codigoDigitos

type Icone = SVGProps<SVGSVGElement> & { size?: number }
const Traco = ({ size = 14, children, ...rest }: Icone): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
    {children}
  </svg>
)
const IconeBusca = (p: Icone): JSX.Element => <Traco {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></Traco>
const IconeCadeado = (p: Icone): JSX.Element => <Traco {...p}><path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" /></Traco>
const IconeLapis = (p: Icone): JSX.Element => <Traco {...p}><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></Traco>

/** O selo de quem deixa entrar sem perguntar (lista e faixa conectada). */
export function SeloSemPerguntar(): JSX.Element {
  return (
    <span className="suporte-selo" data-tip="Este computador deixa você entrar sem pedir permissão">
      <IconeCadeado size={11} />
      Sem perguntar
    </span>
  )
}

export interface SeletorDeMaquinaProps {
  maquinas: readonly SuporteMaquina[]
  /** Códigos online agora; null = ainda não consultado. */
  online: ReadonlySet<string> | null
  aberto: boolean
  onAberto: (aberto: boolean) => void
  /** Texto do botão ("Conectar a…", "Trocar máquina"). */
  rotulo: string
  fantasma?: boolean
  desativado?: boolean
  /** Código da sessão atual: escolher a mesma máquina só fecha a lista. */
  atual?: string
  /** Códigos das máquinas conectadas agora, em qualquer conversa. */
  conectadas?: readonly string[]
  onEscolher: (codigo: string) => void
}

/**
 * Botão "Conectar a…" e a lista das máquinas já atendidas: busca (sem caixa e sem
 * acento), ponto de presença só nas confiáveis, e "Novo código" no fim. Teclado:
 * setas e Enter na busca, Esc fecha, F2 renomeia, Delete (busca vazia) tira da lista,
 * e um dígito com a busca vazia vai para o campo do código.
 */
export function SeletorDeMaquina(props: SeletorDeMaquinaProps): JSX.Element {
  const { maquinas, online, aberto, onAberto, onEscolher } = props
  const { notify, confirm } = useUI()
  const [busca, setBusca] = useState('')
  const [codigo, setCodigo] = useState('')
  const [codigoInvalido, setCodigoInvalido] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const [renomeando, setRenomeando] = useState<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  const gatilho = useRef<HTMLButtonElement>(null)
  const campoBusca = useRef<HTMLInputElement>(null)
  const campoCodigo = useRef<HTMLInputElement>(null)
  const focoInicial = useRef<'busca' | 'codigo'>('busca')
  const confirmando = useRef(false)
  const idLista = useId()

  const visiveis = maquinas.filter((m) => maquinaCasaComBusca(m, busca) && (!codigo || m.codigo.includes(codigo)))
  const indiceAtivo = Math.min(ativo, visiveis.length - 1)
  const maquinaAtiva = indiceAtivo >= 0 ? visiveis[indiceAtivo] : undefined
  const idOpcao = (m: SuporteMaquina): string => `${idLista}-${m.codigo}`

  const fechar = (devolverFoco: boolean): void => {
    onAberto(false)
    setBusca('')
    setCodigo('')
    setCodigoInvalido(false)
    setAtivo(0)
    setRenomeando(null)
    if (devolverFoco) gatilho.current?.focus()
  }

  const abrir = (foco: 'busca' | 'codigo', digito = ''): void => {
    focoInicial.current = foco
    if (digito) setCodigo(digito)
    onAberto(true)
  }

  useEffect(() => {
    if (!aberto) return
    const alvo = focoInicial.current === 'codigo' || maquinas.length === 0 ? campoCodigo.current : campoBusca.current
    alvo?.focus()
    // Só na abertura: a lista que muda depois não rouba o foco.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto])

  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent): void => {
      if (!confirmando.current && raiz.current && !raiz.current.contains(e.target as Node)) fechar(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  })

  useEffect(() => {
    if (maquinaAtiva) document.getElementById(idOpcao(maquinaAtiva))?.scrollIntoView?.({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maquinaAtiva?.codigo])

  const escolher = (alvo: string): void => {
    fechar(false)
    if (alvo !== props.atual) onEscolher(alvo)
  }

  const conectarNovo = (evento: FormEvent): void => {
    evento.preventDefault()
    if (!codigoSuporteValido(codigo)) {
      setCodigoInvalido(true)
      notify('erro', `O código tem ${DIGITOS} dígitos. Confira com o cliente e digite de novo.`)
      campoCodigo.current?.focus()
      return
    }
    escolher(codigo)
  }

  const renomear = async (m: SuporteMaquina, texto: string): Promise<void> => {
    setRenomeando(null)
    campoBusca.current?.focus()
    // O campo abre com o nome atual: confirmar sem mexer não grava o nome do PC como apelido.
    if (texto.trim() === nomeDaMaquina(m)) return
    const api = suporteApi()
    try {
      const r = await api?.renomearMaquinaSuporte(m.codigo, texto)
      if (r && !r.ok) notify('erro', r.mensagem)
    } catch {
      notify('erro', 'Não foi possível renomear. Tente de novo.')
    }
  }

  const remover = async (m: SuporteMaquina): Promise<void> => {
    confirmando.current = true
    const ok = await confirm({
      title: 'Tirar da lista',
      message: `${nomeDaMaquina(m)} sai da lista deste computador. Para voltar, conecte de novo pelo código. Do lado do cliente, nada muda.`,
      confirmLabel: 'Tirar da lista',
      cancelLabel: 'Manter',
      danger: true
    }).finally(() => {
      confirmando.current = false
    })
    campoBusca.current?.focus()
    if (!ok) return
    try {
      const r = await suporteApi()?.removerMaquinaSuporte(m.codigo)
      if (r && !r.ok) notify('erro', r.mensagem)
    } catch {
      notify('erro', 'Não foi possível tirar da lista. Tente de novo.')
    }
  }

  const teclaNaBusca = (e: KeyboardEvent<HTMLInputElement>): void => {
    const semModificador = !e.ctrlKey && !e.altKey && !e.metaKey
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!visiveis.length) return
      const passo = e.key === 'ArrowDown' ? 1 : -1
      setAtivo((indiceAtivo + passo + visiveis.length) % visiveis.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (maquinaAtiva) escolher(maquinaAtiva.codigo)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      fechar(true)
    } else if (e.key === 'F2' && maquinaAtiva) {
      e.preventDefault()
      setRenomeando(maquinaAtiva.codigo)
    } else if (e.key === 'Delete' && !busca && maquinaAtiva) {
      e.preventDefault()
      void remover(maquinaAtiva)
    } else if (/^\d$/.test(e.key) && !busca && semModificador) {
      e.preventDefault()
      setCodigo(e.key)
      campoCodigo.current?.focus()
    }
  }

  const teclaNoGatilho = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (aberto) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      abrir('busca')
    } else if (/^\d$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault()
      abrir('codigo', e.key)
    }
  }

  return (
    <div className="suporte-seletor" ref={raiz}>
      <button
        ref={gatilho}
        className={`btn suporte-seletor-gatilho${props.fantasma ? ' ghost' : ''}`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        disabled={props.desativado}
        onClick={() => (aberto ? fechar(false) : abrir('busca'))}
        onKeyDown={teclaNoGatilho}
      >
        <span className="suporte-seletor-rotulo">{props.rotulo}</span>
        <IconChevronDown size={14} aria-hidden="true" />
      </button>
      {aberto && (
        <div className="suporte-lista" role="group" aria-label="Escolher máquina">
          {maquinas.length > 0 && (
            <>
              <label className="suporte-busca">
                <IconeBusca />
                <input
                  ref={campoBusca}
                  type="search"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={idLista}
                  aria-autocomplete="list"
                  aria-activedescendant={maquinaAtiva ? idOpcao(maquinaAtiva) : undefined}
                  aria-label="Buscar máquina"
                  placeholder="Buscar por nome, PC ou código…"
                  autoComplete="off"
                  spellCheck={false}
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value)
                    setAtivo(0)
                  }}
                  onKeyDown={teclaNaBusca}
                />
              </label>
              <div className="suporte-grupo" aria-hidden="true">
                Recentes
              </div>
              <ul className="suporte-itens" id={idLista} role="listbox" aria-label="Máquinas já atendidas">
                {visiveis.map((m, i) => (
                  <ItemDaLista
                    key={m.codigo}
                    id={idOpcao(m)}
                    maquina={m}
                    online={online}
                    conectada={props.conectadas?.includes(m.codigo) ?? false}
                    ativo={i === indiceAtivo}
                    renomeando={renomeando === m.codigo}
                    onAtivar={() => setAtivo(i)}
                    onEscolher={() => escolher(m.codigo)}
                    onRenomear={() => setRenomeando(m.codigo)}
                    onSalvarNome={(texto) => void renomear(m, texto)}
                    onCancelarNome={() => {
                      setRenomeando(null)
                      campoBusca.current?.focus()
                    }}
                    onRemover={() => void remover(m)}
                  />
                ))}
              </ul>
              {visiveis.length === 0 && <div className="suporte-vazio">Nenhuma máquina com esse nome. Use um código novo abaixo.</div>}
            </>
          )}
          <form className="suporte-novo" onSubmit={conectarNovo} noValidate>
            <span className="suporte-novo-rotulo">Novo código</span>
            <input
              ref={campoCodigo}
              className="suporte-codigo"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              name="codigo-do-cliente"
              aria-label="Código do cliente"
              aria-invalid={codigoInvalido || undefined}
              placeholder="000 000 000…"
              value={formatarCodigoSuporte(codigo)}
              onChange={(e) => {
                setCodigo(e.target.value.replace(/\D/g, '').slice(0, DIGITOS))
                setCodigoInvalido(false)
                setAtivo(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  fechar(true)
                }
              }}
            />
            <button className="btn primary" type="submit">
              Conectar
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

interface ItemProps {
  id: string
  maquina: SuporteMaquina
  online: ReadonlySet<string> | null
  conectada: boolean
  ativo: boolean
  renomeando: boolean
  onAtivar: () => void
  onEscolher: () => void
  onRenomear: () => void
  onSalvarNome: (texto: string) => void
  onCancelarNome: () => void
  onRemover: () => void
}

function ItemDaLista({ id, maquina: m, online, conectada, ativo, renomeando, ...acoes }: ItemProps): JSX.Element {
  // Enter/Esc já decidiram: o blur que vem quando o campo some não salva de novo.
  const nomeDecidido = useRef(false)
  useEffect(() => {
    if (renomeando) nomeDecidido.current = false
  }, [renomeando])
  const decidirNome = (texto: string | null): void => {
    if (nomeDecidido.current) return
    nomeDecidido.current = true
    if (texto === null) acoes.onCancelarNome()
    else acoes.onSalvarNome(texto)
  }
  const presenca = !m.confiavel ? null : online === null ? 'consultando' : online.has(m.codigo) ? 'on' : 'off'
  const dica = presenca === 'on' ? 'Online agora' : presenca === 'off' ? 'Desligado ou programa fechado' : 'Consultando…'
  // A ação do botão não pode virar "escolher a máquina" (o clique sobe até o item).
  const so = (acao: () => void) => (e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation()
    e.preventDefault()
    acao()
  }
  return (
    <li
      id={id}
      role="option"
      aria-selected={ativo}
      className="suporte-item"
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={acoes.onAtivar}
      onClick={() => !renomeando && acoes.onEscolher()}
    >
      {presenca ? (
        <span className="suporte-presenca" data-presenca={presenca} role="img" aria-label={dica} data-tip={dica} />
      ) : (
        <span className="suporte-presenca" aria-hidden="true" />
      )}
      {renomeando ? (
        <input
          className="suporte-item-renomear"
          aria-label={`Nome para ${m.pc}`}
          placeholder={m.pc}
          defaultValue={nomeDaMaquina(m)}
          maxLength={SUPORTE_HISTORICO_LIMITES.apelidoMax}
          autoFocus
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') decidirNome(e.currentTarget.value)
            else if (e.key === 'Escape') decidirNome(null)
          }}
          onBlur={(e) => decidirNome(e.currentTarget.value)}
        />
      ) : (
        <span className="suporte-item-nome" translate="no">
          {nomeDaMaquina(m)}
        </span>
      )}
      <span className="suporte-item-fim">
        {conectada && <span className="suporte-tag">Conectada</span>}
        {m.confiavel && <SeloSemPerguntar />}
        <button type="button" tabIndex={-1} className="suporte-item-acao" aria-label={`Renomear ${nomeDaMaquina(m)}`} data-tip="Renomear (F2)" onClick={so(acoes.onRenomear)}>
          <IconeLapis size={13} />
        </button>
        <button type="button" tabIndex={-1} className="suporte-item-acao" aria-label={`Tirar ${nomeDaMaquina(m)} da lista`} data-tip="Tirar da lista (Delete)" onClick={so(acoes.onRemover)}>
          <IconTrash size={13} aria-hidden="true" />
        </button>
      </span>
      <span className="suporte-item-det">
        {m.apelido && (
          <span className="suporte-item-pc" translate="no">
            {m.pc}
          </span>
        )}
        <span className="suporte-item-codigo">{formatarCodigoSuporte(m.codigo)}</span>
        <span>{haQuanto(m.ultimaConexao)}</span>
      </span>
    </li>
  )
}
