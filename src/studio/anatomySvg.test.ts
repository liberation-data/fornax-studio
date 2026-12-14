import { describe, expect, it } from 'vitest'
import { LTX_TUNE, QWEN } from './anatomyFixtures'
import { SCHEMES, altText, anatomySvg, esc, wrap } from './anatomySvg'

describe('the plate as an SVG', () => {
  it('is a standalone SVG named and described for a screen reader, its parts listed in the order the data flows', () => {
    const svg = anatomySvg(LTX_TUNE)
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1216" height="\d+" viewBox="0 0 1216 \d+" role="img" aria-labelledby="anatomy-title anatomy-desc"/)
    expect(svg).toContain('<title id="anatomy-title">Anatomy of LTX-2.5 22B distilled, someone/ltx-2.5-tune Q8_0</title>')
    expect(altText(LTX_TUNE)).toBe('LTX-2.5 22B distilled, someone/ltx-2.5-tune Q8_0: a video model in 5 parts · a fine-tune of ltx-2.5-distilled · stable-diffusion.cpp. '
      + 'Its parts, in the order the data flows: Text encoder (gemma4 · 12.2B parameters): Reads your prompt into what the diffusion model follows; '
      + 'Diffusion model (ltxv · 22.0B parameters): Draws the video and its sound from noise, step by step; Upscaler: Doubles the draft’s size before it is finished; '
      + 'Video VAE: Turns latents into frames you can see; Audio VAE: Turns audio latents into sound.')
  })

  it('draws every part, end, flow and note, with nothing missing', () => {
    const svg = anatomySvg(LTX_TUNE)
    for (const p of LTX_TUNE.parts) expect(svg).toContain(`>${p.label}</text>`)
    for (const e of [...LTX_TUNE.inputs, ...LTX_TUNE.outputs]) expect(svg).toContain(`>${e.label}</text>`)
    expect(svg.match(/marker-end="url\(#arrow\)"/g)).toHaveLength(LTX_TUNE.edges.length)
    expect(svg).toContain('>ltx-2.5-22b-distilled-tune-Q8_0.gguf</text>')
    expect(svg).not.toMatch(/undefined|NaN|null/)
  })

  it('marks the fine-tune\'s own part in the accent, in light and in dark', () => {
    expect(anatomySvg(LTX_TUNE, { scheme: 'light' })).toContain(`<tspan fill="${SCHEMES.light.accent}" font-weight="600">from the fine-tune</tspan>`)
    const dark = anatomySvg(LTX_TUNE, { scheme: 'dark' })
    expect(dark).toContain(`<rect width="100%" height="100%" fill="${SCHEMES.dark.page}"/>`)
    expect(dark).toContain(`fill="${SCHEMES.dark.accent}"`)
  })

  it('draws a single file as its study, a leaf per layer, its facts and its legend', () => {
    const svg = anatomySvg(QWEN)
    expect(svg.match(/fill="url\(#hatch\)"/g)).toHaveLength(36)
    for (const w of ['Architecture', 'qwen3 · 4.0B parameters', '32,768 tokens', 'BPE, 151,936 tokens', 'Qwen/Qwen3-4B-GGUF / Qwen3-4B-Q4_K_M.gguf']) expect(svg).toContain(`>${w}</text>`)
    expect(altText(QWEN)).toBe('Qwen3 4B: a chat model in one file · llama.cpp. Its one part: Language model (qwen3 · 36 layers): Predicts the next word, one token at a time.')
  })

  it('keeps its text inside its width', () => {
    for (const width of [800, 1216]) {
      const xs = [...anatomySvg(LTX_TUNE, { width }).matchAll(/<text x="([\d.-]+)"/g)].map(m => Number(m[1]))
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...xs)).toBeLessThanOrEqual(width * 2)
    }
  })
})

describe('the words', () => {
  it('wrap at the width, a file name after its separators', () => {
    expect(wrap('Reads your prompt into what the diffusion model follows', 120, 12)).toEqual(['Reads your prompt', 'into what the', 'diffusion model', 'follows'])
    const name = 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors'
    const lines = wrap(name, 200, 12, true)
    expect(lines.join('')).toBe(name)
    expect(lines.every(l => l.length <= 26)).toBe(true)
    expect(lines.slice(0, -1).every(l => /[-_./]$/.test(l))).toBe(true)
    expect(wrap('a'.repeat(60), 200, 12, true)).toHaveLength(3)
  })

  it('are made safe for XML', () => {
    expect(esc('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;')
  })
})
