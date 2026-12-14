/**
 * Como o `ChatPanel` se mostra, decidido por quem o hospeda — sem prop nova:
 * o painel chega pronto do App (as mesmas props de qualquer conversa), e quem
 * muda é só o lugar onde ele é montado.
 *
 * `compact`: o chat minimizado da Tela de Planejamento. Some o que mede
 * consumo (cabeçalho com entrada/saída/custo e o quadro "Última resposta") e o
 * aviso "Controle do Windows ativo"; conversa, fila e composer continuam.
 *
 * `hideWindowsBanner`: sem o aviso "Controle do Windows ativo" mesmo maximizado
 * — o chat de planejamento conversa sobre o plano, e o aviso só tomava espaço;
 * o chat flutuante do Escritório também o esconde (o HUD do palco o mostra, com
 * o "Desativar").
 *
 * `hideLastUsage`: sem o quadro "Última resposta" mesmo maximizado — pelo
 * mesmo motivo, no chat de planejamento.
 *
 * `usageMini`: no lugar do medidor de consumo do cabeçalho (tempo, entrada,
 * saída, custo) fica só uma barrinha fatiada por tipo de consumo (UsageMiniBar):
 * o mouse em cima mostra o que é cada fatia, os números e o custo; o clique abre
 * o painel por agente. É o chat flutuante do Escritório.
 *
 * `cardRefs`: os cards do plano aberto (só na Tela de Planejamento). Com eles,
 * '[[' no Composer sugere os cards e [[Nome]] nas mensagens aparece com a cor
 * do tipo do card. Sem eles (ou lista vazia), nada disso existe.
 *
 * Sem provider vale o padrão (`compact: false`, sem cards): o chat normal fica como sempre.
 */
import { createContext, useContext } from 'react'
import type { RefCard } from '../planning/cardRefs'

export interface ChatDisplay {
  compact: boolean
  /** Esconde o aviso do Controle do Windows (o chat de planejamento e o flutuante do Escritório). */
  hideWindowsBanner?: boolean
  /** Esconde o quadro "Última resposta" (o chat de planejamento). */
  hideLastUsage?: boolean
  /** Sem a faixa do Suporte Remoto (o chat de planejamento: lá não se atende cliente). */
  hideSuporte?: boolean
  /** O medidor do cabeçalho vira a barrinha fatiada com o cartão de detalhes (o flutuante do Escritório). */
  usageMini?: boolean
  /** Pastas do plano aberto (absolutas, como o main as resolveu): a do plano,
   *  na pasta de dados do app (handoffs), e o _sandbox, no projeto (código de
   *  teste). Cada arquivo que o agente cria dentro delas ganha um link "Abrir"
   *  no chat (PlanFileLink). */
  planDir?: string | readonly string[]
  /** Cards citáveis com [[Nome]] — os do plano aberto no canvas. */
  cardRefs?: readonly RefCard[]
  /** Vai para o `onHasTextChange` do Composer: quem hospeda o chat fica sabendo se a
   *  caixa tem texto digitado (o Agent Manager minimizado encolhe a caixa sem texto).
   *  Precisa ser estável — trocar a função reenvia o estado ao novo ouvinte. */
  onComposerHasText?: (hasText: boolean) => void
}

export const DEFAULT_CHAT_DISPLAY: ChatDisplay = { compact: false }

export const ChatDisplayContext = createContext<ChatDisplay>(DEFAULT_CHAT_DISPLAY)

export function useChatDisplay(): ChatDisplay {
  return useContext(ChatDisplayContext)
}
