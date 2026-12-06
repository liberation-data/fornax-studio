// Puts what desk-server.cjs needs beside Next's standalone server, where a Desk host (Embabel Worlds) runs it: the entry,
// its helpers, and @liberation-data/desk/backend, which Next's file tracing leaves out because no page imports it.
// Run by `npm run build`, after Next's build.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const standalone = join('.next', 'standalone')
if (!existsSync(join(standalone, 'server.js'))) throw new Error(`${standalone}/server.js is missing: run next build first.`)

for (const file of ['desk-server.cjs', 'hosted-server.cjs', 'server-start.cjs']) cpSync(file, join(standalone, file))

// Only the backend entry (no dependencies of its own), under a package.json that exports nothing else.
const desk = join('node_modules', '@liberation-data', 'desk')
const into = join(standalone, 'node_modules', '@liberation-data', 'desk')
mkdirSync(join(into, 'dist'), { recursive: true })
cpSync(join(desk, 'dist', 'backend'), join(into, 'dist', 'backend'), { recursive: true, filter: from => !from.endsWith('.map') })
const { name, version, license } = JSON.parse(await import('node:fs').then(fs => fs.readFileSync(join(desk, 'package.json'), 'utf8')))
writeFileSync(join(into, 'package.json'), `${JSON.stringify({ name, version, license, type: 'module', exports: { './backend': './dist/backend/index.js' } }, null, 2)}\n`)
