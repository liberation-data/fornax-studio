import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { imageRequest } from './Image'
import { DropZone } from './parts'
import { IMAGE_SIZES, MAX_REF_IMAGES, refHelp, refProblem, refsTaken, refsToRead, sizeFor } from './pictures'

const FORM = { prompt: ' make it night ', width: 1024, height: 768, steps: 20, cfg: 2.5, seed: '' }

describe('reference images', () => {
  it('are taken as the preset says', () => {
    expect(refsTaken({ refImages: 'required' })).toBe('required')
    expect(refsTaken({ refImages: 'optional' })).toBe('optional')
    expect(refsTaken({ steps: 8 })).toBeNull()
    expect(refsTaken(undefined)).toBeNull()
    expect(refsTaken({ refImages: 'yes' })).toBeNull()
  })

  it('are needed by an editor, with the backend’s words, and at most four', () => {
    expect(refProblem('required', 0, 'Qwen-Image-Edit 2511')).toBe('Qwen-Image-Edit 2511 edits an image: add a reference image')
    expect(refProblem('required', 1, 'Qwen-Image-Edit 2511')).toBeNull()
    expect(refProblem('optional', 0, 'FLUX.2 [klein] base 4B')).toBeNull()
    expect(refProblem('optional', MAX_REF_IMAGES + 1, 'FLUX.2 [klein] base 4B')).toBe('At most 4 reference images')
  })

  it('are read as PNGs and JPEGs, as many as there is room for, saying what was left out', () => {
    const png = (name: string) => ({ name, type: 'image/png' })
    const gif = { name: 'cat.gif', type: 'image/gif' }
    expect(refsToRead([png('a'), { name: 'b', type: 'image/jpeg' }], 0)).toEqual({ take: [png('a'), { name: 'b', type: 'image/jpeg' }], problem: null })
    expect(refsToRead([gif, png('a')], 0)).toEqual({ take: [png('a')], problem: 'A PNG or JPEG, please.' })
    expect(refsToRead([png('a'), png('b'), png('c')], 2)).toEqual({ take: [png('a'), png('b')], problem: 'At most 4 reference images' })
    expect(refsToRead([png('a')], MAX_REF_IMAGES)).toEqual({ take: [], problem: 'At most 4 reference images' })
    expect(refsToRead([png('a')], MAX_REF_IMAGES + 1).take).toEqual([])
  })

  it('say what they are for', () => {
    expect(refHelp('required')).toMatch(/to edit/)
    expect(refHelp('optional')).toMatch(/^Optional: up to 4/)
  })

  it('go in the request as OpenAI’s images-edit request has them, and only when there are some', () => {
    expect(imageRequest('image:qwen-image-edit', FORM, ['data:image/png;base64,AA', 'data:image/png;base64,BB'])).toEqual({
      model: 'image:qwen-image-edit', prompt: 'make it night', width: 1024, height: 768, steps: 20, cfg: 2.5, seed: -1,
      image: ['data:image/png;base64,AA', 'data:image/png;base64,BB'],
    })
    expect(imageRequest('image:flux2-klein', FORM)).not.toHaveProperty('image')
    expect(imageRequest('image:flux2-klein', FORM, [])).not.toHaveProperty('image')
  })
})

describe('sizeFor', () => {
  it('fits an image model’s limits: multiples of 16, from 256 to 2048', () => {
    expect(sizeFor(1600, 900, 1024 * 1024, IMAGE_SIZES)).toEqual({ width: 1360, height: 768 })
    expect(sizeFor(1000, 1000, 1024 * 1024, IMAGE_SIZES)).toEqual({ width: 1024, height: 1024 })
    const tall = sizeFor(100, 4000, 1024 * 1024, IMAGE_SIZES)
    expect(tall.width).toBe(256)
    expect(tall.height).toBe(2048)
    for (const s of [sizeFor(1234, 567, 768 * 768, IMAGE_SIZES), sizeFor(333, 777, 1024 * 1024, IMAGE_SIZES)]) {
      expect(s.width % 16).toBe(0)
      expect(s.height % 16).toBe(0)
    }
  })
})

describe('DropZone', () => {
  const zone = (props: { busy: boolean; multiple?: boolean }) =>
    renderToStaticMarkup(createElement(DropZone, { label: 'Drop here', onFiles: () => {}, ...props }, 'Drop a PNG'))

  it('is a button by keyboard too, with a picker for PNGs and JPEGs: several when the window takes several', () => {
    const html = zone({ busy: false, multiple: true })
    expect(html).toContain('role="button"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('aria-label="Drop here"')
    expect(html).toMatch(/<input[^>]*accept="image\/png,image\/jpeg"[^>]*multiple/)
    expect(zone({ busy: false })).not.toContain('multiple')
  })

  it('says it is disabled while busy', () => {
    expect(zone({ busy: true })).toContain('aria-disabled="true"')
    expect(zone({ busy: false })).not.toContain('aria-disabled')
  })
})
