import { describe, expect, it } from 'vitest'
import { transition } from './enrich-state.ts'

describe('補完の状態遷移 transition', () => {
  it('待ちの記事を現在時刻から貸出期間のあいだ貸し出す', () => {
    expect(
      transition(
        { state: 'pending', attempts: 2 },
        { kind: 'lease', now: 1000, leaseMs: 100 },
      ),
    ).toEqual({ state: 'leased', attempts: 2, leaseUntil: 1100 })
  })

  it('貸出期限の前の記事は貸し出し直さない', () => {
    expect(
      transition(
        { state: 'leased', attempts: 0, leaseUntil: 1100 },
        { kind: 'lease', now: 1099, leaseMs: 100 },
      ),
    ).toBeNull()
  })

  it('貸出期限を過ぎた記事は貸し出し直す', () => {
    expect(
      transition(
        { state: 'leased', attempts: 0, leaseUntil: 1100 },
        { kind: 'lease', now: 1100, leaseMs: 100 },
      ),
    ).toEqual({ state: 'leased', attempts: 0, leaseUntil: 1200 })
  })

  it.each([
    ['done', { state: 'done', attempts: 0, enrichedAt: 1 } as const],
    ['failed', { state: 'failed', attempts: 5 } as const],
  ])('%s 状態の記事は貸し出さない', (_, status) => {
    expect(
      transition(status, { kind: 'lease', now: 5, leaseMs: 100 }),
    ).toBeNull()
  })

  it('貸し出した記事が失敗すると試行回数を 1 増やして待ちに戻す', () => {
    expect(
      transition(
        { state: 'leased', attempts: 0, leaseUntil: 0 },
        { kind: 'fail', now: 1 },
      ),
    ).toEqual({ state: 'pending', attempts: 1 })
  })

  it('5 回目の試行が失敗すると諦めて failed にする', () => {
    expect(
      transition(
        { state: 'leased', attempts: 4, leaseUntil: 0 },
        { kind: 'fail', now: 1 },
      ),
    ).toEqual({ state: 'failed', attempts: 5 })
  })

  it.each([
    ['pending', { state: 'pending', attempts: 1 } as const],
    ['done', { state: 'done', attempts: 0, enrichedAt: 1 } as const],
  ])('貸し出していない %s 状態の記事への失敗の報告は無視する', (_, status) => {
    expect(transition(status, { kind: 'fail', now: 2 })).toBeNull()
  })

  it('貸し出した記事を現在時刻で完了にする', () => {
    expect(
      transition(
        { state: 'leased', attempts: 1, leaseUntil: 0 },
        { kind: 'complete', now: 10 },
      ),
    ).toEqual({ state: 'done', attempts: 1, enrichedAt: 10 })
  })

  it('完了済みの記事がもう一度完了しても最初の完了時刻を保つ', () => {
    expect(
      transition(
        { state: 'done', attempts: 1, enrichedAt: 10 },
        { kind: 'complete', now: 20 },
      ),
    ).toEqual({ state: 'done', attempts: 1, enrichedAt: 10 })
  })

  it('諦めた記事でも完了の報告があれば完了にする', () => {
    expect(
      transition(
        { state: 'failed', attempts: 5 },
        { kind: 'complete', now: 30 },
      ),
    ).toEqual({ state: 'done', attempts: 5, enrichedAt: 30 })
  })
})
