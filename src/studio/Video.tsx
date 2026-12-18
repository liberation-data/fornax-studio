'use client'

import { Button, Checkbox, Pane, Slider, Split, TextField, useWindowProgress } from '@liberation-data/desk/react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { LoadStatus, Model, VideoDone, VideoProgress } from './api'
import { bytes, seconds } from './format'
import { Figures, ModelPicker, ServerModeNotice, StubNotice, TextArea, useServerMode } from './parts'
import { fileTooLarge, naturalSize, pixelsTooMany, readAsDataUrl, sizeFor } from './pictures'
import { postStream } from './sse'
import { useFinished, useStudio } from './state'

/** A first or end frame as chosen: its file's name, the picture as a data: URL, and its size. */
interface Picture {
  name: string
  url: string
  width: number
  height: number
}

interface Made extends VideoDone {
  prompt: string
  loadSeconds: number | null
}

interface VideoForm {
  prompt: string
  /** The first frame, as a data: URL, or null to start from the prompt alone. */
  image: string | null
  /** The end frame, the clip's last, as a data: URL, or null to end where the prompt takes it. */
  endImage: string | null
  /** Whether the clip ends on its first frame, whatever {@link endImage} is: a loop. */
  loop: boolean
  width: number
  height: number
  frames: number
  fps: number
  steps: number
  cfg: number
  seed: string
  twoStage: boolean
  audio: boolean
}

/** The longest clip the backend takes, in frames (fornax4j's Requests.videoFrames): Endless Country's clips run to it. */
export const MAX_FRAMES = 313

/** LTX takes 8n + 1 frames, from 9 to {@link MAX_FRAMES}, as the backend checks them (fornax-studio#158). */
export const framesAllowed = (n: number) => Number.isInteger(n) && n >= 9 && n <= MAX_FRAMES && n % 8 === 1

/**
 * Past this many video tokens (32×32 pixels by 8 frames each, at the clip's size), Vulkan's output comes out as haze
 * (fornax#112): 1344×896 at 241 frames is the most checked clean, 257 frames is wrong. HIP builds don't have the fault.
 */
export const LONG_CLIP_TOKENS = 42 * 28 * 31
export const longClip = (form: { frames: number; width: number; height: number; twoStage: boolean }) => {
  const size = clipSize(form)
  return Math.ceil(size.width / 32) * Math.ceil(size.height / 32) * (Math.floor((form.frames - 1) / 8) + 1) > LONG_CLIP_TOKENS
}

/** The clip's size: two-stage refines the draft at twice its size. */
export const clipSize = (form: { width: number; height: number; twoStage: boolean }) =>
  form.twoStage ? { width: form.width * 2, height: form.height * 2 } : { width: form.width, height: form.height }

/** What a model's preset says of it: whether two-stage is for it, and whether its guidance is its own. An older backend says neither. */
export const recipe = (defaults: Record<string, unknown> | undefined) =>
  ({ canTwoStage: defaults?.twoStage !== false, cfgFixed: defaults?.cfgFixed === true })

/** Below this, the model has to leap between frames: faces and textures break up. 24 is what it was made for. */
export const LOW_FPS = 16
export const fpsHelp = (fps: number) =>
  fps < LOW_FPS ? 'Faces and textures break up at low rates. Use 24, and more frames for a longer clip.' : undefined

/** A size the backend takes: multiples of 16, from 128 to 1536. */
export const sizeAllowed = (width: number, height: number) =>
  width % 16 === 0 && height % 16 === 0 && width >= 128 && height >= 128 && width <= 1536 && height <= 1536

/** The longest shape the backend takes a first or end frame in, and the shortest side. */
const MAX_RATIO = 2.4
const MIN_SIDE = 64

/** Why a first or end frame can't be used, or null when it can: the backend checks both alike. */
export function keyframeProblem(w: number, h: number): string | null {
  if (Math.min(w, h) < MIN_SIDE) return `This picture is ${w}×${h}: each side needs at least ${MIN_SIDE} pixels.`
  if (Math.max(w, h) > MAX_RATIO * Math.min(w, h)) return `This picture is ${w}×${h}, too long for a clip: crop it first.`
  return null
}

