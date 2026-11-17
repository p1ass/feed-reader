import { describe, expect, it } from 'vitest'
import { truncateAndNormalize } from './enrich.ts'

describe('truncateAndNormalize', () => {
  it('keeps the first 256 dimensions and scales them to unit length, ignoring the dropped tail', () => {
    const modelOutput = [3, 4, ...new Array(254).fill(0), 100, 100]

    const vec = truncateAndNormalize(modelOutput)

    expect(vec).toEqual([0.6, 0.8, ...new Array(254).fill(0)])
  })
})
