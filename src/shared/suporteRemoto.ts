// Contrato do suporte remoto: o que o exe do cliente, o relay e o Agent Code
// combinam entre si. Duas partes:
//
//  1. PAREAMENTO (nosso, pequeno): o exe disca para o relay por WebSocket em
//     `SUPORTE_CAMINHOS.ws`, mostra um código e espera. O Agent Code chama
//     `POST SUPORTE_CAMINHOS.parear` com o código que o cliente leu; o relay
//     pergunta ao exe, a janela pergunta ao cliente e, no Permitir, o exe gera
//     o token. A segurança é o código, o Permitir do cliente e o bloqueio de
//     tentativas erradas no relay: não há chave da equipe.
//  2. CHAMADAS (MCP padrão): JSON-RPC por HTTP sem estado em
//     `SUPORTE_CAMINHOS.mcp/<sessão>`, com `Authorization: Bearer <token>`. O
//     relay desce a requisição ao exe pelos mesmos frames `open`/`data`/`end` e
//     sobe a resposta por `head`/`data`/`end` que já servem o celular.
//
// Os mesmos nomes e números existem em `src/suporte/Contrato.cs` (exe) e no topo
// de `broker/src/suporte.js` (relay, publicado sozinho na VPS); o teste
// `suporteRemoto.test.ts` lê os dois como texto e confere com este arquivo.
// Nada de chave, token ou código real aqui: o repositório é público.

/** Versão do protocolo de pareamento. Sobe quando uma mudança quebra exe antigo.
 *  v2: código fixo por PC (o relay não derruba o exe ao fim da sessão nem por ócio),
 *  confiança por credencial do técnico e presença. Exe v1 segue como antes. */
export const SUPORTE_PROTOCOLO = 2
/** Exe abaixo desta versão recebe `atualize` e mostra o link de download. */
export const SUPORTE_PROTOCOLO_MINIMO = 1

/** Caminhos no relay (o host é `REMOTE_PUBLIC_HOST`, de `src/shared/ipc.ts`). */
export const SUPORTE_CAMINHOS = {
  /** WebSocket em que o exe do cliente disca e fica esperando. */
  ws: '/__suporte',
  /** POST do Agent Code: código + nome do técnico. */
  parear: '/suporte/parear',
  /** Chamadas MCP: `<mcp>/<sessão>`, token no cabeçalho. */
  mcp: '/suporte/mcp',
  /** Fluxo de eventos de estado da sessão (SSE): `<eventos>/<sessão>`. */
  eventos: '/suporte/eventos',
  /** POST do Agent Code para encerrar a sessão: `<encerrar>/<sessão>`. */
  encerrar: '/suporte/encerrar',
  /** POST do Agent Code: quais máquinas que confiam nele estão online. */
  presenca: '/suporte/presenca',
  /** GET sem token: redireciona para o download do exe. */
  download: '/suporte'
} as const

/** Para onde `GET /suporte` redireciona: o exe da release mais recente. */
export const SUPORTE_DOWNLOAD_URL =
  'https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-Suporte.exe'

/** Recursos que o cliente liga e desliga na janela. A ordem é a da janela. */
export const SUPORTE_RECURSOS = ['tela', 'comandos', 'arquivos', 'chrome', 'celular', 'administrador'] as const
export type SuporteRecurso = (typeof SUPORTE_RECURSOS)[number]

/** Nascem ligados no Permitir da sessão. */
export const SUPORTE_RECURSOS_BASICOS = ['tela', 'comandos', 'arquivos'] as const
/** Nascem desligados e travados até o técnico pedir e o cliente permitir. */
export const SUPORTE_RECURSOS_EXTRAS = ['chrome', 'celular', 'administrador'] as const

/** Estado de um recurso do lado do cliente. */
export type SuporteEstadoRecurso =
  /** O cliente permitiu e não desligou: as ferramentas respondem. */
  | 'ligado'
  /** O cliente desligou na janela: "o cliente desligou este recurso". */
  | 'desligado'
  /** Extra ainda não pedido: "peça ao cliente com remoto_pedir_recurso". */
  | 'travado'

