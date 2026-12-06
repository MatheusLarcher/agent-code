/** Versões "major.minor.patch" do app: lê o número de um texto e compara. Sem dependência (vale no PC e no celular). */

const VERSION_RE = /(\d+)\.(\d+)\.(\d+)/

/** "AgentCode-celular-0.1.233-release.apk" → "0.1.233"; sem versão no texto, null. */
export function extractVersion(text: string): string | null {
  const m = VERSION_RE.exec(text)
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null
}

/** true só quando `candidate` é estritamente mais nova que `current`; versão ilegível nunca oferece atualização. */
export function isNewerVersion(candidate: string | null | undefined, current: string | null | undefined): boolean {
  const a = candidate ? VERSION_RE.exec(candidate) : null
  const b = current ? VERSION_RE.exec(current) : null
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i])
    if (d !== 0) return d > 0
  }
  return false
}
