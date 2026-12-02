import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_CONFIG, type AppConfig } from '../../shared/ipc'
import { loadConfig } from '../config'
import { getCacheInfo } from '../store'
import {
  createSkillCatalogSnapshot,
  discoverSkills,
  type DiscoveredSkill,
  renderSkillCatalogUpdate,
  skillCatalogFilesystemVersion,
  type SkillCatalogSnapshot
} from '../skillDiscovery'
import { activeSkillKits, skillKitRoot } from '../skillKits'
import { skillSync } from './skillSync'
import { rememberNativeSkillNames, resolveSkillTiers, skillCatalogPolicy, type SkillCatalogPolicy } from './skillTiers'
import { createSkillsMcpServer, SKILLS_MCP_SERVER } from './skillTools'

const EMPTY_SKILL_CATALOG = createSkillCatalogSnapshot([])

export interface SkillRuntimePaths {
  appRoot: string
  userHome?: string
}

/** O `reloadSkills` do query vivo da sessão (null quando não há query). */
export interface SkillReloader {
  reloadSkills(): Promise<{ skills: ReadonlyArray<{ name: string }> }>
}

/** O que a subida da sessão leva para as Options do SDK e o system prompt. */
export interface SkillCatalogStart {
  /** Raízes das skills descobertas (viram additionalDirectories). */
  roots: string[]
  /** Valor de `Options.skills`: 'all' com o catálogo em níveis desligado. */
  sdkSkills: 'all' | string[]
  /** As de nível alto inteiras para o system prompt ('' sem nenhuma) e o aviso de teto. */
  high: { text: string; warning: string | null }
  /** Servidor `skills` (busca e listagem), só no modo em níveis. */
  mcpServer?: ReturnType<typeof createSkillsMcpServer>
}

/**
 * Catálogo de skills de UMA sessão: sincroniza o kit gerenciado no cache, lê o
 * catálogo do disco, confirma no registro nativo do CLI (`reloadSkills`) e
 * entrega ao modelo só o que mudou. Com o catálogo em níveis ligado, a política
 * (skillTiers.ts) decide o que vai nativo e o que vai anunciado; desligado, ela
 * é a identidade e tudo fica como antes.
 */
export class SessionSkillCatalog {
  /** Version of the authoritative skill catalog already loaded into this
   *  session. Recomputed before every user dispatch so installs/removals become
   *  available without reopening the conversation. */
  private catalogVersion = ''
  /** Version successfully reloaded by the SDK's native Skill registry. Kept
   *  separate so a transient reload failure is retried without duplicating the
   *  catalog update already delivered to the model. */
  private nativeRegistryVersion = ''
  /** Fixada na subida; desligado = identidade. */
  private policy: SkillCatalogPolicy = skillCatalogPolicy(DEFAULT_CONFIG.skillCatalog)
  private discovered: DiscoveredSkill[] = []
  /** Em níveis: a versão do snapshot nativo de que saiu o catálogo anunciado. */
  private nativeVersion = ''
  /** The catalog actually announced for `nativeRegistryVersion` — the
   *  discovered snapshot minus whatever the SDK refused to load. */
  private nativeConfirmed: SkillCatalogSnapshot | null = null
  /** Cheap metadata-only signature checked before parsing any frontmatter. */
  private filesystemVersion = ''
  /** Content signature of the versioned `.agents/skills` source already copied
   * into the active cache for this session. */
  private managedSourceVersion = ''
  /** A content-level managed skill change still awaiting SDK confirmation. */
  private managedReloadPending = false
  /** Versão do snapshot que já ganhou a nova tentativa por skill omitida: uma só por versão. */
  private retriedVersion = ''
  /** Assinatura barata (data e tamanho dos arquivos) do kit do app vista no último caminho completo. */
  private kitVersion = ''
  /** O que o modelo já viu das skills (fora dos níveis): a lista do SDK na subida,
   *  depois o último anúncio. A próxima atualização leva só a diferença. */
  private seen: DiscoveredSkill[] | null = null
  /** Confirmação do 1º envio rodando em paralelo (não segura a mensagem). */
  private nativeBackground: Promise<void> | null = null
  /** A regra de uso das skills já foi enviada nesta conversa. */
  private ruleSent = false

  constructor(
    private readonly cwd: string,
    private readonly runtime: SkillRuntimePaths | undefined,
    private readonly query: () => SkillReloader | null
  ) {}

