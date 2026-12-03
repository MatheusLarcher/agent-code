import { useCallback, useEffect, useState } from 'react'
import type { BackupStatusDto } from '@shared/backup'

/** O estado da rotina de backup, atualizado a cada mudança que o main avisa. */
export function useBackupStatus(): { status: BackupStatusDto | null; refresh: () => Promise<void> } {
  const [status, setStatus] = useState<BackupStatusDto | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setStatus(await window.api.backupStatus())
    } catch {
      // Sem resposta do main: a tela mostra o que já tinha.
    }
  }, [])

  useEffect(() => {
    void refresh()
    // `?.`: telas de teste montam o App com uma API parcial.
    return window.api.onBackupChanged?.((next) => setStatus(next))
  }, [refresh])

  return { status, refresh }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** "hoje às 14:20", "ontem às 09:05" ou "02/12 às 18:00". */
export function whenText(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (!Number.isFinite(date.valueOf())) return iso
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const day = (value: Date): string => value.toLocaleDateString('pt-BR')
  const today = new Date(now)
  const yesterday = new Date(now - 24 * 60 * 60 * 1000)
  if (day(date) === day(today)) return `hoje às ${time}`
  if (day(date) === day(yesterday)) return `ontem às ${time}`
  return `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${time}`
}

/** Dia AAAA-MM-DD do nome do arquivo → "03/12/2026". */
export function dayText(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : day
}
