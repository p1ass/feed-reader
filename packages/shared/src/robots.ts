type Rule = { allow: boolean; pattern: string }
type Group = { agents: string[]; rules: Rule[] }

export type Robots = Group[]

export function parseRobots(text: string): Robots {
  const groups: Group[] = []
  let current: Group | null = null
  let lastWasAgent = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if ((key === 'allow' || key === 'disallow') && current && value) {
      current.rules.push({ allow: key === 'allow', pattern: value })
    }
  }
  return groups
}

export function isAllowed(robots: Robots, productToken: string, path: string) {
  const token = productToken.toLowerCase()
  const own = robots.filter(g => g.agents.includes(token))
  const groups = own.length ? own : robots.filter(g => g.agents.includes('*'))
  let best: Rule | null = null
  for (const rule of groups.flatMap(g => g.rules)) {
    if (!matches(rule.pattern, path)) continue
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    ) {
      best = rule
    }
  }
  return best?.allow ?? true
}

function matches(pattern: string, path: string) {
  const anchored = pattern.endsWith('$')
  const body = anchored ? pattern.slice(0, -1) : pattern
  const regex = body
    .split('*')
    .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${regex}${anchored ? '$' : ''}`).test(path)
}

export type RobotsLookup = Robots | 'unreachable'

export function productToken(userAgent: string): string {
  return userAgent.split('/')[0] ?? userAgent
}

export async function fetchRobots(
  origin: string,
  userAgent: string,
  timeoutMs: number,
): Promise<RobotsLookup> {
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { 'User-Agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.ok) return parseRobots(await res.text())
    if (res.status >= 400 && res.status < 500) return []
    return 'unreachable'
  } catch {
    return 'unreachable'
  }
}
