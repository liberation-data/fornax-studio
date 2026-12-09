import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TOKEN_REFUSED } from './downloads'
import { SetFailureWords, SetKind } from './GetModels'

const TERMS = 'https://huggingface.co/acme/x'
const draw = (reason: string) => renderToStaticMarkup(createElement(SetFailureWords, { failure: { id: 'x', reason, message: `${reason} said`, termsUrl: TERMS } }))

describe('a set\'s failure in its row', () => {
  it('links the terms of a gated repo the Hub refused', () => {
    expect(draw('ACCESS_DENIED')).toContain(`href="${TERMS}"`)
  })
  it('links no terms beside a refused token, even when its failure carries a termsUrl', () => {
    const html = draw(TOKEN_REFUSED)
    expect(html).toContain(`${TOKEN_REFUSED} said`)
    expect(html).not.toContain(TERMS)
  })
})

describe('a set\'s kind in its row', () => {
  it('says a kind Studio has no window for is for the server\'s other apps (fornax-studio#147)', () => {
    const kind = (k: 'speech' | 'embedding' | 'image') => renderToStaticMarkup(createElement(SetKind, { kind: k }))
    expect(kind('speech')).toBe('<div class="studio-model-name"><span>Speech</span><span class="desk-text-caption desk-text-muted">For its other apps</span></div>')
    // an embedding set (fornax-studio#105), offered only with a server: Worlds and other apps embed with it
    expect(kind('embedding')).toBe('<div class="studio-model-name"><span>Embedding</span><span class="desk-text-caption desk-text-muted">For its other apps</span></div>')
    expect(kind('image')).toBe('Image')
  })
})
