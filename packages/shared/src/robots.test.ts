import { describe, expect, it } from 'vitest'
import { isAllowed, parseRobots } from './robots.ts'

describe('robots.txt', () => {
  it('applies the group naming our product token instead of the wildcard group', () => {
    const robots = parseRobots(`
User-agent: *
Disallow: /private/

User-agent: BadBot
User-agent: p1ass-feed-reader
Disallow: /blocked
`)

    expect(isAllowed(robots, 'p1ass-feed-reader', '/blocked/feed')).toBe(false)
    expect(isAllowed(robots, 'p1ass-feed-reader', '/private/x')).toBe(true)
  })

  it('lets the longest matching rule win', () => {
    const robots = parseRobots(`
User-agent: *
Disallow: /private/
Allow: /private/feed.xml
`)

    expect(isAllowed(robots, 'other', '/private/x')).toBe(false)
    expect(isAllowed(robots, 'other', '/private/feed.xml')).toBe(true)
  })

  it('matches * anywhere and $ only at the end of the path', () => {
    const robots = parseRobots('User-agent: *\nDisallow: /*.php$')

    expect(isAllowed(robots, 'other', '/index.php')).toBe(false)
    expect(isAllowed(robots, 'other', '/index.php?feed=rss2')).toBe(true)
  })

  it.each([
    ['an empty robots.txt', ''],
    ['an empty Disallow', 'User-agent: *\nDisallow:'],
  ])('allows everything under %s', (_, text) => {
    expect(isAllowed(parseRobots(text), 'other', '/feed')).toBe(true)
  })

  it('blocks everything under Disallow: /', () => {
    expect(
      isAllowed(parseRobots('User-agent: *\nDisallow: /'), 'other', '/feed'),
    ).toBe(false)
  })
})
