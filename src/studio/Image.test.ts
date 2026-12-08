import { describe, expect, it } from 'vitest'
import { stoppedImage } from './Image'

describe('stoppedImage (fornax-studio#143)', () => {
  it('says a server finishes the image anyway when the page stops waiting, and what stopping does here', () => {
    expect(stoppedImage('http://127.0.0.1:54154')).toBe("Stopped waiting. http://127.0.0.1:54154 finishes the image anyway, and it isn't shown here.")
    expect(stoppedImage(null)).toBe('Stopped. The backend cancels the image at its next step.')
  })
})
