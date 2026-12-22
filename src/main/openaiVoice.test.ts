// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import type { AddressInfo } from 'node:net'
import { openaiVoiceError, speakOpenAI } from './openaiVoice'

let server: WebSocketServer | null = null
afterEach(() => server?.close())

/** Fake Realtime server: says `transcript`, then ends with `status`. */
async function fake(transcript: string, status = 'completed', error?: object): Promise<{ url: string; got: Array<Record<string, never>> }> {
  const got: Array<Record<string, never>> = []
  server = new WebSocketServer({ port: 0 })
  server.on('connection', (ws) => {
    const send = (e: object): void => ws.send(JSON.stringify(e))
    send({ type: 'session.created' })
    ws.on('message', (m) => {
      const e = JSON.parse(m.toString())
      got.push(e)
      if (e.type === 'session.update') send(error ? { type: 'error', error } : { type: 'session.updated' })
      else {
        send({ type: 'response.output_audio.delta', delta: Buffer.from([1, 0, 2, 0]).toString('base64') })
        send({ type: 'response.output_audio_transcript.done', transcript })
        send({ type: 'response.done', response: { status } })
      }
    })
  })
  await new Promise((r) => server!.once('listening', r))
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, got }
}
const opts = { apiKey: 'sk-x', voice: 'marin', speed: 2 }

describe('speakOpenAI', () => {
  it('devolve o áudio e prende a velocidade ao limite da API', async () => {
    const { url, got } = await fake('Olá, tudo certo.')
    expect([...(await speakOpenAI('Olá, tudo certo.', opts, url))]).toEqual([1, 0, 2, 0])
    expect(got[0]).toMatchObject({ session: { audio: { output: { voice: 'marin', speed: 1.5 } } } })
  })

  it('recusa quando o modelo responde em vez de ler', async () => {
    const { url } = await fake('Claro! Aqui vai uma piada.')
    await expect(speakOpenAI('Me conte sobre o servidor de produção.', opts, url)).rejects.toThrow('não leu o texto')
  })

  it('erro do servidor vira mensagem clara', async () => {
    const { url } = await fake('', 'completed', { code: 'insufficient_quota', message: 'x' })
    await expect(speakOpenAI('Olá.', opts, url)).rejects.toThrow('sem saldo')
    expect(openaiVoiceError(undefined, 401, 'x')).toContain('não foi aceita')
  })
})
