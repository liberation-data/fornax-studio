// Pictures the user gives a window: read in the page as data: URLs, the size a picture's shape asks for, and an image
// model's reference images (what the backend takes as /api/image's `image`, as OpenAI's images-edit request has it).

/** A file or blob as a data: URL, read in the page. */
export const readAsDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error ?? new Error('could not read the image'))
  reader.readAsDataURL(blob)
})

/** A picture's own size, once the page has decoded it (the right way up, as a phone's picture is to be seen). */
export const naturalSize = (url: string) => new Promise<{ width: number; height: number }>((resolve, reject) => {
  const picture = new Image()
  picture.onload = () => resolve({ width: picture.naturalWidth, height: picture.naturalHeight })
  picture.onerror = () => reject(new Error('not an image'))
  picture.src = url
})

/** The most pixels a picture sent may have, as the backend has it (a 64 MP photo is 8000 × 8000). */
export const MAX_PICTURE_PIXELS = 64_000_000

/**
 * The largest file read as a picture. The backend reads a request of at most 64 MB, and a picture goes in it as base64,
 * a third larger than the file: 47 MB leaves room for the rest of the request. Several such pictures in one request are
 * still too many, which the backend then says.
 */
export const MAX_PICTURE_BYTES = 47 << 20

/** Why a file is too large to send as a picture, before it is read; null when it isn't. */
export function fileTooLarge(file: { name: string; size: number }): string | null {
  return file.size > MAX_PICTURE_BYTES ? `${file.name} is too large: at most ${MAX_PICTURE_BYTES >> 20} MB.` : null
}

/** Why a picture of this size is too large to send, in the backend's words, so it is said before sending; null when it isn't. */
export function pixelsTooMany(name: string, width: number, height: number): string | null {
  return width * height > MAX_PICTURE_PIXELS ? `${name} is too large: at most ${MAX_PICTURE_PIXELS / 1_000_000} megapixels.` : null
}

/** The sizes a window allows: each side a multiple of `step`, from `min` to `max`. LTX's by default. */
export interface SizeLimits { step: number; min: number; max: number }
export const LTX_SIZES: SizeLimits = { step: 32, min: 128, max: 1536 }
export const IMAGE_SIZES: SizeLimits = { step: 16, min: 256, max: 2048 }

/** The size nearest a picture's shape at about `area` pixels, within the limits. */
export function sizeFor(w: number, h: number, area: number, limits: SizeLimits = LTX_SIZES): { width: number; height: number } {
  const { step, min, max } = limits
  const ratio = w / h
  const side = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step))
  const ideal = Math.sqrt(area * ratio)
  let best = { width: side(ideal), height: side(ideal / ratio) }
  const off = (c: { width: number; height: number }) =>
    Math.abs(Math.log(c.width / c.height / ratio)) + 0.25 * Math.abs(Math.log((c.width * c.height) / area))
  for (const dw of [-step, 0, step]) for (const dh of [-step, 0, step]) {
    const c = { width: side(ideal + dw), height: side(ideal / ratio + dh) }
    if (off(c) < off(best) - 1e-9) best = c
  }
  return best
}

/**
 * The most reference images an image request may send to a model whose preset doesn't say how many ("maxRefImages"),
 * as the backend has it.
 */
export const MAX_REF_IMAGES = 4

/** A reference image the user gave: its name, its data: URL, and its size. */
export interface RefImage { name: string; url: string; width: number; height: number }

/** Whether an image model takes reference images: it needs one (an editor), may have some, or takes none. */
export type RefsTaken = 'required' | 'optional' | null

/**
 * Whether an image model takes reference images, from its preset; for a server's model that is none of this computer's
 * presets, from its traits there, as the backend tells it: `image_edit` alone needs one, with `image` may have some.
 */
export function refsTaken(defaults: Record<string, unknown> | undefined, capabilities?: readonly string[]): RefsTaken {
  const r = defaults?.refImages
  if (r === 'required' || r === 'optional') return r
  if (defaults && 'refImages' in defaults) return null
  if (!capabilities?.includes('image_edit')) return null
  return capabilities.includes('image') ? 'optional' : 'required'
}

/** The most reference images a model takes in one request: its preset's "maxRefImages", else MAX_REF_IMAGES. */
export function refsMost(defaults: Record<string, unknown> | undefined): number {
  const most = defaults?.maxRefImages
  return typeof most === 'number' && most > 0 ? most : MAX_REF_IMAGES
}

/**
 * Of the files dropped or chosen, the ones to read as reference images when `have` are already in: PNGs and JPEGs, as
 * many as there is room for (of `most`); and what to say of the rest, or null.
 */
