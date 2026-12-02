import type { PoolClient } from 'pg'
import { hashText } from './hashes'
import { StorageError } from './types'

export interface PostgresMigration {
  version: number
  name: string
  sql: string
  checksum: string
}

const BASE_SCHEMA = `
CREATE TABLE installations (
  installation_id uuid PRIMARY KEY,
  app_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE global_kv (
  key text PRIMARY KEY,
  value_text text NOT NULL,
  revision bigint NOT NULL,
  content_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES installations(installation_id)
);
CREATE TABLE device_kv (
  installation_id uuid NOT NULL REFERENCES installations(installation_id),
  key text NOT NULL,
  value_text text NOT NULL,
  revision bigint NOT NULL,
  content_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (installation_id, key)
);
CREATE TABLE projects (
  project_id uuid PRIMARY KEY,
  remote_git text,
  signature text NOT NULL UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE project_devices (
  project_id uuid NOT NULL REFERENCES projects(project_id),
  installation_id uuid NOT NULL REFERENCES installations(installation_id),
  local_path text NOT NULL,
  signature text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, installation_id)
);
CREATE TABLE conversations (
  conversation_id text PRIMARY KEY,
  project_id uuid REFERENCES projects(project_id),
  payload jsonb NOT NULL,
  revision bigint NOT NULL,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  updated_by uuid NOT NULL REFERENCES installations(installation_id)
);
CREATE TABLE conversation_device_state (
  conversation_id text NOT NULL REFERENCES conversations(conversation_id),
  installation_id uuid NOT NULL REFERENCES installations(installation_id),
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (conversation_id, installation_id)
);
CREATE TABLE sdk_sessions (
  conversation_id text NOT NULL REFERENCES conversations(conversation_id),
  session_id text NOT NULL,
  mtime_ms bigint NOT NULL,
  sdk_version text NOT NULL,
  verified_hash text,
  resume_ready boolean NOT NULL DEFAULT false,
  mirror_error text,
  PRIMARY KEY (conversation_id, session_id)
);
CREATE TABLE sdk_session_entries (
  conversation_id text NOT NULL,
  session_id text NOT NULL,
  subpath text NOT NULL DEFAULT '',
  sequence bigint NOT NULL,
  entry_uuid text,
  entry jsonb NOT NULL,
  content_hash text NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (conversation_id, session_id, subpath, sequence),
  FOREIGN KEY (conversation_id, session_id) REFERENCES sdk_sessions(conversation_id, session_id)
);
CREATE UNIQUE INDEX sdk_session_entries_uuid
  ON sdk_session_entries(conversation_id, session_id, subpath, entry_uuid)
  WHERE entry_uuid IS NOT NULL;
CREATE TABLE sdk_session_summaries (
  conversation_id text NOT NULL,
  session_id text NOT NULL,
  mtime_ms bigint NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (conversation_id, session_id),
  FOREIGN KEY (conversation_id, session_id) REFERENCES sdk_sessions(conversation_id, session_id)
);
CREATE TABLE conversation_leases (
  conversation_id text PRIMARY KEY REFERENCES conversations(conversation_id),
  owner_installation_id uuid NOT NULL REFERENCES installations(installation_id),
  token uuid NOT NULL,
  fencing_epoch bigint NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE change_log (
  change_id bigserial PRIMARY KEY,
  entity text NOT NULL,
  entity_id text NOT NULL,
  scope text NOT NULL,
  revision bigint,
  installation_id uuid,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX change_log_changed_at ON change_log(changed_at);
CREATE TABLE installation_change_cursors (
  installation_id uuid PRIMARY KEY REFERENCES installations(installation_id),
  change_id bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE migration_runs (
  migration_run_id uuid PRIMARY KEY,
  transition_id uuid NOT NULL,
  installation_id uuid NOT NULL REFERENCES installations(installation_id),
  direction text NOT NULL CHECK(direction IN ('sqlite-to-postgres', 'postgres-to-sqlite')),
  status text NOT NULL,
  source_hash text,
  target_hash text,
  watermark text,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  committed_at timestamptz
);
CREATE TABLE migration_items (
  migration_run_id uuid NOT NULL REFERENCES migration_runs(migration_run_id),
  entity text NOT NULL,
  entity_id text NOT NULL,
  content_hash text NOT NULL,
  item_count bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (migration_run_id, entity, entity_id)
);
`

