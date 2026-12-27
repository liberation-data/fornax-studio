'use client'

import { Button, Pane, Slider, Split, TextField, useWindowProgress } from '@liberation-data/desk/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { upsamplerOf } from './api'
import type { ImageDone, LoadStatus } from './api'
import { bytes, seconds, serverFinishes } from './format'
import { isHosted } from './hosted'
import { DropZone, Figures, ModelPicker, ServerModeNotice, StubNotice, TextArea, ranOnFigure, useServerMode } from './parts'
import { IMAGE_SIZES, naturalSize, readAsDataUrl, refHelp, refProblem, refsMost, refsNext, refsStart, refsTaken, sizeFor } from './pictures'
import type { RefImage, RefRead, RefsAction, RefsState, RefsTaken } from './pictures'
import { postStream } from './sse'
import { useFinished, useStudio } from './state'
import { UpsampleField, canUpsample } from './Upsample'

interface Made extends ImageDone {
  prompt: string
  loadSeconds: number | null
}

/**
 * The request the form makes, as the backend's /api/image takes it: with the reference images as `image`, as OpenAI's
 * images-edit request has them beside its prompt, when the model takes them and there are some; and `upsample` when the
 * prompt upsampler is to rewrite the prompt first (fornax-studio#226), left out otherwise, as an older backend has it.
 */
export function imageRequest(model: string,
  form: { prompt: string; width: number; height: number; steps: number; cfg: number; seed: string; upsample?: boolean },
  refs: readonly string[] = []) {
  const seed = form.seed.trim() === '' ? -1 : Number(form.seed)
  return {
    model, prompt: form.prompt.trim(), width: form.width, height: form.height, steps: form.steps, cfg: form.cfg, seed: Number.isFinite(seed) ? seed : -1,
    ...(refs.length ? { image: [...refs] } : {}),
    ...(form.upsample ? { upsample: true } : {}),
  }
}

/** Said when the page stops waiting: here the backend cancels at its next step; a server finishes the image anyway. */
export const stoppedImage = (on: string | null): string => on
  ? serverFinishes(on, 'image')
  : 'Stopped. The backend cancels the image at its next step.'