  get tiered(): boolean {
    return this.policy.tiered
  }

  /** As skills achadas nas pastas (o Skillado monta o catálogo dele a partir delas). */
  descobertas(): readonly DiscoveredSkill[] {
    return this.discovered
  }

  /** Subida da sessão: lê o catálogo e fixa a política. Chame depois de `syncManaged`. */
  start(config: AppConfig): SkillCatalogStart {
    this.filesystemVersion = skillCatalogFilesystemVersion(this.cwd, this.runtime?.userHome)
    const snapshot = this.readSnapshot()
    const catalogConfig = config.skillCatalog ?? DEFAULT_CONFIG.skillCatalog
    this.policy = skillCatalogPolicy(catalogConfig)
    this.discovered = snapshot.skills
    // The authoritative filesystem catalog is injected with the first user
    // dispatch, only after reloadSkills() confirms the same names. The native
    // registry is never marked as loaded before that for this SDK process.
    this.catalogVersion = ''
    this.nativeRegistryVersion = ''
    // A lista do SDK desta subida já leva nome e descrição destas skills.
    this.seen = this.policy.tiered ? null : snapshot.skills
    this.ruleSent = false
    return {
      roots: [...new Set(snapshot.skills.map((skill) => skill.root))],
      sdkSkills: this.policy.sdkSkills(snapshot.skills),
      high: this.policy.systemBlock(snapshot.skills),
      ...(this.policy.tiered
        ? { mcpServer: createSkillsMcpServer(() => resolveSkillTiers(this.discovered, catalogConfig.overrides)) }
        : {})
    }
  }

  /** Copia o kit gerenciado (e os kits ligados) para o cache; true = recarregar o nativo. */
  async syncManaged(cacheDir: string, cacheSkillsDir: string): Promise<boolean> {
    return (await this.syncManagedAndFingerprint(cacheDir, cacheSkillsDir)).changed
  }

  /**
   * A sincronização roda no worker do app (skillSync.ts), partilhada entre as
   * sessões. Devolve também a assinatura barata do disco já lida para decidir o
   * TTL, para o refresh não repetir a leitura.
   */
  private async syncManagedAndFingerprint(
    cacheDir: string,
    cacheSkillsDir: string
  ): Promise<{ changed: boolean; fingerprint: string | null }> {
    const runtime = this.runtime
    if (!runtime) return { changed: false, fingerprint: null }
    // Os kits ligados entram na versão: trocar o interruptor ressincroniza aqui.
    const kits = activeSkillKits(loadConfig())
    let fingerprint: string | null = null
    const outcome = await skillSync().syncManaged(
      { appRoot: runtime.appRoot, cacheDir, skillsDir: cacheSkillsDir, userHome: runtime.userHome, kits },
      {
        scope: this.cwd,
        fingerprint: () => (fingerprint = skillCatalogFilesystemVersion(this.cwd, runtime.userHome))
      }
    )
    // A versão fica registrada mesmo com erro: a nova tentativa completa é do
    // coordenador, depois do backoff, e não a cada envio.
    if (outcome.version !== this.managedSourceVersion) {
      this.managedSourceVersion = outcome.version
      this.managedReloadPending = true
    }
    if (outcome.ran && outcome.result.errors.length > 0) {
      console.warn('[skills] managed skill synchronization failed:', outcome.result.errors.join('\n'))
    }
    return { changed: this.managedReloadPending, fingerprint }
  }

