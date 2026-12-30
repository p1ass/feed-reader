CREATE TABLE entry_figures (
  id TEXT PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  webp BLOB NOT NULL
);
CREATE INDEX entry_figures_entry ON entry_figures (entry_id);
