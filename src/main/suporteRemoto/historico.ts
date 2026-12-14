// Histórico das máquinas que este PC do técnico já conectou: código, PC, apelido, sistema,
// última conexão e se o cliente confia neste PC. Só deste PC (chave por dispositivo), sem
// segredo nenhum: a credencial mora cifrada em credencial.ts. Mais recente primeiro.
import { z } from 'zod'
import {
  SUPORTE_HISTORICO_LIMITES,
  SUPORTE_RECURSOS,
  codigoSuporteValido,
  maquinaCasaComBusca,
  normalizarBuscaSuporte,
  normalizarCodigoSuporte,
  type SuporteMaquina,
  type SuporteRecurso
} from '../../shared/suporteRemoto'

export const HISTORICO_KEY = 'agentcode.suporte-historico.v1'

export interface HistoricoDeps {
  read(key: string): Promise<string | null>
  write(key: string, value: string): Promise<void>
  agora?: () => number
}

const maquinaSchema = z.object({
  codigo: z.string().regex(/^\d{9}$/),
  pc: z.string().max(64),
  apelido: z.string().max(SUPORTE_HISTORICO_LIMITES.apelidoMax).catch(''),
  sistema: z.string().max(100).catch(''),
  ultimaConexao: z.number().finite().nonnegative(),
  confiavel: z.boolean().catch(false),
  recursos: z.array(z.enum(SUPORTE_RECURSOS)).catch([])
})

/** Texto visível e de uma linha: vai à faixa, ao seletor e ao chat. */
export function limparApelido(bruto: string): string {
  return bruto.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
}

function ler(bruto: string | null): SuporteMaquina[] {
  if (!bruto) return []
  let lista: unknown
  try {
    lista = JSON.parse(bruto)
  } catch {
    return []
  }
  if (!Array.isArray(lista)) return []
  // Uma linha torta sai sozinha; o resto do histórico fica.
  return lista.flatMap((item) => {
    const lido = maquinaSchema.safeParse(item)
    return lido.success ? [lido.data] : []
  })
}

const ordenar = (lista: SuporteMaquina[]): SuporteMaquina[] =>
  [...lista].sort((a, b) => b.ultimaConexao - a.ultimaConexao).slice(0, SUPORTE_HISTORICO_LIMITES.maquinas)
const copia = (lista: SuporteMaquina[]): SuporteMaquina[] => lista.map((m) => ({ ...m, recursos: [...m.recursos] }))

export type HistoricoDeMaquinas = ReturnType<typeof criarHistorico>

