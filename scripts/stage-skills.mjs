// Copia as skills do cache desta máquina (as que o usuário instalou) para
// `.seed-skills/`, de onde o electron-builder as embute em
// resources/app/.agents/seed-skills. Na primeira execução de uma instalação
// nova, o skillManager semeia o cache com elas (sem nunca sobrescrever).
//
//   node scripts/stage-skills.mjs                           → prepara .seed-skills/
//   node scripts/stage-skills.mjs --verify <resources/app>  → confere o empacotado
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..')
const STAGED = join(REPO, '.seed-skills')
const VALID = /^[\p{L}\p{N}][\p{L}\p{N}._:-]*$/u
// Chaves reais não podem viajar dentro de um instalador distribuído.
const SECRET_PATTERNS = [
  /apikey_[0-9a-f]{20,}/i,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bGOCSPX-[0-9A-Za-z_-]{20,}/,
  /\bmsy_[0-9A-Za-z]{20,}/,
  /\bpk\.eyJ[0-9A-Za-z_-]{30,}/,
  /\bxox[abpr]-[0-9A-Za-z-]{20,}/,
  /\b(?:senha|password|passwd)\s*[:=]\s*["']?(?=[^\s"']*\d)(?=[^\s"']*[A-Za-z])[^\s"'<>{}]{8,}/i
]
// Skills de projeto de cliente (regras de negócio, nomes) ficam só nesta máquina:
// sem segredo, mas confidenciais. Também sai qualquer skill com `private: true`
// no cabeçalho do SKILL.md.
// A marca da 2D (`marca-2d`, hoje a "2D BRAND" do Claude Desktop) também nunca vai no instalador: o
// Agent Code é uma plataforma livre, sem dados da 2D ou de clientes (decisão do Erick, 30/11).
const PRIVATE_SKILLS = new Set(['financeiro-rules', 'matricula-flow', 'relatorios', 'marca-2d', '2d-brand'])
const isPrivate = (root, name) =>
  PRIVATE_SKILLS.has(name) ||
  /^---[\s\S]*?^private:\s*true\s*$[\s\S]*?^---/m.test(readFileSync(join(root, name, 'SKILL.md'), 'utf8'))
const TEXT_FILE = /\.(md|txt|json|ya?ml|js|mjs|cjs|ts|py|sh|ps1|bat|toml|ini|env)$/i

function skillNames(root) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && VALID.test(e.name) && !e.name.endsWith('.agent-code-new'))
      .map((e) => e.name)
      .filter((name) => existsSync(join(root, name, 'SKILL.md')))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

// As pastas de skills do repositório: .agents/skills e os kits .agents/skills-*
// (src/main/skillKits.ts), que vão no instalador pelo electron-builder.yml.
function bundledDirs() {
  return readdirSync(join(REPO, '.agents'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && (e.name === 'skills' || e.name.startsWith('skills-')))
    .map((e) => e.name)
}

if (process.argv[2] === '--verify') {
  const appDir = resolve(process.argv[3] ?? '')
  const packed = skillNames(join(appDir, '.agents', 'seed-skills'))
  const staged = skillNames(STAGED)
  const missing = staged.filter((name) => !packed.includes(name))
  // Semente vazia é válida: todas as skills do cache já vão por .agents ou são privadas.
  if (missing.length > 0) {
    console.error(`Skills: instalador sem as skills do cache (faltando: ${missing.join(', ') || 'todas'}).`)
    process.exit(1)
  }
  // Um kit fora do instalador deixaria o interruptor dele ligado pedindo skills que não existem.
  for (const dir of bundledDirs()) {
    const inApp = skillNames(join(appDir, '.agents', dir))
    const absent = skillNames(join(REPO, '.agents', dir)).filter((name) => !inApp.includes(name))
    if (absent.length > 0) {
      console.error(`Skills: instalador sem .agents/${dir} (faltando: ${absent.join(', ')}). Confira o electron-builder.yml.`)
      process.exit(1)
    }
  }
  console.log(`Skills: ${packed.length} skills do cache embutidas no instalador, e as pastas ${bundledDirs().join(', ')}.`)
  process.exit(0)
}

/** A mesma raiz de src/main/machineLocalDir.ts (variante original). */
function machineLocalDir() {
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'agent-code')
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA?.trim() || join(homedir(), 'AppData', 'Local'), 'agent-code')
  const xdg = process.env.XDG_DATA_HOME?.trim()
  return join(xdg && xdg.startsWith('/') ? xdg : join(homedir(), '.local', 'share'), 'agent-code')
}

