import { useId, useState } from 'react'
import { useUI } from './UiProvider'
import { IconKey, IconWarning } from '../components/Icons'
import { linuxSistemaApi, useLinuxSistema } from '../linuxSistema'
import { plataformaDaTela } from '../plataforma'

/**
 * Configurações › Geral, só no Linux: o interruptor "Acesso de Administrador"
 * (o sistema pede a senha UMA vez para ligar; depois o agente roda comandos de
 * administrador sem pedir) e o aviso de quando o login das contas não pode ser
 * guardado. O estado vem do sistema, relido ao abrir — não do que foi salvo.
 */
export function AdminLinuxSection(): JSX.Element | null {
  const { notify } = useUI()
  const linux = plataformaDaTela().elevacao === 'polkit'
  const [estado, setEstado] = useLinuxSistema(true, linux)
  const [enviando, setEnviando] = useState(false)
  const idDesc = useId()
  const api = linuxSistemaApi()
  if (!linux || !api) return null

  const carregado = estado !== null
  const ligado = estado?.adminSemSenha === 'ligado'
  const indisponivel = estado?.adminSemSenha === 'indisponivel'

  const alternar = async (ligar: boolean): Promise<void> => {
    setEnviando(true)
    try {
      const r = await api.definirAdminSemSenha(ligar)
      setEstado({ adminSemSenha: r.estado, chaveiroSemCifra: estado?.chaveiroSemCifra ?? false })
      if (r.cancelado) notify('aviso', 'Senha cancelada. Nada mudou.')
      else notify(r.ok ? 'sucesso' : 'erro', r.mensagem)
    } catch {
      notify('erro', 'Não foi possível falar com o sistema. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <section className={`settings-section settings-switch-section admin-linux-section ${ligado ? 'on' : ''}`}>
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconKey size={15} aria-hidden="true" /> Acesso de Administrador
          </strong>
          <span className="settings-desc" id={idDesc}>
            {indisponivel
              ? 'Indisponível: falta o ajudante de administrador, que vem no pacote do Agent Code. Reinstale o app pelo pacote para usar.'
              : 'Deixa o agente rodar comandos de administrador neste computador sem pedir sua senha toda vez. Para ligar ou desligar, o sistema pede sua senha uma vez.'}
          </span>
          {ligado && (
            <span className="settings-warn admin-linux-aviso" role="status">
              <IconWarning size={13} aria-hidden="true" /> Ligado: qualquer programa aberto na sua conta também pode agir como administrador sem
              senha. Desligue quando não precisar.
            </span>
          )}
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={ligado}
          disabled={!carregado || indisponivel || enviando}
          aria-describedby={idDesc}
          onChange={(e) => void alternar(e.target.checked)}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>
      {estado?.chaveiroSemCifra && (
        <p className="settings-warn admin-linux-aviso" role="note">
          <IconWarning size={13} aria-hidden="true" /> Suas contas Claude não serão lembradas: este computador está sem um cofre de senhas
          ativo (como a Carteira do KDE), e o app não guarda login sem ele. Ative o cofre de senhas e abra o app de novo.
        </p>
      )}
    </section>
  )
}

/** Linux com o acesso de administrador sem senha ligado (o "!" do chat avisa). Fora do Linux, sempre falso. */
export function useAdminSemSenhaLigado(): boolean {
  const linux = plataformaDaTela().elevacao === 'polkit'
  const [estado] = useLinuxSistema(false, linux)
  return linux && estado?.adminSemSenha === 'ligado'
}