const CHANGE_FEED = `
CREATE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0];
  entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER global_kv_change AFTER INSERT OR UPDATE ON global_kv
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('global-kv', 'global');
CREATE TRIGGER device_kv_change AFTER INSERT OR UPDATE ON device_kv
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('device-kv', 'device');
CREATE TRIGGER conversation_change AFTER INSERT OR UPDATE ON conversations
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('conversation', 'global');
CREATE TRIGGER project_change AFTER INSERT OR UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('project', 'global');
CREATE TRIGGER lease_change AFTER INSERT OR UPDATE ON conversation_leases
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('lease', 'global');
`

const DEVICE_STATE_CHANGE_FEED = `
CREATE OR REPLACE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0]; entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'conversation_device_state' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER conversation_device_state_change AFTER INSERT OR UPDATE ON conversation_device_state
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('conversation', 'device');
`

const TASK_STATUS_CHECK = "CHECK (status IN ('pending', 'running', 'blocked', 'review', 'done', 'failed', 'cancelled'))"

/** Task ledger — same columns as the SQLite tables so both repositories share
 *  one row mapper. `task_events` feeds change_log as entity 'task'. */
const TASK_LEDGER = `
CREATE TABLE tasks (
  id text PRIMARY KEY,
  conversation_id text,
  project_cwd text NOT NULL,
  title text NOT NULL,
  goal text NOT NULL,
  acceptance_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL ${TASK_STATUS_CHECK},
  owner_agent text,
  write_scope_json jsonb NOT NULL DEFAULT '{"allow":[],"deny":[]}'::jsonb,
  parent_task_id text REFERENCES tasks(id),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  lease_token text,
  lease_expires_at timestamptz,
  fencing_epoch bigint NOT NULL DEFAULT 0,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid REFERENCES installations(installation_id)
);
CREATE INDEX tasks_status_created_at ON tasks(status, created_at);
CREATE INDEX tasks_project_cwd ON tasks(project_cwd);
CREATE TABLE task_steps (
  id text PRIMARY KEY,
  task_id text NOT NULL REFERENCES tasks(id),
  seq integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('analyze', 'implement', 'verify', 'review', 'handoff')),
  status text NOT NULL ${TASK_STATUS_CHECK},
  agent text,
  sdk_session_id text,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  error_json jsonb,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (task_id, seq)
);
CREATE TABLE task_deliverables (
  id text PRIMARY KEY,
  task_id text NOT NULL REFERENCES tasks(id),
  step_id text REFERENCES task_steps(id),
  kind text NOT NULL CHECK (kind IN ('diff', 'test_run', 'note', 'file', 'screenshot')),
  summary text NOT NULL,
  payload_path text,
  payload_hash text,
  verified boolean NOT NULL DEFAULT false,
  verified_by text,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX task_deliverables_task_id ON task_deliverables(task_id);
CREATE TABLE task_events (
  id text PRIMARY KEY,
  ordinal bigserial NOT NULL UNIQUE,
  task_id text NOT NULL REFERENCES tasks(id),
  step_id text,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL,
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  installation_id uuid REFERENCES installations(installation_id)
);
CREATE INDEX task_events_task_ordinal ON task_events(task_id, ordinal);
CREATE OR REPLACE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0]; entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'conversation_device_state' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSIF TG_TABLE_NAME = 'task_events' THEN
    entity_key := NEW.task_id; entity_revision := NEW.ordinal; author := NEW.installation_id;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER task_event_change AFTER INSERT ON task_events
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('task', 'global');
`

const MEMORY_SCOPE_CHECK = "CHECK (scope IN ('user', 'project', 'domain'))"

/** Memory service — same columns as SQLite so both repositories share one row
 *  mapper. `memory_entries` feeds change_log as entity 'memory' (key = rel_path). */
