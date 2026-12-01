import { describe, expect, it } from 'vitest'
import { clipSize, cropped, firstFrameProblem, framesAllowed, longClip, recipe, sizeFor, videoPhase, videoRequest } from './Video'

const form = {
  prompt: ' a fornax at dusk ', image: null, width: 672, height: 448, frames: 49, fps: 24, steps: 8, cfg: 1, seed: '', twoStage: true, audio: true,
}

describe('videoRequest', () => {
  it('leaves the steps to the two-stage recipe, and sends no image when there is none', () => {
    expect(videoRequest('video:ltx-2.5-distilled', form)).toEqual({
      model: 'video:ltx-2.5-distilled', prompt: 'a fornax at dusk', width: 672, height: 448, frames: 49, fps: 24, cfg: 1, seed: -1,
      twoStage: true, audio: true,
    })
  })

  it('sends the steps for one pass, the first frame, and sound off', () => {
    const r = videoRequest('video:ltx-2.5-dev', { ...form, twoStage: false, audio: false, steps: 20, seed: '7', image: 'data:image/png;base64,AAAA' })
    expect(r).toMatchObject({ twoStage: false, audio: false, steps: 20, seed: 7, image: 'data:image/png;base64,AAAA' })
  })
})

describe('video form', () => {
  it('takes 8n + 1 frames', () => {
    expect([9, 49, 121, 257, 313].every(framesAllowed)).toBe(true)
    expect([8, 48, 50, 314, 1].some(framesAllowed)).toBe(false)
  })

  it('flags long clips at full size', () => {
    expect(longClip({ frames: 313, width: 672, height: 448, twoStage: true })).toBe(true)
    expect(longClip({ frames: 49, width: 672, height: 448, twoStage: true })).toBe(false)
    expect(longClip({ frames: 313, width: 336, height: 224, twoStage: true })).toBe(false)
    expect(longClip({ frames: 241, width: 672, height: 448, twoStage: true })).toBe(false)
    expect(longClip({ frames: 257, width: 672, height: 448, twoStage: true })).toBe(true)
    expect(longClip({ frames: 257, width: 1344, height: 896, twoStage: false })).toBe(true)
  })

  it('doubles the size for two-stage', () => {
    expect(clipSize({ width: 672, height: 448, twoStage: true })).toEqual({ width: 1344, height: 896 })
    expect(clipSize({ width: 672, height: 448, twoStage: false })).toEqual({ width: 672, height: 448 })
  })

  it('says which stage a render is in', () => {
    expect(videoPhase(null, 'generating')).toBe('Reading the prompt…')
    expect(videoPhase({ step: 3, steps: 8, secondsPerStep: 1, stage: 1, stages: 2 }, 'generating')).toBe('Draft: step 3 of 8')
    expect(videoPhase({ step: 1, steps: 3, secondsPerStep: 1, stage: 2, stages: 2 }, 'generating')).toBe('Refine at twice the size: step 1 of 3')
    expect(videoPhase({ step: 5, steps: 20, secondsPerStep: 1, stage: 1, stages: 1 }, 'generating')).toBe('Step 5 of 20')
    expect(videoPhase({ step: 3, steps: 3, secondsPerStep: 1, stage: 2, stages: 2 }, 'encoding')).toBe('Making the .mp4…')
  })
})

describe('a model’s recipe', () => {
  it('is what its preset says, and everything for a backend that says nothing', () => {
    expect(recipe({ twoStage: true, cfgFixed: true })).toEqual({ canTwoStage: true, cfgFixed: true })
    expect(recipe({ twoStage: false, cfgFixed: false })).toEqual({ canTwoStage: false, cfgFixed: false })
    expect(recipe({ cfg: 3 })).toEqual({ canTwoStage: true, cfgFixed: false })
    expect(recipe(undefined)).toEqual({ canTwoStage: true, cfgFixed: false })
  })

  it('keeps a request from asking for what the backend refuses', () => {
    const dev = videoRequest('video:ltx-2.5-dev', { ...form, steps: 20, cfg: 3 }, { twoStage: false, cfgFixed: false })
    expect(dev).toMatchObject({ twoStage: false, steps: 20, cfg: 3 })
    const distilled = videoRequest('video:ltx-2.5-distilled', { ...form, cfg: 3 }, { twoStage: true, cfgFixed: true })
    expect(distilled).toMatchObject({ twoStage: true, cfg: 1 })
    expect(distilled).not.toHaveProperty('steps')
  })
})

describe('a clip’s size from its first frame', () => {
  const area = 672 * 448
  it('has the picture’s shape, in multiples of 32', () => {
    expect(sizeFor(1024, 1024, area)).toEqual({ width: 544, height: 544 })
    expect(sizeFor(1344, 896, area)).toEqual({ width: 672, height: 448 })
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1600, 1200], [3024, 4032], [1000, 700], [240, 100], [100, 240], [64, 64]] as const) {
      const c = sizeFor(w, h, area)
      expect(c.width % 32).toBe(0)
      expect(c.height % 32).toBe(0)
      expect(cropped({ width: w, height: h }, c)).toBeLessThan(0.06)
      expect(c.width * c.height).toBeGreaterThan(area * 0.8)
      expect(c.width * c.height).toBeLessThan(area * 1.25)
    }
  })

  it('stays within what the backend takes', () => {
    for (const area of [128 * 128, 1536 * 1536]) for (const [w, h] of [[2400, 1000], [1000, 2400], [1, 1]] as const) {
      const c = sizeFor(w, h, area)
      for (const side of [c.width, c.height]) expect(side >= 128 && side <= 1536).toBe(true)
    }
  })

  it('says how much is cut off', () => {
    expect(cropped({ width: 1024, height: 1024 }, { width: 672, height: 448 })).toBeCloseTo(1 / 3)
    expect(cropped({ width: 448, height: 672 }, { width: 672, height: 448 })).toBeCloseTo(1 - 4 / 9)
    expect(cropped({ width: 1344, height: 896 }, { width: 672, height: 448 })).toBeCloseTo(0)
  })

  it('refuses what the backend would, saying why', () => {
    expect(firstFrameProblem(1024, 1024)).toBeNull()
    expect(firstFrameProblem(64, 64)).toBeNull()
    expect(firstFrameProblem(240, 100)).toBeNull()
    expect(firstFrameProblem(63, 200)).toContain('at least 64')
    expect(firstFrameProblem(500, 60)).toContain('at least 64')
    expect(firstFrameProblem(241, 100)).toContain('too long')
    expect(firstFrameProblem(100, 241)).toContain('too long')
  })
})
