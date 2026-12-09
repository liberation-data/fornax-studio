'use client'

import { Button, Checkbox, Pane, PopUpButton, Split, Table, TextField, useWindowProgress } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TranscriptWord } from './api'
import { seconds } from './format'
import { Figures, LicenseNote, ModelPicker, ServerModeNotice, StubNotice, ranOnFigure, useServerMode } from './parts'
import { postStream } from './sse'
import { useFinished, useStudio } from './state'
import {
  TRANSCRIBE_RATE, audioStart, cannotTranscribe, clock, cutShortNote, dataUrl, encodeWav, endRun, failureWords, isWavBytes,
  languageChoices, languageOk, languageWords, leastSeconds, lengthEstimated, mixDown, modelHint, noWordTimes, offersWordTimes, runPhase, saysSure, startRun, stepRun, takesLanguage, timesWords, tooLong, transcribeRequest, wavTooBig,
} from './transcription'
import type { Run } from './transcription'

/** The audio to transcribe: a 16 kHz mono WAV made of the file chosen, or the WAV itself (see {@link toClip}). */
interface Clip {
  name: string
  /** A data: URL of the WAV sent. */
  wav: string
  /** Its length, when the page decoded it. */
  seconds: number | null
  /** The file as chosen, to play. */
  file: File
}

/** How long the file's audio is, from its metadata alone; null when the browser can't say. */
function mediaSeconds(file: File): Promise<number | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    const settle = (length: number | null) => {
      window.clearTimeout(timer)
      audio.onloadedmetadata = audio.onerror = null
      audio.removeAttribute('src')
      URL.revokeObjectURL(url)
      resolve(length)
    }
    const timer = window.setTimeout(() => settle(null), 5000)
    audio.onloadedmetadata = () => settle(Number.isFinite(audio.duration) ? audio.duration : null)
    audio.onerror = () => settle(null)
    audio.preload = 'metadata'
    audio.src = url
  })
}

/**
 * The file as a WAV the backend takes: decoded by the browser (MP3, M4A, OGG, FLAC, WAV…), mixed to mono and resampled
 * to 16 kHz, the models' own rate, so what is sent is no bigger than it need be. A WAV the browser can't decode is sent
 * as it is, for the backend to read, as is one too long at 16 kHz that fits as it is (a phone call's 8 kHz). Other audio
 * too long for a request is refused before it is decoded, when its length is known, as decoding holds it all in memory.
 */
export async function toClip(file: File, lengthOf = mediaSeconds): Promise<Clip> {
  const head = async (at: number, n: number) => new Uint8Array(await file.slice(at, at + n).arrayBuffer())
  const isWav = isWavBytes(await head(0, 12))
  const asIs = async (length: number | null): Promise<Clip> =>
    ({ name: file.name, wav: dataUrl(new Uint8Array(await file.arrayBuffer())), seconds: length, file })
  const fitsAsIs = isWav && !wavTooBig(file.name, file.size)
  const length = await lengthOf(file)
  if (length != null && tooLong(file.name, length)) {
    if (fitsAsIs) return asIs(length)
    const start = audioStart(await head(0, 10))
    // An estimate is no reason to refuse it: only its size is, until decoding tells its length.
    const refused = tooLong(file.name, lengthEstimated(await head(start, 64)) ? leastSeconds(file.size - start) : length)
    if (refused) throw new Error(refused)
  }
  let decoded: AudioBuffer
  try {
    decoded = await new OfflineAudioContext(1, 1, TRANSCRIBE_RATE).decodeAudioData(await file.arrayBuffer())
  } catch (e) {
    if (isWav) {
      const big = wavTooBig(file.name, file.size)
      if (big) throw new Error(big)
      return asIs(null)
    }
    throw new Error(`Couldn’t read ${file.name} as audio${e instanceof Error && e.message ? ` (${e.message})` : ''}. Try a WAV, MP3, M4A, OGG or FLAC.`)
  }
  const long = tooLong(file.name, decoded.length / decoded.sampleRate)
  if (long && fitsAsIs) return asIs(decoded.duration)
  if (long) throw new Error(long)
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i))
  return { name: file.name, wav: dataUrl(encodeWav(mixDown(channels), decoded.sampleRate)), seconds: decoded.duration, file }
}

