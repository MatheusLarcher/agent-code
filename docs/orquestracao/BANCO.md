# Banco de dados do Agent Code — levantamento e nuvem (Neon)

Levantamento de 25/11/2026, tirado do código (`src/main/persistence/postgresMigrations.ts`,
`postgresBoardPrints.ts`, `postgresTarefas.ts`) e conferido com o último backup do Mac (38 tabelas).
Registro das decisões: `docs/orquestracao/REGISTRO.md`.

## Como o app guarda os dados hoje

| O quê | Onde (Mac) | Observação |
|---|---|---|
| Tudo do app (conversas, quadro, tarefas, memórias, custos, tempos) | PostgreSQL local: `~/Library/Application Support/agent-code/pgdata`, banco `agent-code`, usuário `agentcode`, só `127.0.0.1` | O app instala, liga e migra sozinho |
| Memórias em arquivo | `~/Documents/agent-code/memories` | O app mantém arquivo e tabela `memory_entries` em sincronia; o agente grava só por `memory_propose` |
| Backup diário | `~/Documents/agent-code/backups` (`.dump` + `.json` com as linhas por tabela) | Mesma máquina: se o Mac quebrar, vai junto (exceto se Documentos sincronizar com o iCloud — não conferido) |
| Configurações, senha do banco | `~/Library/Application Support/agent-code/config.db` | Senhas criptografadas pelo `safeStorage` (Chaveiro no Mac, DPAPI no Windows) |
| Cofre de segredos citados em memórias/conversas | pasta `vault` + banco | Marcador `{{secret:nome}}` no texto; valor criptografado |

## Local × nuvem: como funciona

**Como os dois se comunicam hoje (com a nuvem ligada):**
- **Nuvem → local, todo dia:** o backup diário copia o banco em uso (a nuvem) para a pasta de backups deste PC (`databaseBackups.ts`).
- **Local → nuvem, nas quedas:** se a nuvem cair, as conversas vão para um diário local (`writeQueue/conversationJournal.ts`)
  e são regravadas quando ela volta, comparando hash e revisão.
- O que **não** existe: os dois bancos inteiros vivos ao mesmo tempo, sincronizando nos dois sentidos (ver D19).


- O app usa **um banco por vez**: o local **ou** o da nuvem. Os dois não sincronizam entre si.
- Com a nuvem ligada, Mac e Windows gravam **no mesmo banco**. O app já foi feito para vários PCs
  (tabelas `installations`, `project_devices`, `conversation_leases`, `conversation_device_state`, `change_log`).
- A troca (Configurações → Banco, ou a ferramenta `app_postgres_nuvem`):
  1. cria o banco `agent-code` no destino com as migrations da versão;
  2. faz backup do lado que será sobrescrito;
  3. copia (`pg_dump` → `pg_restore`) e confere as linhas por tabela;
  4. reinicia o app já no banco novo.
- **Não existe script manual de população:** a própria troca popula e confere. Copiar à mão pularia as
  migrations e as travas de vários PCs. O script `scripts/banco/conferir-nuvem.mjs` só **confere** depois.

### Passo a passo no Neon

1. Criar o projeto no Neon (região mais próxima; conferir se há São Paulo).
2. Copiar a string de conexão **direta** (sem `-pooler` no endereço): o backup usa `pg_dump`.
3. No app, Configurações → Banco → nuvem, separar a string nos campos:
   `postgresql://USUARIO:SENHA@ENDERECO/neondb?sslmode=require`
   - endereço = `ENDERECO`, porta = `5432`, usuário = `USUARIO`, senha = `SENHA`;
   - banco de manutenção = `neondb` (o padrão do app é `postgres`, que não existe no Neon);
   - TLS = `verify-full` (confere o certificado e o nome do servidor; `require` só cifra).
> ⚠️ **Cofre de segredos (achado em 25/11):** o espelho do cofre (`src/main/memory/vaultMirror.ts`) grava no banco
> a **chave junto dos segredos cifrados**. Com o banco na nuvem, quem tiver acesso ao Neon abre todos os segredos.
> No Mac o cofre está **vazio** (sem arquivo de cofre; `global_kv` com 0 linhas no backup), então ligar a nuvem aqui é seguro.
> **No Windows, não ligar a nuvem antes de resolver isso** (decisão D18 do `REGISTRO.md`), se lá houver segredos no cofre.

