/**
 * Supertonic 3 (Supertone, 99M params, 44.1 kHz) — the more natural pt-BR
 * read-aloud voices. Runs ONLY inside the voice worker, on plain
 * onnxruntime-node (CPU). Flow matching: a duration predictor sizes the audio,
 * then `STEPS` denoising passes shape it and a vocoder turns it into samples.
 *
 * Port of the project's Node example (MIT). The weights are OpenRAIL-M and the
 * upstream repo is archived, so files are pinned by revision + sha256.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ort from 'onnxruntime-node'
import { splitForSpeech } from '../../shared/speechText'
import { sessionOptions, type Progress } from './models'
import { concatSamples, withNoiseFloor } from './pcm'
import { ensureSupertonicFiles } from './supertonicFiles'
import type { SupertonicVoice } from './protocol'

export const SUPERTONIC_SAMPLE_RATE = 44100
/** Denoising passes: more = cleaner and slower (upstream suggests 5–12). */
const STEPS = 8
/** Upstream's own "normal" pace; multiplied by the user's speed. */
const BASE_SPEED = 1.05
const SENTENCE_GAP_SAMPLES = Math.round(0.2 * SUPERTONIC_SAMPLE_RATE)
const LEAD_IN_SAMPLES = Math.round(0.2 * SUPERTONIC_SAMPLE_RATE)
/** Audio samples per latent frame (base_chunk_size 512 × chunk_compress_factor 6). */
const FRAME_SAMPLES = 512 * 6
/** latent_dim 24 × chunk_compress_factor 6. */
const LATENT_DIM = 24 * 6

interface Engine {
  dir: string
  indexer: number[]
  duration: ort.InferenceSession
  encoder: ort.InferenceSession
  estimator: ort.InferenceSession
  vocoder: ort.InferenceSession
}
interface Style {
  ttl: ort.Tensor
  dp: ort.Tensor
}

let cacheDir = ''
let engine: Promise<Engine> | null = null
const styles = new Map<SupertonicVoice, Style>()

export function setSupertonicCache(dir: string): void {
  cacheDir = dir
}

const REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{FE0F}]/gu, ''],
  [/[–‑—]/g, '-'],
  [/[“”«»]/g, '"'],
  [/[‘’´`]/g, "'"],
  [/[_[\]|/#→←<>\\♥☆♡©]/g, ' '],
  [/@/g, ' arroba '],
  // Said as "lojin" when spelled the English way (11 of 12 tries; 0 with this).
  [/\blogin(?=s?\b)/gi, 'lóguin'],
  [/\s+/g, ' '],
  [/ ([,.!?;:])/g, '$1']
]

/** Text as the model expects it: decomposed accents, plain punctuation, tagged as Portuguese. */
export function supertonicText(text: string): string {
  // Emoji/quotes first: NFKD would split ´ into a space + a combining accent.
  let t = REPLACEMENTS.reduce((s, [from, to]) => s.replace(from, to), text).normalize('NFKD').trim()
  if (!/[.!?;:,'")}…]$/.test(t)) t += '.'
  return `<pt>${t}</pt>`
}

/** Model token of each UTF-16 unit; characters the model does not know are dropped. */
export function supertonicIds(text: string, indexer: readonly number[]): number[] {
  const ids: number[] = []
  for (let i = 0; i < text.length; i++) {
    const id = indexer[text.charCodeAt(i)]
    if (id !== undefined && id >= 0) ids.push(id)
  }
  return ids
}

export function loadSupertonic(onProgress: Progress): Promise<Engine> {
  engine ??= (async () => {
    const dir = await ensureSupertonicFiles(cacheDir, onProgress)
    onProgress({ phase: 'load' })
    const open = (name: string): Promise<ort.InferenceSession> => ort.InferenceSession.create(join(dir, 'onnx', name), sessionOptions())
    const [duration, encoder, estimator, vocoder] = await Promise.all([
      open('duration_predictor.onnx'),
      open('text_encoder.onnx'),
      open('vector_estimator.onnx'),
      open('vocoder.onnx')
    ])
    const indexer = JSON.parse(readFileSync(join(dir, 'onnx', 'unicode_indexer.json'), 'utf8')) as number[]
    return { dir, indexer, duration, encoder, estimator, vocoder }
  })()
  engine.catch(() => {
    engine = null
  })
  return engine
}

function styleOf(dir: string, voice: SupertonicVoice): Style {
  const known = styles.get(voice)
  if (known) return known
  const raw = JSON.parse(readFileSync(join(dir, 'voice_styles', `${voice.slice(3).toUpperCase()}.json`), 'utf8')) as Record<
    'style_ttl' | 'style_dp',
    { data: number[][][]; dims: number[] }
  >
  const tensor = (s: { data: number[][][]; dims: number[] }): ort.Tensor => new ort.Tensor('float32', Float32Array.from(s.data.flat(2)), s.dims)
  const style = { ttl: tensor(raw.style_ttl), dp: tensor(raw.style_dp) }
  styles.set(voice, style)
  return style
}

const ones = (n: number): ort.Tensor => new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n])
const scalar = (n: number): ort.Tensor => new ort.Tensor('float32', Float32Array.of(n), [1])

function gaussian(n: number): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
  return out
}

async function sayPiece(e: Engine, text: string, style: Style, speed: number): Promise<Float32Array> {
  const ids = supertonicIds(supertonicText(text), e.indexer)
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length])
  const text_mask = ones(ids.length)
  const { duration } = await e.duration.run({ text_ids, style_dp: style.dp, text_mask })
  const { text_emb } = await e.encoder.run({ text_ids, style_ttl: style.ttl, text_mask })
  const samples = Math.floor((Number(duration.data[0]) / (BASE_SPEED * speed)) * SUPERTONIC_SAMPLE_RATE)
  const frames = Math.max(1, Math.ceil(samples / FRAME_SAMPLES))
  const latent_mask = ones(frames)
  const total_step = scalar(STEPS)
  let latent = new ort.Tensor('float32', gaussian(LATENT_DIM * frames), [1, LATENT_DIM, frames])
  for (let step = 0; step < STEPS; step++) {
    const r = await e.estimator.run({
      noisy_latent: latent,
      text_emb,
      style_ttl: style.ttl,
      text_mask,
      latent_mask,
      total_step,
      current_step: scalar(step)
    })
    latent = r.denoised_latent as typeof latent
  }
  const { wav_tts } = await e.vocoder.run({ latent })
  return (wav_tts.data as Float32Array).slice(0, samples)
}

export async function synthesizeSupertonic(
  text: string,
  voice: SupertonicVoice,
  speed: number,
  onProgress: Progress
): Promise<{ samples: Float32Array; chunks: number }> {
  const e = await loadSupertonic(onProgress)
  const style = styleOf(e.dir, voice)
  const pieces = splitForSpeech(text).filter((p) => /[\p{L}\p{N}]/u.test(p))
  const parts: Float32Array[] = []
  for (let i = 0; i < pieces.length; i++) {
    onProgress({ phase: 'synthesize', progress: i / pieces.length })
    parts.push(await sayPiece(e, pieces[i], style, speed))
  }
  onProgress({ phase: 'synthesize', progress: 1 })
  return { samples: withNoiseFloor(concatSamples(parts, SENTENCE_GAP_SAMPLES), LEAD_IN_SAMPLES), chunks: pieces.length }
}
