import { describe, expect, it } from 'vitest'
import type { PermissionRequest } from '@shared/ipc'
import { buildCrew, callSegments, lineText } from '../../crew'
import type { Conversation } from '../../types'
import { deriveOfficeModel, planHandoffs, projectColorHex, roomIdFor, type OfficeCharacterModel } from './model'
import { scanTurn } from './turn'
import { HOUR, NOW, conv, feed, toolUse, track, user } from './testFeed'

const byKey = (chars: OfficeCharacterModel[], key: string): OfficeCharacterModel | undefined => chars.find((c) => c.key === key)
const perm = (questions?: boolean): PermissionRequest => ({
  id: 'p',
  toolName: questions ? 'AskUserQuestion' : 'Bash',
  input: {},
  ...(questions ? { questions: [] } : {})
})

describe('quem entra no escritório', () => {
  it('regra das 12 h e as exceções (ativa, busy, pendência)', () => {
    const old = (id: string) => conv(id, { updatedAt: NOW - 13 * HOUR })
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('recente'), old('velha'), old('ativa'), old('ocupada'), old('perm')],
        activeId: 'ativa',
        busyIds: new Set(['ocupada']),
        permissions: { perm: perm() }
      }),
      NOW
    )
    const ids = m.characters.filter((c) => c.role === 'principal').map((c) => c.convId).sort()
    expect(ids).toEqual(['ativa', 'ocupada', 'perm', 'recente'])
  })

  it('duas conversas de projetos diferentes → duas salas com nome e ícone', () => {
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('a', { cwd: 'C:\\proj\\Alpha' }), conv('b', { cwd: 'D:/work/beta/' }), conv('c', { cwd: 'c:/proj/alpha' })],
        projectIcons: { 'C:\\proj\\Alpha': 'data:icon' }
      }),
      NOW
    )
    expect(m.rooms).toEqual([
      { id: 'c:/proj/alpha', projectKey: 'C:\\proj\\Alpha', name: 'Alpha', icon: 'data:icon', color: projectColorHex(null, 'c:/proj/alpha'), principals: 2 },
      { id: 'd:/work/beta', projectKey: 'D:/work/beta/', name: 'beta', icon: null, color: projectColorHex(null, 'd:/work/beta'), principals: 1 }
    ])
    // A cor da sala é a fixa do projeto (feed.projectColors, por qualquer cwd dele).
    const colored = deriveOfficeModel(
      feed({ conversations: [conv('a', { cwd: 'C:\\proj\\Alpha' })], projectColors: { 'c:/proj/alpha/': { hex: '#3c9add', source: 'logo' } } }),
      NOW
    )
    expect(colored.rooms[0].color).toBe('#3c9add')
    expect(roomIdFor('/home/x/Proj/')).toBe('/home/x/Proj')
  })

  it('as conversas de sandbox (uma subpasta cada) são UM projeto só, chamado "Sandbox"', () => {
    const root = 'C:\\Users\\M\\AppData\\Roaming\\agent-code-desktop\\agent-code-local\\sandbox'
    const m = deriveOfficeModel(
      feed({ conversations: [conv('s1', { cwd: `${root}\\2026-10-06_09-03_f38b` }), conv('s2', { cwd: `${root}\\2026-10-05_17-26_E400` }), conv('a')] }),
      NOW
    )
    expect(m.rooms.map((r) => [r.id, r.name, r.principals])).toEqual([
      ['sandbox', 'Sandbox', 2],
      ['c:/proj/alpha', 'alpha', 1]
    ])
    expect(m.characters.filter((c) => c.convId === 's1' || c.convId === 's2').map((c) => c.roomId)).toEqual(['sandbox', 'sandbox'])
    // Pasta chamada "sandbox" num projeto comum não é o sandbox.
    expect(roomIdFor('C:\\proj\\sandbox\\api')).toBe('c:/proj/sandbox/api')
  })

  it('a Central vira UM personagem no console (sem sala, nem para o cwd vazio dela); conversa sem pasta não vira sala', () => {
    const m = deriveOfficeModel(feed({ conversations: [conv('central', { cwd: '', mode: 'central' } as never), conv('solta', { cwd: '' }), conv('a')], activeId: 'central' }), NOW)
    const central = m.characters.filter((c) => c.convId === 'central')
    expect(central).toHaveLength(1)
    expect(central[0]).toMatchObject({ key: 'conv:central', roomId: null, role: 'principal', placement: { kind: 'destination', papel: 'central' } })
    expect(m.rooms.map((r) => r.id)).toEqual(['c:/proj/alpha'])
    expect(m.characters.some((c) => c.convId === 'solta')).toBe(false)
  })

  it('conversa de planejamento entra sem mesa: o Agent Manager vai à cabeceira da mesa de reunião', () => {
    const m = deriveOfficeModel(feed({ conversations: [conv('p', { mode: 'planning', planningSlug: 's' })] }), NOW)
    expect(byKey(m.characters, 'conv:p')).toMatchObject({ role: 'principal', placement: { kind: 'destination', papel: 'reuniao-cabeceira' } })
    expect(byKey(m.characters, 'conv:p')?.offstage).toBeUndefined()
  })
})

