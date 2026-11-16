import { Hono } from 'hono'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import { type AccessEnv, requireAccess } from './access.ts'

const TEAM = 'https://example.cloudflareaccess.com'
const AUD = 'aud-123'

let sign: (claims: {
  iss?: string
  aud?: string
  exp?: string
}) => Promise<string>
let app: Hono<{ Bindings: AccessEnv }>

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
  const keys = createLocalJWKSet({ keys: [jwk] })
  sign = ({ iss = TEAM, aud = AUD, exp = '1h' }) =>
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

const configured = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD }
const get = (
  path: string,
  env: AccessEnv,
  headers: Record<string, string> = {},
) => app.request(path, { headers }, env)

describe('requireAccess', () => {
  it('refuses every reader request until Access is configured', async () => {
    expect((await get('/api/tree', {})).status).toBe(503)
  })

  it('rejects requests without a token or with a forged one', async () => {
    expect((await get('/api/tree', configured)).status).toBe(401)
    const wrongAud = await sign({ aud: 'other' })
    expect(
      (
        await get('/api/tree', configured, {
          'Cf-Access-Jwt-Assertion': wrongAud,
        })
      ).status,
    ).toBe(401)
    const wrongIssuer = await sign({ iss: 'https://evil.cloudflareaccess.com' })
    expect(
      (
        await get('/api/tree', configured, {
          'Cf-Access-Jwt-Assertion': wrongIssuer,
        })
      ).status,
    ).toBe(401)
    const expired = await sign({ exp: '-1m' })
    expect(
      (
        await get('/api/tree', configured, {
          'Cf-Access-Jwt-Assertion': expired,
        })
      ).status,
    ).toBe(401)
  })

  it('accepts a valid Access token from the header or the cookie', async () => {
    const token = await sign({})
    expect(
      (await get('/api/tree', configured, { 'Cf-Access-Jwt-Assertion': token }))
        .status,
    ).toBe(200)
    expect(
      (
        await get('/api/tree', configured, {
          Cookie: `CF_Authorization=${token}`,
        })
      ).status,
    ).toBe(200)
  })

  it('lets local development opt out explicitly', async () => {
    expect((await get('/api/tree', { DEV_SKIP_ACCESS: 'true' })).status).toBe(
      200,
    )
    expect((await get('/api/tree', { DEV_SKIP_ACCESS: '1' })).status).toBe(503)
  })

  it('leaves health and the bearer-protected enrich API to their own checks', async () => {
    expect((await get('/api/health', {})).status).toBe(200)
    expect((await get('/api/enrich/pending-count', {})).status).toBe(200)
  })
})
