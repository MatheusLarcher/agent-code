import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assembleMemories,
  buildDynamicMemoryContext,
  MAX_MEMORY_EXCERPT_CHARS,
  MAX_SELECTED_MEMORIES,
  MAX_TOTAL_EXCERPT_CHARS,
  isPinnedMemory,
  memoryExcerpt,
  pinnedMemoryPaths,
  projectMemoryPaths,
  selectMemoriesLexically,
  buildMemoryIndexContext,
  createMemoryCatalogSnapshot,
  listMemoryFiles,
  memoryCatalogFilesystemVersion,
  memoryCatalogIndexLines,
  MIN_LEXICAL_SCORE,
  rankMemoriesByQuery,
  readMemoryBody,
  renderMemoryCatalog,
  renderMemoryCatalogUpdate,
  renderMemoryIndex
} from './memoryIndex'

async function fixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'mem-'))
  await writeFile(join(dir, 'MEMORY.md'), '# Memórias\n\n- [Raiz](raiz.md) — na raiz\n', 'utf8')
  await writeFile(join(dir, 'raiz.md'), '---\ndescription: fato solto\n---\n# Raiz\n', 'utf8')
  await mkdir(join(dir, '2D'))
  await writeFile(join(dir, '2D', 'erp.md'), '---\ndescription: ERP da 2D usa X\n---\n# ERP da 2D\n', 'utf8')
  await writeFile(join(dir, '2D', 'nota.md'), '# Nota fiscal\n', 'utf8')
  return dir
}

