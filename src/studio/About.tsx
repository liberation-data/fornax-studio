'use client'

import { Button, Loading } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import { useStudio } from './state'
import { aboutSections, aboutText, ROCM_GUIDE, STUDIO_NAME, UNKNOWN } from './aboutText'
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

/** The About window: what this is, what is running, and a button that copies it for a bug report. */
export function About() {
  const facts = useAbout()
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  if (window.studioNative?.about && !facts) return <Loading label="Reading what is running" />
  return (
    <div className="studio-about">
      <div className="studio-about-scroll">
        <div className="studio-about-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- the app's own icon */}
          <img src="/icon.svg" alt="" width={96} height={96} />
          <h2>{STUDIO_NAME}{facts?.studio ? <span> {facts.studio}</span> : null}</h2>
          <p>Open-weight models as plain Java calls, on your GPU, in one JVM: chat, images, songs, video, vision and speech.</p>
        </div>
        {!facts && <p className="studio-about-none">What is running is told by the desktop app, and this is a browser.</p>}
        {facts && aboutSections(facts).map(section => (
          <section key={section.title ?? ''} aria-label={section.title ?? 'Engine'}>
            {section.title && <h3>{section.title}</h3>}
            <dl>
              {section.facts.map(({ name, value, note }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd data-unknown={value.startsWith(UNKNOWN) || undefined}>
                    {value}
                    {note && <span className="studio-about-note">{note}{name === 'GPU engine' && <> See {ROCM_GUIDE}</>}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="studio-about-copy">Fornax is open source, under the Apache License 2.0. © Liberation Data</p>
      </div>
      {facts && (
        <div className="studio-about-foot">
          <Button intent="default" onClick={() => void navigator.clipboard.writeText(aboutText(facts)).then(() => setCopied('yes'), () => setCopied('failed'))}>Copy</Button>
          <span className="desk-text-small desk-text-muted" role="status">
            {copied === 'yes' ? 'Copied, for a bug report' : copied === 'failed' ? 'Could not reach the clipboard: select the text instead' : ''}
          </span>
        </div>
      )}
    </div>
  )
}
