/**
 * Quem ocupou o processo principal durante uma travada, lido de um perfil de CPU
 * do V8 (formato do domínio `Profiler` do inspector). Puro: recebe o perfil e o
 * intervalo da travada no relógio `performance.now()` e devolve as folhas mais
 * amostradas, cada uma com a pilha curta — o mesmo formato que a tela usa no
 * travadas.log (`sourceFunctionName`, `sourceFile`, `sourceLine`, `stack`, `ms`).
 */

export interface CpuProfileCallFrame {
  functionName: string
  url: string
  lineNumber: number
  columnNumber: number
}

export interface CpuProfileNode {
  id: number
  callFrame: CpuProfileCallFrame
  children?: number[]
}

export interface CpuProfile {
  nodes: CpuProfileNode[]
  /** µs, relógio do V8. */
  startTime: number
  endTime: number
  samples?: number[]
  /** µs entre amostras; a 1ª é relativa a `startTime`. */
  timeDeltas?: number[]
}

export interface StallScript {
  invoker: 'perfil'
  invokerType: 'amostragem'
  sourceFunctionName: string
  sourceFile?: string
  sourceLine?: number
  stack: string
  ms: number
}

/** Nós que não dizem nada sobre quem travou. */
const IGNORED = new Set(['(root)', '(idle)'])
const MAX_STACK = 120

const nameOf = (frame: CpuProfileCallFrame): string => frame.functionName || '(anônima)'
/** Só o nome do arquivo, sem pasta nem query. */
const fileOf = (url: string): string | undefined => url.split(/[?#]/)[0].split(/[\\/]/).pop() || undefined

/** Tempo (performance.now, ms) de cada amostra e quanto ela vale (ms). */
function sampleTimes(profile: CpuProfile, startPerfMs: number): { at: number; weight: number }[] {
  const samples = profile.samples ?? []
  const deltas = profile.timeDeltas ?? []
  const out: { at: number; weight: number }[] = []
  let t = profile.startTime
  for (let i = 0; i < samples.length; i++) {
    t += deltas[i] ?? 0
    const next = deltas[i + 1]
    out.push({ at: startPerfMs + (t - profile.startTime) / 1000, weight: (next ?? deltas[i] ?? 0) / 1000 })
  }
  return out
}

/**
 * As `max` folhas que mais apareceram entre `fromMs` e `toMs`. `(program)` (código
 * nativo do Electron fora do JS) e `(garbage collector)` entram: são respostas.
 */
export function summarizeStall(profile: CpuProfile, startPerfMs: number, fromMs: number, toMs: number, max = 3): StallScript[] {
  const byId = new Map<number, CpuProfileNode>()
  const parent = new Map<number, number>()
  for (const node of profile.nodes) {
    byId.set(node.id, node)
    for (const child of node.children ?? []) parent.set(child, node.id)
  }
  const samples = profile.samples ?? []
  const times = sampleTimes(profile, startPerfMs)
  const weightByNode = new Map<number, number>()
  for (let i = 0; i < samples.length; i++) {
    const { at, weight } = times[i]
    if (at < fromMs || at > toMs) continue
    const node = byId.get(samples[i])
    if (!node || IGNORED.has(node.callFrame.functionName)) continue
    weightByNode.set(node.id, (weightByNode.get(node.id) ?? 0) + weight)
  }
  // A mesma função pode aparecer em nós diferentes (pilhas diferentes): agrupa pela folha + pilha curta.
  const grouped = new Map<string, StallScript>()
  for (const [id, ms] of weightByNode) {
    const node = byId.get(id)!
    const frames: string[] = []
    let cursor: number | undefined = id
    while (cursor !== undefined && frames.length < 8) {
      const current = byId.get(cursor)
      if (!current || current.callFrame.functionName === '(root)') break
      frames.push(nameOf(current.callFrame))
      cursor = parent.get(cursor)
    }
    const stack = frames.join(' < ').slice(0, MAX_STACK)
    const existing = grouped.get(stack)
    if (existing) {
      existing.ms += ms
      continue
    }
    const file = fileOf(node.callFrame.url)
    grouped.set(stack, {
      invoker: 'perfil',
      invokerType: 'amostragem',
      sourceFunctionName: nameOf(node.callFrame),
      ...(file ? { sourceFile: file } : {}),
      ...(file && node.callFrame.lineNumber >= 0 ? { sourceLine: node.callFrame.lineNumber + 1 } : {}),
      stack,
      ms
    })
  }
  return [...grouped.values()]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, max)
    .map((script) => ({ ...script, ms: Math.round(script.ms) }))
}
