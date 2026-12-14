/**
 * Draws a model's Anatomy plate as a standalone SVG, without a browser (fornax4j#901), for the docs:
 *
 *   npm run --silent anatomy-svg -- anatomy.json [--scheme light|dark] [--width 1216] > plate.svg
 *
 * The document is what GET /api/models/anatomy answers (fornax4j#899); "-" or no file reads it from standard input. The
 * SVG carries its alt text in its <desc>; --alt prints that alone, for an <img alt>.
 */
import { readFileSync } from 'node:fs'
import { altText, anatomySvg } from '../src/studio/anatomySvg'
import type { Anatomy } from '../src/studio/anatomyLayout'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}
const file = args.find((a, i) => !a.startsWith('--') && !['--scheme', '--width'].includes(args[i - 1] ?? '')) ?? '-'
const scheme = option('scheme') ?? 'light'
const width = Number(option('width') ?? 1216)
if (scheme !== 'light' && scheme !== 'dark') throw new Error(`--scheme is light or dark, not ${scheme}`)
if (!Number.isFinite(width) || width < 640) throw new Error(`--width is a number of pixels, at least 640, not ${option('width')}`)
const doc = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')) as Anatomy
process.stdout.write(args.includes('--alt') ? `${altText(doc)}\n` : anatomySvg(doc, { scheme, width }))
