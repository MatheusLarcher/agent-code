// Junta o projeto medstone no edgestone (o repositório foi renomeado em 01/12/2026), no banco do
// Agent Code: memórias, pasta do projeto neste PC, conversas e quadro.
//
// - Memórias: cada memória ativa em `medstone/` vira `edgestone/` (cria a nova com `tema: edgestone`
//   e aposenta a antiga, pelo mesmo caminho de gravação do app). As que citam a pasta antiga em
//   project_cwd passam a citar a nova. O app reprojeta os arquivos .md ao abrir.
// - Conversas: os projetos com pasta medstone (em qualquer PC) passam a ter a pasta edgestone NESTE PC.
// - Quadro e tarefas com a pasta antiga passam para a nova.
//
// Sem `--aplicar` só mostra o que faria. Feche o Agent Code antes de aplicar.
//
//   read -rs AGENT_CODE_NUVEM_URL && export AGENT_CODE_NUVEM_URL   (a string de conexão do Neon)
//   npx esbuild scripts/banco/juntar-projetos.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/banco/.juntar.tmp.mjs
//   node scripts/banco/.juntar.tmp.mjs            # mostra
//   node scripts/banco/.juntar.tmp.mjs --aplicar  # grava
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { PostgresRepository } from '../../src/main/persistence/postgresRepository'
import type { MemoryEntry } from '../../src/main/persistence/types'

const DE = 'medstone'
const PARA = 'edgestone'
// De outro PC (ex.: rodar no Windows pelo Mac): AGENT_CODE_PASTA_DE / _PARA com os caminhos do Mac e
// AGENT_CODE_ESTE_PC com o installationId dele; a sincronização leva o resultado para a nuvem.
const PASTA_DE = process.env.AGENT_CODE_PASTA_DE ?? join(homedir(), 'projetos', DE)
const PASTA_PARA = process.env.AGENT_CODE_PASTA_PARA ?? join(homedir(), 'projetos', PARA)
const aplicar = process.argv.includes('--aplicar')

const url = process.env.AGENT_CODE_NUVEM_URL
if (!url) {
  console.error('Defina AGENT_CODE_NUVEM_URL (veja o topo do arquivo).')
  process.exit(2)
}
// Banco de teste local (127.0.0.1) não disputa com o app: a trava de app aberto é só para a nuvem.
const bancoLocal = ['127.0.0.1', 'localhost'].includes(new URL(url).hostname)
if (aplicar && !bancoLocal) {
  let aberto = false
  try {
    execFileSync('pgrep', ['-f', '/Agent Code.app/Contents/MacOS/Agent Code'], { stdio: 'ignore' })
    aberto = true
  } catch {
    // pgrep sem resultado: app fechado.
  }
  if (aberto) {
    console.error('Feche o Agent Code antes de aplicar (ele grava no mesmo banco).')
    process.exit(2)
  }
}
const esteMac: string = process.env.AGENT_CODE_ESTE_PC ??
  JSON.parse(readFileSync(join(homedir(), 'Library', 'Application Support', 'agent-code-desktop', 'storage-bootstrap.json'), 'utf8')).installationId
if (!esteMac) throw new Error('installationId deste PC não encontrado.')

// A string do Neon aponta para "neondb"; o banco do app é "agent-code".
const alvo = new URL(url)
alvo.pathname = '/agent-code'
alvo.searchParams.delete('sslmode')
alvo.searchParams.delete('channel_binding')
const config = { connectionString: alvo.toString(), ssl: bancoLocal ? false : { rejectUnauthorized: true } }
const pool = new pg.Pool(config)
const repo = new PostgresRepository(pool, config, esteMac, 'juntar-projetos')
// Só o caminho de gravação de memória (writeMemoryEntry); sem o feed de mudanças do app.
;(repo as unknown as { initialized: boolean }).initialized = true

const novoCorpo = (corpo: string): string => corpo.replace(new RegExp(`^(tema|topic):\\s*${DE}\\s*$`, 'mi'), `$1: ${PARA}`)
const novaPasta = (cwd: string | null): string | null => (cwd === PASTA_DE ? PASTA_PARA : cwd)

