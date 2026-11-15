-- e2e 用の合成した記事 10 件。全文抽出は本人のブログの 1 件だけが外部を取得し、ほかは URL を持たない。公開日時は投入した時刻からの相対値である。
INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://example.com/ja-tech/feed.xml', '架空の開発ブログ', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (2, 'https://example.com/ja-life/feed.xml', '架空の暮らしの記録', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'https://example.com/lang/feed.atom', 'Example Language Blog', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (4, 'https://example.com/infra/feed.xml', 'Example Infrastructure Notes', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (5, 'https://example.com/digest/rss', 'Example Weekly Digest', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (6, 'https://example.com/product/feed/', 'Example Product Engineering', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (7, 'https://example.com/ja-trend/feed', '架空のテックブログ集', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (1, 1, 'ja-tech-1', NULL, 'ハードウェアキーを家族のアカウントに導入した記録', NULL, unixepoch() * 1000 - 28800000, '<p><img src="https://example.com/images/keys.jpg" width="1200" height="800" loading="lazy" alt="机に並べた 3 本のキー"></p>
<div class="product-card"><a href="https://example.com/shop/key-c" rel="sponsored noopener"><img src="https://example.com/images/key-c.jpg" alt="USB-C と NFC に対応したセキュリティキー"></a><div class="product-card-info"><p class="product-card-title">USB-C と NFC に対応したセキュリティキー</p><ul><li>販売元: 架空商店</li></ul></div></div>
<p>家族 4 人のメールと銀行のアカウントに、ハードウェアのセキュリティキーを導入した。これまではパスワードと SMS の確認コードを併用していたが、SMS を乗っ取られる事例を聞いて切り替えを決めた。</p>
<h3>購入したもの</h3>
<p>1 人あたり 2 本ずつ、合計 8 本を購入した。1 本は普段使い、もう 1 本は紛失に備えて自宅の金庫に保管する。スマートフォンでも使えるように、USB-C と NFC の両方に対応した製品を選んだ。</p>
<h3>登録で困ったこと</h3>
<p>銀行のサイトはキーを 1 本しか登録できなかったので、予備のキーの代わりに回復用のコードを印刷して保管した。メールのサービスはパスキーとして登録でき、ログインの手順が以前より短くなった。両親には操作を紙にまとめて渡し、最初の 1 週間は電話で質問に答えた。</p>
<p>導入から 1 か月で、ログインできなくなった家族はいない。次は、パスワード管理のアプリもキーで保護する予定である。</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (2, 2, 'ja-life-1', NULL, '駅前の新しいパン屋に行った', '架空の筆者', unixepoch() * 1000 - 10800000, '<p>駅前に開店したパン屋に行った。食パンは昼前に売り切れていたので、次は開店直後に行く。</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (3, 3, 'lang-1', NULL, 'Withdrawing the Experimental Range Patterns Feature', 'Example Language Team', unixepoch() * 1000 - 345600000, '<p>We have decided to stop developing range patterns in switch statements, which shipped as an experimental feature in the last two releases. Feedback showed that most programs used them only for simple numeric checks, and the syntax conflicted with a planned change to guards. The feature will be removed in the next release, and the compiler will print a migration hint for existing code.</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (4, 4, 'infra-1', NULL, 'Ten Years of Running Our Own Build Cache', 'Example Infrastructure Team', unixepoch() * 1000 - 432000000, '<div id="article"><div class="content">
<div class="header"><h1>Ten Years of Running Our Own Build Cache</h1><p class="byline">Example Infrastructure Team</p></div>
<div class="body">
<p>Ten years ago we replaced our nightly full builds with a shared build cache. This post looks back at what worked, what did not, and what we are changing next year.</p>
<h2>Why we built it</h2>
<p>In 2016 a full build of the monorepo took 94 minutes on a developer laptop. Most of that time went into recompiling libraries that had not changed. A content-addressed cache let every machine reuse outputs that another machine had already produced.</p>
<ul>
<li>Median CI time dropped from 41 minutes to 9 minutes.</li>
<li>Laptop builds after a fresh checkout dropped from 94 minutes to 12 minutes.</li>
<li>Storage grew to 18 TB before we added eviction.</li>
</ul>
<h2>What went wrong</h2>
<p>Non-deterministic outputs were the hardest problem. A single tool that embedded a timestamp in its output made every downstream target miss the cache. We now run each new tool twice in CI and compare the hashes before we allow it into the build.</p>
<blockquote><p>A cache is only as good as the reproducibility of the slowest tool in the graph.</p></blockquote>
<p>We also learned to treat the cache as untrusted input. Clients verify the hash of every artifact they download, and only CI runners on protected branches can write.</p>
<h2>Configuration</h2>
<p>Enabling the cache takes two lines in the workspace file:</p>
<pre><code>cache {
  remote = "https://cache.example.com"
  upload = env("CI") == "true"
}
</code></pre>
<p>Developers read from the cache but never write, so a misconfigured laptop cannot poison it.</p>
<h2>What is next</h2>
<p>Next year we will move eviction from a fixed 30-day window to access frequency, and we will publish the hit rate of each target on the internal dashboard so that teams can find their own non-deterministic tools.</p>
</div></div></div>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (5, 5, 'digest-1', 'https://blog.p1ass.com/posts/agent-tool-design/', 'Designing tools for coding agents', NULL, unixepoch() * 1000 - 518400000, 'A short note on how to design tools for coding agents.', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (6, 6, 'product-1', NULL, 'How Our Product Managers Use AI Assistants', 'Example Product Engineering', unixepoch() * 1000 - 86400000, '<p>Almost every discussion about product management and AI asks whether assistants will replace product managers. We asked three product managers on the Playlists, Search, and Ads teams how they actually use assistants today.</p>
<p>The Playlists team uses an assistant to summarize user interviews into a shared document before each planning meeting. The Search team drafts experiment plans with it and then reviews every metric definition by hand. The Ads team uses it only for internal release notes, because their policy reviews require human-written text.</p>
<p>None of them use an assistant to decide what to build. All three said the hardest part of the job is still choosing which problem matters most this quarter.</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (7, 7, 'ja-trend-1', NULL, 'MCP サーバーの UI 拡張を試した', '架空の開発者', unixepoch() * 1000 - 72000000, '<p>MCP サーバーが会話の中に UI を表示できる拡張を試した。Claude のデスクトップアプリから自作の MCP サーバーを呼び出し、検索結果を表の形式で表示するところまで実装した。</p>
<p>サーバー側は TypeScript の SDK で実装し、ツールの応答に表示用の HTML を添付する。クライアントはその HTML を隔離した iframe の中で描画するので、サーバー側のスクリプトがアプリの画面を操作することはできない。</p>
<p>表の行を押すとツールをもう一度呼び出し、詳細を取得する。テキストだけの応答と比べて、件数の多い結果を比較しやすくなった。一方で、HTML の大きさが応答のトークンを圧迫するので、表示する列は 4 列に絞った。</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (8, 7, 'ja-trend-2', NULL, 'フロントエンドのフレームワークを段階的に移行する | 架空のテックブログ', '架空の開発者', unixepoch() * 1000 - 3600000, '<h2>この記事の想定読者</h2>
<ul><li>既存の画面を別のフレームワークへ少しずつ移したいエンジニア</li><li>移行の計画を承認する立場で、作業の範囲とリスクを知りたい人</li></ul>
<h2>移行の方針</h2>
<p>画面全体を一度に書き換えると、リリースまでの数か月は新機能を追加できない。そこで、ルーティングの単位で新旧のフレームワークを共存させ、利用の少ない画面から 1 つずつ移した。共通のヘッダーとログインの状態は、両方のフレームワークから読める小さなモジュールに切り出した。</p>
<p>移行した画面は、旧版と同じ操作をブラウザで自動実行して結果の差分を比較した。差分が出た画面は本番に出さず、原因を修正してから再度比較した。全 42 画面の移行に 7 か月かかったが、その間も新機能のリリースは止めなかった。</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (9, 3, 'lang-2', NULL, 'Faster Startup for Command-Line Tools', 'Example Language Team', unixepoch() * 1000 - 864000000, '<p>Command-line tools written in the language now start 40% faster on average. The runtime no longer initializes the full standard library at startup; packages are initialized the first time a program uses them. Tools that print a version string and exit now finish in 3 milliseconds instead of 5.</p>', 0);

INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (10, 2, 'ja-life-2', NULL, '先月の家計の振り返り', '架空の筆者', unixepoch() * 1000 - 1728000000, '<p>先月は光熱費が前の月より 3 割増えた。暖房を使い始めた影響が大きいので、今月は設定温度を 1 度下げて差を確認する。食費は外食を減らした結果、予算の範囲に収まった。来月は年末の帰省があるので、交通費を先に確保しておく。</p>', 0);
