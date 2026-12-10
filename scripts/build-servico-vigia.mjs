// Compila o vigia do modo serviço (src/main/servico/native) em out/servico-vigia —
// o electron-builder leva a pasta para resources/servico-vigia (electron-builder.yml).
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

if (process.platform !== 'win32') {
  console.log('Vigia do modo serviço: build ignorado fora do Windows.')
  process.exit(0)
}

const root = resolve(import.meta.dirname, '..')
const project = resolve(root, 'src/main/servico/native/AgentCode.Vigia.csproj')
const output = resolve(root, 'out/servico-vigia')
const args = [
  'publish', project,
  '--configuration', 'Release',
  '--runtime', 'win-x64',
  '--self-contained', 'true',
  '--output', output,
  '-p:PublishSingleFile=true',
  '-p:DebugType=None',
  '-p:DebugSymbols=false'
]

const run = spawnSync('dotnet', args, { cwd: root, stdio: 'inherit', windowsHide: true })
if (run.error) {
  console.error('Não foi possível iniciar o SDK .NET. Instale o .NET SDK 8+ para compilar o vigia do modo serviço.')
  console.error(run.error.message)
  process.exit(1)
}
process.exit(run.status ?? 1)
