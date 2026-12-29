/**
 * O payload enxuto de `ConversationQuery.digest`, montado DENTRO do PostgreSQL: a conversa
 * inteira (megabytes de saída de ferramenta) nunca chega ao processo principal, que travava
 * a janela interpretando tudo a cada envio só para ler título e pedidos.
 *
 * `jsonb_to_record` abre o payload uma vez só; um `payload->'x'` por campo o
 * descomprimiria de novo a cada campo.
 */
export const CONVERSATION_DIGEST_SQL = `(
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'title', p.title, 'mode', p.mode, 'updatedAt', p."updatedAt", 'deletedAt', p."deletedAt",
    'messages', COALESCE((
      SELECT jsonb_agg(
        CASE WHEN m.kind = 'tool-use' THEN jsonb_build_object(
          'kind', m.kind, 'name', m.name, 'parentToolUseId', m."parentToolUseId",
          'input', jsonb_build_object('file_path', m.input->'file_path', 'notebook_path', m.input->'notebook_path'))
        ELSE jsonb_build_object(
          'kind', m.kind, 'text', m.text, 'ts', m.ts, 'answer', m.answer, 'final', m.final,
          'canceled', m.canceled, 'injected', m.injected)
        END ORDER BY e.ord)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.messages) = 'array' THEN p.messages ELSE '[]'::jsonb END)
           WITH ORDINALITY AS e(value, ord)
      CROSS JOIN LATERAL jsonb_to_record(CASE WHEN jsonb_typeof(e.value) = 'object' THEN e.value ELSE '{}'::jsonb END)
           AS m(kind text, name jsonb, "parentToolUseId" jsonb, input jsonb, text jsonb, ts jsonb,
                answer jsonb, final jsonb, canceled jsonb, injected jsonb)
      WHERE m.kind IN ('user', 'assistant-text')
         OR (m.kind = 'tool-use' AND (m.input ? 'file_path' OR m.input ? 'notebook_path'))
    ), '[]'::jsonb)))
  FROM jsonb_to_record(c.payload)
       AS p(id jsonb, title jsonb, mode jsonb, "updatedAt" jsonb, "deletedAt" jsonb, messages jsonb)
)`
