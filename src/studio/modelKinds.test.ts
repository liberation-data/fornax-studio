import { describe, expect, it } from 'vitest'
import { ALL, NONE_CALL_TOOLS, NONE_OF_KIND, UNKNOWN_KIND, emptyIn, inSegment, segmentAccessibleLabel, segmentIn, segmentLabel, segmentOnTyping, segmentsShown } from './modelKinds'
import { NONE_HERE } from './modelSearch'

/** Models of these kinds, as the segments sort them. */
const of = (kinds: readonly string[]) => kinds.map(kind => ({ kind }))

describe('inSegment', () => {
  it('holds every kind in All', () => {
    for (const kind of ['chat', 'vision', 'image', 'video', 'song', 'speech', 'stems', 'transcription', 'embedding', 'rerank']) expect(inSegment(ALL, { kind: kind })).toBe(true)
  })

  it('holds chat models in Chat alone', () => {
    expect(inSegment('chat', { kind: 'chat' })).toBe(true)
    expect(inSegment('chat', { kind: 'vision' })).toBe(false)
  })

  it('holds songs, speech, stems and transcription in Audio, and nothing else', () => {
    expect(['song', 'speech', 'stems', 'transcription'].every(k => inSegment('audio', { kind: k }))).toBe(true)
    expect(['chat', 'image', 'video', 'vision', 'embedding', 'rerank'].some(k => inSegment('audio', { kind: k }))).toBe(false)
  })

  it('holds each other kind in its own segment alone', () => {
    expect(inSegment('vision', { kind: 'vision' })).toBe(true)
    expect(inSegment('image', { kind: 'image' })).toBe(true)
    expect(inSegment('video', { kind: 'video' })).toBe(true)
    expect(inSegment('embedding', { kind: 'embedding' })).toBe(true)
    expect(inSegment('rerank', { kind: 'rerank' })).toBe(true)
    expect(inSegment('image', { kind: 'video' })).toBe(false)
    expect(inSegment('embedding', { kind: 'rerank' })).toBe(false)
  })

  it('holds a model of unknown kind (one added by reference) in All and Chat, and in no other segment', () => {
    expect(inSegment(ALL, { kind: UNKNOWN_KIND })).toBe(true)
    expect(inSegment('chat', { kind: UNKNOWN_KIND })).toBe(true)
    expect((['vision', 'image', 'video', 'audio', 'embedding', 'rerank'] as const).some(s => inSegment(s, { kind: UNKNOWN_KIND }))).toBe(false)
  })

  it('never holds a server-only kind (speech, stems, rerank) in Chat', () => {
    expect(['speech', 'stems', 'rerank'].some(k => inSegment('chat', { kind: k }))).toBe(false)
  })
})

describe('segmentsShown', () => {
  it('is All, then each kind there is a model of, in the row\'s order, with no counts while nothing is typed', () => {
    expect(segmentsShown(of(['image', 'song', 'chat', 'image']), null)).toEqual([
      { value: 'all', label: 'All', count: null },
      { value: 'chat', label: 'Chat', count: null },
      { value: 'image', label: 'Image', count: null },
      { value: 'audio', label: 'Audio', count: null },
    ])
  })

  it('hides a kind with no models, and is All alone with none', () => {
    expect(segmentsShown(of(['embedding']), null).map(s => s.value)).toEqual(['all', 'embedding'])
    expect(segmentsShown(of([]), null).map(s => s.value)).toEqual(['all'])
  })

  it('shows a server\'s stems model under Audio and its reranker under Rerank, after Embedding, and neither under Chat', () => {
    expect(segmentsShown(of(['rerank', 'stems', 'embedding']), null).map(s => s.label)).toEqual(['All', 'Audio', 'Embedding', 'Rerank'])
  })

  it('counts the matches in each segment, searching every kind, and keeps a segment none of them are in', () => {
    const shown = segmentsShown(of(['chat', 'chat', 'image', 'transcription']), of(['chat', 'transcription']))
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 2], ['chat', 1], ['image', 0], ['audio', 1]])
  })

  it('shows Chat for a model of unknown kind alone, and counts one in All and Chat', () => {
    expect(segmentsShown(of(['image', UNKNOWN_KIND]), null).map(s => s.value)).toEqual(['all', 'chat', 'image'])
    const shown = segmentsShown(of(['chat', 'image', UNKNOWN_KIND]), of(['chat', UNKNOWN_KIND]))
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
    const shown = segmentsShown(of(['chat']), null)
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
    expect(emptyIn(0, 0, 'Nothing yet.', 'image')).toBe('Nothing yet.')
    expect(emptyIn(3, 0, 'Nothing yet.', 'image')).toBe(NONE_OF_KIND)
    expect(emptyIn(3, 2, 'Nothing yet.', 'image')).toBe(NONE_HERE)
  })

  it('says none call tools under Tools, which is not a kind', () => {
    expect(emptyIn(3, 0, 'Nothing yet.', 'tools')).toBe(NONE_CALL_TOOLS)
    expect(emptyIn(0, 0, 'Nothing yet.', 'tools')).toBe('Nothing yet.')
    expect(emptyIn(3, 2, 'Nothing yet.', 'tools')).toBe(NONE_HERE)
  })
})

describe('the Tools segment (fornax-studio#138)', () => {
  const caller = { kind: 'chat', capabilities: ['chat', 'tools', 'thinking'] }
  const seer = { kind: 'vision', capabilities: ['chat', 'vision', 'tools'] }
  const plain = { kind: 'chat', capabilities: ['chat'] }

  it('holds the models whose capabilities include tools, of any kind, and no others', () => {
    expect(inSegment('tools', caller)).toBe(true)
    expect(inSegment('tools', seer)).toBe(true)
    expect(inSegment('tools', plain)).toBe(false)
    expect(inSegment('tools', { kind: 'chat' })).toBe(false)
    expect(inSegment('tools', { kind: UNKNOWN_KIND })).toBe(false)
  })

  it('leaves a tool-calling model in its own kind\'s segment too', () => {
    expect(inSegment('chat', caller)).toBe(true)
    expect(inSegment('vision', seer)).toBe(true)
  })

  it('is on the row after Chat when a model calls tools, counting them while searching, and absent when none does', () => {
    expect(segmentsShown([caller, seer, plain], null).map(s => s.value)).toEqual(['all', 'chat', 'tools', 'vision'])
    expect(segmentsShown([caller, seer, plain], [seer, plain]).map(s => [s.value, s.count])).toEqual([['all', 2], ['chat', 1], ['tools', 1], ['vision', 1]])
    expect(segmentsShown([plain, { kind: 'image' }], null).map(s => s.value)).toEqual(['all', 'chat', 'image'])
  })
})
