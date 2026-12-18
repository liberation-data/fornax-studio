/**
 * The Song window became Sound (fornax-studio#310). What this browser kept for the Song window carries over to Sound
 * once, so it opens where it was and its settings pane keeps its width:
 *
 * - its place, in Desk's layouts (`desk.layouts.fornax-studio`, or `desk.<scope>.layouts.fornax-studio`), kept by
 *   window type;
 * - its settings pane's width, in Desk's split widths (`desk.split.fornax-studio.song`, or under a scope).
 *
 * The model chosen for songs needs nothing: it is kept by the model's kind, which is still `song`.
 * What Sound already has wins, so this never undoes a change made since. Storage that can't be read is left alone.
 */
export function carryOverSong(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'> | null): void {
  if (!storage) return
  let keys: string[]
  try {
    keys = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key !== null) keys.push(key)
    }
  } catch {
    return
  }
  // Each key on its own: one that can't be carried over (not JSON, full storage) leaves the others to carry over.
  for (const key of keys) {
    try {
      if (/^desk\.(?:[^.]+\.)?layouts\.fornax-studio$/.test(key)) {
        const layouts: unknown = JSON.parse(storage.getItem(key) ?? '{}')
        if (!layouts || typeof layouts !== 'object' || Array.isArray(layouts) || !('song' in layouts)) continue
        const { song, ...rest } = layouts as Record<string, unknown>
        storage.setItem(key, JSON.stringify('sound' in rest ? rest : { ...rest, sound: song }))
      } else if (/^desk\.(?:[^.]+\.)?split\.fornax-studio\.song$/.test(key)) {
        const sound = key.slice(0, -'song'.length) + 'sound'
        const width = storage.getItem(key)
        if (storage.getItem(sound) === null && width !== null) storage.setItem(sound, width)
        storage.removeItem(key)
      }
    } catch {
      // A layout that isn't JSON, private windows, full storage: Sound opens as a new window would.
    }
  }
}