const MEMORY_SERVICE = `
CREATE TABLE memory_entries (
  id text PRIMARY KEY,
  rel_path text NOT NULL UNIQUE,
  title text NOT NULL,
  hook text NOT NULL,
  scope text NOT NULL ${MEMORY_SCOPE_CHECK},
  project_cwd text,
  domain text,
  body text NOT NULL,
  body_hash text NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  status text NOT NULL CHECK (status IN ('active', 'retired')),
  origin_conversation_id text,
  origin_message_id text,
  origin_agent text,
  supersedes_id text REFERENCES memory_entries(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid REFERENCES installations(installation_id)
);
CREATE INDEX memory_entries_status ON memory_entries(status);
CREATE TABLE memory_proposals (
  id text PRIMARY KEY,
  entry_id text REFERENCES memory_entries(id),
  op text NOT NULL CHECK (op IN ('create', 'update', 'retire')),
  rel_path text NOT NULL,
  title text,
  hook text,
  body text,
  scope text NOT NULL ${MEMORY_SCOPE_CHECK},
  project_cwd text,
  domain text,
  origin_conversation_id text,
  origin_message_id text,
  origin_agent text,
  status text NOT NULL CHECK (status IN ('pending', 'applied', 'rejected', 'conflict')),
  reason text,
  proposed_by text NOT NULL,
  expected_revision bigint,
  attempts integer NOT NULL DEFAULT 0,
  lease_token text,
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid REFERENCES installations(installation_id)
);
CREATE INDEX memory_proposals_status_created_at ON memory_proposals(status, created_at);
CREATE OR REPLACE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0]; entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'conversation_device_state' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSIF TG_TABLE_NAME = 'task_events' THEN
    entity_key := NEW.task_id; entity_revision := NEW.ordinal; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'memory_entries' THEN
    entity_key := NEW.rel_path; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER memory_entry_change AFTER INSERT OR UPDATE ON memory_entries
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('memory', 'global');
`

function migration(version: number, name: string, sql: string): PostgresMigration {
  return { version, name, sql, checksum: hashText(sql) }
}

/**
 * Migration 6 — identidade estável de projeto (espelha a 4 do SQLite).
 *
 * É aqui que ela importa de verdade: no PostgreSQL compartilhado, o mesmo
 * projeto em dois PCs tem `project_cwd` diferente e cada máquina só via a
 * própria fila. Cada PC grava a própria linha; ler quem compartilha o
 * `project_id` devolve os caminhos de todos.
 *
 * Sem gatilho de change feed de propósito: ninguém precisa ser acordado quando
 * outro PC registra o caminho dele — a leitura acontece sob demanda, no claim e
 * no painel.
 */
const TASK_PROJECT_IDENTITY = `
CREATE TABLE IF NOT EXISTS task_project_identity (
  project_cwd text PRIMARY KEY,
  project_id text NOT NULL,
  signature text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS task_project_identity_project ON task_project_identity(project_id);
`

/**
 * Migration 7 — quadro de tarefas do agente (espelha a 5 do SQLite).
 *
 * Substitui de novo a função do change feed porque o ramo `ELSE` lê
 * `fencing_epoch`/`owner_installation_id`, colunas que `board_items` não tem —
 * sem um ramo próprio, todo INSERT no quadro estouraria dentro do gatilho.
 *
 * A chave é `project_id` (identidade estável), não o caminho local: no
 * PostgreSQL compartilhado é justamente isso que faz dois PCs verem UM quadro,
 * que é o motivo de a migration 6 existir.
 */
