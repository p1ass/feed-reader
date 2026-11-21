import { describe, expect, it } from 'vitest'
import { truncateAndNormalize } from './embeddings.ts'

describe('埋め込みの切り詰めと正規化 truncateAndNormalize', () => {
  it('先頭の 256 次元だけを残し、切り捨てた末尾を無視して長さ 1 に正規化する', () => {
    const modelOutput = [3, 4, ...new Array(254).fill(0), 100, 100]

    const vec = truncateAndNormalize(modelOutput)

    expect(vec).toEqual([0.6, 0.8, ...new Array(254).fill(0)])
  })
})
