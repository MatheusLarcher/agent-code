/**
 * Writes numbers out in Brazilian Portuguese before the offline voices read
 * them. Neither engine does it well: eSpeak says "R$ 1.250,50" as "real dólar
 * um, duzentos e cinquenta…" and Supertonic garbles digits altogether.
 */
const UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove']
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos']
const SCALES: ReadonlyArray<readonly [number, string, string]> = [
  [1e12, 'trilhão', 'trilhões'],
  [1e9, 'bilhão', 'bilhões'],
  [1e6, 'milhão', 'milhões'],
  [1e3, 'mil', 'mil']
]
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const ORDINAL_UNITS = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono']
const ORDINAL_TENS = ['', 'décimo', 'vigésimo', 'trigésimo', 'quadragésimo', 'quinquagésimo', 'sexagésimo', 'septuagésimo', 'octogésimo', 'nonagésimo']
const MEASURES: Readonly<Record<string, readonly [string, string]>> = {
  KB: ['kilobyte', 'kilobytes'],
  MB: ['megabyte', 'megabytes'],
  GB: ['gigabyte', 'gigabytes'],
  TB: ['terabyte', 'terabytes'],
  kg: ['quilo', 'quilos'],
  km: ['quilômetro', 'quilômetros'],
  ms: ['milissegundo', 'milissegundos'],
  min: ['minuto', 'minutos']
}
const MONEY: Readonly<Record<string, readonly [string, string]>> = {
  R$: ['real', 'reais'],
  US$: ['dólar', 'dólares'],
  $: ['dólar', 'dólares'],
  '€': ['euro', 'euros']
}

function below1000(n: number, fem: boolean): string {
  if (n === 100) return 'cem'
  const parts: string[] = []
  if (n >= 100) parts.push(fem && n >= 200 ? HUNDREDS[Math.floor(n / 100)].replace(/os$/, 'as') : HUNDREDS[Math.floor(n / 100)])
  let rest = n % 100
  if (rest >= 20) {
    parts.push(TENS[Math.floor(rest / 10)])
    rest %= 10
  }
  if (rest > 0) parts.push(fem && rest <= 2 ? ['', 'uma', 'duas'][rest] : UNITS[rest])
  return parts.join(' e ')
}

/** Cardinal in words, up to 999 trillion. */
export function cardinal(n: number, fem = false): string {
  if (n === 0) return 'zero'
  const groups: string[] = []
  let rest = n
  for (const [size, one, many] of SCALES) {
    const q = Math.floor(rest / size)
    rest %= size
    if (q === 0) continue
    groups.push(size === 1e3 ? (q === 1 ? 'mil' : `${below1000(q, fem)} mil`) : `${below1000(q, false)} ${q === 1 ? one : many}`)
  }
  if (rest === 0) return groups.join(' ')
  const tail = below1000(rest, fem)
  if (groups.length === 0) return tail
  return `${groups.join(' ')}${rest < 100 || rest % 100 === 0 ? ' e' : ''} ${tail}`
}

const digits = (s: string): string => [...s].map((d) => UNITS[Number(d)]).join(' ')
/** Digits as a number; leading zeros and absurd lengths (codes, CNPJ) one by one. */
const integer = (s: string, fem = false): string => ((s.length > 1 && s[0] === '0') || s.length > 15 ? digits(s) : cardinal(Number(s), fem))
const THOUSANDS = /^\d{1,3}(?:\.\d{3})+$/

/** "1.250,5", "3,5", "3.5", "0.1.283", "42" in words. */
function numeral(raw: string, fem = false): string {
  const [whole, cents] = raw.split(',')
  if (cents !== undefined) return `${integer(whole.replace(/\./g, ''))} vírgula ${integer(cents)}`
  if (THOUSANDS.test(whole) && !whole.startsWith('0')) return integer(whole.replace(/\./g, ''), fem)
  return whole.includes('.')
    ? whole
        .split('.')
        .map((p) => integer(p))
        .join(' ponto ')
    : integer(whole, fem)
}

/** Whether the word counted is feminine, by its ending ("2 abas", "1 conversa"). */
function isFeminine(word: string | undefined): boolean {
  if (!word) return false
  const w = word.toLowerCase()
  if (/(?:^dias?|[eo]mas?|gramas?|mapas?)$/.test(w)) return false
  return /(?:as?|ções|ção|sões|são|dades?|vez|vezes)$/.test(w)
}

