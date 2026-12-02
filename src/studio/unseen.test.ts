import { createDesk } from '@liberation-data/desk'
import type { DeskState } from '@liberation-data/desk'
import { dockItem, dockSeparator } from '@liberation-data/desk/react'
import { describe, expect, it } from 'vitest'
import { badged, finished, inView, NONE, pageAttended, settle, unseenWords } from './unseen'
import type { Unseen } from './unseen'

/** A desk with these windows opened in order, the last in front. */
const deskWith = (...ids: string[]): DeskState => {
  const desk = createDesk()
  for (const id of ids) desk.open(id)
  return desk.getState()
}
const minimised = (state: DeskState, id: string): DeskState => ({ ...state, minimized: [id] })

describe('results not yet seen', () => {
  it('are counted per window, newest first, each once', () => {
    let u: Unseen = NONE
    u = finished(u, 'image', '/a.png', false)
    u = finished(u, 'image', '/b.png', false)
    u = finished(u, 'image', '/b.png', false)
    u = finished(u, 'song', '/a.wav', false)
    expect(u).toEqual({ image: ['/b.png', '/a.png'], song: ['/a.wav'] })
  })
  it('are counted on the window’s kind, whichever of its windows made them', () => {
    expect(finished(NONE, 'image#2', '/a.png', false)).toEqual({ image: ['/a.png'] })
  })
  it('take no badge when the window was in view as it finished', () => {
    const desk = deskWith('song', 'image')
    expect(inView(desk, 'image', true)).toBe(true)
    expect(finished(NONE, 'image', '/a.png', inView(desk, 'image', true))).toBe(NONE)
  })
  it('take one when the window is behind another, minimised, or the page is hidden', () => {
    const desk = deskWith('image', 'song')
    expect(inView(desk, 'image', true)).toBe(false)
    expect(inView(minimised(deskWith('image'), 'image'), 'image', true)).toBe(false)
    expect(inView(deskWith('image'), 'image', false)).toBe(false)
  })
  it('take one when the page shows but the app is behind another', () => {
    expect(pageAttended({ hidden: false, hasFocus: () => true })).toBe(true)
    expect(pageAttended({ hidden: false, hasFocus: () => false })).toBe(false)
    expect(pageAttended({ hidden: true, hasFocus: () => true })).toBe(false)
  })
})

describe('settling the counts', () => {
  const unseen: Unseen = { image: ['/b.png', '/a.png'], song: ['/a.wav'] }

  it('clears a window’s once it is focused on a page that is showing', () => {
    expect(settle(unseen, deskWith('song', 'image'), true)).toEqual({ song: ['/a.wav'] })
  })
  it('keeps them while the window is behind another, minimised, or the page is hidden', () => {
    expect(settle(unseen, deskWith('image', 'song'), true)).toEqual({ image: ['/b.png', '/a.png'] })
    const both = deskWith('song', 'image')
    expect(settle(unseen, minimised(both, 'image'), true)).toEqual({ image: ['/b.png', '/a.png'] })
    expect(settle(unseen, both, false)).toBe(unseen)
  })
  it('drops a closed window’s, which went with it', () => {
    expect(settle(unseen, deskWith('song', 'chat'), true)).toEqual({ song: ['/a.wav'] })
    expect(settle(unseen, deskWith('song', 'chat'), false)).toEqual({ song: ['/a.wav'] })
  })
  it('is the same object when nothing changed, so an effect can set it', () => {
    expect(settle(unseen, deskWith('image', 'song', 'chat'), true)).toBe(unseen)
    expect(settle(NONE, deskWith('image'), true)).toBe(NONE)
  })
  it('counts a result again once it was seen and a new one finishes', () => {
    const seen = settle(finished(NONE, 'transcribe', 'transcript', false), deskWith('transcribe'), true)
    expect(seen).toEqual({})
    expect(finished(seen, 'transcribe', 'transcript', false)).toEqual({ transcribe: ['transcript'] })
  })
})

describe('the words for a count', () => {
  it('are the window’s own, one and many', () => {
    expect(unseenWords('image', 1)).toBe('1 new image')
    expect(unseenWords('image', 2)).toBe('2 new images')
    expect(unseenWords('song', 3)).toBe('3 new songs')
    expect(unseenWords('video', 1)).toBe('1 new clip')
    expect(unseenWords('video#2', 2)).toBe('2 new clips')
    expect(unseenWords('transcribe', 1)).toBe('1 new transcript')
    expect(unseenWords('elsewhere', 2)).toBe('2 new results')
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
  it('is as it was with nothing unseen', () => {
    expect(badged(dock, NONE)).toEqual(dock)
  })
})
