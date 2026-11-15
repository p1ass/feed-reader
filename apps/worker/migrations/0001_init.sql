CREATE TABLE folders (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  position INTEGER NOT NULL
);

CREATE TABLE feeds (
  id INTEGER PRIMARY KEY,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  site_url TEXT,
  etag TEXT,
  last_modified TEXT,
  next_fetch_at INTEGER NOT NULL DEFAULT 0,
  interval_sec INTEGER NOT NULL DEFAULT 3600,
  error_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_fetch_status TEXT CHECK (last_fetch_status IN ('ok', 'not-modified', 'http-error', 'network-error', 'parse-error', 'robots-disallowed')),
  last_fetched_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX feeds_next_fetch_at ON feeds(next_fetch_at);

CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  guid TEXT NOT NULL,
  url TEXT,
  title TEXT,
  author TEXT,
  published_at INTEGER,
  content_html TEXT,
  fulltext_html TEXT,
  lang TEXT,
  title_ja TEXT,
  content_ja_html TEXT,
  enrich_state TEXT NOT NULL DEFAULT 'pending' CHECK (enrich_state IN ('pending', 'leased', 'done', 'failed')),
  enrich_attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  enriched_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (feed_id, guid)
);

CREATE INDEX entries_feed_published ON entries(feed_id, published_at DESC);
CREATE INDEX entries_enrich ON entries(enrich_state, lease_until);

CREATE TABLE entry_states (
  entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  read_at INTEGER,
  starred_at INTEGER
);

CREATE TABLE read_events (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('open', 'dwell_ms', 'click', 'like', 'dislike')),
  value INTEGER,
  at INTEGER NOT NULL
);

CREATE INDEX read_events_entry ON read_events(entry_id, at);

CREATE VIRTUAL TABLE entries_fts USING fts5(title, body, tokenize = 'trigram');

CREATE TRIGGER entries_fts_insert AFTER INSERT ON entries BEGIN
  INSERT INTO entries_fts(rowid, title, body)
  VALUES (new.id, coalesce(new.title_ja, new.title, ''), coalesce(new.content_ja_html, new.fulltext_html, new.content_html, ''));
END;

CREATE TRIGGER entries_fts_update AFTER UPDATE OF title, title_ja, content_html, fulltext_html, content_ja_html ON entries BEGIN
  DELETE FROM entries_fts WHERE rowid = old.id;
  INSERT INTO entries_fts(rowid, title, body)
  VALUES (new.id, coalesce(new.title_ja, new.title, ''), coalesce(new.content_ja_html, new.fulltext_html, new.content_html, ''));
END;

CREATE TRIGGER entries_fts_delete AFTER DELETE ON entries BEGIN
  DELETE FROM entries_fts WHERE rowid = old.id;
END;
