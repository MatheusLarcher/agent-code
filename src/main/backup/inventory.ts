/**
 * A tabela única do backup: tudo o que o app grava — pasta, arquivo, tabela do
 * banco e chave de configuração — está classificado aqui como DADO (e de qual
 * grupo) ou como algo que fica FORA do backup (e por quê).
 *
 * O gerador e a restauração só olham para este arquivo: mudar uma pasta de lugar
 * muda uma linha aqui, não o formato do backup. O teste ao lado
 * (inventory.test.ts) varre o código-fonte e falha quando aparece tabela, chave
 * ou pasta nova sem classificação.
 */

/** Os três grupos que o usuário marca ao restaurar. */
export type BackupGroup = 'conversas' | 'memorias-cofre' | 'extras'

/** Os dois arquivos de cada backup. */
export type BackupArchive = 'conversas' | 'restante'

export const BACKUP_GROUPS: readonly BackupGroup[] = ['conversas', 'memorias-cofre', 'extras']
export const BACKUP_ARCHIVES: readonly BackupArchive[] = ['conversas', 'restante']

/** Em qual arquivo cada grupo viaja: o das conversas é o grande, o resto vai junto. */
export const GROUP_ARCHIVE: Record<BackupGroup, BackupArchive> = {
  conversas: 'conversas',
  'memorias-cofre': 'restante',
  extras: 'restante'
}

export const GROUP_LABEL: Record<BackupGroup, string> = {
  conversas: 'Conversas',
  'memorias-cofre': 'Memórias e cofre',
  extras: 'Skills, ferramentas e MCP'
}

/** Por que algo não entra no backup. */
export type ExclusionReason =
  /** Baixado ou recalculado sozinho (modelos, navegador, vetores, caches do Electron). */
  | 'cache'
  /** Projeção de um dado que já entra por outro caminho. */
  | 'derivado'
  | 'log'
  /** Estado desta instalação: outra máquina tem o seu. */
  | 'instalacao'
  /** Só existe para migrar versões antigas. */
  | 'legado'
  /** Cifrado ou preso a esta máquina; não abre em outra. */
  | 'nao-portavel'
  /** O usuário decidiu que não entra (pareamento do celular, pastas de sandbox). */
  | 'decisao'
  | 'temporario'

export type Classification =
  | { kind: 'dado'; group: BackupGroup; item: BackupItemType }
  /** Entra no backup, mas por outro caminho (dump do banco, exportação por chave). */
  | { kind: 'via'; via: 'banco' | 'chaves' | 'raiz' }
  | { kind: 'fora'; reason: ExclusionReason }

/** Os tipos de item do manifesto: cada um tem um restaurador próprio. */
export type BackupItemType =
  | 'banco'
  | 'anexos'
  | 'planos'
  | 'po-chat'
  | 'scrum-chat'
  | 'icones-projeto'
  | 'chaves'
  | 'memorias'
  | 'cofre'
  | 'login-claude'
  | 'skills'
  | 'mcp'
  | 'plugins'

/** Em qual arquivo e grupo cada tipo de item do manifesto fica. */
export const ITEM_GROUP: Record<BackupItemType, BackupGroup | 'por-chave'> = {
  banco: 'por-chave',
  chaves: 'por-chave',
  anexos: 'conversas',
  planos: 'conversas',
  'po-chat': 'conversas',
  'scrum-chat': 'conversas',
  'icones-projeto': 'conversas',
  memorias: 'memorias-cofre',
  cofre: 'memorias-cofre',
  'login-claude': 'memorias-cofre',
  skills: 'extras',
  mcp: 'extras',
  plugins: 'extras'
}

// ---- Pastas e arquivos ------------------------------------------------------

/**
 * As raízes onde o app grava:
 * - `dados`: a pasta de dados (`getCacheInfo().dir`);
 * - `local`: `<userData>/agent-code-local` (`getCacheInfo().localDir`);
 * - `userData`: a pasta do Electron (`app.getPath('userData')`);
 * - `maquina`: `machineLocalDir()` (onde o banco embutido mora);
 * - `ponteiro`: `~/.agent-code` (só o ponteiro da pasta de dados e as chaves do APK).
 */
