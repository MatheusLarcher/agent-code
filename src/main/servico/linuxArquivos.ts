/**
 * Modo serviço no Linux: o CONTEÚDO de cada arquivo que ligar/desligar mexe (puro,
 * testável sem Linux). Quem grava é linux.ts — o do sistema por UM script de
 * administrador (adminRunLinux.ts), o do usuário direto na pasta dele.
 *
 * Card `dec-linux-login-automatico`: login automático no GDM (só as duas chaves de
 * `[daemon]` em custom.conf, com o valor anterior guardado) e no SDDM / Plasma Login
 * (arquivo próprio em conf.d); outro gerenciador = para e avisa, sem mexer em nada.
 */
import type { AlvoApp } from './contrato'

export type Gerenciador = 'gdm' | 'sddm' | 'plasmalogin'

export const UNIDADE = 'agent-code-vigia.service'
export const AJUDANTE_PRIORIDADE = '/usr/lib/agent-code/servico/prioridade'
export const ACAO_PRIORIDADE = 'com.larchertech.agentcode.prioridade'
export const POLITICA_PRIORIDADE = `/usr/share/polkit-1/actions/${ACAO_PRIORIDADE}.policy`
export const CONF_SERVICO = '/etc/agent-code/servico.conf'
export const LIGADO_OK = 'AGENTCODE-SERVICO-LIGADO'
export const DESLIGADO_OK = 'AGENTCODE-SERVICO-DESLIGADO'
/** Mesmo teto do vigia do Windows: marca de troca mais velha que isto não segura mais. */
const TROCA_MAX_S = 15 * 60

const NOME_RE = /^[a-z_][a-z0-9_.-]*\$?$/

export function nomeDeUsuarioValido(nome: string): boolean {
  return NOME_RE.test(nome) && nome !== 'root'
}

/** O gerenciador de login pelo alvo do link `display-manager.service`. */
export function gerenciadorDoServico(alvo: string | null): Gerenciador | null {
  const nome = (alvo ?? '').split('/').pop() ?? ''
  if (/^gdm3?\.service$/.test(nome)) return 'gdm'
  if (nome === 'sddm.service') return 'sddm'
  if (nome === 'plasmalogin.service') return 'plasmalogin'
  return null
}

export function arquivoConfDir(g: 'sddm' | 'plasmalogin'): string {
  return g === 'sddm' ? '/etc/sddm.conf.d/zz-agent-code-servico.conf' : '/etc/plasmalogin.conf.d/zz-agent-code-servico.conf'
}

/** `Session=` vazio: o SDDM usa a última sessão que a pessoa abriu (Wayland ou X11). */
export function conteudoConfDir(usuario: string): string {
  return ['# Agent Code — modo serviço: entra sozinho nesta conta ao ligar.', '# Apagado ao desligar o modo.', '[Autologin]', `User=${usuario}`, 'Session=', 'Relogin=false', ''].join('\n')
}

/**
 * Arquivos que o SDDM / Plasma Login leem, na ordem (o último a definir vence):
 * conf.d do pacote, conf.d do sistema (alfabético) e o arquivo principal. O nosso fica de fora.
 */
export function arquivosConfigDm(g: 'sddm' | 'plasmalogin', listar: (pasta: string) => string[]): string[] {
  const nosso = arquivoConfDir(g)
  const daPasta = (pasta: string): string[] =>
    listar(pasta).filter((n) => n.endsWith('.conf')).sort().map((n) => `${pasta}/${n}`).filter((a) => a !== nosso)
  return [...daPasta(`/usr/lib/${g}/${g}.conf.d`), ...daPasta(`/etc/${g}.conf.d`), `/etc/${g}.conf`]
}

/** Usuário do login automático que já valia (`[Autologin] User=`), dados os conteúdos na ordem de leitura. */
export function usuarioAutologin(conteudos: string[]): string | null {
  let usuario: string | null = null
  for (const texto of conteudos) {
    let naSecao = false
    for (const linha of texto.split(/\r?\n/)) {
      const secao = /^\s*\[([^\]]+)\]\s*$/.exec(linha)
      if (secao) naSecao = secao[1].trim() === 'Autologin'
      else if (naSecao) {
        const m = /^\s*User\s*=\s*(.*?)\s*$/.exec(linha)
        if (m) usuario = m[1] || null
      }
    }
  }
  return usuario
}

