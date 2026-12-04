// @vitest-environment node
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { collectArchive, unclassifiedInRoots, type BackupSources } from './collect'
import { collectMcp, collectPlugins } from './collectExtras'
import { collectLogin, collectUserSkills, walkTree } from './collectFiles'
import { collectKeys, type SecretCodec } from './collectKeys'

/** Tudo aqui é fictício e mora numa pasta temporária: nenhum dado do usuário é lido. */

let root = ''
let sources: BackupSources

async function put(rel: string, text = 'conteúdo de exemplo'): Promise<string> {
  const file = join(root, rel)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, text)
  return file
}

const zips = (found: Array<{ zip: string }>): string[] => found.map((file) => file.zip).sort()
const b64 = (clear: string): string => Buffer.from(clear, 'utf8').toString('base64')

/** Faz de conta que é o safeStorage: abre base64; o que começa com "ILEGIVEL" não abre. */
const secrets: SecretCodec = {
  decrypt: (cipher) => (cipher.startsWith('ILEGIVEL') ? null : Buffer.from(cipher, 'base64').toString('utf8'))
}

const reader = (stored: Record<string, string>): { read(key: string): Promise<string | null>; asked: string[] } => {
  const asked: string[] = []
  return {
    asked,
    read: async (key) => {
      asked.push(key)
      return stored[key] ?? null
    }
  }
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'backup-coleta-'))
  sources = {
    roots: {
      dados: join(root, 'dados'),
      local: join(root, 'local'),
      userData: join(root, 'userData'),
      maquina: join(root, 'maquina'),
      ponteiro: join(root, 'ponteiro')
    },
    claudeHome: join(root, 'claude-home'),
    claudeJson: join(root, 'claude.json')
  }
  // Conversas
  await put('dados/planning/p1/plano.md')
  await put('userData/attachments/c1/foto.png')
  await put('userData/attachments/c1/sub/nota.txt')
  await put('userData/po-chat/projeto-a.jsonl')
  await put('userData/scrum-chat.jsonl')
  await put('userData/project-icons/a.png')
  // Memórias e cofre
  await put('dados/memories/MEMORY.md')
  await put('dados/memories/user/perfil.md')
  await put('dados/vault/secret-vault.json', '{"cofre":"fictício"}')
  await put('dados/vault/frase.local', 'chave selada deste computador')
  await put('dados/vault/secret-vault.json.tmp', 'pela metade')
  // Login
  await put('claude-home/.credentials.json', '{"token":"ficticio-padrao"}')
  await put('local/claude-accounts/conta-1/.credentials.json', '{"token":"ficticio-1"}')
  await put('local/claude-accounts/conta-1/.claude.json', '{}')
  await put('local/claude-accounts/conta-1/projects/historico.jsonl')
  await put('local/claude-accounts/conta-2/.claude.json', '{}')
  // Skills
  await put('dados/skills/minha-skill/SKILL.md')
  await put('dados/skills/minha-skill/scripts/rodar.sh')
  await put('dados/skills/do-app/SKILL.md')
  await put('dados/skills/semeada/SKILL.md')
  await put('dados/skills/pela-metade.agent-code-new/SKILL.md')
  await put('dados/skills/.agent-code-bundled.json', JSON.stringify({ skills: ['do-app'] }))
  await put('dados/skills/.agent-code-seeded.json', JSON.stringify({ skills: ['semeada'] }))
  // MCP e plugins
  await put(
    'claude.json',
    JSON.stringify({
      oauthAccount: { emailAddress: 'pessoa@exemplo.invalid' },
      mcpServers: {
        remoto: { type: 'http', url: 'https://exemplo.invalid/mcp' },
        banco: { command: 'npx', args: ['-y', 'servidor-ficticio'], env: { TOKEN: 'segredo-ficticio' } }
      },
      projects: {
        '/home/exemplo/proj': { mcpServers: { local: { command: 'node', args: ['srv.js'] } }, historico: ['x'] },
        '/home/exemplo/vazio': { mcpServers: {} }
      }
    })
  )
  await put(
    'claude-home/plugins/installed_plugins.json',
    JSON.stringify({ version: 2, plugins: { solto: [], 'formatador@loja-exemplo': [{ version: '1.0.0' }] } })
  )
  await put('claude-home/plugins/known_marketplaces.json', JSON.stringify({ 'loja-exemplo': { source: { source: 'github', repo: 'exemplo/loja' } } }))
  await put('claude-home/settings.json', JSON.stringify({ enabledPlugins: { 'formatador@loja-exemplo': true }, tema: 'escuro' }))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('chaves de configuração do backup', () => {
  it('segredo cifrado pelo sistema vai decifrado e marcado; o resto vai como está, em ordem alfabética', async () => {
    const kv = reader({
      'config.voice.voice': '"voz-de-exemplo"',
      'config.ollama.apiKey': JSON.stringify({ safeStorage: b64('"chave-ficticia-123"') }),
      'config.kimi.apiKey': '""',
      codexAuth: JSON.stringify({ enc: b64('{"tokens":"ficticio"}') }),
      'agentcode.ui.v1': '{"tema":"escuro"}'
    })
    const keys = await collectKeys('memorias-cofre', kv.read, secrets)
    const parsed = JSON.parse(keys.data.toString('utf8')) as Record<string, unknown>
    expect(parsed).toEqual({
      'agentcode.ui.v1': { value: '{"tema":"escuro"}' },
      codexAuth: { value: '{"tokens":"ficticio"}', secret: true },
      // Campo sensível guardado em claro (vazio): não vira segredo.
      'config.kimi.apiKey': { value: '""' },
      'config.ollama.apiKey': { value: '"chave-ficticia-123"', secret: true },
      'config.voice.voice': { value: '"voz-de-exemplo"' }
    })
    expect(Object.keys(parsed)).toEqual([...Object.keys(parsed)].sort())
    expect(keys.count).toBe(5)
    expect(keys.avisos).toEqual([])
    expect(keys.data.toString('utf8').endsWith('\n')).toBe(true)
  })

  it('o pareamento do celular e os tokens desta instalação nunca são nem lidos', async () => {
    const kv = reader({
      'config.remoteToken': '"token-do-celular"',
      'config.remoteEnabled': 'true',
      'config.chromeBridgeToken': '"token-da-extensao"',
      'agentcode.claude-account-credentials.v1': '{"enc":"x"}'
    })
    for (const group of ['conversas', 'memorias-cofre', 'extras'] as const) {
      const keys = await collectKeys(group, kv.read, secrets)
      expect(keys.data.toString('utf8').trim()).toBe('{}')
    }
    for (const key of ['config.remoteToken', 'config.remoteEnabled', 'config.chromeBridgeToken', 'agentcode.claude-account-credentials.v1']) {
      expect(kv.asked, key).not.toContain(key)
    }
    expect(kv.asked).toContain('agentcode.po-authorizations.v1')
    expect(kv.asked).toContain('config.skillCatalog.tiered')
  })

  it('segredo que não abre fica de fora, com aviso que traz o nome e nunca o valor', async () => {
    const naoJson = b64('texto solto que não é JSON')
    const kv = reader({
      'config.ollama.apiKey': JSON.stringify({ safeStorage: 'ILEGIVEL-cifra-de-outro-computador' }),
      'config.deepseek.apiKey': JSON.stringify({ safeStorage: naoJson }),
      codexAuth: '{"formato":"antigo"}'
    })
    const keys = await collectKeys('memorias-cofre', kv.read, secrets)
    expect(JSON.parse(keys.data.toString('utf8'))).toEqual({})
    expect(keys.avisos).toEqual([
      'A chave "config.ollama.apiKey" não pôde ser aberta neste computador e ficou fora do backup.',
      'A chave "config.deepseek.apiKey" não pôde ser aberta neste computador e ficou fora do backup.',
      'A chave "codexAuth" está num formato que este app não reconhece e ficou fora do backup.'
    ])
    const tudo = keys.avisos.join('\n') + keys.data.toString('utf8')
    for (const valor of ['ILEGIVEL', naoJson, 'texto solto', 'antigo']) expect(tudo).not.toContain(valor)
  })

  it('decifrador que estoura conta como segredo que não abre', async () => {
    const kv = reader({ 'config.typesafe.apiKey': JSON.stringify({ safeStorage: b64('"x"') }) })
    const keys = await collectKeys('memorias-cofre', kv.read, {
      decrypt: () => {
        throw new Error('sem chaveiro')
      }
    })
    expect(keys.count).toBe(0)
    expect(keys.avisos).toHaveLength(1)
  })
})