const BOARD_ITEMS = `
CREATE TABLE IF NOT EXISTS board_items (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  project_cwd text NOT NULL,
  conversation_id text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('agent', 'po')),
  source_id text,
  source_title text NOT NULL DEFAULT '',
  source_status text NOT NULL CHECK (source_status IN ('pending', 'in_progress', 'completed')),
  active_form text,
  seq integer NOT NULL DEFAULT 0,
  po_title text,
  po_note text,
  po_status text CHECK (po_status IS NULL OR po_status IN ('pending', 'in_progress', 'completed')),
  po_reason text,
  po_at timestamptz,
  dismissed_at timestamptz,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS board_items_project ON board_items(project_id, conversation_id);
CREATE UNIQUE INDEX IF NOT EXISTS board_items_source
  ON board_items(conversation_id, source_id)
  WHERE source_id IS NOT NULL;
CREATE OR REPLACE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0]; entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'conversation_device_state' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSIF TG_TABLE_NAME = 'task_events' THEN
    entity_key := NEW.task_id; entity_revision := NEW.ordinal; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'memory_entries' THEN
    entity_key := NEW.rel_path; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'board_items' THEN
    entity_key := NEW.id; entity_revision := NEW.revision; author := NULL;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_item_change ON board_items;
CREATE TRIGGER board_item_change AFTER INSERT OR UPDATE ON board_items
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('board', 'global');
`

/**
 * Migration 8 — histórico append-only do quadro (`board_item_events`), espelha
 * a 6 do SQLite. Reescreve a função do change feed de novo (mesmo motivo da
 * migration 7): o ramo novo lê `ordinal`, coluna que só esta tabela tem.
 */
const BOARD_ITEM_EVENTS = `
CREATE TABLE IF NOT EXISTS board_item_events (
  id text PRIMARY KEY,
  ordinal bigserial NOT NULL UNIQUE,
  board_item_id text NOT NULL REFERENCES board_items(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK (kind IN ('created', 'status_changed', 'retitled', 'note_changed', 'dismissed', 'restored')),
  actor text NOT NULL CHECK (actor IN ('agent', 'po')),
  from_status text,
  to_status text,
  note text
);
CREATE INDEX IF NOT EXISTS board_item_events_item_at ON board_item_events(board_item_id, at);
CREATE OR REPLACE FUNCTION agent_code_record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_id bigint;
  entity_name text;
  entity_key text;
  entity_scope text;
  entity_revision bigint;
  author uuid;
BEGIN
  entity_name := TG_ARGV[0]; entity_scope := TG_ARGV[1];
  IF TG_TABLE_NAME = 'global_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'device_kv' THEN
    entity_key := NEW.key; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'conversation_device_state' THEN
    entity_key := NEW.conversation_id; entity_revision := NEW.revision; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'projects' THEN
    entity_key := NEW.project_id::text; entity_revision := NULL; author := NULL;
  ELSIF TG_TABLE_NAME = 'task_events' THEN
    entity_key := NEW.task_id; entity_revision := NEW.ordinal; author := NEW.installation_id;
  ELSIF TG_TABLE_NAME = 'memory_entries' THEN
    entity_key := NEW.rel_path; entity_revision := NEW.revision; author := NEW.updated_by;
  ELSIF TG_TABLE_NAME = 'board_items' THEN
    entity_key := NEW.id; entity_revision := NEW.revision; author := NULL;
  ELSIF TG_TABLE_NAME = 'board_item_events' THEN
    entity_key := NEW.board_item_id; entity_revision := NEW.ordinal; author := NULL;
  ELSE
    entity_key := NEW.conversation_id; entity_revision := NEW.fencing_epoch; author := NEW.owner_installation_id;
  END IF;
  INSERT INTO change_log(entity, entity_id, scope, revision, installation_id)
    VALUES(entity_name, entity_key, entity_scope, entity_revision, author)
    RETURNING change_id INTO new_id;
  PERFORM pg_notify('agent_code_changes', new_id::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_item_event_change ON board_item_events;
CREATE TRIGGER board_item_event_change AFTER INSERT ON board_item_events
  FOR EACH ROW EXECUTE FUNCTION agent_code_record_change('board', 'global');
`

/**
 * Migration 9 — actor `'user'` em `board_item_events` (espelha a migration 7
 * do SQLite).
 *
 * O drag-and-drop no Quadro é um TERCEIRO tipo de escritor no histórico do
 * cartão — nem o agente (snapshot do CLI) nem o PO (auditoria automática).
 * PostgreSQL altera `CHECK` sem recriar a tabela: basta trocar a constraint.
 */