// ---- GDM: custom.conf --------------------------------------------------------

export interface ChavesGdm {
  AutomaticLoginEnable: string | null
  AutomaticLogin: string | null
}

const CHAVES: (keyof ChavesGdm)[] = ['AutomaticLoginEnable', 'AutomaticLogin']

function secaoDaemon(linhas: string[]): [number, number] | null {
  const inicio = linhas.findIndex((l) => /^\s*\[daemon\]\s*$/.test(l))
  if (inicio < 0) return null
  let fim = linhas.length
  for (let i = inicio + 1; i < linhas.length; i++) {
    if (/^\s*\[/.test(linhas[i])) {
      fim = i
      break
    }
  }
  return [inicio, fim]
}

const chaveRe = (k: string): RegExp => new RegExp(`^\\s*${k}\\s*=(.*)$`)

/** Os valores atuais das duas chaves em `[daemon]` (null = ausente; comentário não conta). */
export function lerChavesGdm(texto: string): ChavesGdm {
  const linhas = texto.split('\n')
  const s = secaoDaemon(linhas)
  const out: ChavesGdm = { AutomaticLoginEnable: null, AutomaticLogin: null }
  if (!s) return out
  for (const k of CHAVES) {
    for (let i = s[0] + 1; i < s[1]; i++) {
      const m = chaveRe(k).exec(linhas[i])
      if (m) out[k] = m[1].trim()
    }
  }
  return out
}

/** Põe (ou tira, com null) só as duas chaves em `[daemon]`; o resto do arquivo fica igual. */
export function editarGdm(texto: string, valores: ChavesGdm): string {
  const linhas = texto.split('\n')
  let s = secaoDaemon(linhas)
  if (!s) {
    if (CHAVES.every((k) => valores[k] === null)) return texto
    const fimSemVazio = linhas.length && linhas[linhas.length - 1] === '' ? linhas.length - 1 : linhas.length
    linhas.splice(fimSemVazio, 0, ...(fimSemVazio ? [''] : []), '[daemon]')
    s = secaoDaemon(linhas)!
  }
  for (const k of CHAVES) {
    const v = valores[k]
    const [inicio, fim] = secaoDaemon(linhas)!
    const achadas: number[] = []
    for (let i = inicio + 1; i < fim; i++) if (chaveRe(k).test(linhas[i])) achadas.push(i)
    if (v === null) {
      for (const i of achadas.reverse()) linhas.splice(i, 1)
      continue
    }
    if (achadas.length) {
      linhas[achadas[0]] = `${k}=${v}`
      for (const i of achadas.slice(1).reverse()) linhas.splice(i, 1)
      continue
    }
    // Depois da última linha com conteúdo da seção (antes das linhas vazias do fim dela).
    let onde = fim
    while (onde - 1 > inicio && linhas[onde - 1].trim() === '') onde--
    linhas.splice(onde, 0, `${k}=${v}`)
  }
  return linhas.join('\n')
}

// ---- Do usuário: vigia, bloqueio e unidade systemd -------------------------

export const shq = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

/**
 * O vigia (bash, roda pela unidade do usuário): abre o app se não houver um aberto
 * (no máximo 5 vezes em 2 min, com 3 s entre elas), não reabre enquanto a marca de
 * troca de versão for recente e reaplica a prioridade a cada 30 s pelo ajudante root
 * (liberado sem senha só para esta conta pela regra polkit). Saída vai para o journal.
 */
export function scriptVigia(alvo: AlvoApp): string {
  const ambiente = Object.entries(alvo.ambiente)
    .filter(([k]) => /^[A-Z_][A-Z0-9_]*$/.test(k))
    .map(([k, v]) => `export ${k}=${shq(v)}`)
  return [
    '#!/bin/bash',
    '# Agent Code — vigia do modo serviço (Linux). Gerado ao ligar o modo; apagado ao desligar.',
    'set -u',
    `EXE=${shq(alvo.exe)}`,
    `ARGS=(${alvo.args.map(shq).join(' ')})`,
    `CWD=${shq(alvo.cwd)}`,
    `MARCA=${shq(alvo.marcaTroca)}`,
    `AJUDANTE=${shq(AJUDANTE_PRIORIDADE)}`,
    ...ambiente,
    'REAL="$(readlink -f -- "$EXE")"',
    'EU="$(id -u)"',
    'lancamentos=()',
    'ultimo_prio=0',
    '',
    '# O processo principal deste usuário: o mesmo executável, sem --type= (os filhos do Electron têm).',
    'principal() {',
    '  local d pid',
    '  for d in /proc/[0-9]*; do',
    '    [ -O "$d" ] || continue',
    '    [ "$(readlink "$d/exe" 2>/dev/null)" = "$REAL" ] || continue',
    "    tr '\\0' '\\n' <\"$d/cmdline\" 2>/dev/null | grep -q -- '^--type=' && continue",
    '    pid="${d#/proc/}"',
    '    echo "$pid"',
    '    return 0',
    '  done',
    '  return 1',
    '}',
    '',
    'troca_recente() {',
    '  [ -f "$MARCA" ] || return 1',
    `  (( $(date +%s) - $(stat -c %Y -- "$MARCA" 2>/dev/null || echo 0) < ${TROCA_MAX_S} ))`,
    '}',
    '',
    'pode_lancar() {',
    '  local agora="$1" t novos=()',
    '  for t in "${lancamentos[@]}"; do (( agora - t < 120 )) && novos+=("$t"); done',
    '  lancamentos=("${novos[@]}")',
    '  local n=${#lancamentos[@]}',
    '  (( n == 0 )) && return 0',
    '  local ultimo=${lancamentos[n-1]}',
    '  (( agora - ultimo < 3 )) && return 1',
    '  (( n >= 5 && agora - ultimo < 60 )) && return 1',
    '  return 0',
    '}',
    '',
    'echo "vigia: no ar (app: $EXE)"',
    'while true; do',
    '  agora=$(date +%s)',
    '  if pid="$(principal)"; then',
    '    if (( agora - ultimo_prio >= 30 )); then',
    '      pkexec "$AJUDANTE" aplicar "$pid" >/dev/null 2>&1 || echo "vigia: prioridade não aplicada ao $pid"',
    '      ultimo_prio=$agora',
    '    fi',
    '  elif troca_recente; then',
    '    :',
    '  elif pode_lancar "$agora"; then',
    '    lancamentos+=("$agora")',
    '    echo "vigia: o app não está aberto; abrindo"',
    '    ( cd -- "$CWD" 2>/dev/null; exec setsid "$EXE" "${ARGS[@]}" --minimizado >/dev/null 2>&1 ) &',
    '    ultimo_prio=$(( agora - 25 ))',
    '  fi',
    '  sleep 2',
    'done',
    ''
  ].join('\n')
}

/**
 * Bloqueia a sessão logo no login — só quando ele foi o automático (até 5 min do boot);
 * quem entra depois, digitando a senha, não é bloqueado de novo. Só é instalado quando o
 * Linux pedia senha antes do modo serviço: quem já entrava sozinho continua entrando direto.
 */
export function scriptBloquear(): string {
  return [
    '#!/bin/sh',
    '# Agent Code — modo serviço: bloqueia a tela logo depois do login automático.',
    'uptime_s=$(cut -d. -f1 /proc/uptime)',
    '[ "$uptime_s" -lt 300 ] || exit 0',
    's=$(loginctl show-user "$(id -u)" -p Display --value 2>/dev/null)',
    'if [ -n "$s" ]; then exec loginctl lock-session "$s"; fi',
    'exec loginctl lock-session',
    ''
  ].join('\n')
}

/** Autostart (KDE e GNOME leem `~/.config/autostart`). */
export function desktopBloquear(script: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Agent Code — bloquear a tela no login',
    `Exec=/bin/sh "${script.replace(/(["`$\\])/g, '\\$1')}"`,
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    'X-KDE-autostart-phase=1',
    ''
  ].join('\n')
}