/** Prefixo de toda ferramenta que o exe declara. */
export const SUPORTE_PREFIXO_FERRAMENTA = 'remoto_'

/** Limites combinados entre as três pontas. Bytes e milissegundos. */
export const SUPORTE_LIMITES = {
  /** Corpo máximo de uma chamada (requisição ou resposta). */
  chamadaBytes: 32 * 1024 * 1024,
  /** Arquivo máximo por transferência (enviar ou baixar). */
  arquivoBytes: 20 * 1024 * 1024,
  /** Saída de comando por leitura; acima disso vão começo e fim, com aviso do corte. */
  saidaBytes: 200 * 1024,
  /** Tempo de um comando quando a chamada não informa. */
  comandoPadraoMs: 120_000,
  /** Maior tempo que uma chamada pode pedir. */
  comandoMaximoMs: 600_000,
  /** Intervalo do batimento (`ping`) do exe. */
  batimentoMs: 20_000,
  /** Sem nenhum sinal por este tempo = conexão morta. */
  mortoMs: 65_000,
  /** Exe v1 conectado sem técnico por este tempo é desconectado (o v2 espera sem prazo). */
  semTecnicoMs: 15 * 60_000,
  /** Pedido de acesso sem resposta do cliente = recusado. */
  pedidoAcessoMs: 60_000,
  /** Pedido de recurso extra sem resposta do cliente = não permitido. */
  pedidoRecursoMs: 5 * 60_000,
  /** Dígitos do código que o cliente lê para o técnico. */
  codigoDigitos: 9,
  /** Tentativas erradas de código por minuto, por endereço. */
  tentativasPorMinuto: 5,
  /** Bloqueio do endereço que estourou as tentativas. */
  bloqueioMs: 10 * 60_000,
  /** Exes conectados ao mesmo tempo no relay. */
  maximoExes: 2000,
  /** Exes conectados do mesmo endereço (um escritório inteiro atrás de um IP). */
  maximoPorEndereco: 100,
  /** Códigos por chamada de presença. */
  presencaCodigos: 200
} as const
export type SuporteLimite = keyof typeof SUPORTE_LIMITES

// ---- Pareamento: mensagens no WebSocket do exe ---------------------------

/** O que o exe conta de si. `capacidades` é o que este exe sabe fazer (um exe
 *  de outro sistema declara uma lista menor); não assume Windows. */
export interface SuporteInfoExe {
  /** Nome do computador do cliente. */
  pc: string
  /** `windows` hoje; o contrato não assume. */
  sistema: string
  /** Versão do sistema, texto livre. */
  versaoSistema: string
  /** Versão do exe. */
  versao: string
  capacidades: SuporteRecurso[]
  /** O exe está rodando como administrador. */
  admin: boolean
}

/**
 * Credencial do Agent Code de um técnico, criada uma vez naquele PC. `id` é público
 * (16 a 64 de `[A-Za-z0-9_-]`); `segredo` são 256 bits em base64url (43 caracteres)
 * e só sai do Agent Code dentro do `parear` e da presença. Quem guarda a confiança
 * (o exe) guarda só o hash: SHA-256 do segredo (UTF-8), em hex minúsculo.
 */
export interface SuporteCredencial {
  id: string
  segredo: string
}

/** Um técnico em quem o exe confia: o id e o hash do segredo, nunca o segredo. */
export interface SuporteConfiaEm {
  id: string
  hash: string
}

/** exe → relay, primeira mensagem. Com `retomar`, o exe (reaberto elevado, ou de volta
 *  depois de uma queda da conexão) reassume a sessão que já existia. */
