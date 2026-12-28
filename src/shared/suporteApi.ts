// A parte do suporte remoto na `window.api` (preload → suporteRemoto/canais.ts no main).
import type { SuporteAjustes, SuporteAjustesPatch, SuporteMaquina, SuporteSessaoNaTela } from './suporteRemoto'

export type SuporteResultadoAjustes = { ok: true; ajustes: SuporteAjustes } | { ok: false; mensagem: string }

/** `avisado`: a falha já virou aviso do estado (o cliente recusou) e a tela mostra em toast. */
export type SuporteResultadoConectar = { ok: true } | { ok: false; mensagem: string; avisado?: boolean }

export type SuporteResultadoMaquina = { ok: true } | { ok: false; mensagem: string }

export interface SuporteApi {
  /** Ajustes de Configurações > Suporte Remoto: interruptor e nome do técnico. */
  getSuporteAjustes(): Promise<SuporteAjustes>
  /** Salva interruptor e/ou nome; o main valida e recusa com a mensagem. */
  salvarSuporteAjustes(patch: SuporteAjustesPatch): Promise<SuporteResultadoAjustes>
  onSuporteAjustesMudou(cb: (ajustes: SuporteAjustes) => void): () => void
  /** As sessões de suporte abertas (uma por máquina) e o aviso das que acabaram. */
  getSuporteStatus(): Promise<SuporteSessaoNaTela[]>
  onSuporteStatusMudou(cb: (sessoes: SuporteSessaoNaTela[]) => void): () => void
  /** Conecta a conversa ao cliente do código; resolve quando o cliente decide. */
  conectarSuporte(convId: string, codigo: string): Promise<SuporteResultadoConectar>
  /** Encerra a sessão, desiste do pedido em aberto ou dispensa o aviso de queda. Com
   *  `convId`, só essa conversa sai (se era a última, a sessão encerra). */
  desconectarSuporte(id: string, convId?: string): Promise<boolean>
  /** Máquinas já conectadas por este PC, mais recente primeiro. */
  getSuporteHistorico(): Promise<SuporteMaquina[]>
  onSuporteHistoricoMudou(cb: (maquinas: SuporteMaquina[]) => void): () => void
  /** Apelido da máquina (vazio volta ao nome do PC). */
  renomearMaquinaSuporte(codigo: string, apelido: string): Promise<SuporteResultadoMaquina>
  /** Tira a máquina do histórico; a confiança do lado do cliente não muda. */
  removerMaquinaSuporte(codigo: string): Promise<SuporteResultadoMaquina>
  /** Códigos das máquinas confiáveis online agora (vazio sem relay novo ou sem credencial). */
  presencaSuporte(): Promise<string[]>
}
