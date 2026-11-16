import { describe, expect, it } from 'vitest'
import {
  extractBlocks,
  isValidTranslation,
  parseFragment,
  type Translate,
  translateHtml,
} from './blocks.ts'

const sources = (html: string) =>
  extractBlocks(parseFragment(html).body).map(b => b.source)

function fakeTranslator(answers: Record<string, string | string[]>) {
  const calls: string[] = []
  const translate: Translate = async (source, attempt) => {
    calls.push(source)
    const answer = answers[source]
    if (answer === undefined) return null
    return Array.isArray(answer) ? (answer[attempt] ?? null) : answer
  }
  return { translate, calls }
}

describe('extractBlocks', () => {
  it('sends innermost text blocks with numbered links and backticked code', () => {
    expect(
      sources(`
<h2>Getting <em>started</em></h2>
<p>Read <a href="https://go.dev/doc">the docs</a> and run <code>go test</code>.</p>
<ul><li>One <a href="/a">a</a></li><li>Two</li></ul>
<blockquote><p>Quoted</p></blockquote>
<table><tr><th>Key</th><td>Value</td></tr></table>
<figure><img src="x.png" alt="diagram"><figcaption>A diagram</figcaption></figure>`),
    ).toEqual([
      'Getting [started](1)',
      'Read [the docs](1) and run `go test`.',
      'One [a](1)',
      'Two',
      'Quoted',
      'Key',
      'Value',
      'A diagram',
    ])
  })

  it('sends text that sits beside nested blocks as its own block', () => {
    expect(
      sources(
        '<ul><li>Parent <a href="/p">item</a><ul><li>Child item</li></ul></li></ul><div>Intro<p>Para</p>Tail</div>',
      ),
    ).toEqual(['Parent [item](1)', 'Child item', 'Intro', 'Para', 'Tail'])
  })

  it('marks emphasis like links, unless it wraps or sits in a link', () => {
    expect(
      sources(
        '<p>A <strong>bold</strong> and <em>new</em> idea.</p><p><b>See <a href="/x">x</a></b></p><p><a href="/y"><i>y</i></a> z</p>',
      ),
    ).toEqual(['A [bold](1) and [new](2) idea.', 'See [x](1)', '[y](1) z'])
  })

  it('never sends code blocks, scripts, or media', () => {
    expect(
      sources(`
<pre><code>func main() {}</code></pre>
<script>alert(1)</script>
<svg><text>label</text></svg>
<video src="v.mp4">fallback text</video>
<iframe src="https://example.com"></iframe>
<p><code>only code</code></p>
<p>Real text</p>`),
    ).toEqual(['Real text'])
  })
})

describe('isValidTranslation', () => {
  const [block] = extractBlocks(
    parseFragment(
      '<p>See <a href="/x">x</a>, <a href="/y">y</a> and <code>z()</code>.</p>',
    ).body,
  )
  if (!block) throw new Error('no block')

  it('accepts Japanese output keeping every link and code span once', () => {
    expect(isValidTranslation(block, '[y](2)と[x](1)と`z()`を参照。')).toBe(
      true,
    )
  })

  it.each([
    ['a link is dropped', '[x](1)と`z()`を参照。'],
    ['a link is duplicated', '[x](1)と[x](1)と[y](2)と`z()`を参照。'],
    ['code is lost', '[x](1)と[y](2)を参照。'],
    ['code is changed', '[x](1)と[y](2)と`z ()`を参照。'],
    ['output is not Japanese', 'See [x](1), [y](2) and `z()`.'],
  ])('rejects output when %s', (_, output) => {
    expect(isValidTranslation(block, output)).toBe(false)
  })

  const only = (html: string) => {
    const [first] = extractBlocks(parseFragment(html).body)
    if (!first) throw new Error('no block')
    return first
  }

  it.each([
    ['<h2>Acknowledgements</h2>', '謝辞'],
    ['<h2>Case study</h2>', '事例紹介'],
    ['<h1>Go Turns 17</h1>', 'Go 17周年'],
    [
      '<p>By <a href="/y">Yongce Li</a>, <a href="/a">Afshine Amidi</a>.</p>',
      '[Yongce Li](1), [Afshine Amidi](2) 著。',
    ],
  ])('accepts Japanese without kana for %s', (html, output) => {
    expect(isValidTranslation(only(html), output)).toBe(true)
  })

  it.each([
    ['Go Turns 17', 'Go Turns 17'],
    ['Wi-Fi.', 'Wi-Fi。'],
  ])('rejects an English echo of %s', (source, output) => {
    expect(isValidTranslation(only(`<p>${source}</p>`), output)).toBe(false)
  })
})

