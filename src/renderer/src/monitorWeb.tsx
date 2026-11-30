/**
 * O Monitor de memórias no navegador do PC (CHECKLIST 4.1): a MESMA tela do app, com um `window.api`
 * mínimo que pede os dados ao servidor local do app (monitorWeb.ts) e recebe as escolhas ao vivo por
 * SSE. A chave vem no link e fica num cookie; aqui não há acesso a nada além do Monitor.
 */
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { MonitorMemorias } from './monitorMemorias/MonitorMemorias'
import './styles.css'

const pedir = async <T,>(caminho: string): Promise<T> => {
  const r = await fetch(caminho, { credentials: 'same-origin' })
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return (await r.json()) as T
}

;(window as unknown as { api: Partial<Window['api']> }).api = {
  getMonitorMemorias: () => pedir('/api/historico'),
  getGrafoMonitor: () => pedir('/api/grafo'),
  getResumoMonitor: () => pedir('/api/resumo'),
  // Abrir registro de teste usa a janela de arquivos do app: no navegador, não.
  abrirRegistroMonitor: async () => null,
  onMonitorMemorias: (cb: (e: ExecucaoMonitor) => void) => {
    const fonte = new EventSource('/api/eventos')
    fonte.onmessage = (m) => cb(JSON.parse(m.data) as ExecucaoMonitor)
    return () => fonte.close()
  }
}
// O link com a chave não fica na barra nem no histórico do navegador (o cookie já guardou).
history.replaceState(null, '', '/')

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div style={{ display: 'flex', height: '100vh' }}>
      <MonitorMemorias />
    </div>
  </React.StrictMode>
)
