// Ponta a ponta do segundo plano ("Abrir sozinho com o Windows") NESTA máquina, com uma pessoa
// na frente do PC: a senha do Windows é digitada por ELA no campo do exe (este script nunca a
// vê) e o Sim do aviso do Windows também é dela. Instala, confere, desliga pela janela e
// confere que tudo voltou como estava (serviço, logon automático, pasta, Agent Code).
//
// Antes: npm run suporte:build && npm run windows-control:build
// Rode:  npm run suporte:e2e:uac -- --servico
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { createBroker } from '../broker/src/broker.js'
import { createSuporte } from '../broker/src/suporte.js'

const root = resolve(import.meta.dirname, '..')
const exePath = resolve(root, 'dist/AgentCode-Suporte.exe')
const helperPath = resolve(root, 'out/windows-control/AgentCode.WindowsControl.exe')
const SERVICO = 'AgentCodeSuporteVigia'
const BIN = join(process.env.ProgramData ?? 'C:\\ProgramData', 'AgentCode', 'Suporte', 'bin')
const EXE_BIN = join(BIN, 'AgentCode-Suporte.exe').toLowerCase()
const PRAZO_DA_PESSOA_MS = 300_000
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms))

for (const [caminho, comando] of [[exePath, 'npm run suporte:build'], [helperPath, 'npm run windows-control:build']]) {
  if (!existsSync(caminho)) {
    console.error(`Falta ${caminho}. Rode: ${comando}`)
    process.exit(1)
  }
}

let passos = 0
const confere = (condicao, oQue) => { if (!condicao) throw new Error(oQue) }
const ok = (oQue) => { passos++; console.log(`ok      ${oQue}`) }
const peca = (oQue) => console.log(`\n>>> ${oQue}\n`)
async function ate(condicao, oQue, prazoMs = 20_000) {
  const fim = Date.now() + prazoMs
  for (;;) {
    const valor = await condicao()
    if (valor) return valor
    if (Date.now() > fim) throw new Error(`tempo esgotado esperando: ${oQue}`)
    await pausa(300)
  }
}
const ps = (script) => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).stdout.trim()
const estadoDo = (nome) => ps(`(Get-Service -Name ${nome} -ErrorAction SilentlyContinue).Status`)
const winlogon = () => ps("$k = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'; \"$($k.AutoAdminLogon)|$($k.DefaultUserName)|$($k.DefaultDomainName)\"")
function suportes() {
  const texto = ps("@(Get-CimInstance Win32_Process -Filter \"Name='AgentCode-Suporte.exe'\" | Select-Object ProcessId, ExecutablePath, CommandLine) | ConvertTo-Json -Compress")
  if (!texto) return []
  const v = JSON.parse(texto)
  return Array.isArray(v) ? v : [v]
}
const doBin = () => suportes().find((p) => p.ExecutablePath?.toLowerCase() === EXE_BIN && p.CommandLine?.includes('--servico'))

if (estadoDo(SERVICO)) {
  console.error(`O serviço ${SERVICO} já existe nesta máquina: desligue o segundo plano pelo programa antes.`)
  process.exit(1)
}
if (suportes().length) {
  console.error('Há um Agent Code Suporte aberto nesta máquina: feche antes de rodar este teste.')
  process.exit(1)
}
const antes = { winlogon: winlogon(), agentCode: estadoDo('AgentCodeVigia') }

// Relay local, com chave sorteada nesta execução.
const chave = randomBytes(24).toString('base64url')
const suporte = createSuporte({ chave, log: () => {} })
const broker = createBroker({ suporte, log: () => {} })
await new Promise((pronto) => broker.server.listen(0, '127.0.0.1', pronto))
const relay = `ws://127.0.0.1:${broker.server.address().port}`

