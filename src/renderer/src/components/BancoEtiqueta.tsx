/**
 * Onde as conversas estão sendo gravadas, na barra do composer (pedido do usuário, 30/11):
 * "Banco: este PC" ou "Banco: nuvem" — vermelha quando a nuvem está configurada mas com erro.
 * O clique abre Configurações › Dados.
 *
 * Junto, o aviso ao abrir sem nuvem: uma vez por abertura do app, com "Não mostrar mais"
 * (guardado neste computador). Não liga a nuvem sozinho: só leva a Configurações, onde
 * ligar pede para escolher qual lado manter.
 */
import { useEffect, useState } from 'react'
import type { PostgresPublicSettings, StorageStatusDto } from '@shared/ipc'

export type Banco = 'local' | 'nuvem' | 'nuvem-erro'

const OCULTAR = 'agentcode.avisoSemNuvem.oculto'
let avisoJaMostrado = false // uma vez por abertura do app, mesmo trocando de conversa

export function bancoDe(status: StorageStatusDto, settings: PostgresPublicSettings): Banco {
  if (status.backend !== 'postgres' || settings.postgresTarget !== 'cloud') return 'local'
  return status.error || status.state === 'postgres-offline' ? 'nuvem-erro' : 'nuvem'
}

function avisoOculto(): boolean {
  try {
    return localStorage.getItem(OCULTAR) === '1'
  } catch {
    return false
  }
}

export function BancoEtiqueta({ onAbrirDados }: { onAbrirDados?: () => void }): JSX.Element | null {
  const [banco, setBanco] = useState<Banco | null>(null)
  const [aviso, setAviso] = useState(false)
  const [naoMostrar, setNaoMostrar] = useState(false)

  useEffect(() => {
    const api = window.api
    if (typeof api?.getStorageStatus !== 'function' || typeof api.getPostgresSettings !== 'function') return
    let vivo = true
    let settings: PostgresPublicSettings | null = null
    const ler = (status: StorageStatusDto): void => {
      if (vivo && settings) setBanco(bancoDe(status, settings))
    }
    void Promise.all([api.getStorageStatus(), api.getPostgresSettings()]).then(
      ([status, s]) => {
        settings = s
        ler(status)
        if (vivo && bancoDe(status, s) === 'local' && !avisoJaMostrado && !avisoOculto()) {
          avisoJaMostrado = true
          setAviso(true)
        }
      },
      () => undefined
    )
    const parar = api.onStorageStatusChanged?.((status) => {
      // A troca de banco também muda o destino: relê as configurações junto.
      void api.getPostgresSettings().then((s) => {
        settings = s
        ler(status)
      }, () => undefined)
    })
    return () => {
      vivo = false
      parar?.()
    }
  }, [])

  if (!banco) return null
  const fechar = (): void => {
    if (naoMostrar) {
      try {
        localStorage.setItem(OCULTAR, '1')
      } catch {
        // sem armazenamento: o aviso volta na próxima abertura, e só
      }
    }
    setAviso(false)
  }
  const texto = banco === 'local' ? 'Banco: este PC' : banco === 'nuvem' ? 'Banco: nuvem' : 'Nuvem sem conexão'
  const dica =
    banco === 'local'
      ? 'Conversas e memórias ficam só neste computador. Clique para ver em Configurações › Dados.'
      : banco === 'nuvem'
        ? 'Conversas e memórias ficam no PostgreSQL na nuvem. Clique para ver em Configurações › Dados.'
        : 'O PostgreSQL na nuvem está configurado, mas sem conexão. Clique para ver em Configurações › Dados.'
  return (
    <span className="banco-wrap">
      <button type="button" className={`banco-etiqueta ${banco}`} title={dica} onClick={onAbrirDados}>
        <span className="banco-ponto" aria-hidden="true" />
        {texto}
      </button>
      {aviso && (
        <div className="banco-aviso" role="status">
          <p>
            <strong>Suas conversas e memórias estão só neste computador.</strong> Para abrir em outro PC ou ter uma
            cópia na nuvem, conecte um PostgreSQL na nuvem.
          </p>
          <label>
            <input type="checkbox" checked={naoMostrar} onChange={(e) => setNaoMostrar(e.target.checked)} /> Não mostrar
            mais
          </label>
          <div className="banco-aviso-botoes">
            <button type="button" className="ghost" onClick={fechar}>
              Agora não
            </button>
            {onAbrirDados && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  fechar()
                  onAbrirDados()
                }}
              >
                Ver em Configurações
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  )
}