4. Clicar em testar. Ao ligar, **no Mac escolher "manter este PC"**.
5. No Windows (26/11), ao ligar a mesma nuvem, **escolher "manter a nuvem"**. "Manter este PC" lá
   sobrescreveria na nuvem os dados do Mac (há backup antes, mas não dependa disso).
6. Conferir: `read -rs AGENT_CODE_NUVEM_URL && export AGENT_CODE_NUVEM_URL` e
   `node scripts/banco/conferir-nuvem.mjs`.

**A conferir na primeira vez (não testado):** se o usuário do Neon pode criar o banco `agent-code`
(o app tenta criar); como o app se comporta sem internet com a nuvem ligada; a latência de cada gravação.

**pgvector:** o Neon tem; o Postgres local do app **não tem** (não há a extensão em `out/postgres/share`).
Por isso a busca de memórias da orquestração não pode depender do pgvector.

## Campos novos propostos pela orquestração (PROPOSTA — não implementado)

Entram como migration nova em `postgresMigrations.ts` (nunca alterando o banco à mão), valendo no local e na nuvem.

| Tabela | Campo | Tipo | Para quê |
|---|---|---|---|
| `llm_calls` | `duration_ms` | integer | Tempo de cada ida ao modelo (hoje só há o horário) |
| `llm_calls` | `first_token_ms` | integer | Tempo até o 1º texto da ida |
| `tool_calls` (nova) | `id`, `conv_id`, `turn_id`, `tool_name`, `started_at`, `duration_ms`, `ok`, `output_bytes` | — | Tempo e tamanho de cada ferramenta (hoje não é gravado) |
| `memory_entries` | `last_used_at` | timestamptz | Último uso (já existem `created_at` e `updated_at`) |
| `memory_entries` | `use_count` | integer, padrão 0 | Quantas vezes foi usada |
| `memory_entries` | `nivel` | text: `fast`, `curto`, `medio`, `longo`, `observacao` | Nível (regra na fase 1; bibliotecário na fase 2 — D28). Observações não envelhecem (D35) |
| `memory_entries` | `topic_id` | text | Tema da memória (D30) |
| `memory_entries` | `importancia` | integer 1–5 | Dada pelo memorista, ajustada pelo bibliotecário (D38) |
| `memory_entries` | `contexto_projeto`, `contexto_fazendo` | text | De onde a memória veio (D34); conversa e mensagem já existem em `origin_*` |
| `memory_versions` (nova) | `memory_id`, `revision`, `title`, `hook`, `body`, `autor`, `motivo`, `created_at` | — | Histórico completo por versão (D25) |
| `memory_topics` (nova) | `id`, `nome`, `descricao`, `palavras`, `perfil`, `atualizado_em` | — | Ficha do tema (D37) |
| `memory_topic_links` (nova) | `tema_a`, `tema_b`, `forca`, `motivo`, `autor`, `atualizado_em` | — | Correlação entre temas (D32, D37) |
| `memory_entries` | `nivel_em`, `nivel_motivo` | timestamptz, text | Quando e por que mudou de nível |
| `memory_usage` (nova) | `id`, `memory_id`, `conv_id`, `turn_id`, `at`, `como` (`sempre`/`busca`/`ferramenta`), `nivel`, `pontuacao`, `citada` | — | Cada uso: base de treino do ML |
| `memory_links` (nova) | `origem_id`, `destino_id`, `tipo` (`relacionada`/`contradiz`/`substitui` do memorista; `parecida`/`usadas_juntas` do bibliotecário — D32), `autor`, `peso`, `atualizado_em` | — | Arestas do grafo |
| `memory_transitions` (nova) | `de_tema`, `para_tema`, `contagem`, `atualizado_em` | — | "Depois do tema A vem B": pré-carregamento |
| `bibliotecario_rodadas` (nova) | `id`, `inicio`, `fim`, `acao`, `memorias` (jsonb), `conferido_por`, `resultado` | — | Registro das passadas e da conferência mútua |

**Preenchimento inicial (backfill):** `context_turn.memories_json` já guarda quais memórias entraram em cada turno.
Um script de backfill, escrito junto com a migration, preenche `memory_usage`, `use_count` e `last_used_at` a partir dele.

