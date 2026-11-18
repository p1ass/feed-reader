import { describe, expect, it } from 'vitest'
import { namesToKeep } from './glossary.ts'

describe('英語のまま残す名前 namesToKeep', () => {
  it('記事が文中でいつも大文字で書くタイトルの語を選ぶ', () => {
    const body = `
<h1>Cuttlefish on Mac: Running Android’s Virtual Device Framework Natively</h1>
<p>Cuttlefish is the AOSP virtual-device framework.</p>
<p>Unfortunately, Cuttlefish is only supported on Linux, so developers on a Mac were running Goldfish.</p>`
    expect(
      namesToKeep(
        'Cuttlefish on Mac: Running Android’s Virtual Device Framework Natively',
        body,
      ),
    ).toEqual(['Cuttlefish', 'Mac'])
  })

  it('隣り合う名前は一つの語句にまとめる', () => {
    expect(
      namesToKeep(
        'Build an app via Auth0 Token Vault',
        '<p>Then the Token Vault stores credentials.</p>',
      ),
    ).toEqual(['Token Vault'])
  })

  it('タイトルに記事中の名前がなければ何も返さない', () => {
    expect(
      namesToKeep('Moving Quickly Without Breaking Things', '<p>We move.</p>'),
    ).toEqual([])
  })
})
