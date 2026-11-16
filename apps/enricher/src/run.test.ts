import { EntryId } from '@feed-reader/shared'
import type { CompleteRequest, LeasedEntry } from '@feed-reader/shared/enrich'
import { describe, expect, it } from 'vitest'
import type { Plamo } from './plamo.ts'
import { type RunConfig, run } from './run.ts'

const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60 * 1000

const entry = (id: number, title: string, ageDays: number): LeasedEntry => ({
  id: EntryId.parse(id),
  url: null,
  title,
  feed_title: 'Blog',
  published_at: NOW - ageDays * DAY,
  content_html: `<p>${title} body text.</p>`,
})

type Translate = (source: string, context: string) => string

function harness(
  batches: LeasedEntry[][],
  failEmbedFor?: string,
  answer: Translate = source => `やく:${source}`,
) {
  const completed = new Map<number, CompleteRequest>()
  const failed = new Map<number, string>()
  const translated: string[] = []
  const plamo = {
    usage: { requests: 0, predicted: 0, ms: 0 },
    translate: async (source: string, context: string) => {
      translated.push(source)
      return answer(source, context)
    },
  } as unknown as Plamo
  const deps = {
    api: {
      lease: async () => batches.shift() ?? [],
      complete: async (id: number, r: CompleteRequest) => {
        completed.set(id, r)
      },
      fail: async (id: number, error: string) => {
        failed.set(id, error)
      },
    },
    fullText: async () => ({ kind: 'skipped', reason: 'test' }) as const,
    plamo,
    embed: async (text: string) => {
      if (failEmbedFor && text.includes(failEmbedFor)) throw new Error('oom')
      return [text.length]
    },
    now: () => NOW,
  }
  const config: RunConfig = {
    budgetMs: 60_000,
    leaseLimit: 10,
    articleConcurrency: 2,
    translateDays: 14,
    maxEntries: 100,
  }
  return { deps, config, completed, failed, translated }
}

describe('run', () => {
  it('translates only recent English entries and embeds every entry', async () => {
    const h = harness([
      [
        entry(1, 'Fresh English post', 1),
        entry(2, 'Old English post', 30),
        entry(3, '日本語の記事です', 1),
      ],
    ])
    const result = await run(h.deps, h.config, () => {})
    expect(result).toEqual({ processed: 3, reason: 'drained' })
    expect(h.completed.get(1)).toMatchObject({
      lang: 'en',
      title_ja: 'やく:Fresh English post',
      content_ja_html: '<p>やく:Fresh English post body text.</p>',
    })
    expect(h.completed.get(2)).toMatchObject({
      lang: 'en',
      fulltext_html: null,
    })
    expect(h.completed.get(2)?.title_ja).toBeUndefined()
    expect(h.completed.get(3)).toMatchObject({ lang: 'ja' })
    expect(h.translated).toEqual([
      'Fresh English post',
      'Fresh English post body text.',
    ])
    expect(h.completed.get(1)?.embedding).toEqual([
      'やく:Fresh English post\nやく:Fresh English post body text.'.length,
    ])
  })

  it('retries a title the model echoes back without the title in the context', async () => {
    const h = harness(
      [[entry(1, 'Go Turns 17', 1)]],
      undefined,
      (source, context) =>
        context.includes(`"${source}"`) ? source : `やく:${source}`,
    )
    await run(h.deps, h.config, () => {})
    expect(h.completed.get(1)?.title_ja).toBe('やく:Go Turns 17')
  })

  it('asks to keep names from the article in English when translating the title', async () => {
    const contexts: string[] = []
    const cuttlefish = {
      ...entry(1, 'Cuttlefish on Mac', 1),
      content_html: '<p>We ported Cuttlefish to macOS.</p>',
    }
    const h = harness([[cuttlefish]], undefined, (source, context) => {
      if (source === 'Cuttlefish on Mac') contexts.push(context)
      return `やく:${source}`
    })
    await run(h.deps, h.config, () => {})
    expect(contexts).toEqual([
      'Blog post "Cuttlefish on Mac" from Blog. Translate for Japanese software engineers. Keep these names in English: Cuttlefish.',
    ])
  })

  it('reports a failing entry and keeps going', async () => {
    const h = harness(
      [[entry(1, 'Broken', 30), entry(2, 'Fine', 30)]],
      'Broken',
    )
    await run(h.deps, h.config, () => {})
    expect(h.failed).toEqual(new Map([[1, 'oom']]))
    expect([...h.completed.keys()]).toEqual([2])
  })

  it('stops leasing once the entry cap is reached', async () => {
    const h = harness([[entry(1, 'A', 30)], [entry(2, 'B', 30)]])
    const result = await run(h.deps, { ...h.config, maxEntries: 1 }, () => {})
    expect(result).toEqual({ processed: 1, reason: 'max-entries' })
    expect([...h.completed.keys()]).toEqual([1])
  })
})