export type DataRoot = 'dados' | 'local' | 'userData' | 'maquina' | 'ponteiro'

export const DATA_ROOTS: readonly DataRoot[] = ['dados', 'local', 'userData', 'maquina', 'ponteiro']

export interface PathEntry {
  root: DataRoot
  /** Nome do item no primeiro nível da raiz; `*` no fim casa por prefixo. */
  name: string
  cls: Classification
  note: string
}

const dado = (group: BackupGroup, item: BackupItemType): Classification => ({ kind: 'dado', group, item })
const fora = (reason: ExclusionReason): Classification => ({ kind: 'fora', reason })
const via = (v: 'banco' | 'chaves' | 'raiz'): Classification => ({ kind: 'via', via: v })

export const PATH_INVENTORY: readonly PathEntry[] = [
  // Pasta de dados
  { root: 'dados', name: 'memories', cls: dado('memorias-cofre', 'memorias'), note: 'Memórias (.md), o índice e o diário da projeção' },
  { root: 'dados', name: 'vault', cls: dado('memorias-cofre', 'cofre'), note: 'Cofre de chaves; a chave selada deste PC (frase.local) fica de fora' },
  { root: 'dados', name: 'skills', cls: dado('extras', 'skills'), note: 'Só as skills do usuário: fora dos manifestos bundled e seeded' },
  { root: 'dados', name: 'planning', cls: dado('conversas', 'planos'), note: 'Planos da Tela de Planejamento' },
  { root: 'dados', name: 'native', cls: fora('derivado'), note: 'Atalho para skills/, recriado na abertura' },
  { root: 'dados', name: 'backups', cls: fora('legado'), note: 'Backups antigos do banco (.dump); continuam restauráveis na tela' },
  { root: 'dados', name: 'dados', cls: via('raiz'), note: 'Nunca existe aqui; guarda contra a pasta local fixa aninhada' },
  { root: 'dados', name: '.agent-code-migration.json', cls: fora('legado'), note: 'Marcador da migração do SQLite' },
  { root: 'dados', name: '.agent-code-transicao.json', cls: fora('instalacao'), note: 'Marcador da cópia da pasta antiga para a local' },
  { root: 'dados', name: 'agent-code.db*', cls: fora('legado'), note: 'SQLite antigo, antes de ir para a pasta local' },
  { root: 'dados', name: 'data', cls: fora('legado'), note: 'Conversas antigas por projeto (SQLite)' },
  { root: 'dados', name: 'cli-config-sem-login', cls: fora('derivado'), note: 'Sobra movida para a pasta local' },
  { root: 'dados', name: 'memorias-longo-praso', cls: fora('derivado'), note: 'Sobra movida para a pasta local' },
  { root: 'dados', name: 'migration-manifests', cls: fora('legado'), note: 'Sobra movida para a pasta local' },
  { root: 'dados', name: 'tmp-audio', cls: fora('temporario'), note: 'Áudio temporário' },
  { root: 'dados', name: 'auth-debug.log', cls: fora('log'), note: 'Log de login' },

  // <userData>/agent-code-local
  { root: 'local', name: 'claude-accounts', cls: dado('memorias-cofre', 'login-claude'), note: 'Login das contas Claude extras (só .credentials.json e .claude.json)' },
  { root: 'local', name: 'agent-code.db*', cls: fora('legado'), note: 'SQLite legado' },
  { root: 'local', name: 'data', cls: fora('legado'), note: 'Conversas antigas por projeto (SQLite)' },
  { root: 'local', name: '.agent-code-migration.json', cls: fora('legado'), note: 'Marcador da migração do SQLite' },
  { root: 'local', name: 'migration-manifests', cls: fora('legado'), note: 'Cópias de antes de cada troca de banco' },
  { root: 'local', name: 'sandbox', cls: fora('decisao'), note: 'Pastas de trabalho das conversas sandbox; o texto entra pelo banco' },
  { root: 'local', name: 'modelos', cls: fora('cache'), note: 'Modelos baixados' },
  { root: 'local', name: 'voice-models', cls: fora('cache'), note: 'Modelos de voz' },
  { root: 'local', name: 'vetores-escolha', cls: fora('cache'), note: 'Vetores recalculados' },
  { root: 'local', name: 'memorias-longo-praso', cls: fora('derivado'), note: 'Exportação das conversas em parquet' },
  { root: 'local', name: 'cli-config-sem-login', cls: fora('derivado'), note: 'Config do CLI sem login, recriada' },
  { root: 'local', name: 'decisoes', cls: fora('log'), note: 'Registro de decisões dos assistentes' },
  { root: 'local', name: 'skillado', cls: fora('log'), note: 'Registro de uso de skills' },
  { root: 'local', name: 'central', cls: fora('log'), note: 'Correções da Central (calibração)' },
  { root: 'local', name: 'monitor-memorias.jsonl', cls: fora('log'), note: 'Monitor de memórias' },
  { root: 'local', name: 'memoria-uso.jsonl', cls: fora('log'), note: 'Uso de memórias' },
  { root: 'local', name: 'logs', cls: fora('log'), note: 'Logs' },

  // userData (pasta do Electron)
  { root: 'userData', name: 'agent-code-local', cls: via('raiz'), note: 'Classificada pela raiz "local"' },
  { root: 'userData', name: 'attachments', cls: dado('conversas', 'anexos'), note: 'Anexos das conversas (fora do banco)' },
  { root: 'userData', name: 'po-chat', cls: dado('conversas', 'po-chat'), note: 'Conversas com o PO' },
  { root: 'userData', name: 'scrum-chat.jsonl', cls: dado('conversas', 'scrum-chat'), note: 'Conversa com o Scrum Master' },
  { root: 'userData', name: 'project-icons', cls: dado('conversas', 'icones-projeto'), note: 'Ícones escolhidos para os projetos' },
  { root: 'userData', name: 'browser-profiles', cls: fora('nao-portavel'), note: 'Sessões do navegador do agente: cookies cifrados pelo sistema' },
  { root: 'userData', name: 'remote-pairing.json', cls: fora('decisao'), note: 'Pareamento do celular: refeito depois de restaurar' },
  { root: 'userData', name: 'storage-bootstrap.json', cls: fora('instalacao'), note: 'Qual banco esta instalação usa e a senha dele' },
  { root: 'userData', name: 'trabalhos-fundo.json', cls: fora('instalacao'), note: 'Trabalhos em segundo plano desta máquina' },
  { root: 'userData', name: 'handoff-project-queue.json', cls: fora('instalacao'), note: 'Fila de envios desta máquina' },
  { root: 'userData', name: 'restart-guard.json', cls: fora('instalacao'), note: 'Guarda de reinício' },
  { root: 'userData', name: 'gpu-modo.json', cls: fora('instalacao'), note: 'Modo de vídeo desta máquina' },
  { root: 'userData', name: 'backup-estado.json', cls: fora('instalacao'), note: 'Estado da rotina de backup desta máquina' },
  { root: 'userData', name: 'servico', cls: fora('instalacao'), note: 'Modo serviço desta máquina: liga de novo depois de restaurar' },
  { root: 'userData', name: 'po', cls: fora('cache'), note: 'Cache da revisão do PO' },
  { root: 'userData', name: 'bibliotecario', cls: fora('cache'), note: 'Árvore e vetores do Bibliotecário' },
  { root: 'userData', name: 'chrome-extension', cls: fora('derivado'), note: 'Extensão do Chrome copiada do instalador' },
  { root: 'userData', name: 'linux-control', cls: fora('derivado'), note: 'Auxiliar de controle copiado do instalador' },
  { root: 'userData', name: 'settings.json', cls: fora('legado'), note: 'Configuração antiga, já migrada' },
  { root: 'userData', name: 'logs', cls: fora('log'), note: 'Logs' },
  { root: 'userData', name: 'po-decisions.log', cls: fora('log'), note: 'Log do PO' },
  { root: 'userData', name: 'scrum-decisions.log', cls: fora('log'), note: 'Log do Scrum Master' },
  { root: 'userData', name: 'postgres-pool-diagnostics.log', cls: fora('log'), note: 'Diagnóstico do banco' },
  ...[
    '.updaterId', 'Cache', 'Code Cache', 'Crashpad', 'DIPS*', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Dictionaries',
    'GPUCache', 'Local State', 'Local Storage', 'Network', 'Network Persistent State', 'Persistent State', 'Partitions',
    'Preferences', 'Session Storage', 'Shared Dictionary', 'SharedStorage*', 'Singleton*', 'Trust Tokens*', 'blob_storage',
    'Cookies*', 'IndexedDB', 'Service Worker', 'WebStorage', 'VideoDecodeStats', 'shared_proto_db', 'databases', 'lockfile',
    'component_crx_cache', 'extensions_crx_cache', 'TransportSecurity', 'Shared Storage*', 'File System', 'GrShaderCache',
    'ShaderCache', 'DawnCache', 'Web Storage', 'sentry'
  ].map((name): PathEntry => ({ root: 'userData', name, cls: fora('cache'), note: 'Arquivos internos do Electron/Chromium' })),

  // machineLocalDir()
  { root: 'maquina', name: 'pgdata', cls: via('banco'), note: 'O banco embutido: entra pelo dump, por grupo de tabelas' },
  { root: 'maquina', name: 'config.db*', cls: via('chaves'), note: 'Configurações desta máquina: entram por chave' },
  { root: 'maquina', name: 'dados', cls: via('raiz'), note: 'A pasta de dados fixa (classificada pela raiz "dados")' },
  { root: 'maquina', name: 'postgres.log', cls: fora('log'), note: 'Log do banco embutido' },
  { root: 'maquina', name: 'ms-playwright', cls: fora('cache'), note: 'Navegador do agente, baixado de novo' },
  { root: 'maquina', name: 'fila', cls: fora('instalacao'), note: 'Diário da fila de gravação desta máquina' },
  { root: 'maquina', name: 'backups-tmp', cls: fora('temporario'), note: 'Onde o backup é montado antes de ir para o destino' },
  { root: 'maquina', name: 'restauracao-tmp', cls: fora('temporario'), note: 'Onde um backup é aberto antes de restaurar' },
  { root: 'maquina', name: 'backups-antes-da-restauracao', cls: fora('instalacao'), note: 'Backup do estado de antes de uma restauração (os 3 últimos)' },

  // ~/.agent-code
  { root: 'ponteiro', name: 'location.json', cls: fora('instalacao'), note: 'Ponteiro da pasta de dados antiga' },
  { root: 'ponteiro', name: 'keys', cls: fora('nao-portavel'), note: 'Chave de assinatura do APK: guarde uma cópia por fora' }
]

