/**
 * Configurações → "Modo serviço" do PC: o estado e o desligar pelo celular — a saída
 * de emergência quando a prioridade atrapalha e ninguém está no computador. Ligar fica
 * no PC (no Windows pede a senha da conta). Os mesmos canais da tela do PC, pela ponte.
 */
import { useEffect, useState } from 'react'
import { Channels } from '@shared/ipc'
import type { ServicoEstado, ServicoResultado } from '@shared/servico'
import { client, toast } from '../app/runtime'
import { invokeIpc, onIpcEvent } from '../office/bridgeApi'

/** O desligar espera o vigia (Windows) ou o administrador (Linux): mais prazo que uma leitura. */
const DESLIGAR_TIMEOUT_MS = 120_000

const TEXTO: Record<'ligado' | 'quebrado' | 'desligado', string> = {
  ligado: 'Ligado. O Agent Code abre sozinho quando o computador liga, volta se fechar e roda com prioridade.',
  quebrado: 'Estava ligado, mas parou de funcionar.',
  desligado: 'Desligado. Para ligar, use as Configurações do Agent Code no computador.'
}

export function ServicoCard(): JSX.Element | null {
  // null = ainda lendo, ou o PC não tem o modo (app antigo): o card não aparece.
  const [estado, setEstado] = useState<ServicoEstado | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [desligando, setDesligando] = useState(false)

  useEffect(() => {
    let vivo = true
    invokeIpc<ServicoEstado>(client, Channels.servicoEstado, [true])
      .then((e) => vivo && setEstado(e))
      .catch(() => undefined)
    const parar = onIpcEvent<ServicoEstado>(client, Channels.servicoMudou, (e) => setEstado(e))
    return () => {
      vivo = false
      parar()
    }
  }, [])

  if (!estado || estado.situacao === 'indisponivel') return null
  const ativo = estado.situacao !== 'desligado'

  const desligar = async (): Promise<void> => {
    setDesligando(true)
    try {
      const r = await invokeIpc<ServicoResultado>(client, Channels.servicoDesligar, [], DESLIGAR_TIMEOUT_MS)
      setEstado(r.estado)
      toast(r.mensagem, r.ok ? 'sucesso' : r.cancelado ? 'aviso' : 'erro', 7000)
    } catch (err) {
      toast(`Não foi possível desligar: ${err instanceof Error ? err.message : String(err)}`, 'erro', 7000)
    } finally {
      setDesligando(false)
      setConfirmando(false)
    }
  }

  return (
    <section className="cfg-card" aria-busy={desligando}>
      <div className="cfg-card-title">Modo serviço do computador</div>
      <span className="cfg-desc">{TEXTO[estado.situacao]}</span>
      {estado.situacao === 'quebrado' && estado.motivo && <span className="cfg-desc">{estado.motivo}</span>}
      {ativo && estado.aviso && <span className="cfg-desc cfg-warn">{estado.aviso}</span>}
      {ativo && !confirmando && (
        <button type="button" className="cfg-exit" onClick={() => setConfirmando(true)}>
          Desligar o modo serviço
        </button>
      )}
      {ativo && confirmando && (
        <div className="cfg-confirm" role="group" aria-label="Confirmar desligar">
          <span className="cfg-desc">
            O computador volta a pedir a senha ao ligar, o app deixa de reabrir sozinho e a prioridade volta ao normal.
          </span>
          <button type="button" className="cfg-exit" disabled={desligando} onClick={() => void desligar()}>
            {desligando ? 'Desligando…' : 'Desligar agora'}
          </button>
          <button type="button" className="cfg-btn" disabled={desligando} onClick={() => setConfirmando(false)}>
            Manter ligado
          </button>
        </div>
      )}
    </section>
  )
}
