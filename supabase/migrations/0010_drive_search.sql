-- ════════════════════════════════════════════════════════════════════
-- Executive OS — Google Drive → Documents, with search by meaning
--
-- Builds on the documents / document_chunks tables from 0002.
-- See docs/INTEGRATIONS.md §6.2.
-- ════════════════════════════════════════════════════════════════════

-- Per-connector settings, e.g. {"folderId": "...", "folderName": "..."}.
alter table public.sync_state
  add column if not exists config jsonb not null default '{}';

alter table public.documents
  add column if not exists source_modified_at timestamptz,
  -- Which model produced the chunk embeddings; null = not embedded yet.
  add column if not exists embedding_model text,
  -- Why the file's text could not be read; the file is still findable by title.
  add column if not exists index_note text;

-- One document per Drive file per user, so overlapping syncs cannot duplicate.
create unique index if not exists idx_documents_user_drive_file
  on public.documents (user_id, drive_file_id);

-- An ivfflat index built on an empty table has meaningless clusters and misses
-- most matches. HNSW stays accurate as rows arrive.
drop index if exists public.idx_document_chunks_embedding;
create index if not exists idx_document_chunks_embedding_hnsw
  on public.document_chunks using hnsw (embedding vector_cosine_ops);

create index if not exists idx_document_chunks_fts
  on public.document_chunks using gin (to_tsvector('english', content));

-- ── Save one Drive file atomically ──────────────────────────────────
-- Document, chunks and external link change together or not at all.
create or replace function public.save_drive_document(
  p_user_id     uuid,
  p_file        jsonb,   -- id, title, mime_type, web_url, modified_at, content, note
  p_chunks      jsonb,   -- [{content, embedding|null}]
  p_model       text     -- null when embeddings were not created
)
returns uuid
language plpgsql
as $$
declare v_doc uuid;
begin
  insert into public.documents as d (
    user_id, title, source, mime_type, drive_file_id, web_url, content,
    source_modified_at, embedding_model, index_note
  ) values (
    p_user_id, p_file->>'title', 'gdrive', p_file->>'mime_type',
    p_file->>'id', p_file->>'web_url', p_file->>'content',
    (p_file->>'modified_at')::timestamptz, p_model, p_file->>'note'
  )
  on conflict (user_id, drive_file_id) do update set
    title              = excluded.title,
    mime_type          = excluded.mime_type,
    web_url            = excluded.web_url,
    content            = excluded.content,
    source_modified_at = excluded.source_modified_at,
    embedding_model    = excluded.embedding_model,
    index_note         = excluded.index_note
  returning d.id into v_doc;

  delete from public.document_chunks where document_id = v_doc;

  insert into public.document_chunks
    (user_id, document_id, chunk_index, content, embedding)
  select p_user_id, v_doc, (c.ord - 1)::int, c.item->>'content',
         (c.item->>'embedding')::vector
  from jsonb_array_elements(p_chunks) with ordinality as c(item, ord);

  insert into public.external_links
    (user_id, provider, source, external_id, entity_table, entity_id)
  values (p_user_id, 'google', 'gdrive', p_file->>'id', 'documents', v_doc)
  on conflict (user_id, source, external_id)
    do update set entity_id = excluded.entity_id, synced_at = now();

  return v_doc;
end $$;

-- ── Remove files that left the synced folder ────────────────────────
create or replace function public.remove_drive_documents(
  p_user_id uuid,
  p_file_ids text[]
)
returns int
language plpgsql
as $$
declare v_count int;
begin
  delete from public.external_links
   where user_id = p_user_id and source = 'gdrive'
     and external_id = any (p_file_ids);
  delete from public.documents
   where user_id = p_user_id and source = 'gdrive'
     and drive_file_id = any (p_file_ids);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Only background sync may call these.
revoke all on function public.save_drive_document(uuid, jsonb, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.remove_drive_documents(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.save_drive_document(uuid, jsonb, jsonb, text)
  to service_role;
grant execute on function public.remove_drive_documents(uuid, text[])
  to service_role;

-- ── Search: best passage per document ───────────────────────────────
-- Both run as the caller, so row-level security limits them to own rows.
create or replace function public.search_documents_by_meaning(
  query_embedding vector(1536),
  query_model     text,
  match_count     int default 10
)
returns table (
  document_id uuid, title text, web_url text, source text, mime_type text,
  source_modified_at timestamptz, snippet text, score float
)
language sql stable
as $$
  with nearest as (
    select dc.document_id, dc.content,
           dc.embedding <=> query_embedding as distance
    from public.document_chunks dc
    where dc.user_id = auth.uid() and dc.embedding is not null
    order by dc.embedding <=> query_embedding
    limit greatest(match_count, 1) * 5
  ), best as (
    select distinct on (n.document_id) n.*
    from nearest n order by n.document_id, n.distance
  )
  select d.id, d.title, d.web_url, d.source, d.mime_type,
         d.source_modified_at, b.content, 1 - b.distance
  from best b join public.documents d on d.id = b.document_id
  where d.embedding_model = query_model
  order by b.distance
  limit match_count;
$$;

create or replace function public.search_documents_by_words(
  query_text  text,
  match_count int default 10
)
returns table (
  document_id uuid, title text, web_url text, source text, mime_type text,
  source_modified_at timestamptz, snippet text, score float
)
language sql stable
as $$
  with q as (select websearch_to_tsquery('english', query_text) as tsq),
  best as (
    select distinct on (dc.document_id) dc.document_id, dc.content,
           ts_rank(to_tsvector('english', dc.content), q.tsq)::float as score
    from public.document_chunks dc, q
    where dc.user_id = auth.uid()
      and to_tsvector('english', dc.content) @@ q.tsq
    order by dc.document_id, score desc
  )
  select d.id, d.title, d.web_url, d.source, d.mime_type,
         d.source_modified_at, b.content, b.score
  from best b join public.documents d on d.id = b.document_id
  order by b.score desc
  limit match_count;
$$;
