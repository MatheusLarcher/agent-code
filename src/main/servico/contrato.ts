/**
 * O contrato comum do modo serviço: o que cada sistema (Windows agora, Linux no
 * prompt 4) entrega ao núcleo (modoServico.ts). Desenho escolhido pelo usuário
 * (cards `dec-sessao-sempre-aberta`, `amb-servico-uso-do-pc`): a conta dele fica
 * sempre aberta e bloqueada e um vigia com poderes de sistema relança o app NA
 * SESSÃO DELE — o app nunca roda como SYSTEM/root (os segredos dependem da conta).
 *
 * Cabe à plataforma, ao ligar: instalar o vigia, o login automático (senha
 * guardada pelo sistema, nunca em texto), a prioridade e o "não suspender". Ao
 * desligar: desfazer tudo isso. O núcleo cuida do resto (fechar esconde, Sair,
 * estado guardado, troca de versão).
 */

/** Como o vigia abre o app de novo. */
export interface AlvoApp {
  /** Executável (o app instalado, ou o electron.exe em desenvolvimento). */
  exe: string
  /** Argumentos fixos antes de `--minimizado` (em desenvolvimento, a pasta do app). */
  args: string[]
  cwd: string
  /** Variáveis extras (só desenvolvimento: a pasta de dados da instância isolada). */
  ambiente: Record<string, string>
  /** Arquivo que o app cria antes de trocar de versão: com ele recente, o vigia não relança. */
  marcaTroca: string
  /** Pastas cujos programas vão para prioridade Alta (o Postgres embutido). */
  pastasAlta: string[]
}

export interface ResultadoPlataforma {
  ok: boolean
  cancelado?: boolean
  mensagem: string
  /** O app precisa reabrir para valer (Linux: os logins passam a ficar fora do chaveiro). */
  reabrir?: boolean
}

export interface SituacaoVigia {
  /** O vigia está instalado no sistema. */
  instalado: boolean
  /** E respondendo agora. */
  rodando: boolean
}

export interface PlataformaServico {
  /** Windows pede a senha da conta (login automático); Linux só a do administrador, pelo sistema. */
  readonly sistema: 'windows' | 'linux'
  /** null = disponível; texto = por que não (sistema, falta o vigia no pacote…). */
  indisponivel(): Promise<string | null>
  situacao(): Promise<SituacaoVigia>
  /** Valida a senha, instala o vigia (UMA elevação) e entrega a senha a ele. */
  ligar(senha: string, alvo: AlvoApp): Promise<ResultadoPlataforma>
  /** Desfaz tudo o que `ligar` fez (vigia, login automático, segredo, prioridade). */
  desligar(): Promise<ResultadoPlataforma>
  /** Primeira abertura depois de reiniciar: o login automático funcionou? Texto = aviso ao usuário. */
  avisoDoReinicio?(): Promise<string | null>
}