describe('plano enviado para implementação: a sala de reunião é só para planejamento aberto', () => {
  const plan = (id: string, createdAt: number, over: Partial<Conversation> = {}): Conversation =>
    conv(id, { mode: 'planning', planningSlug: 'checkout', createdAt, ...over })
  const impl = (id: string, createdAt: number, over: Partial<Conversation> = {}): Conversation =>
    conv(id, {
      title: 'Implementação: Checkout',
      handoffSlug: 'checkout',
      handoffPlan: { projectCwd: 'C:\\proj\\alpha', slug: 'checkout', titulo: 'Checkout', prompts: [] },
      createdAt,
      ...over
    })

  it('o Manager sai de cena e a 1ª implementação herda a aparência e o lugar dele; a 2ª é outro agente', () => {
    const m = deriveOfficeModel(feed({ conversations: [plan('p', NOW - 3 * HOUR), impl('i1', NOW - 2 * HOUR), impl('i2', NOW - HOUR)] }), NOW)
    expect(byKey(m.characters, 'conv:p')).toMatchObject({ offstage: true, placement: { kind: 'destination', papel: 'reuniao-cabeceira' } })
    expect(byKey(m.characters, 'conv:i1')).toMatchObject({ seed: 'conv:p', handoverFrom: 'conv:p', placement: { kind: 'seat' } })
    expect(byKey(m.characters, 'conv:i2')).toMatchObject({ seed: 'conv:i2' })
    expect(byKey(m.characters, 'conv:i2')?.handoverFrom).toBeUndefined()
  })

  it('a implementação fora do escritório (velha) ainda conta: o plano foi enviado', () => {
    const m = deriveOfficeModel(feed({ conversations: [plan('p', NOW - 30 * HOUR), impl('i', NOW - 20 * HOUR, { updatedAt: NOW - 20 * HOUR })], activeId: 'p' }), NOW)
    expect(m.characters.some((c) => c.convId === 'i')).toBe(false)
    expect(byKey(m.characters, 'conv:p')?.offstage).toBe(true)
  })

  it('outro plano ou outro projeto não conta; a pasta do projeto vale sem caixa nem barras; a conversa antiga (só handoffSlug) vale pela pasta dela', () => {
    const outroPlano = deriveOfficeModel(feed({ conversations: [plan('p', NOW - 3 * HOUR), impl('i', NOW - HOUR, { handoffSlug: 'login', handoffPlan: undefined })] }), NOW)
    expect(byKey(outroPlano.characters, 'conv:p')?.offstage).toBeUndefined()
    const outroProjeto = impl('i', NOW - HOUR, { cwd: 'D:\\beta', handoffPlan: { projectCwd: 'D:\\beta', slug: 'checkout', titulo: 'Checkout', prompts: [] } })
    expect(byKey(deriveOfficeModel(feed({ conversations: [plan('p', NOW - 3 * HOUR), outroProjeto] }), NOW).characters, 'conv:p')?.offstage).toBeUndefined()
    const caixa = impl('i', NOW - HOUR, { handoffPlan: { projectCwd: 'c:/PROJ/alpha/', slug: 'checkout', titulo: 'Checkout', prompts: [] } })
    expect(byKey(deriveOfficeModel(feed({ conversations: [plan('p', NOW - 3 * HOUR), caixa] }), NOW).characters, 'conv:p')?.offstage).toBe(true)
    const antiga = impl('i', NOW - HOUR, { handoffPlan: undefined })
    expect(byKey(deriveOfficeModel(feed({ conversations: [plan('p', NOW - 3 * HOUR), antiga] }), NOW).characters, 'conv:i')?.handoverFrom).toBe('conv:p')
  })

  it('plano reaberto depois do envio (conversa nova do mesmo plano) é planejamento aberto de novo; duas antes do mesmo envio: herda a mais nova', () => {
    const reaberto = planHandoffs([plan('p1', NOW - 5 * HOUR), impl('i', NOW - 4 * HOUR), plan('p2', NOW - HOUR)])
    expect([...reaberto.sent]).toEqual(['p1'])
    expect(reaberto.managerOf.get('i')).toBe('p1')
    const duas = planHandoffs([plan('p1', NOW - 5 * HOUR), plan('p2', NOW - 4 * HOUR), impl('i', NOW - 3 * HOUR)])
    expect([...duas.sent].sort()).toEqual(['p1', 'p2'])
    expect(duas.managerOf.get('i')).toBe('p2')
  })
})

