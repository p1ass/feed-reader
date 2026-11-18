# 設計

Feedly から移行する個人用のフィードリーダー。常時稼働する部分を Cloudflare に置き、翻訳と埋め込みは GitHub Actions の runner で実行する。従量課金の API は使わず、どれも無料枠か定額の範囲に収める。

## 構成

| コンポーネント | 配置先 | 役割 |
| --- | --- | --- |
| `apps/worker` | Cloudflare Workers (Paid、既存アカウント) | cron でフィードを巡回して D1 に保存する。API と UI の静的ファイルを配信する |
| `apps/web` | Worker の static assets | 一覧とダイジェストの 2 モードを持つ UI。検索クエリの埋め込みは transformers.js でブラウザ内で計算する |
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
        excerpt, thumbnail_url, preview_version,  -- 表示する本文から導出した一覧用の値
        enrich_state, enrich_attempts, lease_until, enriched_at, created_at,
        UNIQUE(feed_id, guid))
entry_states(entry_id PRIMARY KEY, read_at, starred_at, liked_at)
read_events(id, entry_id, kind, value, at)   -- open / dwell_ms / click / like / dislike
entries_fts(title, body)                      -- FTS5 trigram
```

表示する本文は `content_ja_html ?? fulltext_html ?? content_html` の優先順で選択する。

将来の推薦に使うため、記事への評価を 2 つの独立したフラグで記録する。`starred_at` は画面では「保存」と呼び、あとで読みたい記事に付ける。`liked_at` は「いいね」で、再読の必要はないが良かった記事に付ける。どちらも解除すると NULL に戻る。付いているフラグをもう一度付けても、最初に付けた時刻は変わらない。いいねと取り消しは状態が変わったときだけ `read_events` に `kind = 'like'` で記録し、`value` を 1 (いいね) か 0 (取り消し) にする。推薦は現在のフラグと、この履歴、`open`・`dwell_ms`・`click` を組み合わせて使う。

## 抜粋とサムネイル

一覧とデッキは記事ごとに抜粋とサムネイルを表示する。本文全体を一覧の応答に含めると転送量が増えるので、`entries.excerpt` と `entries.thumbnail_url` に導出済みの値を保存し、`EntrySummary` で返す。導出元は表示する本文 (`content_ja_html ?? fulltext_html ?? content_html`) である。

- 抜粋はタグを除去して空白を詰めたテキストの先頭 160 文字で、切断したときだけ末尾に `…` を付与する。
- サムネイルは本文の最初の `<img>` のうち、記事の URL を基準に絶対 URL へ変換できる http(s) の画像とする。追跡用の画像 (`packages/shared/src/tracking.ts`) に加えて、幅か高さの属性が 100 未満の画像と、Gravatar などアバターの配信元の画像を除外する。後者の 2 条件はサムネイルだけの規則で、本文の表示には影響しない。

巡回は新しい記事の保存時に、enricher の完了報告は訳文と全文の保存時に、同じ関数で導出する。翻訳や全文を持つ記事はフィードの本文が更新されても抜粋を上書きしない。

`preview_version` は導出規則の版を表す。既存の記事は cron の末尾で `preview_version` が現行より古い行を新しい順に 500 件ずつ導出する。HTML の解析は SQL では書けないので migration にはせず、認証の経路を増やさないために専用のエンドポイントも設けない。書き込みは `preview_version < 現行` を条件にするので、読み込みの後に巡回や enricher が保存した値を上書きせず、中断しても次の実行で続きから収束する。導出規則を変更したら版を上げれば全件を再計算する。ローカルの 3,889 件は 8 回で完了し、1 回あたり 77〜236ms だった。本番では 5 分おきの cron で約 40 分かかる見込みで、完了前の記事は抜粋なしで表示する。

## 読書モード

メイン領域は 2 つのモードを持ち、サイドバーで選択したビュー (すべて、フォルダ、フィード、保存済み、いいね) が両方の範囲になる。モードは URL の `?mode=edition` で表す。指定のないビューの URL は一覧で開き、履歴を戻ったときに別のモードへ変わらないようにする。トップの URL だけ `localStorage` に記憶した最後のモードで開く。

### 一覧

全幅の 1 行 1 記事のリストを日付で区切る。記事は一覧の上に重ねたシートで開く。一覧はシートの下にマウントしたままにするので、閉じるとスクロール位置が変わらず、開いていた行へフォーカスを戻す。シートは広い画面ではメイン領域の約 60% の幅で右から重なり、狭い画面では全画面になる。シートを開くときに履歴を 1 件積み、閉じるときは履歴を戻す。

`j` と `k` はフォーカスだけを移動し、`o` か `Enter` で開く。シートの中の `j` と `k` は前後の記事へ移動する。

### ダイジェスト

現在のビューの未読を新しい順に 15、30、50 件取り出し、1 回分のセッションとする。読み終える区切りを作ることが目的なので、進捗バーと終了画面を持つ。セッションは端末内の作業状態なので D1 に置かず、ビューごとに `sessionStorage` へ保存する。記事の一覧、判断の記録、既読にしたページの記事、表示中のページを持ち、再読み込みしても続きから再開する。

表示はデッキと一面を切り替えられ、進捗は共有する。

- デッキは 1 枚ずつ判断する。スキップは既読、保存といいねはそれぞれのフラグと既読を付ける。判断の記録には変更前の値を持ち、取り消すと判断で変更した項目だけを戻す。判断と取り消しが Worker で逆転しないよう、状態の更新は直列に送信する。
- 一面は 1 画面を 1 ページとして、広い画面では 1 + 3 + 8 件、狭い画面では 1 + 2 + 6 件を載せる。次へ進むと表示中のページを既読にする。トピック名の見出しは、試作で命名の品質が十分でなかったので採用していない。

### 一面の編成

`POST /api/edition` は `{ ids, size, headlines }` を受け取り、`ids` のうち未読の先頭 `size` 件を編成して配置順に返す。先頭が主記事、`headlines` 件目までが見出しの枠である。

関心のスコアは記事の埋め込みと関心のシグナルの類似度から求める。シグナルは埋め込みを持つ記事のうち、いいね (重み 1.0)、保存 (0.85)、2 回以上開いたか合計 3 秒以上読んだ記事 (0.7) で、新しい順に最大 500 件を使う。記事ごとに `重み × コサイン類似度` の最大値を取り、ページの中で 0〜1 に正規化する。

シグナルが 5 件未満のときは全記事を、埋め込みがまだない記事はその記事だけを、`0.6 × 新しさ + 0.4 ÷ ページの中の同じフィードの件数` で採点する。埋め込みのない記事のスコアは 0.8 倍にする。見出しの枠はスコアの高い順に異なるフィードから選び、足りないときだけ同じフィードで埋める。ベクトルは検索と同じく D1 から読み込んで総当たりで計算する。

## 検索

全文を日本語に統一してから埋め込むので、日本語の小型の埋め込みモデルで十分である。モデルは hotchpotch/bekko-embedding-v1-a8m を 256 次元に切り詰めて使う。記事は enricher で、クエリはブラウザで、同じ ONNX ファイルを transformers.js で実行する。しきい値 `sem_min` は 0.35 から始める。キーワード検索 (FTS5 trigram、3 文字未満の語は LIKE) とベクトル検索を RRF (k=60) で統合する。

ベクトル検索は Vectorize を使わず、Worker が entry_embeddings を全件読み込んで内積を計算する。ベクトルは正規化済みなので内積がコサイン類似度になる。D1 は BLOB を数値の配列で返して遅いので、`hex(vec)` で受け取って復号する。ローカルの wrangler dev で 3 万件に増やしたコピーを計測すると、ハイブリッド検索の応答は 290〜610ms だった。1 秒に近づいたら Vectorize か Worker 内のキャッシュを検討する。

検索はキーワードの結果を先に表示し、ブラウザでモデルを読み込み終えたらハイブリッドの結果に差し替える。モデル (約 130MB) は検索欄を開いたときに Web Worker で読み込み、ブラウザのキャッシュに保存する。類似記事はその記事自身のベクトルで上位 5 件を表示し、類似度 0.95 以上は「同じ話題」として別枠で表示する。

## 実装の順序

1. OPML のインポートと巡回、D1 のスキーマ
2. 3 ペイン UI、既読と保存
3. enricher の全文抽出と翻訳
4. 埋め込みと検索、類似記事