/** A classificação de um item do primeiro nível de uma raiz; `null` = ninguém classificou. */
export function classifyPath(root: DataRoot, name: string): PathEntry | null {
  for (const entry of PATH_INVENTORY) {
    if (entry.root !== root) continue
    if (entry.name.endsWith('*') ? name.startsWith(entry.name.slice(0, -1)) : entry.name === name) return entry
  }
  return null
}

/** Dos nomes encontrados numa raiz, os que não estão na tabela (vão para o log do backup). */
export function unclassifiedNames(root: DataRoot, names: readonly string[]): string[] {
  return names.filter((name) => classifyPath(root, name) === null)
}

/** Os itens de arquivo de um grupo, com a raiz e o nome de onde saem. */
export function pathsOfGroup(group: BackupGroup): PathEntry[] {
  return PATH_INVENTORY.filter((entry) => entry.cls.kind === 'dado' && entry.cls.group === group)
}

// ---- Tabelas do banco -------------------------------------------------------

export type TableClass =
  | { kind: 'dado'; group: BackupGroup }
  /** Exportada chave a chave (KEY_INVENTORY), nunca como tabela. */
  | { kind: 'via-chaves' }
  | { kind: 'fora'; reason: ExclusionReason }

const tabela = (group: BackupGroup): TableClass => ({ kind: 'dado', group })
const tabelaFora = (reason: ExclusionReason): TableClass => ({ kind: 'fora', reason })

