import { describe, expect, it } from 'vitest'
import { divergentGroups, planSync, type SideState } from './syncPlan'

const side = (rows: Record<string, number> = {}, tombs: Record<string, number> = {}): SideState => ({
  rows: new Map(Object.entries(rows).map(([k, v]) => [k, BigInt(v)])),
  tombs: new Map(Object.entries(tombs).map(([k, v]) => [k, BigInt(v)]))
})

describe('planSync — vale o acontecimento mais recente', () => {
  it('junta os dois lados: o que só um tem vai para o outro', () => {
    const plan = planSync(side({ a: 1 }), side({ b: 2 }))
    expect(plan.push).toEqual(['a'])
    expect(plan.pull).toEqual(['b'])
  })

  it('a versão mais nova vence; iguais não se mexem', () => {
    const plan = planSync(side({ a: 5, b: 1, c: 3 }), side({ a: 4, b: 2, c: 3 }))
    expect(plan.push).toEqual(['a'])
    expect(plan.pull).toEqual(['b'])
  })

  it('apagado de um lado some do outro, sem voltar', () => {
    const plan = planSync(side({}, { a: 10 }), side({ a: 5 }))
    expect(plan.deleteCloud).toEqual([['a', 10n]])
    expect(plan.pull).toEqual([])
  })

  it('mexido depois de apagado do outro lado volta', () => {
    const plan = planSync(side({}, { a: 10 }), side({ a: 11 }))
    expect(plan.pull).toEqual(['a'])
    expect(plan.deleteCloud).toEqual([])
  })

  it('empate entre gravação e remoção fica com a remoção', () => {
    expect(planSync(side({ a: 7 }), side({}, { a: 7 })).deleteLocal).toEqual([['a', 7n]])
  })
})

describe('divergentGroups', () => {
  it('só os grupos que diferem (ou que um lado não tem)', () => {
    const l = new Map([['x', { rows: 2, maxTs: '9' }], ['y', { rows: 1, maxTs: '3' }], ['z', { rows: 1, maxTs: '1' }]])
    const c = new Map([['x', { rows: 2, maxTs: '9' }], ['y', { rows: 1, maxTs: '4' }], ['w', { rows: 1, maxTs: '1' }]])
    expect(divergentGroups(l, c).sort()).toEqual(['w', 'y', 'z'])
  })
})
