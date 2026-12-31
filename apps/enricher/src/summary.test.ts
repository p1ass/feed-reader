import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createSarashinaSummarizer,
  createSummarizer,
  summarizeInOrder,
} from './summary.ts'

afterEach(() => vi.unstubAllGlobals())

describe('要約の生成 createSummarizer', () => {
  it('モデルの思考部分を除いた要約を返す', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '<think>考え中</think>\n新しい検索基盤により応答時間が半分に短縮された。\n',
                },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBe('新しい検索基盤により応答時間が半分に短縮された。')
  })

  it('120 文字を超える出力は採用しない', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: 'あ'.repeat(121) },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBeNull()
  })

  it('絵文字を含んでも 120 文字以内の出力は採用する', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: `あ${'🎉'.repeat(119)}` },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBe(`あ${'🎉'.repeat(119)}`)
  })

  it('トークン上限で途中まで生成された出力は採用しない', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '新しい検索基盤により応答時間が半分に短縮され',
                },
                finish_reason: 'length',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBeNull()
  })

  it('日本語を含まない出力は採用しない', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'The new search platform halved response times.',
                },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBeNull()
  })

  it('改行を含む出力は採用しない', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '新しい検索基盤を導入した。\n応答時間が半分に短縮された。',
                },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBeNull()
  })

  it('20 文字に満たない出力は採用しない', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: '検索基盤を刷新した。' },
                finish_reason: 'stop',
              },
            ],
          }),
        ),
    )

    const summary = await createSummarizer('http://llama.test')('題名', '本文')

    expect(summary).toBeNull()
  })

  it('モデルには本文の先頭 1800 文字だけを渡す', async () => {
    let userMessage = ''
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(String(init.body)) as {
        messages: { content: string }[]
      }
      userMessage = sent.messages[1]?.content ?? ''
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '新しい検索基盤により応答時間が半分に短縮された。',
              },
              finish_reason: 'stop',
            },
          ],
        }),
      )
    })

    await createSummarizer('http://llama.test')(
      '題名',
      `${'🎉'.repeat(1800)}終`,
    )

    expect(userMessage).toContain('🎉'.repeat(1800))
    expect(userMessage).not.toContain('終')
  })

  it('llama-server がエラーを返したら例外を送出する', async () => {
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }))

    await expect(
      createSummarizer('http://llama.test')('題名', '本文'),
    ).rejects.toThrow('llama-server 503: busy')
  })
})

describe('要約のモデルの切り替え summarizeInOrder', () => {
  it('Sarashina には、前置きの長いレポートの本論まで含めた本文を渡す', async () => {
    let userMessage = ''
    const summarize = createSarashinaSummarizer({
      chat: async messages => {
        userMessage = messages[1]?.content ?? ''
        return {
          content: '民主党の勝利が財政政策と市場に与える影響を分析した。',
          finishReason: 'stop',
        }
      },
    })

    await summarize('選挙を振り返って', `${'注'.repeat(11_990)}本論である。`)

    expect(userMessage).toContain('本論である。')
  })

  it('Sarashina の要約を採用したら、ほかのモデルの要約は使わない', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        choices: [
          {
            message: {
              content:
                'ローカルのモデルが生成した、記事の結論を伝える要約の文である。',
            },
            finish_reason: 'stop',
          },
        ],
      }),
    )
    const summarize = summarizeInOrder([
      createSarashinaSummarizer({
        chat: async () => ({
          content: 'Sarashina が生成した、記事の結論を伝える要約の文である。',
          finishReason: 'stop',
        }),
      }),
      createSummarizer('http://llama.test'),
    ])

    expect(await summarize('題名', '本文')).toBe(
      'Sarashina が生成した、記事の結論を伝える要約の文である。',
    )
  })

  it('Sarashina の要約が検証に落ちたら、ローカルのモデルで生成する', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        choices: [
          {
            message: {
              content:
                'ローカルのモデルが生成した、記事の結論を伝える要約の文である。',
            },
            finish_reason: 'stop',
          },
        ],
      }),
    )
    const summarize = summarizeInOrder([
      createSarashinaSummarizer({
        chat: async () => ({ content: 'あ'.repeat(121), finishReason: 'stop' }),
      }),
      createSummarizer('http://llama.test'),
    ])

    expect(await summarize('題名', '本文')).toBe(
      'ローカルのモデルが生成した、記事の結論を伝える要約の文である。',
    )
  })

  it('Sarashina を使えないときは、ローカルのモデルで生成する', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        choices: [
          {
            message: {
              content:
                'ローカルのモデルが生成した、記事の結論を伝える要約の文である。',
            },
            finish_reason: 'stop',
          },
        ],
      }),
    )
    const summarize = summarizeInOrder([
      createSarashinaSummarizer({ chat: async () => null }),
      createSummarizer('http://llama.test'),
    ])

    expect(await summarize('題名', '本文')).toBe(
      'ローカルのモデルが生成した、記事の結論を伝える要約の文である。',
    )
  })
})