// Helper de controle do Windows: os cliques na janela do suporte.
const helper = spawn(helperPath, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
const esperas = new Map()
createInterface({ input: helper.stdout }).on('line', (linha) => {
  let resposta
  try { resposta = JSON.parse(linha) } catch { return }
  const espera = esperas.get(resposta.id)
  if (!espera) return
  esperas.delete(resposta.id)
  if (resposta.error) espera.falhar(new Error(resposta.error.message))
  else espera.resolver(resposta.result)
})
let proximoId = 0
const controle = (method, params = {}) => new Promise((resolver, falhar) => {
  const id = String(++proximoId)
  esperas.set(id, { resolver, falhar })
  helper.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
})
const janelaDe = (pid) => ate(async () => (await controle('list_windows')).find((j) => j.processId === pid && j.title === 'Agent Code Suporte'), `a janela do suporte (pid ${pid})`)
const arvore = async (janela) => (await controle('get_accessibility', { windowId: janela.id })).tree
const clicarChave = (janela) => controle('run_steps', { windowId: janela.id, steps: [{ action: 'toggle', target: { name: 'Abrir sozinho com o Windows', type: 'Button' } }] })

// O exe aberto pelo vigia monta o ambiente a partir do registro do usuário: a variável de teste
// (só aceita 127.0.0.1) fica lá só durante o teste, para ele achar o relay local.
const VARIAVEL = 'AGENT_CODE_SUPORTE_RELAY'
const reg = (...args) => spawnSync('reg', args, { stdio: 'ignore', windowsHide: true }).status === 0
if (reg('query', 'HKCU\\Environment', '/v', VARIAVEL)) {
  console.error(`A variável ${VARIAVEL} já existe no seu ambiente de usuário; remova antes de rodar este teste.`)
  process.exit(1)
}
const variavelPosta = reg('add', 'HKCU\\Environment', '/v', VARIAVEL, '/t', 'REG_SZ', '/d', relay, '/f')

try {
  const exe = spawn(exePath, [], { env: { ...process.env, [VARIAVEL]: relay }, stdio: 'ignore' })
  await ate(() => suporte.exes.size === 1, 'o exe se apresentar ao relay')
  const codigo = [...suporte.exes.keys()][0]
  const primeiro = suporte.exes.get(codigo)
  const janela = await janelaDe(exe.pid)
  confere((await arvore(janela)).includes('Abrir sozinho com o Windows'), 'a chave do segundo plano não aparece na janela')
  await clicarChave(janela)
  await ate(async () => (await arvore(janela)).includes('Senha do Windows'), 'o campo da senha aparecer')
  ok('ligar a chave pede a senha do Windows')

  peca('No Agent Code Suporte: digite a SUA senha do Windows no campo "Senha do Windows" e clique em Ligar.\n    Depois, no aviso do Windows, clique em SIM.')
  await ate(() => estadoDo(SERVICO) === 'Running', 'o serviço instalar e rodar', PRAZO_DA_PESSOA_MS)
  ok(`serviço ${SERVICO} instalado e rodando`)
  const bin = await ate(doBin, 'o vigia abrir a cópia protegida com --servico', 60_000)
  await ate(() => exe.exitCode !== null, 'o exe de antes sair para a cópia assumir', 30_000)
  await ate(() => suporte.exes.get(codigo) && suporte.exes.get(codigo) !== primeiro, 'a cópia do vigia voltar ao relay', 120_000)
  ok(`a cópia protegida (pid ${bin.ProcessId}) assumiu com o mesmo código, e o exe de antes saiu`)

  const cfg = JSON.parse(readFileSync(join(BIN, 'vigia.json'), 'utf8'))
  confere(JSON.stringify(cfg.args) === '["--servico"]' && cfg.prioridade === false && cfg.atualizar === true && cfg.elevado === false,
    `vigia.json inesperado: ${JSON.stringify({ args: cfg.args, prioridade: cfg.prioridade, atualizar: cfg.atualizar, elevado: cfg.elevado })}`)
  ok('vigia.json: --servico, sem Tempo Real, aceita troca, sem elevar (nenhum Administrador confiado)')
  const acl = ps(`$a = Get-Acl '${BIN}'; "$($a.AreAccessRulesProtected)"; $a.Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value + '=' + $_.FileSystemRights }`)
  confere(acl.startsWith('True') && /S-1-5-32-545=ReadAndExecute/.test(acl) && /S-1-5-18=FullControl/.test(acl) && /S-1-5-32-544=FullControl/.test(acl), `ACL da pasta: ${acl}`)
  let escreveu = true
  try { writeFileSync(join(BIN, 'teste.txt'), 'x') } catch { escreveu = false }
  confere(!escreveu, 'um usuário comum conseguiu gravar na pasta do serviço')
  ok('pasta do binário: só SYSTEM e administradores gravam; usuários só leem')
  confere(ps(`Test-Path '\\\\.\\pipe\\${SERVICO}'`) === 'True', 'o pipe próprio do suporte não existe')
  confere(estadoDo('AgentCodeVigia') === antes.agentCode, `o vigia do Agent Code mudou: ${estadoDo('AgentCodeVigia')} (antes ${antes.agentCode || 'ausente'})`)
  ok(`pipe próprio; o vigia do Agent Code segue como estava (${antes.agentCode || 'ausente'})`)

  // Desligar pela janela: abrir o exe de novo traz para a frente a janela da cópia do vigia.
  spawn(exePath, [], { stdio: 'ignore' })
  const janelaBin = await janelaDe(bin.ProcessId)
  await clicarChave(janelaBin)
  await ate(() => estadoDo(SERVICO) === '', 'o serviço ser removido', 60_000)
  ok('desligar a chave removeu o serviço')
  await ate(() => !existsSync(BIN), 'a pasta protegida ser apagada', 30_000)
  const continua = await ate(() => suportes().find((p) => /\\AgentCodeSuporte\\AgentCode-Suporte\.exe$/i.test(p.ExecutablePath ?? '') && p.CommandLine?.includes('--continuar')), 'a cópia temporária continuar', 30_000)
  await ate(() => suporte.exes.has(codigo), 'o programa voltar ao relay com o mesmo código', 60_000)
  ok(`pasta apagada; o programa continua aberto (pid ${continua.ProcessId}) com o mesmo código`)
  confere(winlogon() === antes.winlogon, `o logon automático não voltou ao que era: ${winlogon()} (antes ${antes.winlogon})`)
  confere(estadoDo('AgentCodeVigia') === antes.agentCode, 'o vigia do Agent Code mudou depois do desligar')
  ok('logon automático e Agent Code exatamente como antes')
  console.log(`\n${passos} verificações passaram`)
} catch (erro) {
  console.error(`\nFALHOU  ${erro?.message ?? erro}`)
  if (estadoDo(SERVICO)) peca(`O serviço ${SERVICO} ficou instalado: abra o Agent Code Suporte e desligue "Abrir sozinho com o Windows".`)
  process.exitCode = 1
} finally {
  if (variavelPosta && !reg('delete', 'HKCU\\Environment', '/v', VARIAVEL, '/f')) {
    console.error(`ATENÇÃO: não consegui remover ${VARIAVEL} do ambiente do usuário. Remova à mão: reg delete HKCU\\Environment /v ${VARIAVEL} /f`)
  }
  // Fecha os exes deste teste que não estão no serviço (o do serviço o desligar já tirou da pasta).
  for (const p of suportes()) if (p.ExecutablePath?.toLowerCase() !== EXE_BIN) spawnSync('taskkill', ['/PID', String(p.ProcessId), '/T', '/F'], { stdio: 'ignore' })
  helper.stdin.end()
  helper.kill()
  await broker.close().catch(() => {})
  setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref()
}
