# Checklist — seleção de memórias (atualizado em 29/11)

O que está pronto, e o que falta para seguir. Decisões e números em `REGISTRO.md` (D-números).

## Pronto

- [x] Busca local (palavras + sentido e5 + assunto da conversa) — D60/D61
- [x] Árvore em degraus: palavras-chave → tema → observações/fast → curto → médio → longo → regras gerais — D72
- [x] **A árvore decide quando tem certeza; a IA só entra na dúvida** — D77 (29/11)
- [x] Monitor de memórias: grafo animado, linha do tempo, histórico em disco, registros de teste — D73/D75
- [x] Retomar conversa de conta extra no macOS sem "Not logged in" — D76
- [x] Bibliotecário: tema só com certeza, memorista rearmoniza o layout, catálogo de temas sempre existe — D63–D67

## 1. Acompanhar a árvore no uso real (próximos dias)

- [ ] Usar o app normalmente com a aba Memórias aberta de vez em quando
- [ ] Anotar os casos em que a árvore decidiu sozinha e errou (o monitor mostra "decidiu sozinha")
- [ ] Com ~1 semana de uso: refazer a tabela antes/durante/depois com os números reais (quanto a árvore decide, tempo, tokens)
- [ ] Ver no registro de uso (`memoria-uso.jsonl`, campo `decidiu`) a parte decidida pela árvore × IA

## 2. Modelo destilado (aprender com a IA)

- [ ] Decidir como juntar exemplos: só o uso do dia a dia (grátis, lento) ou rodar a IA nos 418 pedidos reais (~1,5 milhão de tokens)
- [ ] Treinar com os casos difíceis de hoje: **sem conversa antes** e **perguntas amplas** (hoje vão 100% para a IA)
- [ ] Reduzir as memórias a mais quando a árvore decide sozinha (3 nos 81 pedidos)
- [ ] Medir sempre com validação cruzada (81 pedidos + gatilhos), nunca nos mesmos pedidos do treino

## 3. Melhorias da árvore

- [ ] Memorista marcar `observacao` (o 1º degrau está vazio nas memórias reais)
- [ ] Ligações do grafo pelo uso real ("usadas juntas"): com o e5 todos os temas parecem ligados (~0,95)
- [ ] Religar o PageRank / relacionadas quando as ligações forem de uso
- [ ] Índice de entidades mais rico (gatilhos e termos das memórias), hoje cobre só 9 dos 81 pedidos
- [ ] Subagentes ainda usam o seletor antigo (Sonnet lendo tudo)

## 4. Monitor e escritório

- [ ] Botão "Abrir no navegador" para o monitor (página local, só nesta máquina, com chave)
- [ ] O mesmo botão para o Escritório 3D
- [ ] Nomes sobrepostos no grafo quando o tema tem muitas memórias (mostrar nome só das candidatas)
- [ ] Painel de desempenho no próprio monitor: tempo médio, % decidido pela árvore, tokens

## 5. Contas, versões e segurança

- [ ] Gerar a versão nova para o **Windows (Homol)** — `npm run package:homol` lá — e testar a árvore e a retomada
- [ ] Gerar a versão instalável do Mac (`npm run package:mac`): hoje a árvore só roda no `npm run dev`
- [ ] Conferir a conta padrão do app: aparece como erickcardoso@, mas o login da máquina é dev.itp
- [ ] **Trocar a senha do Neon** (`agent-code_owner`, P54): vazou numa conversa antes
- [ ] Teste de ponta a ponta da retomada em conta extra (hoje só teste de unidade + conferência manual)

## 6. Bibliotecário e memorista

- [ ] Conferir o relatório da conversão das 52 memórias que subiram do Claude (layout novo e temas)
- [ ] Palavras do catálogo para os temas além de Aproxima e ITP (Medstone saiu só com o nome)
- [ ] Memorista marcar "tema duvidoso"; grafo das duvidosas (D61)
- [ ] Tema `design-system` para regras de vários projetos

## 7. Medições pendentes

- [ ] Régua única: rodar o Haiku antigo nos 81 pedidos para comparar as 4 fases (gasta tokens)
- [ ] Bateria completa com a árvore ligada (`--repeticoes 3`)
- [ ] Rodar `scripts/arvore/medir-descida.ts` a cada mudança na árvore (0 tokens)
