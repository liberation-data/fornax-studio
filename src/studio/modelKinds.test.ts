import { describe, expect, it } from 'vitest'
import { ALL, NONE_OF_KIND, UNKNOWN_KIND, emptyIn, inSegment, segmentAccessibleLabel, segmentIn, segmentLabel, segmentOnTyping, segmentsShown } from './modelKinds'
import { NONE_HERE } from './modelSearch'

describe('inSegment', () => {
  it('holds every kind in All', () => {
    for (const kind of ['chat', 'vision', 'image', 'video', 'song', 'speech', 'stems', 'transcription', 'embedding', 'rerank']) expect(inSegment(ALL, kind)).toBe(true)
  })

  it('holds chat models in Chat alone', () => {
    expect(inSegment('chat', 'chat')).toBe(true)
    expect(inSegment('chat', 'vision')).toBe(false)
  })

  it('holds songs, speech, stems and transcription in Audio, and nothing else', () => {
    expect(['song', 'speech', 'stems', 'transcription'].every(k => inSegment('audio', k))).toBe(true)
    expect(['chat', 'image', 'video', 'vision', 'embedding', 'rerank'].some(k => inSegment('audio', k))).toBe(false)
  })

  it('holds each other kind in its own segment alone', () => {
    expect(inSegment('vision', 'vision')).toBe(true)
    expect(inSegment('image', 'image')).toBe(true)
    expect(inSegment('video', 'video')).toBe(true)
    expect(inSegment('embedding', 'embedding')).toBe(true)
    expect(inSegment('rerank', 'rerank')).toBe(true)
    expect(inSegment('image', 'video')).toBe(false)
    expect(inSegment('embedding', 'rerank')).toBe(false)
  })

  it('holds a model of unknown kind (one added by reference) in All and Chat, and in no other segment', () => {
    expect(inSegment(ALL, UNKNOWN_KIND)).toBe(true)
    expect(inSegment('chat', UNKNOWN_KIND)).toBe(true)
    expect((['vision', 'image', 'video', 'audio', 'embedding', 'rerank'] as const).some(s => inSegment(s, UNKNOWN_KIND))).toBe(false)
  })

  it('never holds a server-only kind (speech, stems, rerank) in Chat', () => {
    expect(['speech', 'stems', 'rerank'].some(k => inSegment('chat', k))).toBe(false)
  })
})

describe('segmentsShown', () => {
  it('is All, then each kind there is a model of, in the row\'s order, with no counts while nothing is typed', () => {
    expect(segmentsShown(['image', 'song', 'chat', 'image'], null)).toEqual([
      { value: 'all', label: 'All', count: null },
      { value: 'chat', label: 'Chat', count: null },
      { value: 'image', label: 'Image', count: null },
      { value: 'audio', label: 'Audio', count: null },
    ])
  })

  it('hides a kind with no models, and is All alone with none', () => {
    expect(segmentsShown(['embedding'], null).map(s => s.value)).toEqual(['all', 'embedding'])
    expect(segmentsShown([], null).map(s => s.value)).toEqual(['all'])
  })

  it('shows a server\'s stems model under Audio and its reranker under Rerank, after Embedding, and neither under Chat', () => {
    expect(segmentsShown(['rerank', 'stems', 'embedding'], null).map(s => s.label)).toEqual(['All', 'Audio', 'Embedding', 'Rerank'])
  })

  it('counts the matches in each segment, searching every kind, and keeps a segment none of them are in', () => {
    const shown = segmentsShown(['chat', 'chat', 'image', 'transcription'], ['chat', 'transcription'])
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 2], ['chat', 1], ['image', 0], ['audio', 1]])
  })

  it('shows Chat for a model of unknown kind alone, and counts one in All and Chat', () => {
    expect(segmentsShown(['image', UNKNOWN_KIND], null).map(s => s.value)).toEqual(['all', 'chat', 'image'])
    const shown = segmentsShown(['chat', 'image', UNKNOWN_KIND], ['chat', UNKNOWN_KIND])
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 2], ['chat', 2], ['image', 0]])
  })
})

describe('segmentLabel', () => {
  it('is the name alone, with its count while searching', () => {
    expect(segmentLabel({ value: 'chat', label: 'Chat', count: null })).toBe('Chat')
    expect(segmentLabel({ value: 'chat', label: 'Chat', count: 10 })).toBe('Chat (10)')
    expect(segmentLabel({ value: 'image', label: 'Image', count: 0 })).toBe('Image (0)')
  })
})

describe('segmentAccessibleLabel', () => {
  it('says the name first, then its count in words while searching', () => {
    expect(segmentAccessibleLabel({ value: 'chat', label: 'Chat', count: null })).toBe('Chat')
    expect(segmentAccessibleLabel({ value: 'chat', label: 'Chat', count: 6 })).toBe('Chat, 6 matches')
    expect(segmentAccessibleLabel({ value: 'image', label: 'Image', count: 1 })).toBe('Image, 1 match')
    expect(segmentAccessibleLabel({ value: 'audio', label: 'Audio', count: 0 })).toBe('Audio, 0 matches')
  })
})

describe('segmentIn', () => {
  it('is the one chosen while the row has it, else All', () => {
    const shown = segmentsShown(['chat'], null)
    expect(segmentIn('chat', shown)).toBe('chat')
    expect(segmentIn('video', shown)).toBe(ALL)
  })
})

describe('segmentOnTyping', () => {
  it('goes to All as a search starts, so it searches every kind', () => {
    expect(segmentOnTyping('', 'q', 'image')).toBe(ALL)
    expect(segmentOnTyping('  ', 'qw', 'image')).toBe(ALL)
  })

  it('keeps the segment chosen as the search goes on, and as it is cleared', () => {
    expect(segmentOnTyping('q', 'qw', 'image')).toBe('image')
    expect(segmentOnTyping('qw', '', 'image')).toBe('image')
    expect(segmentOnTyping('', ' ', 'image')).toBe('image')
  })
})

describe('emptyIn', () => {
  it('says the list\'s own words with no rows, that none are of the kind, or that the search left none', () => {
    expect(emptyIn(0, 0, 'Nothing yet.')).toBe('Nothing yet.')
    expect(emptyIn(3, 0, 'Nothing yet.')).toBe(NONE_OF_KIND)
    expect(emptyIn(3, 2, 'Nothing yet.')).toBe(NONE_HERE)
  })
})
