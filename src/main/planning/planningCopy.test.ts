// @vitest-environment node
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { copyPlans } from './planningCopy'
import { planDirPath, setPlanningDataRoot } from './planningRoot'

let base: string
beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'planning-copy-'))
  setPlanningDataRoot(() => base)
})
afterEach(async () => {
  setPlanningDataRoot(null)
  await fs.rm(base, { recursive: true, force: true })
})

async function plano(cwd: string, slug: string, texto: string): Promise<void> {
  const dir = planDirPath(cwd, slug)
  await fs.mkdir(path.join(dir, 'midia'), { recursive: true })
  await fs.writeFile(path.join(dir, '_roteiro.md'), texto)
  await fs.writeFile(path.join(dir, 'midia', 'a.png'), 'img')
}

it('copia o plano com a mídia, mantém o original e não sobrescreve o que já existe', async () => {
  const from = path.join(base, 'antigo')
  const to = path.join(base, 'novo')
  await plano(from, 'p1', 'um')
  await plano(from, 'p2', 'dois')
  await plano(to, 'p2', 'do destino')
  expect(await copyPlans(from, to, ['p1', 'p2', 'sumido'])).toEqual({ jaExistiam: ['p2'] })
  expect(await fs.readFile(path.join(planDirPath(to, 'p1'), 'midia', 'a.png'), 'utf8')).toBe('img')
  expect(await fs.readFile(path.join(planDirPath(to, 'p2'), '_roteiro.md'), 'utf8')).toBe('do destino')
  expect(await fs.readFile(path.join(planDirPath(from, 'p1'), '_roteiro.md'), 'utf8')).toBe('um')
  expect((await fs.readdir(path.dirname(planDirPath(to, 'p1')))).sort()).toEqual(['p1', 'p2'])
})

it('mesmo nome de pasta usa a mesma raiz: nada a copiar', async () => {
  const from = path.join(base, 'a', 'app')
  await plano(from, 'p1', 'um')
  expect(await copyPlans(from, path.join(base, 'b', 'app'), ['p1'])).toEqual({ jaExistiam: [] })
})
