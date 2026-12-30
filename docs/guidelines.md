# コードのガイドライン

このリポジトリのコードは、開発者とコーディングエージェントの両方が書く。この文書は、差分を受け入れるかを判断する基準と、その基準を具体化した構成と書き方の規則を定める。概念の名前と所属は [domain.md](domain.md) に、機能の振る舞いは [design.md](design.md) にある。

## 差分を受け入れる基準の 3 原則

レビューでは、次の 3 原則で差分を受け入れるかを判断する。後の節の規則の多くは、この 3 原則の具体化である。

### 原則 1 特例ではなく表現の変更

| 項目 | 内容 |
| --- | --- |
| 求めること | 新しい要求や不具合の修正を、場当たりの条件分岐や特例の追加で済ませない。既存の型やデータの表現で表せなければ、表現自体（判別可能なユニオン型の分岐、`Record` の表、設定の項目）を変更し、変更後のコードを変更前と同程度以上に単純にする。全体が整理されるなら、目的の範囲外の既存のコードも積極的にリファクタリングする。同じ PR に含める場合は、リファクタリングを本題の変更と別のコミットに分割する。ほかの概念に及ぶリファクタリングは、先に別の PR で実施してから本題の変更に着手する |
| 理由 | コーディングエージェントは、指示された箇所だけを最小の差分で修正する傾向がある。特例が 1 つずつ累積すると、どの組み合わせが有効かを誰も把握できなくなる。全体を整理する変更は差分が大きくなるが、コミットを分割すれば、レビュアーは本題とリファクタリングを別々に読める |
| 違反の兆候 | 特定の値や ID との比較（`status !== 'robots-disallowed'`）、Issue の番号を記載したコメント、真偽値の引数の追加、同じ値に対する `if` の連鎖、`'field' in body` による型の判別、`as` による型の上書き、`biome-ignore` と `eslint-disable` と `@ts-expect-error` の追加、関数の複雑度の増加 |

悪い例: robots.txt で禁止されたフィードだけを特別扱いする条件を、判定の途中に埋め込んでいる。新しい失敗の種類を追加するときは、どの条件に該当するかを判断するために、すべての分岐を読む必要がある。

```ts
const status = FailingStatus.safeParse(row.last_fetch_status)
if (!status.success) return { kind: 'ok' }
if (status.data !== 'robots-disallowed' && row.error_count < FAILING_ERROR_COUNT) {
  return { kind: 'ok' }
}
```

良い例: 不調と判定する連続の失敗回数を、失敗の種類ごとの表で表す。種類を追加すると、表に値がないことを型チェックが検出する。

```ts
const FAILING_AFTER = {
  'http-error': 3,
  'network-error': 3,
  'parse-error': 3,
  'robots-disallowed': 1,
} as const satisfies Record<FailingStatus, number>

export function feedHealth(record: FetchRecord): FeedHealth {
  const status = FailingStatus.safeParse(record.status)
  if (!status.success || record.errorCount < FAILING_AFTER[status.data]) {
    return { kind: 'ok' }
  }
  return { kind: 'failing', status: status.data, ... }
}
```

### 原則 2 仕様の概念と一致する名前と型

| 項目 | 内容 |
| --- | --- |
| 求めること | ディレクトリ、ファイル、型、関数の名前には、[domain.md](domain.md) の英語の列の語を使う。domain.md の各概念はいずれか 1 つの概念のパッケージに属し、1 つの型や 1 つの語で 2 つの概念を表さない。新しい概念を導入するときは、先に domain.md へ行を追加する |
| 理由 | レビュアーは設計書と画面の語で考える。コードの名前が同じ語なら、差分がどの概念の何を変更するのかを、語を読み替えずに判断できる。コーディングエージェントも、用語集と同じ名前のディレクトリを検索すれば変更箇所を特定できる |
| 違反の兆候 | `utils`、`helpers`、`common`、`manager`、`misc` のような概念を表さない名前、`process` や `handle` のような目的語のない関数名、domain.md にない語の型、`reader` のように複数の概念を包含する名前、1 つの語を 2 つの概念に使う設計（ダイジェストと一面の編成の両方を `edition` と呼ぶ） |

悪い例: `routes/reader.ts` が、購読の一覧、記事の一覧、記事の状態、閲覧イベントのルートを 1 つのファイルで定義し、ほかの概念が使う SQL の断片や検証の関数まで公開している。`reader` は domain.md のどの概念にも対応しない。

