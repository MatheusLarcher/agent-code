// PostgreSQL embutido: baixa os binários oficiais da EDB (Windows x64 ou macOS universal), confere
// o SHA-256 fixado abaixo e recorta o que o app usa em `out/postgres/`, de onde o
// electron-builder o leva para resources/postgres (extraResources).
//
//   node scripts/stage-postgres.mjs                    prepara out/postgres
//   node scripts/stage-postgres.mjs --verify <pasta>   confere uma cópia empacotada
//                                                      (ex.: dist\win-unpacked\resources\postgres)
//
// Versão nova = trocar VERSION e SHA256 (o hash é calculado do download oficial).
// O zip fica em cache em node_modules/.cache: só baixa de novo se faltar ou não bater.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, lstatSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { checkImports } from './pe-imports.mjs'

const MAC = process.platform === 'darwin'
const LINUX = process.platform === 'linux'
// A EDB não publica binário Linux do PostgreSQL atual: no Linux a fonte é o
// theseus-rs/postgresql-binaries (licença PostgreSQL), tarball x86_64 glibc com as
// bibliotecas de fora (ICU, OpenSSL, zlib...) já dentro de lib/. A versão do Linux
// tem que ser >= à do Windows: o pg_restore daqui lê o backup feito lá.
const VERSION = LINUX ? '18.7.0' : '18.6-5'
// Hash de cada pacote calculado do download oficial.
const PACKAGE = MAC
  ? { name: `postgresql-${VERSION}-osx-binaries.zip`, sha256: 'a4147b2b9476a9d64f0b3ecc0112ca5ed3dc8eb217331e5b519fbdc608f7d30b' }
  : LINUX
    ? { name: `postgresql-${VERSION}-x86_64-unknown-linux-gnu.tar.gz`, sha256: '53ca01952cb581145e4fb16b6b3b675da345a82879f350707b9f65863a0642f4' }
    : { name: `postgresql-${VERSION}-windows-x64-binaries.zip`, sha256: 'e2246ba91d22345bc3d017586c09ede52d9df180b1eeb480f050445f1cad84e2' }
const ZIP_URL = LINUX
  ? `https://github.com/theseus-rs/postgresql-binaries/releases/download/${VERSION}/${PACKAGE.name}`
  : `https://get.enterprisedb.com/postgresql/${PACKAGE.name}`
const SHA256 = PACKAGE.sha256
const MARKER = 'agent-code-postgres.json'

const root = resolve(import.meta.dirname, '..')
const dest = join(root, 'out', 'postgres')
const zipPath = join(root, 'node_modules', '.cache', 'agent-code-postgres', PACKAGE.name)
const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')

// Vai no app: servidor e ferramentas (bin), módulos carregados pelo servidor (lib),
// o que o initdb e o servidor leem (share) e as licenças. Fica fora: pgAdmin,
// StackBuilder (GUI — o Postgres do app nunca abre janela), docs, include,
// bibliotecas de link (.lib/.a, pgxs, pkgconfig) e as linguagens procedurais que
// dependem de Perl, Python ou Tcl instalados na máquina.
const TOP = LINUX ? `postgresql-${VERSION}-x86_64-unknown-linux-gnu` : 'pgsql'
const MEMBERS = LINUX
  ? ['bin', 'lib', 'share', 'LICENSE', 'COPYRIGHT', 'dependency-notices'].map((m) => `${TOP}/${m}`)
  : ['pgsql/bin', 'pgsql/lib', 'pgsql/share', 'pgsql/server_license.txt', 'pgsql/commandlinetools_3rd_party_licenses.txt']
const EXCLUDES = [
  `${TOP}/bin/stackbuilder.exe`, `${TOP}/bin/wx*`, `${TOP}/bin/*.lib`,
  `${TOP}/lib/*.lib`, `${TOP}/lib/*.a`, `${TOP}/lib/pgxs`, `${TOP}/lib/pkgconfig`,
  `${TOP}/lib/*plperl*`, `${TOP}/lib/*plpython*`, `${TOP}/lib/*pltcl*`
]
/** O que o app executa: sem eles o stage não serve. O psql aplica a cópia num
 *  servidor da nuvem anterior ao 17 (persistence/backup/pgTools.ts). */
