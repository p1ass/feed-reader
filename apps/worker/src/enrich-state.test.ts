import { describe, expect, it } from 'vitest'
import { transition } from './enrich-state.ts'

describe('transition', () => {
  it('leases a pending entry until now + lease duration', () => {
    expect(
      transition(
        { state: 'pending', attempts: 2 },
        { kind: 'lease', now: 1000, leaseMs: 100 },
      ),
    ).toEqual({ state: 'leased', attempts: 2, leaseUntil: 1100 })
  })

  it('does not re-lease an entry before its lease expires', () => {
    expect(
      transition(
        { state: 'leased', attempts: 0, leaseUntil: 1100 },
        { kind: 'lease', now: 1099, leaseMs: 100 },
      ),
    ).toBeNull()
  })

  it('re-leases an entry once its lease has expired', () => {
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
  ])('never leases a %s entry', (_, status) => {
    expect(
      transition(status, { kind: 'lease', now: 5, leaseMs: 100 }),
    ).toBeNull()
  })

  it('returns a failed lease to pending with one more attempt', () => {
    expect(
      transition(
        { state: 'leased', attempts: 0, leaseUntil: 0 },
        { kind: 'fail', now: 1 },
      ),
    ).toEqual({ state: 'pending', attempts: 1 })
  })

  it('gives up when the fifth attempt fails', () => {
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
  ])('ignores a fail on a %s entry that holds no lease', (_, status) => {
    expect(transition(status, { kind: 'fail', now: 2 })).toBeNull()
  })

  it('completes a leased entry at the current time', () => {
    expect(
      transition(
        { state: 'leased', attempts: 1, leaseUntil: 0 },
        { kind: 'complete', now: 10 },
      ),
    ).toEqual({ state: 'done', attempts: 1, enrichedAt: 10 })
  })

  it('keeps the first completion time when a done entry completes again', () => {
    expect(
      transition(
        { state: 'done', attempts: 1, enrichedAt: 10 },
        { kind: 'complete', now: 20 },
      ),
    ).toEqual({ state: 'done', attempts: 1, enrichedAt: 10 })
  })

  it('completes an entry that had already failed', () => {
    expect(
      transition(
        { state: 'failed', attempts: 5 },
        { kind: 'complete', now: 30 },
      ),
    ).toEqual({ state: 'done', attempts: 5, enrichedAt: 30 })
  })
})
