import type { HandoffEnvio } from '../../shared/handoffTracking'
import { formerProjectIds, sameProjectFolder } from '../persistence/projectIdentity'
import type { HandoffRepository } from '../persistence/types'
import type { ConvState } from './handoffState'

/**
 * A identidade do projeto vem do git: o plano enviado com a pasta ainda sem
 * repositório (ou sem commit, ou sem origin) grava uma, e o primeiro commit da
 * própria implementação troca por outra. Os cartões do Quadro acompanham a nova;
 * o envio ficava com a antiga, o app não achava mais os cartões das etapas e
 * nenhuma era marcada ("sem cartão no Quadro com o prefixo […]").
 *
 * Aqui o envio acompanha: os desta MESMA pasta que têm uma identidade que ela
 * comprovadamente já teve (formerProjectIds) passam para a atual. Pasta que hoje
 * é de outro projeto não casa com nenhuma e fica como está.
 */

export interface ProjectAdoptionDeps {
  /** A identidade atual da pasta, a mesma do Quadro; `''` com a pasta fora do ar. */
  projectId(cwd: string): Promise<string>
  /** As conversas em memória: as dos envios que mudaram passam a ser do projeto novo. */
  states: ReadonlyMap<string, Pick<ConvState, 'projectId'>>
  /** Avisa a tela (handoff:changed). */
  changed(convId: string): void
  /** O reconciliador relê o projeto: os cartões de agora já são dele. */
  reconcile(projectId: string): void
  warn(where: string, err: unknown): void
}

export class ProjectAdoption {
  /** As pastas já conferidas na identidade atual, por repositório (o banco pode trocar). */
  private readonly checked = new WeakMap<HandoffRepository, Set<string>>()

  constructor(private readonly deps: ProjectAdoptionDeps) {}

  /** Confere a pasta (o git, uma vez por identidade). `true` = algum envio mudou. Nunca lança. */
  async adopt(repo: HandoffRepository, cwd: string): Promise<boolean> {
    try {
      const projectId = cwd ? await this.deps.projectId(cwd) : ''
      if (!projectId) return false
      const checked = this.checked.get(repo) ?? new Set<string>()
      this.checked.set(repo, checked)
      const key = `${projectId}|${cwd}`
      if (checked.has(key)) return false
      const former = await formerProjectIds(cwd)
      // O Quadro guarda a identidade por até 1 min: se a dele ainda é uma das antigas, fica para a próxima.
      if (former.includes(projectId)) return false
      const listed = former.length > 0 ? await repo.listHandoffEnvios({ projectIds: former, limit: 1000 }) : []
      const stale = listed.filter((envio) => sameProjectFolder(envio.projectCwd, cwd))
      for (const envio of stale) await repo.updateHandoffEnvio(envio.id, { projectId })
      checked.add(key)
      if (stale.length > 0) this.moved(projectId, stale)
      return stale.length > 0
    } catch (err) {
      this.deps.warn('adopt', err)
      return false
    }
  }

  private moved(projectId: string, envios: readonly HandoffEnvio[]): void {
    for (const convId of new Set(envios.map((envio) => envio.conversationId))) {
      const state = this.deps.states.get(convId)
      if (state) state.projectId = projectId
      this.deps.changed(convId)
    }
    this.deps.reconcile(projectId)
  }
}
