import type { MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose'

export type AccessEnv = {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  DEV_SKIP_ACCESS?: string
}

const PUBLIC_PATHS = [/^\/api\/health$/, /^\/api\/enrich(\/|$)/]

const remoteKeys = new Map<string, JWTVerifyGetKey>()
const remoteKeySet = (teamDomain: string) => {
  let keys = remoteKeys.get(teamDomain)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain))
    remoteKeys.set(teamDomain, keys)
  }
  return keys
}

export function requireAccess(
  keySet: (teamDomain: string) => JWTVerifyGetKey = remoteKeySet,
): MiddlewareHandler<{ Bindings: AccessEnv }> {
  return async (c, next) => {
    if (PUBLIC_PATHS.some(p => p.test(c.req.path))) return next()
    if (c.env.DEV_SKIP_ACCESS === 'true') return next()
    const { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUD: aud } = c.env
    if (!teamDomain || !aud) {
      return c.json({ error: 'access-not-configured' }, 503)
    }
    const token =
      c.req.header('Cf-Access-Jwt-Assertion') ??
      getCookie(c, 'CF_Authorization')
    if (!token) return c.json({ error: 'unauthenticated' }, 401)
    try {
      await jwtVerify(token, keySet(teamDomain), {
        issuer: teamDomain,
        audience: aud,
      })
    } catch {
      return c.json({ error: 'unauthenticated' }, 401)
    }
    return next()
  }
}
