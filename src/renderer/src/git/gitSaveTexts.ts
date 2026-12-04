import type { GitFileKind, GitSaveFile } from '@shared/git'

/** Textos da janela de salvar (tela B) e do pedido ao agente. Nunca o valor de um segredo. */

export const KIND_LABEL: Record<GitFileKind, string> = {
  modified: 'Alterado',
  added: 'Novo',
  untracked: 'Novo',
  deleted: 'Apagado',
  renamed: 'Renomeado',
  conflict: 'Em conflito'
}

const SECRET_KIND_LABEL: Record<string, string> = {
  'private-key': 'uma chave privada',
  'openai-key': 'uma chave de API',
  'github-token': 'um token do GitHub',
  'slack-token': 'um token do Slack',
  'google-key': 'uma chave do Google',
  'aws-access-key': 'uma chave da AWS',
  jwt: 'um token de acesso (JWT)',
  'bearer-token': 'um token de acesso',
  'url-password': 'uma senha dentro de um endereço',
  'assigned-secret': 'uma senha ou chave escrita no código'
}

export const WHY_SECRET = 'Parece ter uma senha ou chave. Não vai para o GitHub.'
export const WHY_TOO_LARGE = 'Arquivo grande demais para o GitHub (mais de 100 MB).'
export const NOTE_LARGE = 'Arquivo grande: deixa o projeto pesado.'
export const ASK_AGENT = 'Pedir para o agente conferir'
export const BUSY_TITLE = 'O agente ainda está trabalhando neste projeto.'
export const BUSY_TEXT = 'Se salvar agora, pode ir junto um trabalho pela metade.'

export function whyBlocked(file: GitSaveFile): string {
  return file.blocked === 'too-large' ? WHY_TOO_LARGE : WHY_SECRET
}

/** O que foi achado, em palavras simples (só o tipo). */
export function secretKindLabel(file: GitSaveFile): string {
  if (file.blocked === 'secret-name') return 'o nome de um arquivo de senhas ou chaves (como .env ou .pem)'
  return SECRET_KIND_LABEL[file.secretKind ?? ''] ?? 'uma senha ou chave'
}

/** A mensagem pronta que vai para a caixa de mensagem do chat do projeto. */
export function askAgentMessage(file: GitSaveFile): string {
  if (file.blocked === 'too-large') {
    return (
      `O arquivo "${file.path}" ficou de fora do salvamento (commit): tem mais de 100 MB e o GitHub não aceita. ` +
      'Ponha esse arquivo no .gitignore ou guarde-o com o Git LFS, e me diga o que fez.'
    )
  }
  return (
    `O arquivo "${file.path}" ficou de fora do salvamento (commit): a conferência encontrou ${secretKindLabel(file)}. ` +
    'Confira se é mesmo um segredo, sem me mostrar o valor. Se for, tire do arquivo ou ponha o arquivo no .gitignore. ' +
    'Se não for, pode incluir esse arquivo num salvamento pelo git.'
  )
}

export const savedToast = (n: number): string => `Salvo (commit): ${n} ${n === 1 ? 'arquivo' : 'arquivos'}.`
export const sentToast = (n: number): string => `Salvo e enviado (commit + push): ${n} ${n === 1 ? 'arquivo' : 'arquivos'}.`