export interface SuporteHello extends SuporteInfoExe {
  type: 'hello'
  v: number
  /** `SUPORTE_LIMITES.codigoDigitos` dígitos. No v1, gerado a cada conexão e ausente
   *  ao retomar; no v2, fixo do PC e presente também ao retomar. */
  codigo?: string
  retomar?: { sessao: string; segredo: string; /** O mesmo exe, voltando de uma queda. */ reconexao?: boolean }
  /** v2: este exe sabe voltar para a sessão; sem isso, a queda da conexão é o fim dela. */
  retoma?: boolean
  /** v2: técnicos que entram sem perguntar (o relay só usa para a presença). */
  confiaEm?: SuporteConfiaEm[]
}

/** exe → relay (v2): a lista de confiança mudou durante a conexão. */
export interface SuporteAtualizaConfiaEm {
  type: 'confiaEm'
  confiaEm: SuporteConfiaEm[]
}

/** relay → exe: resposta ao `hello`. */
export type SuporteRespostaHello =
  | { type: 'ready'; sessao?: string }
  /** Exe antigo demais: mostrar o link de download. */
  | { type: 'atualize'; url: string }
  | { type: 'negado'; motivo: SuporteMotivoNegado }

export type SuporteMotivoNegado =
  /** O suporte está desligado no relay. */
  | 'desligado'
  /** Código já em uso por outro exe: gerar outro e tentar de novo. */
  | 'codigo'
  /** Limite de exes conectados. */
  | 'cheio'
  /** `hello` malformado ou retomada inválida. */
  | 'invalido'
  /** Só v1: ficou `semTecnicoMs` sem técnico. */
  | 'ocioso'

/** relay → exe: um técnico informou o código. A janela pergunta ao cliente, salvo
 *  quando a credencial bate com uma confiança (decisão só do exe). */
export interface SuportePedido {
  type: 'pedido'
  id: string
  tecnico: string
  /** v2: nome do PC do técnico. */
  pcTecnico?: string
  /** v2: id do técnico e SHA-256 do segredo, calculado pelo relay. O segredo não
   *  desce ao exe: um exe malicioso não aprende como se passar pelo técnico. O exe
   *  compara com o hash que guardou (tempo constante) e decide sozinho. */
  credencial?: SuporteConfiaEm
}

/** relay → exe: o técnico desistiu antes da resposta; fechar a pergunta. */
export interface SuportePedidoCancelado {
  type: 'cancelado'
  id: string
}

/** exe → relay: resposta do cliente. Só `ok: true` traz o token, e ele vai
 *  apenas na resposta daquele `parear`. */
export interface SuporteAceite {
  type: 'aceite'
  id: string
  ok: boolean
  token?: string
}

/** relay → exe, depois do aceite: a sessão e o segredo com que o exe a retoma ao ser
 *  reaberto como administrador ou ao voltar de uma queda. O segredo não sai do exe. */
export interface SuporteRetomar {
  type: 'retomar'
  sessao: string
  segredo: string
}

/** A confiança do técnico da sessão mudou: ligada no "Confiar", desligada no "Desativar". */
export interface SuporteConfiancaAviso {
  estado: 'ligada' | 'desligada'
  /** O que entra sem perguntar (vazio quando desligada). */
  recursos: SuporteRecurso[]
  /** Nome do PC do técnico em quem o cliente confiou. */
  pc: string
}

/** exe → relay: algo mudou do lado do cliente; o relay repassa aos eventos. */
export interface SuporteAviso {
  type: 'evento'
  evento: 'recurso' | 'admin' | 'confianca'
  recurso?: SuporteRecurso
  estado?: SuporteEstadoRecurso
  confianca?: SuporteConfiancaAviso
}

/** Qualquer lado encerra: o cliente (Encerrar/fechar a janela) ou o técnico. */
export interface SuporteEncerrar {
  type: 'encerrar'
  motivo?: 'cliente' | 'tecnico'
}

// ---- Lado do Agent Code: HTTP no relay -----------------------------------

/** Corpo de `POST /suporte/parear`. */
export interface SuportePedidoParear {
  codigo: string
  tecnico: string
  /** Nome do PC do técnico (`os.hostname()`), mostrado na pergunta e na confiança. */
  pcTecnico?: string
  /** Opcional: Agent Code antigo não manda e continua pareando com o clique. */
  credencial?: SuporteCredencial
}

