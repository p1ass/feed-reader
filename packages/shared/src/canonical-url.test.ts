import { describe, expect, it } from 'vitest'
import { canonicalUrl } from './canonical-url.ts'

describe('記事 URL の正規化 canonicalUrl', () => {
  it.each([
    [
      'http と https を同一視する',
      'http://a.example/posts/1',
      'https://a.example/posts/1',
    ],
    [
      'ホスト名を小文字にする',
      'https://A.Example/posts/1',
      'https://a.example/posts/1',
    ],
    [
      'パスの大文字と小文字は区別する',
      'https://a.example/Posts/1',
      'https://a.example/Posts/1',
    ],
    [
      'https の既定のポートを除去する',
      'https://a.example:443/posts/1',
      'https://a.example/posts/1',
    ],
    [
      'http の既定のポートを除去する',
      'http://a.example:80/posts/1',
      'https://a.example/posts/1',
    ],
    [
      '既定以外のポートは残す',
      'https://a.example:8443/posts/1',
      'https://a.example:8443/posts/1',
    ],
    [
      'フラグメントを除去する',
      'https://a.example/posts/1#comments',
      'https://a.example/posts/1',
    ],
    [
      '末尾のスラッシュを無視する',
      'https://a.example/posts/1/',
      'https://a.example/posts/1',
    ],
    [
      'クエリの前の末尾のスラッシュも無視する',
      'https://a.example/?p=66927',
      'https://a.example?p=66927',
    ],
    [
      'utm_ で始まるパラメータを除去する',
      'https://a.example/posts/1?utm_source=feed&utm_medium=rss',
      'https://a.example/posts/1',
    ],
    [
      '大文字の UTM パラメータも除去する',
      'https://a.example/posts/1?UTM_Source=feed',
      'https://a.example/posts/1',
    ],
    [
      'fbclid を除去する',
      'https://a.example/posts/1?fbclid=abc',
      'https://a.example/posts/1',
    ],
    [
      'gclid を除去する',
      'https://a.example/posts/1?gclid=abc',
      'https://a.example/posts/1',
    ],
    [
      'Medium のフィード由来の source を除去する',
      'https://medium.com/a/b-1027e292b6d4?source=rss-dcded7eecf08------2',
      'https://medium.com/a/b-1027e292b6d4',
    ],
    [
      'rss で始まらない source は残す',
      'https://a.example/posts/1?source=newsletter',
      'https://a.example/posts/1?source=newsletter',
    ],
    [
      '記事を識別するパラメータは残す',
      'https://manmani.net/?p=66927&utm_source=feed',
      'https://manmani.net?p=66927',
    ],
    [
      '残すパラメータの順序と符号化を変更しない',
      'https://a.example/s?q=a%20b&utm_source=x&page=2',
      'https://a.example/s?q=a%20b&page=2',
    ],
  ])('%s', (_behavior, input, expected) => {
    expect(canonicalUrl(input)).toBe(expected)
  })

  it.each([
    ['URL がない記事', null],
    ['ホストを持たない相対 URL', '/jfinbench/'],
    ['http(s) 以外のスキーム', 'mailto:a@example.com'],
  ])('%s は正規化できないので null を返す', (_behavior, input) => {
    expect(canonicalUrl(input)).toBeNull()
  })
})
