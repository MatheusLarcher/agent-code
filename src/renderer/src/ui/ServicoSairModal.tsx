import { useEffect, useRef, useState } from 'react'
import { useUI } from './UiProvider'
import { IconPower } from '../components/Icons'
import { servicoApi } from '../servico'
import './servico.css'

/**
 * "Sair…" do ícone na bandeja com o modo serviço ligado: avisa que o vigia abre o
 * app de novo em segundos e oferece desligar o modo antes de fechar.
 */
export function ServicoSairModal(): JSX.Element | null {
  const { notify } = useUI()
  const [aberto, setAberto] = useState(false)
  const [enviando, setEnviando] = useState<'desligar' | 'sair' | null>(null)
  const api = servicoApi()

  useEffect(() => api?.onServicoSairPedido(() => setAberto(true)), [api])

  // O aviso da checagem depois de reiniciar (Linux: o login automático falhou): um toast por aviso.
  const avisado = useRef('')
  useEffect(() => {
    if (!api) return
    const mostrar = (aviso?: string): void => {
      if (!aviso || avisado.current === aviso) return
      avisado.current = aviso
      notify('aviso', aviso)
    }
    void api.getServico(false).then((e) => mostrar(e.aviso), () => undefined)
    return api.onServicoMudou((e) => mostrar(e.aviso))
  }, [api, notify])

  useEffect(() => {
    if (!aberto) return
    const tecla = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !enviando) setAberto(false)
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [aberto, enviando])

  if (!api || !aberto) return null

  const sair = async (desligar: boolean): Promise<void> => {
    setEnviando(desligar ? 'desligar' : 'sair')
    try {
      const r = await api.sairDoApp(desligar)
      // Desligou e o app está fechando; ou não desligou e o app segue aberto com o motivo.
      if (r && !r.ok) {
        notify(r.cancelado ? 'aviso' : 'erro', r.mensagem)
        setEnviando(null)
      }
    } catch {
      notify('erro', 'Não foi possível fechar o app. Tente de novo.')
      setEnviando(null)
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !enviando && setAberto(false)}>
      <div
        className="modal-card servico-sair"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="servico-sair-titulo"
        aria-describedby="servico-sair-texto"
        aria-busy={!!enviando}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="servico-sair-titulo">
          <IconPower size={16} aria-hidden="true" /> Fechar o Agent Code?
        </h3>
        <p id="servico-sair-texto">
          O modo serviço está ligado: o vigia abre o app de novo em alguns segundos. Para ele ficar fechado, desligue o modo
          serviço.
        </p>
        <div className="servico-acoes">
          <button type="button" className="btn ghost" disabled={!!enviando} onClick={() => setAberto(false)}>
            Cancelar
          </button>
          <button type="button" className="btn" disabled={!!enviando} onClick={() => void sair(false)}>
            {enviando === 'sair' ? 'Fechando…' : 'Fechar assim mesmo'}
          </button>
          <button type="button" className="btn primary" autoFocus disabled={!!enviando} onClick={() => void sair(true)}>
            {enviando === 'desligar' ? 'Desligando…' : 'Desligar o modo e fechar'}
          </button>
        </div>
      </div>
    </div>
  )
}
