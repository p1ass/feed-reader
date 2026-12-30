-- 公開日を記事のページから抽出するため、公開日のない加工済みの記事を未処理に戻す
UPDATE entries SET enrich_state = 'pending', enrich_attempts = 0, lease_until = NULL, enriched_at = NULL
WHERE published_at IS NULL AND enrich_state = 'done'
  AND feed_id IN (SELECT id FROM feeds WHERE source IN ('page', 'rendered-page'));
