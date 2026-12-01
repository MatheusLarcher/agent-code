// Medições dos ganhos do Linux (prompt 3 do plano Linux). Só roda no Linux.
//
//   node scripts/medir-linux.mjs                 → socket Unix × TCP + KVM + roteiro de GPU
//   node scripts/medir-linux.mjs --n 1000 --rodadas 5 --bin out/postgres/bin
//
// 1. Banco: sobe um cluster DESCARTÁVEL (pasta temporária) com o PostgreSQL embutido e
//    mede N gravações pequenas, uma por vez e esperando cada uma (como a fila de
//    gravação do app faz), pelo cliente `pg` do app: por TCP 127.0.0.1 e pelo socket
//    Unix. Alterna a ordem a cada rodada e compara as medianas. Critério: o socket só
//    fica no app se for >= 10% mais rápido.
// 2. Emulador: confere se /dev/kvm existe e se este usuário pode usá-lo.
// 3. Janela/Escritório 3D: só dá para medir no Kubuntu (o WSLg não é o KDE); imprime
//    o roteiro e o critério.
import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..')
const require = createRequire(join(REPO, 'package.json'))

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const N = Number(arg('n', '1000'))
const RODADAS = Number(arg('rodadas', '5'))
const BIN = resolve(REPO, arg('bin', 'out/postgres/bin'))
const CRITERIO = 0.10

if (process.platform !== 'linux') {
  console.error('Este script mede os ganhos do Linux; rode-o no Linux (ex.: na distro de build do WSL).')
  process.exit(1)
}

function run(file, args) {
  const r = spawnSync(file, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${file} ${args.join(' ')} falhou:\n${r.stdout}${r.stderr}`)
  return r.stdout
}

const mediana = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

async function gravar(pg, conexao) {
  const client = new pg.Client({ ...conexao, user: 'medir', database: 'postgres' })
  await client.connect()
  const payload = JSON.stringify({ texto: 'mensagem curta de teste', n: 0 })
  const t0 = process.hrtime.bigint()
  for (let i = 0; i < N; i++) {
    await client.query('INSERT INTO gravacoes(conteudo) VALUES ($1)', [payload])
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  await client.end()
  return ms
}

async function medirBanco() {
  if (!existsSync(join(BIN, 'pg_ctl'))) {
    console.log(`[banco] PostgreSQL não encontrado em ${BIN} (rode: node scripts/stage-postgres.mjs).`)
    return null
  }
  const pg = require('pg')
  const dir = mkdtempSync(join(tmpdir(), 'agentcode-medir-'))
  const data = join(dir, 'data')
  const sock = join(dir, 'sock')
  run('mkdir', ['-p', sock])
  const porta = 56000 + Math.floor(Math.random() * 1000)
  try {
    run(join(BIN, 'initdb'), ['-D', data, '-U', 'medir', '-A', 'trust', '-E', 'UTF8', '--no-locale'])
    run(join(BIN, 'pg_ctl'), ['-D', data, '-l', join(dir, 'pg.log'), '-w', 'start',
      '-o', `-p ${porta} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${sock}`])
    const setup = new pg.Client({ host: '127.0.0.1', port: porta, user: 'medir', database: 'postgres' })
    await setup.connect()
    await setup.query('CREATE TABLE gravacoes (id bigserial PRIMARY KEY, conteudo jsonb NOT NULL, em timestamptz DEFAULT now())')
    await setup.end()

    const vias = {
      tcp: { host: '127.0.0.1', port: porta },
      socket: { host: sock, port: porta }
    }
    // Aquecimento: a primeira rodada de cada via paga cache frio do disco e do servidor.
    for (const via of Object.values(vias)) await gravar(pg, via)
    const tempos = { tcp: [], socket: [] }
    for (let r = 0; r < RODADAS; r++) {
      const ordem = r % 2 === 0 ? ['tcp', 'socket'] : ['socket', 'tcp']
      for (const nome of ordem) tempos[nome].push(await gravar(pg, vias[nome]))
    }
    const tcp = mediana(tempos.tcp)
    const socket = mediana(tempos.socket)
    const ganho = (tcp - socket) / tcp
    console.log(`[banco] ${N} gravações por rodada, ${RODADAS} rodadas (mediana):`)
    console.log(`[banco]   TCP 127.0.0.1 : ${tcp.toFixed(1)} ms   (rodadas: ${tempos.tcp.map((t) => t.toFixed(0)).join(', ')})`)
    console.log(`[banco]   socket Unix   : ${socket.toFixed(1)} ms   (rodadas: ${tempos.socket.map((t) => t.toFixed(0)).join(', ')})`)
    console.log(`[banco]   ganho do socket: ${(ganho * 100).toFixed(1)}% → ${ganho >= CRITERIO ? 'PASSA' : 'NÃO PASSA'} (critério: >= ${CRITERIO * 100}%)`)
    return { tcp, socket, ganho, passa: ganho >= CRITERIO }
  } finally {
    spawnSync(join(BIN, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' })
    rmSync(dir, { recursive: true, force: true })
  }
}

function medirKvm() {
  if (!existsSync('/dev/kvm')) {
    console.log('[kvm] /dev/kvm não existe: o emulador Android roda sem aceleração (lento).')
    return
  }
  try {
    accessSync('/dev/kvm', constants.R_OK | constants.W_OK)
    console.log('[kvm] /dev/kvm disponível para este usuário: o emulador usa aceleração.')
  } catch {
    console.log('[kvm] /dev/kvm existe, mas este usuário não pode usá-lo. Liberar: sudo usermod -aG kvm $USER (e entrar de novo).')
  }
  console.log('[kvm] Boot do emulador com/sem KVM: medir no Kubuntu (dentro do WSL não representa a máquina real).')
}

function roteiroGpu() {
  console.log('[gpu] Só no Kubuntu (o WSLg usa outro compositor). Com o app aberto:')
  console.log('[gpu]   1. Escritório 3D aberto por 30 s: anotar os quadros por segundo.')
  console.log('[gpu]   2. Conferir que a página de GPU do Chromium não diz "Software only" para a composição.')
  console.log('[gpu]   Mantém sem chave nenhuma se a aceleração de hardware estiver ativa; o app não força Wayland nem GPU.')
}

const banco = await medirBanco()
medirKvm()
roteiroGpu()
if (banco) console.log(`RESULTADO banco: socket ${banco.passa ? 'fica' : 'sai'} (ganho ${(banco.ganho * 100).toFixed(1)}%)`)
