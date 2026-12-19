import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { imageRequest } from './Image'
import { DropZone } from './parts'
import { IMAGE_SIZES, MAX_PICTURE_BYTES, MAX_REF_IMAGES, fileTooLarge, pixelsTooMany, refHelp, refProblem, refsMost, refsNext, refsStart, refsTaken, refsToRead, sizeFor } from './pictures'
import type { RefImage, RefsAction, RefsState, RefsTaken } from './pictures'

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

describe('refsNext: the reference images, one action at a time', () => {
  const pic = (name: string, width = 1024, height = 1024): RefImage => ({ name, url: `data:${name}`, width, height })
  const file = (name: string, size = 1000) => ({ name, type: 'image/png', size })
  const have = (n: number) => Array.from({ length: n }, (_, i) => pic(`in${i}.png`))
  const state = (refs: RefImage[], most = MAX_REF_IMAGES, taken: RefsTaken = 'optional', message: string | null = null, cut = false): RefsState =>
    ({ refs, most, taken, message, cut })
  const names = (s: { refs: readonly RefImage[] }) => s.refs.map(r => r.name)

  // The model's own most (its preset's maxRefImages, else four) and whether it takes them, as refsStart is given them.
  it.each([
    ['a preset of 3', { refImages: 'required', maxRefImages: 3 }, undefined, 3, 'required'],
    ['a preset of 4', { refImages: 'optional', maxRefImages: 4 }, undefined, 4, 'optional'],
    ['a preset of 10', { refImages: 'optional', maxRefImages: 10 }, undefined, 10, 'optional'],
    ['a preset of 1', { refImages: 'optional', maxRefImages: 1 }, undefined, 1, 'optional'],
    ['a server model, image_edit', {}, ['image_edit'], MAX_REF_IMAGES, 'required'],
    ['a server model, image + image_edit', {}, ['image', 'image_edit'], MAX_REF_IMAGES, 'optional'],
    ['a server model, no traits', {}, [], MAX_REF_IMAGES, null],
  ] as const)('%s: at most %#', (_, defaults, capabilities, most, taken) => {
    const start = refsStart(refsMost(defaults), refsTaken(defaults, capabilities))
    expect(start).toEqual({ refs: [], most, taken, message: null, cut: false })
    const files = Array.from({ length: most + 2 }, (_, i) => file(`${i}.png`))
    const dropped = refsNext(start, { type: 'dropped', files })
    if (!taken) {
      expect(dropped.read).toEqual([])
      return
    }
    expect(dropped.read).toHaveLength(most)
    expect(dropped.message).toBe(`At most ${most} reference image${most === 1 ? '' : 's'}.`)
    const read = refsNext(dropped, { type: 'read', pictures: dropped.read!.map(f => pic(f.name)) })
    expect(read.refs).toHaveLength(most)
  })

  it.each<[string, RefsState, RefsAction, string[], string | null, string[]?]>([
    ['a smaller most during a read, the list already over it: the ones in stay, the new one is cut, and that is said',
      state(have(3), 2), { type: 'read', pictures: [pic('new.png')] }, ['in0.png', 'in1.png', 'in2.png'], 'At most 2 reference images.'],
    ['a smaller most during a read, the list under it: the new ones fill the room, the rest cut and said',
      state(have(1), 2), { type: 'read', pictures: [pic('a.png'), pic('b.png')] }, ['in0.png', 'a.png'], 'At most 2 reference images.'],
    ['a smaller most during a read, room enough: all in, nothing said',
      state(have(1), 3), { type: 'read', pictures: [pic('a.png')] }, ['in0.png', 'a.png'], null],
    ['the cut of a most of one says it in the singular',
      state(have(1), 1), { type: 'read', pictures: [pic('a.png')] }, ['in0.png'], 'At most 1 reference image.'],
    ['a picture removed, and what was said with it',
      state(have(3), 4, 'optional', 'At most 4 reference images.'), { type: 'removed', index: 1 }, ['in0.png', 'in2.png'], null],
    ['an unreadable picture among good ones: the good ones in, the bad one named',
      state([]), { type: 'read', pictures: [pic('a.png'), { name: 'broken.png', failed: true }, pic('b.png')] }, ['a.png', 'b.png'], "broken.png can't be read as an image."],
    ['only unreadable pictures: none in, the last named',
      state(have(1), 4, 'optional', 'earlier'), { type: 'read', pictures: [{ name: 'x.png', failed: true }] }, ['in0.png'], "x.png can't be read as an image."],
    ['a picture with too many pixels: left out, in the backend’s words',
      state([]), { type: 'read', pictures: [pic('9000x9000.png', 9000, 9000), pic('a.png')] }, ['a.png'], '9000x9000.png is too large: at most 64 megapixels.'],
    ['a file too large by bytes: not read, in the backend’s words',
      state([]), { type: 'dropped', files: [file('huge.png', MAX_PICTURE_BYTES + 1), file('a.png')] }, [], 'huge.png is too large: at most 47 MB.', ['a.png']],
    ['a file that isn’t a PNG or JPEG: not read, and said',
      state([]), { type: 'dropped', files: [{ name: 'cat.gif', type: 'image/gif' }, file('a.png')] }, [], 'A PNG or JPEG, please.', ['a.png']],
    ['a drop with no room: nothing read, and said',
      state(have(4)), { type: 'dropped', files: [file('a.png')] }, ['in0.png', 'in1.png', 'in2.png', 'in3.png'], 'At most 4 reference images.', []],
    ['a drop for a model that takes none: nothing read',
      state([], 4, null), { type: 'dropped', files: [file('a.png')] }, [], null, []],
    ['a smaller model: the list kept as it is, said by refProblem',
      state(have(3)), { type: 'model', most: 2, taken: 'required' }, ['in0.png', 'in1.png', 'in2.png'], null],
    ['pictures read once the model takes none: let go, and nothing said',
      state([], 4, null, 'At most 4 reference images.'), { type: 'read', pictures: [pic('a.png')] }, [], null],
    // When one drop has several problems: a cut is said over the others, else the last one found.
    ['a drop cut, with a file too large among those kept: the cut is said',
      state(have(3)), { type: 'dropped', files: [file('huge.png', MAX_PICTURE_BYTES + 1), file('a.png')] }, ['in0.png', 'in1.png', 'in2.png'], 'At most 4 reference images.', []],
    ['a drop with a GIF and a file too large: the last found is said',
      state([]), { type: 'dropped', files: [{ name: 'cat.gif', type: 'image/gif' }, file('huge.png', MAX_PICTURE_BYTES + 1)] }, [], 'huge.png is too large: at most 47 MB.', []],
    ['a drop’s cut, then an unreadable picture in its read: the cut is still said',
      state(have(3), 4, 'optional', 'At most 4 reference images.', true), { type: 'read', pictures: [{ name: 'broken.png', failed: true }] }, ['in0.png', 'in1.png', 'in2.png'], 'At most 4 reference images.'],
    ['a drop’s cut at a most since grown, then a picture with too many pixels: the cut is still said',
      state(have(1), 10, 'optional', 'At most 4 reference images.', true), { type: 'read', pictures: [pic('9000x9000.png', 9000, 9000)] }, ['in0.png'], 'At most 4 reference images.'],
  ])('%s', (_, before, action, refs, message, read) => {
    const next = refsNext(before, action)
    expect(names(next)).toEqual(refs)
    expect(next.message).toBe(message)
    if (read) expect(next.read!.map(f => f.name)).toEqual(read)
  })

  it('a change of model that changes nothing is the same state, and one that does takes the new most and traits', () => {
    const s = state(have(1), 4, 'optional')
    expect(refsNext(s, { type: 'model', most: 4, taken: 'optional' })).toBe(s)
    expect(refsNext(s, { type: 'model', most: 10, taken: 'required' })).toMatchObject({ most: 10, taken: 'required', refs: s.refs })
  })

  it('two quick drops over the most: the second, made once the first is in, gets only the room left, and says so', () => {
    let s = state([])
    for (const names of [['a.png', 'b.png', 'c.png'], ['d.png', 'e.png', 'f.png']]) {
      const dropped = refsNext(s, { type: 'dropped', files: names.map(n => file(n)) })
      s = refsNext(dropped, { type: 'read', pictures: dropped.read!.map(f => pic(f.name)) })
    }
    expect(names(s)).toEqual(['a.png', 'b.png', 'c.png', 'd.png'])
    expect(s.message).toBe('At most 4 reference images.')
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
