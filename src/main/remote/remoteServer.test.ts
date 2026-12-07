import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { get, request, type IncomingMessage } from 'node:http'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir, hostname } from 'node:os'
import { RemoteServer } from './remoteServer'
import type { PermissionResponse, RemoteConversation } from '../../shared/ipc'

// Drive the LAN bridge over real HTTP (node:http, not jsdom fetch) so we verify
// auth, the JSON routes and the live SSE stream end‑to‑end.

const inbound: Array<{ convId: string; text: string }> = []
const permissionResponses: Array<{ convId: string; res: PermissionResponse }> = []
const server = new RemoteServer({
  onInbound: (convId, text) => inbound.push({ convId, text }),
  apkPath: () => 'C:/nonexistent/agent-remote.apk',
  wwwDir: () => 'C:/nonexistent/www',
  onPermissionResponse: (convId, res) => permissionResponses.push({ convId, res }),
  officeAgentFile: async (name) => (name === 'central.glb' ? new Uint8Array([1, 2, 3]) : null),
  projectColors: (cwds) => Object.fromEntries(cwds.map((cwd) => [cwd, { hex: '#0fa3e0', source: 'marca' as const }])),
  tarefas: () => [{ id: 't1', convId: 'c1', titulo: 'Dólar' }]
})

let base = ''
let token = ''
let filePath = ''
let conv: RemoteConversation

beforeAll(async () => {
  const info = await server.start()
  token = info.token
  base = `http://127.0.0.1:${info.port}`
  // A real file "written" by the agent (referenced via a Write tool-use) so the
  // /api/file download allowlist accepts it.
  const dir = mkdtempSync(join(tmpdir(), 'agent-remote-'))
  filePath = join(dir, 'relatorio.pdf')
  writeFileSync(filePath, 'conteúdo do arquivo gerado')
  // A source file written during work must NOT be downloadable.
  const srcPath = join(dir, 'codigo.ts')
  writeFileSync(srcPath, 'export const x = 1')
  conv = {
    id: 'c1',
    title: 'Conversa',
    cwd: '/proj',
    busy: false,
    connected: true,
    updatedAt: 2,
    messages: [
      { kind: 'user', id: 'u1', text: 'oi' },
      {
        kind: 'tool-use',
        id: 't1',
        name: 'Write',
        input: { file_path: filePath, content: 'x' },
        parentToolUseId: null
      },
      {
        kind: 'tool-use',
        id: 't2',
        name: 'Write',
        input: { file_path: srcPath, content: 'export const x = 1' },
        parentToolUseId: null
      }
    ],
    questions: [{ id: 'u1', text: 'oi', position: 0 }]
  }
  server.setState({ conversations: [conv] })
})

afterAll(async () => {
  await server.stop()
})

function getJson(path: string): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    get(base + path, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: body ? JSON.parse(body) : null }))
    }).on('error', reject)
  })
}

function postJson(path: string, payload: unknown): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload)
    const req = request(
      base + path,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } },
      (res) => {
        let body = ''
        res.on('data', (d) => (body += d))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: body ? JSON.parse(body) : null }))
      }
    )
    req.on('error', reject)
    req.write(data)
    req.end()
  })
}