/** Copies the text, and says so (or that it couldn't: the browser may refuse) for a moment. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState<'Copied' | 'Couldn’t copy' | null>(null)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])
  return (
    <Button size="small" disabled={!text} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied('Copied'), () => setCopied('Couldn’t copy'))}>
      {copied ?? 'Copy'}
    </Button>
  )
}

/** Speech in, text out, through Whisper (whisper.cpp, each word timed) or Qwen3-ASR (llama.cpp's mtmd, faster, text alone), or on a server. */
export function TranscribeWindow() {
  const { chosen, status, refresh } = useStudio()
  const finished = useFinished()
  const serverMode = useServerMode('transcription')
  const model = chosen('transcription')
  const timed = offersWordTimes(model, status?.models ?? [])
  const spoken = takesLanguage(model, serverMode.on != null)
  const choices = languageChoices(model)
  const cannot = cannotTranscribe(status)
  const [clip, setClip] = useState<Clip | null>(null)
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [language, setLanguage] = useState('')
  const [words, setWords] = useState(false)
  const [askedWords, setAskedWords] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const [playable, setPlayable] = useState<string | undefined>()
  useEffect(() => {
    if (!clip) return
    const url = URL.createObjectURL(clip.file)
    setPlayable(url)
    return () => URL.revokeObjectURL(url)
  }, [clip])

  useWindowProgress(busy && run?.percent != null ? { value: run.percent, max: 100, label: runPhase(run, model?.name ?? 'the model') } : null)

  const takeFile = useCallback(async (file: File | undefined) => {
    // The file dialog can still be open when a run starts: a file it gives then would leave the run under another's name.
    if (!file || busy || reading) return
    setReading(true)
    setProblem(null)
    try {
      setClip(await toClip(file))
      setRun(null)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setReading(false)
    }
  }, [busy, reading])

  const transcribe = useCallback(async () => {
    if (!model || !clip || busy) return
    setBusy(true)
    setProblem(null)
    let current = startRun(model.id)
    setRun(current)
    const controller = new AbortController()
    abort.current = controller
    setAskedWords(timed && words)
    try {
      await postStream('/api/transcribe', transcribeRequest(model, { audio: clip.wav, language, words: timed && words }, serverMode.on != null), e => {
        current = stepRun(current, e)
        setRun(current)
        if (e.event === 'status' && current.state === 'loaded') refresh()
      }, controller.signal)
      setRun(endRun(current))
      // The window shows one transcript, the last: a new one takes the place of one not yet seen, so it counts once.
      if (current.done) finished('transcript')
    } catch (e) {
      setProblem(failureWords(current, e, controller.signal.aborted, serverMode.on))
    } finally {
      setBusy(false)
      abort.current = null
      refresh()
    }
  }, [model, clip, busy, language, words, timed, refresh, finished, serverMode.on])

  const done = run?.done ?? null
  const failure = problem ?? run?.problem ?? null
  const modelName = status?.models.find(m => m.id === run?.model)?.name ?? model?.name ?? 'the model'
  const hint = modelHint(model)
  // a list's language is chosen from it, so always good: one it doesn't have (a Whisper code) shows as Automatic
  const languageGood = !spoken || choices != null || languageOk(language)
  const listed = choices?.some(c => c.code === language) ? language : 'auto'

  const wordColumns = useMemo<Column<TranscriptWord & { at: string }>[]>(() => [
    { key: 'start', header: 'Start', numeric: true, width: '6rem', render: w => clock(w.start) },
    { key: 'end', header: 'End', numeric: true, width: '6rem', render: w => clock(w.end) },
    { key: 'text', header: 'Word' },
    { key: 'probability', header: 'Sure', numeric: true, width: '5rem', render: w => w.probability == null ? '' : `${Math.round(w.probability * 100)}%` },
  ], [])

  const form = (
    <Pane label="Transcription settings" padded>
      <ModelPicker kind="transcription" disabled={busy} />
      {hint && <p className="desk-text-small desk-text-muted">{hint}</p>}
      {cannot && <p className="desk-text-small desk-text-muted">{cannot}</p>}
      <LicenseNote model={model} />
      <div className="desk-field">
        <span className="desk-label">Audio</span>
        <div
          className="studio-inspect-drop"
          data-dragging={dragging || undefined}
          role="button"
          tabIndex={0}
          aria-label={clip ? `Audio: ${clip.name}. Drop another here, or choose one` : 'Drop an audio file here, or choose one'}
          aria-disabled={busy || reading || undefined}
          onClick={() => !busy && !reading && picker.current?.click()}
          onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !busy && !reading) { e.preventDefault(); picker.current?.click() } }}
          onDragEnter={e => { e.preventDefault(); setDragging(true) }}
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); if (!busy && !reading) void takeFile(e.dataTransfer.files[0]) }}
        >
          <span>
            {reading ? 'Reading the audio…'
              : clip ? `${clip.name}${clip.seconds != null ? ` · ${clock(clip.seconds)}` : ''}`
                : 'Drop a recording here (WAV, MP3, M4A, OGG, FLAC), or click to choose one'}
          </span>
        </div>
        <input ref={picker} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.oga,.opus,.flac,.webm" hidden
          onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
        {clip && <audio className="studio-transcribe-audio" controls src={playable} preload="metadata" />}
        <span className="desk-help">Sent as a 16 kHz mono WAV, the models’ own rate. A WAV the page can’t decode, or too long for that, is sent as it is if it fits.</span>
      </div>
      {choices ? (
        <>
          <PopUpButton label="Language" size="small" value={spoken ? listed : 'auto'} onChange={setLanguage} disabled={busy || !spoken}
            options={[{ value: 'auto', label: 'Automatic' }, ...choices.map(c => ({ value: c.code, label: c.name }))]} />
          <span className="desk-help">{languageWords(model, serverMode.on != null)}</span>
        </>
      ) : (
        <TextField label="Language" placeholder="Detect" value={spoken ? language : ''} onChange={e => setLanguage(e.target.value)} disabled={busy || !spoken}
          help={!spoken ? `${model?.name ?? 'This model'} ${timesWords(model) ? 'hears English only' : 'detects the language itself'}.`
            : languageGood ? 'The language spoken, as de or en; empty to detect it.' : 'A language code, as de, en or ja.'} />
      )}
      <Checkbox checked={timed && words} onChange={setWords} disabled={busy || !timed} label="Word times"
        description={timed ? 'When each word starts and ends.' : `${model?.name ?? 'This model'} gives the text only.`} />
      <div className="studio-actions">
        <Button intent="default" disabled={!model || !clip || busy || reading || !languageGood || serverMode.unsupported} onClick={() => void transcribe()}>
          {busy ? 'Transcribing…' : 'Transcribe'}
        </Button>
        {busy && <Button intent="quiet" onClick={() => abort.current?.abort()}>{serverMode.on ? 'Stop waiting' : 'Stop'}</Button>}
      </div>
    </Pane>
  )

  return (
    <div className="studio-window">
      <StubNotice kind="transcription" />
      <ServerModeNotice feature="transcription" mode={serverMode} />
      <Split side={form} size={360} remember="fornax-studio.transcribe" label="Resize the settings">
        <div className="studio-output">
          {failure && <p className="studio-failure" role="alert">{failure}</p>}
          {busy && run ? (
            <div className="studio-working">
              <p>{runPhase(run, modelName)}</p>
              {run.percent != null && (
                <div className="studio-meter-track"><div className="studio-meter-fill" style={{ width: `${run.percent}%` }} /></div>
              )}
            </div>
          ) : done ? (
            <div className="studio-transcript">
              <Figures items={[
                ['Took', seconds(done.seconds)],
                ['Audio', seconds(done.audioSeconds)],
                ...(done.realtime != null ? [['Speed', `${done.realtime.toFixed(1)}× real time`] as const] : []),
                ...(run?.loadSeconds != null ? [['Load', seconds(run.loadSeconds)] as const] : []),
                ...(done.language ? [['Language', done.language] as const] : []),
                ...ranOnFigure(done.ranOn),
              ]} />
              <div className="studio-transcript-head">
                <span className="desk-text-small desk-text-muted">{modelName}{done.stub ? ' (stub)' : ''}</span>
                <CopyButton text={done.text} />
              </div>
              {cutShortNote(done) && <p className="studio-license desk-text-small" role="note">{cutShortNote(done)}</p>}
              <p className="studio-transcript-text">{done.text || <span className="desk-text-muted">Nothing was heard.</span>}</p>
              {noWordTimes(done, askedWords) && <p className="desk-text-small desk-text-muted" role="note">{noWordTimes(done, askedWords)}</p>}
              {done.words && done.words.length > 0 && (
                <section className="studio-inspect-table">
                  <h3>Word times <span className="desk-text-muted">({done.words.length})</span></h3>
                  <Table label="Word times" rows={done.words.map((w, i) => ({ ...w, at: String(i) }))} rowId={w => w.at}
                    columns={saysSure(done.words) ? wordColumns : wordColumns.filter(c => c.key !== 'probability')} />
                </section>
              )}
            </div>
          ) : (
            <div className="studio-hint">
              <h2>Transcribe</h2>
              <p>{serverMode.on
                ? `Speech to text on ${serverMode.on}: its transcription models hear the recording there. Drop a recording on the left.`
                : 'Speech to text in the JVM: Whisper through whisper.cpp, with each word’s times, or Qwen3-ASR through llama.cpp, faster, the text alone. Drop a recording on the left.'}</p>
            </div>
          )}
        </div>
      </Split>
    </div>
  )
}
