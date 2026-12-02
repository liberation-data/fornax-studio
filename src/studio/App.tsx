'use client'

import { createDesk, DeskCommands } from '@liberation-data/desk'
import type { WindowLimits } from '@liberation-data/desk'
import {
  Button, DeskShell, Desktop, Dock, dockItem, menuAction, dockSeparator, menuCommand, menuSeparator, useCommand, useDocumentTitle, windowMenuItems,
} from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import { About, useAbout } from './About'
import { Chat } from './Chat'
import { ImageWindow } from './Image'
import { InspectWindow } from './Inspect'
import { Logs } from './Logs'
import { Models } from './Models'
import { Settings } from './Settings'
import { Song } from './Song'
import { Memory, useMemoryApplet } from './Memory'
import { StudioMenuBar } from './StudioMenuBar'
import { TranscribeWindow } from './Transcribe'
import { VideoWindow } from './Video'
import { shortAbout } from './aboutText'
import { roomyDesk } from './placement'
import { StudioProvider, useStudio } from './state'
import { readTheme } from './theme'

const TITLES: Record<string, string> = { models: 'Models', chat: 'Chat', image: 'Image', song: 'Song', video: 'Video', inspect: 'Inspect', transcribe: 'Transcribe', settings: 'Settings', about: 'About', logs: 'Logs', memory: 'Memory' }
const title = (id: string) => TITLES[id] ?? id

const LIMITS: Record<string, WindowLimits> = {
  models: { minWidth: 720, minHeight: 360 },
  chat: { minWidth: 480, minHeight: 400 },
  image: { minWidth: 720, minHeight: 480 },
  song: { minWidth: 720, minHeight: 480 },
  video: { minWidth: 760, minHeight: 520 },
  inspect: { minWidth: 860, minHeight: 520 },
  transcribe: { minWidth: 720, minHeight: 440 },
  // A panel: it has one size, so the desk centres it.
  settings: { minWidth: 380, minHeight: 240, maxWidth: 520, maxHeight: 340 },
  logs: { minWidth: 480, minHeight: 320 },
  memory: { minWidth: 480, minHeight: 320 },
  about: { minWidth: 380, minHeight: 240, maxWidth: 700, maxHeight: 720 },
}

const desk = roomyDesk(createDesk, LIMITS)

const OPEN_SETTINGS = 'studio.settings'
/** A panel fills the desk up to its one size, so it opens in the middle whatever the desk's. */
const openPanel = (id: string) => desk.open(id, { mode: 'filled' })

function infoOf(id: string): ReactNode {
  if (id === 'models') return 'What in the Hugging Face cache Fornax can run: every GGUF chat model, and the image, song, video, vision and transcription presets whose files are all downloaded. Fornax’s ModelPool keeps what is loaded between uses, within a memory budget.'
  if (id === 'chat') return 'A GGUF model through llama.cpp, streamed token by token from a Java callback. Tools offers the model a clock and a calculator through LlamaModel.chatJson, the OpenAI-style tool-calling API.'
  if (id === 'image') return 'stable-diffusion.cpp through Fornax’s DiffusionModel: FLUX.2 [klein] and Qwen-Image. Each step is reported as it finishes.'
  if (id === 'song') return 'ACE-Step 1.5 through Fornax’s AceStepModel, or YuE2 through its Yue2Model: a style and lyrics in, a 48 kHz stereo song out. YuE2’s weights are CC BY-NC 4.0: no commercial use.'
  if (id === 'video') return 'LTX-2.5 through Fornax’s DiffusionModel.generateVideo, with the two-stage recipe: a draft, the x2 latent upscaler, then a refine. Picture and sound are made together; ffmpeg makes the .mp4.'
  if (id === 'logs') return 'What Fornax Studio, its backend and its server say, as they say it, and the log file’s earlier lines. Tokens are taken out before a line is kept.'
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
  if (id === 'about') return <About />
  if (id === 'memory') return <Memory />
  if (id === 'settings') return <Settings />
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
  dockItem({ id: 'about', label: 'About', description: 'What is running, and the GPU engine it runs on', icon: icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01'), onSelect: () => openPanel('about') }),
]

function Studio() {
  const { refresh, problem } = useStudio()
  const about = useAbout()
  useDocumentTitle(title, { app: shortAbout(about, problem) })
  // Once the desk is on screen, whose size says where windows open.
  useEffect(() => openFromQuery(window.location.search), [])

  useEffect(() => window.studioNative?.setTheme?.(readTheme()), [])
  useCommand(OPEN_SETTINGS, () => openPanel('settings'), { at: 'app' })

  const openMemory = useCallback(() => desk.open('memory'), [])
  const memoryApplet = useMemoryApplet(openMemory, about?.backend ?? null)
  const applets = useMemo(() => (memoryApplet ? [memoryApplet] : []), [memoryApplet])

  const menus = useMemo(() => [
    { id: 'studio', label: 'Fornax Studio', emphasis: true, items: [
        menuAction('About Fornax Studio', () => openPanel('about')),
        menuSeparator(),
        menuAction('Models…', () => desk.open('models')),
        menuAction('Memory…', () => desk.open('memory')),
        menuAction('Reload the Cache', refresh),
        menuSeparator(),
        menuAction('Unload Every Model', () => void fetch('/api/models/unload', { method: 'POST', body: JSON.stringify({ id: '*' }) }).then(refresh)),
        menuSeparator(),
        menuCommand('Settings…', OPEN_SETTINGS, { shortcut: 'mod+comma' }),
      ] },
    { id: 'window', label: 'Window', items: () => [
        ...['models', 'chat', 'image', 'song', 'video', 'inspect', 'transcribe', 'logs', 'memory'].map(id => menuAction(title(id), () => desk.open(id))),
        menuSeparator(),
        menuCommand('Arrange', DeskCommands.arrange, { shortcut: 'mod+alt+a' }),
        menuSeparator(),
        ...windowMenuItems(desk.getState(), id => desk.focus(id), title),
      ] },
  ], [refresh])

  return (
    <div className="studio">
      <StudioMenuBar menus={menus} />
      <main className="studio-screen">
        <Desktop
          applets={applets}
          title={title}
          renderWindow={renderWindow}
          info={infoOf}
          limits={id => LIMITS[id] ?? null}
          empty={
            <div className="studio-hint studio-welcome">
              <h2>Fornax Studio</h2>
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
        <Dock entries={DOCK} label="Studio dock" />
      </main>
    </div>
  )
}

export function App() {
  return (
    <DeskShell desk={desk}>
      <StudioProvider>
        <Studio />
      </StudioProvider>
    </DeskShell>
  )
}

/** For a screenshot or a link: the windows to open at start, from ?open=chat,models (the last is in front). */
function openFromQuery(search: string) {
  const ids = new URLSearchParams(search).get('open')?.split(',').filter(id => id in TITLES) ?? []
  for (const id of ids) (id === 'settings' || id === 'about' ? openPanel : desk.open)(id)
}