describe('estado do principal', () => {
  const busy = (msgs: ReturnType<typeof toolUse>[]) =>
    deriveOfficeModel(feed({ conversations: [conv('a', { messages: [user('u'), ...msgs] })], busyIds: new Set(['a']) }), NOW)
      .characters[0]

  it('Edit → type, Read/Grep → read, com rótulo no formato do cartão', () => {
    const edit = busy([toolUse('t1', 'Edit', { file_path: 'C:/x/src/a.ts', old_string: 'a', new_string: 'b\nc' })])
    expect(edit.active).toBe(true)
    expect(edit.activity).toBe('type')
    expect(edit.label).toBe(`Edit ${lineText(callSegments('Edit', { file_path: 'C:/x/src/a.ts', old_string: 'a', new_string: 'b\nc' }))}`)
    expect(busy([toolUse('t1', 'Read', { file_path: 'a.ts' })]).activity).toBe('read')
    expect(busy([toolUse('t1', 'Grep', { pattern: 'x' })]).activity).toBe('read')
    // Ferramenta já com resultado: não está mais nela.
    expect(busy([toolUse('t1', 'Edit', {}, true)]).activity).toBeNull()
  })

  it('rótulo sem ferramenta = lineText do CrewMember principal', () => {
    const c = deriveOfficeModel(feed({ conversations: [conv('a')] }), NOW).characters[0]
    const member = buildCrew({ tracks: {}, busy: false, busySince: null, po: null, poEnabled: false, now: NOW })[0]
    expect(c.label).toBe(lineText(member.line))
  })

  it('permissão em sala que não é a ativa → permissao; AskUserQuestion → pergunta', () => {
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('a'), conv('b', { cwd: 'D:/outro' }), conv('c', { cwd: 'D:/outro' })],
        activeId: 'a',
        permissions: { b: perm(), c: perm(true) }
      }),
      NOW
    )
    expect(byKey(m.characters, 'conv:b')!.bubble).toBe('permissao')
    expect(byKey(m.characters, 'conv:c')!.bubble).toBe('pergunta')
  })

  it('erro do turno → erro; turno novo limpa; ok por 2 s; ampulheta', () => {
    const at = (messages: never[], over = {}) =>
      deriveOfficeModel(feed({ conversations: [conv('a', { messages })], ...over }), NOW).characters[0].bubble
    expect(at([user('u'), { kind: 'error', id: 'e', text: 'x' }] as never[])).toBe('erro')
    expect(at([user('u', 'falhou')] as never[])).toBe('erro')
    expect(at([user('u'), { kind: 'error', id: 'e', text: 'x' }, user('u2')] as never[])).toBeNull()
    const answer = (ts: number) => [user('u'), { kind: 'assistant-text', id: 'a', text: 'fim', final: true, answer: true, ts }] as never[]
    expect(at(answer(NOW - 500))).toBe('ok')
    expect(at(answer(NOW - 3000))).toBeNull()
    expect(at([] as never[], { stalledSince: { a: NOW } })).toBe('ampulheta')
  })

  it('contexto do último result com o limite do modelo', () => {
    const c = deriveOfficeModel(feed({ conversations: [conv('a', { tokens: { context: 5000, output: 0, cost: 0 } })] }), NOW).characters[0]
    expect(c.context?.tokens).toBe(5000)
    expect(c.context?.max).toBeGreaterThan(5000)
  })

  it('scanTurn para no começo do turno', () => {
    const s = scanTurn([toolUse('velho', 'Edit', {}), user('u')])
    expect(s.tool).toBeNull()
  })
})

