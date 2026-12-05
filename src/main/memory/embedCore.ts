/**
 * O cálculo dos embeddings (transformers.js + onnxruntime). Roda dentro do
 * processo do embedWorker.ts no app; aqui só quando não há bundle do worker
 * (testes, scripts). Nada aqui pode importar 'electron'.
 */

/** Textos por chamada ao modelo: ~4 mil numa chamada só derrubavam o Electron no Linux (SIGTRAP). */
export const EMBED_BATCH = 16

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>
const extractors = new Map<string, Promise<Extractor>>()

function extractorFor(model: string, cacheDir: string | undefined): Promise<Extractor> {
  let extractor = extractors.get(model)
  if (!extractor) {
    extractor = import('@huggingface/transformers').then((mod) => {
      if (cacheDir) mod.env.cacheDir = cacheDir
      return (mod.pipeline as unknown as (task: string, model: string) => Promise<Extractor>)('feature-extraction', model)
    })
    extractor.catch(() => extractors.delete(model))
    extractors.set(model, extractor)
  }
  return extractor
}

/** Um vetor por texto, na mesma ordem, sempre em lotes de `EMBED_BATCH`. */
export async function embedTexts(model: string, texts: string[], cacheDir?: string): Promise<number[][]> {
  if (texts.length === 0) return []
  const run = await extractorFor(model, cacheDir)
  const vetores: number[][] = []
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    vetores.push(...(await run(texts.slice(i, i + EMBED_BATCH), { pooling: 'mean', normalize: true })).tolist())
  }
  return vetores
}
