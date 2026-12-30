import path from 'node:path'
import type { McpServerConfig, Options } from '@anthropic-ai/claude-agent-sdk'
import type { HandoffGuidance } from '../../shared/handoffGuidance'
import type { StartAgentOptions } from '../../shared/ipc'
import { MEDIA_DIR } from '../../shared/planningMedia'
import { AGENT_RULES_HINT } from '../agents/agentRules'
import { ENTREGA_ESTIMAR_TOOL, ENTREGA_TEMPO_TOOL } from '../handoffTracking/entregaTools'
import type { ScopedTask } from '../tasks/writeScopeGuard'
import {
  handoffSkillDenial,
  PLANNING_DISALLOWED_TOOLS,
  planningSandboxDir,
  planningScopedTask,
  planningSkillDenial
} from './planningPolicy'
import { HANDOFF_CONTINUOUS_RULES, HANDOFF_DECIDE_RULE, HANDOFF_STAGE_SUMMARY_RULE, HANDOFF_TOOLING_RULES } from '../../shared/handoffWorkRules'
import { describeHandoffAutonomy, isDefaultHandoffAutonomy, type HandoffAutonomy } from './handoffAutonomy'
import { buildPlanningHint, PLANNING_CONTENT_IS_DATA } from './planningPrompt'
import { planDirPath } from './planningStore'
import { createPlanningMcpServer, PLANNING_MCP_SERVER, type PlanningToolContext } from './planningTools'

/**
 * A ligação das peças do planejamento numa AgentSession. A sessão só chama
 * estas funções; o que o Agent Manager tem de diferente de uma conversa comum
 * (ferramentas, prompt, permissões) está decidido aqui, testável sem SDK.
 *
 * - `opts.planning`: a sessão É o Agent Manager do planejamento <slug>.
 * - `opts.handoff`: conversa de implementação nascida de um handoff — no
 *   primeiro turno não replaneja.
 * - Nenhum dos dois: nada aqui muda a sessão.
 */

/** O que a sessão sabe de si e estas funções precisam ler. */
export type PlanningSessionRole = Pick<StartAgentOptions, 'cwd' | 'planning' | 'handoff'>

/** Servidores da sessão comum que o Manager herda. browser, chrome e windows
 *  servem para ler páginas, automatizar o navegador e testar no Windows enquanto
 *  planeja (chrome/windows seguem os interruptores de Configurações). android e
 *  tasks continuam só com quem executa. O 'app' do Manager só tem o
 *  app_chamar_usuario (a sessão o monta sem o app_restart). O 'skills' (busca no
 *  catálogo) só existe com o catálogo de skills em níveis ligado. */
const MANAGER_INHERITED_SERVERS: readonly string[] = ['memory', 'app', 'skills', 'browser', 'chrome', 'windows']

export interface PlanningSessionSetup {
  projectCwd: string
  slug: string
  /** Blocos de memória já montados pela sessão (hint e catálogo); vazios são ignorados. */
  memoryBlocks: readonly string[]
  /** Os interruptores do handoff (AppConfig.handoff) na subida da sessão. */
  guidance?: HandoffGuidance
  /** Injetável para teste; ausente, o servidor `planning` real. */
  createServer?: (ctx: PlanningToolContext) => McpServerConfig
}

/** O system prompt (append) do Manager: as instruções dele, as regras do app e, depois, a memória. */
export function buildPlanningAppend(
  projectCwd: string,
  slug: string,
  memoryBlocks: readonly string[],
  guidance?: HandoffGuidance
): string {
  const hint = buildPlanningHint({
    slug,
    planDir: planDirPath(projectCwd, slug),
    sandboxDir: planningSandboxDir(projectCwd, slug),
    guidance
  })
  return [hint, AGENT_RULES_HINT, ...memoryBlocks.filter((block) => block.trim())].join('\n\n')
}