describe('elenco por sala', () => {
  it('especialista no slot do papel e reforco com 2 em paralelo; 3º vira subagente', () => {
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('a'), conv('b')],
        tracks: {
          a: { t1: track('t1', { startedAt: NOW - 3000 }) },
          b: { t2: track('t2', { startedAt: NOW - 2000 }), t3: track('t3', { startedAt: NOW - 1000 }) }
        }
      }),
      NOW
    )
    const room = 'c:/proj/alpha'
    const main = byKey(m.characters, `role:${room}:executor`)!
    expect(main.trackId).toBe('t3')
    expect(main.placement).toEqual({ kind: 'seat', seatKind: 'especialista', slot: 'executor' })
    expect(byKey(m.characters, `role:${room}:executor:reforco`)!.placement).toEqual({ kind: 'seat', seatKind: 'especialista', slot: 'reforco' })
    expect(byKey(m.characters, 'track:t1')!.placement).toEqual({ kind: 'beside', parentKey: `role:${room}:executor` })
    // Rótulo = lineText do CrewMember do papel (Equipe).
    const crew = buildCrew({ tracks: { t3: track('t3', { startedAt: NOW - 1000 }) }, busy: false, busySince: null, po: null, poEnabled: false, now: NOW })
    expect(main.label).toBe(lineText(crew.find((x) => x.role === 'executor')!.line))
    expect(main.activity).toBe('type')
  })

  it('subagente genérico entra ao lado do principal e sai quando a trilha acaba', () => {
    const gen = track('g', { subagentType: 'Explore', label: 'Explore: x' })
    const on = deriveOfficeModel(feed({ conversations: [conv('a')], tracks: { a: { g: gen } } }), NOW)
    expect(byKey(on.characters, 'track:g')!.placement).toEqual({ kind: 'beside', parentKey: 'conv:a' })
    const off = deriveOfficeModel(feed({ conversations: [conv('a')], tracks: { a: { g: { ...gen, status: 'done' } } } }), NOW)
    expect(byKey(off.characters, 'track:g')).toBeUndefined()
  })

  it('neto e bisneto nascem ao lado de quem os chamou, não do principal', () => {
    const room = 'c:/proj/alpha'
    const exec = track('e')
    const neto = track('n', { subagentType: 'general-purpose', label: 'general-purpose: Nível 2', parentId: 'e', depth: 2, steps: [] })
    const bisneto = track('b', { subagentType: 'general-purpose', label: 'general-purpose: Nível 3', parentId: 'n', depth: 3, steps: [] })
    const m = deriveOfficeModel(feed({ conversations: [conv('a')], tracks: { a: { e: exec, n: neto, b: bisneto } } }), NOW)
    expect(byKey(m.characters, 'track:n')!.placement).toEqual({ kind: 'beside', parentKey: `role:${room}:executor` })
    expect(byKey(m.characters, 'track:b')!.placement).toEqual({ kind: 'beside', parentKey: 'track:n' })
    // Pais antes dos filhos.
    const keys = m.characters.map((c) => c.key)
    expect(keys.indexOf('track:n')).toBeLessThan(keys.indexOf('track:b'))
  })

  it('memória na estante de Memórias (do projeto), PO perto do kanban', () => {
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('a')],
        tracks: { a: { m: track('m', { subagentType: 'memoria' }) } },
        poDiagnostics: { a: { phase: 'audit-started', at: NOW } as never }
      }),
      NOW
    )
    const mem = byKey(m.characters, 'role:c:/proj/alpha:memoria')!
    expect(mem.roomId).toBe('c:/proj/alpha')
    expect(mem.placement).toMatchObject({ kind: 'destination', papel: 'arquivo-memorias' })
    const po = byKey(m.characters, 'po:c:/proj/alpha')!
    expect(po.placement).toMatchObject({ kind: 'destination', papel: 'kanban' })
    expect(po.active).toBe(true)
    const noPo = deriveOfficeModel(feed({ conversations: [conv('a')], poDiagnostics: { a: { phase: 'audit-started', at: NOW } as never }, observersOn: { po: false, memorista: true } }), NOW)
    expect(byKey(noPo.characters, 'po:c:/proj/alpha')).toBeUndefined()
  })
})

describe('limite com nova tentativa agendada', () => {
  it('o principal mostra "esperando o limite", ampulheta, e nenhuma ferramenta', () => {
    const recovery = { id: 'r', reason: 'limit' as const, scheduledAt: NOW + HOUR, attempt: 0, maxAttempts: 3, errorText: 'limit', messageId: null }
    const m = deriveOfficeModel(
      feed({
        conversations: [conv('a', { recovery, messages: [user('u1'), toolUse('t1', 'Bash', { command: 'ls' })] })],
        busyIds: new Set(['a'])
      }),
      NOW
    )
    const p = m.characters.find((c) => c.role === 'principal' && c.convId === 'a')!
    expect(p.label).toMatch(/esperando o limite/)
    expect(p.bubble).toBe('ampulheta')
  })
})