  /** Atualização do catálogo para esta mensagem ('' quando nada mudou). */
  async refresh(): Promise<string> {
    const cacheInfo = getCacheInfo()
    // Caminho rápido (P64): disco igual (assinatura barata, 1–7 ms), catálogo já anunciado e nada
    // pendente → o envio não espera a sincronização do kit (~1,7 s medidos no app). Ela roda em segundo
    // plano; se achar versão nova, marca `managedReloadPending` e o PRÓXIMO envio recarrega o catálogo.
    // O kit do app (`.agents/skills` + kits ligados) também entra, pela data e tamanho dos arquivos:
    // editar, criar ou apagar uma skill do kit vale na MESMA mensagem. Só um conteúdo trocado com data e
    // tamanho idênticos espera a sincronização em segundo plano e vale no envio seguinte.
    const announcedBefore = this.policy.tiered ? this.nativeVersion : this.catalogVersion
    const kitAgora = this.assinaturaDoKit()
    if (
      this.catalogVersion !== '' &&
      !this.managedReloadPending &&
      this.nativeRegistryVersion === announcedBefore &&
      kitAgora === this.kitVersion &&
      skillCatalogFilesystemVersion(this.cwd, this.runtime?.userHome) === this.filesystemVersion
    ) {
      void this.syncManagedAndFingerprint(cacheInfo.dir, cacheInfo.skillsDir).catch(() => undefined)
      return ''
    }
    this.kitVersion = kitAgora
    const managed = await this.syncManagedAndFingerprint(cacheInfo.dir, cacheInfo.skillsDir)
    const managedChanged = managed.changed
    const filesystemVersion = managed.fingerprint ?? skillCatalogFilesystemVersion(this.cwd, this.runtime?.userHome)
    // Em níveis, o catálogo anunciado tem versão própria: o "nativo em dia" se mede
    // pela versão do snapshot nativo de onde ele saiu.
    const announcedFrom = this.policy.tiered ? this.nativeVersion : this.catalogVersion
    if (
      !managedChanged &&
      this.catalogVersion !== '' &&
      filesystemVersion === this.filesystemVersion &&
      this.nativeRegistryVersion === announcedFrom
    ) return ''

    const discovered = this.readSnapshot()
    this.discovered = discovered.skills
    // Em níveis, o nativo só confirma os níveis alto + médio; o catálogo anunciado é o dos níveis.
    const snapshot = this.policy.tiered
      ? createSkillCatalogSnapshot(this.policy.nativeExpected(discovered.skills))
      : discovered
    // 1º envio da sessão: não espera o CLI subir para confirmar a lista (o usuário decidiu não ligar o
    // Claude antes do envio, ADR-0001; esperar aqui custava 5–8 s na 1ª mensagem, medido em 02/12).
    // Anuncia o que está no disco e confirma em paralelo; se o CLI recusar alguma, o próximo envio
    // recarrega e manda o catálogo corrigido.
    if (this.catalogVersion === '' && !this.nativeConfirmed && this.query()) {
      this.nativeBackground = this.reloadNativeIfNeeded(snapshot, managedChanged)
        .then((native) => {
          if (native && native.version !== snapshot.version) this.managedReloadPending = true
        })
        .finally(() => {
          this.nativeBackground = null
        })
      return this.anunciar(this.policy.announce(snapshot, discovered.skills), snapshot, filesystemVersion)
    }
    if (this.nativeBackground) await this.nativeBackground
    const native = await this.reloadNativeIfNeeded(snapshot, managedChanged)
    const confirmed = native && this.policy.announce(native, discovered.skills)
    if (!confirmed) {
      if (this.catalogVersion === '') {
        this.catalogVersion = EMPTY_SKILL_CATALOG.version
        return renderSkillCatalogUpdate(EMPTY_SKILL_CATALOG)
      }
      return ''
    }
    return this.anunciar(confirmed, native, filesystemVersion)
  }

  /** Grava o que foi anunciado e devolve o texto da atualização ('' quando nada mudou). */
  private anunciar(confirmed: SkillCatalogSnapshot, native: SkillCatalogSnapshot, filesystemVersion: string): string {
    this.filesystemVersion = filesystemVersion
    this.nativeVersion = native.version
    if (confirmed.version === this.catalogVersion) return ''

    this.catalogVersion = confirmed.version
    // Em níveis o catálogo já é curto (nomes do nível baixo): vai inteiro.
    const since = this.seen && { skills: this.seen, announced: this.ruleSent }
    if (since) {
      this.seen = confirmed.skills
      this.ruleSent = true
    }
    return renderSkillCatalogUpdate(confirmed, since)
  }

  /** Data e tamanho de cada arquivo do kit (`.agents/skills` + kits ligados): poucos ms para ~140 arquivos. */
  private assinaturaDoKit(): string {
    const runtime = this.runtime
    if (!runtime) return ''
    const kits = activeSkillKits(loadConfig())
    const partes: string[] = [kits.join(',')]
    const andar = (dir: string, prof: number): void => {
      if (prof > 4) return
      let itens: Dirent[]
      try {
        itens = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      } catch {
        return // pasta ausente: o kit sem ela
      }
      for (const it of itens) {
        const caminho = join(dir, it.name)
        if (it.isDirectory()) andar(caminho, prof + 1)
        else {
          try {
            const st = statSync(caminho)
            partes.push(`${caminho}:${st.size}:${st.mtimeMs}`)
          } catch {
            // sumiu entre a leitura e o stat
          }
        }
      }
    }
    for (const raiz of [join(runtime.appRoot, '.agents', 'skills'), ...kits.map((id) => skillKitRoot(runtime.appRoot, id))]) andar(raiz, 0)
    return createHash('sha256').update(partes.join('\n')).digest('hex')
  }

