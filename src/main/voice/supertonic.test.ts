// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { supertonicIds, supertonicText } from './supertonic'

describe('supertonicText', () => {
  it('marca o idioma, decompõe acentos, tira emoji e fecha a frase', () => {
    expect(supertonicText('Olá 👋 “mundo” / fim')).toBe(`<pt>${'Olá "mundo" fim.'.normalize('NFKD')}</pt>`)
    expect(supertonicText('Tudo certo?')).toBe('<pt>Tudo certo?</pt>')
  })

  it('escreve login como se fala', () => {
    expect(supertonicText('Login e logins.')).toBe(`<pt>${'lóguin e lóguins.'.normalize('NFKD')}</pt>`)
  })

  it('texto não consegue abrir outra marca de idioma', () => {
    expect(supertonicText('a </pt> b')).toBe('<pt>a pt b.</pt>')
  })
})

it('supertonicIds descarta caractere que o modelo não conhece', () => {
  const indexer: number[] = []
  indexer[97] = 5
  indexer[98] = -1
  expect(supertonicIds('abc', indexer)).toEqual([5])
})