const REQUIRED = ['initdb', 'pg_ctl', 'postgres', 'pg_isready', 'pg_dump', 'pg_restore', 'psql'].map((n) =>
  process.platform === 'win32' ? `${n}.exe` : n
)

const fail = (message) => {
  console.error(`[postgres] ${message}`)
  process.exit(1)
}

async function sha256(path) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

async function download() {
  if (existsSync(zipPath) && (await sha256(zipPath)) === SHA256) return
  mkdirSync(resolve(zipPath, '..'), { recursive: true })
  const partial = `${zipPath}.partial`
  console.log(`[postgres] baixando ${ZIP_URL}`)
  const response = await fetch(ZIP_URL)
  if (!response.ok || !response.body) fail(`download falhou: HTTP ${response.status}`)
  const hash = createHash('sha256')
  const tap = new Transform({ transform: (chunk, _enc, done) => { hash.update(chunk); done(null, chunk) } })
  await pipeline(Readable.fromWeb(response.body), tap, createWriteStream(partial))
  const got = hash.digest('hex')
  if (got !== SHA256) {
    rmSync(partial, { force: true })
    fail(`SHA-256 do zip não confere (esperado ${SHA256}, veio ${got}). Nada foi extraído.`)
  }
  renameSync(partial, zipPath)
}

/** Confere uma pasta já recortada: binários presentes e nenhuma DLL de fora do Windows. */
function verify(dir, { copyVcRuntime }) {
  const bin = join(dir, 'bin')
  for (const name of REQUIRED) if (!existsSync(join(bin, name))) fail(`${name} ausente em ${bin}`)
  if (MAC) return verifyMac(dir)
  if (LINUX) return verifyLinux(dir)
  const roots = (folder) => readdirSync(folder).filter((n) => /\.(exe|dll)$/i.test(n)).map((n) => join(folder, n))
  const check = () => checkImports({ binDir: bin, roots: [...roots(bin), ...roots(join(dir, 'lib'))], system32 })
  let result = check()
  if (copyVcRuntime && result.vcRuntime.length) {
    // Cópia local ao app, sem o instalador central do VC++ (que pediria UAC).
    for (const dll of result.vcRuntime) {
      const from = join(system32, dll)
      if (!existsSync(from)) fail(`${dll} (runtime do Visual C++) não está em ${system32}; instale o VC++ 2015-2022 x64 na máquina de build`)
      copyFileSync(from, join(bin, dll))
      console.log(`[postgres] runtime do VC++ embutido: ${dll}`)
    }
    result = check()
  }
  if (result.vcRuntime.length) fail(`runtime do Visual C++ fora do pacote: ${result.vcRuntime.join(', ')}`)
  if (result.missing.length) {
    fail(`DLL fora do Windows e fora do pacote:\n${result.missing.map((m) => `  ${m.dll} (importada por ${m.from})`).join('\n')}`)
  }
  return result.checked
}

/** macOS: toda dylib @rpath dos binários exigidos (rpath = @loader_path/../lib) tem que estar em lib/. */
function verifyMac(dir) {
  const lib = join(dir, 'lib')
  const otool = spawnSync('otool', ['-L', ...REQUIRED.map((n) => join(dir, 'bin', n))], { encoding: 'utf8' })
  if (otool.status !== 0) fail(`otool falhou: ${otool.stderr}`)
  const missing = [...new Set([...otool.stdout.matchAll(/@rpath\/(\S+)/g)].map((m) => m[1]))].filter((d) => !existsSync(join(lib, d)))
  if (missing.length) fail(`dylib fora do pacote: ${missing.join(', ')}`)
  return REQUIRED.length
}

/** Linux: o `ldd` de cada binário exigido (e das .so de lib/) não pode ter "not found",
 *  e todo binário exigido tem que ser executável (a extração preserva o modo). */
