import { Pool } from 'pg'
import type { CloudSyncStatus } from '../../../shared/cloudSync'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import { POSTGRES_DATABASE, type BootstrapStore } from '../bootstrapStore'
import { postgresClientConfig, provisionPostgres, typedPostgresError } from '../postgresProvisioning'
import { ensureSyncSchema, syncOnce } from './syncRun'

/** Espera depois de uma mudança local antes de enviar (junta uma rajada de gravações). */
const NUDGE_DEBOUNCE_MS = 10_000
/** Busca o que outro PC mandou para a nuvem. ponytail: polling; LISTEN na nuvem se 10 min for pouco.
 *  Não menos que isso: cada consulta acorda o servidor da nuvem (no Neon, conta horas de uso).
 *  Só busca com o app em uso (janela em foco ou mudança recente): parado, o Neon dorme. */
export const PULL_EVERY_MS = 10 * 60_000
/** Ao voltar para a janela, busca de novo só se a última rodada for mais antiga que isto. */
export const FOCUS_MIN_GAP_MS = 60_000

export interface CloudSyncDeps {
  bootstrap(): BootstrapStore
  /** A conexão do PostgreSQL local quando é ele o banco em uso e está pronto; senão null. */
  localDraft(): Promise<PostgresConnectionDraft | null>
  installationId(): string
  appVersion: string
  onStatus(status: CloudSyncStatus): void
  /** A janela do app está em foco (o usuário está usando). */
  emUso(): boolean
  log(line: string): void
}

/**
 * O app continua usando o PostgreSQL deste PC (rápido, funciona sem rede); este
 * serviço mantém o da nuvem igual a ele, nos dois sentidos (syncRun.ts). Outro PC
 * com a mesma chave ligada sincroniza com a mesma nuvem — e assim um com o outro.
 */
export class CloudSync {
  private status: CloudSyncStatus = { ligado: false, estado: 'desligado', ultimaEm: null, enviados: 0, recebidos: 0, apagados: 0, falhas: 0 }
  private pools: { local: Pool; cloud: Pool } | null = null
  private running: Promise<void> | null = null
  private again = false
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null
  private pullTimer: ReturnType<typeof setInterval> | null = null
  private lastActivityAt = 0

  constructor(private readonly deps: CloudSyncDeps) {}

  snapshot(): CloudSyncStatus {
    return { ...this.status }
  }

  /** Na abertura (e quando o banco volta): liga se a chave estiver ligada. */
  async start(): Promise<void> {
    const on = await this.deps.bootstrap().cloudSyncEnabled()
    this.set({ ligado: on, estado: on ? 'aguardando' : 'desligado' })
    if (!on) return
    if (!this.pullTimer) {
      this.pullTimer = setInterval(() => {
        if (this.deps.emUso() || Date.now() - this.lastActivityAt < PULL_EVERY_MS) void this.runNow()
      }, PULL_EVERY_MS)
      this.pullTimer.unref?.()
    }
    await this.runNow()
  }

  async setEnabled(on: boolean): Promise<CloudSyncStatus> {
    if (on && !(await this.deps.bootstrap().publicSettings()).hasPassword) {
      throw new Error('Salve a conexão da nuvem (com a senha) antes de ligar a sincronização.')
    }
    await this.deps.bootstrap().setCloudSync(on)
    if (on) await this.start()
    else await this.stop()
    return this.snapshot()
  }

  /** Algo mudou neste PC: envia daqui a pouco. */
  nudge(): void {
    this.lastActivityAt = Date.now()
    if (!this.status.ligado || this.nudgeTimer) return
    this.nudgeTimer = setTimeout(() => {
      this.nudgeTimer = null
      void this.runNow()
    }, NUDGE_DEBOUNCE_MS)
    this.nudgeTimer.unref?.()
  }

  /** Voltou para a janela: busca o que outro PC mandou, se faz tempo. */
  emFoco(): void {
    this.lastActivityAt = Date.now()
    if (!this.status.ligado || this.running) return
    if (this.status.ultimaEm !== null && Date.now() - this.status.ultimaEm < FOCUS_MIN_GAP_MS) return
    void this.runNow()
  }

  /** Uma rodada agora; se já há uma, roda outra logo depois dela (pegou mudança no meio). */
  runNow(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.round().finally(() => {
      this.running = null
      if (this.again) {
        this.again = false
        void this.runNow()
      }
    })
    return this.running
  }

  async stop(): Promise<void> {
    if (this.nudgeTimer) clearTimeout(this.nudgeTimer)
    if (this.pullTimer) clearInterval(this.pullTimer)
    this.nudgeTimer = null
    this.pullTimer = null
    await this.running?.catch(() => undefined)
    await this.closePools()
    this.set({ ligado: false, estado: 'desligado' })
  }

  private async round(): Promise<void> {
    if (!(await this.deps.bootstrap().cloudSyncEnabled())) return
    const local = await this.deps.localDraft()
    if (!local) {
      this.set({ estado: 'aguardando', erro: 'A sincronização só roda com o app usando o banco deste PC.' })
      return
    }
    this.set({ estado: 'sincronizando' })
    try {
      const pools = await this.openPools(local)
      const started = Date.now()
      const counts = await syncOnce(pools.local, pools.cloud)
      const { primeiraFalha, ...rest } = counts
      this.set({ estado: 'ok', ultimaEm: Date.now(), ...rest, erro: primeiraFalha })
      if (counts.enviados || counts.recebidos || counts.apagados || counts.falhas) {
        this.deps.log(
          `[sync-nuvem] ${counts.enviados} enviados, ${counts.recebidos} recebidos, ${counts.apagados} apagados, ` +
            `${counts.falhas} recusados em ${Date.now() - started} ms${primeiraFalha ? ` (${primeiraFalha})` : ''}`
        )
      }
    } catch (error) {
      const message = typedPostgresError(error, 'dml').message
      this.deps.log(`[sync-nuvem] falhou: ${error instanceof Error ? error.message : String(error)}`)
      this.set({ estado: 'erro', erro: message })
      // Conexão caída: reabre na próxima rodada.
      await this.closePools()
    }
  }

  private async openPools(localDraft: PostgresConnectionDraft): Promise<{ local: Pool; cloud: Pool }> {
    if (this.pools) return this.pools
    const cloudDraft = await this.deps.bootstrap().connection()
    // Cria o banco na nuvem se preciso e aplica as migrations desta versão.
    const cloud = (await provisionPostgres(cloudDraft, this.deps.installationId(), this.deps.appVersion)).pool
    const local = new Pool({ ...postgresClientConfig(localDraft, POSTGRES_DATABASE), max: 2 })
    local.on('error', () => undefined)
    try {
      await ensureSyncSchema(local, cloud)
    } catch (error) {
      await Promise.all([local.end(), cloud.end()].map((p) => p.catch(() => undefined)))
      throw error
    }
    this.pools = { local, cloud }
    return this.pools
  }

  private async closePools(): Promise<void> {
    const pools = this.pools
    this.pools = null
    if (pools) await Promise.all([pools.local.end(), pools.cloud.end()].map((p) => p.catch(() => undefined)))
  }

  private set(patch: Partial<CloudSyncStatus>): void {
    this.status = { ...this.status, ...patch }
    if (!('erro' in patch) && patch.estado && patch.estado !== 'erro') delete this.status.erro
    this.deps.onStatus(this.snapshot())
  }
}