/**
 * Toda tabela do PostgreSQL, na ordem em que os dados entram (pais antes dos
 * filhos, por causa das chaves estrangeiras). A restauração apaga na ordem
 * inversa.
 */
export const TABLE_INVENTORY: Readonly<Record<string, TableClass>> = {
  // Conversas
  projects: tabela('conversas'),
  project_devices: tabela('conversas'),
  conversations: tabela('conversas'),
  conversation_device_state: tabela('conversas'),
  sdk_sessions: tabela('conversas'),
  sdk_session_summaries: tabela('conversas'),
  sdk_session_entries: tabela('conversas'),
  board_items: tabela('conversas'),
  board_item_events: tabela('conversas'),
  board_item_prints: tabela('conversas'),
  tasks: tabela('conversas'),
  task_steps: tabela('conversas'),
  task_deliverables: tabela('conversas'),
  task_events: tabela('conversas'),
  task_board_links: tabela('conversas'),
  task_project_identity: tabela('conversas'),
  handoff_envios: tabela('conversas'),
  handoff_entregas: tabela('conversas'),
  llm_calls: tabela('conversas'),
  llm_usage_totals: tabela('conversas'),
  context_blob: tabela('conversas'),
  context_turn: tabela('conversas'),
  conversation_turn_time: tabela('conversas'),
  tarefas: tabela('conversas'),
  tarefa_rodadas: tabela('conversas'),
  // Memórias e cofre
  memory_entries: tabela('memorias-cofre'),
  memory_proposals: tabela('memorias-cofre'),
  // Configurações: por chave
  device_kv: { kind: 'via-chaves' },
  global_kv: { kind: 'via-chaves' },
  // Estado desta instalação
  installations: tabelaFora('instalacao'),
  conversation_leases: tabelaFora('instalacao'),
  agent_input_queue: tabelaFora('instalacao'),
  conversation_outbox: tabelaFora('instalacao'),
  change_log: tabelaFora('instalacao'),
  installation_change_cursors: tabelaFora('instalacao'),
  migration_runs: tabelaFora('instalacao'),
  migration_items: tabelaFora('instalacao'),
  schema_migrations: tabelaFora('instalacao'),
  agent_code_sync_tombstones: tabelaFora('instalacao')
}

