CREATE TABLE feed_icons (
  feed_id INTEGER PRIMARY KEY REFERENCES feeds(id) ON DELETE CASCADE,
  content_type TEXT,
  bytes BLOB,
  fetched_at INTEGER NOT NULL,
  failed INTEGER NOT NULL CHECK (failed IN (0, 1))
);