const BOARD_ITEM_EVENTS_ACTOR_USER = `
ALTER TABLE board_item_events DROP CONSTRAINT board_item_events_actor_check;
ALTER TABLE board_item_events ADD CONSTRAINT board_item_events_actor_check CHECK (actor IN ('agent', 'po', 'user'));
`

/**
 * Migration 14 — kind `'justified'` (motivo sem mudança de status, o PENDENTE do
 * PO) e actor `'system'` (regras determinísticas do quadro) em
 * `board_item_events`. Espelha a migration 12 do SQLite.
 */
const BOARD_ITEM_EVENTS_JUSTIFIED_SYSTEM = `
ALTER TABLE board_item_events DROP CONSTRAINT board_item_events_kind_check;
ALTER TABLE board_item_events ADD CONSTRAINT board_item_events_kind_check
  CHECK (kind IN ('created', 'status_changed', 'retitled', 'note_changed', 'dismissed', 'restored', 'justified'));
ALTER TABLE board_item_events DROP CONSTRAINT board_item_events_actor_check;
ALTER TABLE board_item_events ADD CONSTRAINT board_item_events_actor_check CHECK (actor IN ('agent', 'po', 'user', 'system'));
`

/**
 * Migration 10 — vínculo entre uma tarefa do ledger e um cartão do quadro
 * (`task_board_links`), espelha a migration 8 do SQLite.
 *
 * `task_id` é PK: uma tarefa vincula a no máximo um cartão. Sem gatilho de
 * change feed próprio — a linha é lida sob demanda (claim/painel), não algo
 * que precise acordar outra instalação.
 */
const TASK_BOARD_LINKS = `
CREATE TABLE IF NOT EXISTS task_board_links (
  task_id text PRIMARY KEY REFERENCES tasks(id),
  board_item_id text NOT NULL REFERENCES board_items(id) ON DELETE CASCADE,
  linked_by text NOT NULL CHECK (linked_by IN ('agent', 'po')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS task_board_links_board_item ON task_board_links(board_item_id);
`

/**
 * Migration 11 — árvore de consumo de tokens por chamada de LLM (`llm_calls` +
 * `llm_usage_totals`), espelha a migration 9 do SQLite. Ver
 * docs/superpowers/specs/2026-09-19-arvore-consumo-tokens-design.md.
 *
 * Sem gatilho de change feed: métrica local por conversa, ninguém mais
 * precisa ser acordado quando uma chamada é gravada — a leitura acontece sob
 * demanda (IPC `agent:token-usage:history`), mesmo espírito de
 * `task_project_identity`/`task_board_links`.
 *
 * `subagent_type` entra com `''` (nunca `NULL`) na chave primária de
 * `llm_usage_totals`: PostgreSQL, como SQLite, não deduplica `NULL` numa
 * `PRIMARY KEY` — duas linhas "sem subagente" no mesmo dia/modelo
 * duplicariam o agregado da raiz em vez de somar na mesma linha.
 */
const TOKEN_USAGE = `
CREATE TABLE IF NOT EXISTS llm_calls (
  id text PRIMARY KEY,
  conv_id text NOT NULL,
  turn_id text NOT NULL,
  node_id text NOT NULL,
  parent_node_id text,
  subagent_type text,
  task_description text,
  seq integer NOT NULL,
  model text NOT NULL,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cache_read_tokens bigint NOT NULL DEFAULT 0,
  cache_write_tokens bigint NOT NULL DEFAULT 0,
  cost_usd double precision,
  input_preview text,
  output_preview text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS llm_calls_conv_id ON llm_calls(conv_id, created_at);
CREATE INDEX IF NOT EXISTS llm_calls_created_at ON llm_calls(created_at);
CREATE TABLE IF NOT EXISTS llm_usage_totals (
  conv_id text NOT NULL,
  day text NOT NULL,
  model text NOT NULL,
  subagent_type text NOT NULL DEFAULT '',
  sum_input bigint NOT NULL DEFAULT 0,
  sum_output bigint NOT NULL DEFAULT 0,
  sum_cache_read bigint NOT NULL DEFAULT 0,
  sum_cache_write bigint NOT NULL DEFAULT 0,
  sum_cost double precision,
  call_count bigint NOT NULL DEFAULT 0,
  PRIMARY KEY(conv_id, day, model, subagent_type)
);
CREATE INDEX IF NOT EXISTS llm_usage_totals_conv_id ON llm_usage_totals(conv_id);
`

