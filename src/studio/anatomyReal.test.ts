/**
 * Every real document the backend answers (fornax4j#899, PR #903: anatomy-real/README.md says how they were taken), run
 * through the plate, the window's words, the headless SVG and the plan's choices. Hand-written fixtures follow the
 * contract as read; these are what the server actually sends, every catalogue set among them.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Anatomy, type Box, drawn, layout, noteWords, PLATE, SMALL_LEAST, endRoom, smallMeasures, study, studyFacts, subtitle } from './anatomyLayout'
import { altText, anatomySvg } from './anatomySvg'
import { BASE_CHOICE, choiceOptions, chosenValue, refusalWords } from './finetuneChoices'

const DIR = join(__dirname, 'anatomy-real')
const docs = readdirSync(DIR).filter(f => f.endsWith('.json')).map(f => [f, JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Anatomy] as const)
const anatomies = docs.filter(([f]) => f.startsWith('anatomy-'))
// a refused plan is drawn too, its refusal above the plate and its choices the way to answer it
const plans = docs.filter(([f]) => f.startsWith('plan-'))

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('the real documents', () => {
  it('are all here: every catalogue set, the single files and the plans', () => {
    expect(anatomies.length).toBeGreaterThanOrEqual(62)
    expect(plans.length).toBe(6)
  })

  for (const [file, a] of [...anatomies, ...plans]) {
    describe(file, () => {
      if (a.form === 'set') {
        it('lays every drawn part out once, inside the plate, no two boxes meeting', () => {
          for (const width of [760, 1216]) {
            const plate = layout(a, width)
            expect(plate.parts.map(p => p.part.id).sort()).toEqual(drawn(a).map(p => p.id).sort())
            for (const p of plate.parts) {
              expect(p.box.x).toBeGreaterThanOrEqual(0)
              expect(p.box.x + p.box.w).toBeLessThanOrEqual(width)
              expect(p.box.y + p.box.h).toBeLessThanOrEqual(plate.height)
              expect(p.note.x).toBeGreaterThanOrEqual(0)
              expect(p.note.x + p.note.width).toBeLessThanOrEqual(width + 1)
            }
            for (const [i, p] of plate.parts.entries()) for (const q of plate.parts.slice(i + 1)) expect(overlap(p.box, q.box), `${p.part.id} / ${q.part.id}`).toBe(false)
            // two notes hanging at one height never share a column of the plate
            for (const [i, p] of plate.parts.entries()) for (const q of plate.parts.slice(i + 1)) {
              if (p.note.anchor.y !== q.note.anchor.y) continue
              expect(p.note.x + p.note.width <= q.note.x || q.note.x + q.note.width <= p.note.x, `notes of ${p.part.id} / ${q.part.id}`).toBe(true)
            }
            for (const e of plate.ends) {
              expect(Number.isFinite(e.at.x) && Number.isFinite(e.at.y)).toBe(true)
              expect(e.at.y).toBeLessThanOrEqual(plate.height)
            }
            for (const f of plate.flows) expect([f.from.x, f.from.y, f.to.x, f.to.y].every(Number.isFinite)).toBe(true)
            // an input or output sits clear of every box and of every other end, and clear of any flow it is not on
            const inside = (pt: { x: number; y: number }, b: Box) => pt.x > b.x - 8 && pt.x < b.x + b.w + 8 && pt.y > b.y - 8 && pt.y < b.y + b.h + 8
            for (const e of plate.ends) for (const p of plate.parts) expect(inside(e.at, p.box), `${e.end.id} in ${p.part.id}`).toBe(false)
            for (const [i, e] of plate.ends.entries()) for (const o of plate.ends.slice(i + 1)) expect(Math.hypot(e.at.x - o.at.x, e.at.y - o.at.y), `${e.end.id} / ${o.end.id}`).toBeGreaterThanOrEqual(24)
            const nearSegment = (pt: { x: number; y: number }, f: { from: { x: number; y: number }; to: { x: number; y: number } }) => {
              const dx = f.to.x - f.from.x, dy = f.to.y - f.from.y
              const t = Math.max(0, Math.min(1, ((pt.x - f.from.x) * dx + (pt.y - f.from.y) * dy) / (dx * dx + dy * dy || 1)))
              return Math.hypot(pt.x - (f.from.x + t * dx), pt.y - (f.from.y + t * dy))
            }
            for (const e of plate.ends) for (const f of plate.flows) {
              if (Math.hypot(f.from.x - e.at.x, f.from.y - e.at.y) < 12 || Math.hypot(f.to.x - e.at.x, f.to.y - e.at.y) < 12) continue
              expect(nearSegment(e.at, f), `${e.end.id} on a flow`).toBeGreaterThanOrEqual(16)
            }
          }
        })
      }

      if (a.form === 'set') {
        it('fits the small plate in a model\'s detail at a panel\'s width: boxes apart, ends and their words inside (#294)', () => {
          // a caption's word, estimated a little generously (12 px, 0.62 em a character)
          const words = (label: string) => label.length * 12 * 0.62
          for (const width of [SMALL_LEAST, 400, 479, 480, 600]) {
            const plate = layout(a, width, 1, smallMeasures(width))
            expect(plate.parts.map(p => p.part.id).sort()).toEqual(drawn(a).map(p => p.id).sort())
            for (const p of plate.parts) {
              expect(p.box.x, `${p.part.id} at ${width}`).toBeGreaterThanOrEqual(0)
              expect(p.box.x + p.box.w, `${p.part.id} at ${width}`).toBeLessThanOrEqual(width)
              expect(p.box.w, `${p.part.id} at ${width}`).toBeGreaterThanOrEqual(80)
              expect(p.box.y + p.box.h).toBeLessThanOrEqual(plate.height)
            }
            for (const [i, p] of plate.parts.entries()) for (const q of plate.parts.slice(i + 1)) expect(overlap(p.box, q.box), `${p.part.id} / ${q.part.id}`).toBe(false)
            const inside = (pt: { x: number; y: number }, b: Box) => pt.x > b.x - 8 && pt.x < b.x + b.w + 8 && pt.y > b.y - 8 && pt.y < b.y + b.h + 8
            for (const e of plate.ends) {
              for (const p of plate.parts) expect(inside(e.at, p.box), `${e.end.id} in ${p.part.id} at ${width}`).toBe(false)
              expect(e.at.y).toBeGreaterThanOrEqual(0)
              expect(e.at.y).toBeLessThanOrEqual(plate.height)
              // its words sit beyond the ring, away from the part, wrapping to the plate's edge: each word fits, in two lines at most
              const room = endRoom(e, width)
              const longest = Math.max(...e.end.label.split(' ').map(words))
              expect(longest, `${e.end.id} at ${width}`).toBeLessThanOrEqual(room)
              expect(Math.ceil(words(e.end.label) / room), `${e.end.id} at ${width}`).toBeLessThanOrEqual(2)
            }
            for (const [i, e] of plate.ends.entries()) for (const o of plate.ends.slice(i + 1)) expect(Math.hypot(e.at.x - o.at.x, e.at.y - o.at.y), `${e.end.id} / ${o.end.id}`).toBeGreaterThanOrEqual(24)
          }
        })
      } else {
        it('fits the small stack in a model\'s detail at a panel\'s width, its ends\' words inside, no taller than a panel shows at once (#294)', () => {
          const layers = drawn(a)[0]?.facts.layers
          // a caption's word, estimated a little generously (12 px, 0.62 em a character)
          const words = (label: string) => label.length * 12 * 0.62
          // below SMALL_LEAST the plate is laid out at it and shown smaller
          for (const width of [SMALL_LEAST, 400, 560]) {
            const s = study(width, layers, true)
            expect(s.inAt - 5).toBeGreaterThanOrEqual(0)
            expect(s.outAt).toBeLessThanOrEqual(width)
            expect(s.height).toBeLessThanOrEqual(200)
            for (const [ends, room] of [[a.inputs, s.inRoom], [a.outputs, s.outRoom]] as const) {
              for (const e of ends.slice(0, 1)) {
                const longest = Math.max(...e.label.split(' ').map(words))
                expect(longest, `${e.id} at ${width}`).toBeLessThanOrEqual(room)
                expect(Math.ceil(words(e.label) / room), `${e.id} at ${width}`).toBeLessThanOrEqual(2)
              }
            }
          }
        })
      }

      it('has words for every part, and a subtitle with no hole in it', () => {
        expect(subtitle(a)).not.toMatch(/undefined|null|NaN/)
        for (const p of a.parts) {
          const w = noteWords(p)
          expect(JSON.stringify(w)).not.toMatch(/undefined|NaN/)
          expect(JSON.stringify(studyFacts(p.facts ?? {}))).not.toMatch(/undefined|NaN/)
        }
      })

      it('draws as a standalone SVG in light and dark, its alt text naming every drawn part', () => {
        for (const scheme of ['light', 'dark'] as const) {
          const svg = anatomySvg(a, { scheme })
          expect(svg.startsWith('<svg')).toBe(true)
          expect(svg).not.toMatch(/NaN|undefined|="null"/)
        }
        const alt = altText(a)
        for (const p of drawn(a)) expect(alt).toContain(p.label)
      })

      if (file.startsWith('plan-')) {
        it("offers each part's choices with the chosen one among them, every other file listed or folded away", () => {
          for (const p of a.parts.filter(x => (x.choices?.length ?? 0) > 0)) {
            const chosen = chosenValue(p, a.keep ?? [])
            const { options, refused } = choiceOptions(p, a.base?.set ?? '', chosen)
            if (chosen !== null) expect(options.map(o => o.value)).toContain(chosen)
            expect(options.length - 1 + refused.length, p.id).toBe(p.choices!.length)
            expect(options.at(-1)?.value).toBe(BASE_CHOICE)
            expect(new Set(options.map(o => o.value)).size).toBe(options.length)
            // a part the plan could not choose a file for can be answered with one of the repo's
            if (p.file === null) expect(options.some(o => o.value !== BASE_CHOICE && !o.disabled), p.id).toBe(true)
          }
        })
      }

      if (a.refusal) {
        it("says its refusal in the window's words, not the command line's", () => {
          const refusal = a.refusal!
          const words = refusalWords(refusal, 'acme/Tune', a.base?.set ?? '')
          expect(words).not.toBe(refusal.message)
          expect(words).toContain('acme/Tune')
          expect(words).not.toMatch(/--keep|\n|<variant>/)
        })
      }
    })
  }

  it('makes room for the plate at both sizes Studio draws it, even for the largest set', () => {
    const tallest = Math.max(...anatomies.filter(([, a]) => a.form === 'set').map(([, a]) => layout(a, 760).height))
    expect(tallest).toBeLessThan(PLATE.noteBand * 20)
  })
})
