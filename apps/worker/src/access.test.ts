import { Hono } from 'hono'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import { type AccessEnv, requireAccess } from './access.ts'

let sign: (claims: { iss: string; aud: string; exp: string }) => Promise<string>
let app: Hono<{ Bindings: AccessEnv }>

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
  const keys = createLocalJWKSet({ keys: [jwk] })
  sign = ({ iss, aud, exp }) =>
    new SignJWT({ email: 'me@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey)
  app = new Hono<{ Bindings: AccessEnv }>()
  app.use(
    '/api/*',
    requireAccess(() => keys),
  )
  app.get('/api/tree', c => c.json({ ok: true }))
  app.get('/api/health', c => c.json({ ok: true }))
  app.get('/api/enrich/pending-count', c => c.json({ count: 0 }))
})

describe('Cloudflare Access による保護 requireAccess', () => {
  it('Access の設定がないうちはリーダーへのリクエストをすべて 503 で拒否する', async () => {
    const res = await app.request('/api/tree', {}, {})

    expect(res.status).toBe(503)
  })

  it('トークンのないリクエストは 401 で拒否する', async () => {
    const res = await app.request(
      '/api/tree',
      {},
      {
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
    )

    expect(res.status).toBe(401)
  })

  it.each([
    [
      '別の AUD 向けの',
      { iss: 'https://example.cloudflareaccess.com', aud: 'other', exp: '1h' },
    ],
    [
      '別のチームが発行した',
      { iss: 'https://evil.cloudflareaccess.com', aud: 'aud-123', exp: '1h' },
    ],
    [
      '期限が過ぎた',
      {
        iss: 'https://example.cloudflareaccess.com',
        aud: 'aud-123',
        exp: '-1m',
      },
    ],
  ])('%sトークンは 401 で拒否する', async (_, claims) => {
    const token = await sign(claims)

    const res = await app.request(
      '/api/tree',
      { headers: { 'Cf-Access-Jwt-Assertion': token } },
      {
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
    )

    expect(res.status).toBe(401)
  })

  it('Cf-Access-Jwt-Assertion ヘッダーの正しいトークンを受け入れる', async () => {
    const token = await sign({
      iss: 'https://example.cloudflareaccess.com',
      aud: 'aud-123',
      exp: '1h',
    })

    const res = await app.request(
      '/api/tree',
      { headers: { 'Cf-Access-Jwt-Assertion': token } },
      {
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
    )

    expect(res.status).toBe(200)
  })

  it('CF_Authorization クッキーの正しいトークンを受け入れる', async () => {
    const token = await sign({
      iss: 'https://example.cloudflareaccess.com',
      aud: 'aud-123',
      exp: '1h',
    })

    const res = await app.request(
      '/api/tree',
      { headers: { Cookie: `CF_Authorization=${token}` } },
      {
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
    )

    expect(res.status).toBe(200)
  })

  it('DEV_SKIP_ACCESS=true ならローカル開発のために検証をスキップする', async () => {
    const res = await app.request('/api/tree', {}, { DEV_SKIP_ACCESS: 'true' })

    expect(res.status).toBe(200)
  })

  it('DEV_SKIP_ACCESS が true 以外の値なら検証をスキップしない', async () => {
    const res = await app.request('/api/tree', {}, { DEV_SKIP_ACCESS: '1' })

    expect(res.status).toBe(503)
  })

  it.each(['/api/health', '/api/enrich/pending-count'])(
    '%s は Access で検証せずルート自身の検証に任せる',
    async path => {
      const res = await app.request(path, {}, {})

      expect(res.status).toBe(200)
    },
  )
})
