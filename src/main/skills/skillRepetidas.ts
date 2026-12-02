/**
 * Skills repetidas (Configurações › Skills): achar grupos de skills que fazem a mesma coisa e juntar um
 * grupo numa skill só.
 *
 * - Procurar: o Sonnet lê nome e descrição das skills do usuário (~/.claude/skills) e devolve os grupos.
 *   Medido em 02/12: a semelhança de texto (e5) sozinha confundia skills diferentes (caveman × hyperframes
 *   0,93; code-review × component-review 0,92), por isso o modelo decide — e só quando o usuário clica.
 *   Os usos de cada skill vêm do histórico do Skillado (conversas do Claude Code e registro do app).
 * - Juntar: o Sonnet escreve um SKILL.md único com o melhor de cada uma; o usuário vê a prévia e confirma.
 *   As antigas vão para `skills-removidas-<data>` na pasta do app (nada é apagado). A nova fica com o nome
 *   da escolhida e leva os arquivos dela; os arquivos extras das outras vão para `mesclada-de/<nome>/`.
 *   A cópia no cache do app some sozinha: a sincronização tira as skills que sumiram de ~/.claude.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { SkillRepetidasGrupo } from '../../shared/ipc'
import { parseSkillFrontmatter } from '../skillDiscovery'
import type { ExemploSkill } from '../skillado/historico'

export const MODELO_REPETIDAS = 'claude-sonnet-5-5'
/** Teto de cada SKILL.md mandado para a junção, e do conjunto. */
const MAX_SKILL_CHARS = 60_000
const MAX_TOTAL_CHARS = 160_000
export const MAX_GRUPO = 6
const NOME_VALIDO = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u

export interface SkillDoUsuario {
  name: string
  description: string
  dir: string
}

/** As skills de ~/.claude/skills (as que o usuário instalou; as do app e do ECC ficam de fora). */
export function skillsDoUsuario(root: string): SkillDoUsuario[] {
  let nomes: string[]
  try {
    nomes = readdirSync(root)
  } catch {
    return []
  }
  const out: SkillDoUsuario[] = []
  for (const name of nomes.sort()) {
    const dir = join(root, name)
    const arquivo = join(dir, 'SKILL.md')
    if (!NOME_VALIDO.test(name) || !existsSync(arquivo)) continue
    try {
      const fm = parseSkillFrontmatter(readFileSync(arquivo, 'utf8').slice(0, 64 * 1024))
      out.push({ name, description: (fm?.description ?? '').replace(/\s+/g, ' ').trim(), dir })
    } catch {
      continue
    }
  }
  return out
}

/** Quantas vezes cada skill foi usada nos pedidos do histórico. */
export function contarUsos(exemplos: readonly ExemploSkill[]): Map<string, number> {
  const usos = new Map<string, number>()
  for (const e of exemplos) for (const s of e.skills) usos.set(s, (usos.get(s) ?? 0) + 1)
  return usos
}

export const SISTEMA_PROCURAR = [
  'Você revisa a lista de skills (instruções de agente) de um usuário e aponta as que são REDUNDANTES:',
  'fazem o mesmo trabalho, a ponto de uma poder substituir as outras.',
  'Skills de áreas vizinhas mas com trabalhos diferentes (ex.: animação × áudio de vídeo; planejar × executar plano) NÃO são redundantes.',
  'Na dúvida, deixe de fora.',
  'Responda APENAS com JSON: {"grupos":[{"tipo":"nome curto do trabalho em português","skills":["nome-a","nome-b"],"motivo":"uma frase simples"}]}.',
  'Use os nomes exatamente como aparecem. Nenhum grupo é uma resposta válida: {"grupos":[]}.'
].join(' ')

export function perguntaProcurar(skills: readonly SkillDoUsuario[]): string {
  return `Skills do usuário (nome: descrição):\n${skills.map((s) => `- ${s.name}: ${s.description.slice(0, 400)}`).join('\n')}`
}

function primeiroJson(raw: string): unknown {
  const ini = raw.indexOf('{')
  const fim = raw.lastIndexOf('}')
  if (ini < 0 || fim <= ini) return null
  try {
    return JSON.parse(raw.slice(ini, fim + 1))
  } catch {
    return null
  }
}

/**
 * Os grupos da resposta do modelo, só com skills que existem, cada uma num grupo só, 2 a MAX_GRUPO por
 * grupo; a recomendada é a mais usada (empate: a primeira em ordem alfabética). null = resposta sem JSON.
 */
export function gruposDaResposta(raw: string, skills: readonly SkillDoUsuario[], usos: ReadonlyMap<string, number>): SkillRepetidasGrupo[] | null {
  const parsed = primeiroJson(raw) as { grupos?: unknown } | null
  if (!parsed || !Array.isArray(parsed.grupos)) return null
  const porNome = new Map(skills.map((s) => [s.name, s]))
  const usadas = new Set<string>()
  const out: SkillRepetidasGrupo[] = []
  for (const g of parsed.grupos as Array<{ tipo?: unknown; skills?: unknown; motivo?: unknown }>) {
    if (!g || !Array.isArray(g.skills)) continue
    const nomes = [...new Set(g.skills.filter((n): n is string => typeof n === 'string').map((n) => n.trim()))].filter((n) => porNome.has(n) && !usadas.has(n))
    if (nomes.length < 2) continue
    const membros = nomes.slice(0, MAX_GRUPO).map((n) => ({ name: n, description: porNome.get(n)!.description, usos: usos.get(n) ?? 0 }))
    membros.forEach((m) => usadas.add(m.name))
    const recomendada = [...membros].sort((a, b) => b.usos - a.usos || a.name.localeCompare(b.name))[0].name
    out.push({
      tipo: typeof g.tipo === 'string' && g.tipo.trim() ? g.tipo.trim().slice(0, 60) : 'Mesmo trabalho',
      motivo: typeof g.motivo === 'string' ? g.motivo.trim().slice(0, 300) : '',
      skills: membros,
      recomendada
    })
  }
  return out
}