describe('memoryIndex', () => {
  it('varre subpastas e guarda o grupo de cada memória', async () => {
    const files = listMemoryFiles(await fixture())
    expect(files.map((f) => f.relPath)).toEqual(['2D/erp.md', '2D/nota.md', 'raiz.md'])
    expect(files.find((f) => f.relPath === '2D/erp.md')?.folders).toEqual(['2D'])
    expect(files.find((f) => f.relPath === 'raiz.md')?.folders).toEqual([])
  })

  it('não trata o MEMORY.md da raiz como memória', async () => {
    expect(listMemoryFiles(await fixture()).some((f) => f.relPath === 'MEMORY.md')).toBe(false)
  })

  it('o bloco do prompt nomeia a pasta e lista os cabeçalhos dela', async () => {
    const dir = await fixture()
    const block = renderMemoryIndex(dir, '# Memórias\n\n- [Raiz](raiz.md) — na raiz')
    expect(block).toContain('- [Raiz](raiz.md) — na raiz') // índice da raiz preservado
    expect(block).toContain('--- Pasta "2D" (memórias sobre 2D) ---')
    expect(block).toContain('- [ERP da 2D](2D/erp.md) — ERP da 2D usa X')
    expect(block).toContain('- [Nota fiscal](2D/nota.md)') // sem description, cai no padrão
  })

  it('sem subpasta, o bloco é só o índice da raiz', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mem-'))
    expect(renderMemoryIndex(dir, '# Memórias')).toBe('--- MEMORY.md (índice da raiz) ---\n# Memórias')
  })

  it('pasta inexistente não explode', () => {
    expect(listMemoryFiles(join(tmpdir(), 'nao-existe-mem-xyz'))).toEqual([])
  })

  it('relê o índice e seleciona somente memória relevante', async () => {
    const dir = await fixture()
    await writeFile(join(dir, '2D', 'erp.md'), '---\ndescription: ERP da 2D usa X\n---\n# ERP da 2D\nO banco exclusivo chama FALCAO.', 'utf8')
    const context = buildDynamicMemoryContext(dir, 'ERP FALCAO')
    expect(context).toContain('Memória relevante: 2D/erp.md')
    expect(context).toContain('FALCAO')
    expect(context).not.toContain('Memória relevante: 2D/nota.md')
  })

  it('pode emitir só os trechos sem repetir o índice', async () => {
    const dir = await fixture()
    const context = buildDynamicMemoryContext(dir, 'ERP 2D', false)
    expect(context).toContain('Memória relevante: 2D/erp.md')
    expect(context).not.toContain('MEMORY.md (índice da raiz)')
  })

  it('índice dinâmico acompanha alteração no disco', async () => {
    const dir = await fixture()
    expect(buildMemoryIndexContext(dir)).not.toContain('Nova memória')
    await mkdir(join(dir, 'nova'))
    await writeFile(join(dir, 'nova', 'fato.md'), '---\ndescription: nova\n---\n# Nova memória', 'utf8')
    expect(buildMemoryIndexContext(dir)).toContain('Nova memória')
  })

  it('ignora memória grande em vez de despejá-la no prompt', async () => {
    const dir = await fixture()
    await writeFile(join(dir, 'grande.md'), `# Gigante\n${'segredo '.repeat(10_000)}`, 'utf8')
    expect(buildDynamicMemoryContext(dir, 'segredo')).not.toContain('Memória relevante: grande.md')
  })

  it('redige referências e atribuições de segredo nos excertos automáticos', async () => {
    const dir = await fixture()
    await writeFile(join(dir, 'raiz.md'), '# Credencial ERP\napi_key: valor-real-nunca-vaza\n{{secret:erp-token}}', 'utf8')

    const context = buildDynamicMemoryContext(dir, 'credencial ERP raiz', false)
    expect(context).toContain('Memória relevante: raiz.md')
    expect(context).toContain('api_key: [redacted]')
    expect(context).toContain('[secret reference withheld]')
    expect(context).not.toContain('valor-real-nunca-vaza')
    expect(context).not.toContain('{{secret:erp-token}}')
  })

  it('carrega apenas MEMORY.md e referencia a pasta para leitura sob demanda', async () => {
    const dir = await fixture()
    const snapshot = createMemoryCatalogSnapshot(dir)

    expect(snapshot.files.map((file) => file.relPath)).toEqual([
      '2D/erp.md',
      '2D/nota.md',
      'MEMORY.md',
      'raiz.md'
    ])
    expect(snapshot.catalog).toContain('AUTHORITATIVE PERSISTENT MEMORY CATALOG')
    expect(snapshot.catalog).toContain(dir)
    expect(snapshot.catalog).toContain('--- MEMORY FILE: MEMORY.md ---')
    expect(snapshot.catalog).not.toContain('--- MEMORY FILE: 2D/erp.md ---')
    expect(snapshot.catalog).not.toContain('ERP da 2D usa X')
    expect(snapshot.catalog).not.toContain('--- MEMORY FILE: raiz.md ---')
    expect(snapshot.catalog).toContain('read them from the configured memories directory')
    expect(snapshot.filesystemVersion).toBe(memoryCatalogFilesystemVersion(dir))
  })

  it('redige marcadores de segredo do catálogo inicial e da substituição sem perder o índice útil', async () => {
    const dir = await fixture()
    await writeFile(
      join(dir, 'MEMORY.md'),
      '# Preferências\n\n- [ERP](raiz.md) — usar fluxo real\nToken no cofre: {{secret:erp-token}}',
      'utf8'
    )

    const snapshot = createMemoryCatalogSnapshot(dir)
    const update = renderMemoryCatalogUpdate(snapshot)
    for (const prompt of [snapshot.catalog, update]) {
      expect(prompt).toContain('- [ERP](raiz.md) — usar fluxo real')
      expect(prompt).toContain('[secret reference withheld]')
      expect(prompt).not.toMatch(/\{\{secret:/iu)
      expect(prompt).not.toContain('erp-token')
    }
  })

  it('a versão por conteúdo acompanha adição, alteração e remoção', async () => {
    const dir = await fixture()
    const initial = memoryCatalogFilesystemVersion(dir)
    await writeFile(join(dir, 'nova.md'), '# Nova memória com tamanho único', 'utf8')
    const added = memoryCatalogFilesystemVersion(dir)
    expect(added).not.toBe(initial)

    await writeFile(join(dir, 'nova.md'), '# Nova memória alterada e maior que antes', 'utf8')
    const changed = memoryCatalogFilesystemVersion(dir)
    expect(changed).not.toBe(added)

    await rm(join(dir, 'nova.md'))
    expect(memoryCatalogFilesystemVersion(dir)).toBe(initial)
  })

  it('detecta troca de conteúdo com o mesmo tamanho e timestamp', async () => {
    const dir = await fixture()
    const file = join(dir, 'raiz.md')
    await writeFile(file, '# Valor AAAA\n', 'utf8')
    const metadata = await stat(file)
    const before = memoryCatalogFilesystemVersion(dir)

    await writeFile(file, '# Valor BBBB\n', 'utf8')
    await utimes(file, metadata.atime, metadata.mtime)

    expect(memoryCatalogFilesystemVersion(dir)).not.toBe(before)
  })

  it('a atualização por diferença traz só o que mudou no índice (M1)', async () => {
    const dir = await fixture()
    const base = memoryCatalogIndexLines(createMemoryCatalogSnapshot(dir))
    await writeFile(join(dir, 'MEMORY.md'), '# Memórias\n\n- [Nova](nova.md) — recém-criada\n- [Raiz](raiz.md) — na raiz\n', 'utf8')
    const update = renderMemoryCatalogUpdate(createMemoryCatalogSnapshot(dir), base)
    expect(update).toContain('ADDED:\n- [Nova](nova.md) — recém-criada')
    expect(update).not.toContain('REMOVED:')
    expect(update).not.toContain('- [Raiz](raiz.md) — na raiz')
    expect(update).not.toContain('[AUTHORITATIVE PERSISTENT MEMORY CATALOG]')
  })

  it('a diferença mostra linha removida e alterada; sem mudança no índice devolve vazio (M1)', async () => {
    const dir = await fixture()
    const base = memoryCatalogIndexLines(createMemoryCatalogSnapshot(dir))
    await writeFile(join(dir, 'MEMORY.md'), '# Memórias\n\n- [Raiz](raiz.md) — mudou o gancho\n', 'utf8')
    const changed = renderMemoryCatalogUpdate(createMemoryCatalogSnapshot(dir), base)
    expect(changed).toContain('REMOVED:\n- [Raiz](raiz.md) — na raiz')
    expect(changed).toContain('ADDED:\n- [Raiz](raiz.md) — mudou o gancho')
    // só o corpo de uma memória mudou: o índice é o mesmo
    await writeFile(join(dir, 'MEMORY.md'), '# Memórias\n\n- [Raiz](raiz.md) — na raiz\n', 'utf8')
    await writeFile(join(dir, 'raiz.md'), '---\ndescription: outro corpo\n---\n# Raiz\n', 'utf8')
    expect(renderMemoryCatalogUpdate(createMemoryCatalogSnapshot(dir), base)).toBe('')
  })

  it('sem base anterior a atualização continua sendo o catálogo inteiro (M1)', async () => {
    const snapshot = createMemoryCatalogSnapshot(await fixture())
    expect(renderMemoryCatalogUpdate(snapshot, [])).toContain(snapshot.catalog)
  })

  it('a diferença não vaza segredo (M1)', async () => {
    const dir = await fixture()
    const base = memoryCatalogIndexLines(createMemoryCatalogSnapshot(dir))
    await writeFile(join(dir, 'MEMORY.md'), '# Memórias\n\n- [Raiz](raiz.md) — na raiz\n- [Tok](tok.md) — usa {{secret:erp-token}}\n', 'utf8')
    const update = renderMemoryCatalogUpdate(createMemoryCatalogSnapshot(dir), base)
    expect(update).not.toMatch(/\{\{secret:/iu)
    expect(update).not.toContain('erp-token')
  })

  it('com 700 entradas, mudar 1 linha custa menos de 5% do catálogo (M1)', async () => {
    const dir = await fixture()
    const linhas = Array.from({ length: 700 }, (_, i) => `- [Memória ${i}](m${i}.md) — gancho de exemplo número ${i} com texto de tamanho realista para o índice`)
    await writeFile(join(dir, 'MEMORY.md'), `# Memórias\n\n${linhas.join('\n')}\n`, 'utf8')
    const first = createMemoryCatalogSnapshot(dir)
    linhas[350] = '- [Memória 350](m350.md) — gancho alterado'
    await writeFile(join(dir, 'MEMORY.md'), `# Memórias\n\n${linhas.join('\n')}\n`, 'utf8')
    const update = renderMemoryCatalogUpdate(createMemoryCatalogSnapshot(dir), memoryCatalogIndexLines(first))
    expect(update.length).toBeLessThan(first.catalog.length * 0.05)
  })

  it('índice grande entra compacto: raiz só com título e pastas com a contagem (M6)', async () => {
    const dir = await fixture()
    const entrada = (pasta: string, i: number): string => `- [${pasta} ${i}](${pasta}/m${i}.md) — gancho longo de exemplo número ${i} para o índice`
    const raiz = Array.from({ length: 3 }, (_, i) => entrada('raiz', i).replace('raiz/', ''))
    const a = Array.from({ length: 80 }, (_, i) => entrada('alfa', i))
    const b = Array.from({ length: 60 }, (_, i) => entrada('beta', i))
    const md = `<!-- gerado -->\n\n${raiz.join('\n')}\n\n## alfa\n\n${a.join('\n')}\n\n## beta\n\n${b.join('\n')}\n`
    await writeFile(join(dir, 'MEMORY.md'), md, 'utf8')
    const snapshot = createMemoryCatalogSnapshot(dir)
    expect(snapshot.catalog).toContain('COMPACT MEMORY.md index')
    expect(snapshot.catalog).toContain('## alfa — 80 memórias')
    expect(snapshot.catalog).toContain('## beta — 60 memórias')
    expect(snapshot.catalog).toContain('- [raiz 1](m1.md)')
    expect(snapshot.catalog).not.toContain('gancho longo')
    expect(snapshot.catalog).not.toContain('alfa/m5.md')
    expect(snapshot.catalog.length).toBeLessThan(md.length * 0.25)
    expect(memoryCatalogIndexLines(snapshot)).toContain('## alfa — 80 memórias')
  })

  it('índice pequeno continua inteiro, com os ganchos (M6)', async () => {
    const snapshot = createMemoryCatalogSnapshot(await fixture())
    expect(snapshot.catalog).not.toContain('COMPACT')
    expect(snapshot.catalog).toContain('- [Raiz](raiz.md) — na raiz')
  })

  it('a atualização declara substituição integral do catálogo anterior', async () => {
    const snapshot = createMemoryCatalogSnapshot(await fixture())
    const update = renderMemoryCatalogUpdate(snapshot)
    expect(update).toContain('[PERSISTENT_MEMORY_UPDATE]')
    expect(update).toContain(snapshot.catalog)
    expect(update).toContain('Replace every earlier persistent-memory')
  })

  it('renderiza de forma explícita um catálogo vazio', () => {
    expect(renderMemoryCatalog([])).toContain('(no persistent memory files are currently available)')
  })

  it('trocar a pasta ativa invalida a versão mesmo com arquivos idênticos', async () => {
    const first = await fixture()
    const second = await fixture()
    expect(memoryCatalogFilesystemVersion(first)).not.toBe(memoryCatalogFilesystemVersion(second))
  })

  it('o ranqueamento lexical ordena todas as candidatas — o seletor do TypeSafe usa o mesmo', async () => {
    const dir = await fixture()
    await writeFile(join(dir, '2D', 'erp.md'), '---\ndescription: ERP da 2D usa X\n---\n# ERP da 2D\nO banco chama FALCAO.', 'utf8')

    const ranked = rankMemoriesByQuery(dir, 'ERP FALCAO')

    expect(ranked[0].file.relPath).toBe('2D/erp.md')
    expect(ranked[0].score).toBeGreaterThanOrEqual(MIN_LEXICAL_SCORE)
    // Diferente do caminho de excertos, aqui nada é filtrado: o pré-filtro das
    // >255 candidatas precisa de uma ordem sobre a lista inteira.
    expect(ranked.map((match) => match.file.relPath).sort()).toEqual(['2D/erp.md', '2D/nota.md', 'raiz.md'])
  })

  it('sem palavra aproveitável na mensagem, o ranqueamento é vazio', async () => {
    expect(rankMemoriesByQuery(await fixture(), 'a de o')).toEqual([])
  })

  it('readMemoryBody devolve o arquivo INTEIRO e atual, redigido', async () => {
    const dir = await fixture()
    const corpo = `# Longa\n${'linha de conteúdo. '.repeat(300)}\napi_key: nunca-vaza\n`
    await writeFile(join(dir, 'raiz.md'), corpo, 'utf8')

    const body = readMemoryBody(dir, 'raiz.md')

    expect(body!.length).toBeGreaterThan(1_600)
    expect(body).toContain('api_key: [redacted]')
    expect(body).not.toContain('nunca-vaza')
  })

  it('readMemoryBody recusa caminho fora da pasta, arquivo ausente e arquivo grande demais', async () => {
    const dir = await fixture()
    await writeFile(join(dir, 'grande.md'), `# Gigante\n${'x '.repeat(40_000)}`, 'utf8')

    expect(readMemoryBody(dir, '../segredo.md')).toBeNull()
    expect(readMemoryBody(dir, 'nao-existe.md')).toBeNull()
    expect(readMemoryBody(dir, 'grande.md')).toBeNull()
  })
})

describe('assembleMemories / selectMemoriesLexically', () => {
  async function many(count: number, size: number): Promise<{ dir: string; paths: string[] }> {
    const dir = await mkdtemp(join(tmpdir(), 'mem-asm-'))
    const paths: string[] = []
    for (let i = 0; i < count; i++) {
      const name = `m${String(i).padStart(2, '0')}.md`
      await writeFile(join(dir, name), `# Deploy ${i}\n${'d'.repeat(size)}`, 'utf8')
      paths.push(name)
    }
    return { dir, paths }
  }

  it('para em 10 memórias, inteiras', async () => {
    const { dir, paths } = await many(14, 100)
    const chosen = assembleMemories(dir, paths)
    expect(MAX_SELECTED_MEMORIES).toBe(10)
    expect(chosen.relPaths).toEqual(paths.slice(0, 10))
    expect(chosen.entries.every((entry) => entry.body.endsWith('d'.repeat(100)))).toBe(true)
  })

  it('memória longa é cortada no teto por item, com a marca e o caminho do arquivo inteiro', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mem-asm-'))
    await writeFile(join(dir, 'longa.md'), `# Longa\n${'regra importante.\n'.repeat(500)}`, 'utf8')
    const [entry] = assembleMemories(dir, ['longa.md']).entries
    expect(MAX_MEMORY_EXCERPT_CHARS).toBe(1_500)
    expect(entry.body.length).toBeLessThanOrEqual(MAX_MEMORY_EXCERPT_CHARS)
    expect(entry.body.startsWith('# Longa\nregra importante.\n')).toBe(true)
    expect(entry.body.endsWith('regra importante.\n[…] (memória completa em longa.md)')).toBe(true)
    // Curta passa inteira, e o corte é idempotente (conversationSeed recalcula).
    expect(memoryExcerpt('x.md', 'curta')).toBe('curta')
    expect(memoryExcerpt('longa.md', readMemoryBody(dir, 'longa.md')!)).toBe(entry.body)
  })

  it('o bloco não passa de 6.000 caracteres, na ordem do seletor, nem se quem chama pedir mais', async () => {
    const { dir, paths } = await many(10, 3_000)
    const chosen = assembleMemories(dir, paths, 15, 75_000)
    expect(MAX_TOTAL_EXCERPT_CHARS).toBe(6_000)
    expect(chosen.block.length).toBeLessThanOrEqual(MAX_TOTAL_EXCERPT_CHARS)
    expect(chosen.relPaths).toEqual(paths.slice(0, chosen.relPaths.length))
    expect(chosen.relPaths.length).toBeGreaterThanOrEqual(3)
  })

  it('a que estoura o que sobra é PULADA e a menor seguinte ainda entra', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mem-asm-'))
    await writeFile(join(dir, 'a.md'), `# A\n${'a'.repeat(3_000)}`, 'utf8')
    await writeFile(join(dir, 'b.md'), `# B\n${'b'.repeat(3_000)}`, 'utf8')
    await writeFile(join(dir, 'c.md'), `# C\n${'c'.repeat(3_000)}`, 'utf8')
    await writeFile(join(dir, 'd.md'), `# D\n${'d'.repeat(3_000)}`, 'utf8')
    await writeFile(join(dir, 'e.md'), `# E\n${'e'.repeat(100)}`, 'utf8')
    const chosen = assembleMemories(dir, ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'])
    expect(chosen.relPaths).toEqual(['a.md', 'b.md', 'c.md', 'e.md'])
    expect(chosen.block.length).toBeLessThanOrEqual(MAX_TOTAL_EXCERPT_CHARS)
  })

  it('ignora caminho repetido, fora da pasta e inexistente', async () => {
    const { dir } = await many(2, 10)
    expect(assembleMemories(dir, ['m00.md', 'm00.md', '../fora.md', 'nada.md', 'm01.md']).relPaths).toEqual(['m00.md', 'm01.md'])
  })

  it('a busca lexical usa os mesmos tetos de 10 memórias', async () => {
    const { dir } = await many(14, 50)
    const chosen = selectMemoriesLexically(dir, 'deploy')
    expect(chosen.relPaths).toHaveLength(10)
    expect(buildDynamicMemoryContext(dir, 'deploy', false)).toBe(chosen.block)
  })
})

describe('memória marcada "sempre"', () => {
  it('lê a flag só do frontmatter, em qualquer nível', async () => {
    expect(isPinnedMemory('---\nmetadata:\n  type: feedback\n  sempre: true\n---\n# X')).toBe(true)
    expect(isPinnedMemory('﻿---\r\nsempre: sim\r\n---\r\n# X')).toBe(true)
    expect(isPinnedMemory('---\nsempre: false\n---\n# X')).toBe(false)
    expect(isPinnedMemory('---\nname: x\n---\nsempre: true')).toBe(false)
    expect(isPinnedMemory('# X\nsempre: true')).toBe(false)
    const dir = await mkdtemp(join(tmpdir(), 'mem-pin-'))
    await writeFile(join(dir, 'a.md'), '---\nsempre: true\n---\n# A\n', 'utf8')
    await writeFile(join(dir, 'b.md'), '---\nname: b\n---\n# B\n', 'utf8')
    expect(pinnedMemoryPaths(dir)).toEqual(['a.md'])
  })
})

describe('memórias do projeto aberto', () => {
  it('opti_web traz as opti-web-* de qualquer pasta, as mais importantes primeiro, até o teto', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mem-proj-'))
    await mkdir(join(dir, '2d'), { recursive: true })
    await writeFile(join(dir, '2d', 'opti-web-deploy.md'), '---\nimportancia: 3\n---\n# Deploy\n', 'utf8')
    await writeFile(join(dir, '2d', 'opti-web-master-intocavel.md'), '---\nimportancia: 5\n---\n# Nunca juntar com a master\n', 'utf8')
    await writeFile(join(dir, 'opti-webinar.md'), '# outro assunto\n', 'utf8')
    await writeFile(join(dir, 'parquet.md'), '# parquet\n', 'utf8')
    expect(projectMemoryPaths(dir, 'C:\\GitHub\\opti_web')).toEqual(['2d/opti-web-master-intocavel.md', '2d/opti-web-deploy.md'])
    expect(projectMemoryPaths(dir, 'C:\\GitHub\\opti_web\\', 1)).toEqual(['2d/opti-web-master-intocavel.md'])
    expect(projectMemoryPaths(dir, null)).toEqual([])
  })
})
