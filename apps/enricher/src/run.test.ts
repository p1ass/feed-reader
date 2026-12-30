import type { CompleteRequest, LeasedEntry } from '@feed-reader/shared/enrich'
import { EntryId } from '@feed-reader/shared/entries'
import { describe, expect, it, vi } from 'vitest'
import type { WorkerApi } from './api.ts'
import type { Plamo } from './plamo.ts'
import { type ArticleReport, type RunDeps, run } from './run.ts'

function fakeWorker(batches: LeasedEntry[][]) {
  const completed = new Map<number, CompleteRequest>()
  const failed = new Map<number, string>()
  const api = {
    lease: async () => batches.shift() ?? [],
    complete: async (id: number, result: CompleteRequest) => {
      completed.set(id, result)
    },
    fail: async (id: number, error: string) => {
      failed.set(id, error)
    },
  } as unknown as WorkerApi
  return { api, completed, failed }
}

function fakePlamo(translate: (source: string, context: string) => string) {
  return {
    usage: { requests: 0, predicted: 0, ms: 0 },
    translate: async (source: string, context: string) =>
      translate(source, context),
  } as unknown as Plamo
}

const noFullText: RunDeps['fullText'] = async () => ({
  kind: 'skipped',
  reason: 'test',
})

describe('加工の実行 run', () => {
  it('翻訳の対象期間内に公開された英語の記事はタイトルと本文を翻訳する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Fresh English post',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html: '<p>Fresh English post body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)).toMatchObject({
      lang: 'en',
      title_ja: 'やく:Fresh English post',
      content_ja_html: '<p>やく:Fresh English post body text.</p>',
    })
  })

  it('ページから登録したフィードの記事は、古くても翻訳し、抽出した公開日を報告する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: 'https://a.example/paper',
          title: 'Old research paper',
          feed_title: 'Library',
          feed_source: 'page',
          published_at: Date.UTC(2017, 7, 1),
          content_html: null,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: async () => ({
          kind: 'extracted',
          html: '<p>Trends persist in markets.</p>',
          figures: [],
          publishedAt: Date.UTC(2017, 7, 9),
        }),
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)).toMatchObject({
      title_ja: 'やく:Old research paper',
      content_ja_html: '<p>やく:Trends persist in markets.</p>',
      published_at: Date.UTC(2017, 7, 9),
    })
  })

  it('Sarashina の訳を優先し、リンクを壊した段落だけ plamo で訳し直す', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Docker VMM is GA',
          feed_title: 'Docker',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html:
            '<p>Docker VMM is generally available.</p><p>Read <a href="/notes">the notes</a>.</p>',
        },
      ],
    ])
    const sarashina = {
      translate: async (source: string) =>
        ({
          'Docker VMM is GA': 'Docker VMM の一般提供を開始',
          'Docker VMM is generally available.':
            'Docker VMM の一般提供を開始した。',
          'Read [the notes](1).': 'リリースノートを読んでほしい。',
        })[source] ?? null,
    }

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source =>
          source === 'Read [the notes](1).'
            ? '[リリースノート](1)を読む。'
            : source,
        ),
        sarashina,
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)).toMatchObject({
      title_ja: 'Docker VMM の一般提供を開始',
      content_ja_html:
        '<p>Docker VMM の一般提供を開始した。</p><p><a href="/notes">リリースノート</a>を読む。</p>',
    })
  })

  it('翻訳の対象期間より古い英語の記事は翻訳しない', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(2),
          url: null,
          title: 'Old English post',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 30 * 24 * 60 * 60 * 1000,
          content_html: '<p>Old English post body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(2)).toEqual({
      fulltext_html: null,
      lang: 'en',
      embedding: [0.5],
    })
  })

  it('日本語の記事は翻訳しない', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(3),
          url: null,
          title: '日本語の記事です',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html: '<p>日本語の記事です body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(3)).toEqual({
      fulltext_html: null,
      lang: 'ja',
      embedding: [0.5],
    })
  })

  it('翻訳した記事は日本語の訳文を埋め込みにする', async () => {
    const embedded: string[] = []
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Fresh English post',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html: '<p>Fresh English post body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async text => {
          embedded.push(text)
          return [0.5]
        },
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(embedded).toEqual([
      'やく:Fresh English post\nやく:Fresh English post body text.',
    ])
  })

  it('未処理の記事がなくなると処理した件数を返す', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '一つ目の記事',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>本文</p>',
        },
        {
          id: EntryId.parse(2),
          url: null,
          title: '二つ目の記事',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>本文</p>',
        },
      ],
    ])

    const result = await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(result).toEqual({ processed: 2, reason: 'drained' })
  })

  it('モデルがタイトルを英語のまま返したら、文脈からタイトルを除外して再翻訳する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Go Turns 17',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html: '<p>Go Turns 17 body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo((source, context) =>
          context.includes(`"${source}"`) ? source : `やく:${source}`,
        ),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.title_ja).toBe('やく:Go Turns 17')
  })

  it('タイトルを翻訳するとき、記事中の名前は英語のまま残すよう指示する', async () => {
    const requests: { source: string; context: string }[] = []
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Cuttlefish on Mac',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 24 * 60 * 60 * 1000,
          content_html: '<p>We ported Cuttlefish to macOS.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo((source, context) => {
          requests.push({ source, context })
          return `やく:${source}`
        }),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(requests).toContainEqual({
      source: 'Cuttlefish on Mac',
      context:
        'Blog post "Cuttlefish on Mac" from Blog. Translate for Japanese software engineers. Keep these names in English: Cuttlefish.',
    })
  })

  it('失敗した記事は Worker に失敗を報告し、次の記事は完了させる', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Broken',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>Broken body text.</p>',
        },
        {
          id: EntryId.parse(2),
          url: null,
          title: 'Fine',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>Fine body text.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: vi
          .fn<RunDeps['embed']>()
          .mockRejectedValueOnce(new Error('oom'))
          .mockResolvedValue([0.5]),
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.failed).toEqual(new Map([[1, 'oom']]))
    expect([...worker.completed.keys()]).toEqual([2])
  })

  it('要約の対象期間内に公開された記事は生成した要約を報告する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '検索基盤の刷新',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 7 * 24 * 60 * 60 * 1000,
          content_html: `<p>${'検索基盤を刷新した。'.repeat(20)}</p>`,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        summarize: async title => `${title}の要約`,
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.summary).toBe('検索基盤の刷新の要約')
  })

  it('翻訳した記事は訳文のタイトルと本文から要約を生成する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Search platform rebuilt',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000,
          content_html: '<p>We rebuilt the search platform this year.</p>',
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source =>
          source === 'Search platform rebuilt'
            ? '検索基盤の刷新'
            : '訳文'.repeat(100),
        ),
        summarize: async (title, text) => `${title}/${text.slice(0, 4)}`,
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.summary).toBe('検索基盤の刷新/訳文訳文')
  })

  it('要約を生成した記事は生成の有無と所要時間を記録する', async () => {
    const reports: ArticleReport[] = []
    let clock = 1_800_000_000_000
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '検索基盤の刷新',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000,
          content_html: `<p>${'検索基盤を刷新した。'.repeat(20)}</p>`,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        summarize: async () => {
          clock += 1500
          return '検索基盤を刷新して応答時間を半分に短縮した。'
        },
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => clock,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      report => reports.push(report),
    )

    expect(reports[0]).toMatchObject({
      summarized: true,
      ms: { summarize: 1500 },
    })
  })

  it('要約の対象期間より古い記事は要約を生成しない', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '検索基盤の刷新',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000 - 7 * 24 * 60 * 60 * 1000 - 1,
          content_html: `<p>${'検索基盤を刷新した。'.repeat(20)}</p>`,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        summarize: async title => `${title}の要約`,
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.summary).toBeUndefined()
  })

  it('本文が 200 文字に満たない記事は要約を生成しない', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '検索基盤の刷新',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000,
          content_html: `<p>${'あ'.repeat(199)}</p>`,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        summarize: async title => `${title}の要約`,
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.summary).toBeUndefined()
  })

  it('要約の生成に失敗しても記事を完了し、失敗の内容を記録する', async () => {
    const reports: ArticleReport[] = []
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '検索基盤の刷新',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 1_800_000_000_000,
          content_html: `<p>${'検索基盤を刷新した。'.repeat(20)}</p>`,
        },
      ],
    ])

    await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        summarize: async () => {
          throw new Error('llama-server 500')
        },
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 100,
      },
      report => reports.push(report),
    )

    expect([...worker.completed.keys()]).toEqual([1])
    expect(worker.failed.size).toBe(0)
    expect(reports[0]).toMatchObject({
      summarized: false,
      summaryError: 'llama-server 500',
    })
  })

  it('処理件数の上限に達すると記事のリースを停止する', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'A',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>A body text.</p>',
        },
      ],
      [
        {
          id: EntryId.parse(2),
          url: null,
          title: 'B',
          feed_title: 'Blog',
          feed_source: 'feed',
          published_at: 0,
          content_html: '<p>B body text.</p>',
        },
      ],
    ])

    const result = await run(
      {
        api: worker.api,
        fullText: noFullText,
        plamo: fakePlamo(source => `やく:${source}`),
        sarashina: { translate: async () => null },
        embed: async () => [0.5],
        summarize: async () => null,
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        summaryDays: 7,
        maxEntries: 1,
      },
      () => {},
    )

    expect(result).toEqual({ processed: 1, reason: 'max-entries' })
    expect([...worker.completed.keys()]).toEqual([1])
  })
})
