import { describe, expect, it } from 'vitest'
import { carryOverSong } from './soundRename'

/** A Storage over a Map, as the browser's localStorage behaves. */
function storage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries))
  return {
    map,
    get length() { return map.size },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}

const floating = { mode: 'floating', frame: { x: 10, y: 20, width: 800, height: 600 } }

describe('carryOverSong (fornax-studio#310)', () => {
  it('moves the Song window\'s place and its settings pane\'s width to Sound', () => {
    const s = storage({
      'desk.layouts.fornax-studio': JSON.stringify({ song: floating, chat: { mode: 'filled' } }),
      'desk.split.fornax-studio.song': '420',
      'desk.split.fornax-studio.image': '340',
    })
    carryOverSong(s)
    expect(JSON.parse(s.map.get('desk.layouts.fornax-studio')!)).toEqual({ sound: floating, chat: { mode: 'filled' } })
    expect(s.map.get('desk.split.fornax-studio.sound')).toBe('420')
    expect(s.map.has('desk.split.fornax-studio.song')).toBe(false)
    expect(s.map.get('desk.split.fornax-studio.image')).toBe('340')
  })

  it('does the same under a desk\'s storage scope', () => {
    const s = storage({ 'desk.hosted.layouts.fornax-studio': JSON.stringify({ song: floating }), 'desk.hosted.split.fornax-studio.song': '400' })
    carryOverSong(s)
    expect(JSON.parse(s.map.get('desk.hosted.layouts.fornax-studio')!)).toEqual({ sound: floating })
    expect(s.map.get('desk.hosted.split.fornax-studio.sound')).toBe('400')
  })

  it('never undoes what Sound has since, and runs once in effect', () => {
    const s = storage({
      'desk.layouts.fornax-studio': JSON.stringify({ song: floating, sound: { mode: 'filled' } }),
      'desk.split.fornax-studio.song': '420',
      'desk.split.fornax-studio.sound': '380',
    })
    carryOverSong(s)
    carryOverSong(s)
    expect(JSON.parse(s.map.get('desk.layouts.fornax-studio')!)).toEqual({ sound: { mode: 'filled' } })
    expect(s.map.get('desk.split.fornax-studio.sound')).toBe('380')
    expect(s.map.has('desk.split.fornax-studio.song')).toBe(false)
  })

  it('leaves anything else, and storage it can\'t read, alone', () => {
    const s = storage({ 'desk.layouts.fornax-studio': 'not json', 'desk.layouts.other-app': JSON.stringify({ song: floating }) })
    expect(() => carryOverSong(s)).not.toThrow()
    expect(s.map.get('desk.layouts.fornax-studio')).toBe('not json')
    expect(JSON.parse(s.map.get('desk.layouts.other-app')!)).toEqual({ song: floating })
    expect(() => carryOverSong(null)).not.toThrow()
  })

  it('still carries the pane\'s width over when the kept layouts can\'t be read', () => {
    const s = storage({ 'desk.layouts.fornax-studio': 'not json', 'desk.split.fornax-studio.song': '420' })
    carryOverSong(s)
    expect(s.map.get('desk.split.fornax-studio.sound')).toBe('420')
    expect(s.map.has('desk.split.fornax-studio.song')).toBe(false)
  })
})
