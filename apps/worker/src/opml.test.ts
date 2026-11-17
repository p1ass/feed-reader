import { describe, expect, it } from 'vitest'
import { parseOpml } from './opml.ts'

describe('parseOpml', () => {
  it('groups feeds by top-level folder and keeps unfiled feeds apart', () => {
    const opml = parseOpml(`<?xml version="1.0" encoding="UTF-8"?>
<opml version="1.0">
  <head><title>subs</title></head>
  <body>
    <outline text="Techblog" title="Techblog">
      <outline type="rss" text="A &amp; B" title="A &amp; B" xmlUrl="https://a.example/feed" htmlUrl="https://a.example/"/>
      <outline text="nested">
        <outline type="rss" text="C" xmlUrl="https://c.example/rss"/>
      </outline>
    </outline>
    <outline text="empty"/>
    <outline type="rss" text="Loose" title="Loose" xmlUrl="https://loose.example/atom"/>
  </body>
</opml>`)
    expect(opml).toEqual({
      folders: [
        {
          name: 'Techblog',
          feeds: [
            {
              url: 'https://a.example/feed',
              title: 'A & B',
              siteUrl: 'https://a.example/',
            },
            { url: 'https://c.example/rss', title: 'C', siteUrl: null },
          ],
        },
        { name: 'empty', feeds: [] },
      ],
      unfiled: [
        { url: 'https://loose.example/atom', title: 'Loose', siteUrl: null },
      ],
    })
  })
})
