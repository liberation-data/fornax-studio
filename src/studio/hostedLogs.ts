import type { DeskHostLogs, DeskLogSource } from '@liberation-data/desk'
import type { LogFeed } from './logLines'

/*
 * Hosted, the Logs window shows the logs the host shares through Desk's host bridge (deskHost.logs, read with hostLogs;
 * fornax-studio#266). Worlds shares its Fornax4j server's, its Me sidecar's and its own; Studio opens on the server's,
 * the one Studio's models run on, and the person picks another from the Log menu.
 */

/** The id a host gives its Fornax4j server's log: the one Studio opens on. */
export const SERVER_LOG = 'fornax-server'

/** The log to open on: the host's Fornax4j server's when it shares one, else the first it lists. */
export const firstLog = (sources: readonly DeskLogSource[]): string | null =>
  (sources.find(s => s.id === SERVER_LOG) ?? sources[0])?.id ?? null

/**
 * One of the host's logs, as the Logs window reads its own: lines now and where earlier ones end, pages of earlier
 * ones, and live batches. Its `older` of null, none earlier, is the window's 0. The host's log has no backend to
 * report on and no file of Studio's to open.
 */
export function hostFeed(logs: DeskHostLogs, source: string): LogFeed {
  return {
    start: () => logs.start(source).then(page => page && { lines: [...page.lines], older: page.older, backend: null }),
    stop: () => logs.stop(source),
    older: before => logs.older(source, before).then(page => page && { entries: page.lines, start: page.older ?? 0 }),
    onLines: listener => logs.onLines(source, batch => listener({ lines: batch.lines, dropped: batch.dropped })),
  }
}
