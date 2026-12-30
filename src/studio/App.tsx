'use client'

import { createDesk, declareInstalledApp, hostLogs, windowType } from '@liberation-data/desk'
import type { Desk, WindowLimits } from '@liberation-data/desk'
import {
  ABOUT_WINDOW, Button, DeskShell, Desktop, Dock, dockItem, dockSeparator, openAbout, SETTINGS_WINDOW, useColorScheme, useDocumentTitle,
  useHostWelcome, useOpenSettings, useShortcuts,
} from '@liberation-data/desk/react'
import type { DeskApp } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { version } from '../../package.json'
import { useAbout, useStudioFacts } from './About'
import { ANATOMY, AnatomyWindow, anatomyTitle } from './Anatomy'
import { Chat } from './Chat'
import { Colours, usePalette, useWall } from './Colours'
import { ImageWindow } from './Image'
import { HOSTED_NOTE, isHosted, shownWhen, signIn, useOnHostWallpaper, wearHostTheme } from './hosted'
import type { SignIn } from './hosted'
import { InspectWindow } from './Inspect'
import { Logs } from './Logs'
import { FIND_MODELS, Models } from './Models'
import { Sound } from './Sound'
import { carryOverSong } from './soundRename'
import { Memory, useMemoryWidget } from './Memory'
import { ABOUT_LINKS, studioMenus } from './menus'
import { StudioMenuBar } from './StudioMenuBar'
import { TranscribeWindow } from './Transcribe'
import { VideoWindow } from './Video'
import { shortAbout, STUDIO_NAME } from './aboutText'
import { DOCK_ICONS } from './dockIcons'
import { useHostDockImages, withHostImages } from './hostDock'
import { MemorySettings } from './MemorySettings'
import { WelcomeText } from './Welcome'
import { ServerSettings } from './ServerChoice'
import { loadPlacement } from './api'
import type { Placement } from './api'
import { limitsOfKind, roomyDesk } from './placement'
import { listedOn } from './modelList'
import { StudioProvider, useStudio } from './state'
import { migrateMode } from './theme'
import type { Palette } from './theme'
import { badged } from './unseen'

const TITLES: Record<string, string> = { models: 'Models', chat: 'Chat', image: 'Image', sound: 'Sound', video: 'Video', inspect: 'Inspect', transcribe: 'Transcribe', logs: 'Logs', memory: 'Memory' }
/** A window's title: its kind's, or for a model's anatomy, the model's (`anatomy#2` is another model's). */
const title = (id: string) => (windowType(id) === ANATOMY ? anatomyTitle(id) : TITLES[id] ?? id)

const LIMITS: Record<string, WindowLimits> = {
  models: { minWidth: 720, minHeight: 360 },
  chat: { minWidth: 480, minHeight: 400 },
  image: { minWidth: 720, minHeight: 480 },
  sound: { minWidth: 720, minHeight: 480 },
  video: { minWidth: 760, minHeight: 520 },
  inspect: { minWidth: 860, minHeight: 520 },
  transcribe: { minWidth: 720, minHeight: 440 },
  logs: { minWidth: 480, minHeight: 320 },
  memory: { minWidth: 480, minHeight: 320 },
  anatomy: { minWidth: 760, minHeight: 480 },
}

/** A window's limits, a second one's too (`chat#2` is a chat). */
export const limitsOf = (id: string): WindowLimits | null => limitsOfKind(LIMITS, id)

// Before the desk reads a kept layout: the Song window's carries over to Sound (fornax-studio#310).
carryOverSong(typeof window === 'undefined' ? null : (() => { try { return window.localStorage } catch { return null } })())
const desk = roomyDesk(createDesk, LIMITS)

// The light or dark Studio kept before Desk's Appearance, moved to Desk's key; the page's head script has done it already.
if (typeof window !== 'undefined') migrateMode()

/**
 * What Studio says about itself, for Desk's About and Settings: Desk puts the gear and About at the end of the dock, "About
 * Fornax4j Studio" and "Settings…" (⌘,) at the top of the app menu, and draws both windows. What is running comes from the
 * desktop app; in a browser there are no facts, so no Copy, and the note says why.
 */
