import { describe, it, expect } from 'vitest'
import type { AgentTaskInfo, ChatEvent } from '@shared/ipc'
import { closeRunningTracks, reduceTracks, type TrackMap } from './agentTracks'

// Sequência da rodada real de 10/12/2026 (CLI 2.1.337, API roteirizada): a conversa
// lança o executor em segundo plano; ele chama um general-purpose (neto), que chama
// outro (bisneto). Dos netos o SDK manda SÓ o ciclo da tarefa, com parent_task_id.
const EXEC = 'toolu_exec'
const NETO = 'toolu_neto'
const BISNETO = 'toolu_bisneto'

const execCall: ChatEvent = { kind: 'tool-use', id: EXEC, name: 'Agent', input: { subagent_type: 'executor', description: 'Nível 1', prompt: 'x' }, parentToolUseId: null }
const launched: ChatEvent = { kind: 'tool-result', id: 'r1', toolUseId: EXEC, isError: false, text: 'Async agent launched successfully.', parentToolUseId: null }
const netoCall: ChatEvent = { kind: 'tool-use', id: NETO, name: 'Agent', input: { subagent_type: 'general-purpose', description: 'Nível 2', prompt: 'y' }, parentToolUseId: EXEC }
const netoBack: ChatEvent = { kind: 'tool-result', id: 'r2', toolUseId: NETO, isError: false, text: 'nível 2 ok', parentToolUseId: EXEC }
const task = (toolUseId: string, info: Partial<AgentTaskInfo>): ChatEvent => ({ kind: 'agent-task', phase: 'started', taskId: `t-${toolUseId}`, toolUseId, status: 'running', ...info })

function run(events: ChatEvent[]): TrackMap {
  return events.reduce<TrackMap>((map, e, i) => reduceTracks(map, e, 1000 + i), {})
}

describe('árvore de subagentes', () => {
  const ate = [
    execCall,
    task(EXEC, { backgrounded: true, subagentType: 'executor', depth: 1 }),
    launched,
    netoCall,
    task(NETO, { backgrounded: false, subagentType: 'general-purpose', description: 'Nível 2', parentToolUseId: EXEC, depth: 2 }),
    task(BISNETO, { backgrounded: false, subagentType: 'general-purpose', description: 'Nível 3', parentToolUseId: NETO, depth: 3 }),
    { ...task(BISNETO, { lastToolName: 'Bash', toolUses: 1 }), phase: 'progress' } as ChatEvent
  ]

  it('neto e bisneto ganham trilha própria, aninhada debaixo de quem os lançou', () => {
    const map = run(ate)
    expect(map[NETO]).toMatchObject({ parentId: EXEC, depth: 2, status: 'running', label: 'general-purpose: Nível 2' })
    expect(map[BISNETO]).toMatchObject({ parentId: NETO, depth: 3, status: 'running', task: { lastToolName: 'Bash', toolUses: 1 } })
    // A chamada do neto continua sendo um passo do executor.
    expect(map[EXEC].steps.map((s) => s.id)).toEqual([NETO])
  })

  it('o fim de cada nível fecha a trilha dele; o executor em segundo plano segue', () => {
    const map = run([...ate, { ...task(BISNETO, {}), phase: 'notification', status: 'completed' } as ChatEvent, netoBack])
    expect(map[BISNETO].status).toBe('done')
    expect(map[NETO].status).toBe('done') // o Agent do neto voltou, mesmo sem a notificação dele
    expect(map[EXEC].status).toBe('running')
  })

  it('Parar: o CLI para a árvore toda e cada nível fecha como parado', () => {
    const stopped = (id: string): ChatEvent => ({ ...task(id, {}), phase: 'notification', status: 'stopped' }) as ChatEvent
    const map = run([...ate, stopped(BISNETO), stopped(NETO), stopped(EXEC)])
    expect([map[EXEC], map[NETO], map[BISNETO]].map((t) => t.status)).toEqual(['done', 'done', 'done'])
    expect(map[BISNETO].task?.status).toBe('stopped')
  })

  it('fim do turno principal não fecha o neto de um pai em segundo plano', () => {
    const map = closeRunningTracks(run(ate), 5000, true)
    expect(map[NETO].status).toBe('running')
    expect(map[BISNETO].status).toBe('running')
  })

  it('shell lançado por subagente e pai desconhecido não abrem trilha', () => {
    const shell = task('toolu_shell', { taskType: 'local_bash', parentToolUseId: EXEC })
    const orfao = task('toolu_orfao', { subagentType: 'general-purpose', parentToolUseId: 'sumiu' })
    const map = run([...ate, shell, orfao])
    expect(map.toolu_shell).toBeUndefined()
    expect(map.toolu_orfao).toBeUndefined()
  })
})
