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

describe('requireAccess', () => {
  it('refuses every reader request until Access is configured', async () => {
    const res = await app.request('/api/tree', {}, {})

    expect(res.status).toBe(503)
  })

  it('rejects a request without a token', async () => {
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
      'another audience',
      { iss: 'https://example.cloudflareaccess.com', aud: 'other', exp: '1h' },
    ],
    [
      'another team',
      { iss: 'https://evil.cloudflareaccess.com', aud: 'aud-123', exp: '1h' },
    ],
    [
      'an expiry in the past',
      {
        iss: 'https://example.cloudflareaccess.com',
        aud: 'aud-123',
        exp: '-1m',
      },
    ],
  ])('rejects a token issued for %s', async (_, claims) => {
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

  it('accepts a valid Access token from the Cf-Access-Jwt-Assertion header', async () => {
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

  it('accepts a valid Access token from the CF_Authorization cookie', async () => {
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

  it('lets local development skip Access with DEV_SKIP_ACCESS=true', async () => {
    const res = await app.request('/api/tree', {}, { DEV_SKIP_ACCESS: 'true' })

    expect(res.status).toBe(200)
  })

  it('does not treat a DEV_SKIP_ACCESS value other than true as opting out', async () => {
    const res = await app.request('/api/tree', {}, { DEV_SKIP_ACCESS: '1' })

    expect(res.status).toBe(503)
  })

  it.each(['/api/health', '/api/enrich/pending-count'])(
    'leaves %s to its own checks',
    async path => {
      const res = await app.request(path, {}, {})

      expect(res.status).toBe(200)
    },
  )
})