const AGENT_INPUT_QUEUE = `
CREATE TABLE IF NOT EXISTS agent_input_queue (
 id bigserial PRIMARY KEY, conversation_id text NOT NULL, sequence bigint NOT NULL,
 message_uuid uuid NOT NULL, payload_json jsonb NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing')),
 attempt_count integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT clock_timestamp(), processing_started_at timestamptz,
 last_error text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(conversation_id, message_uuid), UNIQUE(conversation_id, sequence)
);
CREATE INDEX IF NOT EXISTS agent_input_queue_fifo ON agent_input_queue(conversation_id, status, sequence);
`

// Fila de ESPERA de cada conversa (ver SQLITE_CONVERSATION_OUTBOX_SCHEMA).
const CONVERSATION_OUTBOX = `
CREATE TABLE IF NOT EXISTS conversation_outbox (
 conversation_id text NOT NULL, item_id text NOT NULL, position integer NOT NULL,
 payload_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(conversation_id, item_id)
);
CREATE INDEX IF NOT EXISTS conversation_outbox_order ON conversation_outbox(conversation_id, position);
`

/**
 * Migration 15 — histórico do contexto entregue ao agente (`context_blob` +
 * `context_turn`), espelha a 13 do SQLite. Sem gatilho de change feed: o
 * conteúdo só sai por IPC do PC, lido sob demanda. `blocks_json` é jsonb para a
 * poda de órfãos achar as referências com `jsonb_array_elements`.
 */
const CONTEXT_HISTORY = `
CREATE TABLE IF NOT EXISTS context_blob (
  hash text PRIMARY KEY,
  gz bytea NOT NULL,
  bytes integer NOT NULL
);
CREATE TABLE IF NOT EXISTS context_turn (
  conv_id text NOT NULL,
  turn_id text NOT NULL,
  pc text NOT NULL,
  started_at bigint NOT NULL,
  model text NOT NULL,
  provider text NOT NULL,
  request text NOT NULL,
  complete boolean NOT NULL DEFAULT false,
  usage_json jsonb,
  blocks_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  memories_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  secrets_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(conv_id, turn_id)
);
CREATE INDEX IF NOT EXISTS context_turn_conv_started ON context_turn(conv_id, started_at DESC);
`

/**
 * Migration 16 — os modelos que responderam em cada turno (`models_json`),
 * espelha a 14 do SQLite. Separada da 15 porque o checksum de migração aplicada
 * é conferido na abertura.
 */
const CONTEXT_TURN_MODELS = `
ALTER TABLE context_turn ADD COLUMN IF NOT EXISTS models_json jsonb NOT NULL DEFAULT '[]'::jsonb;
`

/**
 * Migration 17 — registro dos prompts de handoff (`handoff_envios`) e das
 * etapas de cada um (`handoff_entregas`), espelha a 15 do SQLite. Sem gatilho
 * de change feed (molde `task_board_links`): o registro é lido sob demanda e o
 * aviso à tela sai do processo que escreveu. Texto livre passa por
 * encodePostgresText, como o quadro.
 *
 * `board_item_id` sem FK: o cartão pode expirar e a entrega fica. O
 * UNIQUE(envio_id, etapa_id) já indexa `envio_id` (coluna líder).
 */
/**
 * Migration 18 — tempo de execução de cada turno (`conversation_turn_time`),
 * espelha a 18 do SQLite: um registro por `result`, para a soma da conversa
 * sobreviver a reinícios. Sem change feed: é lido sob demanda pelo histórico.
 */
