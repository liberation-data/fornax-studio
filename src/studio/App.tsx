'use client'

import { createDesk } from '@liberation-data/desk'
import type { Desk, WindowLimits } from '@liberation-data/desk'
import {
  ABOUT_WINDOW, Button, DeskShell, Desktop, Dock, dockItem, dockSeparator, openAbout, SETTINGS_WINDOW, useColorScheme, useDocumentTitle,
  useOpenSettings,
} from '@liberation-data/desk/react'
import type { DeskApp } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import { version } from '../../package.json'
import { useAbout, useStudioFacts } from './About'
import { Chat } from './Chat'
import { Colours, usePalette } from './Colours'
import { ImageWindow } from './Image'
import { InspectWindow } from './Inspect'
import { Logs } from './Logs'
import { Models } from './Models'
import { Song } from './Song'
import { Memory, useMemoryWidget } from './Memory'
import { HELP_LINKS, studioMenus } from './menus'
import { StudioMenuBar } from './StudioMenuBar'
import { TranscribeWindow } from './Transcribe'
import { VideoWindow } from './Video'
import { shortAbout, STUDIO_NAME } from './aboutText'
import { roomyDesk } from './placement'
import { StudioProvider, useStudio } from './state'
import { migrateMode } from './theme'
import { badged } from './unseen'

const TITLES: Record<string, string> = { models: 'Models', chat: 'Chat', image: 'Image', song: 'Song', video: 'Video', inspect: 'Inspect', transcribe: 'Transcribe', logs: 'Logs', memory: 'Memory' }
const title = (id: string) => TITLES[id] ?? id

const LIMITS: Record<string, WindowLimits> = {
  models: { minWidth: 720, minHeight: 360 },
  chat: { minWidth: 480, minHeight: 400 },
  image: { minWidth: 720, minHeight: 480 },
  song: { minWidth: 720, minHeight: 480 },
  video: { minWidth: 760, minHeight: 520 },
  inspect: { minWidth: 860, minHeight: 520 },
  transcribe: { minWidth: 720, minHeight: 440 },
  logs: { minWidth: 480, minHeight: 320 },
  memory: { minWidth: 480, minHeight: 320 },
}

const desk = roomyDesk(createDesk, LIMITS)

// The light or dark Studio kept before Desk's Appearance, moved to Desk's key; the page's head script has done it already.
if (typeof window !== 'undefined') migrateMode()

/**
 * What Studio says about itself, for Desk's About and Settings: Desk puts the gear and About at the end of the dock, "About
 * Fornax4j Studio" and "Settings…" (⌘,) at the top of the app menu, and draws both windows. What is running comes from the
 * desktop app; in a browser there are no facts, so no Copy, and the note says why.
 */
export const studioApp = (desktop = typeof window !== 'undefined' && typeof window.studioNative?.about === 'function'): DeskApp => ({
  name: STUDIO_NAME,
  // eslint-disable-next-line @next/next/no-img-element -- the app's own icon
  icon: <img src="/icon.svg" alt="" width={96} height={96} />,
  version,
  description: 'Open-weight models as plain Java calls, on your GPU, in one JVM: chat, images, songs, video, vision and speech.',
  links: HELP_LINKS,
  ...(desktop ? { facts: useStudioFacts } : { note: 'What is running is told by the desktop app, and this is a browser.' }),
  legal: 'Fornax is open source, under the Apache License 2.0. © Liberation Data',
  settings: { appearance: { scheme: true, theme: <Colours /> } },
})

function infoOf(id: string): ReactNode {
  if (id === 'models') return 'What in the Hugging Face cache Fornax can run: every GGUF chat model, and the image, song, video, vision and transcription presets whose files are all downloaded. Fornax’s ModelPool keeps what is loaded between uses, within a memory budget.'
  if (id === 'chat') return 'A GGUF model through llama.cpp, streamed token by token from a Java callback. Tools offers the model a clock and a calculator through LlamaModel.chatJson, the OpenAI-style tool-calling API.'
  if (id === 'image') return 'stable-diffusion.cpp through Fornax’s DiffusionModel: FLUX.2 [klein] and Qwen-Image. Each step is reported as it finishes.'
  if (id === 'song') return 'ACE-Step 1.5 through Fornax’s AceStepModel, or YuE2 through its Yue2Model: a style and lyrics in, a 48 kHz stereo song out. YuE2’s weights are CC BY-NC 4.0: no commercial use.'
  if (id === 'video') return 'LTX-2.5 through Fornax’s DiffusionModel.generateVideo, with the two-stage recipe: a draft, the x2 latent upscaler, then a refine. Picture and sound are made together; ffmpeg makes the .mp4.'
  if (id === 'logs') return 'What Fornax4j Studio, its backend and its server say, as they say it, and the log file’s earlier lines. Tokens are taken out before a line is kept.'
  if (id === 'inspect') return 'A vision language model through Fornax’s LlamaModel, with its mmproj, on llama.cpp’s mtmd: Qwen3-VL, PaddleOCR-VL, MedGemma or OCRia-1. An image and a prompt in; an answer out, streamed, as text or as JSON held to a schema with LlamaModel.chatJson.'
  if (id === 'transcribe') return 'Speech to text through Fornax’s transcription engines: Whisper (large-v3-turbo by default, or base.en) through whisper.cpp, with each word’s times, or Qwen3-ASR through llama.cpp’s mtmd, faster but the text alone, as fornax transcribe offers them. Any audio the page can decode is sent as a 16 kHz WAV, but for a WAV too long for that, sent as it is if it fits.'
  return null
}