try {
  console.log(aplicar ? '== APLICANDO ==' : '== SÓ MOSTRANDO (use --aplicar para gravar) ==')
  console.log(`Este PC: ${esteMac}\n`)

  // ---- memórias ----
  const todas = await repo.listMemoryEntries()
  const porCaminho = new Map(todas.map((m) => [m.relPath.toLowerCase(), m]))
  const mover = todas.filter((m) => m.status === 'active' && m.relPath.toLowerCase().startsWith(`${DE}/`))
  const ajustar = todas.filter((m) => m.status === 'active' && !m.relPath.toLowerCase().startsWith(`${DE}/`) &&
    (m.projectCwd === PASTA_DE || novoCorpo(m.body) !== m.body))
  console.log(`Memórias a mover de ${DE}/ para ${PARA}/: ${mover.length}`)
  console.log(`Outras memórias que citam o tema/pasta antigos: ${ajustar.length}`)
  let movidas = 0
  const conflitos: string[] = []
  for (const m of mover) {
    const destino = `${PARA}/${m.relPath.slice(DE.length + 1)}`
    if (porCaminho.has(destino.toLowerCase())) {
      conflitos.push(`${m.relPath} → ${destino} já existe`)
      continue
    }
    if (!aplicar) continue
    const nova: MemoryEntry = await repo.writeMemoryEntry({
      relPath: destino, title: m.title, hook: m.hook, scope: m.scope, projectCwd: novaPasta(m.projectCwd), domain: m.domain,
      body: novoCorpo(m.body), status: 'active', originConversationId: m.originConversationId, originMessageId: m.originMessageId,
      originAgent: 'juntar-projetos', supersedesId: m.supersedesId, expectedRevision: 0
    })
    await repo.writeMemoryEntry({
      relPath: m.relPath, title: m.title, hook: m.hook, scope: m.scope, projectCwd: m.projectCwd, domain: m.domain, body: m.body,
      status: 'retired', originConversationId: m.originConversationId, originMessageId: m.originMessageId,
      originAgent: 'juntar-projetos', supersedesId: nova.id, expectedRevision: m.revision
    })
    movidas++
  }
  for (const m of ajustar) {
    if (!aplicar) continue
    await repo.writeMemoryEntry({
      relPath: m.relPath, title: m.title, hook: m.hook, scope: m.scope, projectCwd: novaPasta(m.projectCwd), domain: m.domain,
      body: novoCorpo(m.body), status: 'active', originConversationId: m.originConversationId, originMessageId: m.originMessageId,
      originAgent: m.originAgent, supersedesId: m.supersedesId, expectedRevision: m.revision
    })
  }
  for (const c of conflitos) console.log(`  CONFLITO (ficou como estava): ${c}`)

  // ---- pasta do projeto neste PC (conversas) ----
  const projetos = (await pool.query<{ project_id: string; signature: string; caminhos: string }>(
    `SELECT pd.project_id, MIN(pd.signature) AS signature, string_agg(pd.local_path, ' | ') AS caminhos
       FROM project_devices pd
      WHERE pd.local_path ~* $1
      GROUP BY pd.project_id`,
    [`[\\\\/]${DE}[^\\\\/]*$`]
  )).rows
  console.log(`\nProjetos com pasta ${DE} (em qualquer PC): ${projetos.length}`)
  for (const p of projetos) console.log(`  ${p.project_id}: ${p.caminhos}`)
  const convs = (await pool.query<{ n: string }>(
    'SELECT COUNT(*) AS n FROM conversations WHERE project_id::text = ANY($1::text[]) AND deleted_at IS NULL',
    [projetos.map((p) => p.project_id)]
  )).rows[0]?.n ?? '0'
  console.log(`Conversas desses projetos: ${convs} — passam a abrir em ${PASTA_PARA} neste PC.`)

  // ---- quadro e tarefas ----
  const quadro = (await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM board_items WHERE project_cwd = $1', [PASTA_DE])).rows[0].n
  const tarefas = (await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM tasks WHERE project_cwd = $1', [PASTA_DE])).rows[0].n
  console.log(`Cartões do quadro com a pasta antiga: ${quadro}; tarefas: ${tarefas}`)

  if (aplicar) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      for (const p of projetos) {
        await client.query(
          `INSERT INTO project_devices(project_id, installation_id, local_path, signature)
           VALUES($1, $2, $3, $4)
           ON CONFLICT(project_id, installation_id) DO UPDATE SET local_path = EXCLUDED.local_path, updated_at = clock_timestamp()`,
          [p.project_id, esteMac, PASTA_PARA, p.signature]
        )
      }
      await client.query(
        `UPDATE conversation_device_state SET state = jsonb_set(state::jsonb, '{cwd}', to_jsonb($3::text)), revision = revision + 1, updated_at = clock_timestamp()
          WHERE installation_id = $1 AND state->>'cwd' = $2`,
        [esteMac, PASTA_DE, PASTA_PARA]
      )
      await client.query('UPDATE board_items SET project_cwd = $2, updated_at = clock_timestamp() WHERE project_cwd = $1', [PASTA_DE, PASTA_PARA])
      await client.query('UPDATE tasks SET project_cwd = $2, updated_at = clock_timestamp() WHERE project_cwd = $1', [PASTA_DE, PASTA_PARA])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
    console.log(`\nFeito: ${movidas} memória(s) movida(s), ${ajustar.length} ajustada(s), ${projetos.length} projeto(s) apontando para ${PASTA_PARA}.`)
    console.log('Abra o Agent Code: ele reescreve os arquivos das memórias e a barra lateral já junta as conversas.')
  }
} finally {
  await pool.end()
}