/**
 * Migration 19 — trava de versão, sem mudar tabela nenhuma (decisão do Erick, 02/12/2026).
 * Versões diferentes gravando no mesmo banco, cada uma com suas regras, desfaziam o trabalho uma da
 * outra (ex.: memórias aposentadas que voltavam). Todo app recusa banco com migration mais nova
 * que a dele (`SCHEMA_TOO_NEW`, abaixo), inclusive as versões já instaladas: subir o número é a
 * trava. Para travar de novo numa mudança de regra futura, crie a próxima com o mesmo molde.
 * Combinar o número com o Matheus antes: duas migrations 19 diferentes recusam uma à outra.
 */
export const TRAVA_VERSAO_ANTIGA = `
COMMENT ON TABLE schema_migrations IS 'Desde a 19: versões anteriores do Agent Code não abrem este banco.';
`

const TURN_TIME = `
CREATE TABLE IF NOT EXISTS conversation_turn_time (
  id text PRIMARY KEY,
  conv_id text NOT NULL,
  turn_id text,
  duration_ms bigint NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS conversation_turn_time_conv ON conversation_turn_time(conv_id, created_at);
`

const HANDOFF_TRACKING = `
CREATE TABLE IF NOT EXISTS handoff_envios (
  id text PRIMARY KEY,
  plan_slug text NOT NULL,
  plan_titulo text NOT NULL,
  project_id text NOT NULL,
  project_cwd text NOT NULL,
  conversation_id text NOT NULL,
  conversation_title text NOT NULL,
  arquivo text NOT NULL,
  ordem integer NOT NULL,
  lote_id text NOT NULL,
  conteudo text NOT NULL,
  conteudo_hash text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'na_fila', 'enviado', 'em_execucao', 'aguardando_voce', 'parada', 'falhou', 'incompleta', 'concluida'
  )),
  motivo text,
  estimativa_total integer,
  prazo_total integer,
  atrasado boolean NOT NULL DEFAULT false,
  tempo_ativo_ms bigint NOT NULL DEFAULT 0,
  retrabalho_ms bigint NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  enviado_em timestamptz,
  iniciado_em timestamptz,
  concluido_em timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS handoff_envios_conversation ON handoff_envios(conversation_id);
CREATE INDEX IF NOT EXISTS handoff_envios_project ON handoff_envios(project_id);
CREATE INDEX IF NOT EXISTS handoff_envios_status ON handoff_envios(status);
CREATE TABLE IF NOT EXISTS handoff_entregas (
  id text PRIMARY KEY,
  envio_id text NOT NULL REFERENCES handoff_envios(id) ON DELETE CASCADE,
  etapa_id text NOT NULL,
  etapa_titulo text NOT NULL,
  ordem integer NOT NULL,
  estimativa_plano integer,
  estimativa_agente integer,
  estimativa_agente_motivo text,
  estimativa_agente_em timestamptz,
  status text NOT NULL CHECK (status IN ('pendente', 'em_andamento', 'concluida', 'incompleta')),
  atrasada boolean NOT NULL DEFAULT false,
  motivo text,
  board_item_id text,
  auditada boolean,
  corrigido_por text CHECK (corrigido_por IS NULL OR corrigido_por = 'usuario'),
  corrigido_em timestamptz,
  iniciada_em timestamptz,
  concluida_em timestamptz,
  tempo_ativo_ms bigint NOT NULL DEFAULT 0,
  tempo_corrido_ms bigint,
  retrabalho_ms bigint NOT NULL DEFAULT 0,
  aviso_80_em timestamptz,
  aviso_100_em timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (envio_id, etapa_id)
);
`