export function criarHistorico(deps: HistoricoDeps) {
  const agora = deps.agora ?? Date.now
  let cache: SuporteMaquina[] | null = null
  let fila: Promise<unknown> = Promise.resolve()
  const ouvintes = new Set<(lista: SuporteMaquina[]) => void>()

  // Leitura e escrita em fila: uma leitura antiga nunca desfaz o que uma escrita gravou.
  function emFila<T>(acao: () => Promise<T>): Promise<T> {
    const resultado = fila.then(acao)
    fila = resultado.catch(() => undefined)
    return resultado
  }
  const carregar = async (): Promise<SuporteMaquina[]> => (cache ??= ordenar(ler(await deps.read(HISTORICO_KEY))))
  const mudar = (mexer: (lista: SuporteMaquina[]) => SuporteMaquina[] | null): Promise<boolean> =>
    emFila(async () => {
      const nova = mexer(copia(await carregar()))
      if (!nova) return false
      const ordenada = ordenar(nova)
      await deps.write(HISTORICO_KEY, JSON.stringify(ordenada))
      cache = ordenada
      for (const ouvinte of ouvintes) {
        try {
          ouvinte(copia(ordenada))
        } catch {
          /* tela fechada */
        }
      }
      return true
    })

  return {
    listar: (): Promise<SuporteMaquina[]> => emFila(async () => copia(await carregar())),

    onChange(ouvinte: (lista: SuporteMaquina[]) => void): () => void {
      ouvintes.add(ouvinte)
      return () => ouvintes.delete(ouvinte)
    },

    /** Conexão aceita: cria a máquina ou atualiza PC, sistema e última conexão (apelido e confiança ficam). */
    registrarConexao(dados: { codigo: string; pc: string; sistema: string }): Promise<SuporteMaquina | null> {
      let gravada: SuporteMaquina | null = null
      return mudar((lista) => {
        const existente = lista.find((m) => m.codigo === dados.codigo)
        const maquina: SuporteMaquina = existente ?? { codigo: dados.codigo, pc: '', apelido: '', sistema: '', ultimaConexao: 0, confiavel: false, recursos: [] }
        Object.assign(maquina, { pc: dados.pc.slice(0, 64), sistema: dados.sistema.slice(0, 100), ultimaConexao: agora() })
        gravada = { ...maquina, recursos: [...maquina.recursos] }
        return existente ? lista : [maquina, ...lista]
      }).then(() => gravada)
    },

    /** O cliente ligou ou desligou "sem perguntar" para este PC (evento `confianca`). */
    atualizarConfianca(codigo: string, ligada: boolean, recursos: SuporteRecurso[]): Promise<boolean> {
      return mudar((lista) => {
        const maquina = lista.find((m) => m.codigo === codigo)
        if (!maquina) return null
        maquina.confiavel = ligada
        maquina.recursos = ligada ? SUPORTE_RECURSOS.filter((r) => recursos.includes(r)) : []
        return lista
      })
    },

    renomear(codigo: string, apelido: string): Promise<boolean> {
      return mudar((lista) => {
        const maquina = lista.find((m) => m.codigo === codigo)
        if (!maquina) return null
        maquina.apelido = limparApelido(apelido).slice(0, SUPORTE_HISTORICO_LIMITES.apelidoMax)
        return lista
      })
    },

    /** Tira só daqui: a confiança do lado do cliente não muda (quem desliga é o cliente). */
    remover(codigo: string): Promise<boolean> {
      return mudar((lista) => (lista.some((m) => m.codigo === codigo) ? lista.filter((m) => m.codigo !== codigo) : null))
    }
  }
}

export type AlvoDoSuporte = { ok: true; codigo: string } | { ok: false; mensagem: string }

/**
 * O que o técnico disse ao agente vira um código: os 9 dígitos, ou o apelido/nome do PC de
 * uma máquina do histórico. Nome igual vence nome parecido; mais de uma = pergunta qual.
 */
export function resolverAlvo(texto: string, maquinas: SuporteMaquina[]): AlvoDoSuporte {
  const codigo = normalizarCodigoSuporte(texto)
  if (codigoSuporteValido(codigo)) return { ok: true, codigo }
  // Só dígitos e no tamanho errado é código mal lido: nunca vira "o código que contém isso".
  if (/^\d+$/.test(codigo)) return { ok: false, mensagem: 'O código tem 9 dígitos. Peça ao cliente para ler de novo.' }
  const consulta = normalizarBuscaSuporte(texto)
  if (!consulta) return { ok: false, mensagem: 'Diga o código de 9 dígitos ou o nome de uma máquina do histórico.' }
  const iguais = maquinas.filter((m) => [m.apelido, m.pc].some((nome) => nome && normalizarBuscaSuporte(nome) === consulta))
  const achadas = iguais.length ? iguais : maquinas.filter((m) => maquinaCasaComBusca(m, texto))
  if (achadas.length === 1) return { ok: true, codigo: achadas[0].codigo }
  if (achadas.length === 0) {
    return { ok: false, mensagem: `Nenhuma máquina do histórico se chama "${texto.slice(0, 60)}". Peça ao cliente o código de 9 dígitos.` }
  }
  const lista = achadas.slice(0, 8).map((m) => `- ${m.apelido ? `${m.apelido} (${m.pc})` : m.pc}`).join('\n')
  return { ok: false, mensagem: `Mais de uma máquina combina com "${texto.slice(0, 60)}". Qual delas?\n${lista}` }
}
