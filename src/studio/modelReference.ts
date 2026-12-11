/**
 * What "Add any model…" takes: a Hugging Face reference, as `fornax pull` does (`org/name[:TAG]`, `org/name@revision[:TAG]`),
 * or a huggingface.co model URL, read as the reference it names. Nothing else: no other site, no path, no file URL that
 * isn't a GGUF. The backend parses the reference again, and its grammar is the wider one, so this is the strict half.
 * With a Fornax4j server, a bare name too (`bge-m3`, `qwen3-reranker-0.6b`): the backend looks up the server's embedding models
 * and rerankers by their short names, answering with the reference each is pinned to (fornax-studio#156, #215).
 */

/**
 * A repo's owner or name, as the Hub allows them: letters, digits, `_`, `.` and `-`, starting and ending with neither `.`
 * nor `-`, with no `..` or `--`, at most 96 long. Never `.` or `..`, which would be a path's.
 */
const NAME = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,94}[A-Za-z0-9_])?$/
/** A branch, tag or commit: a commit's hex, or a branch's name without a slash. */
const REVISION = /^[A-Za-z0-9_.-]+$/
/** A quantisation (`Q4_K_M`) or a GGUF file's path in the repo. */
const TAG = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/
const HOSTS = new Set(['huggingface.co', 'www.huggingface.co', 'hf.co'])

export type ParsedModel = { readonly ref: string } | { readonly problem: string }

const EXAMPLE = 'org/name:Q4_K_M'
const ASK = `Paste a Hugging Face reference (${EXAMPLE}, or org/name@commit:Q4_K_M) or the model's huggingface.co page.`
const ASK_SHORT = `${ASK.slice(0, -1)}, or an embedding model's or reranker's short name, such as bge-m3.`

const named = (s: string) => NAME.test(s) && !s.includes('..') && !s.includes('--')

function ref(repo: string, revision: string | null, tag: string | null): ParsedModel {
  const [owner, name, ...more] = repo.split('/')
  if (more.length > 0 || !owner || !name || !named(owner) || !named(name)) return { problem: ASK }
  if (revision != null && (!REVISION.test(revision) || revision.includes('..') || /^[.-]|\.$/.test(revision))) return { problem: `${revision} isn't a revision: a commit, a branch or a tag.` }
  if (tag != null && (!TAG.test(tag) || tag.split('/').some(p => /^\.+$/.test(p)))) return { problem: `${tag} isn't a quantisation or a file in the repo.` }
  return { ref: `${owner}/${name}${revision && revision !== 'main' ? `@${revision}` : ''}${tag ? `:${tag}` : ''}` }
}

/**
 * The reference typed or pasted, or what is wrong with it, in words to show. Empty input asks for one. `shortNames` lets a
 * bare name through as it is, for the backend to resolve or refuse.
 */
export function parseModel(input: string, shortNames = false): ParsedModel {
  const s = input.trim()
  if (!s) return { problem: shortNames ? ASK_SHORT : ASK }
  if (shortNames && named(s)) return { ref: s }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return fromUrl(s)
  const m = /^([^@:\s]+)(?:@([^@:\s]+))?(?::([^@:\s]+))?$/.exec(s)
  const parsed = m?.[1] ? ref(m[1], m[2] ?? null, m[3] ?? null) : { problem: ASK }
  return shortNames && 'problem' in parsed && parsed.problem === ASK ? { problem: ASK_SHORT } : parsed
}

/**
 * A huggingface.co model page as the reference it names: the repo (`/org/name`), at a revision (`/tree/REV`), or one of
 * its GGUF files (`/blob/REV/file.gguf`, `/resolve/REV/file.gguf`). A dataset's or a Space's page, another site, a URL
 * with a user name, or a file that isn't a GGUF is refused.
 */
function fromUrl(s: string): ParsedModel {
  // Read as written, not as a browser would resolve it: a `.` or `..` step (plain or %-encoded) or a backslash is a path's
  // trick, and a port or a user name in the address is refused even where the URL parser would drop it (`:443`).
  if (/[\\]|\/(?:\.|%2e){1,2}(?=[/?#]|$)/i.test(s) || /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*[@:]/i.test(s))
    return { problem: ASK }
  let url: URL
  try { url = new URL(s) } catch { return { problem: ASK } }
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port || url.username || url.password)
    return { problem: `Only a model's page on https://huggingface.co is read: ${url.host || s} isn't one.` }
  const parts = url.pathname.split('/').filter(Boolean).map(p => {
    try { return decodeURIComponent(p) } catch { return '\u0000' }
  })
  if (parts[0] === 'models') parts.shift()
  if (parts[0] === 'datasets' || parts[0] === 'spaces') return { problem: 'That is a dataset\'s or a Space\'s page, not a model\'s.' }
  const [owner, name, kind, revision, ...file] = parts
  if (!owner || !name) return { problem: ASK }
  const repo = `${owner}/${name}`
  if (kind === undefined) return ref(repo, null, null)
  if (kind === 'tree' && revision && file.length === 0) return ref(repo, revision, null)
  if ((kind === 'blob' || kind === 'resolve') && revision && file.length > 0) {
    const path = file.join('/')
    if (!/\.gguf$/i.test(path)) return { problem: `${path} isn't a GGUF file: Studio runs GGUF models.` }
    return ref(repo, revision, path)
  }
  return { problem: 'That page is part of a model\'s, not the model: paste its main page, a revision\'s, or a GGUF file\'s.' }
}
