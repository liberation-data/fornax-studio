import { attended, attentionOn, createDesk } from '@liberation-data/desk'
import type { DeskState } from '@liberation-data/desk'
import { dockItem, dockSeparator } from '@liberation-data/desk/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { badged, finished, NONE, seen, settle, unseenWords } from './unseen'
import type { Unseen } from './unseen'

/** A desk with these windows opened in order, the last in front. */
const deskWith = (...ids: string[]): DeskState => {
  const desk = createDesk()
  for (const id of ids) desk.open(id)
  return desk.getState()
}

describe('results not yet seen', () => {
  it('are counted per window, newest first, each once', () => {
    let u: Unseen = NONE
    u = finished(u, 'image', '/a.png', false)
    u = finished(u, 'image', '/b.png', false)
    u = finished(u, 'image', '/b.png', false)
    u = finished(u, 'song', '/a.wav', false)
    expect(u).toEqual({ image: ['/b.png', '/a.png'], song: ['/a.wav'] })
  })
  it('are counted on the window that made them, a second of a kind apart from the first', () => {
    expect(finished(finished(NONE, 'image', '/a.png', false), 'image#2', '/b.png', false)).toEqual({ image: ['/a.png'], 'image#2': ['/b.png'] })
  })
  it('take no badge when the window was looked at as it finished', () => {
    expect(finished(NONE, 'image', '/a.png', true)).toBe(NONE)
  })
  describe('as Desk judges looked at, the way Studio asks it', () => {
    afterEach(() => vi.unstubAllGlobals())
    const desk = createDesk()
    desk.open('song')
    desk.open('image')
    const page = (hidden: boolean, focused: boolean) => vi.stubGlobal('document', { hidden, hasFocus: () => focused })
    const done = (window: string) => finished(NONE, window, '/a.png', attended(attentionOn(desk, window)))
    it('take none in the window in front of a page looked at, and one behind it', () => {
      page(false, true)
      expect(done('image')).toBe(NONE)
      expect(done('song')).toEqual({ song: ['/a.png'] })
    })
    it('take one in front while Studio is behind another app, or its tab hidden', () => {
      page(false, false)
      expect(done('image')).toEqual({ image: ['/a.png'] })
      page(true, true)
      expect(done('image')).toEqual({ image: ['/a.png'] })
    })
  })
})

describe('settling the counts', () => {
  const unseen: Unseen = { image: ['/b.png', '/a.png'], song: ['/a.wav'] }

  it('clears a window’s once it is looked at, and no other’s', () => {
    expect(seen(unseen, 'image')).toEqual({ song: ['/a.wav'] })
    expect(seen(unseen, 'chat')).toBe(unseen)
  })
  it('drops a closed window’s, which went with it', () => {
    expect(settle(unseen, deskWith('song', 'chat'))).toEqual({ song: ['/a.wav'] })
  })
  it('is the same object when nothing changed, so an effect can set it', () => {
    expect(settle(unseen, deskWith('image', 'song', 'chat'))).toBe(unseen)
    expect(settle(NONE, deskWith('image'))).toBe(NONE)
  })
  it('keeps each window of a kind apart: one closed, or looked at, leaves the other’s', () => {
    const both: Unseen = { image: ['/a.png'], 'image#2': ['/b.png'] }
    expect(settle(both, deskWith('image#2'))).toEqual({ 'image#2': ['/b.png'] })
    expect(seen(both, 'image#2')).toEqual({ image: ['/a.png'] })
  })
  it('counts a result again once it was seen and a new one finishes', () => {
    const looked = seen(finished(NONE, 'transcribe', 'transcript', false), 'transcribe')
    expect(looked).toEqual({})
    expect(finished(looked, 'transcribe', 'transcript', false)).toEqual({ transcribe: ['transcript'] })
  })
})

describe('the words for a count', () => {
  it('are the window’s own, one and many', () => {
    expect(unseenWords('image', 1)).toBe('1 new image')
    expect(unseenWords('image', 2)).toBe('2 new images')
    expect(unseenWords('sound', 3)).toBe('3 new tracks')
    expect(unseenWords('video', 1)).toBe('1 new clip')
    expect(unseenWords('video#2', 2)).toBe('2 new clips')
    expect(unseenWords('transcribe', 1)).toBe('1 new transcript')
    expect(unseenWords('elsewhere', 2)).toBe('2 new results')
  })

  it('fall back to results for a kind named like an inherited property (fornax-studio#85)', () => {
    for (const kind of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(unseenWords(kind, 2), kind).toBe('2 new results')
  })
})

describe('the dock', () => {
  const dock = [
    dockItem({ id: 'image', label: 'Image', icon: null }),
    dockItem({ id: 'song', label: 'Song', icon: null }),
    dockSeparator('system'),
    dockItem({ id: 'about', label: 'About', icon: null }),
  ]
  it('puts the count on an item, and says it in the item’s name', () => {
    const [image, song, separator, about] = badged(dock, { image: ['/b.png', '/a.png'] })
    expect(image).toMatchObject({ badge: 2, label: 'Image, 2 new images' })
    expect(song).toBe(dock[1])
    expect(separator).toBe(dock[2])
    expect(about).toBe(dock[3])
  })
  it('sums the counts of each window of a kind', () => {
    expect(badged(dock, { image: ['/a.png'], 'image#2': ['/b.png', '/c.png'] })[0]).toMatchObject({ badge: 3, label: 'Image, 3 new images' })
  })
  it('is as it was with nothing unseen', () => {
    expect(badged(dock, NONE)).toEqual(dock)
  })
})