---

## Todas as tabelas de hoje

### `agent_input_queue`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | bigserial | chave |
| `conversation_id` | text | obrigatório |
| `sequence` | bigint | obrigatório |
| `message_uuid` | uuid | obrigatório |
| `payload_json` | jsonb | obrigatório |
| `status` | text | obrigatório, padrão 'pending' |
| `attempt_count` | integer | obrigatório, padrão 0 |
| `available_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `processing_started_at` | timestamptz |  |
| `last_error` | text |  |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `board_item_events`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `ordinal` | bigserial | obrigatório |
| `board_item_id` | text | obrigatório, → board_items |
| `at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `kind` | text | obrigatório |
| `actor` | text | obrigatório |
| `from_status` | text |  |
| `to_status` | text |  |
| `note` | text |  |

### `board_items`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `project_id` | text | obrigatório |
| `project_cwd` | text | obrigatório |
| `conversation_id` | text | obrigatório |
| `origin` | text | obrigatório |
| `source_id` | text |  |
| `source_title` | text | obrigatório, padrão '' |
| `source_status` | text | obrigatório |
| `active_form` | text |  |
| `seq` | integer | obrigatório, padrão 0 |
| `po_title` | text |  |
| `po_note` | text |  |
| `po_status` | text |  |
| `po_reason` | text |  |
| `po_at` | timestamptz |  |
| `dismissed_at` | timestamptz |  |
| `revision` | bigint | obrigatório, padrão 1 |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `change_log`

| Campo | Tipo | Regras |
|---|---|---|
| `change_id` | bigserial | chave |
| `entity` | text | obrigatório |
| `entity_id` | text | obrigatório |
| `scope` | text | obrigatório |
| `revision` | bigint |  |
| `installation_id` | uuid |  |
| `changed_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `context_blob`

| Campo | Tipo | Regras |
|---|---|---|
| `hash` | text | chave |
| `gz` | bytea | obrigatório |
| `bytes` | integer | obrigatório |

### `context_turn`

| Campo | Tipo | Regras |
|---|---|---|
| `conv_id` | text | obrigatório |
| `turn_id` | text | obrigatório |
| `pc` | text | obrigatório |
| `started_at` | bigint | obrigatório |
| `model` | text | obrigatório |
| `provider` | text | obrigatório |
| `request` | text | obrigatório |
| `complete` | boolean | obrigatório, padrão false |
| `usage_json` | jsonb |  |
| `blocks_json` | jsonb | obrigatório, padrão '[]'::jsonb |
| `memories_json` | jsonb | obrigatório, padrão '[]'::jsonb |
| `secrets_json` | jsonb | obrigatório, padrão '[]'::jsonb |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `models_json` | jsonb | (adicionada depois) |

### `conversation_device_state`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | obrigatório, → conversations |
| `installation_id` | uuid | obrigatório, → installations |
| `state` | jsonb | obrigatório, padrão '{}'::jsonb |
| `revision` | bigint | obrigatório, padrão 1 |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `conversation_leases`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | chave, → conversations |
| `owner_installation_id` | uuid | obrigatório, → installations |
| `token` | uuid | obrigatório |
| `fencing_epoch` | bigint | obrigatório |
| `acquired_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `heartbeat_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `expires_at` | timestamptz | obrigatório |

### `conversation_outbox`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | obrigatório |
| `item_id` | text | obrigatório |
| `position` | integer | obrigatório |
| `payload_json` | jsonb | obrigatório |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `conversation_turn_time`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `conv_id` | text | obrigatório |
| `turn_id` | text |  |
| `duration_ms` | bigint | obrigatório |
| `created_at` | timestamptz | obrigatório |

### `conversations`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | chave |
| `project_id` | uuid | → projects |
| `payload` | jsonb | obrigatório |
| `revision` | bigint | obrigatório |
| `content_hash` | text | obrigatório |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `deleted_at` | timestamptz |  |
| `updated_by` | uuid | obrigatório, → installations |

### `device_kv`

| Campo | Tipo | Regras |
|---|---|---|
| `installation_id` | uuid | obrigatório, → installations |
| `key` | text | obrigatório |
| `value_text` | text | obrigatório |
| `revision` | bigint | obrigatório |
| `content_hash` | text | obrigatório |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `global_kv`

| Campo | Tipo | Regras |
|---|---|---|
| `key` | text | chave |
| `value_text` | text | obrigatório |
| `revision` | bigint | obrigatório |
| `content_hash` | text | obrigatório |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_by` | uuid | obrigatório, → installations |

