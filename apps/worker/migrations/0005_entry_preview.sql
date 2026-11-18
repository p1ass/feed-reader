ALTER TABLE entries ADD COLUMN excerpt TEXT;
ALTER TABLE entries ADD COLUMN thumbnail_url TEXT;
ALTER TABLE entries ADD COLUMN preview_version INTEGER NOT NULL DEFAULT 0;

CREATE INDEX entries_preview_version ON entries(preview_version);
