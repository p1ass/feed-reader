ALTER TABLE feeds ADD COLUMN last_success_at INTEGER;

UPDATE feeds SET last_success_at = last_fetched_at
WHERE last_fetch_status IN ('ok', 'not-modified');

CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value
);
