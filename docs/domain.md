# 用語集

画面、設計書、コードで使用する概念の一覧。各概念はいずれか 1 つのパッケージに属する。コードの識別子は「英語」の列の語を使い、ファイルやディレクトリはパッケージの列の名前にする。画面の文言は「画面の語」の列に従う。

パッケージの列は、`worker` が `apps/worker/src/<名前>/`、`shared` が `packages/shared/src/<名前>.ts`、`web` が `apps/web/src/<名前>/`、`enricher` が `apps/enricher/src/<名前>.ts` を指す。

## 購読

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| フィード | `Feed` | フィード | 購読している配信元。RSS か Atom、または記事の一覧ページ。`feeds` の行 | worker `subscriptions`、shared `subscriptions` |
| フォルダ | `Folder` | フォルダ | フィードを分類するグループ。順序を持つ | worker `subscriptions`、shared `subscriptions` |
| 購読 | `subscribe` / `unsubscribe` | フィードを追加、購読解除 | フィードの行を作成するか削除する操作 | worker `subscriptions` |
| 配信の形式 | `FeedSource` | | フィードの取得元の種類。RSS か Atom の `feed`、記事の一覧ページかその JSON の `page`、ブラウザで描画する一覧ページの `rendered-page` | shared `subscriptions` |
| フィードの発見 | `Discovery` | | サイトの URL から購読可能なフィードを探索した結果 | worker `subscriptions` |
| フォルダの指定 | `FolderChoice` | | 追加先と移動先。なし、既存、新規のいずれか | shared `subscriptions` |
| 購読の一覧 | `FolderTree` | サイドバー | フォルダとフィードのツリーと未読数 | worker `subscriptions`、shared `subscriptions`、web `subscriptions` |
| OPML | `Opml` | | Feedly から移行したときのインポート元 | worker `subscriptions` |

## 巡回

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 巡回 | `crawl` | 巡回 | 取得時刻を過ぎたフィードを取得して記事を保存する cron の段階 | worker `crawl` |
| クローラー | `Crawler` | | User-Agent と、ページを描画するブラウザを持つ取得の主体 | worker `crawl` |
| 取得の結果 | `FetchOutcome` | | 1 回の取得の結果。成功、変更なし、各種の失敗の判別可能なユニオン型 | worker `crawl` |
| 取得の状態 | `FetchStatus` | | 最後の取得の結果の種類。`feeds.last_fetch_status` | shared `crawl` |
| 巡回の予定 | `FetchSchedule` | | 次回の取得時刻、間隔、失敗回数 | worker `crawl` |
| フィードの解析 | `ParsedFeed` / `ParsedEntry` | | RSS か Atom か記事の一覧ページを解析した結果 | worker `crawl` |
| フィードの不調 | `FeedHealth` | 不調 | 連続した取得の失敗。不調と判定する回数は失敗の種類ごとに決まっている | worker `crawl`、shared `crawl`、web `monitoring` |
| robots.txt | `Robots` | | 記事のページの全文の取得に対する許可と禁止の規則 | shared `robots` |

## 記事

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 記事 | `Entry` | 記事 | フィードの 1 項目。`entries` の行 | worker `entries`、shared `entries`、web `entries` |
| 記事の要約 | `EntrySummary` | | 一覧に表示する記事の項目。本文を含まない | shared `entries` |
| 記事の詳細 | `EntryDetail` | | シートに表示する本文を含む記事 | shared `entries` |
| 表示する本文 | `displayedBody` | | 訳文、全文、フィードの本文の優先順で選択した本文 | worker `entries`、shared `entries` |
| 表記 | `Rendition` | 原文、翻訳 | 訳文と原文のどちらを表示するか | shared `entries` |
| ビュー | `View` | すべて、フォルダ、フィード、保存済み、いいね | 一覧の範囲 | shared `views` |
| 一覧の範囲 | `ListScope` | 未読のみ | ビューと未読のみの絞り込みの組み合わせ | shared `views` |
| 並び順 | `SortOrder` | 新しい順、古い順 | 一覧の順序 | shared `entries` |
| 一覧のページ | `EntryPage` | | 一覧の 1 回分の応答。次ページのカーソルと一覧を計算した時刻を持つ | shared `entries` |
| 新着 | `NewEntryCount` | 新着 N 件 | 一覧を計算した時刻より後に到着した記事の件数 | shared `entries` |
| 抜粋とサムネイル | `Preview` | | 表示する本文から導出した一覧用の値 | worker `previews` |
| 正規化した URL | `canonicalUrl` | | 記事の同一性を判定する URL | shared `canonical-url` |
| 重複排除 | `dedupe` | | 正規化した URL が同じ記事を 1 件に統合すること | worker `dedupe` |
| まとめフィード | `aggregator` | | 他社の記事を収集したフィード。重複排除では優先度が低い | worker `dedupe` |
| 追跡用の画像 | `trackingPixel` | | 本文とサムネイルから除外する計測用の画像 | shared `tracking` |