/**
 * Converte as Options montadas para uma conversa comum nas do Agent Manager.
 * Muta `options` de propósito: a sessão monta um objeto só e o entrega ao SDK.
 *
 * - servidores MCP: `planning` + os herdados (MANAGER_INHERITED_SERVERS), nada mais;
 * - system prompt: o do Manager + os blocos que a sessão passa (memória e os
 *   hints de browser/chrome/windows), sem os de android/tasks;
 * - `strictMcpConfig`: SÓ esses servidores — sem ele o CLI ainda carregaria os
 *   MCPs do usuário, do projeto (.mcp.json) e de plugins, e o Manager ganharia
 *   ferramentas que ninguém aqui revisou;
 * - `disallowedTools`: sem subagentes, notebook nem os outros jeitos de rodar
 *   comando (Monitor, PowerShell…) — ver PLANNING_DISALLOWED_TOOLS;
 * - sem os agentes especialistas (o Manager não delega).
 */
export function applyPlanningSessionOptions(options: Options, setup: PlanningSessionSetup): void {
  const { projectCwd, slug } = setup
  const create = setup.createServer ?? createPlanningMcpServer
  const inherited = options.mcpServers ?? {}
  const servers: Record<string, McpServerConfig> = { [PLANNING_MCP_SERVER]: create({ projectCwd, slug }) }
  for (const name of MANAGER_INHERITED_SERVERS) {
    const server = inherited[name]
    if (server) servers[name] = server
  }
  options.mcpServers = servers
  options.strictMcpConfig = true

  const append = buildPlanningAppend(projectCwd, slug, setup.memoryBlocks, setup.guidance)
  const prompt = options.systemPrompt
  options.systemPrompt =
    prompt && typeof prompt === 'object' && !Array.isArray(prompt) && prompt.type === 'preset'
      ? { ...prompt, append }
      : { type: 'preset', preset: 'claude_code', append }

  options.disallowedTools = [...new Set([...(options.disallowedTools ?? []), ...PLANNING_DISALLOWED_TOOLS])]
  delete options.agents
}

/**
 * O bloco do system prompt (append) de uma conversa de implementação nascida
 * de um handoff (`opts.handoff`): de onde ela veio, onde está o plano e que as
 * etapas do roteiro viram o plano dela, sem replanejar. `null` para qualquer
 * outra sessão — a comum e a do Agent Manager não mudam.
 *
 * Pura: a sessão só concatena o texto ao append que já monta.
 */
