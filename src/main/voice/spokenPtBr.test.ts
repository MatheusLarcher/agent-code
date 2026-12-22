// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cardinal, spokenPtBr } from './spokenPtBr'

describe('cardinal', () => {
  it.each([
    [0, 'zero'],
    [16, 'dezesseis'],
    [100, 'cem'],
    [101, 'cento e um'],
    [1000, 'mil'],
    [1100, 'mil e cem'],
    [1250, 'mil duzentos e cinquenta'],
    [2026, 'dois mil e vinte e seis'],
    [1_000_000, 'um milhão'],
    [2_300_005, 'dois milhões trezentos mil e cinco']
  ])('%d', (n, words) => expect(cardinal(n)).toBe(words))
})

describe('spokenPtBr', () => {
  it.each([
    ['O total foi de R$ 1.250,50.', 'O total foi de mil duzentos e cinquenta reais e cinquenta centavos.'],
    ['R$ 1,00 e R$ 0,05', 'um real e cinco centavos'],
    ['R$ 2,5 milhões', 'dois vírgula cinco milhões de reais'],
    ['US$ 1.000.000', 'um milhão de dólares'],
    ['subiu 12%, depois 3,5%', 'subiu doze por cento, depois três vírgula cinco por cento'],
    ['em 22/12/2026', 'em vinte e dois de dezembro de dois mil e vinte e seis'],
    ['dia 01/05', 'dia primeiro de maio'],
    ['às 15h30, 21:05 e 1h', 'às quinze horas e trinta, vinte e uma horas e cinco e uma hora'],
    ['versão 0.1.283', 'versão zero ponto um ponto duzentos e oitenta e três'],
    ['a v2.0', 'a versão dois ponto zero'],
    ['2 abas, 1 conversa, 2 problemas e 200 notas', 'duas abas, uma conversa, dois problemas e duzentas notas'],
    ['baixa 330 MB em 1 min', 'baixa trezentos e trinta megabytes em um minuto'],
    ['1º passo, 2ª vez, 21ª', 'primeiro passo, segunda vez, vigésima primeira'],
    ['caiu -5 pontos', 'caiu menos cinco pontos'],
    ['código 007', 'código zero zero sete'],
    ['São 191.510 documentos.', 'São cento e noventa e um mil quinhentos e dez documentos.']
  ])('%s', (input, out) => expect(spokenPtBr(input)).toBe(out))

  it('não mexe em texto sem número nem em nome com número colado', () => {
    expect(spokenPtBr('Olá, tudo certo?')).toBe('Olá, tudo certo?')
    expect(spokenPtBr('o arquivo abc123 e o mp3')).toBe('o arquivo abc123 e o mp3')
  })
})