function verifyLinux(dir) {
  const bin = join(dir, 'bin')
  const lib = join(dir, 'lib')
  for (const name of REQUIRED) {
    if ((statSync(join(bin, name)).mode & 0o111) === 0) fail(`${name} perdeu a permissão de execução`)
  }
  const files = [...REQUIRED.map((n) => join(bin, n)), ...readdirSync(lib).filter((n) => /\.so(\.|$)/.test(n)).map((n) => join(lib, n))]
  const missing = []
  for (const file of files) {
    const ldd = spawnSync('ldd', [file], { encoding: 'utf8' })
    if (ldd.error) fail(`ldd indisponível: ${ldd.error.message}`)
    for (const line of ldd.stdout.split('\n')) if (/=>\s*not found/.test(line)) missing.push(`${line.trim()} (de ${file})`)
  }
  if (missing.length) fail(`biblioteca fora do pacote e fora do sistema:\n  ${[...new Set(missing)].join('\n  ')}`)
  return files.length
}

/** macOS: o zip da EDB traz cada dylib 2–3 vezes (libx.dylib, libx.N.dylib, libx.N.M.dylib)
 *  como arquivos cheios. Mantém a de nome mais longo e troca as cópias idênticas por symlink. */
function dedupeDylibs(lib) {
  const groups = new Map()
  for (const name of readdirSync(lib).filter((n) => n.endsWith('.dylib'))) {
    const key = createHash('sha256').update(readFileSync(join(lib, name))).digest('hex')
    groups.set(key, [...(groups.get(key) ?? []), name])
  }
  for (const names of groups.values()) {
    const [keep, ...copies] = names.sort((a, b) => b.length - a.length)
    for (const copy of copies) {
      rmSync(join(lib, copy))
      symlinkSync(keep, join(lib, copy))
    }
  }
}

function sizeOf(path) {
  const info = lstatSync(path)
  if (info.isSymbolicLink()) return 0
  if (!info.isDirectory()) return info.size
  return readdirSync(path).reduce((total, name) => total + sizeOf(join(path, name)), 0)
}

function stamp(dir) {
  try {
    const marker = JSON.parse(readFileSync(join(dir, MARKER), 'utf8'))
    return marker.version === VERSION && marker.sha256 === SHA256
  } catch {
    return false
  }
}

if (process.argv[2] === '--verify') {
  const dir = resolve(process.argv[3] ?? '')
  if (!stamp(dir)) fail(`${dir} não é o PostgreSQL ${VERSION} preparado por este script (${MARKER} ausente ou diferente)`)
  const checked = verify(dir, { copyVcRuntime: false })
  console.log(`[postgres] ${dir}: PostgreSQL ${VERSION}, ${checked} binários sem dependência fora do ${LINUX ? 'pacote' : 'Windows'}`)
  process.exit(0)
}

if (process.platform !== 'win32' && !MAC && !(LINUX && process.arch === 'x64')) {
  console.log('[postgres] staging ignorado: só Windows, macOS e Linux x64.')
  process.exit(0)
}

if (stamp(dest)) {
  verify(dest, { copyVcRuntime: false })
  console.log(`[postgres] out/postgres já é o PostgreSQL ${VERSION}.`)
  process.exit(0)
}

await download()
const staging = `${dest}.tmp-${process.pid}`
rmSync(staging, { recursive: true, force: true })
mkdirSync(staging, { recursive: true })
// O tar do Windows (bsdtar) lê zip; o do Git (GNU tar) não — por isso o caminho completo.
// No Linux, o tar do sistema (GNU) com o tarball .tar.gz; -p preserva o modo de execução.
const tar = spawnSync(
  MAC ? '/usr/bin/tar' : LINUX ? 'tar' : join(system32, 'tar.exe'),
  [LINUX ? '-xzpf' : '-xf', zipPath, '-C', staging, '--strip-components', '1', ...EXCLUDES.flatMap((p) => ['--exclude', p]), ...MEMBERS],
  { stdio: 'inherit', windowsHide: true }
)
if (tar.error || tar.status !== 0) fail(`extração falhou (${tar.error?.message ?? `tar saiu com ${tar.status}`})`)
if (MAC) dedupeDylibs(join(staging, 'lib'))
const checked = verify(staging, { copyVcRuntime: true })
writeFileSync(join(staging, MARKER), JSON.stringify({ version: VERSION, sha256: SHA256, url: ZIP_URL }, null, 2))
rmSync(dest, { recursive: true, force: true })
renameSync(staging, dest)
console.log(`[postgres] out/postgres: PostgreSQL ${VERSION}, ${(sizeOf(dest) / 1048576).toFixed(1)} MB, ${checked} binários conferidos`)
