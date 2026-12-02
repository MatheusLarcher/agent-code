/** Canais de Configurações › Skills › Procurar repetidas (regras em skillRepetidas.ts). */
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import type { IpcMain } from 'electron'
import { Channels, type SkillJuncaoAplicada, type SkillJuncaoPrevia, type SkillRepetidasResultado } from '../../shared/ipc'
import { askHaiku, type MemoryQuery } from '../memorySelectionHaiku'
import { exemplosDoClaudeCode, exemplosDoRegistro } from '../skillado/historico'
import {
  aplicarJuncao,
  contarUsos,
  gruposDaResposta,
  lerSkills,
  limparJuncao,
  MAX_GRUPO,
  MODELO_REPETIDAS,
  perguntaJuntar,
  perguntaProcurar,
  SISTEMA_JUNTAR,
  SISTEMA_PROCURAR,
  skillsDoUsuario
} from './skillRepetidas'

export interface SkillRepetidasDeps {
  /** A casa do usuário (~), onde fica .claude/skills e .claude/projects. */
  home: () => string
  /** Pasta do app (backup das antigas) e pasta local (histórico do Skillado). */
  appDir: () => string
  localDir: () => string
  /** Env da conta Claude que paga a chamada (undefined = login da máquina). */
  env: () => Promise<NodeJS.ProcessEnv | undefined>
}

const PROCURAR_MS = 120_000
const JUNTAR_MS = 300_000

async function perguntar(texto: string, sistema: string, env: NodeJS.ProcessEnv | undefined, ms: number): Promise<string | null> {
  const abort = new AbortController()
  const teto = setTimeout(() => abort.abort(), ms)
  try {
    return await askHaiku(texto, query as unknown as MemoryQuery, abort, env, MODELO_REPETIDAS, sistema)
  } catch {
    return null
  } finally {
    clearTimeout(teto)
  }
}

/** Lista de nomes vinda da tela: 2 a MAX_GRUPO textos curtos, sem repetir. */
function nomesValidos(nomes: unknown, manter: unknown): { nomes: string[]; manter: string } | null {
  if (!Array.isArray(nomes) || typeof manter !== 'string') return null
  const lista = [...new Set(nomes.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 100))]
  if (lista.length < 2 || lista.length > MAX_GRUPO || lista.length !== nomes.length || !lista.includes(manter)) return null
  return { nomes: lista, manter }
}

const motivo = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function registrarSkillRepetidas(ipcMain: IpcMain, deps: SkillRepetidasDeps): void {
  const raiz = (): string => join(deps.home(), '.claude', 'skills')

  ipcMain.handle(Channels.skillRepetidasProcurar, async (): Promise<SkillRepetidasResultado> => {
    const skills = skillsDoUsuario(raiz())
    if (skills.length < 2) return { ok: true, grupos: [], analisadas: skills.length }
    const local = join(deps.localDir(), 'skillado')
    const [exemplos, env] = await Promise.all([
      exemplosDoClaudeCode(join(deps.home(), '.claude', 'projects'), join(local, 'historico-claude-code.json')).catch(() => []),
      deps.env().catch(() => undefined)
    ])
    const usos = contarUsos([...exemplos, ...exemplosDoRegistro(join(local, 'registro.jsonl'))])
    const raw = await perguntar(perguntaProcurar(skills), SISTEMA_PROCURAR, env, PROCURAR_MS)
    const grupos = raw === null ? null : gruposDaResposta(raw, skills, usos)
    if (!grupos) return { ok: false, message: 'O Claude não respondeu a tempo. Tente de novo em instantes.' }
    return { ok: true, grupos, analisadas: skills.length }
  })

  ipcMain.handle(Channels.skillJuncaoPrevia, async (_e, nomes: unknown, manter: unknown): Promise<SkillJuncaoPrevia> => {
    const v = nomesValidos(nomes, manter)
    if (!v) return { ok: false, message: 'Escolha de 2 a 6 skills do grupo e qual nome fica.' }
    try {
      const textos = lerSkills(raiz(), v.nomes)
      const raw = await perguntar(perguntaJuntar(v.manter, textos), SISTEMA_JUNTAR, await deps.env().catch(() => undefined), JUNTAR_MS)
      const texto = raw === null ? null : limparJuncao(raw, v.manter)
      return texto ? { ok: true, texto } : { ok: false, message: 'O Claude não devolveu uma skill válida. Tente de novo.' }
    } catch (e) {
      return { ok: false, message: motivo(e) }
    }
  })

  ipcMain.handle(Channels.skillJuncaoAplicar, (_e, nomes: unknown, manter: unknown, texto: unknown): SkillJuncaoAplicada => {
    const v = nomesValidos(nomes, manter)
    if (!v || typeof texto !== 'string' || texto.length > 400_000) return { ok: false, message: 'Pedido inválido.' }
    try {
      return { ok: true, backup: aplicarJuncao(raiz(), deps.appDir(), v.nomes, v.manter, texto) }
    } catch (e) {
      return { ok: false, message: `Não foi possível juntar: ${motivo(e)}` }
    }
  })
}