describe('arquivos de cada item', () => {
  it('conversas: anexos, planos, PO, Scrum e ícones — nada do outro arquivo', async () => {
    const collected = await collectArchive('conversas', sources)
    expect(zips(collected.files)).toEqual([
      'anexos/c1/foto.png',
      'anexos/c1/sub/nota.txt',
      'icones-projeto/a.png',
      'planos/p1/plano.md',
      'po-chat/projeto-a.jsonl',
      'scrum-chat.jsonl'
    ])
    expect(new Set(collected.files.map((file) => file.group))).toEqual(new Set(['conversas']))
    expect(collected.files.find((file) => file.zip === 'scrum-chat.jsonl')?.type).toBe('scrum-chat')
    expect(collected.buffers).toEqual([])
    expect(collected.pendencias).toEqual([])
    expect(collected.avisos).toEqual([])
  })

  it('restante: memórias inteiras, só o cofre, o login e as skills do usuário', async () => {
    const collected = await collectArchive('restante', sources)
    expect(zips(collected.files)).toEqual([
      'cofre/secret-vault.json',
      'extras/skills/minha-skill/SKILL.md',
      'extras/skills/minha-skill/scripts/rodar.sh',
      'login-claude/contas/conta-1/.claude.json',
      'login-claude/contas/conta-1/.credentials.json',
      'login-claude/contas/conta-2/.claude.json',
      'login-claude/padrao/.credentials.json',
      'memorias/MEMORY.md',
      'memorias/user/perfil.md'
    ])
    // A chave selada deste computador e o arquivo pela metade nunca saem daqui.
    expect(collected.files.some((file) => /frase\.local|\.tmp$/.test(file.abs))).toBe(false)
    expect(collected.files.find((file) => file.zip.startsWith('extras/skills/'))).toMatchObject({ type: 'skills', group: 'extras' })
    expect(collected.files.find((file) => file.zip.startsWith('login-claude/'))).toMatchObject({ type: 'login-claude', group: 'memorias-cofre' })
    expect(collected.buffers.map((buffer) => [buffer.type, buffer.group, buffer.zip])).toEqual([
      ['mcp', 'extras', 'extras/mcp.json'],
      ['plugins', 'extras', 'extras/plugins.json']
    ])
    expect(collected.pendencias.map((pendencia) => pendencia.id)).toEqual([
      'mcp:user:banco',
      'mcp:user:remoto',
      'mcp:/home/exemplo/proj:local',
      'plugin:formatador@loja-exemplo',
      'plugin:solto'
    ])
    expect(collected.avisos).toEqual([])
  })

  it('o que não existe simplesmente não entra', async () => {
    const empty = join(root, 'nada')
    const nothing: BackupSources = {
      roots: { dados: empty, local: empty, userData: empty, maquina: empty, ponteiro: empty },
      claudeHome: join(empty, 'claude'),
      claudeJson: join(empty, 'claude.json')
    }
    for (const archive of ['conversas', 'restante'] as const) {
      expect(await collectArchive(archive, nothing)).toEqual({ files: [], buffers: [], pendencias: [], avisos: [] })
    }
    expect(await unclassifiedInRoots(nothing.roots)).toEqual([])
  })

  it('skills: as que o app instala sozinho (bundled e seeded) e a instalação pela metade ficam de fora', async () => {
    const avisos: string[] = []
    const found = await collectUserSkills(sources.roots.dados + '/skills', avisos)
    expect(zips(found)).toEqual(['extras/skills/minha-skill/SKILL.md', 'extras/skills/minha-skill/scripts/rodar.sh'])
    expect(avisos).toEqual([])
  })

  it('login: só os dois arquivos de cada conta, nunca o resto da pasta', async () => {
    const found = await collectLogin(sources.claudeHome, join(sources.roots.local, 'claude-accounts'), [])
    expect(found.map((file) => file.zip)).not.toContain('login-claude/contas/conta-1/projects/historico.jsonl')
    expect(found).toHaveLength(4)
  })

  it.skipIf(process.platform === 'win32')('link simbólico é pulado com aviso — pasta, arquivo e a própria raiz', async () => {
    const fora = await put('fora-do-app/segredo.txt', 'não é do app')
    const tree = join(root, 'com-links')
    await put('com-links/normal.txt')
    await symlink(fora, join(tree, 'atalho.txt'))
    await symlink(dirname(fora), join(tree, 'pasta-atalho'))
    const avisos: string[] = []
    expect(zips(await walkTree(tree, 'anexos', avisos))).toEqual(['anexos/normal.txt'])
    expect(avisos.sort()).toEqual(['Link simbólico pulado: anexos/atalho.txt', 'Link simbólico pulado: anexos/pasta-atalho'])

    const raiz = join(root, 'raiz-atalho')
    await symlink(dirname(fora), raiz)
    const avisosRaiz: string[] = []
    expect(await walkTree(raiz, 'planos', avisosRaiz)).toEqual([])
    expect(avisosRaiz).toEqual(['Link simbólico pulado: planos'])

    const contas = join(root, 'contas-com-link')
    await mkdir(join(contas, 'conta-x'), { recursive: true })
    await symlink(fora, join(contas, 'conta-x', '.credentials.json'))
    const avisosLogin: string[] = []
    expect(await collectLogin(join(root, 'sem-claude'), contas, avisosLogin)).toEqual([])
    expect(avisosLogin).toEqual(['Link simbólico pulado: login-claude/contas/conta-x/.credentials.json'])
  })
})