```
routes/reader.ts   GET /tree、GET /entries、PUT /entries/:id/state、POST /events、
                   summaryColumns、viewFilter、parseOr400 を export
routes/search.ts   ./reader.ts から SQL の断片を import
routes/edition.ts  ./reader.ts から SQL の断片を import
```

良い例: 概念ごとにディレクトリを分割し、ほかの概念は公開された関数だけを呼ぶ。

```
subscriptions/routes.ts  GET /tree
entries/routes.ts        GET /entries、GET /entries/new-count、GET /entries/:id
entries/service.ts       summariesOf(db, ids)
entry-states/routes.ts   PUT /entries/:id/state、POST /mark-read、POST /events
search/service.ts        entries/service.ts の summariesOf を呼ぶ
```

### 原則 3 1 つの概念のパッケージに収まる変更

| 項目 | 内容 |
| --- | --- |
| 求めること | 1 つの概念の振る舞いの変更は、その概念のパッケージ、API の定義（`packages/shared`）、migration の範囲内に収める。ほかの概念のパッケージからは、`model.ts` と `service.ts` が export する名前だけを使う（「概念のパッケージと固定のモジュール名」の節）。複数の概念で同じ判断が必要なら、判断を 1 つの概念の関数に集約し、ほかの概念はその関数を呼ぶ。Worker と web と enricher で同じ判断が必要なら、その関数を `packages/shared` に置く |
| 理由 | 変更が複数の概念のパッケージに分散すると、レビュアーは差分のすべての箇所を読んで整合を確認する必要がある。並行して作業する複数のコーディングエージェントが同じファイルを変更し、衝突も起きる。変更が 1 つの概念のパッケージに収まれば、概念ごとにコーディングエージェントの担当を分割できる |
| 違反の兆候 | 本題の変更が多数の概念のディレクトリに及ぶ（原則 1 のリファクタリングのコミットを除く）、同じ規則（表示する本文の選択、robots.txt の取得など）が複数の箇所に存在する、ほかの概念の `d1.ts`・`routes.ts`・`api.ts` の参照、定数だけを集めた `constants.ts` |

悪い例: 「表示する本文は訳文、全文、フィードの本文の優先順で選択する」という 1 つの規則が、TypeScript と SQL で 6 か所に書かれている。優先順を変更すると 6 か所を特定して統一する必要がある。

```
shared/reader.ts        displayBody: content_ja_html ?? fulltext_html ?? content_html
worker/preview.ts       coalesce(e.content_ja_html, e.fulltext_html, e.content_html)
worker/routes/search.ts coalesce(e.content_ja_html, e.fulltext_html, e.content_html, '')
worker/routes/enrich.ts translated ?? fulltext ?? row.content_html
worker/poll.ts          content_ja_html IS NULL AND fulltext_html IS NULL
worker/migrations       coalesce(new.content_ja_html, new.fulltext_html, new.content_html, '')
```

良い例: TypeScript の規則は Worker と web が共有するので `packages/shared/src/entries.ts` に、SQL の式は `apps/worker/src/entries/model.ts` に 1 つずつ置き、ほかの概念はそれを参照する。

```ts
// packages/shared/src/entries.ts
export function displayedBody(entry: EntryBodies, rendition: Rendition = 'translated') {
  return (rendition === 'translated' ? entry.content_ja_html : null) ?? entry.fulltext_html ?? entry.content_html
}

// apps/worker/src/entries/model.ts
export const DISPLAYED_BODY_SQL = 'coalesce(e.content_ja_html, e.fulltext_html, e.content_html)'
```

## 概念のパッケージと固定のモジュール名

### Worker

`apps/worker/src/` の直下には概念のディレクトリと、どの概念にも属さない基盤のモジュールだけを置く。概念のディレクトリは domain.md のパッケージの列の名前にし、次の固定の名前のモジュールで構成する。不要なモジュールは作らない。

