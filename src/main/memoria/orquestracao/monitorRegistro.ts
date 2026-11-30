/**
 * Registro de teste da árvore (scripts/arvore/medir-descida.ts) → execuções do Monitor de memórias.
 * O arquivo vem de fora (escolhido pelo usuário): valida a forma e ignora o que não reconhece.
 */
import type { ExecucaoMonitor, PassoMonitor } from '../../../shared/monitorMemorias'

const MAX = 2_000
const texto = (v: unknown, max = 400): string => (typeof v === 'string' ? v.slice(0, max) : '')
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [])

export function lerRegistroTeste(conteudo: string): ExecucaoMonitor[] {
  let raw: unknown
  try {
    raw = JSON.parse(conteudo)
  } catch {
    throw new Error('O arquivo não é um JSON válido.')
  }
  if (!Array.isArray(raw)) throw new Error('O registro deve ser uma lista de perguntas (registro-81.json ou registro-gatilhos.json).')
  const agora = new Date().toISOString()
  return raw.slice(0, MAX).flatMap((r, i): ExecucaoMonitor[] => {
    if (!r || typeof r !== 'object') return []
    const o = r as Record<string, unknown>
    const passos: PassoMonitor[] = (Array.isArray(o.passos) ? o.passos : [])
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
      .map((p) => ({ etapa: texto(p.etapa, 40), ms: Number(p.ms) || 0, dados: p.dados && typeof p.dados === 'object' ? (p.dados as Record<string, unknown>) : {} }))
    const injetar = lista(o.injetar)
    return [
      {
        id: `t-${texto(o.id, 40) || i}`,
        em: agora,
        origem: 'teste',
        pedido: texto(o.pedido),
        temConversa: false,
        estado: 'pronto',
        passos,
        arvore: {
          tema: typeof o.tema === 'string' ? o.tema : null,
          temaPor: texto(o.temaPor, 40),
          parouEm: typeof o.parouEm === 'string' ? o.parouEm : null,
          injetar,
          duvida: lista(o.duvida),
          precisaIA: o.precisaIA === true,
          msTotal: Number(o.msTotal) || 0
        },
        enviadas: o.precisaIA === true ? null : injetar,
        esperadas: lista(o.esperadas),
        msTotal: Number(o.msTotal) || 0
      }
    ]
  })
}