function money(symbol: string, raw: string, scale?: string): string {
  const [one, many] = MONEY[symbol]
  if (scale) return `${numeral(raw)} ${scale} de ${many}`
  const [whole, cents] = raw.split(',')
  if (cents !== undefined && cents.length !== 2) return `${numeral(raw)} ${many}`
  const value = Number(whole.replace(/\./g, ''))
  const c = Number(cents ?? 0)
  const centsText = c > 0 ? `${cardinal(c)} ${c === 1 ? 'centavo' : 'centavos'}` : ''
  if (value === 0 && centsText) return centsText
  const main = `${cardinal(value)} ${value >= 1e6 && value % 1e6 === 0 ? 'de ' : ''}${value === 1 ? one : many}`
  return centsText ? `${main} e ${centsText}` : main
}

function ordinal(n: number, fem: boolean): string {
  const text = [ORDINAL_TENS[Math.floor(n / 10)], ORDINAL_UNITS[n % 10]].filter(Boolean).join(' ')
  return fem ? text.replace(/o(?= |$)/g, 'a') : text
}

function clock(all: string, h: string, m: string | undefined): string {
  const hour = Number(h)
  const min = Number(m ?? 0)
  if (hour > 24 || min > 59) return all
  return `${cardinal(hour, true)} ${hour === 1 ? 'hora' : 'horas'}${min ? ` e ${cardinal(min)}` : ''}`
}

const NUM = String.raw`\d+(?:\.\d+)*(?:,\d+)?`
/** Not glued to a word or to another number (so "abc123" stays as is). */
const START = String.raw`(?<![\p{L}\d][.,]?)`
const RULES: ReadonlyArray<readonly [RegExp, (...m: string[]) => string]> = [
  [new RegExp(String.raw`(US\$|R\$|\$|€)\s?(${NUM})(?:\s(mil|milhão|milhões|bilhão|bilhões)(?!\p{L}))?`, 'gu'), (_a, s, n, scale) => (scale === 'mil' ? `${numeral(n)} mil ${MONEY[s][1]}` : money(s, n, scale))],
  [
    new RegExp(String.raw`${START}(\d{1,2})/(\d{2})(?:/(\d{4}|\d{2}))?(?![\d/])`, 'gu'),
    (all, d, m, y) => {
      const day = Number(d)
      const month = MONTHS[Number(m) - 1]
      if (!month || day < 1 || day > 31) return all
      return `${day === 1 ? 'primeiro' : cardinal(day)} de ${month}${y ? ` de ${cardinal(Number(y))}` : ''}`
    }
  ],
  [new RegExp(String.raw`${START}(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?![\p{L}\d:])`, 'gu'), (all, h, m1, m2) => clock(all, h, m1 ?? m2)],
  [new RegExp(String.raw`${START}(\d{1,2})([ºª])`, 'gu'), (all, n, g) => (Number(n) > 0 ? ordinal(Number(n), g === 'ª') : all)],
  [new RegExp(String.raw`${START}(${NUM})\s?%`, 'gu'), (_a, n) => `${numeral(n)} por cento`],
  [new RegExp(String.raw`${START}(${NUM})\s?(KB|MB|GB|TB|kg|km|ms|min)(?![\p{L}\d])`, 'gu'), (_a, n, u) => `${numeral(n)} ${MEASURES[u][n === '1' ? 0 : 1]}`],
  // Version ("v0.1.283"), then any number left; the next word gives the gender.
  [new RegExp(String.raw`(?<!\p{L})v(?=\d+\.\d)`, 'gu'), () => 'versão '],
  [new RegExp(String.raw`(^|[\s(])[-−](?=\d)`, 'gu'), (_a, before) => `${before}menos `],
  [new RegExp(String.raw`${START}(${NUM})(?!\p{L})(?=(?:\s(\p{L}+))?)`, 'gu'), (_a, n, next) => numeral(n, isFeminine(next))]
]

export function spokenPtBr(text: string): string {
  return RULES.reduce((t, [re, fn]) => t.replace(re, fn), text)
}
