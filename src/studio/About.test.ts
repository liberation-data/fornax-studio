import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchAbout } from './About'
import type { AboutFacts } from './aboutText'

const facts = (answering: boolean, backend: string | null) => ({ answering, backend }) as AboutFacts
const DOWN = facts(false, null)
const YET = facts(true, null)
const UP = facts(true, 'Vulkan')
const reads = (...answers: (AboutFacts | null | Error)[]) =>
  vi.fn(() => {
    const next = (answers.length > 1 ? answers.shift() : answers[0]) ?? null
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
  })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('what is running', () => {
  it('is read again until the backend is up and has told its GPU engine, then no more', async () => {
    const read = reads(DOWN, YET, UP)
    const told = vi.fn()
    watchAbout(read, told)
    await vi.advanceTimersByTimeAsync(60000)
    expect(told.mock.calls.map(([f]) => f as unknown)).toEqual([DOWN, YET, UP])
    expect(read).toHaveBeenCalledTimes(3)
  })
  it('is not read for ever: a build for the CPU has no GPU engine to tell', async () => {
    const read = reads(YET)
    watchAbout(read, () => {})
    await vi.advanceTimersByTimeAsync(600000)
    expect(read).toHaveBeenCalledTimes(5)
  })
  it('is read again when it could not be', async () => {
    const told = vi.fn()
    watchAbout(reads(new Error('no'), UP), told)
    await vi.advanceTimersByTimeAsync(60000)
    expect(told.mock.calls).toEqual([[UP]])
  })
  it('is told to no one who has gone', async () => {
    const told = vi.fn()
    const read = reads(DOWN)
    watchAbout(read, told)()
    await vi.advanceTimersByTimeAsync(60000)
    expect(told).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledOnce()
  })
})