function cacheSkillsDir() {
  // Build do Linux no WSL: o cache é o desta máquina Windows, passado pelo
  // build-installer.bat (já convertido para /mnt/...). Nada de caminho fixo aqui.
  if (process.env.AGENT_CODE_SKILLS_DIR) return process.env.AGENT_CODE_SKILLS_DIR
  // A pasta de dados passou a ser local e fixa (src/main/dataTransition.ts): com o
  // marcador da transição, é ela que vale; o ponteiro aponta para a pasta antiga.
  const fixed = join(machineLocalDir(), 'dados')
  if (existsSync(join(fixed, '.agent-code-transicao.json'))) return join(fixed, 'skills')
  const pointer = join(homedir(), '.agent-code', 'location.json')
  try {
    const { cacheDir } = JSON.parse(readFileSync(pointer, 'utf8'))
    if (typeof cacheDir === 'string' && cacheDir) return join(cacheDir, 'skills')
  } catch {
    // sem ponteiro: o app nunca rodou nesta máquina
  }
  return ''
}

function findSecret(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const hit = findSecret(path)
      if (hit) return hit
    } else if (entry.isFile() && TEXT_FILE.test(entry.name) && statSync(path).size < 2_000_000) {
      const text = readFileSync(path, 'utf8')
      if (SECRET_PATTERNS.some((re) => re.test(text))) return path
    }
  }
  return ''
}

const source = cacheSkillsDir()
// O build-installer.bat passa esta pasta ao build do Linux no WSL.
if (process.argv[2] === '--print-cache-dir') {
  if (!source || !existsSync(source)) process.exit(1)
  console.log(source)
  process.exit(0)
}
if (!source || !existsSync(source)) {
  console.error('Skills: pasta de dados não encontrada. Abra o Agent Code uma vez nesta máquina.')
  process.exit(1)
}

// Pasta de skill vazia = cache esvaziado pelo OneDrive (outra máquina apagou o
// conteúdo). Seguir geraria um instalador sem as skills sem ninguém notar.
const empty = readdirSync(source, { withFileTypes: true })
  .filter((e) => e.isDirectory() && VALID.test(e.name) && readdirSync(join(source, e.name)).length === 0)
  .map((e) => e.name)
if (empty.length > 0) {
  console.error(`Skills: ${empty.length} pasta(s) vazia(s) no cache ${source} (${empty.slice(0, 8).join(', ')}${empty.length > 8 ? ', …' : ''}).\nRestaure o conteúdo (ou apague a pasta, se a skill saiu de vez) antes de gerar o instalador.`)
  process.exit(1)
}

// As do repositório já vão por .agents/skills e pelos kits; aqui entra só o que o
// usuário instalou. Skill de kit na semente vazaria com o interruptor do kit desligado.
const bundled = new Set(bundledDirs().flatMap((dir) => skillNames(join(REPO, '.agents', dir))))
const names = skillNames(source).filter((name) => !bundled.has(name) && !isPrivate(source, name))
rmSync(STAGED, { recursive: true, force: true })
mkdirSync(STAGED, { recursive: true })

const leaked = names.map((name) => findSecret(join(source, name))).filter(Boolean)
if (leaked.length > 0) {
  console.error(`Skills: possível chave/senha em:\n  ${leaked.join('\n  ')}\nRemova antes de gerar o instalador.`)
  process.exit(1)
}

for (const name of names) {
  cpSync(join(source, name), join(STAGED, name), {
    recursive: true,
    filter: (path) => !/[\\/](\.git|node_modules|__pycache__)([\\/]|$)/.test(path.slice(source.length))
  })
}
// Build do Linux no WSL: o cache vem do NTFS (/mnt/d), onde tudo aparece como 777; sem
// isso o .deb instalaria skills que qualquer usuário da máquina pode alterar.
if (process.platform !== 'win32') execFileSync('chmod', ['-R', 'go-w', STAGED])
console.log(`Skills: ${names.length} skills do cache (${source}) preparadas para o instalador.`)
