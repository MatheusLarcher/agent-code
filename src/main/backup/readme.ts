import type { BackupArchive } from './inventory'

/**
 * O `LEIA-ME.txt` de cada arquivo: quem abre o zip no explorador de arquivos
 * descobre o que é e como restaurar sem precisar do app aberto. Texto simples,
 * para quem não é técnico. De propósito NÃO explica como abrir o cofre.
 */

const WHAT: Record<BackupArchive, string[]> = {
  conversas: [
    'Este é o arquivo de CONVERSAS de um backup do Agent Code.',
    'Ele guarda as conversas, o quadro de tarefas, os planos e os anexos.'
  ],
  restante: [
    'Este é o arquivo RESTANTE de um backup do Agent Code.',
    'Ele guarda as memórias, o cofre, as configurações, o login das contas e',
    'as skills, ferramentas e servidores MCP que você adicionou.'
  ]
}

export function readmeText(archive: BackupArchive, info: { createdAt: string; machine: string; appVersion: string }): Buffer {
  const lines = [
    'BACKUP DO AGENT CODE',
    '====================',
    '',
    ...WHAT[archive],
    '',
    `Feito em:   ${info.createdAt}`,
    `Computador: ${info.machine}`,
    `Versão:     ${info.appVersion}`,
    '',
    'SÃO DOIS ARQUIVOS',
    '-----------------',
    'Cada backup tem dois arquivos: o de conversas e o restante (memórias,',
    'cofre, configurações e extras). Cada um funciona sozinho: dá para restaurar',
    'só um deles. Para voltar tudo, guarde os dois juntos.',
    '',
    'COMO RESTAURAR',
    '--------------',
    '1. Abra o Agent Code.',
    '2. Vá em Configurações > Backup e dados.',
    '3. Clique em "Restaurar de um arquivo…" e escolha este arquivo',
    '   (ou os dois arquivos do backup).',
    '',
    'Num computador novo, na primeira vez que o Agent Code abrir, escolha',
    '"Tenho um backup" e aponte para os arquivos.',
    '',
    'Não é preciso descompactar nada: o app lê o arquivo como ele está.',
    'Não mude o conteúdo do arquivo: o app confere cada item antes de restaurar',
    'e recusa um arquivo alterado.'
  ]
  if (archive === 'restante') {
    lines.push(
      '',
      'SUAS MEMÓRIAS',
      '-------------',
      'A pasta "memorias" tem as suas memórias em arquivos de texto. Dá para',
      'abrir e ler em qualquer editor de texto, mesmo sem o Agent Code.',
      '',
      'CUIDADO: ESTE ARQUIVO TEM SENHAS',
      '--------------------------------',
      'Este arquivo contém senhas, chaves de acesso e o login das suas contas.',
      'Quem tiver este arquivo pode usar as suas contas. Guarde em lugar seguro',
      'e não envie para outras pessoas.'
    )
  }
  // CRLF: o Bloco de Notas antigo do Windows não quebra linha só com LF.
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8')
}
