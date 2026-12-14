import { RadioGroup } from '@liberation-data/desk/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { WALL_CHOICES } from './Colours'
import { WALLS } from './theme'

describe('Settings\' Background (#286)', () => {
  it('names each wall a glow, as a radio option with a thumbnail of its own picture (#286, desk#263)', () => {
    expect(WALL_CHOICES.map(c => c.value)).toEqual([...WALLS])
    expect(WALL_CHOICES.map(c => c.label)).toEqual(['Ember glow', 'Clay glow'])
    const html = renderToStaticMarkup(createElement(RadioGroup, { label: 'Background', value: 'embers', onChange: () => {}, options: WALL_CHOICES }))
    for (const wall of WALLS) expect(html).toContain(`src="/walls/${wall}.webp"`)
    // Decorative: the name says which wall it is, so the picture says nothing to a screen reader.
    expect(html.match(/<img [^>]*alt=""/g)).toHaveLength(WALLS.length)
    expect(html.match(/class="desk-radio-picture" aria-hidden="true"/g)).toHaveLength(WALLS.length)
  })
})