/** Corpo de `POST /suporte/presenca`: no máximo `presencaCodigos` códigos. */
export interface SuportePedidoPresenca extends SuporteCredencial {
  codigos: string[]
}

/** Resposta 200 da presença: só os códigos conectados cujo exe declarou este id e
 *  o hash deste segredo. Fora da lista = desligado ou sem confiança. */
export interface SuporteRespostaPresenca {
  online: string[]
}

/** Resposta 200 do `parear`. */
export interface SuporteSessaoPareada {
  sessao: string
  token: string
  info: SuporteInfoExe
}

/** Corpo `{ erro }` das respostas que não são 200. */
export type SuporteErroParear =
  /** 404: nenhum exe com esse código. */
  | 'codigo'
  /** 403: o cliente recusou ou não respondeu em `pedidoAcessoMs`. */
  | 'recusado'
  /** 409: já existe técnico (ou pedido em aberto) nesse código. */
  | 'ocupado'
  /** 429: endereço bloqueado por tentativas erradas. */
  | 'bloqueado'
  /** 503: suporte desligado no relay. */
  | 'desligado'
  /** 400: corpo malformado. */
  | 'invalido'

/** Um evento do fluxo `GET /suporte/eventos/<sessão>` (linha `data:` do SSE). */
export interface SuporteEvento {
  /** `reconectando`: o PC do cliente perdeu a conexão, mas a sessão espera por ele; quando
   *  ele volta vem outro `conectado`. `caiu`: acabou de vez. */
  evento: 'conectado' | 'reconectando' | 'recurso' | 'admin' | 'caiu' | 'encerrado' | 'confianca'
  /** Só no `conectado`: o exe já está como administrador. */
  admin?: boolean
  recurso?: SuporteRecurso
  estado?: SuporteEstadoRecurso
  motivo?: 'cliente' | 'tecnico'
  /** Só no `confianca`. */
  confianca?: SuporteConfiancaAviso
}

/** Código como o cliente lê: três grupos de três (`482 917 305`). */
export function formatarCodigoSuporte(codigo: string): string {
  const digitos = normalizarCodigoSuporte(codigo)
  return digitos.replace(/(\d{3})(?=\d)/g, '$1 ')
}

/** Tira espaço, ponto e hífen de um código digitado ou ditado. */
export function normalizarCodigoSuporte(codigo: string): string {
  return (codigo || '').replace(/[\s.\-]/g, '')
}

/** O texto é um código válido (só dígitos, no tamanho combinado)? */
export function codigoSuporteValido(codigo: string): boolean {
  return new RegExp(`^\\d{${SUPORTE_LIMITES.codigoDigitos}}$`).test(normalizarCodigoSuporte(codigo))
}

export function ehRecursoSuporte(valor: unknown): valor is SuporteRecurso {
  return typeof valor === 'string' && (SUPORTE_RECURSOS as readonly string[]).includes(valor)
}

// ---- Lado do Agent Code: sessão na tela e ajustes --------------------------

/** Link que o técnico manda ao cliente (o relay redireciona para o download). */
export const SUPORTE_LINK_CLIENTE = 'https://agent-code.larchertech.com/suporte'

/** Servidor MCP do exe do cliente, ligado só na conversa que conectou. */
export const SUPORTE_SERVIDOR_REMOTO = 'remoto'
/** Servidor MCP interno (conectar, status, desconectar), só com o recurso ativado. */
export const SUPORTE_SERVIDOR_INTERNO = 'suporte'

/** Estado da sessão de suporte no Agent Code do técnico. Várias ao mesmo tempo, uma por máquina. */
export type SuporteEstadoSessao =
  | 'desligado'
  /** O pedido de pareamento saiu e o relay ainda não respondeu. */
  | 'conectando'
  /** O relay achou o cliente: a janela dele está perguntando. */
  | 'aguardando'
  | 'conectado'
  /** A conexão com o PC do cliente caiu sem ninguém encerrar. */
  | 'caiu'