async function waitFor(cond: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timeout')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('RemoteServer — ponte LAN', () => {
  it('reutiliza o mesmo token persistido após parar e iniciar uma nova ponte', async () => {
    let persisted = ''
    const deps = {
      onInbound: () => undefined,
      apkPath: () => 'C:/nonexistent/agent-remote.apk',
      wwwDir: () => 'C:/nonexistent/www',
      loadToken: () => persisted,
      saveToken: (token: string) => {
        persisted = token
      }
    }
    const first = new RemoteServer(deps)
    const firstInfo = await first.start()
    await first.stop()

    const second = new RemoteServer(deps)
    const secondInfo = await second.start()
    await second.stop()

    expect(persisted).toBe(firstInfo.token)
    expect(secondInfo.token).toBe(firstInfo.token)
  })

  it('troca uma única vez o token do formato antigo (vazou em log), depois mantém o novo', async () => {
    let persisted = 'a'.repeat(32) // formato gerado antes da v0.1.135
    const deps = {
      onInbound: () => undefined,
      apkPath: () => 'C:/nonexistent/agent-remote.apk',
      wwwDir: () => 'C:/nonexistent/www',
      loadToken: () => persisted,
      saveToken: (token: string) => {
        persisted = token
      }
    }
    const first = new RemoteServer(deps)
    const firstInfo = await first.start()
    await first.stop()
    expect(firstInfo.token).not.toBe('a'.repeat(32))
    expect(persisted).toBe(firstInfo.token)

    const second = new RemoteServer(deps)
    const secondInfo = await second.start()
    await second.stop()
    expect(secondInfo.token).toBe(firstInfo.token)
  })

  it('token escolhido à mão (fora do formato gerado) não é trocado', async () => {
    const deps = {
      onInbound: () => undefined,
      apkPath: () => 'C:/nonexistent/agent-remote.apk',
      wwwDir: () => 'C:/nonexistent/www',
      loadToken: () => 'devtoken',
      saveToken: () => undefined
    }
    const s = new RemoteServer(deps)
    const info = await s.start()
    await s.stop()
    expect(info.token).toBe('devtoken')
  })

  it('exige token nas rotas /api', async () => {
    const r = await getJson('/api/state')
    expect(r.status).toBe(401)
  })

  it('/api/state lista conversas (resumo, sem mensagens)', async () => {
    const r = await getJson(`/api/state?token=${token}`)
    expect(r.status).toBe(200)
    const convs = (r.json as { conversations: Array<{ id: string; messageCount: number; messages?: unknown; queued?: { text: string }[]; questions?: Array<{ id: string }> }> }).conversations
    expect(convs).toHaveLength(1)
    expect(convs[0].id).toBe('c1')
    expect(convs[0].messageCount).toBe(3)
    expect(convs[0].messages).toBeUndefined()
    expect(convs[0].queued).toEqual([])
    expect(convs[0].questions?.[0].id).toBe('u1')
  })

  it('/api/state: sem `paged=1` o catálogo é o de sempre; com `paged=1` vem a página de conversas', async () => {
    const legacy = (await getJson(`/api/state?token=${token}`)).json as { conversationPage?: unknown }
    expect(legacy.conversationPage).toBeUndefined()
    const paged = (await getJson(`/api/state?token=${token}&paged=1`)).json as { conversations: Array<{ id: string }>; conversationPage?: { nextCursor: string | null } }
    expect(paged.conversations.map((c) => c.id)).toEqual(['c1'])
    expect(paged.conversationPage).toBeDefined()
    const bad = await getJson(`/api/conversations?token=${token}&before=%%%`)
    expect(bad.status).toBe(400)
  })

  it('/api/state devolve pcName igual ao hostname do Windows', async () => {
    const r = await getJson(`/api/state?token=${token}`)
    expect(r.status).toBe(200)
    const state = r.json as { pcName?: string }
    expect(state.pcName).toBe(hostname())
    expect(state.pcName).toBeTruthy()
  })

  it('/api/state devolve projectColors pelos cwds das conversas', async () => {
    const r = await getJson(`/api/state?token=${token}`)
    expect((r.json as { projectColors?: unknown }).projectColors).toEqual({ '/proj': { hex: '#0fa3e0', source: 'marca' } })
  })

  it('/api/state devolve as tarefas do agendador (a bolinha do celular)', async () => {
    const r = await getJson(`/api/state?token=${token}`)
    expect((r.json as { tarefas?: unknown }).tarefas).toEqual([{ id: 't1', convId: 'c1', titulo: 'Dólar' }])
  })

  it('/api/history devolve as mensagens da conversa (conversa curta: todas)', async () => {
    const r = await getJson(`/api/history?token=${token}&conv=c1`)
    expect(r.status).toBe(200)
    const msgs = (r.json as { messages: Array<{ text: string }> }).messages
    expect(msgs).toHaveLength(3)
    expect(msgs[0].text).toBe('oi')
  })

  it('/api/history manda só a última página (30) e diz que há mais antigas; `before=` traz a página anterior', async () => {
    const longConv: RemoteConversation = {
      id: 'clong',
      title: 'Conversa longa',
      cwd: '/proj',
      busy: false,
      connected: true,
      updatedAt: 3,
      // 120 mensagens — só as 90..119 (as ÚLTIMAS 30) devem voltar.
      messages: Array.from({ length: 120 }, (_, i) => ({ kind: 'user', id: `m${i}`, text: `msg ${i}` }))
    }
    // setState SUBSTITUI o snapshot inteiro — soma à conversa `c1` existente
    // (não troca por ela) para não quebrar os testes seguintes que dependem dela.
    server.setState({ conversations: [conv, longConv] })
    const r = await getJson(`/api/history?token=${token}&conv=clong`)
    expect(r.status).toBe(200)
    const page = r.json as { messages: Array<{ text: string }>; hasOlder: boolean }
    expect(page.messages).toHaveLength(30)
    expect(page.messages[0].text).toBe('msg 90')
    expect(page.messages[29].text).toBe('msg 119')
    expect(page.hasOlder).toBe(true)
    const older = (await getJson(`/api/history?token=${token}&conv=clong&before=m90`)).json as { messages: Array<{ text: string }>; hasOlder: boolean }
    expect(older.messages[0].text).toBe('msg 60')
    expect(older.messages[29].text).toBe('msg 89')
    expect(older.hasOlder).toBe(true)
    const first = (await getJson(`/api/history?token=${token}&conv=clong&before=m20`)).json as { messages: unknown[]; hasOlder: boolean }
    expect(first.messages).toHaveLength(20)
    expect(first.hasOlder).toBe(false)
    const capped = (await getJson(`/api/history?token=${token}&conv=clong&limit=100`)).json as { messages: unknown[] }
    expect(capped.messages).toHaveLength(100)
  })

  it('/api/history vai LEVE (ferramenta cortada, light) e /api/history-details devolve a inteira', async () => {
    const big = 'y'.repeat(4000)
    const heavyConv: RemoteConversation = {
      id: 'cheavy',
      title: 'Pesada',
      cwd: '/proj',
      busy: false,
      connected: true,
      updatedAt: 4,
      messages: [
        { kind: 'user', id: 'u1', text: 'faz' },
        { kind: 'tool-use', id: 't1', name: 'Write', input: { file_path: 'C:/proj/a.ts', content: big }, parentToolUseId: null, result: { isError: false, text: big } },
        { kind: 'assistant-text', id: 'a1', text: big, final: true, answer: true }
      ]
    }
    server.setState({ conversations: [conv, heavyConv] })
    const light = (await getJson(`/api/history?token=${token}&conv=cheavy`)).json as { messages: Array<{ id: string; light?: boolean; text?: string; input?: { content: string } }> }
    expect(light.messages.map((m) => m.id)).toEqual(['u1', 't1', 'a1'])
    expect(light.messages[1].light).toBe(true)
    expect(light.messages[1].input?.content.length).toBeLessThan(500)
    expect(light.messages[2].text).toHaveLength(4000) // a resposta vai inteira
    const full = (await getJson(`/api/history?token=${token}&conv=cheavy&full=1`)).json as { messages: Array<{ light?: boolean }> }
    expect(full.messages[1].light).toBeUndefined()
    const details = (await getJson(`/api/history-details?token=${token}&conv=cheavy&ids=t1,nope`)).json as { messages: Array<{ id: string; light?: boolean; input: { content: string } }> }
    expect(details.messages).toHaveLength(1)
    expect(details.messages[0].id).toBe('t1')
    expect(details.messages[0].light).toBeUndefined()
    expect(details.messages[0].input.content).toHaveLength(4000)
    expect((await getJson(`/api/history-details?token=${token}&conv=cheavy`)).status).toBe(400)
  })

  it('/api/history com conversa inexistente devolve lista vazia (sem erro)', async () => {
    const r = await getJson(`/api/history?token=${token}&conv=inexistente`)
    expect(r.status).toBe(200)
    expect((r.json as { messages: unknown[] }).messages).toEqual([])
  })

  it('/api/history-window devolve uma janela centrada na pergunta', async () => {
    server.setState({ conversations: [conv] })
    const r = await getJson(`/api/history-window?token=${token}&conv=c1&message=u1`)
    expect(r.status).toBe(200)
    expect((r.json as { targetId: string }).targetId).toBe('u1')
    expect((r.json as { messages: Array<{ id: string }> }).messages.some((m) => m.id === 'u1')).toBe(true)
    expect(r.json as object).toMatchObject({ hasOlder: false, hasNewer: false })
  })

  it('POST /api/send encaminha o comando via onInbound', async () => {
    const r = await postJson(`/api/send?token=${token}`, { convId: 'c1', text: 'rode os testes' })
    expect(r.status).toBe(200)
    expect(inbound).toContainEqual({ convId: 'c1', text: 'rode os testes' })
  })

  it('POST /api/send sem token é rejeitado (401)', async () => {
    const r = await postJson('/api/send', { convId: 'c1', text: 'oi' })
    expect(r.status).toBe(401)
  })

  it('POST /api/send valida campos obrigatórios', async () => {
    const r = await postJson(`/api/send?token=${token}`, { convId: 'c1' })
    expect(r.status).toBe(400)
  })

  it('POST /api/permission-respond resolve um Allow/Deny simples de ferramenta', async () => {
    const r = await postJson(`/api/permission-respond?token=${token}`, {
      convId: 'c1',
      id: 'perm1',
      behavior: 'allow',
      always: true
    })
    expect(r.status).toBe(200)
    expect(permissionResponses).toContainEqual({
      convId: 'c1',
      res: { id: 'perm1', behavior: 'allow', always: true, message: undefined, answers: undefined }
    })
  })

  it('POST /api/permission-respond resolve um AskUserQuestion (com answers)', async () => {
    const answers = [{ header: 'Lib', question: 'Qual lib usar?', selected: ['Zod'] }]
    const r = await postJson(`/api/permission-respond?token=${token}`, {
      convId: 'c1',
      id: 'perm2',
      behavior: 'deny', // AskUserQuestion sempre volta como "deny" com a resposta em `answers`
      answers
    })
    expect(r.status).toBe(200)
    expect(permissionResponses).toContainEqual({
      convId: 'c1',
      res: { id: 'perm2', behavior: 'deny', always: false, message: undefined, answers }
    })
  })

  it('POST /api/permission-respond sem token é rejeitado (401)', async () => {
    const r = await postJson('/api/permission-respond', { convId: 'c1', id: 'x', behavior: 'allow' })
    expect(r.status).toBe(401)
  })

  it('POST /api/permission-respond valida campos obrigatórios', async () => {
    const before = permissionResponses.length
    const r = await postJson(`/api/permission-respond?token=${token}`, { convId: 'c1' })
    expect(r.status).toBe(400)
    expect(permissionResponses.length).toBe(before) // não chama o dep com dado incompleto
  })

  it('/api/office-agent entrega os bytes do modelo 3D (com token) e 404 no que não existe', async () => {
    const fetchBytes = (q: string): Promise<{ status: number; bytes: number[] }> =>
      new Promise((resolve, reject) => {
        get(`${base}/api/office-agent?${q}`, (res) => {
          const chunks: Buffer[] = []
          res.on('data', (d: Buffer) => chunks.push(d))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, bytes: [...Buffer.concat(chunks)] }))
        }).on('error', reject)
      })
    expect(await fetchBytes(`token=${token}&name=central.glb`)).toEqual({ status: 200, bytes: [1, 2, 3] })
    expect((await fetchBytes(`token=${token}&name=outro.glb`)).status).toBe(404)
    expect((await fetchBytes('name=central.glb')).status).toBe(401)
  })

  it('/api/file baixa um arquivo criado pelo agente', async () => {
    const r = await new Promise<{ status: number; body: string; disp: string }>((resolve, reject) => {
      get(`${base}/api/file?token=${token}&path=${encodeURIComponent(filePath)}`, (res) => {
        let body = ''
        res.on('data', (d) => (body += d))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body,
            disp: String(res.headers['content-disposition'] ?? '')
          })
        )
      }).on('error', reject)
    })
    expect(r.status).toBe(200)
    expect(r.body).toBe('conteúdo do arquivo gerado')
    expect(r.disp).toContain('relatorio.pdf')
  })

  it('/api/file baixa um arquivo exposto por marcador [[download:…]]', async () => {
    // A file the agent flagged in its text (e.g. a built artifact, any extension).
    const marked = join(filePath, '..', 'build.log')
    writeFileSync(marked, 'log do build')
    server.setState({
      conversations: [
        {
          id: 'c2',
          title: 'Build',
          cwd: '/proj',
          busy: false,
          connected: true,
          updatedAt: 3,
          messages: [{ kind: 'assistant-text', id: 'a1', text: `Pronto: [[download:${marked}]]` }]
        }
      ]
    })
    const status = await new Promise<number>((resolve, reject) => {
      get(`${base}/api/file?token=${token}&path=${encodeURIComponent(marked)}`, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }).on('error', reject)
    })
    expect(status).toBe(200)
  })

  it('/api/file autoriza um arquivo visto só via broadcast() — sem esperar setState() do renderer', async () => {
    // Simula a corrida real: o telefone recebe o evento pelo SSE (broadcast, no
    // processo principal) e tenta baixar ANTES do round-trip do renderer
    // (setState) acontecer. Não chamamos setState() aqui de propósito.
    const live = join(filePath, '..', 'ao-vivo.pdf')
    writeFileSync(live, 'gerado agora mesmo')
    server.broadcast('c1', { kind: 'assistant-text', id: 'a2', text: `Pronto: [[download:${live}]]`, final: true })

    const status = await new Promise<number>((resolve, reject) => {
      get(`${base}/api/file?token=${token}&path=${encodeURIComponent(live)}`, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }).on('error', reject)
    })
    expect(status).toBe(200)
  })

  it('/api/file recusa um arquivo de código (não é entregável)', async () => {
    const srcPath = join(filePath, '..', 'codigo.ts')
    const status = await new Promise<number>((resolve, reject) => {
      get(`${base}/api/file?token=${token}&path=${encodeURIComponent(srcPath)}`, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }).on('error', reject)
    })
    expect(status).toBe(403)
  })

  it('/api/file recusa caminho fora da allowlist (403)', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      get(`${base}/api/file?token=${token}&path=${encodeURIComponent('C:/Windows/system32/secret.txt')}`, (res) => {
        res.resume() // drain so the socket closes
        resolve(res.statusCode ?? 0)
      }).on('error', reject)
    })
    expect(status).toBe(403)
  })

  it('broadcast chega ao cliente SSE conectado', async () => {
    let buf = ''
    const req = get(`${base}/api/events?token=${token}`)
    const res = await new Promise<IncomingMessage>((resolve) => req.on('response', resolve))
    res.on('data', (d) => (buf += d.toString()))
    // The SSE client is registered synchronously while handling the request, so
    // once we have the response headers the broadcast is guaranteed delivered.
    server.broadcast('c1', { kind: 'status', id: 's1', text: 'compilando' })
    await waitFor(() => buf.includes('compilando'))
    expect(buf).toContain('"convId":"c1"')
    expect(buf).toContain('"text":"compilando"')
    req.destroy()
  })
})