export function refsToRead<F extends { type: string }>(files: readonly F[], have: number, most = MAX_REF_IMAGES): { take: F[]; problem: string | null } {
  const pictures = files.filter(f => /^image\/(png|jpeg)$/.test(f.type))
  const room = Math.max(0, most - have)
  const problem = pictures.length > room ? atMost(most)
    : pictures.length < files.length ? 'A PNG or JPEG, please.' : null
  return { take: pictures.slice(0, room), problem }
}

/** A file dropped or chosen as a reference image, before it is read. */
export interface RefFile { name: string; type: string; size?: number }

/** A picture read in the page, or one that couldn't be. */
export type RefRead = RefImage | { name: string; failed: true }

/**
 * The reference images a window has, with what the model now chosen takes (it may change while pictures are read), and
 * what the field says of the last change, or null.
 */
export interface RefsState { refs: readonly RefImage[]; most: number; taken: RefsTaken; message: string | null }

/** What happens to the reference images. */
export type RefsAction<F extends RefFile = RefFile> =
  | { type: 'dropped'; files: readonly F[] }
  | { type: 'read'; pictures: readonly RefRead[] }
  | { type: 'removed'; index: number }
  | { type: 'model'; most: number; taken: RefsTaken }

/** No reference images yet, for a model that takes `taken`, at most `most`. */
export const refsStart = (most: number, taken: RefsTaken): RefsState => ({ refs: [], most, taken, message: null })

/**
 * The reference images after an action, and what the field says; for a drop, also the files to read (as many as there is
 * room for, each small enough), whose pictures come back as a 'read'. The pictures already in stay in when the model's
 * most shrinks: only new ones are cut, and that is said. Pictures read once the model takes none are let go. When one
 * drop has several problems, a cut is said over the others (pictures left out unsaid would be lost silently); else the
 * last one found. A change of model that changes nothing is the same state.
 */
export function refsNext<F extends RefFile>(state: RefsState, action: RefsAction<F>): RefsState & { read?: F[] } {
  switch (action.type) {
    case 'dropped': {
      if (!state.taken) return { ...state, read: [] }
      const { take, problem } = refsToRead(action.files, state.refs.length, state.most)
      let message = problem
      const read: F[] = []
      for (const file of take) {
        const large = file.size == null ? null : fileTooLarge({ name: file.name, size: file.size })
        if (!large) read.push(file)
        else if (!isCut(message)) message = large
      }
      return { ...state, message, read }
    }
    case 'read': {
      if (!state.taken) return { ...state, message: null }
      let message = state.message
      const good: RefImage[] = []
      for (const p of action.pictures) {
        const bad = 'failed' in p ? `${p.name} can't be read as an image.` : pixelsTooMany(p.name, p.width, p.height)
        if (!bad) good.push(p as RefImage)
        else if (!isCut(message)) message = bad
      }
      if (!good.length) return { ...state, message }
      const room = Math.max(0, state.most - state.refs.length)
      if (good.length > room) message = atMost(state.most)
      return { ...state, refs: [...state.refs, ...good.slice(0, room)], message }
    }
    case 'removed':
      return { ...state, refs: state.refs.filter((_, k) => k !== action.index), message: null }
    case 'model':
      return action.most === state.most && action.taken === state.taken ? state : { ...state, most: action.most, taken: action.taken }
  }
}

/** What is said when pictures are left out for the model's most. */
export const atMost = (most: number) => `At most ${most} reference image${most === 1 ? '' : 's'}.`

/** Whether what the field says is a cut, of any most (the model's may change between a drop and its read). */
const isCut = (message: string | null) => message != null && /^At most \d+ reference images?\.$/.test(message)

/** Why the image can't be asked for yet, for its reference images; null when it can. */
export function refProblem(taken: RefsTaken, count: number, modelName: string, most = MAX_REF_IMAGES): string | null {
  if (taken === 'required' && count === 0) return `${modelName} edits an image: add a reference image`
  if (count > most) return atMost(most)
  return null
}

/** What the field says under it, before any problem. */
export function refHelp(taken: RefsTaken, most = MAX_REF_IMAGES): string {
  return taken === 'required'
    ? 'The picture to edit, as a PNG or JPEG; the prompt says what to change. The image takes its shape.'
    : most === 1 ? 'Optional: a PNG or JPEG to draw from. The image takes its shape.'
      : `Optional: up to ${most} PNGs or JPEGs to draw from. The image takes the first one's shape.`
}
