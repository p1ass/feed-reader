ALTER TABLE entries ADD COLUMN enrich_error TEXT;

CREATE TABLE entry_embeddings (
  entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  dims INTEGER NOT NULL,
  vec BLOB NOT NULL
);
