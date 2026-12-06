// Makes public/dock/<id>.png, the dock pictures a Desk host draws for Studio (a host takes no SVG): each item's glyph from
// src/studio/dockIcons.ts, white on Studio's ember, on a rounded tile. Run it after changing a glyph:
//   node scripts/dock-images.ts
// It needs rsvg-convert (librsvg2-tools on Fedora, librsvg2-bin on Ubuntu). A test checks every glyph has its picture.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOCK_ICONS } from '../src/studio/dockIcons.ts'

const SIZE = 128
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'dock')
mkdirSync(out, { recursive: true })

for (const [id, path] of Object.entries(DOCK_ICONS)) {
  // The glyph's 24 units fill 72 of the tile's 128, centred, with its stroke as Studio's own dock draws it.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9601f"/><stop offset="1" stop-color="#a63d0c"/></linearGradient></defs>
  <rect width="${SIZE}" height="${SIZE}" rx="28" fill="url(#g)"/>
  <g transform="translate(28 28) scale(3)" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></g>
</svg>`
  execFileSync('rsvg-convert', ['--format', 'png', '--output', join(out, `${id}.png`)], { input: svg })
  console.log(`dock/${id}.png`)
}
