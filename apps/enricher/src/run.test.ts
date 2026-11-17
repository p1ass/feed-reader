import { EntryId } from '@feed-reader/shared'
import type { CompleteRequest, LeasedEntry } from '@feed-reader/shared/enrich'
import { describe, expect, it, vi } from 'vitest'
import type { WorkerApi } from './api.ts'
import type { Plamo } from './plamo.ts'
import { type RunDeps, run } from './run.ts'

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

describe('run', () => {
  it('translates the title and body of an English entry published within the translation window', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Fresh English post',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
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

  it('leaves an English entry older than the translation window untranslated', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(2),
          url: null,
          title: 'Old English post',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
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

  it('leaves a Japanese entry untranslated', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(3),
          url: null,
          title: '日本語の記事です',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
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

  it('embeds the Japanese translation of a translated entry', async () => {
    const embedded: string[] = []
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Fresh English post',
          feed_title: 'Blog',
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
        embed: async text => {
          embedded.push(text)
          return [0.5]
        },
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        maxEntries: 100,
      },
      () => {},
    )

    expect(embedded).toEqual([
      'やく:Fresh English post\nやく:Fresh English post body text.',
    ])
  })

  it('reports how many entries it processed once the queue is drained', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: '一つ目の記事',
          feed_title: 'Blog',
          published_at: 0,
          content_html: '<p>本文</p>',
        },
        {
          id: EntryId.parse(2),
          url: null,
          title: '二つ目の記事',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        maxEntries: 100,
      },
      () => {},
    )

    expect(result).toEqual({ processed: 2, reason: 'drained' })
  })

  it('retries a title the model echoes back without the title in the context', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Go Turns 17',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.completed.get(1)?.title_ja).toBe('やく:Go Turns 17')
  })

  it('asks to keep names from the article in English when translating the title', async () => {
    const requests: { source: string; context: string }[] = []
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Cuttlefish on Mac',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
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

  it('reports a failing entry to the worker and still completes the next one', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'Broken',
          feed_title: 'Blog',
          published_at: 0,
          content_html: '<p>Broken body text.</p>',
        },
        {
          id: EntryId.parse(2),
          url: null,
          title: 'Fine',
          feed_title: 'Blog',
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
        embed: vi
          .fn<RunDeps['embed']>()
          .mockRejectedValueOnce(new Error('oom'))
          .mockResolvedValue([0.5]),
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 1,
        translateDays: 14,
        maxEntries: 100,
      },
      () => {},
    )

    expect(worker.failed).toEqual(new Map([[1, 'oom']]))
    expect([...worker.completed.keys()]).toEqual([2])
  })

  it('stops leasing once the entry cap is reached', async () => {
    const worker = fakeWorker([
      [
        {
          id: EntryId.parse(1),
          url: null,
          title: 'A',
          feed_title: 'Blog',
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
        embed: async () => [0.5],
        now: () => 1_800_000_000_000,
      },
      {
        budgetMs: 60_000,
        leaseLimit: 10,
        articleConcurrency: 2,
        translateDays: 14,
        maxEntries: 1,
      },
      () => {},
    )

    expect(result).toEqual({ processed: 1, reason: 'max-entries' })
    expect([...worker.completed.keys()]).toEqual([1])
  })
})
