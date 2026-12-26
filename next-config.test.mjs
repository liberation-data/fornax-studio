import { describe, expect, it } from 'vitest'
import config from './next.config.ts'

describe('the studio\'s server', () => {
  it('says nosniff on every reply: pages, files and /api (#352)', async () => {
    expect(await config.headers()).toEqual([{ source: '/:path*', headers: [{ key: 'X-Content-Type-Options', value: 'nosniff' }] }])
  })
})
