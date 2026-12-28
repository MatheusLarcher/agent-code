import { useEffect, useRef } from 'react'
import type { SuporteSessaoNaTela } from '@shared/suporteRemoto'
import { useUI } from '../ui/UiProvider'
import { useSuporteRemoto } from './useSuporteRemoto'

/**
 * Os avisos do suporte remoto em toast, um por acontecimento, em qualquer tela do app:
 * conectou, o cliente recusou, o cliente encerrou, a sessão caiu. Não desenha nada.
 */
export function SuporteRemotoAvisos(): null {
  const { notify } = useUI()
  const { sessoes, pronto } = useSuporteRemoto()
  const anterior = useRef<SuporteSessaoNaTela[] | null>(null)

  useEffect(() => {
    const antes = anterior.current
    anterior.current = pronto ? sessoes : null
    // O estado de quando a tela abriu (uma queda antiga, por exemplo) não é novidade.
    if (!pronto || !antes) return
    for (const sessao of sessoes) {
      const anterior = antes.find((s) => s.id === sessao.id)
      if (sessao.estado === 'conectado' && anterior?.estado !== 'conectado') {
        notify('sucesso', `Conectado ao computador ${sessao.pc || 'do cliente'}.`)
      }
      const aviso = sessao.aviso
      if (!aviso || aviso.n === anterior?.aviso?.n) continue
      // Com várias máquinas, o aviso diz de qual delas é.
      const texto = anterior?.pc ? `${anterior.pc}: ${aviso.texto}` : aviso.texto
      // 'aviso': conectou, mas o "sem perguntar" não está disponível neste PC.
      if (aviso.tipo === 'recusado' || aviso.tipo === 'encerrado' || aviso.tipo === 'aviso') notify('aviso', texto)
      else if (aviso.tipo === 'caiu') notify('erro', texto)
      // 'erro' (código, rede): quem pediu a conexão já mostra — a faixa ou o agente no chat.
    }
  }, [sessoes, pronto, notify])

  return null
}
