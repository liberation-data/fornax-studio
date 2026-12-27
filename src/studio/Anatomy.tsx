'use client'

import { Button, Disclosure, RadioGroup, useDesk, useWindowId } from '@liberation-data/desk/react'
import type { Desk } from '@liberation-data/desk'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { loadAnatomy } from './api'
import { STACK_DEPTH, alsoWords, corner, drawn, fileName, flowWords, layerWords, layout, leafOf, legendWords, modelWords, noteWords, SMALL_LEAST, SMALL_NAME_BELOW, endRoom, smallMeasures, study, studyFacts, subtitle, supporting } from './anatomyLayout'
import type { Anatomy, AnatomyFacts, AnatomyPart, Plate } from './anatomyLayout'
import { bytes } from './format'
import { FinetuneSheet, PlanFooter, choosing, planKey, shownPlan, usePlan } from './Finetune'
import { choiceOptions, chosenValue, offersFinetune, refusalWords } from './finetuneChoices'
import type { FinetuneAsk, RefusedChoice } from './finetuneChoices'
import { isHosted } from './hosted'
import { getModelsIn } from './modelDownloads'
import { groupKey } from './modelGroups'
import { useStudio } from './state'
import { useChangePlacement } from './usePlacement'
import { useServerChoice } from './ServerChoice'

/** The window kind; each model's anatomy is a window of its own (`anatomy`, `anatomy#2`, …). */
export const ANATOMY = 'anatomy'

/** The model each anatomy window shows, by window id, with the name its title says. */
const targets = new Map<string, { id: string; name: string }>()

/** The title of an anatomy window: the model's name, or the kind's alone before it is known. */
export const anatomyTitle = (windowId: string): string => {
  const t = targets.get(windowId)
  return t ? `Anatomy of ${t.name}` : 'Anatomy'
}

/** Opens a model's anatomy, or brings its window forward where it is open already. */
export function openAnatomy(desk: Pick<Desk, 'open' | 'openInstance' | 'getState'>, id: string, name: string): string {
  const open = desk.getState().windows.map(w => w.id).find(w => targets.get(w)?.id === id)
  if (open) {
    desk.open(open)
    return open
  }
  const windowId = desk.openInstance(ANATOMY)
  targets.set(windowId, { id, name })
  return windowId
}

/** The hook the Models window opens an anatomy with. */
export function useOpenAnatomy(): (id: string, name: string) => void {
  const desk = useDesk()
  return useCallback((id, name) => void openAnatomy(desk, id, name), [desk])
}

/**
 * What the window reads again on: the loaded and loading of every entry of the model's set, as the backend lists a set
 * once per kind (`chat:x`, `vision:x`) and its anatomy's state is any of theirs.
 */
export const loadedKey = (models: readonly { id: string; loaded: boolean; loading: boolean }[], id: string): string =>
  models.filter(m => groupKey(m.id) === groupKey(id)).map(m => `${m.id}=${m.loaded}:${m.loading}`).join(',')

type Read = { state: 'reading' } | { state: 'read'; anatomy: Anatomy } | { state: 'none' } | { state: 'failed'; why: string }

/**
 * Reads a model's anatomy, and again when `again` changes; none before there is a model. A read overtaken by the next is
 * dropped, so a slow answer for the model before never replaces the current one's.
 */
function useAnatomy(id: string | undefined, again = ''): Read {
  const [read, setRead] = useState<Read>({ state: 'reading' })
  useEffect(() => {
    if (!id) return
    const ask = new AbortController()
    loadAnatomy(id, ask.signal).then(
      anatomy => { if (!ask.signal.aborted) setRead(anatomy ? { state: 'read', anatomy } : { state: 'none' }) },
      (e: unknown) => { if (!ask.signal.aborted) setRead({ state: 'failed', why: e instanceof Error ? e.message : String(e) }) },
    )
    return () => ask.abort()
  }, [id, again])
  return read
}

/**
 * An anatomy window (fornax-studio#290): the model's parts and how data flows through them, drawn as a plate in the manner
 * of a notebook's anatomical study. Read again when the model loads or unloads, so its state and memory are current.
 */