export const studioApp = (desktop = typeof window !== 'undefined' && typeof window.studioNative?.about === 'function', hosted = isHosted(), placement: Placement | null = null): DeskApp => ({
  name: STUDIO_NAME,
  // eslint-disable-next-line @next/next/no-img-element -- the app's own icon
  icon: <img src="/icon.svg" alt="" width={96} height={96} />,
  version,
  description: 'Open-weight models as plain Java calls, on your GPU, in one JVM: chat, images, songs, video, vision and speech.',
  links: ABOUT_LINKS,
  ...(desktop ? { facts: useStudioFacts } : { note: hosted ? HOSTED_NOTE : 'What is running is told by the desktop app, and this is a browser.' }),
  // who made it, and its licence (package.json's), as Liberation Mail's About says it (#317)
  legal: <>Made by Jasper Blues, with Claude as AI assistant.<br />Open source under the Apache License 2.0. © 2026 Liberation Data.</>,
  settings: {
    appearance: { scheme: true, theme: <Colours /> },
    // Hosted, models run on the host's server, whose budget isn't Studio's to set, and Desk hides every Appearance row,
    // as the host's theme applies: so Settings says that plainly, and is listed in the host's Settings with it (#268).
    // Server: in the desktop app, where models run, Shared or Private (fornax-studio#338); and while the backend runs its
    // models on a Fornax4j Server of its own, which other apps can use too, its address and key.
    ...(hosted ? { sections: [HOSTED_APPEARANCE] } : {
      sections: [
        { id: 'memory', title: 'Memory', content: <MemorySettings /> },
        ...(desktop || placement?.inProcess ? [{ id: 'server', title: 'Server', content: <ServerSettings placement={placement} /> }] : []),
      ],
    }),
  },
})

/** Hosted Studio's one Settings section: what Appearance would hold is the host's here (#268). */
export const HOSTED_APPEARANCE = {
  id: 'hosted-appearance',
  title: 'Appearance',
  note: 'In this workspace Studio wears the host’s theme: light or dark, colours and text size come from the host, and change in the host’s Settings.',
  content: null,
}

function infoOf(id: string): ReactNode {
  if (id === 'models') return 'What in the Hugging Face cache Fornax can run: every GGUF chat model, and the image, song, video, vision and transcription presets whose files are all downloaded. Fornax’s ModelPool keeps what is loaded between uses, within a memory budget.'
  if (id === 'chat') return 'A GGUF model through llama.cpp, streamed token by token from a Java callback. Tools offers the model a clock and a calculator through LlamaModel.chatJson, the OpenAI-style tool-calling API.'
  if (id === 'image') return 'stable-diffusion.cpp through Fornax’s DiffusionModel: FLUX.2 [klein] and Qwen-Image. Each step is reported as it finishes.'
  if (id === 'sound') return 'Songs and music. ACE-Step 1.5 through Fornax’s AceStepModel, or YuE2 through its Yue2Model: a style and lyrics in, a 48 kHz stereo song out; or with ACE-Step, a style in and music with no voice out. YuE2’s weights are CC BY-NC 4.0: no commercial use.'
  if (id === 'video') return 'LTX-2.5 through Fornax’s DiffusionModel.generateVideo, with the two-stage recipe: a draft, the x2 latent upscaler, then a refine. Picture and sound are made together; ffmpeg makes the .mp4.'
  if (windowType(id) === ANATOMY) return 'What a model is made of, from the catalogue and its files’ headers: a set’s parts and how data flows through them, or a single file’s architecture, layers, context and tokenizer.'
  if (id === 'logs') return isHosted()
    ? 'The logs the host shares, its Fornax4j server’s first, as they say it, and their earlier lines. The host takes out the secrets it can recognise before a line reaches Studio.'
    : 'What Fornax4j Studio, its backend and its server say, as they say it, and the log file’s earlier lines. Tokens are taken out before a line is kept.'
  if (id === 'inspect') return 'A vision language model through Fornax’s LlamaModel, with its mmproj, on llama.cpp’s mtmd: Qwen3-VL, PaddleOCR-VL, MedGemma or OCRia-1. An image and a prompt in; an answer out, streamed, as text or as JSON held to a schema with LlamaModel.chatJson.'
  if (id === 'transcribe') return 'Speech to text through Fornax’s transcription engines: Whisper (large-v3-turbo by default, or base.en) through whisper.cpp, with each word’s times, or Qwen3-ASR through llama.cpp’s mtmd, faster but the text alone, as fornax transcribe offers them. Any audio the page can decode is sent as a 16 kHz WAV, but for a WAV too long for that, sent as it is if it fits.'
  return null
}

// Module scope, so the desk's memoisation of window content holds.
function renderWindow(id: string): ReactNode {
  if (id === 'models') return <Models />
  if (id === 'chat') return <Chat />
  if (id === 'image') return <ImageWindow />
  if (id === 'sound') return <Sound />
  if (id === 'video') return <VideoWindow />
  if (id === 'inspect') return <InspectWindow />
  if (id === 'transcribe') return <TranscribeWindow />
  if (id === 'logs') return <Logs />
  if (id === 'memory') return <Memory />
  if (windowType(id) === ANATOMY) return <AnatomyWindow />
  return null
}

