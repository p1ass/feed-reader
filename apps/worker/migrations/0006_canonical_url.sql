ALTER TABLE feeds ADD COLUMN is_aggregator INTEGER NOT NULL DEFAULT 0 CHECK (is_aggregator IN (0, 1));
UPDATE feeds SET is_aggregator = 1 WHERE url = 'https://zenn.dev/feed';

ALTER TABLE entries ADD COLUMN canonical_url TEXT;
ALTER TABLE entries ADD COLUMN canonical_version INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX entries_canonical_url ON entries(canonical_url) WHERE canonical_url IS NOT NULL;
CREATE INDEX entries_canonical_version ON entries(canonical_version);
