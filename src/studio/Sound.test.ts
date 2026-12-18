import { describe, expect, it } from 'vitest'
import { INSTRUMENTAL, MODES, isYue2, musicRefusal, songRequest, stoppedSong } from './Sound'
import { licenseName } from './parts'

const form = { caption: ' country rock ', lyrics: '[Verse]\nla', duration: 30, bpm: 96, keyscale: ' ', steps: 8, seed: '' }

describe('songRequest', () => {
  it('sends ACE-Step the tempo, key and steps', () => {
    expect(songRequest('song:acestep-turbo', form, 'acestep.cpp')).toEqual({
      model: 'song:acestep-turbo', caption: 'country rock', lyrics: '[Verse]\nla', duration: 30, seed: -1, bpm: 96, keyscale: 'C major', steps: 8,
    })
  })

  it('sends YuE2 its style, lyrics, length and seed alone', () => {
    expect(isYue2('yue2.cpp')).toBe(true)
    expect(songRequest('song:yue2-3b', { ...form, seed: '42' }, 'yue2.cpp')).toEqual({
      model: 'song:yue2-3b', caption: 'country rock', lyrics: '[Verse]\nla', duration: 30, seed: 42,
    })
  })

  it('names a license by what comes before its words', () => {
    expect(licenseName('CC BY-NC 4.0: no commercial use of the weights or of what they make')).toBe('CC BY-NC 4.0')
    expect(licenseName('MIT')).toBe('MIT')
  })
})

describe('stoppedSong (fornax-studio#143)', () => {
  it('says a server finishes the song anyway when the page stops waiting, and what stopping does here', () => {
    expect(stoppedSong('http://127.0.0.1:54154')).toBe("Stopped waiting. http://127.0.0.1:54154 finishes the song anyway, and it isn't shown here.")
    expect(stoppedSong(null)).toContain('The backend finishes the song anyway')
  })
})

describe('the Sound window\'s modes (fornax-studio#310)', () => {
  it('offers Song then Music; stems and effects wait until Studio runs them', () => {
    expect(MODES.map(m => m.label)).toEqual(['Song', 'Music'])
  })

  it('asks ACE-Step for music with no voice by its instrumental lyrics', () => {
    expect(songRequest('song:acestep-turbo', { ...form, lyrics: INSTRUMENTAL }, 'acestep.cpp').lyrics).toBe('[Instrumental]')
  })

  it('refuses YuE2 for music, saying what to choose instead', () => {
    expect(musicRefusal({ name: 'YuE2 3B', engine: 'yue2.cpp' })).toBe('YuE2 3B only makes songs with lyrics. For music, choose an ACE-Step model.')
    expect(musicRefusal({ name: 'ACE-Step 1.5 turbo', engine: 'acestep.cpp' })).toBeNull()
    expect(musicRefusal(undefined)).toBeNull()
  })
})
