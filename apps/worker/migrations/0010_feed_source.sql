ALTER TABLE feeds ADD COLUMN source TEXT NOT NULL DEFAULT 'feed' CHECK (source IN ('feed', 'page', 'rendered-page'));
