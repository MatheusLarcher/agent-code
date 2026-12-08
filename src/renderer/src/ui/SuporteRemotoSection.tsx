import { useEffect, useId, useState } from 'react'
import { SUPORTE_AJUSTES_LIMITES, SUPORTE_LINK_CLIENTE, type SuporteAjustes, type SuporteAjustesPatch } from '@shared/suporteRemoto'
import { useUI } from './UiProvider'
import { IconCopy, IconHeadset } from '../components/Icons'
import { suporteApi } from '../suporte/useSuporteRemoto'
import '../suporte/suporteRemoto.css'

/**
 * Seção "Suporte Remoto" de Configurações. Autocontida, como a do Chrome: lê e grava pelos
 * canais do suporte, que validam no processo principal. Não pede chave: o acesso vem do
 * código que o cliente lê e do Permitir dele.
 */
export function SuporteRemotoSection(): JSX.Element | null {
  const { notify } = useUI()
  const [ajustes, setAjustes] = useState<SuporteAjustes | null>(null)
  const [nome, setNome] = useState('')
  const [salvando, setSalvando] = useState(false)
  const idNome = useId()
  const api = suporteApi()

  useEffect(() => {
    const canal = suporteApi()
    if (!canal) return
    let vivo = true
    const receber = (a: SuporteAjustes): void => {
      if (!vivo) return
      setAjustes(a)
      setNome(a.tecnico)
    }
    void canal.getSuporteAjustes().then(receber).catch(() => undefined)
    const sair = canal.onSuporteAjustesMudou(receber)
    return () => {
      vivo = false
      sair()
    }
  }, [])

  if (!api) return null

  /** Manda o patch; o main valida. */
  const salvar = async (patch: SuporteAjustesPatch, feito: string): Promise<void> => {
    setSalvando(true)
    try {
      const resultado = await api.salvarSuporteAjustes(patch)
      if (!resultado.ok) {
        notify('erro', resultado.mensagem)
        return
      }
      setAjustes(resultado.ajustes)
      setNome(resultado.ajustes.tecnico)
      notify('sucesso', feito)
    } catch {
      notify('erro', 'Não foi possível salvar. Tente de novo.')
    } finally {
      setSalvando(false)
    }
  }

  const copiarLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(SUPORTE_LINK_CLIENTE)
      notify('sucesso', 'Link copiado.')
    } catch {
      notify('erro', 'Não foi possível copiar o link.')
    }
  }

  const carregado = ajustes !== null
  const ativado = ajustes?.ativado === true
  const nomeMudou = carregado && nome.trim() !== ajustes.tecnico

  return (
    <section className={`settings-section suporte-secao ${ativado ? 'on' : ''}`}>
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconHeadset size={15} aria-hidden="true" /> Suporte Remoto
          </strong>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={ativado}
          disabled={!carregado || salvando}
          onChange={(e) => {
            const ligar = e.target.checked
            void salvar({ ativado: ligar }, ligar ? 'Suporte remoto ativado.' : 'Suporte remoto desativado.')
          }}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>

      <div className="suporte-secao-campos">
        <form
          className="settings-field"
          onSubmit={(e) => {
            e.preventDefault()
            void salvar({ tecnico: nome }, 'Nome salvo.')
          }}
        >
          <label className="settings-field-label" htmlFor={idNome}>
            Seu Nome
          </label>
          <div className="settings-key-row">
            <input
              id={idNome}
              className="settings-input"
              type="text"
              name="nome-do-tecnico"
              value={nome}
              placeholder="Como o cliente vai ver você…"
              autoComplete="off"
              spellCheck={false}
              maxLength={SUPORTE_AJUSTES_LIMITES.tecnicoMax}
              disabled={!carregado}
              onChange={(e) => setNome(e.target.value)}
            />
            <button className="btn" type="submit" disabled={salvando || !nomeMudou}>
              Salvar
            </button>
          </div>
        </form>

        <div className="settings-field">
          <span className="settings-field-label">Link para o Cliente</span>
          <div className="settings-key-row">
            <span className="suporte-link" translate="no">
              {SUPORTE_LINK_CLIENTE}
            </span>
            <button
              className="btn suporte-icone-botao"
              type="button"
              aria-label="Copiar link"
              data-tip="Copiar link"
              onClick={() => void copiarLink()}
            >
              <IconCopy size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
