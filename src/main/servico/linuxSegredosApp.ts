/**
 * Onde estão os logins deste app que o `safeStorage` cifra, e a ida/volta deles
 * (linuxSegredos.ts) com o `safeStorage` de verdade. Só Linux com o modo serviço.
 *
 * Lugares: a senha do Postgres (`storage-bootstrap.json`), a chave local do cofre
 * (`vault/frase.local`), as chaves locais marcadas `sensitive` (chaves de API, o
 * token do celular, o GitHub) e o login do Codex quando o banco é o desta máquina.
 * Fica de fora a cópia das contas Claude no banco: ela já não grava sem chaveiro e a
 * origem dela são as pastas das contas, que não mudam.
 */
import { safeStorage } from 'electron'
import { chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { CLAUDE_ACCOUNT_CREDENTIALS_KV_KEY } from '../accounts/accountBackup'
import { readPersistedKv, writePersistedKv } from '../persistence/kvFacade'
import { PERSISTED_KEY_REGISTRY, isLocalPersistedKey } from '../persistence/keyRegistry'
import { gravarModoSegredos, lerModoSegredos, lugarArquivo, migrarSegredos, type CifraSistema, type LugarSegredo } from './linuxSegredos'

let basicNesteProcesso = false

/** Este processo abriu com os logins fora do chaveiro (decidido no boot). */
export function segredosForaDoChaveiro(): boolean {
  return basicNesteProcesso
}

/** Antes do `ready`: com o modo ligado, o `safeStorage` usa o backend basic. */
export function prepararSegredosNoBoot(pastaServico: string, appendSwitch: (nome: string, valor: string) => void): boolean {
  basicNesteProcesso = process.platform === 'linux' && lerModoSegredos(pastaServico) === 'basic'
  if (basicNesteProcesso) appendSwitch('password-store', 'basic')
  return basicNesteProcesso
}

/** Primeira coisa do `whenReady`: sem isto o basic fica sem cifra nenhuma (provado no Electron 42). */
export function ligarCifraBasic(): void {
  if (basicNesteProcesso) safeStorage.setUsePlainTextEncryption(true)
}

const cifra: CifraSistema = {
  abrir: (dados) => safeStorage.decryptString(dados),
  fechar: (texto) => safeStorage.encryptString(texto)
}

export interface LugaresDeps {
  userData: string
  dadosDir: () => string
  /** O banco é o PostgreSQL da nuvem: o login do Codex não sai do chaveiro para lá. */
  nuvem: () => Promise<boolean>
  /** Arquivos que passam a guardar logins (o SQLite local das chaves): ficam só para a conta (0600). */
  arquivosProtegidos: () => string[]
}

export async function lugaresDeSegredo(d: LugaresDeps): Promise<LugarSegredo[]> {
  const kv = (key: string, campos: string[][]): LugarSegredo => ({
    nome: key,
    campos,
    ler: () => readPersistedKv(key),
    gravar: (valor) => writePersistedKv(key, valor)
  })
  const locais = Object.entries(PERSISTED_KEY_REGISTRY)
    .filter(([key, def]) => 'sensitive' in def && def.sensitive && isLocalPersistedKey(key) && key !== CLAUDE_ACCOUNT_CREDENTIALS_KV_KEY)
    .map(([key]) => kv(key, [['safeStorage'], ['enc']]))
  const nuvem = await d.nuvem().catch(() => true)
  return [
    lugarArquivo('senha do banco', join(d.userData, 'storage-bootstrap.json'), [['local', 'encryptedPassword'], ['postgres', 'encryptedPassword']]),
    lugarArquivo('chave do cofre', join(d.dadosDir(), 'vault', 'frase.local'), [[]]),
    ...locais,
    ...(nuvem ? [] : [kv('codexAuth', [['enc']])])
  ]
}

/** Ligar: v11 → v10 com o chaveiro ainda aberto; o próximo boot já sobe em basic. */
export async function idaDosSegredos(pastaServico: string, d: LugaresDeps): Promise<{ ok: boolean; mensagem?: string }> {
  const r = await migrarSegredos(await lugaresDeSegredo(d), 'ida', cifra, pastaServico)
  if (!r.ok) return { ok: false, mensagem: r.erro }
  for (const arquivo of d.arquivosProtegidos()) {
    try {
      if (existsSync(arquivo)) chmodSync(arquivo, 0o600)
    } catch {
      /* a pasta da conta já é fechada para os outros; o arquivo segue igual */
    }
  }
  gravarModoSegredos(pastaServico, 'basic')
  const aviso = r.ilegiveis.length
    ? `${r.ilegiveis.length === 1 ? 'Um login já não abria' : `${r.ilegiveis.length} logins já não abriam`} antes e ${r.ilegiveis.length === 1 ? 'continua' : 'continuam'} assim (${r.ilegiveis.join(', ')}).`
    : undefined
  return { ok: true, mensagem: aviso }
}

/** Desligar: a volta fica para a próxima abertura com o chaveiro (até lá o v10 abre nos dois modos). */
export function marcarVoltaDosSegredos(pastaServico: string): void {
  if (lerModoSegredos(pastaServico) !== 'chaveiro') gravarModoSegredos(pastaServico, 'voltar')
}

/**
 * Boot depois de desligar: com o chaveiro de verdade aberto, v10 → chaveiro. Sem ele
 * (trancado, ou o sistema sem chaveiro), fica para a próxima abertura.
 */
export async function voltaDosSegredosNoBoot(pastaServico: string, d: LugaresDeps, log: (linha: string) => void): Promise<void> {
  if (process.platform !== 'linux' || basicNesteProcesso || lerModoSegredos(pastaServico) !== 'voltar') return
  if (safeStorage.getSelectedStorageBackend() === 'basic_text' || !safeStorage.isEncryptionAvailable()) {
    log('modo serviço: logins ainda fora do chaveiro (chaveiro indisponível agora); tento na próxima abertura')
    return
  }
  const r = await migrarSegredos(await lugaresDeSegredo(d), 'volta', cifra, pastaServico)
  if (!r.ok) {
    log(`modo serviço: a volta dos logins ao chaveiro falhou (${r.erro}); tento na próxima abertura`)
    return
  }
  gravarModoSegredos(pastaServico, 'chaveiro')
  log(`modo serviço: ${r.trocados} login(s) de volta ao chaveiro`)
}
