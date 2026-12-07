import { closeSync, openSync, rmSync, truncateSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deterministicCommitMessage, GIT_LARGE_BLOCK_BYTES } from '../../shared/git'
import { addedLines, checkFile, isSecretFileName } from './gitBarrier'
import { buildCommitPrompt, redactForModel, sanitizeCommitMessage, suggestCommitMessage } from './gitMessage'
import { cleanCommitMessage, commitFiles, identityArgs, prepareSave } from './gitSave'
import { readGitState } from './gitState'
import { git, initRepo, repoWithRemote, write } from './gitTestRepo'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})
function repo(): string {
  const r = repoWithRemote()
  cleanups.push(r.cleanup)
  return r.dir
}
/** Arquivo esparso: tamanho grande no disco sem gastar espaço. */
function sparse(dir: string, rel: string, bytes: number): void {
  closeSync(openSync(join(dir, rel), 'w'))
  truncateSync(join(dir, rel), bytes)
}
const AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP'

describe('barreira pelo nome', () => {
  it.each([
    ['.env', true], ['config/.env.local', true], ['.env.production', true], ['.env.example', false], ['.env.sample', false],
    ['certs/server.pem', true], ['a.key', true], ['b.p12', true], ['c.pfx', true], ['app.keystore', true], ['release.jks', true],
    ['id_rsa', true], ['id_rsa.pub', true], ['id_ed25519', true], ['credentials.json', true], ['credentials-prod.json', true],
    ['gcp-service-account.json', true], ['src/app.ts', false], ['README.md', false], ['keys.ts', false]
  ])('%s → %s', (path, blocked) => {
    expect(isSecretFileName(path)).toBe(blocked)
  })
})

describe('barreira', () => {
  it('só linhas acrescentadas do diff contam', () => {
    expect(addedLines('+++ b/a\n-velho\n+novo\n context')).toBe('novo')
  })

  it('.env alterado fica travado; o valor nunca sai', async () => {
    const dir = repo()
    write(dir, '.env', `CHAVE=${AWS}\n`)
    write(dir, 'b.txt', 'oi\n')
    const r = await prepareSave(dir)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const env = r.files.find((f) => f.path === '.env')!
    expect(env.blocked).toBe('secret-name')
    expect(JSON.stringify(r)).not.toContain(AWS)
    expect(r.message).toBe('Atualiza 1 arquivo: b.txt')
  })

  it('segredo no conteúdo de arquivo comum: trava e diz só o tipo', async () => {
    const dir = repo()
    write(dir, 'config.ts', `export const k = '${AWS}'\n`)
    const r = await prepareSave(dir)
    if (!r.ok) throw new Error('esperava ok')
    expect(r.files[0]).toMatchObject({ blocked: 'secret-content', secretKind: 'aws-access-key' })
    expect(JSON.stringify(r)).not.toContain(AWS)
  })

  it('segredo que já estava no arquivo (linha não acrescentada) não trava', async () => {
    const dir = repo()
    write(dir, 'old.ts', `const k = '${AWS}'\n`)
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'antigo')
    write(dir, 'old.ts', `const k = '${AWS}'\nconst x = 1\n`)
    const r = await prepareSave(dir)
    if (!r.ok) throw new Error('esperava ok')
    expect(r.files[0]).toMatchObject({ path: 'old.ts', blocked: null })
  })

  it('101 MiB trava; 60 MiB vai marcado com aviso', async () => {
    const dir = repo()
    sparse(dir, 'grande.bin', 101 * 1024 * 1024)
    sparse(dir, 'medio.bin', 60 * 1024 * 1024)
    const r = await prepareSave(dir)
    if (!r.ok) throw new Error('esperava ok')
    const by = Object.fromEntries(r.files.map((f) => [f.path, f]))
    expect(by['grande.bin']).toMatchObject({ blocked: 'too-large' })
    expect(by['grande.bin'].sizeBytes).toBeGreaterThan(GIT_LARGE_BLOCK_BYTES)
    expect(by['medio.bin']).toMatchObject({ blocked: null, large: true })
  })

  it('arquivo apagado não conta tamanho nem conteúdo', async () => {
    const r = await checkFile('/nao/existe', { path: 'x.bin', kind: 'deleted' }, true)
    expect(r).toMatchObject({ blocked: null, large: false, sizeBytes: null })
  })
})

