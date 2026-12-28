import { useState } from 'react'
import { formatarCodigoSuporte, nomeDaMaquina, type SuporteMaquina, type SuporteRecurso, type SuporteSessaoNaTela, type SuporteStatus } from '@shared/suporteRemoto'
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
 * "Trocar máquina" e o Encerrar. Cada conversa usa uma máquina, e várias conversas atendem
 * máquinas diferentes ao mesmo tempo: sem sessão aqui, dá para conectar em outra ou, com
 * "Usar aqui", dividir a que já está aberta sem o cliente ser perguntado de novo.
 */
export function SuporteRemotoFaixa({ convId }: { convId: string }): JSX.Element | null {
  const { ajustes, sessoes } = useSuporteRemoto()
  if (!ajustes?.ativado) return null
  const daqui = sessoes.find((s) => s.estado !== 'desligado' && (s.convId === convId || s.convIds?.includes(convId)))
  // O pedido em curso e a queda de outra conversa ficam só lá; aqui interessa a que está de pé.
  const conectadas = sessoes.filter((s) => s.estado === 'conectado')
  return <FaixaAtiva convId={convId} daqui={daqui} conectadas={conectadas} />
}

const SEM_SESSAO: SuporteStatus = { estado: 'desligado', convId: null }

/** Nome da máquina para a faixa: o do histórico, o PC que o cliente contou, ou o código. */
function nomeDoAlvo(status: SuporteStatus, maquinas: readonly SuporteMaquina[]): string {
  const doHistorico = status.codigo ? maquinas.find((m) => m.codigo === status.codigo) : undefined
  if (doHistorico) return nomeDaMaquina(doHistorico)
  return status.pc || (status.codigo ? formatarCodigoSuporte(status.codigo) : '')
}

interface FaixaAtivaProps {
  convId: string
  /** A sessão (ou tentativa) desta conversa. */
  daqui: SuporteSessaoNaTela | undefined
  /** Todas as máquinas conectadas agora, a desta conversa incluída. */
  conectadas: SuporteSessaoNaTela[]
}

function FaixaAtiva({ convId, daqui, conectadas }: FaixaAtivaProps): JSX.Element {
  const { notify, confirm } = useUI()
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const { maquinas, online } = useMaquinasSuporte(aberto)
  // Sem sessão aqui e com uma só aberta em outra conversa, a faixa mostra essa.
  const outra = !daqui && conectadas.length === 1
  const sessao = outra ? conectadas[0] : daqui
  const status: SuporteStatus = sessao ?? SEM_SESSAO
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

  /** Encerra a sessão; com `soAqui`, só esta conversa sai e as outras seguem com ela. */
  const encerrar = async (soAqui = false): Promise<boolean> => {
    if (!sessao) return true
    try {
      await suporteApi()?.desconectarSuporte(sessao.id, soAqui ? convId : undefined)
      return true
    } catch {
      notify('erro', 'Não foi possível encerrar. Tente de novo.')
      return false
    }
  }

  const trocar = async (codigo: string): Promise<void> => {
    const destino = maquinas.find((m) => m.codigo === codigo)
    const novo = destino ? nomeDaMaquina(destino) : `o código ${formatarCodigoSuporte(codigo)}`
    const dividida = (status.convIds?.length ?? 0) > 1
    const ok = await confirm({
      title: 'Trocar de máquina',
      message: dividida
        ? `Sair de ${nome || 'o cliente atual'} nesta conversa e conectar em ${novo}? As outras conversas continuam conectadas.`
        : `Encerrar a sessão com ${nome || 'o cliente atual'} e conectar em ${novo}?`,
      confirmLabel: 'Trocar',
      cancelLabel: 'Continuar aqui'
    })
    if (ok && (await encerrar(true))) await conectar(codigo)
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
      atual={daqui?.estado === 'conectado' ? daqui.codigo : undefined}
      conectadas={conectadas.flatMap((s) => s.codigo ?? [])}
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
        {estado === 'desligado' && conectadas.length > 1 && (
          <span className="suporte-faixa-texto">{conectadas.length} máquinas conectadas em outras conversas</span>
        )}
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
                {outra ? 'Em outra conversa:' : 'Conectado a'} <strong translate="no">{nome || 'computador do cliente'}</strong>
              </span>
              {!outra && status.confiavel && <SeloSemPerguntar />}
              {!outra && recursos.map((recurso) => (
                <span className="suporte-tag" key={recurso}>
                  {recurso}
                </span>
              ))}
              {!outra && status.admin && <span className="suporte-tag">Administrador</span>}
            </span>
          )}
          {estado === 'caiu' && <span className="suporte-faixa-texto">A conexão com o cliente caiu.</span>}
        </span>
      </div>
      {(estado === 'desligado' || estado === 'caiu' || outra) && seletor('Conectar a…', (codigo) => void conectar(codigo))}
      {esperando && (
        <button className="btn suporte-faixa-botao" type="button" onClick={() => void encerrar()}>
          Cancelar
        </button>
      )}
      {estado === 'conectado' && outra && status.codigo && (
        <button className="btn suporte-faixa-botao" type="button" disabled={ocupado} onClick={() => void conectar(status.codigo as string)}>
          Usar Aqui
        </button>
      )}
      {estado === 'conectado' && !outra && (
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