export const POSTGRES_MIGRATIONS: readonly PostgresMigration[] = [
  migration(1, 'postgres-base-schema', BASE_SCHEMA),
  migration(2, 'postgres-change-feed', CHANGE_FEED),
  migration(3, 'postgres-device-state-feed', DEVICE_STATE_CHANGE_FEED),
  migration(4, 'postgres-task-ledger', TASK_LEDGER),
  migration(5, 'postgres-memory-service', MEMORY_SERVICE),
  migration(6, 'postgres-task-project-identity', TASK_PROJECT_IDENTITY),
  migration(7, 'postgres-board-items', BOARD_ITEMS),
  migration(8, 'postgres-board-item-events', BOARD_ITEM_EVENTS),
  migration(9, 'postgres-board-item-events-actor-user', BOARD_ITEM_EVENTS_ACTOR_USER),
  migration(10, 'postgres-task-board-links', TASK_BOARD_LINKS),
  migration(11, 'postgres-token-usage', TOKEN_USAGE),
  migration(12, 'postgres-agent-input-queue', AGENT_INPUT_QUEUE),
  migration(13, 'postgres-conversation-outbox', CONVERSATION_OUTBOX),
  migration(14, 'postgres-board-item-events-justified-system', BOARD_ITEM_EVENTS_JUSTIFIED_SYSTEM),
  migration(15, 'postgres-context-history', CONTEXT_HISTORY),
  migration(16, 'postgres-context-turn-models', CONTEXT_TURN_MODELS),
  migration(17, 'postgres-handoff-tracking', HANDOFF_TRACKING),
  migration(18, 'postgres-turn-time', TURN_TIME)
  // 19 (TRAVA_VERSAO_ANTIGA) fora da lista desde 02/12 à tarde: o oficial 0.1.219 do Matheus saiu sem ela e a
  // Homol 0.1.220 trancaria o oficial no banco da nuvem. Volta quando as duas versões saírem juntas.
]

const MIGRATION_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  name text NOT NULL,
  checksum text NOT NULL,
  app_version text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  applied_by uuid NOT NULL
)`

/** Mesmo teto do provisionamento: corta a ESPERA pelo lock, não trabalho real
 *  (as migrations criam tabelas vazias e índices sobre elas). */
const MIGRATION_STATEMENT_TIMEOUT_MS = 30_000

export async function applyPostgresMigrations(
  client: PoolClient,
  installationId: string,
  appVersion: string
): Promise<void> {
  await client.query('BEGIN')
  try {
    // `SET LOCAL`: vale só dentro desta transação e some no COMMIT/ROLLBACK, então
    // o pool de dados (onde uma importação pode levar minutos) não é afetado. O
    // teto existe pelo lock abaixo — sem ele, uma migração já em andamento noutra
    // máquina segura a abertura do app indefinidamente.
    await client.query(`SET LOCAL statement_timeout = ${MIGRATION_STATEMENT_TIMEOUT_MS}`)
    // Idem para o lock_timeout da sessão do pool, mais curto que este teto.
    await client.query(`SET LOCAL lock_timeout = ${MIGRATION_STATEMENT_TIMEOUT_MS}`)
    await client.query('SELECT pg_advisory_xact_lock($1)', [7_420_260_829])
    await client.query(MIGRATION_TABLE)
    const existing = await client.query<{ version: number; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations ORDER BY version'
    )
    const newest = Math.max(0, ...existing.rows.map((row) => Number(row.version)))
    const supported = POSTGRES_MIGRATIONS.at(-1)?.version ?? 0
    if (newest > supported) {
      throw new StorageError('SCHEMA_TOO_NEW', 'O schema PostgreSQL foi criado por uma versão mais nova do Agent Code.')
    }
    for (const row of existing.rows) {
      const known = POSTGRES_MIGRATIONS.find((entry) => entry.version === Number(row.version))
      if (!known || known.checksum !== row.checksum) {
        throw new StorageError('SCHEMA_CHECKSUM_MISMATCH', `Checksum divergente na migration PostgreSQL ${row.version}.`)
      }
    }
    const applied = new Set(existing.rows.map((row) => Number(row.version)))
    for (const entry of POSTGRES_MIGRATIONS) {
      if (applied.has(entry.version)) continue
      await client.query(entry.sql)
      await client.query(
        `INSERT INTO schema_migrations(version, name, checksum, app_version, applied_by)
         VALUES($1, $2, $3, $4, $5)`,
        [entry.version, entry.name, entry.checksum, appVersion, installationId]
      )
    }
    await client.query('COMMIT')
  } catch (cause) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw cause
  }
}