describe('RemoteServer — um celular por PC + novas ações do celular', () => {
  const interrupts: string[] = []
  const modes: Array<{ convId: string; mode: string; on: boolean }> = []
  const actions: unknown[] = []
  let paired: { id: string; name: string; pairedAt: number } | null = null
  const srv = new RemoteServer({
    onInbound: () => undefined,
    apkPath: () => 'C:/nonexistent/agent-remote.apk',
    wwwDir: () => 'C:/nonexistent/www',
    onInterrupt: (id) => interrupts.push(id),
    onSetMode: (convId, mode, on) => modes.push({ convId, mode, on }),
    onConversationAction: (a) => actions.push(a),
    createSandboxDir: async () => ({ path: 'C:/sb/2026-10-16_22-15_aaaa' }),
    loadPairedDevice: () => paired,
    savePairedDevice: (d) => {
      paired = d
    }
  })
  let b = ''
  let tok = ''
  const call = (path: string, payload?: unknown): Promise<{ status: number; json: unknown }> =>
    new Promise((resolve, reject) => {
      const data = payload === undefined ? '' : JSON.stringify(payload)
      const req = request(
        b + path,
        {
          method: payload === undefined ? 'GET' : 'POST',
          headers: payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
        },
        (res) => {
          let body = ''
          res.on('data', (d) => (body += d))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, json: body ? JSON.parse(body) : null }))
        }
      )
      req.on('error', reject)
      if (data) req.write(data)
      req.end()
    })

  beforeAll(async () => {
    const info = await srv.start()
    tok = info.token
    b = `http://127.0.0.1:${info.port}`
    srv.setState({ conversations: [{ ...conv, id: 'c9' }], projects: ['/proj'] })
  })
  afterAll(async () => {
    await srv.stop()
  })

  it('o primeiro celular a chamar fica pareado; outro celular recebe 409; sem `dev` (cliente antigo) passa', async () => {
    expect((await call(`/api/state?token=${tok}&dev=fone-A&devname=Galaxy`)).status).toBe(200)
    expect(paired?.id).toBe('fone-A')
    expect(paired?.name).toBe('Galaxy')
    const other = await call(`/api/state?token=${tok}&dev=fone-B`)
    expect(other.status).toBe(409)
    expect((other.json as { error: string; pairedName: string }).pairedName).toBe('Galaxy')
    expect((await call(`/api/state?token=${tok}`)).status).toBe(200)
    expect(srv.info().pairedDevice?.id).toBe('fone-A')
  })

  it('POST /api/pair toma o lugar do celular anterior (é o gesto de escanear o QR); depois o antigo recebe 409', async () => {
    const r = await call(`/api/pair?token=${tok}&dev=fone-B`, { deviceId: 'fone-B', name: 'Pixel' })
    expect(r.status).toBe(200)
    expect((r.json as { replaced: string | null }).replaced).toBe('Galaxy')
    expect(paired?.id).toBe('fone-B')
    expect((await call(`/api/state?token=${tok}&dev=fone-A`)).status).toBe(409)
    expect((await call(`/api/state?token=${tok}&dev=fone-B`)).status).toBe(200)
  })

  it('unpair() libera: o celular despareado (que segue fazendo poll) NÃO se repareia sozinho; um novo pareia', async () => {
    srv.unpair()
    expect(paired).toBeNull()
    expect((await call(`/api/state?token=${tok}&dev=fone-B`)).status).toBe(409)
    expect(paired).toBeNull()
    expect((await call(`/api/state?token=${tok}&dev=fone-C`)).status).toBe(200)
    expect(paired?.id).toBe('fone-C')
  })

  it('/api/interrupt, /api/set-mode e /api/conversation chegam às deps com validação', async () => {
    expect((await call(`/api/interrupt?token=${tok}&dev=fone-C`, { convId: 'c9' })).status).toBe(200)
    expect(interrupts).toEqual(['c9'])
    expect((await call(`/api/interrupt?token=${tok}&dev=fone-C`, {})).status).toBe(400)

    expect((await call(`/api/set-mode?token=${tok}&dev=fone-C`, { convId: 'c9', mode: 'fast', on: true })).status).toBe(200)
    expect(modes).toEqual([{ convId: 'c9', mode: 'fast', on: true }])
    expect((await call(`/api/set-mode?token=${tok}&dev=fone-C`, { convId: 'c9', mode: 'turbo', on: true })).status).toBe(400)
    // Economico e loop foram removidos: não chegam mais às deps.
    expect((await call(`/api/set-mode?token=${tok}&dev=fone-C`, { convId: 'c9', mode: 'loop', on: true })).status).toBe(400)
    expect((await call(`/api/set-mode?token=${tok}&dev=fone-C`, { convId: 'c9', mode: 'economy', on: true })).status).toBe(400)
    expect(modes).toHaveLength(1)
    // Eco otimista no snapshot.
    const st = (await call(`/api/state?token=${tok}&dev=fone-C`)).json as { conversations: Array<{ id: string; fastMode?: boolean }> }
    expect(st.conversations.find((c) => c.id === 'c9')?.fastMode).toBe(true)

    const created = await call(`/api/conversation?token=${tok}&dev=fone-C`, { type: 'create', cwd: '/proj' })
    expect(created.status).toBe(200)
    expect(typeof (created.json as { convId: string }).convId).toBe('string')
    expect((await call(`/api/conversation?token=${tok}&dev=fone-C`, { type: 'create', cwd: '/nao-conhecido' })).status).toBe(400)
    expect((await call(`/api/conversation?token=${tok}&dev=fone-C`, { type: 'rename', convId: 'c9', title: 'Novo' })).status).toBe(200)
    expect((await call(`/api/conversation?token=${tok}&dev=fone-C`, { type: 'delete', convId: 'c9' })).status).toBe(200)
    expect(actions.map((a) => (a as { type: string }).type)).toEqual(['create', 'rename', 'delete'])
  })

  it('/api/conversation create com sandbox: o PC cria a subpasta nova e a conversa nasce nela', async () => {
    actions.length = 0
    const r = await call(`/api/conversation?token=${tok}&dev=fone-C`, { type: 'create', sandbox: true })
    expect(r.status).toBe(200)
    expect(actions).toEqual([{ type: 'create', cwd: 'C:/sb/2026-10-16_22-15_aaaa', convId: (r.json as { convId: string }).convId }])
  })

  it('/api/state expõe uso, projetos, celular pareado e estado do relay', async () => {
    srv.setRelayConnected(false, 'busy')
    const st = (await call(`/api/state?token=${tok}&dev=fone-C`)).json as {
      projects: string[]
      pairedDevice: { id: string }
      relayState: string
      usage: unknown
    }
    expect(st.projects).toEqual(['/proj'])
    expect(st.pairedDevice.id).toBe('fone-C')
    expect(st.relayState).toBe('busy')
    expect(st.usage).toEqual({})
    expect(srv.info().relayState).toBe('busy')
  })
})