| モジュール | 内容 | ほかの概念からの参照 |
| --- | --- | --- |
| `model.ts` | 型、定数、純粋な規則の関数。I/O を実行しない。規則そのものを表す SQL の式もここに置く | 可 |
| `service.ts` | ほかの概念と cron に公開する操作。D1 や fetch を引数で受け取る。`d1.ts` の関数をそのまま公開するときは re-export だけを書く | 可 |
| `d1.ts` | D1 の SQL と行のスキーマ | 不可 |
| `routes.ts` | Hono のルート。入力の検証と応答の組み立てだけを担当し、判断は `model.ts` と `service.ts` に委譲する | 不可（`api.ts` だけが参照する） |
| その他 | 概念の中だけで使う実装（`crawl/parse.ts` など）。名前は概念の語にする | 不可 |

`api.ts` は各概念の `routes.ts` を 1 つの Hono のアプリに統合する。テストで複数の概念にまたがる振る舞いを確認するときも `apiRoutes` を経由する。`index.ts` は、`api.ts` に認証を追加して公開し、cron を起動するエントリーポイントである。`cron.ts` は各概念の `service.ts` が公開する段階を順に実行し、結果を監視の概念に記録する。

基盤のモジュールは、概念ではなく対象とする技術の名前にする。現在の基盤のモジュールは次のとおりである。

| モジュール | 役割 |
| --- | --- |
| `access.ts` | Cloudflare Access の認証 |
| `request.ts` | リクエストの本文とパラメーターの検証 |
| `html.ts` | HTML の文字列から属性、文字参照、テキスト、URL を抽出する |
| `xml.ts` | フィードと OPML の XML の解析 |
| `response.ts` | 上限付きの応答の本文の読み込み |
| `sarashina.ts` | Sarashina API への中継。API キーを付けて転送し、応答の状態と `Retry-After` をそのまま返す |
| `testing/` | テストと `scripts/` のスクリプトが使う、SQLite による D1 の実装 |

### packages/shared

Worker、web、enricher の間の API の定義と、複数のアプリで同じ判断が必要な規則を置く。ファイルは domain.md のパッケージの列の名前にし、1 ファイルが 1 つの概念のパッケージに対応する。スキーマは `zod/mini` で書く（理由は design.md の「画面の読み込み」）。

### web

`apps/web/src/` の直下には `main.tsx`、`App.tsx`、`styles.css`、`test/`、概念のディレクトリだけを置く。`App.tsx` と `main.tsx` は各概念の公開されたモジュールを統合するエントリーポイントである。概念のディレクトリは次の固定の名前のモジュールと、`PascalCase.tsx` のコンポーネントで構成する。不要なモジュールは作らない。

| モジュール | 内容 | ほかの概念からの参照 |
| --- | --- | --- |
| `model.ts` | 型と純粋な規則の関数 | 可 |
| `queries.ts` | TanStack Query の query と mutation、キャッシュの更新、`api.ts` の呼び出しをほかの概念に公開する操作（閲覧イベントの送信など） | 可 |
| `store.ts` | `localStorage` と `sessionStorage` に保存する端末の状態 | 可 |
| `navigation.ts` | History API による画面の場所の読み書きと購読。`route/` だけに置く | 可 |
| `api.ts` | Worker の API の呼び出し | 不可。ほかの概念は `queries.ts` を経由する |
| `*.tsx` | コンポーネント | 可 |
| その他 | 概念の中だけで使う実装（`entries/sanitize.ts`、`search/embedder.ts`）。名前は概念の語にする | 不可 |

記事の状態の変更のように、1 つの操作が複数の概念のキャッシュに及ぶときは、判断を 1 つの概念（`entry-states/queries.ts`）に置き、各概念のキャッシュの更新はその概念の `queries.ts` か `store.ts` が公開する関数（`patchEntries`、`patchSearchHits`、`digestSessions.patchEntry`）に委譲する。

`ui/` は特定の概念に属さない基盤のディレクトリで、どの概念からも参照してよい。モジュールは概念ではなく対象とする技術の名前にする。

| モジュール | 役割 |
| --- | --- |
| `request.ts` | Worker の API の fetch、JSON の変換、zod の検証。各概念の `api.ts` はこれだけを使う |
| `query-client.ts` | TanStack Query のクライアント |
| `stored-state.ts` | `localStorage` に保存する React の状態 |
| `viewport.ts` | 画面の幅による配置の判定 |
| `keys.ts` | キーボードの操作 |
| `time.ts` | 時刻の表記 |
| `standalone.ts`、`boot.ts` | ホーム画面のアプリでの、再起動後の画面の場所の復元と外部リンクの Safari での表示。`boot.ts` は起動時にそれらを実行する |
| `*.tsx` | 通知、リンク、モーダル、メニュー、エラーの境界、フィードのアイコン |

