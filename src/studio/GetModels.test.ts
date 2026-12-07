import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TOKEN_REFUSED } from './downloads'
import { SetFailureWords } from './GetModels'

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
