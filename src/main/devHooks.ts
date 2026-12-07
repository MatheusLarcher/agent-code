import { appRestart } from './appRestartRuntime'
import { devDataDir } from './devDataDir'

/**
 * Ganchos do roteiro de validação, SÓ na instância isolada de teste: app não
 * empacotado, `AGENT_CODE_DEV_DATA_DIR` e `AGENT_CODE_DEV_HOOKS=1`. Ficam em
 * `globalThis.__agentCodeDev` para o Playwright (`electronApp.evaluate`) dirigir
 * o main sem modelo nem conta: uma conversa "no meio de um turno" para a guarda
 * da troca/restauração, e as ferramentas do agente chamadas como ele chamaria.
 */
export interface DevHookDeps {
  /** A ferramenta app_postgres_nuvem, pelo mesmo caminho do servidor MCP `app`. */
  cloudTool?: (input: unknown) => Promise<unknown>
  /** Guarda um segredo no cofre da instância isolada (para o {{secret:nome}}). */
  putSecret?: (name: string, value: string) => Promise<unknown>
  /** Um evento do agente pelo MESMO caminho da sessão real (tela + celular): o replay
   *  do roteiro de carga entra no lugar do SDK, sem chamar o modelo. */
  agentEvent?: (convId: string, event: unknown) => void
  /** Sobe a ponte do celular só no loopback, sem relay nem config (o celular simulado do roteiro). */
  startPhoneBridge?: () => Promise<unknown>
  /** A escolha de memórias de uma mensagem, pelo caminho do envio, com a IA respondendo "nenhuma"
   *  na hora: mede a busca (e se ela trava a janela) sem conta nem modelo. */
  escolherMemorias?: (texto: string) => Promise<unknown>
}

/** Instância isolada da bateria: sem a config pessoal do `~/.claude` (hooks, CLAUDE.md,
 *  plugins), para a medição não depender de quem roda. O login não muda. */
export function withoutUserSettings(): boolean {
  return !!devDataDir() && process.env['AGENT_CODE_SEM_CONFIG_DO_USUARIO'] === '1'
}

export function installDevHooks(deps: DevHookDeps = {}): boolean {
  if (!devDataDir() || process.env['AGENT_CODE_DEV_HOOKS'] !== '1') return false
  const busy = new Map<string, () => void>()
  const hooks = {
    /** Uma conversa fictícia ocupada (ou livre de novo) no coordenador do app_restart. */
    setBusy(id: string, on: boolean): boolean {
      if (!appRestart) return false
      if (on && !busy.has(id)) busy.set(id, appRestart.register(id, () => ({ busy: true })).remove)
      if (!on) {
        busy.get(id)?.()
        busy.delete(id)
        appRestart.changed()
      }
      return true
    },
    cloudTool: (input: unknown) => (deps.cloudTool ? deps.cloudTool(input) : Promise.reject(new Error('sem ferramenta'))),
    putSecret: (name: string, value: string) => (deps.putSecret ? deps.putSecret(name, value) : Promise.reject(new Error('sem cofre'))),
    agentEvent: (convId: string, event: unknown) => deps.agentEvent?.(convId, event),
    startPhoneBridge: () => (deps.startPhoneBridge ? deps.startPhoneBridge() : Promise.reject(new Error('sem ponte'))),
    escolherMemorias: (texto: string) => (deps.escolherMemorias ? deps.escolherMemorias(texto) : Promise.reject(new Error('sem busca')))
  }
  ;(globalThis as Record<string, unknown>)['__agentCodeDev'] = hooks
  console.warn('[dev] ganchos de validação ligados (instância isolada, AGENT_CODE_DEV_HOOKS=1)')
  return true
}