### enricher

`apps/enricher/src/` は単一の処理の流れなので、ディレクトリを分割せず、domain.md の加工の表の概念ごとに 1 ファイル（`fulltext.ts`、`lang.ts`、`translation.ts`、`summary.ts`、`embedding.ts`）を置く。`run.ts` が各概念の関数を順に呼び、`main.ts` が環境変数から依存関係を構築する。外部との境界は、Worker の API を呼ぶ `api.ts`、翻訳のモデルを呼ぶ `plamo.ts`、HTML を解析する `html.ts`、PDF を解析する `pdf.ts` に置く。

### 非公開のモジュールの参照の検出

ほかの概念の非公開のモジュールの参照は、ESLint の `no-restricted-imports` で検出する（`eslint.config.js`）。

## 書き方の規則

### 判別可能なユニオン型と網羅性

- 状態や結果の種類は、文字列の `kind` を持つ判別可能なユニオン型で表す。真偽値の組み合わせや、特別な意味を持つ `null` で表さない。
- 判別可能なユニオン型の分岐は `switch` で書き、`default` を置かない。関数の戻り値の型を明記すれば、未処理の種類を型チェックが検出する。
- 種類ごとに値が決まる規則は、`satisfies Record<種類, 値>` の表で書く。種類を追加したときに、表に不足している値を型チェックが検出する。
- 入力の形で型を判別しない（`'lang' in body`）。判別が必要なら、判別の値を持つ型に変更する。

### 関数の引数

- 真偽値の引数を追加しない。振る舞いの違いは、判別可能なユニオン型の値か、名前の付いたオプションの値で表す（`{ delivery: 'keepalive' }`）。
- 常に一緒に渡す値は 1 つの型に集約する（ビューと未読のみの絞り込みは `ListScope`）。

### 定数と設定

- 定数は、それを使う規則と同じ概念の `model.ts` に置く。定数だけを集めたモジュールを作らない。
- 実行環境によって異なる値は、Worker は `wrangler.toml` の `[vars]`、enricher は環境変数で受け取る。

### 外部との境界

- D1 の行、HTTP の本文、`localStorage` の値など外部から受け取る値は、境界で zod のスキーマで検証してから使う。`as` で型を付けない。
- Worker は zod classic、shared と web は `zod/mini` を使う。shared のスキーマを Worker で拡張するときは `z.object(X.shape).extend(...)` のように classic の object に変換する。

### SQL

- SQL は概念の `d1.ts` に置く。ほかの概念のテーブルを読み書きする必要があれば、その概念の `service.ts` に関数を追加して呼ぶ。1 つの `db.batch` に含める書き込みは、各概念の関数が `D1PreparedStatement` を返し、呼び出し側が集約する（重複排除の統合が `entry-states/service.ts` の `moveEntryStates` を使う例）。
- 規則そのものを表す SQL の式（表示する本文の選択、ビューの条件）は `model.ts` に置き、TypeScript の同じ規則と併記する。
- 書き込みは、読み込みから書き込みまでの間にほかの処理が状態を変更しても不整合が起きないよう、条件付きの `UPDATE` か `ON CONFLICT` で書く。

### コメント

コメントは原則として書かない。コードから読み取れない理由（外部の制約、計測の結果、意図的に選ばなかった案）だけを短く書く。Issue の番号や変更の経緯は書かず、コミットメッセージに書く。

### テスト

テストの規則は [CLAUDE.md](../CLAUDE.md) の「テスト」の節に従う。テストは概念のディレクトリに置き、`routes.ts` か `service.ts` か `model.ts` の公開された名前を経由して検証する。

## コミットと PR

- 1 つのコミットには 1 つの目的だけを含める。リファクタリングと振る舞いの変更を同じコミットに含めない。
- 振る舞いを変更しないリファクタリングのコミットでは、テストの期待値を変更しない。期待値の変更が必要なら、それは振る舞いの変更である。
- コミットメッセージは、利用者から見た変化か、整理した構造を日本語の 1 文で書く。
- 振る舞いを変更したら、同じ PR で design.md を更新する。概念を追加または変更したら domain.md を更新する。
