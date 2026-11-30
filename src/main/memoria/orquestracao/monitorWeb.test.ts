// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MonitorWeb } from './monitorWeb'

const get = (url: string, headers: Record<string, string> = {}): Promise<{ status: number; corpo: string; cookie?: string }> =>
  new Promise((ok, falha) => {
    const r = request(url, { headers }, (res) => {
      let corpo = ''
      res.on('data', (c) => (corpo += c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, corpo, cookie: res.headers['set-cookie']?.[0] }))
    })
    r.on('error', falha)
    r.end()
  })

describe('Monitor no navegador (4.1)', () => {
  it('só com a chave; página e dados com o cookie; Host de fora e ../ recusados', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'mw-'))
    writeFileSync(join(pasta, 'monitor.html'), '<p>monitor</p>')
    const w = new MonitorWeb({ pastaPagina: () => pasta, historico: () => [{ id: 'x' }], grafo: async () => null, resumo: async () => ({ hoje: 1 }), ouvir: () => () => {} })
    const link = await w.link()
    const base = link.split('/?')[0]
    try {
      expect((await get(`${base}/`)).status).toBe(401)
      const pagina = await get(link)
      expect(pagina.status).toBe(200)
      expect(pagina.corpo).toContain('monitor')
      const cookie = pagina.cookie!.split(';')[0]
      expect(JSON.parse((await get(`${base}/api/historico`, { cookie })).corpo)).toEqual([{ id: 'x' }])
      expect((await get(`${base}/api/historico`, { cookie: 'mm=errada' })).status).toBe(401)
      expect((await get(`${base}/api/historico`, { cookie, host: 'malicioso.com' })).status).toBe(403)
      expect((await get(`${base}/..%2F..%2Fetc%2Fpasswd`, { cookie })).status).toBe(404)
    } finally {
      w.fechar()
    }
  })
})