/** Unidade do usuário: sobe com a sessão gráfica (tem DISPLAY/WAYLAND_DISPLAY) e volta se cair. */
export function unidadeSystemd(vigia: string): string {
  return [
    '[Unit]',
    'Description=Agent Code - vigia do modo serviço',
    'After=graphical-session.target',
    'PartOf=graphical-session.target',
    'StartLimitIntervalSec=0',
    '',
    '[Service]',
    'Type=simple',
    `ExecStart=/bin/bash "${vigia.replace(/%/g, '%%').replace(/(["\\])/g, '\\$1')}"`,
    'Restart=always',
    'RestartSec=3',
    // Parar o vigia (desligar) não pode levar o app junto.
    'KillMode=process',
    '',
    '[Install]',
    'WantedBy=graphical-session.target',
    ''
  ].join('\n')
}

// ---- Do sistema (root): o que o script de administrador grava ---------------

export interface ConfSistema {
  usuario: string
  uid: number
  exe: string
  pastasAlta: string[]
}

/** Lida pelo ajudante de prioridade (só root grava): quem e o quê ele pode mexer. */
export function conteudoConf(c: ConfSistema): string {
  return [`UID_DONO=${c.uid}`, `APP_EXE=${c.exe}`, ...c.pastasAlta.map((p) => `PASTA_ALTA=${p}`), ''].join('\n')
}

