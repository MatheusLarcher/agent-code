import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stableJson, type BackupPendencia } from './manifest'

/**
 * Servidores MCP e plugins do Claude: o backup leva a CONFIGURAÇÃO (quais
 * existem e como são chamados), não os programas. Cada um vira uma pendência no
 * manifesto — o que precisa ser instalado de novo no computador de destino.
 */

export interface CollectedExtra {
  /** O JSON que vai para o zip; `null` = nada a levar. */
  data: Buffer | null
  pendencias: BackupPendencia[]
}

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const filled = (value: unknown): value is Json => isRecord(value) && Object.keys(value).length > 0
const sorted = (record: Json): string[] => Object.keys(record).sort()

/** Um JSON de configuração; `undefined` se não existe, é link ou não se lê (com aviso). */
async function readJson(file: string, label: string, avisos: string[]): Promise<unknown> {
  let info
  try {
    info = await lstat(file)
  } catch {
    return undefined
  }
  if (info.isSymbolicLink()) {
    avisos.push(`Link simbólico pulado: ${label}`)
    return undefined
  }
  if (!info.isFile()) return undefined
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch {
    avisos.push(`${label} não pôde ser lido e ficou fora do backup.`)
    return undefined
  }
}

/** Como o servidor é chamado: o programa e os argumentos (nunca o `env`, que é onde ficam as senhas). */
function mcpCommand(server: unknown): string {
  if (!isRecord(server)) return ''
  if (typeof server.command === 'string') {
    const args = Array.isArray(server.args) ? server.args.filter((arg): arg is string => typeof arg === 'string') : []
    return [server.command, ...args].join(' ')
  }
  return typeof server.url === 'string' ? server.url : ''
}

function mcpPendencias(servers: Json, origem: string): BackupPendencia[] {
  return sorted(servers).map((nome) => ({
    id: `mcp:${origem}:${nome}`,
    tipo: 'mcp',
    nome,
    origem,
    comando: mcpCommand(servers[nome])
  }))
}

/** `extras/mcp.json`: `{ user, projects: { "<pasta>": mcpServers } }`, só o que existir em `~/.claude.json`. */
export async function collectMcp(claudeJson: string, avisos: string[]): Promise<CollectedExtra> {
  const config = await readJson(claudeJson, 'A configuração do Claude (.claude.json)', avisos)
  if (!isRecord(config)) return { data: null, pendencias: [] }
  const out: { user?: Json; projects?: Record<string, Json> } = {}
  const pendencias: BackupPendencia[] = []
  if (filled(config.mcpServers)) {
    out.user = config.mcpServers
    pendencias.push(...mcpPendencias(config.mcpServers, 'user'))
  }
  if (isRecord(config.projects)) {
    const projects: Record<string, Json> = {}
    for (const path of sorted(config.projects)) {
      const project = config.projects[path]
      if (!isRecord(project) || !filled(project.mcpServers)) continue
      projects[path] = project.mcpServers
      pendencias.push(...mcpPendencias(project.mcpServers, path))
    }
    if (Object.keys(projects).length) out.projects = projects
  }
  if (!out.user && !out.projects) return { data: null, pendencias: [] }
  return { data: Buffer.from(`${stableJson(out)}\n`, 'utf8'), pendencias }
}

/** De onde o marketplace vem (repositório, endereço ou pasta), para o usuário reconhecer. */
function marketplaceOrigin(marketplaces: unknown, name: string): string {
  const source = isRecord(marketplaces) && isRecord(marketplaces[name]) ? (marketplaces[name] as Json).source : undefined
  if (isRecord(source)) {
    for (const field of ['repo', 'url', 'path']) if (typeof source[field] === 'string' && source[field]) return source[field] as string
  }
  return name
}

/**
 * `extras/plugins.json`: `{ installed, marketplaces, enabled }` — o conteúdo de
 * `plugins/installed_plugins.json`, de `plugins/known_marketplaces.json` e o
 * `enabledPlugins` de `settings.json`, só o que existir em `~/.claude`.
 */
export async function collectPlugins(claudeHome: string, avisos: string[]): Promise<CollectedExtra> {
  const installed = await readJson(join(claudeHome, 'plugins', 'installed_plugins.json'), 'A lista de plugins instalados', avisos)
  const marketplaces = await readJson(join(claudeHome, 'plugins', 'known_marketplaces.json'), 'A lista de marketplaces de plugins', avisos)
  const settings = await readJson(join(claudeHome, 'settings.json'), 'As configurações do Claude (settings.json)', avisos)
  const enabled = isRecord(settings) ? settings.enabledPlugins : undefined
  const out: Json = {}
  if (installed !== undefined) out.installed = installed
  if (marketplaces !== undefined) out.marketplaces = marketplaces
  if (isRecord(enabled)) out.enabled = enabled
  if (!Object.keys(out).length) return { data: null, pendencias: [] }
  const pendencias: BackupPendencia[] = []
  // Cada plugin instalado é uma chave `nome@marketplace`.
  const plugins = isRecord(installed) && isRecord(installed.plugins) ? installed.plugins : {}
  for (const id of sorted(plugins)) {
    const at = id.lastIndexOf('@')
    const marketplace = at > 0 ? id.slice(at + 1) : ''
    pendencias.push({
      id: `plugin:${id}`,
      tipo: 'plugin',
      nome: at > 0 ? id.slice(0, at) : id,
      origem: marketplace ? marketplaceOrigin(marketplaces, marketplace) : '',
      comando: `claude plugin install ${id}`
    })
  }
  return { data: Buffer.from(`${stableJson(out)}\n`, 'utf8'), pendencias }
}