/** As tabelas de um grupo, na ordem de carga (pais antes dos filhos). */
export function tablesOfGroup(group: BackupGroup): string[] {
  return Object.entries(TABLE_INVENTORY)
    .filter(([, cls]) => cls.kind === 'dado' && cls.group === group)
    .map(([name]) => name)
}

/** As tabelas de um arquivo de backup (um arquivo pode levar mais de um grupo). */
export function tablesOfArchive(archive: BackupArchive): string[] {
  return BACKUP_GROUPS.filter((group) => GROUP_ARCHIVE[group] === archive).flatMap(tablesOfGroup)
}

/**
 * Tabelas de apoio: vão com dados no dump dos DOIS arquivos, mesmo sendo estado
 * desta instalação. As tabelas dos grupos têm chave estrangeira para
 * `installations`, e `schema_migrations` diz em que versão do esquema o dump foi
 * feito — sem elas o dump de um arquivo não carrega sozinho.
 */
export const DUMP_SUPPORT_TABLES: readonly string[] = ['installations', 'schema_migrations']

/**
 * `CREATE TABLE` que aparece no código mas não é do PostgreSQL: SQLite local
 * (config.db), SQLite legado e as tabelas versionadas dele. O teste precisa
 * saber que estas não são tabelas esquecidas.
 */
export const NON_POSTGRES_TABLES: readonly string[] = [
  'kv',
  'meta',
  'sentinel',
  'persistent_kv_v',
  'conversations_v',
  'sdk_sessions_v',
  'sdk_session_entries_v',
  'sdk_session_summaries_v',
  'board_item_events_v'
]

export function classifyTable(name: string): TableClass | null {
  return Object.hasOwn(TABLE_INVENTORY, name) ? TABLE_INVENTORY[name] : null
}
