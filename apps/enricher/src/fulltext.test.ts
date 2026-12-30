import { EntryId } from '@feed-reader/shared/entries'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPageFetcher } from './fulltext.ts'
import { pdfOf } from './testing/pdf.ts'

const figureUrl = (id: string) => `https://reader.example/figures/${id}`

function site(pages: Record<string, () => Response>) {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input)
    return pages[url]?.() ?? new Response('', { status: 404 })
  })
}

const html = (body: string) => () =>
  new Response(`<!doctype html><html><body>${body}</body></html>`, {
    headers: { 'Content-Type': 'text/html' },
  })
const pdf = (pageContents: string[]) => () =>
  new Response(pdfOf(pageContents), {
    headers: { 'Content-Type': 'application/pdf' },
  })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  vi.setTimerTickMode('nextTimerAsync')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('全文の取得 createPageFetcher', () => {
  it('紹介文だけのページに PDF が 1 つあれば、PDF の本文と図を全文にする', async () => {
    site({
      'https://a.example/post': html(
        '<article><p>Gold stood out as an unreliable diversifier this year.</p><p>Full note: <a href="/note.pdf">note</a></p></article>',
      ),
      'https://a.example/note.pdf': pdf([
        `BT /F1 10 Tf 50 600 Td (Gold stood out as an unreliable diversifier this year & last.) Tj ET
         q 200 0 0 200 50 350 cm /Im1 Do Q
         BT /F1 10 Tf 50 300 Td (Once the crowd leaves, gold regains its diversifying properties.) Tj ET`,
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/post',
    })

    expect(outcome).toEqual({
      kind: 'extracted',
      html: expect.stringMatching(
        /^<p>Gold stood out as an unreliable diversifier this year &#38; last\.<\/p><figure><img src="https:\/\/reader\.example\/figures\/[0-9a-f]{32}" width="500" height="500" alt=""><\/figure><p>Once the crowd leaves, gold regains its diversifying properties\.<\/p><p><a href="https:\/\/a\.example\/note\.pdf">PDF<\/a><\/p>$/,
      ),
      figures: [
        {
          id: expect.stringMatching(/^[0-9a-f]{32}$/),
          webp_base64: expect.stringMatching(/^UklGR/),
        },
      ],
      publishedAt: null,
    })
  })

  it('記事の URL が PDF なら、その本文を全文にする', async () => {
    site({
      'https://a.example/note.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (Gold failed as a diversifier.) Tj ET',
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/note.pdf',
    })

    expect(outcome).toEqual({
      kind: 'extracted',
      html: '<p>Gold failed as a diversifier.</p><p><a href="https://a.example/note.pdf">PDF</a></p>',
      figures: [],
      publishedAt: null,
    })
  })

  it('本文の外に PDF があれば、記事の URL の名前を含むものだけを本編として使う', async () => {
    site({
      'https://a.example/insights/election-reflections': html(
        '<article><p>The election is reshaping policy.</p></article><div><a href="/pdfs/privacy.pdf">Privacy</a><a href="/pdfs/election-reflections/report.pdf">Read Report</a></div>',
      ),
      'https://a.example/pdfs/privacy.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (This privacy statement is longer than the page that links to it.) Tj ET',
      ]),
      'https://a.example/pdfs/election-reflections/report.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (The full report explains how the election is reshaping policy.) Tj ET',
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/insights/election-reflections',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: '<p>The full report explains how the election is reshaping policy.</p><p><a href="https://a.example/pdfs/election-reflections/report.pdf">PDF</a></p>',
    })
  })

  it('本文の外に利用規約の PDF しかなければ、ページの本文を全文にする', async () => {
    site({
      'https://a.example/insights/election-reflections': html(
        '<article><p>The election is reshaping policy.</p></article><div><a href="/pdfs/privacy.pdf">Privacy</a></div>',
      ),
      'https://a.example/pdfs/privacy.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (This privacy statement is longer than the page that links to it.) Tj ET',
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/insights/election-reflections',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: expect.stringContaining('The election is reshaping policy.'),
    })
  })

  it('記事のページのメタデータから公開日を抽出する', async () => {
    site({
      'https://a.example/post': () =>
        new Response(
          '<!doctype html><html><head><meta property="article:published_time" content="2026-11-10"></head><body><article><p>Capital markets are changing.</p></article></body></html>',
          { headers: { 'Content-Type': 'text/html' } },
        ),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({ id: EntryId.parse(7), url: 'https://a.example/post' })

    expect(outcome).toMatchObject({ publishedAt: Date.UTC(2026, 10, 10) })
  })

  it('メタデータの公開日が年だけなら、日付だけを表示した箇所を公開日にする', async () => {
    site({
      'https://a.example/post': () =>
        new Response(
          '<!doctype html><html><head><meta property="article:published_time" content="2022"></head><body><article><p>Debt rose from March 1, 2020 onward.</p><p>July 27, 2022</p></article></body></html>',
          { headers: { 'Content-Type': 'text/html' } },
        ),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({ id: EntryId.parse(7), url: 'https://a.example/post' })

    expect(outcome).toMatchObject({ publishedAt: Date.UTC(2022, 6, 27) })
  })

  it('PDF の冒頭の題名は、記事のタイトルと重複するので全文に含めない', async () => {
    site({
      'https://a.example/note.pdf': pdf([
        `BT /F1 18 Tf 50 700 Td (Crowding) Tj ET
         BT /F1 10 Tf 50 600 Td (Gold failed as a diversifier.) Tj ET
         BT /F1 18 Tf 50 560 Td (Outlook) Tj ET
         BT /F1 10 Tf 50 520 Td (The crowd may return next year.) Tj ET`,
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({ id: EntryId.parse(7), url: 'https://a.example/note.pdf' })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: '<p>Gold failed as a diversifier.</p><h2>Outlook</h2><p>The crowd may return next year.</p><p><a href="https://a.example/note.pdf">PDF</a></p>',
    })
  })

  it('本文が十分に長いページは、PDF へのリンクがあってもページの本文を全文にする', async () => {
    site({
      'https://a.example/post': html(
        `<article><p>${'The page has the whole article. '.repeat(70)}</p><p><a href="/note.pdf">note</a></p></article>`,
      ),
      'https://a.example/note.pdf': pdf([
        `BT /F1 10 Tf 14 TL 50 750 Td ${'(The appendix has long tables, and this line is one of the rows.) Tj T* '.repeat(50)} ET`,
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/post',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: expect.stringContaining('The page has the whole article.'),
    })
  })

  it('PDF が 2 つ以上あるページは、どれが本編か決められないのでページの本文を全文にする', async () => {
    site({
      'https://a.example/post': html(
        '<article><p>Two reports are out today.</p><p><a href="/one.pdf">one</a> <a href="/two.pdf">two</a></p></article>',
      ),
      'https://a.example/one.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (The first report is much longer than the page that links to it.) Tj ET',
      ]),
      'https://a.example/two.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (The second report is much longer than the page that links to it.) Tj ET',
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/post',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: expect.stringContaining('Two reports are out today.'),
    })
  })

  it('robots.txt が PDF を禁止していれば、ページの本文を全文にする', async () => {
    site({
      'https://a.example/robots.txt': () =>
        new Response('User-agent: *\nDisallow: /files/'),
      'https://a.example/post': html(
        '<article><p>The note is out today.</p><p><a href="/files/note.pdf">note</a></p></article>',
      ),
      'https://a.example/files/note.pdf': pdf([
        'BT /F1 10 Tf 50 600 Td (The note is much longer than the page that links to it.) Tj ET',
      ]),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/post',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: expect.stringContaining('The note is out today.'),
    })
  })

  it('書籍のように 60 ページを超える PDF は使わず、ページの本文を全文にする', async () => {
    site({
      'https://a.example/post': html(
        '<article><p>The book is out today.</p><p><a href="/book.pdf">book</a></p></article>',
      ),
      'https://a.example/book.pdf': pdf(
        Array<string>(61).fill(
          'BT /F1 10 Tf 50 400 Td (The book is much longer than the page that links to it.) Tj ET',
        ),
      ),
    })

    const outcome = await createPageFetcher(
      'test-agent',
      figureUrl,
    )({
      id: EntryId.parse(7),
      url: 'https://a.example/post',
    })

    expect(outcome).toMatchObject({
      kind: 'extracted',
      html: expect.stringContaining('The book is out today.'),
    })
  })
})
