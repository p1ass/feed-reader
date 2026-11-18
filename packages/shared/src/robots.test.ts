import { describe, expect, it } from 'vitest'
import { isAllowed, parseRobots } from './robots.ts'

describe('robots.txt によるクロールの可否', () => {
  it('自分のプロダクトトークンを名指しするグループがあれば、ワイルドカードのグループではなくそちらに従う', () => {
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

  it('一致したルールのうち最も長いものに従う', () => {
    const robots = parseRobots(`
User-agent: *
Disallow: /private/
Allow: /private/feed.xml
`)

    expect(isAllowed(robots, 'other', '/private/x')).toBe(false)
    expect(isAllowed(robots, 'other', '/private/feed.xml')).toBe(true)
  })

  it('* は任意の位置に一致し、$ はパスの末尾にだけ一致する', () => {
    const robots = parseRobots('User-agent: *\nDisallow: /*.php$')

    expect(isAllowed(robots, 'other', '/index.php')).toBe(false)
    expect(isAllowed(robots, 'other', '/index.php?feed=rss2')).toBe(true)
  })

  it.each([
    ['robots.txt が空', ''],
    ['Disallow が空', 'User-agent: *\nDisallow:'],
  ])('%s ならすべてのパスを許可する', (_, text) => {
    expect(isAllowed(parseRobots(text), 'other', '/feed')).toBe(true)
  })

  it('Disallow: / ならすべてのパスを拒否する', () => {
    expect(
      isAllowed(parseRobots('User-agent: *\nDisallow: /'), 'other', '/feed'),
    ).toBe(false)
  })
})