  /** `/nome` de skill de nível baixo vira "leia e siga o SKILL.md". Desligado, nada muda. */
  rewriteCommand(text: string): string {
    return this.policy.rewriteCommand(text, this.discovered)
  }

  /** skills_buscar/skills_listar só leem o catálogo; o servidor só é o do app com o modo em níveis. */
  ownsTool(toolName: string): boolean {
    return this.policy.tiered && toolName.startsWith(`mcp__${SKILLS_MCP_SERVER}__`)
  }

  /** As skills embutidas/de plugin que o CLI anuncia no init: a lista nativa das próximas sessões em níveis. */
  rememberNative(names: readonly string[]): void {
    rememberNativeSkillNames(names, this.discovered)
  }

  private readSnapshot(): SkillCatalogSnapshot {
    return createSkillCatalogSnapshot(discoverSkills(this.cwd, this.runtime?.userHome))
  }

  /**
   * Reload the CLI's native Skill registry and return the catalog to announce:
   * exactly the discovered skills the SDK confirmed as invocable.
   *
   * A skill the SDK did not load (e.g. one that only exists in `~/.claude/skills`,
   * a root the SDK-driven CLI does not scan) is dropped from the announcement
   * and logged — it must NOT poison the rest. The previous all-or-nothing rule
   * announced "no skills available" whenever a single expected name was missing,
   * which hid every working skill from the model (measured: one stray user
   * skill silenced the whole managed kit).
   *
   * Returns null only when the reload itself fails or the session has no query.
   */
  private async reloadNativeIfNeeded(snapshot: SkillCatalogSnapshot, force: boolean = false): Promise<SkillCatalogSnapshot | null> {
    const q = this.query()
    if (!q) return null
    if (!force && snapshot.version === this.nativeRegistryVersion && this.nativeConfirmed) {
      return this.nativeConfirmed
    }
    try {
      const response = await q.reloadSkills()
      const names = new Set(response.skills.map((skill) => skill.name))
      // O CLI pode registrar pelo `name` do cabeçalho ("AI & LLM Security") em vez do nome da pasta.
      const isLoaded = (skill: { name: string; displayName?: string }): boolean =>
        names.has(skill.name) || (!!skill.displayName && names.has(skill.displayName))
      const missing = snapshot.skills.filter((skill) => !isLoaded(skill)).map((skill) => skill.name)
      let confirmed = snapshot
      // Retry on the next dispatch only for skills the CLI is known to scan
      // (project .claude/skills, or the managed cache exposed through the native
      // root) — an omission there is usually a race with a file still being
      // written. A skill that lives only in ~/.claude/skills is never going to
      // load through the SDK, so retrying would just spam reloadSkills().
      let retry = false
      if (missing.length > 0) {
        console.warn(`[skills] native registry omitted expected skills: ${missing.join(', ')}`)
        const cacheSkillsDir = getCacheInfo().skillsDir
        retry = snapshot.skills.some(
          (skill) =>
            !isLoaded(skill) &&
            (skill.source === 'project-claude' || existsSync(join(cacheSkillsDir, skill.name, 'SKILL.md')))
        )
        confirmed = createSkillCatalogSnapshot(snapshot.skills.filter(isLoaded))
      }
      // Uma nova tentativa só por versão: a skill que o CLI recusa de verdade (nome inválido no cabeçalho)
      // fazia TODO envio recarregar o catálogo — 2,8 s na mediana, 87 s no pior caso (30/11).
      if (retry && this.retriedVersion === snapshot.version) retry = false
      if (retry) this.retriedVersion = snapshot.version
      this.nativeRegistryVersion = snapshot.version
      this.nativeConfirmed = confirmed
      this.managedReloadPending = retry
      return confirmed
    } catch (error) {
      console.warn('[skills] native reload failed; catalog remains unchanged:', error)
      return null
    }
  }
}
