import type { CachedFile, ModelFilesListing, PartialFile } from './api'
import { bytes } from './format'

/**
 * The Models window's files view (#203): every model file in this computer's Hugging Face cache with its size and status,
 * as the backend lists them (fornax4j#749). A file is ready, unreadable (its GGUF header can't be read, so nothing loads
 * it), partial (a download stopped part way, to resume or delete) or downloading. Partial and unreadable files are listed
 * here only, never as models.
 */
export type FileStatus = 'ready' | 'unreadable' | 'partial' | 'downloading'

export interface FileRow {
  /** Unique in the list: a partial's etag, else its repo and path. */
  readonly key: string
  readonly repo: string
  readonly file: string
  readonly status: FileStatus
  /** Its size on disk; for a partial, what has arrived. */
  readonly bytes: number
  /** A partial's whole size (-1 when not known), else its size. */
  readonly size: number
  /** Why an unreadable file can't be read. */
  readonly reason: string | null
  /** The partial download, for Resume and Delete. */
  readonly partial: PartialFile | null
}

const partialRow = (p: PartialFile): FileRow => ({
  key: `partial:${p.repo}:${p.etag}`, repo: p.repo, file: p.file, status: p.downloading ? 'downloading' : 'partial',
  bytes: p.bytesSoFar, size: p.size, reason: null, partial: p,
})

const fileRow = (f: CachedFile): FileRow => ({
  key: `file:${f.repo}/${f.file}`, repo: f.repo, file: f.file, status: f.state, bytes: f.size, size: f.size,
  reason: f.state === 'unreadable' ? f.reason : null, partial: null,
})

/** The rows to list, by repo and then path, a file's partial download beside it; none with a server. */
export function fileRows(listing: ModelFilesListing | null): FileRow[] {
  if (!listing || listing.onServer) return []
  const rows = [...listing.files.map(fileRow), ...listing.partials.map(partialRow)]
  return rows.sort((a, b) => a.repo.localeCompare(b.repo, undefined, { sensitivity: 'base' })
    || a.file.localeCompare(b.file) || a.key.localeCompare(b.key))
}

/** The status as the list says it: ready plainly, the others in brackets, as #203 decided. */
export function statusWords(row: FileRow): string {
  switch (row.status) {
    case 'ready': return 'ready'
    case 'unreadable': return '[unreadable]'
    case 'partial': return '[partial]'
    case 'downloading': return '[downloading]'
  }
}

/** Its size: a partial's as what has arrived of the whole. */
export function fileSizeWords(row: FileRow): string {
  if (row.partial === null) return bytes(row.bytes)
  return row.size > 0 ? `${bytes(row.bytes)} of ${bytes(row.size)}` : bytes(row.bytes)
}

/** What the person may do with a row: Resume a stopped download; Delete anything but one downloading now. */
export function rowActions(row: FileRow): { resume: boolean; delete: boolean } {
  return { resume: row.status === 'partial', delete: row.status !== 'downloading' }
}

/** What a delete asks the backend to remove: a partial download by its etag, else the file by its path. */
export const deleteTarget = (row: FileRow): { repo: string; file: string } | { repo: string; etag: string } =>
  row.partial ? { repo: row.repo, etag: row.partial.etag } : { repo: row.repo, file: row.file }

/** The question asked before a delete: deleting is never undone, and a model's file has to be downloaded again. */
export function deleteAsk(row: FileRow): { title: string; message: string; confirmLabel: string; cancelLabel: string } {
  const name = row.file.slice(row.file.lastIndexOf('/') + 1)
  const message = row.partial
    ? `This deletes the ${bytes(row.bytes)} downloaded so far of ${row.file} from ${row.repo}. Getting it again starts from the beginning.`
    : row.status === 'unreadable'
      ? `This deletes ${row.file} from ${row.repo} (${bytes(row.bytes)}). Its GGUF header can't be read, so no model loads from it.`
      : `This deletes ${row.file} from ${row.repo} (${bytes(row.bytes)}). A model that uses it won't load until it is downloaded again.`
  return { title: `Delete ${name}?`, message, confirmLabel: 'Delete', cancelLabel: 'Keep' }
}

/** What a finished delete says. */
export const freedWords = (row: FileRow, freed: number): string =>
  freed > 0 ? `Deleted ${row.file}, freeing ${bytes(freed)}.` : `Deleted ${row.file}. Its data stays: another file uses it.`
