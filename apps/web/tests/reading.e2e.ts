import { expect } from 'e2e'
import { test } from './fixtures.ts'

test('一覧から記事を開くと本文を読める', async ({
  app,
  agent,
  screen,
  services,
}) => {
  await services.worker.execute(`
    INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://blog.example/feed', '季節の便り', 0);
    INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, created_at) VALUES
      (1, 1, 'g1', 'https://blog.example/1', '金木犀の咲く季節', 1764900000000, '<p>今年も通り沿いの金木犀が香り始めた。</p>', 0),
      (2, 1, 'g2', 'https://blog.example/2', '初雪の朝', 1764800000000, '<p>窓の外が一面の雪景色になっていた。</p>', 0);
  `)

  await app.open('/')
  await agent.act('記事の一覧から「金木犀の咲く季節」を開く')

  await expect(
    screen.getByText('今年も通り沿いの金木犀が香り始めた。'),
  ).toBeVisible()
})