const icon = (path: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)

const DOCK = [
  dockItem({ id: 'models', label: 'Models', description: 'What is in the cache, what is loaded, the memory in use, and models to get', icon: icon(DOCK_ICONS.models) }),
  dockItem({ id: 'chat', label: 'Chat', description: 'Chat with a GGUF model, and watch it call tools', icon: icon(DOCK_ICONS.chat) }),
  dockItem({ id: 'image', label: 'Image', description: 'A prompt in, an image out', icon: icon(DOCK_ICONS.image) }),
  dockItem({ id: 'sound', label: 'Sound', description: 'A style and lyrics in, a song out; or a style in, music out', icon: icon(DOCK_ICONS.sound) }),
  dockItem({ id: 'video', label: 'Video', description: 'A prompt in, a clip with sound out', icon: icon(DOCK_ICONS.video) }),
  dockItem({ id: 'inspect', label: 'Inspect', description: 'An image and a question in, an answer or JSON out', icon: icon(DOCK_ICONS.inspect) }),
  dockItem({ id: 'transcribe', label: 'Transcribe', description: 'A recording in, its text out', icon: icon(DOCK_ICONS.transcribe) }),
  dockSeparator('system'),
  dockItem({ id: 'memory', label: 'Memory', description: 'What is loaded, the memory in use, and a way to let go of it', icon: icon(DOCK_ICONS.memory) }),
  // The desktop app's log, or hosted the host's; a browser has none to show, so it is there only where there is one (hasLogs, #267, #266).
  dockItem({ id: 'logs', label: 'Logs', description: 'What Studio, its backend and its server say', icon: icon(DOCK_ICONS.logs) }),
  // Desk adds the gear and About after Memory, from the app's declaration.
]

/**
 * The desktop app is installed (HIG §5): a window of its own, which Electron reports as a browser tab's display mode, so
 * it says so, once, at start (Desk 0.78, desk#342). Hosted, the page is the host's workspace, and in a browser a tab.
 */
export const declareInstalled = (desktop = typeof window !== 'undefined' && window.studioNative != null, hosted = isHosted()): boolean => {
  const installed = desktop && !hosted
  if (installed) declareInstalledApp()
  return installed
}

/** Studio's own keys: Ctrl+F (⌘F) to the search of the window that has one; anywhere else, the browser's find. */
const KEYS = { 'mod+f': FIND_MODELS }

function Studio({ hosted }: { hosted: boolean }) {
  const { refresh, problem, unseen, status } = useStudio()
  // Until the models are first read, as if they were a server's: Unload Every Model mustn't reach a shared server unasked.
  const onServer = status === null || listedOn(status) !== null
  const shown = useMemo(() => shownWhen(hosted), [hosted])
  const about = useAbout()
  useDocumentTitle(title, { app: shortAbout(about, problem) })
  const openSettings = useOpenSettings()
  useShortcuts(KEYS)
  useEffect(() => void declareInstalled(), [])
  // Once the desk is on screen, whose size says where windows open; once only: the query names what to open at start.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => openFromQuery(window.location.search, desk, openSettings), [])

  // The desktop app's own chrome (title bar, menus) and its next start's background follow the page's scheme, palette and wall.
  const scheme = useColorScheme()
  const palette = usePalette()
  const wall = useWall()
  useEffect(() => window.studioNative?.setTheme?.({ mode: scheme, palette, wall }), [scheme, palette, wall])

  const openMemory = useCallback(() => desk.open('memory'), [])
  const memoryWidget = useMemoryWidget(hosted ? null : openMemory, hosted ? null : about?.backend ?? null)
  const widgets = useMemo(() => (memoryWidget ? [memoryWidget] : []), [memoryWidget])

  const menus = useMemo(() => studioMenus({ desk, refresh, widgets, hosted, onServer }), [refresh, widgets, hosted, onServer])
  // Each kind of work's results not yet seen, on its item; hosted, only the work the host's server does for Studio, each
  // glyph a picture in the host's dock ink, on the host's own tile (#165).
  const hostImages = useHostDockImages(hosted)
  // Hosted, the host may say the empty desk's words in place of Studio's own (#194).
  const welcome = useHostWelcome()
  const dock = useMemo(() => badged(hosted ? withHostImages(dockFor(true, hasLogs(true)), hostImages) : dockFor(false, hasLogs(false)), unseen), [unseen, hosted, hostImages])

  return (
    <div className="studio">
      <StudioMenuBar menus={menus} hosted={hosted} />
      <main className="studio-screen">
        <Desktop
          widgets={widgets}
          title={title}
          renderWindow={hosted ? renderHostedWindow : renderWindow}
          info={infoOf}
          limits={limitsOf}
          empty={
            <div className="studio-hint studio-welcome">
              <HintPanel>
                <WelcomeText hosted={hosted} given={welcome} />
                <div className="studio-hint-actions">
                  {WORK.filter(shown).map(id => <Button key={id} onClick={() => desk.open(id)}>{title(id)}</Button>)}
                </div>
              </HintPanel>
            </div>
          }
        />
        <Dock entries={dock} label="Studio dock" />
      </main>
    </div>
  )
}

