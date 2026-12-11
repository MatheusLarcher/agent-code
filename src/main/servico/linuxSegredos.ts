/**
 * Modo serviço no Linux: os logins do app saem do chaveiro (card `amb-chaveiro-linux`,
 * escolha do usuário). Com login automático o chaveiro não é destrancado pela senha, e
 * o app ficaria sem os segredos; então, com o modo ligado, o `safeStorage` roda com o
 * backend `basic` (`--password-store=basic` + `setUsePlainTextEncryption(true)`).
 *
 * Provado no Electron 42.10.1 de Linux (WSL, 10/12/2026):
 * - chaveiro (gnome_libsecret): grava `v11` e abre `v10`;
 * - basic sem `setUsePlainTextEncryption`: a cifra fica indisponível (tudo lança);
 * - basic com ele: grava `v10` (o mesmo formato de `cifrarV10`) e NÃO abre `v11`.
 * Por isso, ao ligar, cada segredo `v11` é trocado por `v10` ANTES de reabrir em basic
 * (`ida`); ao desligar, a `volta` (v10 → v11) roda na próxima abertura com o chaveiro —
 * até lá o `v10` continua legível nos dois modos, nada se perde.
 *
 * `v10` é o formato fixo do Chromium (AES-128-CBC, chave PBKDF2 de "peanuts"): protege
 * só pela permissão do arquivo, o custo que o usuário aceitou (aviso em Configurações).
 */
import { createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type ModoSegredos = 'chaveiro' | 'basic' | 'voltar'

const ARQUIVO_MODO = 'segredos-linux.json'
const ARQUIVO_COPIA = 'segredos-antes.json'
const CHAVE_V10 = pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1')
const IV = Buffer.alloc(16, ' ')

export function cifrarV10(texto: string): Buffer {
  const c = createCipheriv('aes-128-cbc', CHAVE_V10, IV)
  return Buffer.concat([Buffer.from('v10'), c.update(texto, 'utf8'), c.final()])
}

export function abrirV10(dados: Buffer): string {
  if (dados.subarray(0, 3).toString('latin1') !== 'v10') throw new Error('não é v10')
  const d = createDecipheriv('aes-128-cbc', CHAVE_V10, IV)
  return Buffer.concat([d.update(dados.subarray(3)), d.final()]).toString('utf8')
}

/** Lido no boot, ANTES do `ready` (decide o `--password-store`): síncrono e sem lançar. */
export function lerModoSegredos(pastaServico: string): ModoSegredos {
  try {
    const v = (JSON.parse(readFileSync(join(pastaServico, ARQUIVO_MODO), 'utf8')) as { modo?: unknown }).modo
    return v === 'basic' || v === 'voltar' ? v : 'chaveiro'
  } catch {
    return 'chaveiro'
  }
}

export function gravarModoSegredos(pastaServico: string, modo: ModoSegredos): void {
  const arquivo = join(pastaServico, ARQUIVO_MODO)
  if (modo === 'chaveiro') {
    rmSync(arquivo, { force: true })
    return
  }
  mkdirSync(pastaServico, { recursive: true })
  gravarAtomico(arquivo, JSON.stringify({ modo }), 0o600)
}

/** Um lugar com segredos: o valor bruto (JSON ou base64 puro) e os campos cifrados dentro dele. */
export interface LugarSegredo {
  nome: string
  ler(): Promise<string | null>
  gravar(valor: string): Promise<void>
  /** Caminhos no JSON até o base64; `[[]]` = o valor inteiro é o base64. */
  campos: string[][]
}

/** O `safeStorage` do processo: abre o que ele sabe abrir e fecha no formato dele. */
export interface CifraSistema {
  abrir(dados: Buffer): string
  fechar(texto: string): Buffer
}

export interface ResultadoMigracao {
  ok: boolean
  trocados: number
  /** Segredos que já não abriam antes (ficaram como estavam). */
  ilegiveis: string[]
  erro?: string
}

/**
 * `ida`: v11 → v10 (o processo ainda tem o chaveiro). `volta`: v10 → formato do
 * chaveiro. Antes de mexer, a cópia de tudo vai para `segredos-antes.json` (0600);
 * cada valor regravado é relido e conferido; qualquer falha devolve TODOS os lugares
 * ao valor original e a cópia só some depois do sucesso completo.
 */
export async function migrarSegredos(
  lugares: LugarSegredo[],
  direcao: 'ida' | 'volta',
  cifra: CifraSistema,
  pastaServico: string
): Promise<ResultadoMigracao> {
  const lidos: { lugar: LugarSegredo; antes: string; depois: string; trocas: Troca[] }[] = []
  const ilegiveis: string[] = []
  for (const lugar of lugares) {
    const antes = await lugar.ler().catch(() => null)
    if (antes === null || antes === '') continue
    const r = trocarValor(antes, lugar.campos, direcao, cifra)
    if (r.ilegivel) ilegiveis.push(lugar.nome)
    if (r.trocas.length) lidos.push({ lugar, antes, depois: r.valor, trocas: r.trocas })
  }
  if (!lidos.length) return { ok: true, trocados: 0, ilegiveis }
  const copia = join(pastaServico, ARQUIVO_COPIA)
  mkdirSync(pastaServico, { recursive: true })
  gravarAtomico(copia, JSON.stringify(lidos.map((l) => ({ nome: l.lugar.nome, valor: l.antes }))), 0o600)
  const feitos: typeof lidos = []
  try {
    for (const item of lidos) {
      // Mudou desde a leitura (outra parte do app gravou): não sobrescreve o novo.
      if ((await item.lugar.ler()) !== item.antes) throw new Error(`${item.lugar.nome} mudou durante a troca`)
      await item.lugar.gravar(item.depois)
      feitos.push(item)
      const relido = await item.lugar.ler()
      if (relido !== item.depois || !confere(relido, item.trocas, direcao, cifra)) throw new Error(`${item.lugar.nome} não confere depois de gravar`)
    }
  } catch (error) {
    for (const item of feitos.reverse()) await item.lugar.gravar(item.antes).catch(() => undefined)
    return { ok: false, trocados: 0, ilegiveis, erro: error instanceof Error ? error.message : String(error) }
  }
  rmSync(copia, { force: true })
  return { ok: true, trocados: lidos.length, ilegiveis }
}

interface Troca {
  caminho: string[]
  texto: string
}

/** Troca os campos cifrados de um valor; devolve o valor novo e o que trocou (para conferir). */
function trocarValor(valor: string, campos: string[][], direcao: 'ida' | 'volta', cifra: CifraSistema): { valor: string; trocas: Troca[]; ilegivel: boolean } {
  const raiz = lerRaiz(valor, campos)
  if (raiz === undefined) return { valor, trocas: [], ilegivel: false }
  const trocas: Troca[] = []
  let ilegivel = false
  let novoInteiro = valor
  for (const caminho of campos) {
    const atual = caminho.length ? pegar(raiz, caminho) : valor.trim()
    if (typeof atual !== 'string' || !atual) continue
    const dados = Buffer.from(atual, 'base64')
    const prefixo = dados.subarray(0, 3).toString('latin1')
    try {
      let novo: string
      let texto: string
      if (direcao === 'ida' && prefixo === 'v11') {
        texto = cifra.abrir(dados)
        novo = cifrarV10(texto).toString('base64')
      } else if (direcao === 'volta' && prefixo === 'v10') {
        texto = abrirV10(dados)
        const fechado = cifra.fechar(texto)
        if (fechado.subarray(0, 3).toString('latin1') === 'v10') continue // sem chaveiro agora: fica para depois
        novo = fechado.toString('base64')
      } else continue
      trocas.push({ caminho, texto })
      if (caminho.length) pôr(raiz, caminho, novo)
      else novoInteiro = novo
    } catch {
      ilegivel = true
    }
  }
  if (!trocas.length) return { valor, trocas, ilegivel }
  return { valor: campos.some((c) => c.length) ? JSON.stringify(raiz) : novoInteiro, trocas, ilegivel }
}

/** Relê cada campo trocado e confere que abre no formato novo com o mesmo texto. */
function confere(valor: string, trocas: Troca[], direcao: 'ida' | 'volta', cifra: CifraSistema): boolean {
  const raiz = lerRaiz(valor, trocas.map((t) => t.caminho))
  return trocas.every(({ caminho, texto }) => {
    const atual = caminho.length ? pegar(raiz, caminho) : valor.trim()
    if (typeof atual !== 'string') return false
    const dados = Buffer.from(atual, 'base64')
    try {
      return (direcao === 'ida' ? abrirV10(dados) : cifra.abrir(dados)) === texto && (direcao === 'ida' || dados.subarray(0, 3).toString('latin1') !== 'v10')
    } catch {
      return false
    }
  })
}

/** O JSON do valor (ou null quando o valor inteiro é o base64); undefined = não é JSON. */
function lerRaiz(valor: string, campos: string[][]): unknown {
  if (campos.every((c) => c.length === 0)) return null
  try {
    return JSON.parse(valor) as unknown
  } catch {
    return undefined
  }
}

function pegar(raiz: unknown, caminho: string[]): unknown {
  let atual = raiz
  for (const parte of caminho) {
    if (!atual || typeof atual !== 'object') return undefined
    atual = (atual as Record<string, unknown>)[parte]
  }
  return atual
}

function pôr(raiz: unknown, caminho: string[], valor: string): void {
  let atual = raiz as Record<string, unknown>
  for (const parte of caminho.slice(0, -1)) atual = atual[parte] as Record<string, unknown>
  atual[caminho[caminho.length - 1]] = valor
}

export function gravarAtomico(arquivo: string, conteudo: string, modo: number): void {
  const parcial = `${arquivo}.${process.pid}.tmp`
  writeFileSync(parcial, conteudo, { encoding: 'utf8', mode: modo })
  renameSync(parcial, arquivo)
}

/** Um arquivo JSON/base64 como lugar de segredo (gravação atômica, permissão 0600). */
export function lugarArquivo(nome: string, arquivo: string, campos: string[][]): LugarSegredo {
  return {
    nome,
    campos,
    ler: async () => {
      try {
        return readFileSync(arquivo, 'utf8')
      } catch {
        return null
      }
    },
    gravar: async (valor) => gravarAtomico(arquivo, valor, 0o600)
  }
}
