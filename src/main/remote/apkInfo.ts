import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { extractVersion } from '../../shared/appVersion'

/** O que o celular precisa saber do APK que o PC serve em /download. `version` vem do nome do arquivo
 *  (`...-0.1.233-release.apk`); sem versão no nome, null — o app então não oferece atualização. */
export interface ApkInfo {
  available: boolean
  name?: string
  size?: number
  version: string | null
}

export async function apkInfo(apkPath: string): Promise<ApkInfo> {
  try {
    const s = await stat(apkPath)
    if (!s.isFile()) return { available: false, version: null }
    const name = basename(apkPath)
    return { available: true, name, size: s.size, version: extractVersion(name) }
  } catch {
    return { available: false, version: null }
  }
}
