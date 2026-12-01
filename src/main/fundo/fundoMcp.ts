import { isAbsolute } from 'node:path'
import { createSdkMcpServer, tool, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { FundoStore } from './fundoStore'
import type { TrabalhoFundo } from './tipos'

/**
 * O MCP `fundo` de cada conversa: o agente registra o trabalho que deixou
 * rodando em segundo plano para o app lembrar dele se reiniciar. O trabalho
 * pertence à conversa (`convId` fixo aqui, não vem do modelo). Toda resposta é
 * texto pt-BR; nada lança.
 */

type Text = { content: { type: 'text'; text: string }[] }
const text = (t: string): Text => ({ content: [{ type: 'text', text: t }] })

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- como o próprio SDK tipa a lista de ferramentas.
type AnyTool = SdkMcpToolDefinition<any>
const erase = (definition: unknown): AnyTool => definition as AnyTool

export interface FundoMcpDeps {
  store: FundoStore
  convId: string
  cwd: string
}

const ENCERRADOS_NA_LISTA = 5

export function linhaFundo(t: TrabalhoFundo): string {
  const pid = t.pid !== null ? ` · pid ${t.pid}` : ''
  const log = t.log ? ` · log ${t.log}` : ''
  const ret = t.retomadas ? ` · retomado ${t.retomadas}x` : ''
  const motivo = t.ultimoMotivo ? ` · último aviso: ${t.ultimoMotivo}` : ''
  return `- ${t.id} [${t.estado}] ${t.titulo}${pid}${log}${ret}${motivo}`
}

function regexInvalida(marca: string): string | null {
  try {
    new RegExp(marca)
    return null
  } catch (e) {
    return (e as Error).message
  }
}

const REGISTRAR_DOC =
  'Registra um trabalho que CONTINUA rodando depois desta chamada, para o Agent Code lembrar dele se o app reiniciar (sem registro ele some sem aviso). ' +
  'Use AO INICIAR qualquer trabalho assim: script destacado (Start-Process/nohup), comando com run_in_background, Monitor, subagente em segundo plano. ' +
  'Prefira lançar destacado gravando um log de progresso e anotando o pid. O script deve ser retomável (pular o que já existe), para continuar sem refazer o feito. ' +
  'marca_fim é uma regex que aparece no log quando o trabalho termina (ex. "CONCLUIDO"). ' +
  'Se o processo parar ou travar, o app acorda esta conversa com a instrução de "retomar". Ao relançar, chame de novo com o MESMO id e o pid novo. ' +
  'Quando terminar, chame fundo_concluir.'

export function buildFundoTools(deps: FundoMcpDeps): AnyTool[] {
  const { store, convId, cwd } = deps
  const daConversa = (): TrabalhoFundo[] => store.listar().filter((t) => t.convId === convId)
  const lista = (): string => {
    const todos = daConversa()
    const ativos = todos.filter((t) => t.estado === 'ativo')
    const encerrados = todos
      .filter((t) => t.estado !== 'ativo')
      .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
      .slice(0, ENCERRADOS_NA_LISTA)
    const linhas = [...ativos, ...encerrados].map(linhaFundo)
    return linhas.length ? linhas.join('\n') : 'Nenhum trabalho em segundo plano registrado nesta conversa.'
  }
  return [
    erase(tool(
      'fundo_registrar',
      REGISTRAR_DOC,
      {
        titulo: z.string().min(1).max(120).describe('Nome curto (ex. "Gerar 66 books").'),
        objetivo: z.string().min(1).max(2000).describe('O que precisa estar pronto no fim.'),
        retomar: z.string().min(1).max(2000).describe('Como continuar SEM refazer o que já foi feito (comando ou instrução).'),
        pid: z.number().int().positive().optional().describe('Pid do processo destacado, se houver.'),
        log: z.string().min(1).max(1000).optional().describe('Caminho ABSOLUTO do arquivo de progresso, se houver.'),
        marca_fim: z.string().min(1).max(500).optional().describe('Regex que aparece no fim do log quando termina.'),
        parado_min: z.number().int().min(1).max(1440).optional().describe('Minutos sem o log mudar (com o processo vivo) para considerar travado. Padrão 20.'),
        id: z.string().min(1).max(100).optional().describe('Id de um registro desta conversa para atualizar (ex. pid novo ao relançar).')
      },
      async (input) => {
        if (input.log !== undefined && !isAbsolute(input.log)) {
          return text(`Não registrado: o log precisa ser um caminho absoluto (veio "${input.log}").`)
        }
        if (input.marca_fim !== undefined) {
          const erro = regexInvalida(input.marca_fim)
          if (erro) return text(`Não registrado: marca_fim não é uma regex válida (${erro}).`)
        }
        if (input.id !== undefined) {
          const atual = store.obter(input.id)
          if (atual && atual.convId !== convId) return text(`Não registrado: o id ${input.id} é de outra conversa.`)
        }
        try {
          const t = store.registrar({
            convId, cwd, titulo: input.titulo, objetivo: input.objetivo, retomar: input.retomar,
            pid: input.pid, log: input.log, marcaFim: input.marca_fim, paradoMin: input.parado_min, id: input.id
          })
          const aviso = t.pid === null && t.log === null
            ? '\nSem pid nem log o app só consegue conferir quando reiniciar; se puder, informe um dos dois.'
            : ''
          return text(`Registrado (id ${t.id}). Ao relançar, chame de novo com este id e o pid novo; ao terminar, fundo_concluir.\n${linhaFundo(t)}${aviso}`)
        } catch (e) {
          return text(`Não registrado: ${(e as Error).message}.`)
        }
      }
    )),
    erase(tool(
      'fundo_concluir',
      'Marca como concluído um trabalho em segundo plano desta conversa (terminou, ou não dá para continuar e você já explicou ao usuário). O app para de acompanhá-lo.',
      {
        id: z.string().min(1).max(100).describe('Id do trabalho (veja fundo_listar).'),
        resumo: z.string().min(1).max(1000).describe('Uma frase com o resultado.')
      },
      async ({ id, resumo }) => {
        const atual = store.obter(id)
        if (!atual || atual.convId !== convId) return text(`Não deu: nenhum trabalho ${id} nesta conversa.\n${lista()}`)
        try {
          const t = store.atualizar(id, { estado: 'concluido', ultimoMotivo: `concluído: ${resumo}`, pendente: null })
          return text(t ? `Concluído:\n${linhaFundo(t)}` : `Não deu: nenhum trabalho ${id}.`)
        } catch (e) {
          return text(`Não deu: ${(e as Error).message}.`)
        }
      }
    )),
    erase(tool(
      'fundo_listar',
      'Lista os trabalhos em segundo plano desta conversa (ativos e os últimos encerrados): id, estado, pid e log.',
      {},
      async () => {
        try {
          return text(lista())
        } catch (e) {
          return text(`Não deu para listar: ${(e as Error).message}.`)
        }
      }
    ))
  ]
}

export function createFundoMcpServer(deps: FundoMcpDeps): ReturnType<typeof createSdkMcpServer> {
  return createSdkMcpServer({ name: 'fundo', version: '1.0.0', tools: buildFundoTools(deps) })
}