/**
 * Libera o ajudante de prioridade SEM senha só para esta conta. Sem `subject.local`/
 * `active`: o vigia roda pela unidade do usuário, fora da sessão do logind.
 */
export function regraPolkit(usuario: string): string {
  return [
    `// Agent Code — modo serviço: prioridade do app sem senha para "${usuario}".`,
    '// Gravada ao ligar o modo serviço; apagada ao desligar.',
    'polkit.addRule(function (action, subject) {',
    `  if (action.id == "${ACAO_PRIORIDADE}" && subject.user == "${usuario}") {`,
    '    return polkit.Result.YES;',
    '  }',
    '});',
    ''
  ].join('\n')
}

export const regraPolkitArquivo = (uid: number): string => `/etc/polkit-1/rules.d/49-agent-code-prioridade-${uid}.rules`

/** Um arquivo do sistema: destino, permissão e conteúdo (vai em base64 no script). */
export interface ArquivoSistema {
  destino: string
  modo: '0644' | '0755'
  conteudo: string
}

const ESCREVER = [
  'escrever() {',
  '  local destino="$1" modo="$2" tmp',
  '  mkdir -p -- "$(dirname -- "$destino")"',
  '  tmp="$(mktemp "$(dirname -- "$destino")/.agent-code-XXXXXX")"',
  '  printf %s "$3" | base64 -d >"$tmp"',
  '  chmod "$modo" -- "$tmp" && chown root:root -- "$tmp" && mv -f -- "$tmp" "$destino"',
  '}'
]

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

/** Script root do ligar: grava cada arquivo de forma atômica; a marca só sai se tudo passou. */
export function scriptLigarSistema(arquivos: ArquivoSistema[]): string {
  return [
    'set -eu',
    'umask 022',
    ...ESCREVER,
    ...arquivos.map((a) => `escrever ${shq(a.destino)} ${a.modo} ${shq(b64(a.conteudo))}`),
    `echo ${LIGADO_OK}`,
    ''
  ].join('\n')
}

/** Script root do desligar: devolve o gerenciador de login e apaga o resto (tolera já desfeito). */
export function scriptDesligarSistema(o: { gravar: ArquivoSistema[]; apagar: string[] }): string {
  return [
    'set -u',
    'umask 022',
    'falhou=0',
    ...ESCREVER,
    ...o.gravar.map((a) => `escrever ${shq(a.destino)} ${a.modo} ${shq(b64(a.conteudo))} || falhou=1`),
    ...o.apagar.map((p) => `rm -f -- ${shq(p)} || falhou=1`),
    'rmdir /usr/lib/agent-code/servico /etc/agent-code 2>/dev/null || true',
    `[ "$falhou" = 0 ] && echo ${DESLIGADO_OK}`,
    ''
  ].join('\n')
}
