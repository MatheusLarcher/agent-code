/**
 * Tarefas de configuração que o próprio agente executa no lugar do usuário.
 *
 * Cada tarefa é um pedido pronto: o botão da tela abre um chat de sandbox e
 * manda o `prompt`; na bolha aparece só o `display`. O agente usa as
 * ferramentas que já tem (controle do Windows, Chrome, terminal) — nada aqui
 * roda sozinho, e o usuário acompanha e aprova pelo chat como em qualquer pedido.
 */

export type SetupTaskId = 'chrome-extension' | 'backup-pendencias'

export interface SetupTask {
  id: SetupTaskId
  /** O que aparece na bolha do usuário. */
  display: string
  /** O pedido inteiro, que vai ao agente. */
  prompt: string
}

/** Só caminho absoluto do Windows ou POSIX, sem quebra de linha: ele entra no prompt. */
function safeDir(dir: string): string {
  const clean = dir.trim()
  if (!clean || /[\r\n`]/.test(clean) || !(/^[A-Za-z]:[\\/]/.test(clean) || clean.startsWith('/'))) {
    throw new Error('Pasta da extensão inválida')
  }
  return clean
}

/** Sistemas em que o agente consegue clicar na tela (ver `capacidadesDoSistema().controleJanelas`). */
export type SistemaComControle = 'windows' | 'linux'

const DISPLAY_CHROME = 'Instale a extensão do Agent Code no meu Chrome.'

/** Instalar a extensão do Agent Code no Chrome do usuário, a partir da pasta já preparada. */
export function chromeExtensionSetupTask(extensionDir: string, sistema: SistemaComControle = 'windows'): SetupTask {
  const dir = safeDir(extensionDir)
  if (sistema === 'linux') return { id: 'chrome-extension', display: DISPLAY_CHROME, prompt: promptLinux(dir) }
  const prompt = [
    'Instale a extensão "Agent Code" no meu Google Chrome. Faça você mesmo, pela tela, com as ferramentas windows_* (controle do Windows) — não me peça para clicar.',
    '',
    'A pasta da extensão já está pronta, não precisa copiar nem editar nada nela:',
    dir,
    '',
    'Passos:',
    '1. Se o Chrome não estiver instalado, instale antes com: winget install -e --id Google.Chrome --accept-source-agreements --accept-package-agreements',
    '2. Descubra os perfis do Chrome: no arquivo %LOCALAPPDATA%\\Google\\Chrome\\User Data\\Local State (JSON), a chave profile.info_cache lista cada pasta de perfil ("Default", "Profile 1"…) com o nome dela. Com um perfil só, use-o. Com mais de um, pergunte-me em qual instalar (AskUserQuestion com os nomes; se dois tiverem o mesmo nome, mostre também a pasta) antes de abrir qualquer coisa.',
    '3. Abra uma janela do Chrome nesse perfil: windows_launch_app com app "chrome" e o argumento --profile-directory=<pasta do perfil>. Não passe chrome://extensions como argumento: o Chrome ignora esse endereço na linha de comando. Se aparecer a janela "Quem está usando o Chrome?", clique no perfil escolhido.',
    '4. Na janela que abriu, escreva chrome://extensions na "Barra de endereço e de pesquisa" e confirme com Enter.',
    '5. Veja se a extensão já está neste perfil (campo "Pesquise extensões" com o texto Agent Code). Se já existe um cartão "Agent Code", não carregue outro: só deixe ativado e, se o cartão mostrar erro, use o "Recarregar" dele. Pule para o passo 9.',
    '6. Ligue o "Modo do desenvolvedor" (canto superior direito), se estiver desligado.',
    '7. Clique em "Carregar sem compactação" (em inglês, "Load unpacked").',
    '8. Na janela de escolher pasta, escreva o caminho acima no campo "Pasta" e confirme em "Selecionar pasta".',
    '9. Confira na tela que o cartão "Agent Code" está ativado e sem erro. Depois confirme a conexão com a ferramenta chrome_status: conectada = terminou.',
    '',
    'Regras:',
    '- Não mexa em outras extensões nem em outras configurações do Chrome, e não feche abas nem janelas minhas. No fim, feche só a janela que você abriu.',
    '- Se algo impedir (política da empresa bloqueando o modo do desenvolvedor, ferramenta windows_* recusada, janela que não aparece), pare e diga exatamente o que apareceu na tela. Não tente outro caminho, como editar arquivos do perfil do Chrome ou o registro.',
    '',
    'No fim, responda em uma ou duas linhas: instalada e conectada, ou o que faltou.'
  ].join('\n')
  return { id: 'chrome-extension', display: DISPLAY_CHROME, prompt }
}

/** Linux com KDE Plasma: Chrome pelo .deb oficial (apt), perfis em ~/.config/google-chrome. */
function promptLinux(dir: string): string {
  return [
    'Instale a extensão "Agent Code" no meu Google Chrome. Faça você mesmo, pela tela, com as ferramentas windows_* (controle do computador, no KDE Plasma) — não me peça para clicar.',
    '',
    'A pasta da extensão já está pronta, não precisa copiar nem editar nada nela:',
    dir,
    '',
    'Passos:',
    '1. Veja se o Chrome está instalado (comando: command -v google-chrome-stable). Se não estiver, baixe o pacote oficial https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb para uma pasta temporária e instale com apt-get install -y <caminho do .deb>, como administrador (app_rodar_como_admin; sem ela, pkexec). O pacote já cadastra o repositório do Google no apt para as atualizações.',
    '2. Descubra os perfis do Chrome: no arquivo ~/.config/google-chrome/Local State (JSON), a chave profile.info_cache lista cada pasta de perfil ("Default", "Profile 1"…) com o nome dela. Com um perfil só, use-o. Com mais de um, pergunte-me em qual instalar (AskUserQuestion com os nomes; se dois tiverem o mesmo nome, mostre também a pasta) antes de abrir qualquer coisa. Sem esse arquivo (Chrome nunca aberto), use "Default".',
    '3. Abra uma janela do Chrome nesse perfil: windows_launch_app com app "google-chrome-stable" e o argumento --profile-directory=<pasta do perfil>. Não passe chrome://extensions como argumento: o Chrome ignora esse endereço na linha de comando. Se aparecer a janela "Quem está usando o Chrome?", clique no perfil escolhido.',
    '4. Na primeira ação com o mouse ou o teclado, o KDE mostra uma janela pedindo autorização para controlar o computador: avise-me para eu confirmar e espere.',
    '5. Na janela que abriu, escreva chrome://extensions na "Barra de endereço e de pesquisa" e confirme com Enter.',
    '6. Veja se a extensão já está neste perfil (campo "Pesquise extensões" com o texto Agent Code). Se já existe um cartão "Agent Code", não carregue outro: só deixe ativado e, se o cartão mostrar erro, use o "Recarregar" dele. Pule para o passo 10.',
    '7. Ligue o "Modo do desenvolvedor" (canto superior direito), se estiver desligado.',
    '8. Clique em "Carregar sem compactação" (em inglês, "Load unpacked").',
    '9. Na janela de escolher pasta, escreva o caminho acima no campo de local (se ele não aparecer, Ctrl+L mostra) e confirme a escolha da pasta.',
    '10. Confira na tela que o cartão "Agent Code" está ativado e sem erro. Depois confirme a conexão com a ferramenta chrome_status: conectada = terminou.',
    '',
    'Regras:',
    '- Não mexa em outras extensões nem em outras configurações do Chrome, e não feche abas nem janelas minhas. No fim, feche só a janela que você abriu.',
    '- Se algo impedir (autorização do KDE negada, política bloqueando o modo do desenvolvedor, ferramenta windows_* recusada, janela que não aparece), pare e diga exatamente o que apareceu na tela. Não tente outro caminho, como editar arquivos do perfil do Chrome em ~/.config/google-chrome.',
    '',
    'No fim, responda em uma ou duas linhas: instalada e conectada, ou o que faltou.'
  ].join('\n')
}

/** Texto de uma pendência que entra no prompt: uma linha, sem crase (que abriria código no meio). */
const oneLine = (text: string): string => text.replace(/[\r\n`]+/g, ' ').trim().slice(0, 300)

export interface BackupPendingItem {
  kind: 'mcp' | 'plugin' | 'segredo' | 'login'
  name: string
  origin: string
  command: string
}

/** Instalar o que faltou depois de restaurar um backup: programas dos servidores MCP e plugins do Claude. */
export function backupPendingSetupTask(items: readonly BackupPendingItem[]): SetupTask {
  const lines = items
    .filter((item) => item.kind === 'mcp' || item.kind === 'plugin')
    .map((item) =>
      item.kind === 'plugin'
        ? `- Plugin "${oneLine(item.name)}" (de ${oneLine(item.origin) || 'marketplace desconhecido'}): instale com o comando: ${oneLine(item.command)}`
        : `- Servidor MCP "${oneLine(item.name)}" (${oneLine(item.origin) === 'user' ? 'de todos os projetos' : `do projeto ${oneLine(item.origin)}`}): ele é chamado com: ${oneLine(item.command)}`
    )
  const prompt = [
    'Restaurei um backup do Agent Code neste computador e faltam alguns programas que eu usava. Instale-os para mim.',
    '',
    ...lines,
    '',
    'Como fazer:',
    '- Servidor MCP: a configuração já foi restaurada; falta só o programa da primeira palavra do comando existir aqui. Descubra de onde ele vem (npx/npm, uvx/pip, winget, apt) e instale. Confirme que o programa abre (por exemplo com --version ou --help).',
    '- Plugin: rode o comando indicado no terminal. Se o marketplace ainda não estiver adicionado, adicione-o antes com claude plugin marketplace add.',
    '',
    'Regras:',
    '- Não mexa no ~/.claude.json nem nas configurações de MCP: elas já vieram do backup.',
    '- Peça minha confirmação antes de instalar algo que exija senha de administrador.',
    '- Se algo não puder ser instalado, diga o motivo e siga para o próximo.',
    '',
    'No fim, responda com a lista do que ficou instalado e do que faltou.'
  ].join('\n')
  return { id: 'backup-pendencias', display: 'Instale os programas que faltaram depois de restaurar o backup.', prompt }
}