/** Por que a última sessão ou tentativa acabou (ou um alerta dela). `n` sobe a cada aviso (um toast por aviso). */
export interface SuporteAvisoSessao {
  n: number
  /** `aviso`: a sessão seguiu, mas algo merece atenção (ex.: "sem perguntar" indisponível neste PC). */
  tipo: 'recusado' | 'caiu' | 'encerrado' | 'erro' | 'aviso'
  texto: string
}

/** O que a tela vê da sessão. Nunca traz o token. */
export interface SuporteStatus {
  estado: SuporteEstadoSessao
  /** Conversa dona da sessão (ou da tentativa em curso). */
  convId: string | null
  /** Todas as conversas que usam a sessão (a mesma máquina serve várias ao mesmo tempo). */
  convIds?: string[]
  /** Código da máquina da sessão ou da tentativa (liga a faixa ao histórico). */
  codigo?: string
  /** O cliente confia neste PC do técnico (entra sem perguntar). */
  confiavel?: boolean
  pc?: string
  sistema?: string
  admin?: boolean
  recursos?: Partial<Record<SuporteRecurso, SuporteEstadoRecurso>>
  aviso?: SuporteAvisoSessao
}

/** Uma das sessões na lista que vai à tela. `id` só vale neste processo. */
export interface SuporteSessaoNaTela extends SuporteStatus {
  id: string
}

/** Ajustes de Configurações > Suporte Remoto. */
export interface SuporteAjustes {
  ativado: boolean
  tecnico: string
}

/** O que a tela manda ao salvar. */
export interface SuporteAjustesPatch {
  ativado?: boolean
  tecnico?: string
}

/** Tamanhos aceitos nos ajustes. */
export const SUPORTE_AJUSTES_LIMITES = { tecnicoMax: 40 } as const

/** Uma máquina que este PC do técnico já conectou (histórico local, sem segredo). */
export interface SuporteMaquina {
  codigo: string
  /** Nome do computador do cliente, como o exe contou. */
  pc: string
  /** Nome dado pelo técnico ("Recepção — Dra. Ana"); vazio = sem apelido. */
  apelido: string
  /** Sistema e versão, texto livre. */
  sistema: string
  /** Última conexão aceita (ms desde a época). */
  ultimaConexao: number
  /** O cliente marcou "deixar entrar sem perguntar" para este PC do técnico. */
  confiavel: boolean
  /** O que entra sem perguntar (vazio quando não confiável). */
  recursos: SuporteRecurso[]
}

/** Limites do histórico de máquinas. */
export const SUPORTE_HISTORICO_LIMITES = { maquinas: 200, apelidoMax: 60 } as const

/** Intervalo da consulta de presença enquanto o seletor está aberto. */
export const SUPORTE_PRESENCA_INTERVALO_MS = 15_000

/** Como a máquina aparece: o apelido, ou o nome do PC. */
export function nomeDaMaquina(maquina: Pick<SuporteMaquina, 'apelido' | 'pc'>): string {
  return maquina.apelido || maquina.pc
}

/** Busca sem caixa e sem acento nos dois sentidos ("pa" acha "pá" e vice-versa). */
export function normalizarBuscaSuporte(texto: string): string {
  return (texto || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** A máquina casa com a busca? Olha apelido, PC, sistema e código (com ou sem espaços). */
export function maquinaCasaComBusca(maquina: SuporteMaquina, busca: string): boolean {
  const consulta = normalizarBuscaSuporte(busca)
  if (!consulta) return true
  const texto = normalizarBuscaSuporte([maquina.apelido, maquina.pc, maquina.sistema, formatarCodigoSuporte(maquina.codigo)].join(' '))
  if (texto.includes(consulta)) return true
  const digitos = normalizarCodigoSuporte(consulta)
  return /^\d+$/.test(digitos) && maquina.codigo.includes(digitos)
}