export const SISTEMA_JUNTAR = [
  'Você junta várias skills de agente (arquivos SKILL.md) que fazem o mesmo trabalho numa skill única.',
  'Mantenha tudo o que tem valor em cada uma (regras, passos, exemplos, avisos) e corte o repetido.',
  'O resultado é um SKILL.md completo: começa com frontmatter YAML entre linhas "---" com `name:` igual ao nome pedido',
  'e `description:` numa linha só que cubra os gatilhos de todas as originais. Depois, o corpo em markdown.',
  'Os arquivos auxiliares da skill principal continuam no mesmo lugar; os das outras ficam em `mesclada-de/<nome-da-skill>/`:',
  'ajuste as referências a eles. Mantenha o idioma das originais.',
  'Responda APENAS com o conteúdo do SKILL.md, sem comentários antes ou depois e sem cercas de código.'
].join(' ')

export function perguntaJuntar(manter: string, textos: ReadonlyArray<{ name: string; texto: string }>): string {
  let total = 0
  const partes: string[] = []
  for (const t of textos) {
    const corpo = t.texto.slice(0, Math.max(0, Math.min(MAX_SKILL_CHARS, MAX_TOTAL_CHARS - total)))
    total += corpo.length
    partes.push(`===== SKILL: ${t.name}${t.name === manter ? ' (principal)' : ''} =====\n${corpo}`)
  }
  return `Nome da skill final: ${manter}\n\n${partes.join('\n\n')}`
}

/** Tira cercas de código que o modelo às vezes põe em volta, e confere o frontmatter. */
export function limparJuncao(raw: string, manter: string): string | null {
  let t = raw.trim()
  const cerca = /^```[a-z]*\r?\n([\s\S]*?)\r?\n```$/i.exec(t)
  if (cerca) t = cerca[1].trim()
  const fm = parseSkillFrontmatter(t)
  return fm && fm.name === manter && fm.description.trim() ? `${t}\n` : null
}

/** A pasta da skill dentro da raiz, ou null (nome inválido, fora da raiz, inexistente). */
export function pastaDaSkill(root: string, name: string): string | null {
  if (!NOME_VALIDO.test(name)) return null
  const raiz = resolve(root)
  const dir = resolve(raiz, name)
  if (!dir.startsWith(raiz + sep) || !existsSync(join(dir, 'SKILL.md'))) return null
  return dir
}

export function lerSkills(root: string, nomes: readonly string[]): Array<{ name: string; texto: string }> {
  return nomes.map((name) => {
    const dir = pastaDaSkill(root, name)
    if (!dir) throw new Error(`A skill ${name} não está mais na pasta de skills.`)
    return { name, texto: readFileSync(join(dir, 'SKILL.md'), 'utf8') }
  })
}

const dataDeHoje = (agora: Date): string =>
  `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`

function moverPasta(de: string, para: string): void {
  try {
    renameSync(de, para)
  } catch {
    // OneDrive/antivírus seguram o rename: copia e apaga.
    cpSync(de, para, { recursive: true })
    rmSync(de, { recursive: true, force: true })
  }
}

/**
 * Grava a junção: monta a skill nova numa pasta temporária, guarda as antigas no backup e põe a nova no
 * lugar. Devolve a pasta do backup.
 */
export function aplicarJuncao(root: string, backupBase: string, nomes: readonly string[], manter: string, texto: string, agora = new Date()): string {
  if (!nomes.includes(manter)) throw new Error('A skill escolhida precisa ser uma das do grupo.')
  if (!limparJuncao(texto, manter)) throw new Error(`O texto precisa começar com o cabeçalho da skill (name: ${manter} e description).`)
  const pastas = nomes.map((n) => {
    const dir = pastaDaSkill(root, n)
    if (!dir) throw new Error(`A skill ${n} não está mais na pasta de skills.`)
    return { name: n, dir }
  })
  const backup = join(backupBase, `skills-removidas-${dataDeHoje(agora)}`)
  mkdirSync(backup, { recursive: true })
  const nova = join(root, `.juntando-${manter}-${agora.getTime()}`)
  cpSync(pastas.find((p) => p.name === manter)!.dir, nova, { recursive: true })
  for (const p of pastas) {
    if (p.name === manter) continue
    const extras = readdirSync(p.dir).filter((f) => f !== 'SKILL.md')
    for (const f of extras) cpSync(join(p.dir, f), join(nova, 'mesclada-de', p.name, f), { recursive: true })
  }
  writeFileSync(join(nova, 'SKILL.md'), texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8')
  try {
    for (const p of pastas) {
      let destino = join(backup, p.name)
      for (let i = 2; existsSync(destino); i++) destino = join(backup, `${p.name}-${i}`)
      moverPasta(p.dir, destino)
    }
    moverPasta(nova, join(root, manter))
  } catch (error) {
    if (existsSync(nova) && statSync(nova).isDirectory()) rmSync(nova, { recursive: true, force: true })
    throw error
  }
  return backup
}
