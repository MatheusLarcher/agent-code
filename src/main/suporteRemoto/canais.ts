// A cola do suporte remoto no processo principal: os canais que a tela usa (ajustes,
// estado, conectar, encerrar) e a regra da config: os ajustes do suporte só mudam por
// aqui, validados.
import type { IpcMain } from 'electron'
import { Channels, type AppConfig } from '../../shared/ipc'
import { SUPORTE_AJUSTES_LIMITES, SUPORTE_HISTORICO_LIMITES, codigoSuporteValido, type SuporteAjustesPatch } from '../../shared/suporteRemoto'
import { limparApelido } from './historico'
import { ajustesDoSuporte, historicoDoSuporte, suporteRemoto } from './runtime'

const CAMPOS = ['suporteRemotoEnabled', 'suporteRemotoTecnico'] as const

/** Patch genérico vindo da tela (`config:set`): os campos do suporte são ignorados. */
export function patchSemSuporte<T>(patch: T): T {
  if (!patch || typeof patch !== 'object') return patch
  const limpo = { ...patch } as Record<string, unknown>
  for (const campo of CAMPOS) delete limpo[campo]
  return limpo as T
}

export type ResultadoPatch = { ok: true; patch: Partial<AppConfig> } | { ok: false; mensagem: string }

/** Valida o que a tela mandou e monta o patch de config. Nada entra sem passar aqui. */
export function patchDosAjustes(bruto: unknown): ResultadoPatch {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { ok: false, mensagem: 'Ajustes inválidos.' }
  const pedido = bruto as SuporteAjustesPatch
  const patch: Partial<AppConfig> = {}

  if (pedido.tecnico !== undefined) {
    if (typeof pedido.tecnico !== 'string') return { ok: false, mensagem: 'Nome inválido.' }
    // Vai à janela do cliente: só texto visível, sem quebra de linha nem caractere de controle.
    const nome = pedido.tecnico.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
    if (nome.length > SUPORTE_AJUSTES_LIMITES.tecnicoMax) {
      return { ok: false, mensagem: `O nome tem no máximo ${SUPORTE_AJUSTES_LIMITES.tecnicoMax} caracteres.` }
    }
    patch.suporteRemotoTecnico = nome
  }

  if (pedido.ativado !== undefined) {
    if (typeof pedido.ativado !== 'boolean') return { ok: false, mensagem: 'Ajustes inválidos.' }
    patch.suporteRemotoEnabled = pedido.ativado
  }

  if (Object.keys(patch).length === 0) return { ok: false, mensagem: 'Nada para salvar.' }
  return { ok: true, patch }
}

export interface CanaisDeps {
  ipcMain: Pick<IpcMain, 'handle'>
  /** Manda um aviso à janela (`send` do main). */
  enviar: (canal: string, dados: unknown) => void
  /** Grava a config (o `updateAppConfig` do main). */
  salvar: (patch: Partial<AppConfig>) => Promise<unknown>
  /** Espera a config terminar de carregar (o `ensureConfigLoaded` do main). */
  carregar: () => Promise<void>
}

export interface CanaisDoSuporte {
  /** A conversa dona da sessão foi apagada: a sessão acaba junto. */
  conversaApagada(convId: string): void
  /**
   * O app está fechando. A sessão NÃO é encerrada no relay: fica guardada e volta sozinha
   * quando o app abrir (atualização e reinício não derrubam o atendimento). Para encerrar
   * de verdade, o técnico usa "Encerrar" ou o cliente fecha pelo programa dele.
   */
  fechar(): void
}

const texto = (valor: unknown, max: number): string | null => (typeof valor === 'string' && valor.length > 0 && valor.length <= max ? valor : null)

