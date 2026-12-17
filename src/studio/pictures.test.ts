import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { imageRequest } from './Image'
import { DropZone } from './parts'
import { IMAGE_SIZES, MAX_PICTURE_BYTES, MAX_REF_IMAGES, fileTooLarge, pixelsTooMany, refHelp, refProblem, refsMost, refsTaken, refsToRead, sizeFor } from './pictures'

const FORM = { prompt: ' make it night ', width: 1024, height: 768, steps: 20, cfg: 2.5, seed: '' }

describe('reference images', () => {
  it('are taken as the preset says', () => {
    expect(refsTaken({ refImages: 'required' })).toBe('required')
    expect(refsTaken({ refImages: 'optional' })).toBe('optional')
    expect(refsTaken({ steps: 8 })).toBeNull()
    expect(refsTaken(undefined)).toBeNull()
    expect(refsTaken({ refImages: 'yes' })).toBeNull()
  })

  it('are taken by a server’s model with no preset here as its traits there say, as the backend tells it', () => {
    expect(refsTaken({}, ['image_edit'])).toBe('required')
    expect(refsTaken({}, ['image', 'image_edit'])).toBe('optional')
    expect(refsTaken({}, ['image'])).toBeNull()
    expect(refsTaken(undefined, ['image_edit'])).toBe('required')
    expect(refsTaken({ refImages: '' }, ['image', 'image_edit'])).toBeNull()
    expect(refsTaken({ refImages: 'required' }, ['image', 'image_edit'])).toBe('required')
  })

  it('are at most the preset’s own number, else four', () => {
    expect(refsMost({ maxRefImages: 3 })).toBe(3)
    expect(refsMost({ maxRefImages: 10 })).toBe(10)
    expect(refsMost({})).toBe(MAX_REF_IMAGES)
    expect(refsMost(undefined)).toBe(MAX_REF_IMAGES)
    expect(refsToRead([{ type: 'image/png' }, { type: 'image/png' }], 2, 3)).toEqual({ take: [{ type: 'image/png' }], problem: 'At most 3 reference images.' })
    expect(refProblem('required', 4, 'Qwen-Image-Edit 2511', 3)).toBe('At most 3 reference images.')
    expect(refHelp('optional', 10)).toMatch(/^Optional: up to 10/)
    expect(refHelp('optional', 1)).toBe('Optional: a PNG or JPEG to draw from. The image takes its shape.')
  })

  it('are needed by an editor, with the backend’s words, and at most four', () => {
    expect(refProblem('required', 0, 'Qwen-Image-Edit 2511')).toBe('Qwen-Image-Edit 2511 edits an image: add a reference image')
    expect(refProblem('required', 1, 'Qwen-Image-Edit 2511')).toBeNull()
    expect(refProblem('optional', 0, 'FLUX.2 [klein] base 4B')).toBeNull()
    expect(refProblem('optional', MAX_REF_IMAGES + 1, 'FLUX.2 [klein] base 4B')).toBe('At most 4 reference images.')
  })

  it('are read as PNGs and JPEGs, as many as there is room for, saying what was left out', () => {
    const png = (name: string) => ({ name, type: 'image/png' })
    const gif = { name: 'cat.gif', type: 'image/gif' }
    expect(refsToRead([png('a'), { name: 'b', type: 'image/jpeg' }], 0)).toEqual({ take: [png('a'), { name: 'b', type: 'image/jpeg' }], problem: null })
    expect(refsToRead([gif, png('a')], 0)).toEqual({ take: [png('a')], problem: 'A PNG or JPEG, please.' })
    expect(refsToRead([png('a'), png('b'), png('c')], 2)).toEqual({ take: [png('a'), png('b')], problem: 'At most 4 reference images.' })
    expect(refsToRead([png('a')], MAX_REF_IMAGES)).toEqual({ take: [], problem: 'At most 4 reference images.' })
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

describe('a picture too large to send', () => {
  it('is said of its file before it is read, with room left in the backend’s 64 MB for base64 and the rest', () => {
    expect(MAX_PICTURE_BYTES * 4 / 3).toBeLessThan(64 << 20)
    expect(fileTooLarge({ name: 'a.png', size: MAX_PICTURE_BYTES })).toBeNull()
    expect(fileTooLarge({ name: 'a.png', size: MAX_PICTURE_BYTES + 1 })).toBe('a.png is too large: at most 47 MB.')
  })

  it('is said of its pixels in the backend’s words: at most 64 megapixels', () => {
    expect(pixelsTooMany('a.png', 8000, 8000)).toBeNull()
    expect(pixelsTooMany('a.png', 8000, 8001)).toBe('a.png is too large: at most 64 megapixels.')
    expect(pixelsTooMany('a.png', 1024, 1024)).toBeNull()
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