export function AnatomyWindow(): ReactElement {
  const target = targets.get(useWindowId() ?? '')
  const { status } = useStudio()
  const loaded = target ? loadedKey(status?.models ?? [], target.id) : ''
  const read = useAnatomy(target?.id, loaded)
  const [asking, setAsking] = useState(false)
  const [ask, setAsk] = useState<FinetuneAsk | null>(null)
  // read again on each change of the server choice, so what it offers follows a switch
  const { placement } = useChangePlacement(useServerChoice()?.seq)
  if (!target) return <p className="studio-anatomy-say desk-text-muted">Choose a model in Models, then click its anatomy.</p>
  if (read.state === 'reading') return <p className="studio-anatomy-say desk-text-muted" role="status">Reading {target.name}…</p>
  if (read.state === 'none') return <p className="studio-anatomy-say desk-text-muted">This Fornax4j backend can’t describe a model’s parts yet. Update Fornax4j to see them.</p>
  if (read.state === 'failed') return <p className="studio-anatomy-say studio-failure" role="alert">Studio couldn’t read {target.name}’s parts: {read.why}</p>
  const set = read.anatomy
  if (ask) return <FinetunePlan ask={ask} setAsk={setAsk} onBack={() => setAsk(null)} />
  // a catalogue set, not a fine-tune of one, can take a fine-tune's parts (#890 b), where Get models can download them
  const tunable = offersFinetune(set, placement === undefined ? null : getModelsIn(placement, isHosted()))
  return (
    <>
      <AnatomyView anatomy={set} action={tunable ? <Button size="small" onClick={() => setAsking(true)}>Use a fine-tune…</Button> : undefined} />
      {asking && <FinetuneSheet set={set} onCancel={() => setAsking(false)} onRead={repo => { setAsking(false); setAsk({ base: set.id, repo, variant: null, keep: [] }) }} />}
    </>
  )
}

/**
 * The small plate in a model's detail (fornax-studio#294), in place of a Show anatomy button: the same drawing at the panel's
 * width, its parts and flows with each part's name and no notes, and a single file's stack. The whole plate opens the
 * window, by click, Enter or Space; the expand mark in its corner says so, always there rather than on hover (HIG §9).
 * A backend that can't describe the model, or a read that fails, leaves the plain button, and the window says why.
 */
export function AnatomySmall({ id, name, onOpen }: { id: string; name: string; onOpen: () => void }): ReactElement {
  const read = useAnatomy(id)
  const [ref, width, scale] = useWidth()
  if (read.state === 'none' || read.state === 'failed') return <div><Button size="small" onClick={onOpen}>Show anatomy</Button></div>
  const anatomy = read.state === 'read' ? read.anatomy : null
  return (
    // a div, not a button: the plate's parts are a list, which a button may not hold; its role and keys make it one
    <div className="studio-anatomy studio-anatomy-small" ref={ref} role="button" tabIndex={0} aria-label={`Anatomy of ${name}: open the full view`}
      aria-busy={anatomy === null} title="Open the full anatomy" onClick={onOpen}
      onKeyDown={e => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onOpen()
      }}>
      <ExpandMark />
      {anatomy && width > 0 && <SmallPlate anatomy={anatomy} width={width} scale={scale} />}
    </div>
  )
}

/** The small plate's drawing at a width; narrower than its words fit beside it, laid out at its least and shown smaller. */
export function SmallPlate({ anatomy, width, scale = 1 }: { anatomy: Anatomy; width: number; scale?: number }): ReactElement {
  const at = Math.max(width, SMALL_LEAST)
  return (
    <div style={width < SMALL_LEAST ? { zoom: width / SMALL_LEAST } : undefined}>
      {anatomy.form === 'single' ? <SinglePlate anatomy={anatomy} width={at} small /> : <SetPlate anatomy={anatomy} width={at} scale={scale} small />}
    </div>
  )
}

/** ⤢, drawn as Desk draws its icons (one 1.7 stroke on 24 units, round caps): opens the full view. Its plate carries the name. */
function ExpandMark() {
  return (
    <svg className="studio-anatomy-expand" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
    </svg>
  )
}