export function registrarCanaisDoSuporte(deps: CanaisDeps): CanaisDoSuporte {
  const servico = suporteRemoto()
  servico.onChange((status) => deps.enviar(Channels.suporteStatusMudou, status))
  // As sessões que estavam abertas antes de o app reiniciar voltam sozinhas.
  void Promise.resolve()
    .then(() => deps.carregar())
    .then(() => servico.retomar())
    .catch(() => undefined)

  deps.ipcMain.handle(Channels.suporteAjustes, async () => {
    await deps.carregar()
    return ajustesDoSuporte()
  })

  deps.ipcMain.handle(Channels.suporteSalvarAjustes, async (_e, bruto: unknown) => {
    await deps.carregar()
    const resultado = patchDosAjustes(bruto)
    if (!resultado.ok) return { ok: false, mensagem: resultado.mensagem }
    await deps.salvar(resultado.patch)
    const ajustes = ajustesDoSuporte()
    deps.enviar(Channels.suporteAjustesMudou, ajustes)
    // Desligou: as sessões abertas acabam e as conversas perdem as ferramentas.
    await servico.ajustesMudaram()
    return { ok: true, ajustes }
  })

  deps.ipcMain.handle(Channels.suporteStatus, () => servico.status())

  deps.ipcMain.handle(Channels.suporteConectar, async (_e, convId: unknown, codigo: unknown) => {
    const conversa = texto(convId, 200)
    const digitado = texto(codigo, 40)
    if (!conversa || !digitado) return { ok: false, mensagem: 'Digite o código de 9 dígitos que o cliente leu.' }
    await deps.carregar()
    const resultado = await servico.conectar(conversa, digitado)
    if (resultado.ok) return { ok: true }
    // Com `avisado`, o cliente recusou: isso já virou aviso do estado, e a tela mostra em toast.
    return resultado
  })

  deps.ipcMain.handle(Channels.suporteDesconectar, async (_e, id: unknown, convId: unknown) => {
    const sessao = texto(id, 20)
    const conversa = texto(convId, 200)
    // Com a conversa, só ela larga a máquina; as outras seguem conectadas.
    if (conversa) return servico.sair(conversa)
    return sessao ? servico.desconectar(sessao) : false
  })

  // Histórico de máquinas: só códigos de 9 dígitos e apelido de uma linha entram.
  const historico = historicoDoSuporte()
  historico.onChange((maquinas) => deps.enviar(Channels.suporteHistoricoMudou, maquinas))
  const codigoValido = (valor: unknown): valor is string => typeof valor === 'string' && /^\d+$/.test(valor) && codigoSuporteValido(valor)
  const naoAchou = { ok: false, mensagem: 'Essa máquina não está mais no histórico.' } as const

  deps.ipcMain.handle(Channels.suporteHistorico, async () => {
    await deps.carregar()
    return servico.maquinas()
  })

  deps.ipcMain.handle(Channels.suporteRenomear, async (_e, codigo: unknown, apelido: unknown) => {
    if (!codigoValido(codigo) || typeof apelido !== 'string') return { ok: false, mensagem: 'Apelido inválido.' }
    if (limparApelido(apelido).length > SUPORTE_HISTORICO_LIMITES.apelidoMax) {
      return { ok: false, mensagem: `O apelido tem no máximo ${SUPORTE_HISTORICO_LIMITES.apelidoMax} caracteres.` }
    }
    try {
      return (await historico.renomear(codigo, apelido)) ? { ok: true } : naoAchou
    } catch {
      return { ok: false, mensagem: 'Não deu para salvar o apelido. Tente de novo.' }
    }
  })

  deps.ipcMain.handle(Channels.suporteRemover, async (_e, codigo: unknown) => {
    if (!codigoValido(codigo)) return naoAchou
    try {
      return (await historico.remover(codigo)) ? { ok: true } : naoAchou
    } catch {
      return { ok: false, mensagem: 'Não deu para tirar a máquina do histórico. Tente de novo.' }
    }
  })

  deps.ipcMain.handle(Channels.suportePresenca, async () => {
    await deps.carregar()
    return servico.presenca().catch(() => [])
  })

  return {
    conversaApagada: (convId) => {
      void servico.sair(convId)
    },
    fechar: () => undefined
  }
}
