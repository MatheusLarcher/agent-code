/** Parakeet's files in the voice cache (see modelFiles.ts). */
import { ensureModelFiles, modelInstalled, type ModelRepo } from './modelFiles'
import { PARAKEET_FILES, PARAKEET_MODEL, PARAKEET_REVISION, type VoiceProgress } from './protocol'

const PARAKEET: ModelRepo = { repo: PARAKEET_MODEL, revision: PARAKEET_REVISION, files: Object.values(PARAKEET_FILES) }

/** Total download, for the notice and Settings (≈ 638 MB). */
export const PARAKEET_DOWNLOAD_BYTES = PARAKEET.files.reduce((n, f) => n + f.size, 0)

/** Every file is in the cache with its expected size. */
export const parakeetInstalled = (cacheDir: string): boolean => modelInstalled(cacheDir, PARAKEET)

/** Downloads what is missing; returns the model folder. */
export const ensureParakeetFiles = (cacheDir: string, onProgress: (p: VoiceProgress) => void): Promise<string> =>
  ensureModelFiles(cacheDir, PARAKEET, onProgress)