/** A fine-tune's plan on the set's plate: each part's note gains the repo's files for it, then Pull. */
export function FinetunePlan({ ask, setAsk, onBack }: { ask: FinetuneAsk; setAsk: (a: FinetuneAsk) => void; onBack: () => void }) {
  const planned = usePlan(ask)
  const { plan, current } = shownPlan(planned, ask)
  if (!plan) {
    return planned.state === 'failed'
      ? <div className="studio-anatomy-say"><p className="studio-failure" role="alert">Studio couldn’t read {ask.repo}: {planned.why}</p><Button onClick={onBack}>Back to the set</Button></div>
      : <div className="studio-anatomy-say"><p className="desk-text-muted" role="status">Reading {ask.repo}’s files…</p><Button onClick={onBack}>Back to the set</Button></div>
  }
  return (
    <AnatomyView anatomy={plan} choose={{ keep: ask.keep, variant: ask.variant, base: ask.base, onChoose: choosing(ask, setAsk) }}
      notice={<>
        {planned.state === 'failed' && <p className="studio-failure" role="alert">Studio couldn’t read {ask.repo} again: {planned.why}</p>}
        {plan.refusal && <p className="studio-anatomy-refusal" role="alert">{refusalWords(plan.refusal, ask.repo, plan.base?.set ?? ask.base)}</p>}
      </>}
      foot={<PlanFooter key={planKey(plan)} plan={plan} stale={!current} onBack={onBack} />} />
  )
}

/** The plate for a document: its header, then a set's pipeline or a single file's study. */
export function AnatomyView({ anatomy, width: fixed, action, choose, notice, foot }: {
  anatomy: Anatomy
  /** For tests and shots: the plate's width, instead of the window's. */
  width?: number
  /** A button beside the title. */
  action?: ReactNode
  /** In a plan: the parts' choices, and what choosing one does. */
  choose?: Choose
  /** Above the plate: a plan's refusal. */
  notice?: ReactNode
  /** Under the plate: a plan's licence and Pull. */
  foot?: ReactNode
}): ReactElement {
  const [ref, width, scale] = useWidth(fixed)
  return (
    <div className="studio-anatomy" ref={ref}>
      <header className="studio-anatomy-head">
        <div>
          <h2 className="studio-anatomy-title">{anatomy.name}</h2>
          <p className="studio-anatomy-sub desk-text-muted">{subtitle(anatomy)}</p>
          {action && <div className="studio-anatomy-action">{action}</div>}
        </div>
        <div className="studio-anatomy-aside">
          {/* a plan is of a model not pulled yet, so it has no state to say */}
          {!choose && <LoadedState loaded={anatomy.loaded} />}
        </div>
      </header>
      {notice}
      {width > 0 && (anatomy.form === 'single' ? <SinglePlate anatomy={anatomy} width={width} /> : <SetPlate anatomy={anatomy} width={width} scale={scale} choose={choose} />)}
      {foot}
    </div>
  )
}

/** The plate's width as laid out, and Desk's text scale, read again as the window is resized. */
function useWidth(fixed?: number): [React.RefObject<HTMLDivElement | null>, number, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(fixed ?? 0)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || fixed !== undefined) return
    const measure = () => {
      const style = getComputedStyle(el)
      setWidth(el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0))
      setScale(parseFloat(style.getPropertyValue('--desk-text-scale')) || 1)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [fixed])
  return [ref, width, scale]
}

function LoadedState({ loaded }: { loaded: Anatomy['loaded'] }) {
  const words = loaded.state === 'loaded'
    ? `Loaded${loaded.memoryBytes != null ? ` · ${bytes(loaded.memoryBytes)}` : ''}${loaded.device ? ` on ${loaded.device}` : ''}`
    : loaded.state === 'loading' ? 'Loading…' : 'Not loaded'
  return <p className="studio-anatomy-state" data-state={loaded.state}>{words}</p>
}

/** The ids a plate's defs go by: its own, so two windows' plates (or a set's and its plan's) never answer for each other. */
const usePlateId = (): string => `anatomy-${useId().replace(/[^\w-]/g, '')}`