/** How much of a picture a clip of this shape leaves out, 0 to 1: the backend crops it about its centre. */
export function cropped(picture: { width: number; height: number }, clip: { width: number; height: number }): number {
  const a = picture.width / picture.height
  const b = clip.width / clip.height
  return 1 - Math.min(a, b) / Math.max(a, b)
}

/**
 * Whether a video model takes an end frame (fornax4j#1025). Studio's catalogue lists no such capability, and every
 * video set its server runs is LTX-2.5, which takes one: the presets (`video:ltx-2.5-distilled`, `video:ltx-2.5-dev`)
 * and the fine-tunes of them, whose ids are their own but whose parts are partly LTX-2.5's (its VAEs, text encoder
 * and upscaler).
 */
export function takesEndFrame(model: Pick<Model, 'id'> & { parts?: readonly Pick<Model['parts'][number], 'repo'>[] } | null | undefined): boolean {
  if (!model) return false
  return model.id.startsWith('video:ltx-') || (model.parts ?? []).some(p => p.repo.startsWith('Lightricks/LTX-'))
}

/**
 * What the window says of a first or end frame: why it can't be used, or how the clip's size (the draft's, in two-stage)
 * suits it. The backend crops each to the size the engine rounds to, a multiple of 32, so what is cut off is counted at that one.
 */
export function KeyframeNote({ picture, width, height, twoStage, sized, busy, onFit, onUndo }: {
  picture: { width: number; height: number }
  width: number
  height: number
  twoStage: boolean
  /** Whether the size was set to the picture's shape, and can be undone. */
  sized: boolean
  busy: boolean
  onFit: () => void
  onUndo: () => void
}) {
  const problem = keyframeProblem(picture.width, picture.height)
  if (problem) return <span className="desk-help" role="status">{problem}</span>
  const round32 = (n: number) => Math.floor((n + 16) / 32) * 32
  const draft = { width: round32(width), height: round32(height) }
  const size = clipSize({ ...draft, twoStage })
  // A size half typed says nothing of the picture.
  const allowed = sizeAllowed(width, height)
  const cutOff = allowed ? Math.round(100 * cropped(picture, draft)) : 0
  return (
    <span className="desk-help" role="status">
      {sized && 'Sized to your picture. '}
      {sized && <Button size="small" intent="quiet" disabled={busy} onClick={onUndo}>Undo</Button>}
      {cutOff > 3 && `${cutOff}% of the picture is cut off to fit ${width}×${height}. `}
      {(cutOff > 3 || !allowed) && <Button size="small" intent="quiet" disabled={busy} onClick={onFit}>Use its shape</Button>}
      {allowed && Math.min(picture.width / size.width, picture.height / size.height) < 0.5 && 'It is small for this clip, and will look soft.'}
    </span>
  )
}

/**
 * The request the form makes, as the backend's /api/video takes it. Two-stage runs VideoClip's recipe, whose draft and
 * refine have their own sigmas, so the steps are sent only for one pass. A loop sends the first frame as the end frame
 * too, and nothing when there is no first frame. The backend fits each frame to the clip, two-stage's H.264 step
 * included, so both are sent as they were chosen.
 */
export function videoRequest(model: string, form: VideoForm, defaults?: Record<string, unknown>) {
  const { canTwoStage, cfgFixed } = recipe(defaults)
  const twoStage = form.twoStage && canTwoStage
  const seed = form.seed.trim() === '' ? -1 : Number(form.seed)
  return {
    model, prompt: form.prompt.trim(), width: form.width, height: form.height, frames: form.frames, fps: form.fps, cfg: cfgFixed ? 1 : form.cfg,
    seed: Number.isFinite(seed) ? seed : -1, twoStage, audio: form.audio,
    ...(twoStage ? {} : { steps: form.steps }),
    ...(form.image ? { image: form.image } : {}),
    ...(endImage(form) ? { endImage: endImage(form) } : {}),
  }
}

/** The end frame a form sends: the first frame for a loop, else its own. */
const endImage = (form: Pick<VideoForm, 'image' | 'endImage' | 'loop'>) => form.loop ? form.image : form.endImage