/**
 * Whether an empty desk's words sit on a picture: a host's wallpaper, or Studio's own wall in Fornax's palette, which is
 * one (embers or clay, #153). The neutral palette's wall is plain.
 */
export const onPicture = (onHostWallpaper: boolean, palette: Palette): boolean => onHostWallpaper || palette === 'fornax'

/**
 * What an empty desk says, together: on a picture, on Desk's on-wallpaper panel (`.desk-on-wallpaper`), which keeps it
 * readable whatever the picture, as a host's other apps' words are; else straight on Studio's plain wall.
 */
export function HintPanel({ children }: { children: ReactNode }) {
  return <div className={onPicture(useOnHostWallpaper(), usePalette()) ? 'studio-hint-panel desk-on-wallpaper' : 'studio-hint-panel'}>{children}</div>
}

/** The buttons on an empty desk, in their order. */
const WORK = ['models', 'chat', 'image', 'sound', 'video', 'inspect', 'transcribe']

/** Hosted, a window Studio has no place for is never drawn, even asked for by a link (openFromQuery) or a kept layout. */
export function renderHostedWindow(id: string): ReactNode {
  return shownWhen(true)(id) ? renderWindow(id) : null
}

/** Whether there is a log to show: hosted, the host's, when it shares any (hostLogs); else the desktop app's own. */
export const hasLogs = (hosted: boolean): boolean =>
  hosted ? hostLogs() !== null : typeof window !== 'undefined' && window.studioNative?.logs != null

/** The dock, hosted or not: hosted, without the work it has no place for; Logs only where there is a log to show. */
export const dockFor = (hosted: boolean, logs = false) =>
  DOCK.filter(entry => entry.type !== 'item' || ((!hosted || shownWhen(true)(entry.id)) && (logs || entry.id !== 'logs')))

export function App() {
  const hosted = useMemo(isHosted, [])
  // Hosted, the placement is never another app's to use, and is asked for only after signing in, so it isn't read here.
  const [placement, setPlacement] = useState<Placement | null>(null)
  useEffect(() => {
    if (!hosted) loadPlacement().then(setPlacement, () => setPlacement(null))
  }, [hosted])
  const app = useMemo(() => studioApp(undefined, hosted, placement), [hosted, placement])
  // Hosted, every /api call needs the session cookie, so the page signs in with the host's token before it asks for anything.
  const [session, setSession] = useState<SignIn | null>(hosted ? null : 'signed in')
  useEffect(() => {
    if (hosted) void signIn().then(setSession)
  }, [hosted])
  return (
    <DeskShell desk={desk} app={app} onTheme={hosted ? wearHostTheme : undefined}>
      {session === 'signed in' ? (
        <StudioProvider>
          <Studio hosted={hosted} />
        </StudioProvider>
      ) : (
        <div className="studio-hint studio-welcome">
          <HintPanel>
            <h2>{STUDIO_NAME}</h2>
            <p>{session === null ? 'Signing in to this workspace…' : 'This workspace did not let Studio sign in. Close it and open it again.'}</p>
          </HintPanel>
        </div>
      )}
    </DeskShell>
  )
}

/** A window's id as it is now, for an older link: the Song window became Sound (fornax-studio#310). */
const renamed = (id: string): string => (id === 'song' ? 'sound' : id)

/** For a screenshot or a link: the windows to open at start, from ?open=chat,models (the last is in front). */
export function openFromQuery(search: string, desk: Desk, openSettings: () => void) {
  const ids = new URLSearchParams(search).get('open')?.split(',').map(renamed).filter(id => (Object.hasOwn(TITLES, id) && shownWhen(isHosted())(id)) || id === SETTINGS_WINDOW || id === ABOUT_WINDOW) ?? []
  // Desk's own panels open as its dock and menu open them.
  for (const id of ids) {
    if (id === SETTINGS_WINDOW) openSettings()
    else if (id === ABOUT_WINDOW) openAbout(desk)
    else desk.open(id)
  }
}
