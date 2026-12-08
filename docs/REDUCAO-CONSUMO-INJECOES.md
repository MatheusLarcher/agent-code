

### 12.1 Busca de ferramentas sob demanda (Task 3) — entregue como experimento, desligado

- O CLI embutido (2.1.337) já usa a busca de ferramentas no modo automático; 805 das 830 sessões do app que usam
  ferramentas MCP nunca chamaram `ToolSearch`, ou seja, o prefixo carrega as ferramentas inteiras.
- Forçar (`ENABLE_TOOL_SEARCH=true`) pode encolher o prefixo, mas cada busca é um pedido a mais, e pedidos por
  mensagem já é um dos pesos (6,2 nas conversas de verdade). Por isso NÃO está ligado: só com `AGENTCODE_TOOL_SEARCH=1`,
  na rota Anthropic (`toolSearchEnv`, `src/main/agents/sessionTuning.ts`).
- **Como decidir:** abrir o app com `AGENTCODE_TOOL_SEARCH=1`, usar 5 conversas novas e comparar
  `python scripts/cache-monitor.py --resumo --minimo 2 --desde <dia>` com a base acima. Só vira padrão se o
  escrito no 1º pedido cair 20% ou mais **sem** subir os pedidos por mensagem.

### 12.2 Ponytail automático (Task 4)

- `src/main/plugins/ponytail.ts`: ao abrir o app (em segundo plano, depois da janela), instala o Ponytail na pasta da
  máquina e em cada conta, pelo CLI embutido (`plugin marketplace add DietrichGebert/ponytail` e `plugin install
  ponytail@ponytail`). Já instalado ou desligado pelo usuário: não faz nada. Sem internet: falha em silêncio e tenta na
  próxima abertura.
- Conferido com o CLI real numa pasta descartável: instala, grava `installed_plugins.json` e `enabledPlugins`, e repetir o
  `marketplace add` sai com código 0.
- **Custo a medir:** o Ponytail injeta um texto no início de cada sessão (estimado em 1 a 1,5 mil tokens, não medido). Se as
  sessões de ajudantes (1.464 de 1 pedido desde 01/12) também o carregarem, o custo se multiplica; conferir com
  `--resumo --minimo 1` antes e depois.
- Não testado: abrir o app inteiro e ver o plugin aparecer numa conta nova (só typecheck e testes do módulo).

**Botão nas Configurações (12.2b):** Configurações > Skills > "Usar o Ponytail" (`ponytailLigado`, ligado por padrão). Vale só
para o Agent Code e para conversas novas; desligado, a sessão sobe com `enabledPlugins['ponytail@ponytail'] = false` e o
instalador do boot não baixa nada. O botão não mexe no `settings.json` do Claude Code do terminal. Limite conhecido: se o
Ponytail estiver desligado na configuração global do Claude Code, o botão do app não consegue religá-lo.