### `handoff_entregas`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `envio_id` | text | obrigatório, → handoff_envios |
| `etapa_id` | text | obrigatório |
| `etapa_titulo` | text | obrigatório |
| `ordem` | integer | obrigatório |
| `estimativa_plano` | integer |  |
| `estimativa_agente` | integer |  |
| `estimativa_agente_motivo` | text |  |
| `estimativa_agente_em` | timestamptz |  |
| `status` | text | obrigatório |
| `atrasada` | boolean | obrigatório, padrão false |
| `motivo` | text |  |
| `board_item_id` | text |  |
| `auditada` | boolean |  |
| `corrigido_por` | text |  |
| `corrigido_em` | timestamptz |  |
| `iniciada_em` | timestamptz |  |
| `concluida_em` | timestamptz |  |
| `tempo_ativo_ms` | bigint | obrigatório, padrão 0 |
| `tempo_corrido_ms` | bigint |  |
| `retrabalho_ms` | bigint | obrigatório, padrão 0 |
| `aviso_80_em` | timestamptz |  |
| `aviso_100_em` | timestamptz |  |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `handoff_envios`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `plan_slug` | text | obrigatório |
| `plan_titulo` | text | obrigatório |
| `project_id` | text | obrigatório |
| `project_cwd` | text | obrigatório |
| `conversation_id` | text | obrigatório |
| `conversation_title` | text | obrigatório |
| `arquivo` | text | obrigatório |
| `ordem` | integer | obrigatório |
| `lote_id` | text | obrigatório |
| `conteudo` | text | obrigatório |
| `conteudo_hash` | text | obrigatório |
| `status` | text | obrigatório |
| `motivo` | text |  |
| `estimativa_total` | integer |  |
| `prazo_total` | integer |  |
| `atrasado` | boolean | obrigatório, padrão false |
| `tempo_ativo_ms` | bigint | obrigatório, padrão 0 |
| `retrabalho_ms` | bigint | obrigatório, padrão 0 |
| `criado_em` | timestamptz | obrigatório, padrão clock_timestamp() |
| `enviado_em` | timestamptz |  |
| `iniciado_em` | timestamptz |  |
| `concluido_em` | timestamptz |  |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `installation_change_cursors`

| Campo | Tipo | Regras |
|---|---|---|
| `installation_id` | uuid | chave, → installations |
| `change_id` | bigint | obrigatório, padrão 0 |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `installations`

| Campo | Tipo | Regras |
|---|---|---|
| `installation_id` | uuid | chave |
| `app_version` | text | obrigatório |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `last_seen_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `llm_calls`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `conv_id` | text | obrigatório |
| `turn_id` | text | obrigatório |
| `node_id` | text | obrigatório |
| `parent_node_id` | text |  |
| `subagent_type` | text |  |
| `task_description` | text |  |
| `seq` | integer | obrigatório |
| `model` | text | obrigatório |
| `input_tokens` | bigint | obrigatório, padrão 0 |
| `output_tokens` | bigint | obrigatório, padrão 0 |
| `cache_read_tokens` | bigint | obrigatório, padrão 0 |
| `cache_write_tokens` | bigint | obrigatório, padrão 0 |
| `cost_usd` | double |  |
| `input_preview` | text |  |
| `output_preview` | text |  |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `llm_usage_totals`

| Campo | Tipo | Regras |
|---|---|---|
| `conv_id` | text | obrigatório |
| `day` | text | obrigatório |
| `model` | text | obrigatório |
| `subagent_type` | text | obrigatório, padrão '' |
| `sum_input` | bigint | obrigatório, padrão 0 |
| `sum_output` | bigint | obrigatório, padrão 0 |
| `sum_cache_read` | bigint | obrigatório, padrão 0 |
| `sum_cache_write` | bigint | obrigatório, padrão 0 |
| `sum_cost` | double |  |
| `call_count` | bigint | obrigatório, padrão 0 |

### `memory_entries`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `rel_path` | text | obrigatório |
| `title` | text | obrigatório |
| `hook` | text | obrigatório |
| `scope` | text | obrigatório |
| `project_cwd` | text |  |
| `domain` | text |  |
| `body` | text | obrigatório |
| `body_hash` | text | obrigatório |
| `revision` | bigint | obrigatório, padrão 1 |
| `status` | text | obrigatório |
| `origin_conversation_id` | text |  |
| `origin_message_id` | text |  |
| `origin_agent` | text |  |
| `supersedes_id` | text | → memory_entries |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_by` | uuid | → installations |

