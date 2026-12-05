// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit, type GitRunner } from '../po/poGit'
import { gitBinary, setGitBinary } from './gitBinary'
import { cloneRepository, progressFromGit, resolveCloneTarget, safeRepoDirName } from './gitClone'

const dirs: string[] = []
const originalGit = gitBinary()
// O clone de verdade herda o ambiente: sem isto, a config do git da máquina
// (ex.: core.autocrlf=true do Git para Windows) troca o LF por CRLF.
const ISOLATED = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(tmpdir(), 'agent-code-test-no-global-gitconfig') }
const savedEnv = Object.fromEntries(Object.keys(ISOLATED).map((k) => [k, process.env[k]]))
beforeEach(() => { Object.assign(process.env, ISOLATED) })
afterEach(async () => {
  setGitBinary(originalGit)
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  await Promise.all(dirs.splice(0).map((p) => rm(p, { recursive: true, force: true })))
})

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'clone-test-')); dirs.push(dir)
  const env = { GIT_CONFIG_GLOBAL: join(dir, 'no-global'), GIT_CONFIG_NOSYSTEM: '1' }
  const run: GitRunner = (cwd, args, opts) => runGit(cwd, args, { ...opts, env: { ...env, ...opts?.env } })
  const remote = join(dir, 'remote.git'), work = join(dir, 'work'), root = join(dir, 'AgentCode')
  await run(dir, ['init', '--bare', '--initial-branch=main', remote], { write: true })
  await run(dir, ['clone', remote, work], { write: true })
  await writeFile(join(work, 'README.md'), 'oi\n')
  await run(work, ['add', '.'], { write: true })
  await run(work, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'base'], { write: true })
  await run(work, ['push', '-u', 'origin', 'main'], { write: true })
  return { dir, run, root, url: `file://${remote}` }
}

describe('nome do repositório como pasta', () => {
  it('aceita nomes comuns e recusa os perigosos', () => {
    for (const ok of ['Nuvra', 'larchertech-site', 'my.repo_2']) expect(safeRepoDirName(ok)).toBe(ok)
    for (const bad of ['..', '.', '.git', '../x', 'a/b', 'a\\b', 'CON', 'con.txt', 'nul', 'COM1', 'lpt9.md', 'x.', 'x ', '', 'a'.repeat(101), 42, 'á']) {
      expect(safeRepoDirName(bad)).toBeNull()
    }
  })
  it('progresso do git vira 0–100', () => {
    expect(progressFromGit('Receiving objects:  62% (31/50)')).toBe(56)
    expect(progressFromGit('Resolving deltas: 100% (3/3), done.')).toBe(100)
    expect(progressFromGit('Counting objects: 10')).toBeNull()
  })
})

describe('copiar para esta máquina (clonar) de um bare local', () => {
  it('clona na pasta padrão; pasta existente com o mesmo endereço abre sem copiar', async () => {
    const f = await fixture()
    const first = await cloneRepository({ root: f.root, name: 'projeto', url: f.url, token: null, run: f.run })
    expect(first).toEqual({ ok: true, path: join(f.root, 'projeto'), existed: false })
    expect(await readFile(join(f.root, 'projeto', 'README.md'), 'utf8')).toBe('oi\n')
    const again = await cloneRepository({ root: f.root, name: 'projeto', url: f.url, token: null, run: f.run })
    expect(again).toEqual({ ok: true, path: join(f.root, 'projeto'), existed: true })
  })

  it('pasta com outra coisa nunca é sobrescrita: vira -2, -3', async () => {
    const f = await fixture()
    await mkdir(join(f.root, 'projeto'), { recursive: true })
    await writeFile(join(f.root, 'projeto', 'meu.txt'), 'não mexa\n')
    const other = join(f.root, 'projeto-2')
    await f.run(f.dir, ['init', other], { write: true })
    await f.run(other, ['remote', 'add', 'origin', 'https://github.com/outro/coisa.git'], { write: true })
    const r = await cloneRepository({ root: f.root, name: 'projeto', url: f.url, token: null, run: f.run })
    expect(r).toEqual({ ok: true, path: join(f.root, 'projeto-3'), existed: false })
    expect(await readFile(join(f.root, 'projeto', 'meu.txt'), 'utf8')).toBe('não mexa\n')
    expect((await resolveCloneTarget(f.root, 'projeto', f.url, f.run))?.kind).toBe('existing')
  })

  it('nome malicioso é recusado antes de criar qualquer pasta', async () => {
    const f = await fixture()
    for (const name of ['..', 'CON', 'a/b']) {
      expect(await cloneRepository({ root: f.root, name, url: f.url, token: null, run: f.run })).toEqual({ ok: false, reason: 'invalid-name' })
    }
    expect(existsSync(join(f.dir, 'CON'))).toBe(false)
  })

  it('cancelar no meio apaga a pasta incompleta', async () => {
    const f = await fixture()
    // git falso: cria o destino, informa progresso e fica esperando. É o próprio
    // node rodando `clone.js` da pasta de trabalho (`node clone ...`), porque o
    // Windows não executa um script .sh como programa.
    await mkdir(f.root, { recursive: true })
    await writeFile(join(f.root, 'clone.js'), [
      "const { mkdirSync, writeFileSync } = require('node:fs')",
      "const dest = process.argv[process.argv.length - 1]",
      'mkdirSync(dest, { recursive: true })',
      "writeFileSync(require('node:path').join(dest, 'partial'), 'junk\\n')",
      "process.stderr.write('Receiving objects:  10% (1/10)\\n')",
      'setTimeout(() => {}, 30_000)'
    ].join('\n'))
    setGitBinary(process.execPath)
    const controller = new AbortController()
    const seen: number[] = []
    const r = await cloneRepository({
      root: f.root, name: 'grande', url: f.url, token: null, run: f.run, signal: controller.signal,
      onProgress: (p) => { seen.push(p.percent); controller.abort() }
    })
    expect(seen).toEqual([9])
    expect(r).toEqual({ ok: false, reason: 'canceled' })
    expect(existsSync(join(f.root, 'grande'))).toBe(false)
  }, 15_000)

  it('falha do git também não deixa pasta pela metade', async () => {
    const f = await fixture()
    const r = await cloneRepository({ root: f.root, name: 'sumiu', url: `file://${join(f.dir, 'nao-existe.git')}`, token: null, run: f.run })
    expect(r).toEqual({ ok: false, reason: 'failed' })
    expect(existsSync(join(f.root, 'sumiu'))).toBe(false)
  })

  it('git que nem abre vira falha, sem lançar', async () => {
    const f = await fixture()
    const notProgram = join(f.dir, 'nao-e-programa.txt')
    await writeFile(notProgram, 'texto\n')
    setGitBinary(notProgram)
    const r = await cloneRepository({ root: f.root, name: 'quebrado', url: f.url, token: null, run: f.run })
    expect(r).toEqual({ ok: false, reason: 'failed' })
    expect(existsSync(join(f.root, 'quebrado'))).toBe(false)
  })
})
