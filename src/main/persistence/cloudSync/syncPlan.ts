/**
 * A decisão da sincronização, sem banco: dados os dois lados de um grupo
 * (chave → quando mudou; chave → quando foi apagada), o que copiar e o que apagar.
 *
 * Regra única: vale o acontecimento mais recente da chave — uma gravação de
 * qualquer lado ou uma remoção de qualquer lado. Empate entre gravação e remoção
 * fica com a remoção (apagar foi a última intenção conhecida).
 *
 * Os tempos são inteiros em microssegundos (BigInt): o `timestamptz` tem µs e um
 * `Date` do JS cortaria para ms, igualando versões diferentes.
 */
export type Stamps = ReadonlyMap<string, bigint>

export interface SideState {
  rows: Stamps
  tombs: Stamps
}

export interface SyncPlan {
  /** Chaves a copiar do local para a nuvem. */
  push: string[]
  /** Chaves a copiar da nuvem para o local. */
  pull: string[]
  /** Chaves a apagar na nuvem (com o instante da remoção vencedora). */
  deleteCloud: Array<[string, bigint]>
  /** Chaves a apagar no local. */
  deleteLocal: Array<[string, bigint]>
}

export function planSync(local: SideState, cloud: SideState): SyncPlan {
  const plan: SyncPlan = { push: [], pull: [], deleteCloud: [], deleteLocal: [] }
  const keys = new Set([...local.rows.keys(), ...cloud.rows.keys(), ...local.tombs.keys(), ...cloud.tombs.keys()])
  for (const key of keys) {
    const l = local.rows.get(key)
    const c = cloud.rows.get(key)
    const tomb = maxOf(local.tombs.get(key), cloud.tombs.get(key))
    const row = maxOf(l, c)
    if (tomb !== undefined && (row === undefined || tomb >= row)) {
      if (l !== undefined) plan.deleteLocal.push([key, tomb])
      if (c !== undefined) plan.deleteCloud.push([key, tomb])
      continue
    }
    if (l !== undefined && (c === undefined || l > c)) plan.push.push(key)
    else if (c !== undefined && (l === undefined || c > l)) plan.pull.push(key)
  }
  return plan
}

function maxOf(a: bigint | undefined, b: bigint | undefined): bigint | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return a > b ? a : b
}

/** Resumo de um grupo num lado: quantas linhas e quando mudou a mais nova. As
 *  remoções ficam de fora: cada lado anota a sua com o próprio relógio, então
 *  nunca batem — e uma remoção já muda a contagem de linhas. */
export interface GroupSummary {
  rows: number
  maxTs: string
}

/** Grupos que precisam ser comparados linha a linha: os que só um lado tem ou cujo resumo difere. */
export function divergentGroups(local: ReadonlyMap<string, GroupSummary>, cloud: ReadonlyMap<string, GroupSummary>): string[] {
  const out: string[] = []
  for (const group of new Set([...local.keys(), ...cloud.keys()])) {
    const a = local.get(group)
    const b = cloud.get(group)
    if (!a || !b || a.rows !== b.rows || a.maxTs !== b.maxTs) out.push(group)
  }
  return out
}
