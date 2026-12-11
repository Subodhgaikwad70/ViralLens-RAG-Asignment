import type { PGlite } from '@electric-sql/pglite';

const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  status text NOT NULL CHECK (status IN ('processing', 'ready', 'failed')),
  error text,
  summary text,
  page_count integer,
  current_version integer NOT NULL DEFAULT 0,
  byte_size integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL,
  storage_path text NOT NULL,
  byte_size integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version)
);

CREATE TABLE IF NOT EXISTS chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL,
  filename text NOT NULL,
  content text NOT NULL,
  page_start integer NOT NULL,
  page_end integer NOT NULL,
  chunk_index integer NOT NULL,
  embedding vector(1536) NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', filename || ' ' || content)) STORED
);

CREATE INDEX IF NOT EXISTS chunks_scope_idx ON chunks (user_id, document_id, version);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  document_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  refused boolean NOT NULL DEFAULT false,
  confidence text NOT NULL DEFAULT 'none',
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS documents_user_idx ON documents (user_id, updated_at DESC);
`;

export async function migrate(db: PGlite): Promise<void> {
  await db.exec(SCHEMA);
  try {
    await db.exec(
      'CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw ON chunks USING hnsw (embedding vector_cosine_ops)',
    );
  } catch {
    console.warn('Vector index was not created. Search still works; it scans the library.');
  }
}

export async function recoverInterrupted(db: PGlite): Promise<void> {
  await db.exec(`
    DELETE FROM chunks
    WHERE document_id IN (SELECT id FROM documents WHERE status = 'processing')
      AND version > (
        SELECT d.current_version FROM documents d WHERE d.id = chunks.document_id
      );

    DELETE FROM document_versions
    WHERE document_id IN (SELECT id FROM documents WHERE status = 'processing')
      AND version > (
        SELECT d.current_version FROM documents d WHERE d.id = document_versions.document_id
      );

    UPDATE documents
    SET
      status = CASE WHEN current_version > 0 THEN 'ready' ELSE 'failed' END,
      error = CASE
        WHEN current_version > 0 THEN 'The new version did not finish processing. The previous version is still active.'
        ELSE 'Processing was interrupted. Upload the file again.'
      END,
      updated_at = now()
    WHERE status = 'processing';
  `);
}
