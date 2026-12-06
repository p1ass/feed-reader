import { describe, expect, it } from 'vitest'
import { createSarashina, type SarashinaRelay } from './sarashina.ts'

const noWait = async () => {}

function relayAnswering(...responses: Response[]): SarashinaRelay {
  return async () => responses.shift() ?? new Response('gone', { status: 500 })
}

describe('Sarashina API の呼び出し createSarashina', () => {
  it('英語の文を日本語の常体に訳した文を返す', async () => {
    const relay: SarashinaRelay = async (api, body) =>
      api === 'translate' &&
      JSON.stringify(body) ===
        '{"text":"The results will be published next week.","source_lang":"en","target_lang":"ja","style":"plain"}'
        ? Response.json({ translated_text: '結果は来週公表される。' })
        : new Response('bad request', { status: 400 })

    const sarashina = createSarashina(relay, noWait)

    expect(
      await sarashina.translate('The results will be published next week.'),
    ).toBe('結果は来週公表される。')
  })

  it('レート制限を受けたら待ってから再試行する', async () => {
    const sarashina = createSarashina(
      relayAnswering(
        new Response('{}', { status: 429, headers: { 'Retry-After': '1' } }),
        Response.json({ translated_text: '再試行で訳せた。' }),
      ),
      noWait,
    )

    expect(await sarashina.translate('Retried.')).toBe('再試行で訳せた。')
  })

  it('接続を拒否されたら、以降はその実行が終了するまで訳さない', async () => {
    const sarashina = createSarashina(
      relayAnswering(
        new Response('<html>403 Forbidden</html>', { status: 403 }),
        Response.json({ translated_text: '訳せた。' }),
      ),
      noWait,
    )

    await sarashina.translate('First.')

    expect(await sarashina.translate('Second.')).toBeNull()
    expect(sarashina.usage.unavailable).toBe('403 <html>403 Forbidden</html>')
  })

  it('入力を拒否された文の次の文は訳す', async () => {
    const sarashina = createSarashina(
      relayAnswering(
        new Response('{"message":"Bad Request"}', { status: 400 }),
        Response.json({ translated_text: '次の文は訳せた。' }),
      ),
      noWait,
    )

    await sarashina.translate('Too long.')

    expect(await sarashina.translate('Next.')).toBe('次の文は訳せた。')
  })
})
