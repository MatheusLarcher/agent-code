// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatEvent } from '../../shared/ipc'
import { formerProjectIds, resolveProjectIdentity } from '../persistence/projectIdentity'
import { CONV, closeHarnesses, harness, type Harness } from './handoffTrackerHarness'

// O plano enviado com a pasta ainda sem git (ou sem commit, ou sem origin): o 1º
// commit da implementação troca a identidade do projeto, e as etapas concluídas
// têm de continuar sendo marcadas (Teclado e Marreta Biônica, 30/12/2026).

afterEach(closeHarnesses)

const turnStart: ChatEvent = { kind: 'turn-start', turnIds: ['u1'] }
const result: ChatEvent = { kind: 'result', id: 'r1', isError: false, text: 'Pronto.', durationMs: 1 }

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' })
}

/** A implementação cria o repositório; o Quadro descobre a identidade nova quando o cache dele vence. */
function criaRepositorio(h: Harness, remote?: string): void {
  git(h.cwd, 'init')
  writeFileSync(join(h.cwd, 'a.txt'), 'a')
  git(h.cwd, 'add', '.')
  git(h.cwd, 'commit', '-m', 'inicio')
  if (remote) git(h.cwd, 'remote', 'add', 'origin', remote)
  ;(h.board as unknown as { identities: Map<string, unknown> }).identities.clear()
}

async function rodando(etapas: string[]): Promise<Harness> {
  const h = await harness()
  await h.register([{ conteudo: 'Prompt 1', etapas }])
  h.tracker.noteUserSend(CONV, 'Prompt 1')
  h.emit(turnStart)
  await h.settle()
  return h
}

describe('identidade do projeto que muda no meio do plano', () => {
  it('git init, commit e origin no meio do turno: as etapas concluídas são marcadas e o envio conclui', async () => {
    const h = await rodando(['base', 'salas'])
    criaRepositorio(h, 'https://github.com/x/y.git')
    h.advance(1_000)
    h.tasks([['[base] Base', 'completed'], ['[salas] Salas', 'completed']])
    h.emit(result)
    await h.settle()
    const [envio] = await h.envios()
    expect(envio.projectId).toBe((await resolveProjectIdentity(h.cwd)).projectId)
    expect(envio.projectId).not.toBe(h.projectId)
    expect(envio.entregas.map((e) => e.status)).toEqual(['concluida', 'concluida'])
    expect(envio).toMatchObject({ status: 'concluida', motivo: null })
  })

  it('a etapa é marcada na hora, com o turno ainda rodando', async () => {
    const h = await rodando(['base', 'salas'])
    criaRepositorio(h)
    h.advance(1_000)
    h.tasks([['[base] Base', 'completed'], ['[salas] Salas', 'in_progress']])
    await h.settle()
    expect((await h.envios())[0].entregas.map((e) => e.status)).toEqual(['concluida', 'em_andamento'])
  })

  it('o plano que já ficou "incompleto" por isso se conserta na abertura do app', async () => {
    const h = await rodando(['base'])
    criaRepositorio(h)
    const novo = await h.board.projectId(h.cwd)
    // O estado que as versões anteriores deixaram no banco.
    await h.repo.syncBoardItems({
      projectId: novo, projectCwd: h.cwd, conversationId: CONV, list: '',
      items: [{ sourceId: '1', title: '[base] Base', status: 'completed', activeForm: null, seq: 0 }]
    })
    const [antes] = await h.envios()
    await h.repo.updateHandoffEnvio(antes.id, { status: 'incompleta', motivo: 'faltou 1 de 1 entrega' })
    const tracker = h.reopen()
    await tracker.loadKnown()
    await h.settle()
    expect((await h.envios())[0]).toMatchObject({ status: 'concluida', projectId: novo })
  })

  it('o caso do Teclado: git criado no meio da 1ª etapa, com o 2º prompt já na fila — as etapas dos dois são marcadas', async () => {
    const h = await harness()
    await h.register([
      { conteudo: 'Prompt 1', etapas: ['motor', 'linux'] },
      { conteudo: 'Prompt 2', etapas: ['windows', 'android'] }
    ])
    h.tracker.noteUserSend(CONV, 'Prompt 1')
    h.emit(turnStart)
    h.tasks([['[motor] Motor', 'in_progress'], ['[linux] Linux', 'pending']])
    await h.settle()
    criaRepositorio(h, 'https://github.com/x/y.git')
    h.advance(1_000)
    h.tasks([['[motor] Motor', 'completed'], ['[linux] Linux', 'completed']])
    h.emit(result)
    await h.settle()

    h.tracker.noteUserSend(CONV, 'Prompt 2')
    h.emit(turnStart)
    await h.settle()
    h.advance(1_000)
    h.tasks([
      ['[motor] Motor', 'completed'],
      ['[linux] Linux', 'completed'],
      ['[windows] Windows', 'completed'],
      ['[android] Android', 'in_progress']
    ])
    await h.settle()
    const porOrdem = (await h.envios()).sort((x, y) => x.ordem - y.ordem)
    expect(porOrdem.map((e) => e.entregas.map((d) => d.status))).toEqual([
      ['concluida', 'concluida'],
      ['concluida', 'em_andamento']
    ])
    expect(porOrdem[0].status).toBe('concluida')
  })

  it('pasta que hoje é de OUTRO projeto não adota o envio', async () => {
    const h = await rodando(['base'])
    const [antes] = await h.envios()
    await h.repo.updateHandoffEnvio(antes.id, { projectId: 'projeto-de-outra-pasta' })
    criaRepositorio(h)
    h.advance(1_000)
    h.tasks([['[base] Base', 'completed']])
    h.emit(result)
    await h.settle()
    expect((await h.envios())[0]).toMatchObject({ projectId: 'projeto-de-outra-pasta', status: 'incompleta' })
  })
})

describe('formerProjectIds', () => {
  it('sem git, sem origin: as identidades que a mesma pasta já teve, nunca a atual', async () => {
    const h = await harness()
    expect(await formerProjectIds(h.cwd)).toEqual([])
    const semGit = (await resolveProjectIdentity(h.cwd)).projectId
    criaRepositorio(h)
    const soCommit = (await resolveProjectIdentity(h.cwd)).projectId
    expect(await formerProjectIds(h.cwd)).toEqual([semGit])
    git(h.cwd, 'remote', 'add', 'origin', 'https://github.com/x/y.git')
    const atual = (await resolveProjectIdentity(h.cwd)).projectId
    const antigas = await formerProjectIds(h.cwd)
    expect(antigas).toEqual(expect.arrayContaining([semGit, soCommit]))
    expect(antigas).not.toContain(atual)
  })
})
