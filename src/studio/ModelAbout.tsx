'use client'

import { useEffect, useState } from 'react'
import { loadModelAbout, saveModelNotes } from './api'
import type { ModelAbout } from './api'
import { rate, seconds } from './format'
import { TextArea } from './parts'

/** The most a note may hold, as the backend keeps it: a longer one is refused there. */
export const NOTES_MAX = 10_000

/** How long ago `when` was, from `now`: "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function agoWords(when: string, now: number): string {
  const t = Date.parse(when)
  if (!Number.isFinite(t)) return when
  const s = Math.max(0, (now - t) / 1000)
  if (s < 60) return 'just now'
  const say = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const steps: readonly [number, Intl.RelativeTimeFormatUnit][] = [[60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month']]
  let n = s / 60
  for (const [per, unit] of steps) {
    if (n < per) return say.format(-Math.floor(n), unit)
    n /= per
  }
  return say.format(-Math.floor(n), 'year')
}

/** How a model has been used, in a line: "Used 12 times, last 2 hours ago · 41.5 tok/s · first token 320 ms". */
export function usageWords(usage: ModelAbout['usage'], now: number): string {
  if (!usage || usage.uses <= 0) return 'Not used here yet.'
  const times = usage.uses === 1 ? 'once' : `${usage.uses} times`
  const tokens = rate(usage.tokensPerSecond)
  const speed = tokens === '—' ? '' : ` · ${tokens}`
  const first = usage.firstTokenSeconds != null && Number.isFinite(usage.firstTokenSeconds) ? ` · first token ${seconds(usage.firstTokenSeconds)}` : ''
  return `Used ${times}, last ${agoWords(usage.lastUsed, now)}${speed}${first}`
}

type Read = { id: string; about: ModelAbout | null; problem: string | null }

/**
 * A model's description from its Hugging Face card, how it has been used here, and the person's notes on it
 * (fornax-studio#191), for the Models detail. Read when the model shown changes; nothing is drawn from a backend
 * older than it. Notes are saved when the field is left, if they changed.
 */
export function ModelAboutPanel({ id }: { id: string }) {
  const [read, setRead] = useState<Read | null>(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState<Saving>(null)
  useEffect(() => {
    const ask = new AbortController()
    setRead(null)
    setSaving(null)
    loadModelAbout(id, ask.signal).then(
      about => {
        if (ask.signal.aborted) return
        setRead({ id, about, problem: null })
        setDraft(about?.notes ?? '')
      },
      (e: Error) => { if (!ask.signal.aborted) setRead({ id, about: null, problem: e.message }) },
    )
    return () => ask.abort()
  }, [id])

  if (!read || read.id !== id) return <p className="desk-text-caption desk-text-muted">Reading what Studio keeps about it…</p>
  if (read.problem) return <p className="desk-text-caption studio-failure">Studio couldn&apos;t read what it keeps about this model: {read.problem}</p>
  const about = read.about
  if (!about) return null
  const save = () => {
    if (draft === about.notes) return
    const sent = draft
    setSaving('saving')
    saveModelNotes(id, sent).then(
      kept => {
        setRead(r => (r?.id === id ? { ...r, about: kept } : r))
        setDraft(d => draftAfterSave(d, sent, kept.notes))
        setSaving('saved')
      },
      (e: Error) => setSaving({ failed: e.message }),
    )
  }
  return <AboutView about={about} draft={draft} saving={saving} onDraft={setDraft} onSave={save} />
}

/** The notes as being written once a save answers: as kept, unless written on since what was sent. */
export const draftAfterSave = (draft: string, sent: string, kept: string): string => (draft === sent ? kept : draft)

/** Where saving the notes stands: under way, done, or refused with the backend's words; null before any save. */
export type Saving = 'saving' | 'saved' | { failed: string } | null

/** What a note's field says under it: how its save went, else where it is kept. */
export const savingWords = (saving: Saving): string =>
  saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved.' : saving ? `Not saved: ${saving.failed}` : 'Kept by Studio, for every kind of this model.'

/** The description, usage and notes as kept, with the notes as being written (`draft`). */
export function AboutView({ about, draft, saving, onDraft, onSave, now = Date.now() }: {
  about: ModelAbout
  draft: string
  saving: Saving
  onDraft: (notes: string) => void
  onSave: () => void
  now?: number
}) {
  return (
    <div className="studio-model-about">
      {about.description
        ? <p className="studio-model-description">{about.description.text} <a className="desk-link" href={about.description.url} target="_blank" rel="noreferrer">Model card</a></p>
        : about.descriptionProblem && <p className="desk-text-caption desk-text-muted">No description yet: {about.descriptionProblem}</p>}
      <p className="desk-text-caption desk-text-muted">{usageWords(about.usage, now)}</p>
      <TextArea label="Your notes" rows={3} maxLength={NOTES_MAX} value={draft} onChange={e => onDraft(e.target.value)} onBlur={onSave} help={savingWords(saving)} helpLive />
    </div>
  )
}