/** A prompt in, an image out, through stable-diffusion.cpp (with the steps as they go and the time each took), or on a server. */
export function ImageWindow() {
  const { chosen, refresh } = useStudio()
  const finished = useFinished()
  const serverMode = useServerMode('image')
  const model = chosen('image')
  // The model's defaults as they are now, for a drop still being read when the model changes.
  const defaultsNow = useRef(model?.defaults)
  useEffect(() => {
    defaultsNow.current = model?.defaults
    act({ type: 'model', most: refsMost(model?.defaults), taken: refsTaken(model?.defaults, model?.capabilities) })
  }, [model])   // for a drop still being read when the model changes
  const [prompt, setPrompt] = useState('A neon sign that says FORNAX over a bakery at night, rain on the window')
  const [width, setWidth] = useState(768)
  const [height, setHeight] = useState(768)
  const [steps, setSteps] = useState(12)
  const [cfg, setCfg] = useState(4)
  const [seed, setSeed] = useState('')
  const [wantsUpsample, setWantsUpsample] = useState(false)
  const upsampler = upsamplerOf(model?.defaults)
  const upsample = wantsUpsample && upsampler != null && canUpsample(upsampler, serverMode.on)
  // The reference images, as pictures.ts's refsNext has them; the ref is them as they are now, for drops read one after
  // another (each waits for the one before) and a change of model meanwhile. Changed only through act.
  const startRefs = refsStart(refsMost(model?.defaults), refsTaken(model?.defaults, model?.capabilities))
  const [refsState, setRefsState] = useState<RefsState>(startRefs)
  const refsNow = useRef<RefsState>(startRefs)
  const act = <F extends File>(action: RefsAction<F>) => {
    const { read = [], ...next } = refsNext(refsNow.current, action)
    if (next.refs !== refsNow.current.refs || next.message !== refsNow.current.message
      || next.cut !== refsNow.current.cut || next.most !== refsNow.current.most || next.taken !== refsNow.current.taken) {
      refsNow.current = next
      setRefsState(next)
    }
    return { ...refsNow.current, read }
  }
  const refs = refsState.refs
  const reading = useRef<Promise<void>>(Promise.resolve())
  const typedSize = useRef(false)   // a size the user typed isn't changed to a reference's shape
  const fitTo = (picture: RefImage, d: Record<string, unknown> | undefined) => {
    const size = sizeOf(picture, d)
    setWidth(size.width)
    setHeight(size.height)
  }
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState<LoadStatus | null>(null)
  const [upsampling, setUpsampling] = useState(false)
  const [progress, setProgress] = useState<{ step: number; steps: number; secondsPerStep: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<Made[]>([])
  const [shown, setShown] = useState(0)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  // A new model's own defaults, as its preset suggests them.
  const defaultsFor = useRef<string | null>(null)
  useEffect(() => {
    if (!model || defaultsFor.current === model.id) return
    defaultsFor.current = model.id
    const d = model.defaults
    if (typeof d.width === 'number') setWidth(d.width)
    if (typeof d.height === 'number') setHeight(d.height)
    if (typeof d.steps === 'number') setSteps(d.steps)
    if (typeof d.cfg === 'number') setCfg(d.cfg)
    typedSize.current = false
    // References still here from the model before size this one's image too.
    const first = refsNow.current.refs[0]
    if (first && refsTaken(d, model.capabilities)) fitTo(first, d)
  }, [model])

  const taken = refsTaken(model?.defaults, model?.capabilities)
  const most = refsMost(model?.defaults)
  const refsBlock = taken ? refProblem(taken, refs.length, model?.name ?? 'This model', most) : null
  /**
   * Pictures dropped or chosen, read in the page, as many as there is room for; the first one's shape sizes the image.
   * A drop waits for the one before it, so two quick ones see each other's pictures.
   */
  const addRefs = (files: readonly File[]) => {
    reading.current = reading.current.then(async () => {
      const pictures: RefRead[] = []
      for (const file of act({ type: 'dropped', files }).read) {
        try {
          const url = await readAsDataUrl(file)
          pictures.push({ name: file.name, url, ...await naturalSize(url) })
        } catch {
          pictures.push({ name: file.name, failed: true })
        }
      }
      if (!pictures.length) return
      const before = refsNow.current.refs.length
      const first = act({ type: 'read', pictures }).refs[0]
      if (before === 0 && first && !typedSize.current) fitTo(first, defaultsNow.current)
    })
  }

  /** A picture taken away; when it was the first, the next one sizes the image, unless a size was typed. */
  const removeRef = (index: number) => {
    const next = act({ type: 'removed', index }).refs
    if (index === 0 && next[0] && !typedSize.current) fitTo(next[0], model?.defaults)
  }

  useWindowProgress(busy && progress ? { value: progress.step, max: progress.steps, label: `Step ${progress.step} of ${progress.steps}` } : null)

  const generate = useCallback(async () => {
    if (!model || busy) return
    setBusy(true)
    setProblem(null)
    setProgress(null)
    let loadSeconds: number | null = null
    const controller = new AbortController()
    abort.current = controller
    const request = imageRequest(model.id, { prompt, width, height, steps, cfg, seed, upsample }, taken ? refs.map(r => r.url) : [])
    try {
      await postStream('/api/image', request, e => {
        const data = e.data as Record<string, unknown>
        if (e.event === 'status') {
          const s = data as unknown as LoadStatus
          setLoading(s.state === 'loading' ? s : null)
          setUpsampling(s.state === 'upsampling')
          if (s.state === 'loaded') loadSeconds = s.loadSeconds ?? null
        } else if (e.event === 'progress') {
          setUpsampling(false)
          setProgress(data as { step: number; steps: number; secondsPerStep: number })
        } else if (e.event === 'done') {
          const done = data as unknown as ImageDone
          setMade(all => [{ ...done, prompt: request.prompt, loadSeconds }, ...all])
          setShown(0)
          finished(done.url)
        } else if (e.event === 'error') {
          setProblem(String(data.message ?? 'failed'))
        }
      }, controller.signal)
    } catch (e) {
      setProblem(controller.signal.aborted ? stoppedImage(serverMode.on) : e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setLoading(null)
      setUpsampling(false)
      abort.current = null
      refresh()
    }
  }, [model, busy, prompt, width, height, steps, cfg, seed, upsample, refs, taken, refresh, finished, serverMode.on])

  const current = made[shown]
  const form = (
    <Pane label="Image settings" padded>
      <ModelPicker kind="image" disabled={busy} held={serverMode.held} />
      <TextArea label="Prompt" rows={5} value={prompt} onChange={e => setPrompt(e.target.value)} disabled={busy} />
      {upsampler && (
        <UpsampleField upsampler={upsampler} checked={wantsUpsample} onChange={setWantsUpsample} disabled={busy} server={serverMode.on}
          canPull={!serverMode.on && !isHosted()} onPulled={refresh} />
      )}
      {taken && (
        <RefImagesField taken={taken} most={most} refs={refs} busy={busy} problem={refsState.message ?? refsBlock} failed={refsState.message != null}
          onAdd={addRefs} onRemove={removeRef} />
      )}
      <div className="studio-pair">
        <TextField label="Width" type="number" step={16} min={256} max={2048} value={width} onChange={e => { setWidth(Number(e.target.value)); typedSize.current = true }} disabled={busy} />
        <TextField label="Height" type="number" step={16} min={256} max={2048} value={height} onChange={e => { setHeight(Number(e.target.value)); typedSize.current = true }} disabled={busy} />
      </div>
      <Slider label="Steps" min={1} max={50} value={steps} onChange={setSteps} disabled={busy} />
      <Slider label="Guidance" min={0} max={10} step={0.5} value={cfg} onChange={setCfg} disabled={busy} format={v => v.toFixed(1)} />
      <TextField label="Seed" inputMode="numeric" placeholder="Random" value={seed} onChange={e => setSeed(e.target.value)} disabled={busy}
        help={width % 16 || height % 16 ? 'Width and height are multiples of 16.' : undefined} />
      <div className="studio-actions">
        <Button intent="default" disabled={!model || busy || !prompt.trim() || serverMode.unsupported || refsBlock != null} onClick={() => void generate()}>
          {busy ? 'Generating…' : 'Generate'}
        </Button>
        {busy && <Button intent="quiet" onClick={() => abort.current?.abort()}>{serverMode.on ? 'Stop waiting' : 'Stop'}</Button>}
      </div>
    </Pane>
  )

  return (
    <div className="studio-window">
      <StubNotice kind="image" />
      <ServerModeNotice feature="image" mode={serverMode} />
      <Split side={form} size={340} remember="fornax-studio.image" label="Resize the settings">
        <div className="studio-output">
          {problem && <p className="studio-failure">{problem}</p>}
          {busy ? (
            <div className="studio-working">
              <p>{upsampling ? 'Rewriting the prompt…' : loading ? `Loading ${model?.name} (${bytes(loading.sizeBytes)})…` : progress ? `Step ${progress.step} of ${progress.steps}` : serverMode.on ? `Making it on ${serverMode.on}…` : 'Starting…'}</p>
              {serverMode.on && !progress && <p className="desk-text-small desk-text-muted">The server says nothing until the image is made.</p>}
              {progress && (
                <>
                  <div className="studio-meter-track"><div className="studio-meter-fill" style={{ width: `${(progress.step / progress.steps) * 100}%` }} /></div>
                  <p className="desk-text-small desk-text-muted">{seconds(progress.secondsPerStep)} a step</p>
                </>
              )}
            </div>
          ) : current ? (
            <figure className="studio-image">
              {/* eslint-disable-next-line @next/next/no-img-element -- made on the fly by the backend, not a static asset */}
              <img src={current.url} alt={current.prompt} width={current.width} height={current.height} />
              <figcaption>
                <Figures items={[
                  ['Generated', seconds(current.seconds)],
                  ...(current.secondsPerStep != null ? [['Per step', seconds(current.secondsPerStep)] as const] : []),
                  ...(current.loadSeconds != null ? [['Load', seconds(current.loadSeconds)] as const] : []),
                  ['Size', `${current.width}×${current.height}`],
                  ...(current.steps != null ? [['Steps', String(current.steps)] as const] : []),
                  ['Seed', String(current.seed)],
                  ...ranOnFigure(current.ranOn),
                ]} />
                <p className="desk-text-small desk-text-muted">{current.prompt}</p>
                {current.revisedPrompt && (
                  <div className="studio-revised">
                    <p className="desk-text-small"><strong>Drawn from the rewritten prompt</strong></p>
                    <p className="desk-text-small studio-revised-text">{current.revisedPrompt}</p>
                  </div>
                )}
                {window.studioNative && <Button size="small" intent="quiet" onClick={() => window.studioNative?.showFile(current.file)}>Show in Folder</Button>}
              </figcaption>
            </figure>
          ) : (
            <div className="studio-hint">
              <h2>Image</h2>
              <p>{serverMode.on
                ? `On ${serverMode.on}: its image models make the image there, and it comes back here.`
                : 'stable-diffusion.cpp, in the JVM. The weights load once and stay loaded for the next image.'}</p>
            </div>
          )}
          {made.length > 1 && (
            <div className="studio-strip" role="list" aria-label="Images made">
              {made.map((m, i) => (
                <button key={m.url} role="listitem" className="studio-thumb" aria-current={i === shown || undefined} onClick={() => setShown(i)} title={m.prompt}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>
      </Split>
    </div>
  )
}

/** The image's size from a reference's shape, at about the model's own number of pixels. */
function sizeOf(picture: { width: number; height: number }, d: Record<string, unknown> | undefined) {
  const area = (typeof d?.width === 'number' ? d.width : 1024) * (typeof d?.height === 'number' ? d.height : 1024)
  return sizeFor(picture.width, picture.height, area, IMAGE_SIZES)
}

/**
 * The image model's reference images: dropped or chosen, one or more, each shown small with a button to take it away.
 * An editor needs one; another may have up to its preset's most.
 */
function RefImagesField({ taken, most, refs, busy, problem, failed, onAdd, onRemove }: {
  taken: Exclude<RefsTaken, null>
  most: number
  refs: readonly RefImage[]
  busy: boolean
  problem: string | null
  /** Whether the problem is what became of a drop (said as an error) rather than what the model still needs (said as help). */
  failed: boolean
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
}) {
  const field = useRef<HTMLDivElement | null>(null)
  // Where the focus goes once a picture is taken away: the next one's button, else the last one's, else the drop zone.
  const removed = useRef<number | null>(null)
  useEffect(() => {
    const at = removed.current
    if (at == null || !field.current) return
    removed.current = null
    const buttons = field.current.querySelectorAll<HTMLElement>('.studio-ref-remove')
    ;(buttons[Math.min(at, buttons.length - 1)] ?? field.current.querySelector<HTMLElement>('.studio-inspect-drop'))?.focus()
  }, [refs])
  const full = refs.length >= most
  const label = most === 1 ? 'Reference image' : 'Reference images'
  return (
    <div className="desk-field" ref={field}>
      <span className="desk-label">{label}</span>
      {refs.length > 0 && (
        <ul className="studio-refs" aria-label={label}>
          {refs.map((r, i) => (
            <li key={`${i}:${r.name}`} className="studio-ref">
              {/* eslint-disable-next-line @next/next/no-img-element -- the user's own picture, read in the page */}
              <img src={r.url} alt={r.name} />
              <button type="button" className="studio-ref-remove" disabled={busy} aria-label={`Remove ${r.name}`} title={`Remove ${r.name}`}
                onClick={() => { removed.current = i; onRemove(i) }}>×</button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <DropZone busy={busy} multiple className="studio-refs-drop" onFiles={onAdd}
          label={refs.length ? 'Drop another reference image here, or choose some' : 'Drop a reference image here, or choose some'}>
          <span>{refs.length ? 'Drop another here, or click to add more' : 'Drop a PNG or JPEG here, or click to choose'}</span>
        </DropZone>
      )}
      <span className={failed ? 'desk-help studio-failure-inline' : 'desk-help'} aria-live="polite">{problem ?? refHelp(taken, most)}</span>
    </div>
  )
}
