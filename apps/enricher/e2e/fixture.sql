-- 2026-11-15 のローカル D1 からエクスポートした e2e 用の記事 10 件。公開日時は投入した時刻からの相対値に変換する。
INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'http://feeds.feedburner.com/auth0', 'Auth0 Blog', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (4, 'https://inside.java/feed.xml', 'Inside Java', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (8, 'https://go.dev/blog/feed.atom', 'The Go Blog', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (13, 'https://engineering.atspotify.com/feed/', 'Spotify Engineering', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (17, 'https://manmani.net/?feed=rss2', 'マンションマニアの住まいカウンター', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (20, 'http://muragoe-makoto.blog.jp/index.rdf', '村越誠の投資資本主義', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (39, 'https://blog.magnolia.tech/rss', 'Magnolia Tech', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (65, 'https://zenn.dev/feed', 'Zennのトレンド', 0);
INSERT INTO feeds (id, url, title, created_at) VALUES (91, 'https://yamadashy.github.io/tech-blog-rss-feed/feeds/rss.xml', '企業テックブログRSS', 0);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (56, 39, 'hatenablog://entry/14729835035338607991', 'https://blog.magnolia.tech/entry/2026/11/15/104127', 'アカウント管理にYubikeyを導入した際のメモ', NULL, unixepoch() * 1000 - 29640000, '<p><span itemscope itemtype="http://schema.org/Photograph"><img src="https://cdn-ak.f.st-hatena.com/images/fotolife/m/magnoliak/20261114/20261114125853.jpg" width="1200" height="834" loading="lazy" title="" class="hatena-fotolife" itemprop="image"></span></p>

<p><div class="hatena-asin-detail"><a href="https://www.amazon.co.jp/dp/B0H3WY9ZRL?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" class="hatena-asin-detail-image-link" target="_blank" rel="sponsored noopener"><img src="https://m.media-amazon.com/images/I/31b1e1FGRQL._SL500_.jpg" class="hatena-asin-detail-image" alt="Yubico（ユビコ）- YubiKey 5C NFC FIPS（140-3）- 多要素認証（MFA）セキュリティキーとパスキー、USBで接続、FIDO認証 - オンラインアカウントを保護" title="Yubico（ユビコ）- YubiKey 5C NFC FIPS（140-3）- 多要素認証（MFA）セキュリティキーとパスキー、USBで接続、FIDO認証 - オンラインアカウントを保護"></a><div class="hatena-asin-detail-info"><p class="hatena-asin-detail-title"><a href="https://www.amazon.co.jp/dp/B0H3WY9ZRL?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" target="_blank" rel="sponsored noopener">Yubico（ユビコ）- YubiKey 5C NFC FIPS（140-3）- 多要素認証（MFA）セキュリティキーとパスキー、USBで接続、FIDO認証 - オンラインアカウントを保護</a></p><ul class="hatena-asin-detail-meta"><li>Yubico</li></ul><a href="https://www.amazon.co.jp/dp/B0H3WY9ZRL?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" class="asin-detail-buy" target="_blank" rel="sponsored noopener">Amazon</a></div></div></p>

<p><div class="hatena-asin-detail"><a href="https://www.amazon.co.jp/dp/B07HBTBJ5S?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" class="hatena-asin-detail-image-link" target="_blank" rel="sponsored noopener"><img src="https://m.media-amazon.com/images/I/1143gQlnq9L._SL500_.jpg" class="hatena-asin-detail-image" alt="Yubico YubiKey 5C Nano USB-C FIDO2/WebAuthn・U2F対応 多要素認証 2要素認証 セキュリティキー 超小型サイズ" title="Yubico YubiKey 5C Nano USB-C FIDO2/WebAuthn・U2F対応 多要素認証 2要素認証 セキュリティキー 超小型サイズ"></a><div class="hatena-asin-detail-info"><p class="hatena-asin-detail-title"><a href="https://www.amazon.co.jp/dp/B07HBTBJ5S?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" target="_blank" rel="sponsored noopener">Yubico YubiKey 5C Nano USB-C FIDO2/WebAuthn・U2F対応 多要素認証 2要素認証 セキュリティキー 超小型サイズ</a></p><ul class="hatena-asin-detail-meta"><li>Yubico</li></ul><a href="https://www.amazon.co.jp/dp/B07HBTBJ5S?tag=holly019-22&amp;linkCode=osi&amp;th=1&amp;psc=1" class="asin-detail-buy" target="_blank" rel="sponsored noopener">Amazon</a></div></div></p>

<p>最近のセキュリティ関係のニュースを見て、アカウント保護を強化するためにYubiKeyを導入した。その導入に関するメモ。</p>

<p>ポイントはアカウントによって二要素認証だけに使える、パスキーの保存先に使える、その両方に対応している、というのが全部バラバラなところ。</p>

<h2 id="YubiKeyとは">YubiKeyとは？</h2>

<p>スウェーデンの企業Yubicoが販売するFIDO2に対応したセキュリティキーで、二要素認証や、パスキーの保存に使える。</p>

<p>ちなみに、二要素認証対応はCTAP1、パスキー対応はCTAP2と規格が分かれていて、YubiKeyは両方に対応している。</p>

<h2 id="どこで買える">どこで買える？</h2>

<p>以前は販売代理店経由での販売だったのが、最近はAmazonで公式に買えるようになった（販売元は要確認）。</p>

<p>自分はOpenAIユーザー向けのYubiKeyバンドル（YubiKey C NFCと、YubiKey C Nanoのセット）で買った。</p>

<p><a href="https://help.openai.com/ja-jp/articles/20001269-openai-yubico-yubikey-bundle">https://help.openai.com/ja-jp/articles/20001269-openai-yubico-yubikey-bundle</a></p>

<p>以前は日本からは買えなかったようだが、2026年11月時点では注文できて、5日ほどで届いた。</p>

<p>送料込みで13000円程度。必ず2本をセットで使うことが推奨されていることを考えると送料込みでも比較的安く買える。</p>

<p>届いてからファームウェアを確認したところ、5.7.4という最新ではないバージョンだったので、その点は注意が必要（YubiKeyはファームウェアのアップデートはできません）。</p>

<p>リリースノートを確認したところ、最新バージョン(5.8)での変更点は自分の利用用途には関係なかった(5.6以前ではパスキーの保存可能数が少ないので、5.7で良かった)。</p>

<h2 id="どんなことに使える">どんなことに使える？</h2>

<ul>
<li>パスキーの保存先</li>
<li>二要素認証</li>
<li>TOTPのワンタイムパスワード生成（いわゆるAuthenticator）</li>
<li>SSHの秘密鍵の保存</li>
</ul>


<p>パスキーの保存先にはiCloudキーチェーンを使っているので、今回の設定は二要素認証の設定を行う。ちなみに設定をしていく中で、アカウントごとにパスキーに関する設定と、二要素認証に関する設定が割と区別しづらく、混乱しやすい。</p>

<p>あと、macOSに標準で搭載されているOpenSSHは、セキュリティキーによる秘密鍵の保存に対応していないビルドなので、その点は注意。</p>

<h2 id="アカウントへの設定">アカウントへの設定</h2>

<p>普段iPhoneとMacBook Proをメインに使っていて、パスキーはiCloudキーチェーンに保管している。そのためApple Accountの保護がメインになるが、Google Account、GitHub、X.comは別の環境からもログインする可能性が有るので、それぞれ設定を行っていく。</p>

<h3 id="Apple-Account">Apple Account</h3>

<ul>
<li>二要素認証にセキュリティキーが対応している

<ul>
<li>セキュリティキーを追加すると、他のアップルデバイスに6桁のコードを表示させる方法や、SMSによる認証は使えなくなる（アップルデバイスを近接させて認証させる方法は使える...つまり、物理的に手元に有る物のみ）</li>
<li><a href="https://support.apple.com/ja-jp/102637">https://support.apple.com/ja-jp/102637</a></li>
</ul>
</li>
<li>パスキーには対応していない

<ul>
<li>二要素認証のキーとしてしか使わないので、認証情報は保管されないはずだが、Yubico Authenticatorを使って確認するとApple Accountに関する情報が保管されている...redditでも話題になっていた</li>
</ul>
</li>
</ul>


<p><a href="https://www.reddit.com/r/yubikey/comments/1wr1w0s/apple_account_security_key_discoverable/?solution=fd16fce0ede1f5fafd16fce0ede1f5fa&js_challenge=1&jsc_token=2824be10929bdc604753c70a67a1c3318fbabe031bbfb6462bcd72e118f84255&jsc_orig_r=">https://www.reddit.com/r/yubikey/comments/1wr1w0s/apple_account_security_key_discoverable/?solution=fd16fce0ede1f5fafd16fce0ede1f5fa&amp;js_challenge=1&amp;jsc_token=2824be10929bdc604753c70a67a1c3318fbabe031bbfb6462bcd72e118f84255&amp;jsc_orig_r=</a></p>

<p>一部抜粋して引用して翻訳すると、分かりやすい解説が書かれている。</p>

<blockquote><p>Appleアカウントは、2要素認証としてセキュリティキーのみを使用しています。この機能は「パスキー」が登場する以前から存在していたため、厳密には「FIDO U2F」（別名FIDO v1）と呼ぶべきであり、residentKey（検出可能）やuserVerification（PIN入力）は不要であるはずです。</p>

<p>しかし、FIDO U2FとFIDO v2（パスキー）は同じインターフェース（WebAuthn/CTAP）を使用しているため、混同しやすいのです。</p></blockquote>

<p>なるほど...</p>

<p>Apple Accountで二要素認証が使われるのは新しいデバイスを使い始めるときなどに限られていて、通常はデバイス側の認証（macのパスワード、iPhoneのFace IDとか）を信頼するので、毎日セキュリティキーが必要、ということはない。</p>

<h3 id="Google-Account">Google Account</h3>

<ul>
<li>二要素認証とパスキーに対応している

<ul>
<li><a href="https://support.google.com/accounts/answer/6103523">https://support.google.com/accounts/answer/6103523</a></li>
<li>一回の登録でセキュリティキーが二要素認証と、パスキーに対応する

<ul>
<li>ここがApple Accountと違って分かりづらかった</li>
</ul>
</li>
<li>認証情報がセキュリティキー側に保管される</li>
<li>セキュリティキー上のパスキーを使ってもパスワード入力が求められる場合が有る（アカウントの設定、組織ポリシー、Google側で最大7日間はパスキーを信頼するまでに時間がかかる...などの理由があるとのこと）</li>
<li>Google Workspaceの管理コンソールから見ると、パスキーとは別に管理者側で二要素認証専用のセキュリティキーが設定できるとのこと（パスキーとは別）</li>
</ul>
</li>
</ul>


<p>一度の登録で二要素認証とパスキーの両方に登録されるのがちょっと分かりづらい...パスキーはiCloudキーチェーンで一元管理しているので、あくまで二要素認証用として使っていく。</p>

<h3 id="GitHub">GitHub</h3>

<ul>
<li>二要素認証とパスキーに対応している

<ul>
<li><a href="https://docs.github.com/ja/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication">https://docs.github.com/ja/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication</a></li>
<li>二要素認証のキーの登録と、パスキーの登録は別々に行う</li>
</ul>
</li>
</ul>


<p>Google Accountと違って、二要素認証とパスキーの登録が別々にできる。</p>

<h3 id="Xcom">X.com</h3>

<ul>
<li>二要素認証とパスキーに対応している

<ul>
<li>（SMS経由の二要素認証は有料サービス加入者のみ）</li>
<li>二要素認証の設定方法

<ul>
<li><a href="https://help.x.com/ja/managing-your-account/two-factor-authentication">https://help.x.com/ja/managing-your-account/two-factor-authentication</a></li>
</ul>
</li>
<li>パスキーの設定方法

<ul>
<li><a href="https://help.x.com/ja/managing-your-account/how-to-use-passkey">https://help.x.com/ja/managing-your-account/how-to-use-passkey</a></li>
</ul>
</li>
</ul>
</li>
</ul>


<p>こちらも二要素認証とパスキーの登録が別々にできる。</p>

<hr />

<p>TOTPが苦手（時間内の入力を強制されるのが嫌）なので、パスキーが普及してきたのは良かったけど、スマホがダメになるとどうにもならないな...と思っていたので、アカウントへのアクセス方法が整理できて良かった。</p>', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (141, 20, 'https://muragoe-makoto.blog.jp/archives/90851016.html', 'https://muragoe-makoto.blog.jp/archives/90851016.html', '通貨価値毀損トレードは当面出番なし', 'worldinvest', unixepoch() * 1000 - 8481000, '<a  href="https://coinpost.jp/?p=747946" target="_blank" title=""><b><span  style="font-size: 125%;">ビットコイン7万ドル割れ、AI株安が波及しロング大量清算が下落を加速</span></b></a><br /><br />中央銀行舐めプトレードの終了。<br /><br />週末にかけて、引き続き株安相場不安は続いている一方で、より悲惨な状況になっているのがゴールド・シルバー・仮想通貨といった通貨価値毀損に賭けたトレード対象となっている資産である。<br /><br />ビットコインは結局小反発していた分全戻しを食らい、ゴールド・シルバーは2026年分の上昇を吐き出した上に、シルバーにいたっては2025年分の上昇も半分近く食いつぶしている。<br />仮想通貨は結局価格センシティブな人が多くてわーわー言われ始めている一方で、ゴールド・シルバーは騒ぐ向きが少なく、シルバーにいたってはもはや誰からも声があがっていないみたいな状態になっている。<br /><br />【ビットコインのチャート】<br /><a  href="https://livedoor.blogimg.jp/worldinvest/imgs/b/1/b1f9339a.png" title="タイトルなし" target="_blank"><img  src="https://livedoor.blogimg.jp/worldinvest/imgs/b/1/b1f9339a-s.png" width="400" height="250" border="0" alt="タイトルなし" hspace="5" class="pict"></a><br /><br /><br />【シルバーのチャート】<br /><a  target="_blank" title="タイトルなし" href="https://livedoor.blogimg.jp/worldinvest/imgs/3/c/3c8bc413.png"><img  class="pict" hspace="5" alt="タイトルなし" border="0" height="250" width="400" src="https://livedoor.blogimg.jp/worldinvest/imgs/3/c/3c8bc413-s.png"></a><br /><br /><br />なぜこのような動きになっていえるかというと、やはり通貨価値毀損トレード自体が否定されているからといったところが根源にあるだろうと思われる。<br />以前のブログ記事にも書いたが、2026年2月時点ぐらいでどう考えても通貨価値毀損トレードが行き過ぎていて、これは少しでも通貨価値毀損シナリオに変更が生じると危ういのではないかと書いてきた。<br /><br />【過去参考記事】<br /><h2  class="article-title entry-title" style="height: 27.3333px; clear: left; margin: 0px; font-size: 19.2px; padding: 3px 0px; color: rgb(51, 51, 51); font-family: Verdana, sans-serif;"><a  href="https://muragoe-makoto.blog.jp/archives/90329721.html" title="個別記事ページへ" rel="bookmark" style="color: rgb(36, 36, 36); margin: 0px; padding: 0px; text-decoration: none;">通貨価値毀損ヘッジトレードに行き過ぎ感</a></h2><br />そして、そのアンワインド要因は結局米国金融政策によって発生してしまった。<br />通貨価値毀損＝インフレになるわけなので、それが続くのであれば利上げせないかんよねという話になるわけで、2026年2月時点では米国では3%ぐらいまで利下げされると見られていたところから、今は4.75%まで利上げされると、金利見通しが1.75%も変わってしまったことから、通貨価値毀損トレードに全ベットしていた人達の中央銀行舐めプ姿勢に打撃が加えられる形となった。<br />しかも、どうやらこの金利見通しは当面変わらなそうなので、そうなると過剰にキャピタルゲイン目当てに積まれたポジションは追い込まれてきているのである。<br /><br />ちなみにこの通貨価値毀損トレードで一番ファンダメンタルズがマシなのはゴールドである。<br />諸外国の外貨準備高積み上げにおいてゴールドは地位があり、下がれば積み増し買いが期待できるので、安値で買って含み益がたっぷりある人は過度な不安は必要ないが、高値掴みした人は下記過去記事の観点で見てもまだそこまで割安感はなく、当面含み損の解消は無理だろう。<br /><br />【過去参考記事】<br /><a  href="https://note.com/makotomuragoe/n/n23a6a67248cc" target="_blank" title=""><b><span  style="font-size: 125%;">価値判断基準の難しいゴールドの割高・割安を「多くの人が考える常識」から判断する</span></b></a><br /><br />シルバーのファンダメンタルズはゴールドと比べると非常に弱い。<br />シルバーを喜んで買うやつらなんて、基本的には米国の一部投機家ぐらいしかおらず、しかもシルバーが高値にいた時はサムスンSDIが銀を大量消費するバッテリーを開発しただの大嘘が蔓延して、それを根拠に買っていた馬鹿が大量出現したことから、ゴールドと比べると極めて需給が悪いことは明らかだ。<br /><br />仮想通貨も、一番安定的と見られているビットコインが多くの人の期待を裏切って全戻ししている時点で、極めてファンダメンタルズが逆風になっていることが確認できるだろう。<br />仮想通貨に至ってはアンチマネロンの規制強化・AI台頭によるハッキングリスクの増大・トランプ共和党の中間選挙大敗北で仮想通貨関連促進法案の成立目途が立たなくなったなど、プラス要素が消えただけでなく、次々とネガティブ要素が後ろから積まれている状態である。<br />しかも高値ではトランプ依存する形で、クソ企業の一発逆転ツールとして負債でビットコインを買うというやらかしをやってしまい、これを考慮すると完全ブーム終了なので、下記過去記事のような動きになる確率の方が高いように思う。<br /><br />【過去参考記事】<br /><a  href="https://note.com/makotomuragoe/n/ne8b98a5eb6e9" target="_blank" title=""><b><span  style="font-size: 125%;">ブームからバブル崩壊したセクター・個別銘柄が最低でもピークから75%株価が下落する理由</span></b></a><br /><br />まあいずれにせよ、通貨価値毀損は無限に続くので中央銀行を舐めプしたトレードをすれば儲かるといった思惑から、何年も先の通貨価値毀損分まで織り込むような過激トレードをして、それに対応した利上げによって罰さられている状況なので、個人的にも下がるかどうかはわからないが上がる可能性は低いとしてこの分野への深入りは避けていた。<br />なぜこのような相場の動きになるのか不思議に思っている人がおそらくまだまだ多数だと思われるので、当面この分野にお金を張っても、下がるかどうかはわからないが、他資産と比べて劣後する価格動向にしかならない可能性が高いわけで、個人的には当面出番なしだろうと思う。<br />少なくとも一般メディアでAI株安の影響を受けていると、利上げの影響は一時的とかそういう解説が出ている間は、このような根源的原因に多くの人が辿り着いていないことを意味するので、その間は価格的にはわからないが、心理的には割高感的なものが続くのではないかと思う。<br />&nbsp; &nbsp; &nbsp;<br  style="caret-color: rgb(17, 187, 255);"><span  style="font-size: 125%;"><span  style="caret-color: rgb(17, 187, 255);"><b><a  href="https://twitter.com/Makoto_Mura" target="_blank" title="">日々金融市場で思ったことや金融データをつぶやいている村越誠のXはこちらのリンクをクリック</a></b></span></span><br />&nbsp;<br /><a  title="" target="_blank" href="https://muragoeinvest.com/"><b><span  style="font-size: 125%;">独自ブルベア指数やお薦め投資関連書籍はこちらのリンクをクリック</span></b></a>', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (692, 17, 'https://manmani.net/?p=66927', 'https://manmani.net/?p=66927', '西千葉レジデンス アベニュー　第3期4次・先着順の価格と間取り　68㎡の3LDKが5200万円台～', 'mansionmania', unixepoch() * 1000 - 111559000, '<p>西千葉レジデンス アベニュー、現在は期分け販売と先着順販売が混在、Ⅰ工区の販売後半戦に入った辺りです。(完売まではまだ時間がかかります) 2026年5月29日にカスミ西千葉店がオープン、同年7月1日にキャンパスパークが開...</p>
<p>The post <a href="https://manmani.net/?p=66927">西千葉レジデンス アベニュー　第3期4次・先着順の価格と間取り　68㎡の3LDKが5200万円台～</a> first appeared on <a href="https://manmani.net"></a>.</p>', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (788, 4, 'https://inside.java/2026/11/11/withdraw-primitive-patterns-preview/', 'https://inside.java/2026/11/11/withdraw-primitive-patterns-preview/', 'Withdrawing the Primitive Patterns Preview Feature', 'Angelos Bimpoudis', unixepoch() * 1000 - 381327000, '<p>We have decided to cease development of Primitive Types in Patterns, instanceof, and switch. The draft JEP https://openjdk.org/jeps/8393282 that would have been the sixth preview of this feature will be withdrawn, and the feature will be removed from JDK 28.</p>', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (867, 8, 'tag:blog.golang.org,2013:blog.golang.org/17years', 'https://go.dev/blog/17years', 'Go Turns 17', 'Austin Clements, for the Go team', unixepoch() * 1000 - 467727000, '
<div id="blog"><div id="content">
  <div id="content">

    <div class="Article" data-slug="/blog/17years">
    
    <h1 class="small"><a href="/blog/">The Go Blog</a></h1>
    

    <h1>Go Turns 17</h1>
      
      <p class="author">
      Austin Clements, for the Go team<br>
      10 November 2026
      </p>
      

      
      

      <div class=''markdown''>
<img src="17years/go17.png" alt="The Go gopher popping out of a 17th birthday cake" width="480" height="270" style="display: block; max-width: 100%; height: auto; margin: 1.5em auto; border-radius: 6px;">
<p>Today, November 10th, we celebrate the 17th anniversary of Go’s <a href="https://opensource.googleblog.com/2009/11/hey-ho-lets-go.html" rel="noreferrer" target="_blank">open source
release</a>!</p>
<p>Over the past year, we released <a href="/blog/go1.26">Go 1.26 in February</a> and <a href="/blog/go1.27">Go 1.27
in August</a>, alongside a steady stream of releases across our
<a href="https://pkg.go.dev/golang.org/x" rel="noreferrer" target="_blank"><code>golang.org/x</code></a> libraries and developer tools.
Meanwhile, the pace of change across the software industry continues to
accelerate, driven by shifting hardware, evolving security threats, and the
rapid rise of AI-assisted development and agentic systems.</p>
<p>In a tumultuous time for the industry, Go aims to be a steady hand on the
tiller. Our goal is to keep Go grounded in its foundational principles of
simplicity, reliability, efficiency, and an unwavering commitment to
<a href="/doc/go1compat">compatibility</a>, while adapting to modern hardware, production
workloads, and developer workflows. Increasingly, our investments serve a <em>dual
purpose</em>: what helps human engineers write, understand, and maintain reliable Go
code at scale also provides the guardrails and authoritative context that AI
coding assistants and agents need to be effective.</p>
<h2 id="core-language-and-library-improvements">Core language and library improvements</h2>
<p>In the language itself, Go 1.26 and 1.27 addressed several long-standing
restrictions in generics and everyday Go syntax, guided by years of real-world
experience. When generics first landed in Go 1.18, methods could not declare
their own type parameters, which sometimes forced awkward package-level
functions and &ldquo;inside-out&rdquo; nested calls. Go 1.27 introduced <a href="/blog/generic-methods">generic
methods</a> on non-interface types (such as the new
<a href="/pkg/math/rand/v2#Rand.N"><code>Rand.N</code></a> method in <code>math/rand/v2</code>),
allowing APIs to stay naturally organized on types and enabling readable method
chaining. Together with support for self-referential type constraints in Go 1.26
and broader type inference for generic function values in Go 1.27, generics in
Go feel more complete and natural than ever.</p>
<p>Alongside generics, two refinements to value construction make everyday Go code
cleaner and more concise. Go 1.26 extended the built-in <code>new</code> function to
<a href="/doc/go1.26#language">accept an initial value expression</a>, allowing <code>new(42)</code>
or <code>new(&quot;go1.26&quot;)</code> without the ubiquitous <code>newInt</code>-style helper functions used
to populate optional pointer fields in JSON and protocol buffer structs. And in
Go 1.27, struct literal keys can <a href="/doc/go1.27#language">refer directly to fields of embedded or nested
structs</a>, reducing boilerplate in composite literals.</p>
<p>In the standard library, our focus has been on evolving Go’s &ldquo;production stack&rdquo;
and eliminating subtle operational traps. Few packages are as central to that as
<code>encoding/json</code>, which has been a mainstay of Go since before Go 1.0. While its
core model has held up remarkably well for over 15 years, tighter JSON standards
and security expectations have turned some of its original defaults into
interoperability and security hazards, such as silently accepting invalid UTF-8
or duplicate object keys and matching struct fields case-insensitively. At
the same time, its buffered design prevented true streaming and limited
performance. Addressing these issues while upholding Go’s compatibility promise
for the millions of existing programs that depend on <code>encoding/json</code> meant
designing a new major version of the package.</p>
<p>Six years in the making, the new <a href="/pkg/encoding/json/v2"><code>encoding/json/v2</code></a> and
<a href="/pkg/encoding/json/jsontext"><code>encoding/json/jsontext</code></a> packages reached general
availability in Go 1.27. Driven by Joe Tsai, Daniel Martí, and contributors from
across the Go community, this <a href="/blog/jsonv2">modern JSON API</a> brings safer,
stricter defaults, flexible caller- and type-specified customization, and up to
10× faster unmarshaling, while cleanly separating high-level semantic marshaling
(<code>json/v2</code>) from low-level, reflection-free syntactic streaming (<code>jsontext</code>).
Crucially, we didn’t leave existing code behind: the original
<a href="/pkg/encoding/json"><code>encoding/json</code></a> package is now implemented entirely in
terms of <code>v2</code> under the hood. Existing <code>v1</code> callers get faster unmarshaling
simply by upgrading, and packages using <code>v1</code> and <code>v2</code> interoperate seamlessly so
that the ecosystem can migrate gradually without flag days.</p>
<p>We’ve also brought new production diagnostics to Go’s concurrency primitives.
Concurrency is one of Go’s greatest strengths, but goroutines accidentally left
blocked on abandoned channels or locks can silently leak memory and CPU in
long-running services, and traditional goroutine profiles cannot distinguish
leaked goroutines from ones legitimately waiting for work. First previewed in Go
1.26 and now generally available in Go 1.27, the new <a href="/blog/goroutine-leak-profiles">goroutine leak
profiler</a> (<code>goroutineleak</code> in <code>runtime/pprof</code> and
<code>/debug/pprof/goroutineleak</code> in <code>net/http/pprof</code>) solves this for production
services. Contributed by Vlad Saioc and Uber’s Programming Systems team,
building on academic research with Aarhus University and Washington University
in St. Louis, the profiler repurposes the garbage collector’s reachability phase
to identify goroutines blocked on concurrency primitives that no runnable
goroutine can ever reach. That allows it to pinpoint leaks in production with
near-zero false positives and zero overhead when not in use.</p>
<p>In <code>net/http</code>, closing an HTTP/1 response body with even a single unread
byte—such as a trailing newline left behind by a JSON decoder—previously forced
the client to tear down the underlying TCP and TLS connection. Go 1.27’s HTTP
transport now <a href="/blog/http-connection-reuse">automatically drains small unread response bodies in the
background</a> on close, turning a widespread latency
footgun into up to a 5× speedup for sequential HTTP/1 requests while letting
application code stay clean and simple.</p>
<p>These releases also added several notable standard library APIs, including a
native <a href="/pkg/uuid"><code>uuid</code></a> package, a generic and type-safe
<a href="/pkg/errors#AsType"><code>errors.AsType</code></a>, and an in-memory
<a href="/pkg/net/http/httptest#NewTestServer"><code>httptest.NewTestServer</code></a> designed for
virtual-time testing with <a href="/pkg/testing/synctest"><code>testing/synctest</code></a>. Existing
packages saw significant speedups as well: <a href="/pkg/io#ReadAll"><code>io.ReadAll</code></a> now
runs twice as fast while allocating half as much memory,
<a href="/pkg/compress/flate"><code>compress/flate</code></a> compresses faster (speeding up <code>gzip</code>,
<code>zip</code>, <code>zlib</code>, and <code>png</code>), and <a href="/pkg/image/jpeg"><code>image/jpeg</code></a> has a faster,
more accurate encoder and decoder.</p>
<h2 id="making-the-most-of-modern-hardware">Making the most of modern hardware</h2>
<p>Modern CPUs look very different from the hardware Go first launched on 17 years
ago, with wide vector units and deep, non-uniform memory hierarchies. A major
focus of our runtime and compiler work is ensuring Go programs make full use of
modern silicon, both transparently when you upgrade your toolchain and through
new APIs when you need explicit control.</p>
<p>After debuting as an experiment in Go 1.25, the <a href="/blog/greenteagc">Green Tea garbage
collector</a> became the default in Go 1.26. By organizing object
marking around contiguous memory spans rather than chasing pointers across the
heap, Green Tea aligns with modern CPU memory architectures to reduce garbage
collection overhead by 10–40% in real-world workloads—and by an additional ~10%
on recent <code>amd64</code> processors using AVX-512 vector instructions during scanning.</p>
<p>Of course, the runtime shouldn’t be the only part of a Go program that can tap
into vector hardware. Without access to Single Instruction, Multiple Data (SIMD)
capabilities, compute-intensive software, from cryptography and media processing
to data analytics and AI, leaves a significant portion of modern silicon dark.
Until recently, the only way to light up that hardware in Go was by writing and
maintaining per-architecture assembly. To change that, Go 1.26 and 1.27
introduced two experimental SIMD packages: <a href="/blog/archsimd"><code>simd/archsimd</code></a>,
for low-level access to architecture-specific vector instructions on <code>amd64</code>,
<code>arm64</code> (NEON), and WebAssembly (<code>wasm</code>); and <a href="/blog/simd-experiment"><code>simd</code></a>, a
higher-level, width-agnostic API that provides portable, near-assembly
performance across architectures with automatic fallback emulation.</p>
<p>We’ve also attacked the cost of memory allocation from multiple angles. The
cheapest heap allocation is the one that never happens: in Go 1.26, the compiler
began <a href="/blog/allocation-optimizations">allocating initial slice backing stores on the
stack</a> at <code>append</code> sites—even for slices that
ultimately escape to the heap—eliminating the flurry of small heap allocations
that typically accompany slice growth. And for heap allocations more broadly, Go
1.27 introduced <a href="/blog/size-specialized-allocations">size-specialized memory
allocation</a> to speed up allocating the small
objects (such as small structs, slices, and strings) that dominate allocator
time. Generating dedicated fast-path allocator routines for size classes up to
80 bytes made small allocations up to 30% faster and improved overall
performance in allocation-heavy programs. Together with a ~30% reduction in
baseline <code>cgo</code> call overhead in Go 1.26, these improvements make Go programs
faster and leaner out of the box.</p>
<h2 id="secure-software-and-ecosystem-defense">Secure software and ecosystem defense</h2>
<p>Go’s approach to security spans the entire lifecycle of software: providing safe
APIs by design, preparing cryptography for the future, and actively defending
the live ecosystem as new threats emerge.</p>
<p>To defend against store-now, decrypt-later attacks and support the industry’s
accelerating timelines for quantum readiness, Go has continued expanding its
post-quantum cryptography support. Go 1.26 enabled hybrid post-quantum key
exchanges (<code>SecP256r1MLKEM768</code> and <code>SecP384r1MLKEM1024</code>) by default in
<code>crypto/tls</code> and added the <a href="/pkg/crypto/hpke"><code>crypto/hpke</code></a> package
(implementing RFC 9180 Hybrid Public Key Encryption, including post-quantum
hybrid KEMs). Go 1.27 followed up with the new
<a href="/pkg/crypto/mldsa"><code>crypto/mldsa</code></a> package, implementing the FIPS 204
post-quantum ML-DSA signature standard and integrating it into <code>crypto/x509</code> and
<code>crypto/tls</code>.</p>
<p>At the same time, we’ve continued hardening the standard library and runtime
against subtle classes of vulnerabilities. Most key generation and signing
functions across Go’s <code>crypto/...</code> packages now unconditionally draw from a
secure system randomness source, closing off a classic footgun where
non-cryptographic readers were accidentally passed in. Under the hood, Go 1.26
also added 64-bit heap base address randomization to harden <code>cgo</code> binaries and
introduced the experimental <a href="/pkg/runtime/secret"><code>runtime/secret</code></a> package for
eagerly erasing sensitive cryptographic temporaries from registers, stack
frames, and the heap.</p>
<p>Securing Go deployments also requires rapid vulnerability and incident response
in a fast-moving threat landscape. From the Go vulnerability database and
<a href="https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck" rel="noreferrer" target="_blank"><code>govulncheck</code></a> to our
release infrastructure, we’ve invested heavily in ecosystem defense. In October,
that preparation was put to the test during the <a href="/blog/emudhra-incident">eMudhra certificate key
disclosure incident</a>, when eight intermediate TLS and
code-signing certificates chaining to a widely trusted root CA were discovered
to use trivially weak private keys. Because Linux lacks a uniform OS-level
certificate revocation mechanism, Go’s built-in TLS verifier is the frontline
defense for millions of Linux services. Within seven and a half hours of initial
notification, the Go Security team shipped a targeted block in our first-ever
<a href="/doc/security/policy#urgent">URGENT track</a> security release (Go 1.27.3 and Go
1.26.10) alongside an updated Go vulnerability database entry so <code>govulncheck</code>
could flag affected binaries, giving Go users everything they needed to protect
their deployments before the weak keys were publicly disclosed the next morning.</p>
<h2 id="advancing-the-broader-go-platform-and-tooling">Advancing the broader Go platform and tooling</h2>
<p>Go has always been more than a compiler and standard library: it is an
end-to-end platform for software engineering. Over the past year, our work in
<a href="https://pkg.go.dev/golang.org/x/tools" rel="noreferrer" target="_blank"><code>golang.org/x/tools</code></a>, the
<a href="/gopls"><code>gopls</code> language server</a>, <a href="https://github.com/golang/vscode-go" rel="noreferrer" target="_blank"><code>vscode-go</code></a>,
and <a href="https://pkg.go.dev" rel="noreferrer" target="_blank"><code>pkg.go.dev</code></a> has focused on making that platform even
more productive for both human developers and AI coding assistants.</p>
<p>In <a href="/blog/survey2025">last fall’s Go Developer Survey</a>, the single biggest
challenge developers reported was ensuring their code follows best practices and
current Go idioms. As Go evolves while standing by its compatibility promise,
older ways of writing code continue to work alongside newer, clearer, or faster
alternatives, creating a natural drift in idioms over time. That drift has been
compounded by AI coding assistants, which gravitate toward the older patterns
that dominate their training data.</p>
<p>Go 1.26 tackled this with a <a href="/blog/gofix">complete overhaul of the <code>go fix</code>
command</a>, returning the long-dormant tool to its <a href="/blog/introducing-gofix">pre-Go 1.0
roots</a> to apply <a href="https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/modernize" rel="noreferrer" target="_blank">dozens of automatic
<em>modernizers</em></a>
across entire codebases. What <code>gofmt</code> did for stylistic consistency, modernizers
aim to do for idiomatic consistency. Available both as instant suggestions in
<code>gopls</code> and as bulk, push-button upgrades in <code>go fix</code>, modernizers simplify
existing code and help developers discover new language and library features. We
now routinely consider whether new language and library proposals should ship
with a modernizer of their own. Just as importantly, modernizers give coding
agents an immediate way to bring generated code up to date, while helping shift
the global corpus of open source Go code so that future models learn modern
idioms from the start.</p>
<p>Bespoke modernizers work well for the language and standard library, but a
centralized team can never write them for every third-party module in the
ecosystem. That’s why Go 1.26 also introduced the annotation-driven
<a href="/blog/inliner">source-level inliner</a>, the first step toward a &ldquo;self-service&rdquo;
paradigm for automated code maintenance. Any package author can now annotate a
deprecated function, type, or constant with <code>//go:fix inline</code>, and the inliner
will safely migrate callers and references via <code>go fix</code> or in the IDE, carefully
handling evaluation order, side effects, and name shadowing.</p>
<p>In the editor, we’ve made four feature-packed releases of <code>gopls</code> over the past
year (<a href="/gopls/release/v0.21.0">v0.21.0</a>, <a href="/gopls/release/v0.22.0">v0.22.0</a>,
<a href="/gopls/release/v0.23.0">v0.23.0</a>, and <a href="/gopls/release/v0.24.0">v0.24.0</a>). In
collaboration with the Dart team, we designed and proposed an open Language
Server Protocol (LSP) extension for <a href="/blog/interactive-refactoring">interactive
refactoring</a>, allowing language servers to ask
for user input through dynamic, multi-step dialogs in any supporting editor. Now
integrated into <code>gopls</code> and <code>vscode-go</code>, interactive refactoring powers
customizable struct tag addition and removal, interface implementation
(including generic interfaces) with live symbol search, and cross-package
declaration moves. Beyond refactoring, <code>gopls</code> also gained generalized package
renaming across directories, zero-configuration support for editing Go assembly
files, subexpression hover inspection, completions and inlay hints for promoted
fields, automatic <code>govulncheck</code> scanning when <code>go.mod</code> dependencies change, and
continued enhancements to its <a href="/gopls/features/mcp">built-in Model Context Protocol (MCP)
server</a> for AI coding assistants.</p>
<p>Rounding out the developer platform, in May we launched the official
<a href="/blog/pkgsite-api"><code>pkg.go.dev</code> API</a> and followed up with support for
<a href="/doc/go1.27#go-doc"><code>go doc pkg@version</code></a> in Go 1.27. Previously, developer
tools and IDE integrations had to resort to fragile web scraping to query
ecosystem metadata. Today, the <code>pkg.go.dev</code> API gives tool authors and AI coding
agents a fast, authoritative service for querying module versions, package
symbols, importers, and vulnerability data, while <code>go doc pkg@version</code> makes it
easy to pull up documentation for any version of any package right from the
command line.</p>
<h2 id="looking-ahead">Looking ahead</h2>
<p>We have an ambitious year ahead for Go.</p>
<p>On the tooling front, we’re building on the <code>pkg.go.dev</code> API, <code>gopls</code>, and <code>go fix</code> to make Go’s developer tools even more capable for both human developers
and coding agents. Following the strong community response to <code>go fix</code> and
<code>//go:fix inline</code>, we’re exploring ways to <a href="/issue/82464">expand self-service static
analysis</a>, enabling developers, package maintainers, and
organizations to easily integrate custom analyzers and domain-specific
best-practice checks directly into their development workflows. We’re also
exploring ways to surface richer package health and quality signals on
<code>pkg.go.dev</code> and through its API, helping developers and coding agents evaluate
and choose trustworthy, reliable dependencies.</p>
<p>In the language and libraries, Go 1.28 will resolve one of Go’s longest-standing
language requests by allowing <a href="/issue/12854">composite literals to omit redundant
types</a> whenever the type can be inferred from context, cutting
visual noise in deeply nested configurations, API requests, and table-driven
tests. And with recent generics refinements and <a href="/pkg/hash/maphash#Hasher">hashing
APIs</a> in place, we’ve just accepted a
swath of proposals for <a href="/issue/80590">generic collection APIs</a>—including sets,
ordered maps, and more—which will land in <code>golang.org/x/exp</code> over the next few
weeks so the community can try them out and share feedback ahead of future
standard library inclusion.</p>
<p>Under the hood, we’re working hard to graduate a large subset of the <code>simd</code> and
<code>simd/archsimd</code> packages (covering <code>amd64</code>, <code>arm64</code> NEON, and <code>wasm</code>) in Go
1.28, with further expansions and <code>arm64</code> scalable vector (SVE) support targeted
for Go 1.29. Amid the global RAM crunch, reducing Go’s memory footprint is also
one of our major priorities for the coming year.</p>
<p>In the toolchain, Go 1.28 will increase build parallelism by <a href="/issue/15734">writing compiler
export data early</a> and streamline static analysis by <a href="/issue/79427">decoupling
tool export data from the compiler</a>. Looking further out, we’re
working to support <a href="/issue/81450"><code>cgo</code> builds without requiring a C toolchain</a>,
and we’re kicking the tires on WebAssembly’s early-stage stack-switching
extension, which is already showing promising improvements in Go Wasm
performance and binary size.</p>
<p>Finally, ensuring Go stands the test of time means scaling not just our
technology, but the open source project itself. Over the past year, some of Go’s
most impactful advances, including <code>encoding/json/v2</code> and the <code>goroutineleak</code>
profile, were driven by or built in close partnership with contributors outside
Google. To better support our growing ecosystem and contributor base, we’re
working to bridge the gap between Go maintainers at Google and our broader
community, and to diversify Go’s technical stewardship. That includes
<a href="/issue/80580">restructuring the proposal process</a> to improve throughput, give
the community clearer visibility into the process and input into prioritization,
and formally involve community contributors in triage and review. Beyond
proposals, we are building a clearer contributor ladder to empower proven
contributors with greater autonomy, decision-making privileges, and maintenance
responsibilities, and opening up maintainer summits and day-to-day
communications to trusted contributors from our amazing community.</p>
<p>Seventeen years in, Go is thriving because of the people who use it, build with
it, and contribute to it every day. Thank you to everyone in the Go community
for being part of this journey, and we wish you all the best in the year ahead!</p>
</div>

    </div>

    
    <div class="Article prevnext">
    
    
      
        <p>
        
        
          
            <b>Previous article: </b><a href="/blog/jsonv2">A new Go API for JSON</a><br>
          
        
        <b><a href="/blog/all">Blog Index</a></b>
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
      
    
    </div>
    

  </div>
</div>

<script src="/js/play.js"></script>

', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (1068, 3, 'https://auth0.com/blog/authentication-and-authorization-what-s-new-in-net-11/', 'https://auth0.com/blog/authentication-and-authorization-what-s-new-in-net-11/', 'Authentication and Authorization: What''s New in .NET 11', 'Andrea Chiarelli', unixepoch() * 1000 - 554127000, 'Learn what’s new in .NET 11 regarding authentication and authorization.', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (1800, 65, 'https://zenn.dev/yasuakiomokawa/articles/de83bb4c4ea928', 'https://zenn.dev/yasuakiomokawa/articles/de83bb4c4ea928', 'フロントエンドのフレームワークを、安全に段階的に入れ替える', 'Yasuaki Omokawa', unixepoch() * 1000 - 96155000, 'この記事の想定読者

React などで書いた画面を、別の framework へ少しずつ移したいエンジニア
移行の計画を承認する立場で、「作業がどこまで安全で、途中で止めたらどうなるのか」を判断したいマネージャー

framework の名前は例として出します。移す先が Vue でも Svelte でも、考え方は同じです。
読み方の目安です。

エンジニアの方: 「この形が使える前提」で自分のアプリに当てはまるかを確かめてから、「やり方 1〜3」と「feature flag」へ進んでください
マネージャーの方: 「サマリー」のあと、「マネージャー向け」の節だけでも判断に要ることが分...', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (2319, 91, 'https://aadojo.alterbooth.com/entry/2026/11/15/175527', 'https://aadojo.alterbooth.com/entry/2026/11/15/175527', 'GitHub CopilotのBYOKでローカルLLMを使う ～Foundry Localで実機検証～ | Alternative Architecture DOJO', NULL, unixepoch() * 1000 - 3600000, 'GitHub Copilotで利用できるAIモデルは、GitHubが提供するモデルだけではありません。 VS CodeのBYOK（Bring Your Own Key）を使えば、クラウド上のAIサービスだけでなく、自分のPC上で動作するローカルLLMも追加できます。 今回は、Microsoft の Foundry Local を使ってWindows PC上にローカルLLM環境を構築し、Phi-4-miniをGitHub Copilotのチャットから利用してみます。 また、実際にローカルで推論が行われていることを確認するとともに、企業でGitHub Copilotを利用する場合のBYOKの管理ポ…', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (2321, 91, 'https://zenn.dev/ncdc/articles/8cfbf2d20eec93', 'https://zenn.dev/ncdc/articles/8cfbf2d20eec93', 'MCP Appsの進化がすごい！Claude.aiが「app tools」に対応したので試してみた | NCDC テックブログのフィード', 'いばらき', unixepoch() * 1000 - 77488000, 'はじめにClaude.ai（Web版のClaude）が最近対応したMCP Appsの新機能「app tools」を試してみました。MCP AppsはMCPサーバーの拡張で、AIとのチャットの中に独自の画面を出すことができます。しかし、あくまでMCPサーバーなので、Claudeが画面に対してできることは、ツールを呼んで画面を開くことだけでした。「さっき開いた画面のここを変更して」と頼んでも、開いている画面には手を出せず、別の画面が開いてしまいました。今までは。2026年11月11日に、Claude.aiがMCP Appsの新機能「app tools」に対応しました。https...', unixepoch() * 1000);
INSERT INTO entries (id, feed_id, guid, url, title, author, published_at, content_html, created_at) VALUES (3860, 13, 'https://engineering.atspotify.com/?p=31BrflfI7gi4xKTIY3gvyK', 'https://engineering.atspotify.com/2026/11/ai-product-management-at-spotify-a-view-from-three-angles/', 'AI Product Management at Spotify: A View From Three Angles', 'Spotify Engineering', unixepoch() * 1000 - 489712000, '<p>Almost every article or podcast about product management and AI refers to "the AI PM" as one job. But what...</p>
<p>The post <a href="https://engineering.atspotify.com/2026/11/ai-product-management-at-spotify-a-view-from-three-angles/">AI Product Management at Spotify: A View From Three Angles</a> appeared first on <a href="https://engineering.atspotify.com">Spotify Engineering</a>.</p>', unixepoch() * 1000);