/** The flows' arrowhead; drawn once per plate. */
function PlateDefs({ id }: { id: string }) {
  return (
    <defs>
      <marker id={`${id}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M1 1 L9 5 L1 9" className="studio-anatomy-ink" />
      </marker>
    </defs>
  )
}

/** In a plan, what a part's note needs to offer its choices. */
interface Choose {
  readonly keep: readonly string[]
  /** The variant asked for, so a part's choice shows what was chosen while the plan for it is read. */
  readonly variant?: string | null
  /** The base set, as the ask names it; the plan's own name for it (its alias, not Studio's `kind:` id) is said where it has one. */
  readonly base: string
  readonly onChoose: (part: AnatomyPart, value: string) => void
}

/** A set: its parts in a flow, inputs on the left and outputs beyond the parts that make them, each part's note on a leader. */
function SetPlate({ anatomy, width, scale, choose, small = false }: { anatomy: Anatomy; width: number; scale: number; choose?: Choose; small?: boolean }) {
  const [notes, heights] = useNoteHeights(small ? null : anatomy)
  const plate = small ? layout(anatomy, width, scale, smallMeasures(width)) : layout(anatomy, width, scale, undefined, heights)
  const id = usePlateId()
  return (
    <div className="studio-anatomy-plate" style={{ height: plate.height }}>
      <PlateLines plate={plate} id={id} small={small} />
      <ol className="studio-anatomy-parts" aria-label="Parts, in the order the data flows">
        {plate.parts.map(p => (
          <li key={p.part.id}>
            <PartBox part={p.part} box={p.box} small={small} />
            {!small && <PartNote ref={el => { if (el) notes.current.set(p.part.id, el); else notes.current.delete(p.part.id) }} part={p.part} note={p.note} bands={plate.bands} flows={flowWords(anatomy, p.part.id)} also={supporting(anatomy, p.part.id)}
              choose={choose && { ...choose, base: anatomy.base?.set ?? choose.base }} />}
          </li>
        ))}
      </ol>
      {plate.ends.map(e => (
        <span key={e.end.id} className="studio-anatomy-end" data-kind={e.kind} aria-hidden="true"
          style={{ ...(e.kind === 'input' ? { right: width - e.at.x + 12 } : { left: e.at.x + 12 }), top: e.at.y, ...(small ? { maxWidth: endRoom(e, width) } : {}) }}>{e.end.label}</span>
      ))}
    </div>
  )
}

/**
 * The notes' heights as drawn, by part id, measured again whenever one changes (a choice folded open, the window's width,
 * Desk's text scale), so the plate lays its bands out from what the notes really take (fornax-studio#296). Until the notes
 * are drawn, none: the layout then estimates them. Measured as laid out (offsetHeight), so a scaled window doesn't skew it.
 */
function useNoteHeights(anatomy: Anatomy | null): [React.RefObject<Map<string, HTMLElement>>, ReadonlyMap<string, number> | undefined] {
  const notes = useRef(new Map<string, HTMLElement>())
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>()
  useLayoutEffect(() => {
    if (!anatomy) return
    const measure = () => {
      const next = new Map([...notes.current].map(([id, el]) => [id, el.offsetHeight]))
      setHeights(prev => (prev && prev.size === next.size && [...next].every(([id, h]) => prev.get(id) === h) ? prev : next))
    }
    measure()
    const watch = new ResizeObserver(measure)
    for (const el of notes.current.values()) watch.observe(el)
    return () => watch.disconnect()
  }, [anatomy])
  return [notes, heights]
}

/**
 * The lines: flows with their words, the ends' rings, and the notes' leaders. Decorative: the list says it all in words. A
 * small plate has no notes, so no leaders, and no words on its flows: at a panel's width they would sit on the parts.
 */
function PlateLines({ plate, id, small = false }: { plate: Plate; id: string; small?: boolean }) {
  return (
    <svg className="studio-anatomy-lines" width={plate.width} height={plate.height} aria-hidden="true">
      <PlateDefs id={id} />
      {plate.flows.map((f, i) => (
        <g key={i}>
          <line x1={f.from.x} y1={f.from.y} x2={f.to.x} y2={f.to.y} className="studio-anatomy-flow" markerEnd={`url(#${id}-arrow)`} />
          {f.label && !small && <text x={f.labelAt.x} y={f.labelAt.y} className="studio-anatomy-flow-word"
            textAnchor={Math.abs(f.to.x - f.from.x) < Math.abs(f.to.y - f.from.y) ? 'start' : 'middle'}>{f.label}</text>}
        </g>
      ))}
      {plate.ends.map(e => <circle key={e.end.id} cx={e.at.x} cy={e.at.y} r="5" className="studio-anatomy-ring" />)}
      {!small && plate.parts.map(p => {
        const n = p.note
        const reach = n.align === 'start' ? 8 : -8
        return (
          <g key={p.part.id}>
            <circle cx={n.dot.x} cy={n.dot.y} r="2.2" className="studio-anatomy-dot" />
            <path d={`M${n.dot.x} ${n.dot.y} L${n.anchor.x + reach} ${n.anchor.y} h${-reach}`} className="studio-anatomy-leader" />
          </g>
        )
      })}
    </svg>
  )
}