## 記事の状態

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 記事の状態 | `EntryState` | | 既読、保存、いいねの 3 つのフラグ | worker `entry-states`、shared `entry-states`、web `entry-states` |
| 既読 | `read` | 既読 | 読了した記事に設定するフラグ | 同上 |
| 保存 | `starred` | 保存 | あとで読む記事に設定するフラグ。DB と API では `starred` | 同上 |
| いいね | `liked` | いいね | 再読は不要だが価値があった記事に設定するフラグ | 同上 |
| 閲覧イベント | `ReadEvent` | | 推薦に使用する閲覧の記録。open、dwell_ms、click、like | worker `entry-states`、shared `entry-states` |

## 加工と埋め込み

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 加工 | `enrich` | 翻訳・要約 | 全文抽出、翻訳、要約、埋め込みの生成 | worker `enrich`、shared `enrich`、enricher |
| 加工の状態 | `EnrichStatus` | | pending、leased、done、failed の状態機械 | worker `enrich` |
| 加工の事象 | `EnrichEvent` | | 加工の状態遷移の契機になるリース、完了、失敗 | worker `enrich` |
| リース | `Lease` | | enricher が記事を一定時間占有すること | worker `enrich`、shared `enrich` |
| 加工の報告 | `CompleteRequest` / `FailRequest` | | enricher が送信する完了と失敗の報告内容 | shared `enrich` |
| 全文 | `fulltext` | | 元記事のページか PDF から抽出した本文 | enricher `fulltext` |
| 図 | `Figure` | | PDF から切り抜いた画像かグラフ。全文から参照する | worker `figures`、shared `figures`、enricher `pdf` |
| 翻訳 | `translate` | 翻訳 | 英語の記事のタイトルと本文を日本語に翻訳すること | enricher `translation` |
| 要約 | `summary` | 要約 | Sarashina API か小型 LLM で生成した 1 文。一覧では抜粋より優先する | enricher `summary` |
| 言語の判定 | `detectLang` | | 本文の文字種から ja、en、other を判定すること。翻訳の対象は英語だけ | enricher `lang` |
| 埋め込み | `Embedding` | | 記事か検索語の 256 次元のベクトル | worker `embeddings`、shared `embeddings`、enricher `embedding` |

## 検索と推薦

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 検索 | `search` | 検索 | キーワード検索とベクトル検索を RRF で統合した結果 | worker `search`、shared `search`、web `search` |
| 類似記事 | `SimilarEntries` | 関連記事 | 記事自身のベクトルで検索した類似度の高い記事 | worker `search`、shared `search`、web `search` |
| 一面の編成 | `FrontPageArrangement` | | 関心のスコアで記事を一面の枠に配置した結果 | worker `front-page`、shared `front-page`、web `digest` |
| 関心のシグナル | `Signal` | | いいね、保存、よく読んだ記事のベクトルと重み | worker `front-page` |

## 読書モード

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| モード | `Mode` | 一覧、ダイジェスト | メイン領域の表示の種類 | web `route` |
| 画面の場所 | `Route` | | URL で表すビュー、記事、モード、絞り込み、検索語 | web `route` |
| 一覧 | `EntryList` | 一覧 | 日付で区切った 1 行 1 記事のリスト | web `entries` |
| シート | `Sheet` | | 一覧の上に重ねて記事を表示する領域 | web `entries` |
| ダイジェスト | `Digest` | ダイジェスト | 未読を一定の件数ずつ読了するモード | web `digest` |
| ダイジェストのセッション | `DigestSession` | | 1 回分のダイジェストの記事と判断の記録 | web `digest` |
| 判断 | `Decision` | スキップ、保存、いいね | デッキで 1 枚ごとに下す判断 | web `digest` |
| デッキ | `Deck` | デッキ | 1 枚ずつ判断するダイジェストの表示形式 | web `digest` |
| 一面 | `FrontPage` | 一面 | 1 画面を 1 ページとして並べるダイジェストの表示形式 | web `digest` |
| スクロールで既読 | `markOnScroll` / `markPassedRead` | スクロールで既読 | 一覧でスクロールして通過した記事を既読にすること。設定で有効と無効を切り替える | web `entries`、web `entry-states` |

## 設定

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| 設定 | `Settings` | 設定 | 端末ごとに保存する表示と操作の設定のパネル | web `settings` |
| テーマ | `Theme` | テーマ | システム、ライト、ダークの配色 | web `settings` |

## 監視

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| cron の記録 | `CronRecord` | | 最後の cron の完了時刻とエラー | worker `monitoring`、shared `monitoring` |
| cron の状態 | `CronState` | 巡回が止まっています、巡回でエラーが発生しました | cron の記録から判定した正常、停止、失敗 | shared `monitoring` |
| ヘルスチェック | `Health` | | `/api/health` が返す稼働監視用の結果 | worker `monitoring`、shared `monitoring` |
| 稼働状況 | `AppStatus` | 確認が必要な項目 | cron の記録と加工の件数 | worker `monitoring`、shared `monitoring`、web `monitoring` |
| 通知 | `Notice` | | 画面下部に表示する操作の結果 | web `ui` |

## アイコン

| 概念 | 英語 | 画面の語 | 意味 | パッケージ |
| --- | --- | --- | --- | --- |
| フィードのアイコン | `FeedIcon` | | サイトの favicon。取得結果を D1 に保存する | worker `icons`、web `ui` |