### `memory_proposals`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `entry_id` | text | → memory_entries |
| `op` | text | obrigatório |
| `rel_path` | text | obrigatório |
| `title` | text |  |
| `hook` | text |  |
| `body` | text |  |
| `scope` | text | obrigatório |
| `project_cwd` | text |  |
| `domain` | text |  |
| `origin_conversation_id` | text |  |
| `origin_message_id` | text |  |
| `origin_agent` | text |  |
| `status` | text | obrigatório |
| `reason` | text |  |
| `proposed_by` | text | obrigatório |
| `expected_revision` | bigint |  |
| `attempts` | integer | obrigatório, padrão 0 |
| `lease_token` | text |  |
| `lease_expires_at` | timestamptz |  |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_by` | uuid | → installations |

### `migration_items`

| Campo | Tipo | Regras |
|---|---|---|
| `migration_run_id` | uuid | obrigatório, → migration_runs |
| `entity` | text | obrigatório |
| `entity_id` | text | obrigatório |
| `content_hash` | text | obrigatório |
| `item_count` | bigint | obrigatório, padrão 1 |

### `migration_runs`

| Campo | Tipo | Regras |
|---|---|---|
| `migration_run_id` | uuid | chave |
| `transition_id` | uuid | obrigatório |
| `installation_id` | uuid | obrigatório, → installations |
| `direction` | text | obrigatório |
| `status` | text | obrigatório |
| `source_hash` | text |  |
| `target_hash` | text |  |
| `watermark` | text |  |
| `started_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `committed_at` | timestamptz |  |

### `project_devices`

| Campo | Tipo | Regras |
|---|---|---|
| `project_id` | uuid | obrigatório, → projects |
| `installation_id` | uuid | obrigatório, → installations |
| `local_path` | text | obrigatório |
| `signature` | text | obrigatório |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `projects`

| Campo | Tipo | Regras |
|---|---|---|
| `project_id` | uuid | chave |
| `remote_git` | text |  |
| `signature` | text | obrigatório |
| `metadata` | jsonb | obrigatório, padrão '{}'::jsonb |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `sdk_session_entries`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | obrigatório |
| `session_id` | text | obrigatório |
| `subpath` | text | obrigatório, padrão '' |
| `sequence` | bigint | obrigatório |
| `entry_uuid` | text |  |
| `entry` | jsonb | obrigatório |
| `content_hash` | text | obrigatório |
| `committed_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `sdk_session_summaries`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | obrigatório |
| `session_id` | text | obrigatório |
| `mtime_ms` | bigint | obrigatório |
| `data` | jsonb | obrigatório |

### `sdk_sessions`

| Campo | Tipo | Regras |
|---|---|---|
| `conversation_id` | text | obrigatório, → conversations |
| `session_id` | text | obrigatório |
| `mtime_ms` | bigint | obrigatório |
| `sdk_version` | text | obrigatório |
| `verified_hash` | text |  |
| `resume_ready` | boolean | obrigatório, padrão false |
| `mirror_error` | text |  |

### `task_board_links`

| Campo | Tipo | Regras |
|---|---|---|
| `task_id` | text | chave, → tasks |
| `board_item_id` | text | obrigatório, → board_items |
| `linked_by` | text | obrigatório |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `task_deliverables`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `task_id` | text | obrigatório, → tasks |
| `step_id` | text | → task_steps |
| `kind` | text | obrigatório |
| `summary` | text | obrigatório |
| `payload_path` | text |  |
| `payload_hash` | text |  |
| `verified` | boolean | obrigatório, padrão false |
| `verified_by` | text |  |
| `revision` | bigint | obrigatório, padrão 1 |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `task_events`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `ordinal` | bigserial | obrigatório |
| `task_id` | text | obrigatório, → tasks |
| `step_id` | text |  |
| `at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `kind` | text | obrigatório |
| `data_json` | jsonb | obrigatório, padrão '{}'::jsonb |
| `installation_id` | uuid | → installations |

