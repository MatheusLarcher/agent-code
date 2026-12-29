import { readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'

/**
 * Onde o seletor de projeto abre: a pasta que CONTÉM o último projeto escolhido
 * (…/GitHub, e não …/GitHub/meu-projeto), para o vizinho estar a um clique.
 * Fica no userData, e não na pasta de dados: o caminho só vale neste PC.
 */
const ARQUIVO = 'ultima-pasta-projeto.json'

async function pastaExiste(p: string): Promise<boolean> {
  return stat(p).then((s) => s.isDirectory(), () => false)
}

/** A pasta, ou a primeira acima dela que ainda existe. `undefined` = o sistema escolhe. */
async function existenteOuAcima(pasta: string): Promise<string | undefined> {
  for (let atual = pasta; ; atual = dirname(atual)) {
    if (await pastaExiste(atual)) return atual
    if (dirname(atual) === atual) return undefined
  }
}

/** `recentes`: projetos já usados, do mais novo ao mais antigo; servem enquanto nada foi escolhido. */
export async function pastaInicialDoSeletor(userData: string, recentes: () => Promise<string[]>): Promise<string | undefined> {
  try {
    const { pasta } = JSON.parse(await readFile(join(userData, ARQUIVO), 'utf8')) as { pasta?: unknown }
    if (typeof pasta === 'string' && isAbsolute(pasta)) return await existenteOuAcima(pasta)
  } catch {
    /* nunca escolheu, ou arquivo ilegível: usa os projetos recentes */
  }
  for (const cwd of await recentes().catch(() => [])) {
    if (isAbsolute(cwd) && (await pastaExiste(cwd))) return dirname(cwd)
  }
  return undefined
}

/** Melhor esforço: falhar em gravar não pode impedir de abrir o projeto. */
export async function lembrarPastaDoProjeto(userData: string, projeto: string): Promise<void> {
  await writeFile(join(userData, ARQUIVO), JSON.stringify({ pasta: dirname(projeto) }), 'utf8').catch(() => undefined)
}
