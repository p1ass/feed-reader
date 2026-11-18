# 設計

Feedly から移行する個人用のフィードリーダー。常時稼働する部分を Cloudflare に置き、翻訳と埋め込みは GitHub Actions の runner で実行する。従量課金の API は使わず、どれも無料枠か定額の範囲に収める。

## 構成

| コンポーネント | 配置先 | 役割 |
| --- | --- | --- |
| `apps/worker` | Cloudflare Workers (Paid、既存アカウント) | cron でフィードを巡回して D1 に保存する。API と UI の静的ファイルを配信する |
| `apps/web` | Worker の static assets | Inoreader 風の 3 ペイン UI。検索クエリの埋め込みは transformers.js でブラウザ内で計算する |
| `apps/enricher` | GitHub Actions (ubuntu-24.04-arm) | Worker から未処理の記事をリースし、全文抽出・翻訳 (plamo-3-translate-0.8b Q4_0、llama.cpp) ・埋め込みの生成をして結果を返す |
| `packages/shared` | | Worker と enricher と web が共有する型とスキーマ |

D1 が唯一の正。埋め込みも D1 に置く。認証は Cloudflare Access で、enricher は service token を使う。

## 購読の管理

購読しているフィードとフォルダは D1 の `feeds` と `folders` が正で、UI から追加・購読解除・フォルダの移動・フォルダ名の変更をする。`data/feedly.opml` は Feedly から移行したときに一度だけ使ったインポート元で、現在の購読とは同期しない。

追加はサイトの URL かフィードの URL を受け取る。Worker は巡回と同じ User-Agent と robots.txt の判定で取得し、本文がフィードならそれを使う。HTML なら `<link rel="alternate">` のうち RSS と Atom を探し、1 件ならフィードとして解析できるか検証し、複数ならユーザーに選択させる。見つからなければ `/feed`、`/rss`、`/atom.xml`、`/index.xml`、`/feed.xml` を順に試す。結果は `feed | candidates | not-found | blocked-by-robots | fetch-error | invalid-url` の判別共用体で返す。購読するときは巡回の `fetchFeed` で一度取得し、フィードとして解析できたときだけ行を作成し、巡回と同じ `saveOutcome` で記事と次回の取得時刻を保存する。URL が同じフィードは `feeds.url` の UNIQUE 制約で拒否し、既存のフィードを返す。

購読解除は `feeds` の行を削除する。記事、既読と保存といいね、閲覧イベント、埋め込み、アイコンは外部キーの `ON DELETE CASCADE` で、全文検索の行はトリガーで一緒に削除される。フォルダは空になっても残し、空のフォルダだけ削除できる。

## 記事の加工

enricher は常駐しない。Actions の schedule で 2 時間おきに起動し、リースできる記事がなくなったら終了する。反映は遅れてもよいので、Worker から起動はしない。最初に未処理の件数だけを問い合わせ、0 件ならモデルを準備せずに終了する。翻訳前の英語記事は原文のまま一覧に表示し、翻訳が届いたら差し替える。

2026-11-15 に runner (Neoverse-N2、2 vCPU) で計測した値は、Q4_0 で生成 37 tok/s、実際の段落翻訳で 29 tok/s。直近 30 日の英語記事は 1 日 1.7 件なので、翻訳は 1 日数分で済む。

加工の状態は `entries.enrich_state` の状態機械で表す。

```
pending --lease--> leased --complete--> done
                     |  \--fail(attempts<5)--> pending
                     |   \--fail(attempts>=5)--> failed
                     \--lease_until 超過--> pending と同じ扱い
```

`lease` は `enrich_state='pending'` か、`leased` で `lease_until` を過ぎたものを取得する。`complete` は記事 ID ごとの上書きなので、同じ結果を二度送信しても状態は変わらない。

## 巡回

- cron は 5 分おき。`feeds.next_fetch_at` を過ぎたフィードだけ取得する。
- 同じホストへは同時に 1 本。ホストをまたいでは並列にする。
- `ETag` と `Last-Modified` で条件付き GET をする。`Retry-After` と失敗回数に応じたバックオフに従う。
- 間隔は直近の公開ペースから 15 分から 6 時間の範囲で決定する。
- User-Agent でクローラーを明示し、robots.txt を遵守する。

## データ

```
folders(id, name UNIQUE, position)
feeds(id, folder_id, url UNIQUE, title, site_url,
      etag, last_modified, next_fetch_at, interval_sec, error_count, last_error, created_at)
entries(id, feed_id, guid, url, title, author, published_at,
        content_html,        -- フィードに含まれていた本文か要約
        fulltext_html,       -- 元記事から抽出した本文
        lang, title_ja, content_ja_html,
        enrich_state, enrich_attempts, lease_until, enriched_at, created_at,
        UNIQUE(feed_id, guid))
entry_states(entry_id PRIMARY KEY, read_at, starred_at, liked_at)
read_events(id, entry_id, kind, value, at)   -- open / dwell_ms / click / like / dislike
entries_fts(title, body)                      -- FTS5 trigram
```

表示する本文は `content_ja_html ?? fulltext_html ?? content_html` の優先順で選択する。

将来の推薦に使うため、記事への評価を 2 つの独立したフラグで記録する。`starred_at` は画面では「保存」と呼び、あとで読みたい記事に付ける。`liked_at` は「いいね」で、再読の必要はないが良かった記事に付ける。どちらも解除すると NULL に戻る。付いているフラグをもう一度付けても、最初に付けた時刻は変わらない。いいねと取り消しは状態が変わったときだけ `read_events` に `kind = 'like'` で記録し、`value` を 1 (いいね) か 0 (取り消し) にする。推薦は現在のフラグと、この履歴、`open`・`dwell_ms`・`click` を組み合わせて使う。

## 検索

全文を日本語に統一してから埋め込むので、日本語の小型の埋め込みモデルで十分である。モデルは hotchpotch/bekko-embedding-v1-a8m を 256 次元に切り詰めて使う。記事は enricher で、クエリはブラウザで、同じ ONNX ファイルを transformers.js で実行する。しきい値 `sem_min` は 0.35 から始める。キーワード検索 (FTS5 trigram、3 文字未満の語は LIKE) とベクトル検索を RRF (k=60) で統合する。

ベクトル検索は Vectorize を使わず、Worker が entry_embeddings を全件読み込んで内積を計算する。ベクトルは正規化済みなので内積がコサイン類似度になる。D1 は BLOB を数値の配列で返して遅いので、`hex(vec)` で受け取って復号する。ローカルの wrangler dev で 3 万件に増やしたコピーを計測すると、ハイブリッド検索の応答は 290〜610ms だった。1 秒に近づいたら Vectorize か Worker 内のキャッシュを検討する。

検索はキーワードの結果を先に表示し、ブラウザでモデルを読み込み終えたらハイブリッドの結果に差し替える。モデル (約 130MB) は検索欄を開いたときに Web Worker で読み込み、ブラウザのキャッシュに保存する。類似記事はその記事自身のベクトルで上位 5 件を表示し、類似度 0.95 以上は「同じ話題」として別枠で表示する。

## 実装の順序

1. OPML のインポートと巡回、D1 のスキーマ
2. 3 ペイン UI、既読と保存
3. enricher の全文抽出と翻訳
4. 埋め込みと検索、類似記事