// Module scope, so the desk's memoisation of window content holds.
function renderWindow(id: string): ReactNode {
  if (id === 'models') return <Models />
  if (id === 'chat') return <Chat />
  if (id === 'image') return <ImageWindow />
  if (id === 'song') return <Song />
  if (id === 'video') return <VideoWindow />
  if (id === 'inspect') return <InspectWindow />
  if (id === 'transcribe') return <TranscribeWindow />
  if (id === 'logs') return <Logs />
  if (id === 'memory') return <Memory />
  return null
}

const icon = (path: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)

const DOCK = [
  dockItem({ id: 'models', label: 'Models', description: 'What is in the cache, what is loaded, the memory in use, and models to get', icon: icon('M12 2l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5') }),
  dockItem({ id: 'chat', label: 'Chat', description: 'Chat with a GGUF model, and watch it call tools', icon: icon('M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM8 12h.01M12 12h.01M16 12h.01') }),
  dockItem({ id: 'image', label: 'Image', description: 'A prompt in, an image out', icon: icon('M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM20 15l-5-5L5 20') }),
  dockItem({ id: 'song', label: 'Song', description: 'A style and lyrics in, a song out', icon: icon('M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z') }),
  dockItem({ id: 'video', label: 'Video', description: 'A prompt in, a clip with sound out', icon: icon('M4 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM16 10l5-3v10l-5-3') }),
  dockItem({ id: 'inspect', label: 'Inspect', description: 'An image and a question in, an answer or JSON out', icon: icon('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6M11 8v6') }),
  dockItem({ id: 'transcribe', label: 'Transcribe', description: 'A recording in, its text out', icon: icon('M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M15 21H9') }),
  dockSeparator('system'),
  dockItem({ id: 'memory', label: 'Memory', description: 'What is loaded, the memory in use, and a way to let go of it', icon: icon('M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4') }),
  // Desk adds the gear and About after Memory, from the app's declaration.
]

function Studio() {
  const { refresh, problem, unseen } = useStudio()
  const about = useAbout()
  useDocumentTitle(title, { app: shortAbout(about, problem) })
  const openSettings = useOpenSettings()
  // Once the desk is on screen, whose size says where windows open; once only: the query names what to open at start.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => openFromQuery(window.location.search, desk, openSettings), [])

  // The desktop app's own chrome (title bar, menus) and its next start's background follow the page's scheme and palette.
  const scheme = useColorScheme()
  const palette = usePalette()
  useEffect(() => window.studioNative?.setTheme?.({ mode: scheme, palette }), [scheme, palette])

  const openMemory = useCallback(() => desk.open('memory'), [])
  const memoryWidget = useMemoryWidget(openMemory, about?.backend ?? null)
  const widgets = useMemo(() => (memoryWidget ? [memoryWidget] : []), [memoryWidget])

  const menus = useMemo(() => studioMenus({ desk, title, refresh, widgets }), [refresh, widgets])
  // Each kind of work's results not yet seen, on its item.
  const dock = useMemo(() => badged(DOCK, unseen), [unseen])

  return (
    <div className="studio">
      <StudioMenuBar menus={menus} />
      <main className="studio-screen">
        <Desktop
          widgets={widgets}
          title={title}
          renderWindow={renderWindow}
          info={infoOf}
          limits={id => LIMITS[id] ?? null}
          empty={
            <div className="studio-hint studio-welcome">
              <h2>{STUDIO_NAME}</h2>
              <p>Open-weight models as plain Java calls, on your GPU, in one JVM. Try a chat model, an image model, a song model, a video model, a vision model or a speech-to-text model from your Hugging Face cache.</p>
              <div className="studio-hint-actions">
                <Button onClick={() => desk.open('models')}>Models</Button>
                <Button onClick={() => desk.open('chat')}>Chat</Button>
                <Button onClick={() => desk.open('image')}>Image</Button>
                <Button onClick={() => desk.open('song')}>Song</Button>
                <Button onClick={() => desk.open('video')}>Video</Button>
                <Button onClick={() => desk.open('inspect')}>Inspect</Button>
                <Button onClick={() => desk.open('transcribe')}>Transcribe</Button>
              </div>
            </div>
          }
        />
        <Dock entries={dock} label="Studio dock" />
      </main>
    </div>
  )
}

export function App() {
  const app = useMemo(() => studioApp(), [])
  return (
    <DeskShell desk={desk} app={app}>
      <StudioProvider>
        <Studio />
      </StudioProvider>
    </DeskShell>
  )
}

/** For a screenshot or a link: the windows to open at start, from ?open=chat,models (the last is in front). */
export function openFromQuery(search: string, desk: Desk, openSettings: () => void) {
  const ids = new URLSearchParams(search).get('open')?.split(',').filter(id => Object.hasOwn(TITLES, id) || id === SETTINGS_WINDOW || id === ABOUT_WINDOW) ?? []
  // Desk's own panels open as its dock and menu open them.
  for (const id of ids) {
    if (id === SETTINGS_WINDOW) openSettings()
    else if (id === ABOUT_WINDOW) openAbout(desk)
    else desk.open(id)
  }
}
