import { useId, useState, type FormEvent } from 'react'
import { useUI } from './UiProvider'
import { IconEye, IconEyeOff, IconPower, IconWarning } from '../components/Icons'
import { servicoApi, useServico } from '../servico'
import './servico.css'

/**
 * Configurações › Sistema: o "Modo serviço" (main/servico/). Desligado por padrão —
 * mexe no login da máquina. No Windows, ligar pede a senha da conta aqui (ela vai
 * direto ao vigia, o app não guarda) e UMA confirmação de administrador; no Linux,
 * só a senha de administrador, pedida pelo próprio sistema.
 */
export function ServicoSection(): JSX.Element | null {
  const { notify } = useUI()
  const [estado, setEstado] = useServico(true)
  const [pedindo, setPedindo] = useState(false)
  const [senha, setSenha] = useState('')
  const [verSenha, setVerSenha] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const idDesc = useId()
  const idSenha = useId()
  const idDica = useId()
  const api = servicoApi()
  if (!api) return null

  const situacao = estado?.situacao
  const ligado = situacao === 'ligado' || situacao === 'quebrado'
  const indisponivel = situacao === 'indisponivel'
  const linux = estado?.sistema === 'linux'

  const fecharPedido = (): void => {
    setPedindo(false)
    setSenha('')
    setVerSenha(false)
  }

  const ligar = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if ((!linux && !senha) || enviando) return
    const digitada = senha
    setSenha('')
    setEnviando(true)
    try {
      const r = await api.ligarServico(digitada)
      setEstado(r.estado)
      if (r.ok) {
        fecharPedido()
        notify('sucesso', r.mensagem)
      } else notify(r.cancelado ? 'aviso' : 'erro', r.mensagem)
    } catch {
      notify('erro', 'Não foi possível falar com o vigia. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  const desligar = async (): Promise<void> => {
    setEnviando(true)
    try {
      const r = await api.desligarServico()
      setEstado(r.estado)
      notify(r.ok ? 'sucesso' : r.cancelado ? 'aviso' : 'erro', r.mensagem)
    } catch {
      notify('erro', 'Não foi possível desligar o modo serviço. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  const alternar = (on: boolean): void => {
    if (on) setPedindo(true)
    else if (pedindo) fecharPedido()
    else void desligar()
  }

  return (
    <section className={`settings-section servico-section ${ligado ? 'on' : ''}`} aria-busy={enviando}>
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconPower size={15} aria-hidden="true" /> Modo serviço
          </strong>
          <span className="settings-desc" id={idDesc}>
            O Agent Code fica sempre no ar neste computador: abre sozinho quando o PC liga, volta se fechar ou travar e tem
            prioridade sobre os outros programas. Assim você usa pelo celular a qualquer hora.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={ligado || pedindo}
          disabled={!estado || indisponivel || enviando}
          aria-describedby={idDesc}
          onChange={(e) => alternar(e.target.checked)}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>

      {indisponivel && estado?.motivo && <p className="settings-desc servico-motivo">{estado.motivo}</p>}

      {situacao === 'ligado' && (
        <p className="servico-vivo" role="status">
          <span className="servico-pulso" aria-hidden="true" />
          Ligado. O vigia abre o app quando você entra na conta, reabre se ele fechar e mantém a prioridade. O X da janela só
          esconde; para fechar, use Sair no ícone perto do relógio.
        </p>
      )}

      {situacao === 'quebrado' && (
        <p className="settings-warn servico-aviso" role="alert">
          <IconWarning size={13} aria-hidden="true" /> {estado?.motivo}
        </p>
      )}

      {situacao === 'ligado' && estado?.aviso && (
        <p className="settings-warn servico-aviso" role="alert">
          <IconWarning size={13} aria-hidden="true" /> {estado.aviso}
        </p>
      )}

      {(ligado || pedindo) && (
        <p className="settings-warn servico-aviso" role="note">
          <IconWarning size={13} aria-hidden="true" />{' '}
          {linux
            ? 'Ao ligar o PC, o Linux entra sozinho na sua conta e bloqueia a tela logo depois. Nesse intervalo, de 1 a 3 segundos, quem estiver na frente do computador pode ver a área de trabalho.'
            : 'Ao ligar o PC, o Windows entra sozinho na sua conta e bloqueia a tela em seguida. Nesses segundos, quem estiver na frente do computador pode ver a área de trabalho.'}
        </p>
      )}

      {linux && (ligado || pedindo) && (
        <p className="settings-warn servico-aviso" role="note">
          <IconWarning size={13} aria-hidden="true" /> Com o modo ligado, os logins do Agent Code (chaves de API, conta do GitHub,
          pareamento do celular) ficam fora do chaveiro do sistema, protegidos só pelas permissões dos arquivos da sua conta.
          Ao desligar, eles voltam para o chaveiro.
        </p>
      )}

      {pedindo && !ligado && linux && (
        <div className="servico-form">
          <span className="settings-desc">
            O sistema vai pedir a senha de administrador uma vez. Depois o Agent Code reabre sozinho para guardar os logins
            do jeito novo.
          </span>
          <div className="servico-acoes">
            <button type="button" className="btn ghost" disabled={enviando} onClick={fecharPedido}>
              Cancelar
            </button>
            <button type="button" className="btn primary" disabled={enviando} onClick={() => void ligar()}>
              {enviando ? 'Ligando…' : 'Ligar o modo serviço'}
            </button>
          </div>
        </div>
      )}

      {pedindo && !ligado && !linux && (
        <form className="servico-form" onSubmit={(e) => void ligar(e)}>
          <label htmlFor={idSenha} className="servico-rotulo">
            Senha da sua conta do Windows
          </label>
          <div className="servico-campo">
            <input
              id={idSenha}
              type={verSenha ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              spellCheck={false}
              maxLength={256}
              value={senha}
              disabled={enviando}
              aria-describedby={idDica}
              onChange={(e) => setSenha(e.target.value)}
            />
            <button
              type="button"
              className="servico-olho"
              aria-label={verSenha ? 'Esconder a senha' : 'Mostrar a senha'}
              data-tip={verSenha ? 'Esconder a senha' : 'Mostrar a senha'}
              aria-pressed={verSenha}
              disabled={enviando}
              onClick={() => setVerSenha((v) => !v)}
            >
              {verSenha ? <IconEyeOff size={15} /> : <IconEye size={15} />}
            </button>
          </div>
          <span className="settings-desc" id={idDica}>
            É a senha de entrar no Windows, não o PIN. O Windows guarda a senha de forma protegida para entrar sozinho; o Agent
            Code não guarda. Em seguida o Windows pede uma confirmação de administrador.
          </span>
          <div className="servico-acoes">
            <button type="button" className="btn ghost" disabled={enviando} onClick={fecharPedido}>
              Cancelar
            </button>
            <button type="submit" className="btn primary" disabled={!senha || enviando}>
              {enviando ? 'Ligando…' : 'Ligar o modo serviço'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
