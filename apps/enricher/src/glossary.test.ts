import { describe, expect, it } from 'vitest'
import { namesToKeep } from './glossary.ts'

describe('namesToKeep', () => {
  it('picks title words the article only ever writes capitalized mid-sentence', () => {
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

  it('joins adjacent names into one phrase', () => {
    expect(
      namesToKeep(
        'Build an app via Auth0 Token Vault',
        '<p>Then the Token Vault stores credentials.</p>',
      ),
    ).toEqual(['Token Vault'])
  })

  it('returns nothing when the title has no names from the article', () => {
    expect(
      namesToKeep('Moving Quickly Without Breaking Things', '<p>We move.</p>'),
    ).toEqual([])
  })
})
