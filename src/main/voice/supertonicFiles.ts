/** Supertonic 3's files in the voice cache (see modelFiles.ts). The upstream
 *  project is archived: the pinned revision + sha256 keep it reproducible. */
import { ensureModelFiles, modelInstalled, type ModelRepo } from './modelFiles'
import type { VoiceProgress } from './protocol'

const SUPERTONIC: ModelRepo = {
  repo: 'Supertone/supertonic-3',
  revision: '3cadd1ee6394adea1bd021217a0e650ede09a323',
  files: [
    { name: 'onnx/duration_predictor.onnx', size: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
    { name: 'onnx/text_encoder.onnx', size: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
    { name: 'onnx/unicode_indexer.json', size: 277676, sha256: '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f' },
    { name: 'onnx/vector_estimator.onnx', size: 256534781, sha256: '883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c' },
    { name: 'onnx/vocoder.onnx', size: 101424195, sha256: '085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba' },
    { name: 'voice_styles/F1.json', size: 292046, sha256: 'bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2' },
    { name: 'voice_styles/F3.json', size: 290794, sha256: '12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab' },
    { name: 'voice_styles/M1.json', size: 291748, sha256: 'e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b' },
    { name: 'voice_styles/M3.json', size: 290198, sha256: 'ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b' }
  ]
}

export const supertonicInstalled = (cacheDir: string): boolean => modelInstalled(cacheDir, SUPERTONIC)

/** Downloads what is missing; returns the model folder. */
export const ensureSupertonicFiles = (cacheDir: string, onProgress: (p: VoiceProgress) => void): Promise<string> =>
  ensureModelFiles(cacheDir, SUPERTONIC, onProgress)