describe('translateHtml', () => {
  it('restores links with their attributes and code into the original markup', async () => {
    const { translate } = fakeTranslator({
      'Read [the docs](1) and run `go test`.':
        '[ドキュメント](1)を読み、`go test`を実行する。',
    })
    const { html, stats } = await translateHtml(
      '<p class="lead">Read <a href="https://go.dev/doc#intro" rel="nofollow">the docs</a> and run <code>go test</code>.</p><pre><code>go test ./...</code></pre>',
      translate,
    )
    expect(html).toBe(
      '<p class="lead"><a href="https://go.dev/doc#intro" rel="nofollow">ドキュメント</a>を読み、<code>go test</code>を実行する。</p><pre><code>go test ./...</code></pre>',
    )
    expect(stats).toEqual({ blocks: 1, translated: 1, keptEnglish: 0 })
  })

  it('keeps an image that shares a paragraph with text', async () => {
    const { translate } = fakeTranslator({ 'A cat.': '猫です。' })
    const { html } = await translateHtml(
      '<p><img src="cat.png" alt="cat"> A cat.</p>',
      translate,
    )
    expect(html).toBe('<p><img src="cat.png" alt="cat">猫です。</p>')
  })

  it('retries a broken translation once, then keeps the English block', async () => {
    const { translate, calls } = fakeTranslator({
      'Fixed on retry [x](1).': [
        'リンクが消えた。',
        '再試行で[x](1)が直った。',
      ],
      'Always broken.': ['Always broken.', 'Still English.'],
    })
    const { html, stats } = await translateHtml(
      '<p>Fixed on retry <a href="/x">x</a>.</p><p>Always broken.</p>',
      translate,
    )
    expect(html).toBe(
      '<p>再試行で<a href="/x">x</a>が直った。</p><p>Always broken.</p>',
    )
    expect(stats).toEqual({ blocks: 2, translated: 1, keptEnglish: 1 })
    expect(calls).toHaveLength(4)
  })

  it('translates text beside a nested list without touching the list', async () => {
    const { translate } = fakeTranslator({
      'Parent item': '親の項目',
      'Child item': '子の項目',
    })
    const { html, stats } = await translateHtml(
      '<ul><li>Parent item\n<ul><li>Child item</li></ul></li></ul>',
      translate,
    )
    expect(html).toBe('<ul><li>親の項目<ul><li>子の項目</li></ul></li></ul>')
    expect(stats).toEqual({ blocks: 2, translated: 2, keptEnglish: 0 })
  })

  it('restores emphasis around the translated words', async () => {
    const { translate } = fakeTranslator({
      'A [bold](1) and [new](2) idea.': '[大胆](1)で[新しい](2)考え。',
    })
    const { html } = await translateHtml(
      '<p>A <strong class="x">bold</strong> and <em>new</em> idea.</p>',
      translate,
    )
    expect(html).toBe(
      '<p><strong class="x">大胆</strong>で<em>新しい</em>考え。</p>',
    )
  })

  it('keeps the translation when the model drops an emphasis but not a link', async () => {
    const { translate } = fakeTranslator({
      'A [bold](1) [link](2).': ['大胆な[リンク](2)。', '大胆な[リンク](2)。'],
      'A [bold](1) end.': ['大胆な終わり。'],
    })
    const { html, stats } = await translateHtml(
      '<p>A <b>bold</b> <a href="/l">link</a>.</p><p>A <b>bold</b> end.</p>',
      translate,
    )
    expect(html).toBe(
      '<p>大胆な<a href="/l">リンク</a>。</p><p>大胆な終わり。</p>',
    )
    expect(stats.translated).toBe(2)
  })

  it('escapes markup the model writes as text', async () => {
    const { translate } = fakeTranslator({ Hello: '<b>こんにちは</b>' })
    const { html } = await translateHtml('<p>Hello</p>', translate)
    expect(html).toBe('<p>&lt;b&gt;こんにちは&lt;/b&gt;</p>')
  })

  it('translates a bare text fragment without block markup', async () => {
    const { translate } = fakeTranslator({ 'Just a summary.': '要約です。' })
    expect((await translateHtml('Just a summary.', translate)).html).toBe(
      '要約です。',
    )
  })
})
