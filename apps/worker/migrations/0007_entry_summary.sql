ALTER TABLE entries ADD COLUMN summary TEXT;

UPDATE entries
SET enrich_state = 'pending', enrich_attempts = 0, lease_until = NULL, enriched_at = NULL
WHERE enrich_state = 'done'
  AND coalesce(published_at, created_at) >= (unixepoch() - 7 * 86400) * 1000;
