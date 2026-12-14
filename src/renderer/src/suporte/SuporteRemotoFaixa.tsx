import { useState } from 'react'
import { formatarCodigoSuporte, nomeDaMaquina, type SuporteMaquina, type SuporteRecurso, type SuporteStatus } from '@shared/suporteRemoto'
import { IconHeadset, IconSpinner, IconWarning } from '../components/Icons'
import { useUI } from '../ui/UiProvider'
import { SeletorDeMaquina, SeloSemPerguntar } from './SeletorDeMaquina'
import { useMaquinasSuporte } from './useMaquinasSuporte'
import { suporteApi, useSuporteRemoto } from './useSuporteRemoto'
import './suporteRemoto.css'

/** O que o cliente liberou, como aparece nos chips (o administrador vem de `status.admin`). */
const NOME_DO_RECURSO: Partial<Record<SuporteRecurso, string>> = {
  tela: 'Tela',
  comandos: 'Comandos',
  arquivos: 'Arquivos',
  chrome: 'Chrome',
  celular: 'Celular'
}

/**
 * Faixa do suporte remoto no topo da conversa. Com o recurso ativado e sem sessão, é o
 * seletor de máquina ("Conectar a…"); na conversa dona da sessão, mostra o estado,
 * "Trocar máquina" e o Encerrar. Nas outras conversas some: a sessão é uma só.
 */
export function SuporteRemotoFaixa({ convId }: { convId: string }): JSX.Element | null {
  const { ajustes, status } = useSuporteRemoto()
  if (!ajustes?.ativado) return null
  if (status.estado !== 'desligado' && status.convId !== convId) return null
  return <FaixaAtiva convId={convId} status={status} />
}

/** Nome da máquina para a faixa: o do histórico, o PC que o cliente contou, ou o código. */
function nomeDoAlvo(status: SuporteStatus, maquinas: readonly SuporteMaquina[]): string {
  const doHistorico = status.codigo ? maquinas.find((m) => m.codigo === status.codigo) : undefined
  if (doHistorico) return nomeDaMaquina(doHistorico)
  return status.pc || (status.codigo ? formatarCodigoSuporte(status.codigo) : '')
}

function FaixaAtiva({ convId, status }: { convId: string; status: SuporteStatus }): JSX.Element {
  const { notify, confirm } = useUI()
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const { maquinas, online } = useMaquinasSuporte(aberto)
  const { estado } = status
  const nome = nomeDoAlvo(status, maquinas)

  const conectar = async (codigo: string): Promise<void> => {
    const api = suporteApi()
    if (!api || ocupado) return
    setOcupado(true)
    try {
      const resultado = await api.conectarSuporte(convId, codigo)
      // A recusa do cliente já virou toast (SuporteRemotoAvisos); o resto, aqui.
      if (!resultado.ok && !resultado.avisado) notify('erro', resultado.mensagem)
    } catch {
      notify('erro', 'Não foi possível conectar. Tente de novo.')
    } finally {
      setOcupado(false)
    }
  }

  const encerrar = async (): Promise<boolean> => {
    try {
      await suporteApi()?.desconectarSuporte()
      return true
    } catch {
      notify('erro', 'Não foi possível encerrar. Tente de novo.')
      return false
    }
  }

  const trocar = async (codigo: string): Promise<void> => {
    const destino = maquinas.find((m) => m.codigo === codigo)
    const novo = destino ? nomeDaMaquina(destino) : `o código ${formatarCodigoSuporte(codigo)}`
    const ok = await confirm({
      title: 'Trocar de máquina',
      message: `Encerrar a sessão com ${nome || 'o cliente atual'} e conectar em ${novo}?`,
      confirmLabel: 'Trocar',
      cancelLabel: 'Continuar aqui'
    })
    if (ok && (await encerrar())) await conectar(codigo)
  }

  const seletor = (rotulo: string, aoEscolher: (codigo: string) => void, fantasma = false): JSX.Element => (
    <SeletorDeMaquina
      maquinas={maquinas}
      online={online}
      aberto={aberto}
      onAberto={setAberto}
      rotulo={rotulo}
      fantasma={fantasma}
      desativado={ocupado}
      atual={estado === 'conectado' ? status.codigo : undefined}
      onEscolher={aoEscolher}
    />
  )

  const recursos = Object.entries(status.recursos ?? {})
    .filter(([recurso, situacao]) => situacao === 'ligado' && recurso in NOME_DO_RECURSO)
    .map(([recurso]) => NOME_DO_RECURSO[recurso as SuporteRecurso] as string)
  const esperando = estado === 'conectando' || estado === 'aguardando'

  return (
    <div className="suporte-faixa" data-estado={estado}>
      <span className="suporte-faixa-icone" aria-hidden="true">
        {estado === 'caiu' ? <IconWarning size={15} /> : <IconHeadset size={15} />}
      </span>
      <div className="suporte-faixa-corpo">
        {estado === 'desligado' && <strong className="suporte-faixa-titulo">Suporte Remoto</strong>}
        <span className="suporte-faixa-estado" role="status" aria-live="polite">
          {estado === 'conectando' && (
            <span className="suporte-faixa-texto">
              <IconSpinner className="spinner" size={13} aria-hidden="true" />
              {nome ? (
                <span className="suporte-faixa-pc">
                  Conectando a <strong translate="no">{nome}</strong>…
                </span>
              ) : (
                'Conectando…'
              )}
            </span>
          )}
          {estado === 'aguardando' && (
            <span className="suporte-faixa-texto">
              <IconSpinner className="spinner" size={13} aria-hidden="true" />
              {nome ? (
                <span className="suporte-faixa-pc">
                  Aguardando <strong translate="no">{nome}</strong> permitir…
                </span>
              ) : (
                'Aguardando o cliente permitir…'
              )}
            </span>
          )}
          {estado === 'conectado' && (
            <span className="suporte-faixa-texto">
              <span className="suporte-ponto" aria-hidden="true" />
              <span className="suporte-faixa-pc">
                Conectado a <strong translate="no">{nome || 'computador do cliente'}</strong>
              </span>
              {status.confiavel && <SeloSemPerguntar />}
              {recursos.map((recurso) => (
                <span className="suporte-tag" key={recurso}>
                  {recurso}
                </span>
              ))}
              {status.admin && <span className="suporte-tag">Administrador</span>}
            </span>
          )}
          {estado === 'caiu' && <span className="suporte-faixa-texto">A conexão com o cliente caiu.</span>}
        </span>
      </div>
      {(estado === 'desligado' || estado === 'caiu') && seletor('Conectar a…', (codigo) => void conectar(codigo))}
      {esperando && (
        <button className="btn suporte-faixa-botao" type="button" onClick={() => void encerrar()}>
          Cancelar
        </button>
      )}
      {estado === 'conectado' && (
        <>
          {seletor('Trocar máquina', (codigo) => void trocar(codigo), true)}
          <button className="btn suporte-faixa-botao" type="button" onClick={() => void encerrar()}>
            Encerrar
          </button>
        </>
      )}
      {estado === 'caiu' && (
        <button className="btn ghost suporte-faixa-botao" type="button" onClick={() => void encerrar()}>
          Dispensar
        </button>
      )}
    </div>
  )
}
