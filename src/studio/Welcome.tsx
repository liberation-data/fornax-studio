import { Button } from '@liberation-data/desk/react'
import type { HostWelcome } from '@liberation-data/desk'
import { STUDIO_NAME } from './aboutText'

/** What the host gives for its welcome (`useHostWelcome()`), or null when it says none or Studio is not hosted. */
export type GivenWelcome = { readonly welcome: HostWelcome; readonly run: () => void } | null

/** Studio's own words for an empty desk, hosted or not. */
export const defaultWelcome = (hosted: boolean): string => hosted
  ? 'Open-weight models as plain Java calls, on this machine’s Fornax4j server. Try a chat model, an image model, a vision model or a speech-to-text model.'
  : 'Open-weight models as plain Java calls, on your GPU, in one JVM. Try a chat model, an image model, a song or music model, a video model, a vision model or a speech-to-text model from your Hugging Face cache.'

/**
 * An empty desk's heading and words (fornax-studio#194). Under a host that says a welcome, the host's: it knows how
 * Studio is used inside it, which Studio cannot. Drawn as plain text, its line breaks kept, under Studio's name when
 * it gives no title. Its one action is a link that opens as any link, or a button whose command goes back to the host.
 * Studio's own words when the host says none, and standalone.
 */
export function WelcomeText({ hosted, given }: { hosted: boolean; given: GivenWelcome }) {
  if (!given) return <><h2>{STUDIO_NAME}</h2><p>{defaultWelcome(hosted)}</p></>
  const { welcome, run } = given
  return (
    <>
      <h2>{welcome.title ?? STUDIO_NAME}</h2>
      <p className="studio-host-welcome">{welcome.body}</p>
      {welcome.action && <WelcomeAction action={welcome.action} run={run} />}
    </>
  )
}

/** The host welcome's one action: a link, or a command sent back to the host. */
export function WelcomeAction({ action, run }: { action: NonNullable<HostWelcome['action']>; run: () => void }) {
  return 'href' in action
    ? <p><a href={action.href} target="_blank" rel="noreferrer">{action.label}</a></p>
    : <Button onClick={run}>{action.label}</Button>
}
