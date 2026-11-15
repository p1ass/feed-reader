import { describe, expect, it } from 'vitest'
import { isAllowed, parseRobots } from './robots.ts'

describe('robots.txt', () => {
  const robots = parseRobots(`
# comment
User-agent: *
Disallow: /private/
Allow: /private/feed.xml
Disallow: /*.php$

User-agent: BadBot
User-agent: p1ass-feed-reader
Disallow: /blocked
`)

  it('applies the group naming our product token over the wildcard group', () => {
    expect(isAllowed(robots, 'p1ass-feed-reader', '/blocked/feed')).toBe(false)
    expect(isAllowed(robots, 'p1ass-feed-reader', '/private/x')).toBe(true)
  })

  it('uses the longest matching rule in the wildcard group', () => {
    expect(isAllowed(robots, 'other', '/private/x')).toBe(false)
    expect(isAllowed(robots, 'other', '/private/feed.xml')).toBe(true)
    expect(isAllowed(robots, 'other', '/index.php')).toBe(false)
    expect(isAllowed(robots, 'other', '/index.php?feed=rss2')).toBe(true)
    expect(isAllowed(robots, 'other', '/feed')).toBe(true)
  })

  it('allows everything when robots.txt is empty or has an empty Disallow', () => {
    expect(isAllowed(parseRobots(''), 'x', '/feed')).toBe(true)
    expect(
      isAllowed(parseRobots('User-agent: *\nDisallow:'), 'x', '/feed'),
    ).toBe(true)
  })

  it('blocks everything under Disallow: /', () => {
    expect(
      isAllowed(parseRobots('User-agent: *\nDisallow: /'), 'x', '/feed'),
    ).toBe(false)
  })
})