describe('salvar (commit)', () => {
  it('só os marcados; ● zera para eles; sem Co-Authored-By', async () => {
    const dir = repo()
    write(dir, 'a.txt', 'mudou\n')
    write(dir, 'novo.txt', 'n\n')
    write(dir, 'fica.txt', 'f\n')
    git(dir, 'rm', '-q', '--cached', 'a.txt')
    git(dir, 'add', 'a.txt') // índice com coisa por fora não atrapalha
    const r = await commitFiles(dir, ['a.txt', 'novo.txt'], 'Atualiza a\n\nCo-Authored-By: Alguém <x@y.z>')
    expect(r.ok).toBe(true)
    expect(git(dir, 'log', '-1', '--format=%B')).not.toMatch(/co-authored-by/i)
    expect(git(dir, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['a.txt', 'novo.txt'])
    expect(await readGitState(dir)).toMatchObject({ changed: 1, ahead: 1 })
  })

  it('recusa arquivo barrado mesmo que a tela mande', async () => {
    const dir = repo()
    write(dir, '.env', 'A=1\n')
    const r = await commitFiles(dir, ['.env'], 'tenta')
    expect(r.ok).toBe(false)
    expect(git(dir, 'log', '--format=%s')).not.toContain('tenta')
  })

  it('ignora caminho que não está alterado', async () => {
    const dir = repo()
    expect((await commitFiles(dir, ['../fora.txt'], 'x')).ok).toBe(false)
  })

  it('repositório sem commit e sem identidade configurada', async () => {
    const dir = initRepo()
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    write(dir, 'a.txt')
    const run = vi.fn(async (cwd: string, args: string[], opts?: { env?: NodeJS.ProcessEnv }) => {
      const { runGit } = await import('../po/poGit')
      if (args[0] === 'config') throw new Error('sem config')
      return runGit(cwd, args, opts)
    })
    const r = await commitFiles(dir, ['a.txt'], 'primeiro', { run, systemUser: 'maria' })
    expect(r.ok).toBe(true)
    expect(git(dir, 'log', '-1', '--format=%an <%ae>').trim()).toBe('maria <maria@agent-code.local>')
  })

  it('identidade da máquina é respeitada mesmo com GitHub conectado', async () => {
    const run = async (_cwd: string, args: string[]): Promise<string> => (args[2] === 'user.name' ? 'Ana\n' : 'ana@x.y\n')
    expect(await identityArgs('/r', run, 'sistema', { login: 'github-ana', id: 42 })).toEqual([])
  })

  it('sem identidade usa login e e-mail privado do GitHub só neste commit', async () => {
    const run = vi.fn(async () => '')
    expect(await identityArgs('/r', run, 'sistema', { login: 'github-ana', id: 42 })).toEqual([
      '-c', 'user.name=github-ana', '-c', 'user.email=42+github-ana@users.noreply.github.com'
    ])
    expect(run.mock.calls).toHaveLength(2)
  })

  it('preenche só o e-mail ausente sem trocar o nome da máquina', async () => {
    const run = async (_cwd: string, args: string[]): Promise<string> => args[2] === 'user.name' ? 'Ana' : ''
    expect(await identityArgs('/r', run, 'sistema', { login: 'github-ana', id: 42 })).toEqual([
      '-c', 'user.email=42+github-ana@users.noreply.github.com'
    ])
  })

  it('commit com GitHub usa noreply sem gravar config nem passar token ao git', async () => {
    const dir = initRepo()
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    write(dir, 'a.txt')
    const run = vi.fn(async (cwd: string, args: string[], opts?: { env?: NodeJS.ProcessEnv }) => {
      const { runGit } = await import('../po/poGit')
      if (args[0] === 'config') return ''
      return runGit(cwd, args, opts)
    })
    const githubIdentity = async () => ({ login: 'github-ana', id: 42, token: 'gho_secret' })
    expect((await commitFiles(dir, ['a.txt'], 'primeiro', { run, githubIdentity })).ok).toBe(true)
    expect(git(dir, 'log', '-1', '--format=%an <%ae>').trim()).toBe('github-ana <42+github-ana@users.noreply.github.com>')
    expect(JSON.stringify(run.mock.calls)).not.toContain('gho_secret')
    expect(git(dir, 'config', '--local', '--list')).not.toContain('noreply')
  })
})

describe('mensagem', () => {
  it('determinística', () => {
    expect(deterministicCommitMessage(['src/a.ts'])).toBe('Atualiza 1 arquivo: a.ts')
    expect(deterministicCommitMessage(['a', 'b', 'c'])).toBe('Atualiza 3 arquivos: a, b e c')
    expect(deterministicCommitMessage(['a', 'b', 'c', 'd', 'e'])).toBe('Atualiza 5 arquivos: a, b, c e mais 2')
  })

  it('limpa a resposta do modelo e tira Co-Authored-By', () => {
    expect(sanitizeCommitMessage('"Mostra os sinais do git."\nCo-Authored-By: x')).toBe('Mostra os sinais do git')
    expect(cleanCommitMessage('Faz x\n\nCo-authored-by: a <b>')).toBe('Faz x')
  })

  it('nenhum segredo vai ao modelo', async () => {
    const dir = repo()
    write(dir, 'a.txt', `token ${AWS}\n`)
    write(dir, '.env', 'X=1\n')
    const prompt = await buildCommitPrompt(dir, ['a.txt', '.env'])
    expect(prompt).toContain('a.txt')
    expect(prompt).not.toContain(AWS)
    expect(prompt).not.toContain('.env')
    expect(redactForModel(`x ${AWS} y`)).toBe('x [removido] y')
  })

  it('usa o modelo barato sem ferramentas e nunca lança', async () => {
    const dir = repo()
    write(dir, 'a.txt', 'novo\n')
    const calls: Array<{ options: { model?: string; tools?: unknown; persistSession?: boolean } }> = []
    const query = (args: { options: unknown }): AsyncIterable<unknown> => {
      calls.push(args as never)
      return (async function* () {
        yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Atualiza o texto de a' }] } }
      })()
    }
    expect(await suggestCommitMessage(dir, ['a.txt'], { query })).toBe('Atualiza o texto de a')
    expect(calls[0].options).toMatchObject({ model: 'claude-haiku-5-5', tools: [], persistSession: false })
    const boom = (): AsyncIterable<unknown> => {
      throw new Error('x')
    }
    expect(await suggestCommitMessage(dir, ['a.txt'], { query: boom })).toBeNull()
    const slow = (): AsyncIterable<unknown> => (async function* () {
      await new Promise((r) => setTimeout(r, 200))
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'tarde' }] } }
    })()
    expect(await suggestCommitMessage(dir, ['a.txt'], { query: slow, timeoutMs: 20 })).toBeNull()
  })
})