/** A part's box with its name and, but on a small plate, what kind of model it is. */
function PartBox({ part, box, small = false }: { part: AnatomyPart; box: { x: number; y: number; w: number; h: number }; small?: boolean }) {
  return (
    <div className="studio-anatomy-part" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
      <span className="studio-anatomy-label">
        <strong>{part.label}</strong>
        {!small && modelWords(part) && <span className="desk-text-muted">{modelWords(part)}</span>}
      </span>
    </div>
  )
}

/** A part's note on its leader: what it does, its file, and its precision, size and origin. */
function PartNote({ ref, part, note, bands, flows, also, choose }: {
  ref?: React.Ref<HTMLDivElement>
  part: AnatomyPart
  note: Plate['parts'][number]['note']
  bands: Plate['bands']
  flows: string
  /** Its supporting files, named after its own. */
  also: readonly AnatomyPart[]
  choose?: Choose
}) {
  const place = note.band === 'above' ? { bottom: `calc(100% - ${bands.aboveBottom}px)` } : { top: note.anchor.y + 4 }
  const { about, file, figures, origin, disk } = noteWords(part)
  return (
    <div ref={ref} className="studio-anatomy-note" data-align={note.align} style={{ left: note.x, width: note.width, ...place }}>
      {about && <p>{about}</p>}
      {file && <p className="studio-anatomy-file" title={`${part.repo}/${part.file ?? ''}`}>{file}</p>}
      <p className="desk-text-muted">
        {figures}
        {origin && <>{figures && ' · '}<span className={part.from === 'fine-tune' ? 'studio-anatomy-tune' : undefined}>{origin}</span></>}
        {disk && <> · {disk}</>}
      </p>
      {also.length > 0 && <p className="desk-text-muted">{alsoWords(also)}</p>}
      <p className="studio-sr">{flows}</p>
      {choose && part.choices && part.choices.length > 0 && <PartChoices part={part} choose={choose} />}
    </div>
  )
}

