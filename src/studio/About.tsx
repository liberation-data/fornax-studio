'use client'

import type { AboutSection } from '@liberation-data/desk/react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useStudio } from './state'
import { aboutSections } from './aboutText'
import type { AboutFacts } from './aboutText'

/**
 * Reads what is running, and again for a while until the backend answers and says its GPU engine: it may not be up yet, and
 * finds that out only after it is. A build for the CPU has none to say, so not for ever. Returns what stops it.
 */
export function watchAbout(read: () => Promise<AboutFacts | null>, tell: (facts: AboutFacts) => void, { tries = 5, everyMs = 3000 } = {}): () => void {
  let live = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = (left: number) => void read().catch(() => null).then(facts => {
    if (!live) return
    if (facts) tell(facts)
    if (!(facts?.answering && facts.backend) && left > 1) timer = setTimeout(() => attempt(left - 1), everyMs)
  })
  attempt(tries)
  return () => {
    live = false
    clearTimeout(timer)
  }
}

/** What is running, from the desktop app; null in a browser, or before it has answered. Read again as the backend goes or comes back. */
export function useAbout(): AboutFacts | null {
  const [facts, setFacts] = useState<AboutFacts | null>(null)
  const down = useStudio().problem !== null
  useEffect(() => {
    const read = window.studioNative?.about
    return read && watchAbout(read, setFacts)
  }, [down])
  return facts
}

const NONE: readonly AboutSection[] = []
const noChange = () => () => {}
/** Whether the desktop app is here to say what is running; false on the server, which renders as a browser would. */
const useNative = () => useSyncExternalStore(noChange, () => typeof window.studioNative?.about === 'function', () => false)

/**
 * What is running, as Desk's About shows it: its `facts` hook, called inside the About panel. Null while the desktop app has not
 * yet said; none in a browser, which has nothing to report (Desk then shows no Copy, and BrowserNote says why).
 */
export function useStudioFacts(): readonly AboutSection[] | null {
  const native = useNative()
  const facts = useAbout()
  return useMemo(() => (!native ? NONE : facts ? aboutSections(facts) : null), [native, facts])
}

/** About's note: in a browser, why there is nothing about what is running. Nothing in the desktop app. */
export function BrowserNote() {
  return useNative() ? null : <>What is running is told by the desktop app, and this is a browser.</>
}
