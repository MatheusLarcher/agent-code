import { execFile } from 'node:child_process'

/** O que vale para `app_rodar_como_admin` no Windows e no Linux (adminRun.ts / adminRunLinux.ts). */

export const ADMIN_SCRIPT_MAX = 20_000
export const ADMIN_OUTPUT_MAX = 30_000
export const ADMIN_TIMEOUT_DEFAULT_S = 120
export const ADMIN_TIMEOUT_MAX_S = 600

export interface AdminRunInput {
  script: string
  motivo: string
  timeout_s?: number
}

export interface AdminRunReply {
  ok: boolean
  text: string
}

export interface ExecResult {
  code: number | null
  stderr: string
  timedOut: boolean
  /** O que o processo escreveu na saída (o Linux lê a saída do pkexec direto daqui). */
  stdout?: string
}

export type AdminExec = (file: string, args: string[], timeoutMs: number) => Promise<ExecResult>

/** Os últimos `max` caracteres, avisando quando cortou. */
export function capOutput(raw: string, max = ADMIN_OUTPUT_MAX): string {
  const s = raw.replace(/^﻿/, '').replace(/\s+$/, '')
  if (!s) return '(o script não escreveu nada)'
  if (s.length <= max) return s
  return `[saída cortada: mostrando os últimos ${max} de ${s.length} caracteres]\n${s.slice(-max)}`
}

export const timeoutDe = (input: AdminRunInput): number => Math.min(input.timeout_s ?? ADMIN_TIMEOUT_DEFAULT_S, ADMIN_TIMEOUT_MAX_S)

/** Roda e espera; nunca lança (falha vira `code`/`stderr`). */
export const defaultExec: AdminExec = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { code?: number | string; killed?: boolean }) | null
      resolve({
        code: e ? (typeof e.code === 'number' ? e.code : null) : 0,
        stderr: String(stderr ?? '') || (e && typeof e.code !== 'number' ? e.message : ''),
        timedOut: Boolean(e?.killed),
        stdout: String(stdout ?? '')
      })
    })
  })