/** In a plan, a part's note's choices: the files that can be used and the base set's, then the rest folded away with why. */
function PartChoices({ part, choose }: { part: AnatomyPart; choose: Choose }) {
  const [open, setOpen] = useState(false)
  const value = chosenValue(part, choose.keep, choose.variant)
  const { options, refused } = choiceOptions(part, choose.base, value)
  return (
    <>
      <RadioGroup label={`${part.label} file`} labelHidden options={options} value={value} onChange={v => choose.onChoose(part, v)} />
      {refused.length > 0 && (
        <Disclosure className="studio-anatomy-refused" label={refusedLabel(refused)} open={open} onOpenChange={setOpen}>
          <ul>
            {refused.map(r => (
              <li key={r.file}>
                <span>{r.label}</span> <span className="desk-text-muted">{r.why}</span>
                {/* with no precision to go by, the label is the file's name already */}
                {r.label !== fileName(r.file) && <span className="studio-anatomy-file">{fileName(r.file)}</span>}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  )
}

/** The fold's label: how many of the repo's files for the part can't be used. */
export const refusedLabel = (refused: readonly RefusedChoice[]): string =>
  refused.length === 1 ? '1 file that can’t be used here' : `${refused.length} files that can’t be used here`

/** A single file: its layers drawn as a stack of leaves, its facts on leaders at its corners, its file beneath as a legend. */
function SinglePlate({ anatomy, width, small = false }: { anatomy: Anatomy; width: number; small?: boolean }) {
  const id = usePlateId()
  const part = drawn(anatomy)[0]
  if (!part) return null
  const f = part.facts
  const s = study(width, f.layers, small)
  // the small plate: the stack, its ends and its name; its facts and legend are the window's
  const shown = small ? [] : studyFacts(f)
  const legend = legendWords(part, supporting(anatomy, part.id))
  return (
    <div className="studio-anatomy-plate" style={{ height: s.height }}>
      <svg className="studio-anatomy-lines" width={width} height={s.height} aria-hidden="true">
        <PlateDefs id={id} />
        <g transform={`translate(${s.x} ${s.y})`}><LayerStack facts={f} width={s.w} id={id} small={small} /></g>
        <line x1={s.inAt} y1={s.mid} x2={s.x - 6} y2={s.mid} className="studio-anatomy-flow" markerEnd={`url(#${id}-arrow)`} />
        <line x1={s.right + 6} y1={s.mid} x2={s.outAt - 6} y2={s.mid} className="studio-anatomy-flow" markerEnd={`url(#${id}-arrow)`} />
        <circle cx={s.inAt - 5} cy={s.mid} r="5" className="studio-anatomy-ring" />
        <circle cx={s.outAt} cy={s.mid} r="5" className="studio-anatomy-ring" />
        {shown.map(x => {
          const c = corner(s, x.corner)
          return (
            <g key={x.term}>
              <circle cx={c.dot.x} cy={c.dot.y} r="2.2" className="studio-anatomy-dot" />
              <line x1={c.dot.x} y1={c.dot.y} x2={c.anchor.x} y2={c.anchor.y} className="studio-anatomy-leader" />
            </g>
          )
        })}
      </svg>
      {anatomy.inputs[0] && <span className="studio-anatomy-end" data-kind="input" aria-hidden="true"
        style={{ right: width - s.inAt + 18, top: s.mid, ...(small ? { maxWidth: s.inRoom } : {}) }}>{anatomy.inputs[0].label}</span>}
      {anatomy.outputs[0] && <span className="studio-anatomy-end" data-kind="output" aria-hidden="true"
        style={{ left: s.outAt + 12, top: s.mid, ...(small ? { maxWidth: s.outRoom } : {}) }}>{anatomy.outputs[0].label}</span>}
      <span className="studio-anatomy-label studio-anatomy-specimen" style={{ left: s.x + s.w / 2, top: small ? s.y + s.h + SMALL_NAME_BELOW : s.mid }}>
        <strong>{part.label}</strong>{!small && <span className="desk-text-muted">{layerWords(part)}</span>}
      </span>
      {!small && (
        <dl className="studio-anatomy-facts">
          {shown.map(x => {
            const c = corner(s, x.corner)
            const left = x.corner.endsWith('left')
            return (
              <div key={x.term} className="studio-anatomy-fact" data-align={left ? 'end' : 'start'}
                style={{ top: c.anchor.y, ...(left ? { right: width - c.anchor.x + 8 } : { left: c.anchor.x + 8 }) }}>
                <dt>{x.term}</dt><dd className="desk-text-muted">{x.words}</dd>
              </div>
            )
          })}
        </dl>
      )}
      {!small && (
        <div className="studio-anatomy-legend" style={{ top: s.y + s.h + 32 }}>
          {legend.about && <p>{legend.about}</p>}
          <p className="studio-anatomy-file">{legend.file}</p>
          <p className="desk-text-muted">{legend.figures}</p>
          {legend.also && <p className="desk-text-muted">{legend.also}</p>}
        </div>
      )}
    </div>
  )
}

/** The specimen: a leaf per layer, thinner the more there are, each hatched. Drawn in the plate's lines, so decorative. */
function LayerStack({ facts, width, id, small = false }: { facts: AnatomyFacts; width: number; id: string; small?: boolean }) {
  const layers = Math.max(1, facts.layers ?? 12)
  const leaf = leafOf(facts.layers, small)
  const depth = STACK_DEPTH
  return (
    <g className="studio-anatomy-stack">
      <defs>
        <pattern id={`${id}-leaf`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
          <line x1="0" y1="0" x2="0" y2="7" className="studio-anatomy-hatch" />
        </pattern>
      </defs>
      {Array.from({ length: layers }, (_, k) => layers - 1 - k).map(i => {
        const y = 10 + i * leaf
        return (
          <g key={i}>
            <path d={`M1 ${y} l${depth} -10 h${width} l${-depth} 10 z`} className="studio-anatomy-leaf" />
            <rect x="1" y={y} width={width} height={leaf} className="studio-anatomy-leaf" />
            <rect x="1" y={y} width={width} height={leaf} fill={`url(#${id}-leaf)`} className="studio-anatomy-shade" />
            <path d={`M${width + 1} ${y} l${depth} -10 v${leaf} l${-depth} 10 z`} className="studio-anatomy-leaf" />
          </g>
        )
      })}
    </g>
  )
}