/** Where a render is, in words: the stage (of two-stage) and its step. */
export function videoPhase(p: VideoProgress | null, state: LoadStatus['state'] | null): string {
  if (state === 'encoding') return 'Making the .mp4…'
  if (!p) return state === 'generating' ? 'Reading the prompt…' : 'Starting…'
  const step = `step ${p.step} of ${p.steps}`
  if (p.stages < 2) return `Step ${p.step} of ${p.steps}`
  return p.stage === 1 ? `Draft: ${step}` : `Refine at twice the size: ${step}`
}

/** A prompt (and a first or end frame, or both) in, a clip with sound out, through LTX-2.5 in stable-diffusion.cpp. */
export function VideoWindow() {
  const { chosen, refresh } = useStudio()
  const finished = useFinished()
  const serverMode = useServerMode('video')
  const model = chosen('video')
  const [prompt, setPrompt] = useState('A slow push in on a potter at a wheel, clay spinning, warm light from a kiln behind, the hum of the wheel')
  const [image, setImage] = useState<Picture | null>(null)
  const [end, setEnd] = useState<Picture | null>(null)
  const [loop, setLoop] = useState(false)
  const [width, setWidth] = useState(672)
  const [height, setHeight] = useState(448)
  const [frames, setFrames] = useState(49)
  const [fps, setFps] = useState(24)
  const [steps, setSteps] = useState(8)
  const [cfg, setCfg] = useState(1)
  const [seed, setSeed] = useState('')
  const [wantsTwoStage, setWantsTwoStage] = useState(true)
  // A size the user typed is theirs: a picture doesn't change it, until they ask for the picture's.
  // A ref, so that a picture still being read when the size is typed finds it typed.
  const typedSize = useRef(false)
  // The size before a picture's shape replaced it, for Undo.
  const [unsized, setUnsized] = useState<{ width: number; height: number } | null>(null)
  // The picture chosen last for each frame: one still being read is dropped when another is chosen, or it is removed.
  const picked = useRef<File | null>(null)
  const pickedEnd = useRef<File | null>(null)
  // The first frame as last drawn, for an end frame read after it: the one in choose's closure may be stale by then.
  const imageNow = useRef<Picture | null>(null)
  imageNow.current = image
  const { canTwoStage, cfgFixed } = recipe(model?.defaults)
  const twoStage = wantsTwoStage && canTwoStage
  const [audio, setAudio] = useState(true)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<LoadStatus | null>(null)
  const [progress, setProgress] = useState<VideoProgress | null>(null)
  const [started, setStarted] = useState(0)
  const [now, setNow] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<Made[]>([])
  const [shown, setShown] = useState(0)
  const abort = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement | null>(null)
  const endPicker = useRef<HTMLInputElement | null>(null)
  const endFrames = takesEndFrame(model)
  // A loop is the first frame at both ends: without one there is nothing to loop.
  const looping = endFrames && loop && image !== null
  // What the clip ends on, of the end frame picker's: nothing while it loops, or for a model that takes no end frame.
  const endShown = endFrames && !looping ? end : null
  useEffect(() => () => abort.current?.abort(), [])
  // A render takes minutes: the time so far is counted here.
  useEffect(() => {
    if (!busy) return
    const timer = window.setInterval(() => setNow(performance.now()), 500)
    return () => window.clearInterval(timer)
  }, [busy])

  // A new model's own defaults, as its preset suggests them.
  const defaultsFor = useRef<string | null>(null)
  useEffect(() => {
    if (!model || defaultsFor.current === model.id) return
    defaultsFor.current = model.id
    const d = model.defaults
    // An end frame the new model doesn't take is hidden, so the clip isn't left in its shape.
    if (!typedSize.current && !image && !endShown) {
      if (typeof d.width === 'number') setWidth(d.width)
      if (typeof d.height === 'number') setHeight(d.height)
      setUnsized(null)   // what a removed picture replaced
    }
    if (typeof d.frames === 'number') setFrames(d.frames)
    if (typeof d.fps === 'number') setFps(d.fps)
    if (typeof d.steps === 'number') setSteps(d.steps)
    if (typeof d.cfg === 'number') setCfg(d.cfg)
  }, [model, image, endShown])

  useWindowProgress(busy && progress ? { value: progress.step, max: progress.steps, label: videoPhase(progress, state?.state ?? null) } : null)

  /**
   * A first or end frame from a file. The clip takes the first frame's shape, or the end frame's when there is no first
   * frame, chosen or still being read.
   */
  const choose = async (file: File | undefined, which: 'first' | 'end' = 'first') => {
    if (!file) return
    const large = fileTooLarge(file)
    if (large) {
      setProblem(large)
      return
    }
    const latest = which === 'first' ? picked : pickedEnd
    latest.current = file
    try {
      const url = await readAsDataUrl(file)
      const { width: w, height: h } = await naturalSize(url)
      if (latest.current !== file) return
      const many = pixelsTooMany(file.name, w, h)
      if (many) {
        // Nothing is being read for this frame now, so an end frame chosen next isn't waiting for a first one.
        latest.current = null
        setProblem(many)
        return
      }
      ;(which === 'first' ? setImage : setEnd)({ name: file.name, url, width: w, height: h })
      setProblem(null)
      if (!typedSize.current && !keyframeProblem(w, h) && (which === 'first' || (picked.current === null && imageNow.current === null))) fitTo(w, h)
    } catch {
      if (latest.current === file) {
        latest.current = null
        setProblem(`${file.name} could not be read as a picture.`)
      }
    }
  }
  /** The clip's size from a picture's shape, at about the model's own number of pixels. */
  const fitTo = (w: number, h: number) => {
    const d = model?.defaults
    const size = sizeFor(w, h, (typeof d?.width === 'number' ? d.width : 672) * (typeof d?.height === 'number' ? d.height : 448))
    // A second picture's undo is still to the size before the first; a size half typed isn't one to go back to.
    if (sizeAllowed(width, height) && (size.width !== width || size.height !== height)) setUnsized(before => before ?? { width, height })
    setWidth(size.width)
    setHeight(size.height)
    typedSize.current = false
  }
  /** Back to the size before the picture's, which is then the user's own: the next picture doesn't change it. */
  const undoFit = () => {
    if (!unsized) return
    setWidth(unsized.width)
    setHeight(unsized.height)
    typed()
  }
  const typed = () => {
    typedSize.current = true
    setUnsized(null)
  }

  const generate = useCallback(async () => {
    if (!model || busy) return
    setBusy(true)
    setProblem(null)
    setProgress(null)
    setState(null)
    setStarted(performance.now())
    setNow(performance.now())
    let loadSeconds: number | null = null
    const controller = new AbortController()
    abort.current = controller
    const request = videoRequest(model.id, {
      prompt, image: image?.url ?? null, endImage: endShown?.url ?? null, loop: looping, width, height, frames, fps, steps, cfg, seed, twoStage, audio,
    }, model.defaults)
    try {
      await postStream('/api/video', request, e => {
        const data = e.data as Record<string, unknown>
        if (e.event === 'status') {
          const s = data as unknown as LoadStatus
          setState(s)
          if (s.state === 'loaded') loadSeconds = s.loadSeconds ?? null
        } else if (e.event === 'progress') {
          setProgress(data as unknown as VideoProgress)
        } else if (e.event === 'done') {
          const done = data as unknown as VideoDone
          setMade(all => [{ ...done, prompt: request.prompt, loadSeconds }, ...all])
          setShown(0)
          finished(done.url)
        } else if (e.event === 'error') {
          setProblem(String(data.message ?? 'failed'))
        }
      }, controller.signal)
    } catch (e) {
      setProblem(controller.signal.aborted ? 'Stopped. The backend cancels the render at its next step.' : e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setState(null)
      abort.current = null
      refresh()
    }
  }, [model, busy, prompt, image, endShown, looping, width, height, frames, fps, steps, cfg, seed, twoStage, audio, refresh, finished])

  const size = clipSize({ width, height, twoStage })
  const sizeOk = sizeAllowed(width, height)
  const pictureProblem = (image ? keyframeProblem(image.width, image.height) : null) ?? (endShown ? keyframeProblem(endShown.width, endShown.height) : null)
  const current = made[shown]
  /**
   * A first or end frame's picker: a PNG or JPEG, with Change and Remove, and what the window says of it. One that
   * follows the first frame (a loop's end) is disabled, and says so instead.
   */
  const frameField = ({ label, picture, input, onChoose, onRemove, empty, following = false, note }: {
    label: string
    picture: Picture | null
    input: { current: HTMLInputElement | null }
    onChoose: (file: File | undefined) => void
    onRemove: () => void
    empty: string
    following?: boolean
    note: ReactNode
  }) => (
    <div className="desk-field">
      <span className="desk-label">{label}</span>
      <div className="studio-actions">
        <Button size="small" disabled={busy || following} onClick={() => input.current?.click()}>{picture ? 'Change…' : 'Choose…'}</Button>
        {picture && <Button size="small" intent="quiet" disabled={busy} onClick={onRemove}>Remove</Button>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg" hidden onChange={e => { onChoose(e.target.files?.[0]); e.target.value = '' }} />
      {picture
        // eslint-disable-next-line @next/next/no-img-element -- the user's own file, read in the page
        ? <img className="studio-keyframe" src={picture.url} alt={`${label}: ${picture.name}`} />
        : <span className="desk-help">{empty}</span>}
      {note}
    </div>
  )
  const form = (
    <Pane label="Video settings" padded>
      <ModelPicker kind="video" disabled={busy} />
      <TextArea label="Prompt" rows={5} value={prompt} onChange={e => setPrompt(e.target.value)} disabled={busy} help="What is seen, how the camera moves, and what is heard." />
      {frameField({
        label: 'First frame', picture: image, input: picker, onChoose: file => void choose(file),
        // Loop goes off with the first frame, so a first frame chosen later doesn't turn it back on, hiding the end frame.
        onRemove: () => { picked.current = null; setImage(null); setLoop(false) },
        empty: 'Optional: a PNG or JPEG the clip starts from. The clip takes its shape.',
        note: image && (
          <KeyframeNote picture={image} width={width} height={height} twoStage={twoStage} sized={unsized !== null} busy={busy}
            onFit={() => fitTo(image.width, image.height)} onUndo={undoFit} />
        ),
      })}
      {endFrames && frameField({
        label: 'End frame', picture: endShown, input: endPicker, onChoose: file => void choose(file, 'end'),
        onRemove: () => { pickedEnd.current = null; setEnd(null) },
        empty: looping ? 'Follows the first frame, while Loop is on.' : 'Optional: a PNG or JPEG the clip ends on.' + (image ? '' : ' The clip takes its shape.'),
        following: looping,
        note: endShown && (
          // The Undo of a picture's size is the first frame's, unless the end frame alone gave it.
          <KeyframeNote picture={endShown} width={width} height={height} twoStage={twoStage} sized={unsized !== null && !image} busy={busy}
            onFit={() => fitTo(endShown.width, endShown.height)} onUndo={undoFit} />
        ),
      })}
      {endFrames && (
        <Checkbox checked={looping} onChange={setLoop} disabled={busy || !image} label="Loop"
          description={'The clip ends on its first frame.' + (image ? '' : ' Choose a first frame to use it.')} />
      )}
      <div className="studio-pair">
        <TextField label="Width" type="number" step={16} min={128} max={1536} value={width} onChange={e => { setWidth(Number(e.target.value)); typed() }} disabled={busy} />
        <TextField label="Height" type="number" step={16} min={128} max={1536} value={height} onChange={e => { setHeight(Number(e.target.value)); typed() }} disabled={busy} />
      </div>
      <div className="studio-pair">
        <TextField label="Frames" type="number" step={8} min={9} max={MAX_FRAMES} value={frames} onChange={e => setFrames(Number(e.target.value))} disabled={busy}
          help={!framesAllowed(frames) ? `Frames are 8n + 1, from 9 to ${MAX_FRAMES}: 49, 97, 121…`
            : `${seconds(frames / Math.max(1, fps))} at ${fps} fps` + (longClip({ frames, width, height, twoStage })
              ? '. A clip this long at this size comes out as haze on a Vulkan build; on AMD, a ROCm build handles it, and faster.'
              : '')} />
        <TextField label="FPS" type="number" min={1} max={60} value={fps} onChange={e => setFps(Number(e.target.value))} disabled={busy}
          help={fpsHelp(fps)} />
      </div>
      <Checkbox checked={twoStage} onChange={setWantsTwoStage} disabled={busy || !canTwoStage} label="Two-stage"
        description={canTwoStage ? `A draft at ${width}×${height}, then the x2 upscaler and a refine: the clip is ${size.width}×${size.height}.`
          : 'Not for this model: two-stage has the recommended model’s steps.'} />
      <Checkbox checked={audio} onChange={setAudio} disabled={busy} label="Sound"
        description="LTX makes the soundtrack with the picture. Without it, the model loads without its audio VAE." />
      {!twoStage && <Slider label="Steps" min={1} max={50} value={steps} onChange={setSteps} disabled={busy} />}
      {!cfgFixed && <Slider label="Guidance" min={0} max={10} step={0.5} value={cfg} onChange={setCfg} disabled={busy} format={v => v.toFixed(1)} />}
      <TextField label="Seed" inputMode="numeric" placeholder="Random" value={seed} onChange={e => setSeed(e.target.value)} disabled={busy}
        help={sizeOk ? undefined : 'Width and height are multiples of 16, from 128 to 1536.'} />
      <div className="studio-actions">
        <Button intent="default" disabled={!model || busy || !prompt.trim() || !sizeOk || pictureProblem !== null || !framesAllowed(frames) || serverMode.unsupported} onClick={() => void generate()}>
          {busy ? 'Generating…' : 'Generate'}
        </Button>
        {busy && <Button intent="quiet" onClick={() => abort.current?.abort()}>Stop</Button>}
      </div>
      {model && !model.loaded && !busy && (
        <p className="desk-text-small desk-text-muted">A clip takes minutes.</p>
      )}
    </Pane>
  )

  return (
    <div className="studio-window">
      <StubNotice kind="video" />
      <ServerModeNotice feature="video" mode={serverMode} />
      <Split side={form} size={360} remember="fornax-studio.video" label="Resize the settings">
        <div className="studio-output">
          {problem && <p className="studio-failure">{problem}</p>}
          {busy ? (
            <div className="studio-working">
              <p>{state?.state === 'loading' ? `Loading ${model?.name} (${bytes(state.sizeBytes)})…` : videoPhase(progress, state?.state ?? null)}</p>
              {progress && state?.state !== 'encoding' && (
                <>
                  <div className="studio-meter-track"><div className="studio-meter-fill" style={{ width: `${(progress.step / progress.steps) * 100}%` }} /></div>
                  <p className="desk-text-small desk-text-muted">{seconds(progress.secondsPerStep)} a step</p>
                </>
              )}
              <p className="desk-text-small desk-text-muted">{seconds((now - started) / 1000)} so far</p>
            </div>
          ) : current ? (
            <figure className="studio-image">
              <video key={current.url} className="studio-video" controls src={current.url} preload="metadata" width={current.width} height={current.height} />
              <figcaption>
                <Figures items={[
                  ['Generated', seconds(current.seconds)],
                  ...(current.loadSeconds != null ? [['Load', seconds(current.loadSeconds)] as const] : []),
                  ['Clip', `${seconds(current.videoSeconds)}${current.audio ? ', with sound' : ''}`],
                  ['Size', `${current.width}×${current.height}`],
                  ['Frames', `${current.frames} at ${current.fps} fps`],
                  ['Seed', String(current.seed)],
                ]} />
                <p className="desk-text-small desk-text-muted">{current.prompt}</p>
                {window.studioNative && <Button size="small" intent="quiet" onClick={() => window.studioNative?.showFile(current.file)}>Show in Folder</Button>}
              </figcaption>
            </figure>
          ) : (
            <div className="studio-hint">
              <h2>Video</h2>
              <p>LTX-2.5 through stable-diffusion.cpp, in the JVM: a prompt, and a first or end frame if you like, in; a clip with its own soundtrack out.</p>
            </div>
          )}
          {made.length > 1 && (
            <div className="studio-strip" role="list" aria-label="Clips made">
              {made.map((m, i) => (
                <button key={m.url} role="listitem" className="studio-thumb" aria-current={i === shown || undefined} onClick={() => setShown(i)} title={m.prompt}>
                  <video src={m.url} preload="metadata" muted />
                </button>
              ))}
            </div>
          )}
        </div>
      </Split>
    </div>
  )
}
