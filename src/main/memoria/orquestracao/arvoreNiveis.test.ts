// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { arvoreNiveis, gravarArvore } from './arvoreNiveis'
import type { ContextoBusca } from './busca'
import type { FichaMemoria } from './fichas'

const DIA = 86_400_000
const HOJE = Date.parse('2026-11-29T12:00:00Z')
const ficha = (id: string, tema: string, nivel: FichaMemoria['nivel'], dias: number): FichaMemoria =>
  ({ id, tema, nivel, titulo: id, gancho: '', importancia: 3, sempre: false, criadaEm: null, modificadaEm: HOJE - dias * DIA }) as unknown as FichaMemoria
const ctx = (fichas: FichaMemoria[], aposentadas: string[] = []): ContextoBusca =>
  ({ fichas, hoje: HOJE, grafos: { aposentadas: () => new Set(aposentadas), temasLigados: (t: string) => (t === 'padaria' ? [{ tema: 'loja', forca: 0.8 }] : []) } }) as unknown as ContextoBusca

describe('árvore por nível (P56)', () => {
  it('um arquivo por nível dentro do tema, mais recente primeiro, sem aposentadas, com índice', () => {
    const a = arvoreNiveis(ctx([ficha('p/velha.md', 'padaria', 'medio', 30), ficha('p/nova.md', 'padaria', 'medio', 10), ficha('p/obs.md', 'padaria', 'observacao', 400), ficha('p/antiga.md', 'padaria', 'longo', 90), ficha('l/x.md', 'loja', 'fast', 0)], ['p/antiga.md']))
    expect([...a.keys()].sort()).toEqual(['indice.md', 'loja/fast.md', 'padaria/medio.md', 'padaria/observacoes.md'])
    const medio = a.get('padaria/medio.md')!
    expect(medio.indexOf('p/nova.md')).toBeLessThan(medio.indexOf('p/velha.md'))
    const indice = a.get('indice.md')!
    expect(indice).toContain('| [padaria](padaria/) | 1 | 0 | 0 | 2 | 0 | 3 | loja |')
    expect(indice).toContain('1 memória(s) aposentada(s)')
  })

  it('grava trocando a pasta inteira: o que saiu da árvore some', async () => {
    const destino = path.join(mkdtempSync(path.join(tmpdir(), 'arvore-')), 'arvore')
    await gravarArvore(destino, new Map([['indice.md', 'um'], ['t/fast.md', 'x']]))
    await gravarArvore(destino, new Map([['indice.md', 'dois']]))
    expect(readFileSync(path.join(destino, 'indice.md'), 'utf8')).toBe('dois')
    expect(existsSync(path.join(destino, 't'))).toBe(false)
    expect(readdirSync(path.dirname(destino))).toEqual(['arvore'])
  })
})