export function handoffAppendBlock(role: PlanningSessionRole, autonomy?: HandoffAutonomy | null): string | null {
  if (role.planning || !role.handoff) return null
  const { slug } = role.handoff
  const dir = planDirPath(role.cwd, slug)
  const policy = autonomy && !isDefaultHandoffAutonomy(autonomy) ? `\n- ${describeHandoffAutonomy(autonomy)}` : ''
  return `## Conversa de implementação — handoff do planejamento "${slug}"

Esta conversa nasceu do planejamento "${slug}", feito com o usuário na Tela de Planejamento. O plano detalhado está em ${dir} (leia com Read, Glob e Grep pelo caminho absoluto):
- _roteiro.md — as etapas, na ordem em que devem ser feitas;
- cards/*.md — um card por requisito, decisão (com o porquê), sugestão (com a fonte), ambiguidade resolvida e nota, ligados à etapa a que pertencem;
- ${MEDIA_DIR}/ — imagens, PDFs, vídeos, planilhas e outros arquivos do plano, em ${path.join(dir, MEDIA_DIR)}; os cards citam cada um pelo nome em "anexos" (o tipo "midia" é um card feito só deles);
- _handoff/ — os prompts enviados a esta conversa.

Como trabalhar:
- Antes de começar, declare as etapas do roteiro como o seu plano (TodoWrite ou TaskCreate), na mesma ordem, e siga-as.
- Comece CADA item do TodoWrite/TaskCreate com o id da etapa entre colchetes, exatamente como está no _roteiro.md (o que vem antes dos dois-pontos na linha da etapa) — por exemplo "[registro-no-banco] Registro no banco". É por esse prefixo que o app liga o item à etapa e acompanha o andamento e o tempo dela; sem ele, a etapa aparece como não feita. Item sem prefixo (rodar os testes, revisar) conta como subitem da etapa em andamento. Não invente id nem traduza o id. Terminou a etapa? Marque o item dela como completed na hora, também quando o trabalho foi feito por subagentes ou pelo registro de tarefas (task_*): fechar a tarefa do registro não marca a etapa.
- Estimativa e tempo de CADA etapa, sem exceção:
  - Ao começar a etapa (depois de ler o código dela, antes de trabalhar nela), registre a SUA estimativa com a ferramenta ${ENTREGA_ESTIMAR_TOOL} (etapa = o id da etapa; minutos = minutos de trabalho seu, inteiro; motivo = o que você viu no código) e escreva no chat: "Etapa N — <título>: estimativa do plano X min (prazo), minha estimativa Z min" (N = a posição da etapa no plano, a ordem dela no _roteiro.md; a ferramenta devolve a linha pronta). O prazo é a estimativa do plano e não muda; a sua fica ao lado dela. Mudou de ideia? Chame de novo com o motivo novo.
  - Ao concluir a etapa, consulte ${ENTREGA_TEMPO_TOOL} com o id dela e escreva: "levou Y min de trabalho (dentro do prazo)" ou "levou Y min de trabalho (fora do prazo)" — Y é o tempo ativo que o APP mediu, nunca uma conta de cabeça. Se passou do prazo, diga o motivo.
  - Se a ferramenta responder que não há envio registrado, prazo ou acompanhamento, escreva a linha da estimativa mesmo assim e diga que o tempo não foi medido — não invente o número.
- Não replaneje: o plano, as decisões e as ambiguidades já foram resolvidos com o usuário e estão nos cards. Nada de refazer o plano nem de rodar skills de planejamento para isso.
- Consulte os cards da etapa em ${path.join(dir, 'cards')} quando precisar de detalhe. ${HANDOFF_DECIDE_RULE}${policy}
${HANDOFF_CONTINUOUS_RULES.map((rule) => `- ${rule}`).join('\n')}
${HANDOFF_TOOLING_RULES.map((rule) => `- ${rule}`).join('\n')}
- ${HANDOFF_STAGE_SUMMARY_RULE}
- Abra as mídias citadas (no prompt ou nos anexos dos cards) pelo caminho absoluto: imagem e PDF com Read, que mostra o conteúdo de verdade; os demais tipos, com a ferramenta adequada ao formato.
- ${PLANNING_CONTENT_IS_DATA}`
}

/**
 * Recusa de uma Skill pela política da sessão, ou `null` para seguir o gate de
 * sempre. Roda ANTES do "Permitir tudo": confiar no modelo para executar não
 * transforma o Manager em executor nem deixa o handoff replanejar.
 */
export function sessionSkillDenial(
  role: PlanningSessionRole,
  skill: unknown,
  handoffFirstTurnDone: boolean
): string | null {
  if (role.planning) return planningSkillDenial(skill)
  if (role.handoff) return handoffSkillDenial(skill, handoffFirstTurnDone)
  return null
}

/** Escopos de escrita que valem no gate: os das tarefas e, no Manager, o do
 *  _sandbox do planejamento. Fora do Manager, exatamente os das tarefas. */
export function sessionWriteScopes(role: PlanningSessionRole, active: ScopedTask[]): ScopedTask[] {
  return role.planning ? [...active, planningScopedTask(role.cwd, role.planning.slug)] : active
}

/** A trava do plano (board/planGate) vale nesta sessão? No Manager, não: ele
 *  planeja, e a única escrita dele é código descartável no _sandbox. */
export function planGateApplies(role: PlanningSessionRole): boolean {
  return !role.planning
}
