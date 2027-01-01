-- 公開から 7 日を過ぎた記事にも要約を生成するため、最近 7 日に届いた要約のない記事を未処理に戻す
UPDATE entries SET enrich_state = 'pending', enrich_attempts = 0, lease_until = NULL, enriched_at = NULL
WHERE summary IS NULL AND enrich_state = 'done'
  AND created_at >= (unixepoch() - 7 * 86400) * 1000;