describe('MCP e plugins', () => {
  it('mcp.json leva os servidores do usuário e de cada projeto; a pendência nunca leva o env', async () => {
    const avisos: string[] = []
    const mcp = await collectMcp(sources.claudeJson, avisos)
    expect(JSON.parse(mcp.data!.toString('utf8'))).toEqual({
      user: {
        banco: { command: 'npx', args: ['-y', 'servidor-ficticio'], env: { TOKEN: 'segredo-ficticio' } },
        remoto: { type: 'http', url: 'https://exemplo.invalid/mcp' }
      },
      projects: { '/home/exemplo/proj': { local: { command: 'node', args: ['srv.js'] } } }
    })
    expect(mcp.pendencias).toEqual([
      { id: 'mcp:user:banco', tipo: 'mcp', nome: 'banco', origem: 'user', comando: 'npx -y servidor-ficticio' },
      { id: 'mcp:user:remoto', tipo: 'mcp', nome: 'remoto', origem: 'user', comando: 'https://exemplo.invalid/mcp' },
      { id: 'mcp:/home/exemplo/proj:local', tipo: 'mcp', nome: 'local', origem: '/home/exemplo/proj', comando: 'node srv.js' }
    ])
    expect(JSON.stringify(mcp.pendencias)).not.toContain('segredo-ficticio')
    // Só os servidores: o resto do .claude.json (conta, histórico) não viaja.
    expect(mcp.data!.toString('utf8')).not.toMatch(/exemplo\.invalid"?\s*}?\s*,?\s*"emailAddress|oauthAccount|historico/)
    expect(avisos).toEqual([])
  })

  it('plugins.json junta instalados, marketplaces e ligados; cada plugin vira pendência com o comando de instalar', async () => {
    const avisos: string[] = []
    const plugins = await collectPlugins(sources.claudeHome, avisos)
    expect(JSON.parse(plugins.data!.toString('utf8'))).toEqual({
      installed: { version: 2, plugins: { 'formatador@loja-exemplo': [{ version: '1.0.0' }], solto: [] } },
      marketplaces: { 'loja-exemplo': { source: { source: 'github', repo: 'exemplo/loja' } } },
      enabled: { 'formatador@loja-exemplo': true }
    })
    expect(plugins.pendencias).toEqual([
      {
        id: 'plugin:formatador@loja-exemplo',
        tipo: 'plugin',
        nome: 'formatador',
        origem: 'exemplo/loja',
        comando: 'claude plugin install formatador@loja-exemplo'
      },
      { id: 'plugin:solto', tipo: 'plugin', nome: 'solto', origem: '', comando: 'claude plugin install solto' }
    ])
    expect(plugins.data!.toString('utf8')).not.toContain('tema')
    expect(avisos).toEqual([])
  })

  it('sem configuração não há arquivo nem pendência; JSON quebrado vira aviso', async () => {
    expect(await collectMcp(join(root, 'nao-existe.json'), [])).toEqual({ data: null, pendencias: [] })
    expect(await collectPlugins(join(root, 'nao-existe'), [])).toEqual({ data: null, pendencias: [] })
    const quebrado = await put('quebrado/claude.json', '{ não é json')
    const avisos: string[] = []
    expect(await collectMcp(quebrado, avisos)).toEqual({ data: null, pendencias: [] })
    expect(avisos).toEqual(['A configuração do Claude (.claude.json) não pôde ser lido e ficou fora do backup.'])
    const semServidor = await put('sem-servidor/claude.json', JSON.stringify({ mcpServers: {}, projects: { '/p': {} } }))
    expect(await collectMcp(semServidor, [])).toEqual({ data: null, pendencias: [] })
  })
})

describe('itens sem classificação', () => {
  it('o que aparece numa raiz e ninguém classificou vira aviso, sem entrar no backup', async () => {
    await put('dados/coisa-nova/x.txt')
    await put('userData/arquivo-estranho.bin')
    try {
      expect(await unclassifiedInRoots(sources.roots)).toEqual([
        'Item sem classificação na pasta "dados", fora do backup: coisa-nova',
        'Item sem classificação na pasta "userData", fora do backup: arquivo-estranho.bin'
      ])
      const all = [...(await collectArchive('conversas', sources)).files, ...(await collectArchive('restante', sources)).files]
      expect(all.some((file) => /coisa-nova|arquivo-estranho/.test(file.abs))).toBe(false)
    } finally {
      await rm(join(root, 'dados/coisa-nova'), { recursive: true, force: true })
      await rm(join(root, 'userData/arquivo-estranho.bin'), { force: true })
    }
  })
})