### `task_project_identity`

| Campo | Tipo | Regras |
|---|---|---|
| `project_cwd` | text | chave |
| `project_id` | text | obrigatório |
| `signature` | text | obrigatório, padrão '' |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `task_steps`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `task_id` | text | obrigatório, → tasks |
| `seq` | integer | obrigatório |
| `kind` | text | obrigatório |
| `status` | text | obrigatório |
| `agent` | text |  |
| `sdk_session_id` | text |  |
| `started_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `finished_at` | timestamptz |  |
| `error_json` | jsonb |  |
| `revision` | bigint | obrigatório, padrão 1 |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |

### `tasks`

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `conversation_id` | text |  |
| `project_cwd` | text | obrigatório |
| `title` | text | obrigatório |
| `goal` | text | obrigatório |
| `acceptance_json` | jsonb | obrigatório, padrão '[]'::jsonb |
| `status` | text | obrigatório |
| `owner_agent` | text |  |
| `write_scope_json` | jsonb | obrigatório, padrão '{"allow":[] |
| `"deny":[]}'::jsonb` |  |  |
| `parent_task_id` | text | → tasks |
| `attempts` | integer | obrigatório, padrão 0 |
| `max_attempts` | integer | obrigatório, padrão 3 |
| `lease_token` | text |  |
| `lease_expires_at` | timestamptz |  |
| `fencing_epoch` | bigint | obrigatório, padrão 0 |
| `revision` | bigint | obrigatório, padrão 1 |
| `created_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `updated_by` | uuid | → installations |

### `schema_migrations`

| Campo | Tipo | Regras |
|---|---|---|
| `version` | integer | chave |
| `name` | text | obrigatório |
| `checksum` | text | obrigatório |
| `app_version` | text | obrigatório |
| `applied_at` | timestamptz | obrigatório, padrão clock_timestamp() |
| `applied_by` | uuid | obrigatório |

### `board_item_prints`

_(criada em `postgresBoardPrints.ts`)_

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `board_item_id` | text | obrigatório |
| `project_id` | text | obrigatório |
| `conversation_id` | text | obrigatório |
| `mime` | text | obrigatório |
| `width` | integer | obrigatório |
| `height` | integer | obrigatório |
| `bytes` | integer | obrigatório |
| `legenda` | text |  |
| `data` | bytea | obrigatório |
| `thumb` | bytea | obrigatório |
| `created_at` | timestamptz | obrigatório |

### `tarefas`

_(criada em `postgresTarefas.ts`)_

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `tipo` | text | obrigatório |
| `titulo` | text | obrigatório |
| `mensagem` | text |  |
| `conv_id` | text | obrigatório |
| `cwd` | text | obrigatório |
| `agenda_json` | text | obrigatório |
| `estado` | text | obrigatório |
| `modelo` | text |  |
| `condicao` | text |  |
| `combinado` | text |  |
| `criada_por` | text | obrigatório |
| `criada_em` | timestamptz | obrigatório |
| `atualizada_em` | timestamptz | obrigatório |
| `proxima_ms` | bigint |  |
| `ultima_ms` | bigint |  |
| `ultimo_resultado` | text |  |
| `ultimo_valor` | text |  |
| `avisado_valor` | text |  |
| `falhas_seguidas` | integer | obrigatório |
| `bateu_nao_visto_em` | timestamptz |  |
| `lease_dono` | text |  |
| `lease_token` | text |  |
| `lease_ate` | bigint |  |

### `tarefa_rodadas`

_(criada em `postgresTarefas.ts`)_

| Campo | Tipo | Regras |
|---|---|---|
| `id` | text | chave |
| `tarefa_id` | text | obrigatório |
| `inicio` | timestamptz | obrigatório |
| `fim` | timestamptz |  |
| `resultado` | text | obrigatório |
| `valor` | text |  |
| `resumo` | text |  |
| `fonte` | text |  |
| `falha` | text |  |
| `instalacao` | text |  |

