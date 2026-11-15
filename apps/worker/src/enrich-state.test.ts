import { describe, expect, it } from 'vitest'
import { type EnrichStatus, MAX_ATTEMPTS, transition } from './enrich-state.ts'

const lease = (now: number) => ({ kind: 'lease', now, leaseMs: 100 }) as const

describe('transition', () => {
  it('leases a pending entry until now + lease duration', () => {
    expect(transition({ state: 'pending', attempts: 2 }, lease(1000))).toEqual({
      state: 'leased',
      attempts: 2,
      leaseUntil: 1100,
    })
  })

  it('re-leases an entry only after its lease has expired', () => {
    const leased: EnrichStatus = {
      state: 'leased',
      attempts: 0,
      leaseUntil: 1100,
    }
    expect(transition(leased, lease(1099))).toBeNull()
    expect(transition(leased, lease(1100))).toEqual({
      state: 'leased',
      attempts: 0,
      leaseUntil: 1200,
    })
  })

  it('never leases finished entries', () => {
    expect(
      transition({ state: 'done', attempts: 0, enrichedAt: 1 }, lease(5)),
    ).toBeNull()
    expect(transition({ state: 'failed', attempts: 5 }, lease(5))).toBeNull()
  })

  it('returns a failed lease to pending until the attempts run out', () => {
    const leased = (attempts: number): EnrichStatus => ({
      state: 'leased',
      attempts,
      leaseUntil: 0,
    })
    expect(transition(leased(0), { kind: 'fail', now: 1 })).toEqual({
      state: 'pending',
      attempts: 1,
    })
    expect(
      transition(leased(MAX_ATTEMPTS - 1), { kind: 'fail', now: 1 }),
    ).toEqual({ state: 'failed', attempts: MAX_ATTEMPTS })
  })

  it('ignores a repeated fail once the lease is gone', () => {
    expect(
      transition({ state: 'pending', attempts: 1 }, { kind: 'fail', now: 1 }),
    ).toBeNull()
    expect(
      transition(
        { state: 'done', attempts: 0, enrichedAt: 1 },
        { kind: 'fail', now: 2 },
      ),
    ).toBeNull()
  })

  it('completes from any state and keeps the first completion time', () => {
    const done = transition(
      { state: 'leased', attempts: 1, leaseUntil: 0 },
      { kind: 'complete', now: 10 },
    )
    expect(done).toEqual({ state: 'done', attempts: 1, enrichedAt: 10 })
    if (!done) throw new Error('unreachable')
    expect(transition(done, { kind: 'complete', now: 20 })).toEqual(done)
    expect(
      transition(
        { state: 'failed', attempts: 5 },
        { kind: 'complete', now: 30 },
      ),
    ).toEqual({ state: 'done', attempts: 5, enrichedAt: 30 })
  })
})
