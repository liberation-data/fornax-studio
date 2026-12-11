import { describe, expect, it } from 'vitest'
import { parseModel } from './modelReference'

const ref = (input: string) => {
  const p = parseModel(input)
  return 'ref' in p ? p.ref : null
}

describe('parseModel', () => {
  it('takes a reference as fornax pull does', () => {
    expect(ref('acme/tiny-GGUF:Q4_K_M')).toBe('acme/tiny-GGUF:Q4_K_M')
    expect(ref('  acme/tiny-GGUF  ')).toBe('acme/tiny-GGUF')
    expect(ref('acme/tiny-GGUF@0123456789abcdef0123456789abcdef01234567:Q8_0')).toBe('acme/tiny-GGUF@0123456789abcdef0123456789abcdef01234567:Q8_0')
    expect(ref('acme/tiny-GGUF@v1.2')).toBe('acme/tiny-GGUF@v1.2')
    expect(ref('acme/tiny-GGUF:sub/tiny-Q4_K_M.gguf')).toBe('acme/tiny-GGUF:sub/tiny-Q4_K_M.gguf')
    expect(ref('acme/tiny-GGUF@main:Q4_K_M')).toBe('acme/tiny-GGUF:Q4_K_M')
  })

  it('reads a huggingface.co model page as the reference it names', () => {
    expect(ref('https://huggingface.co/acme/tiny-GGUF')).toBe('acme/tiny-GGUF')
    expect(ref('https://huggingface.co/acme/tiny-GGUF/')).toBe('acme/tiny-GGUF')
    expect(ref('https://huggingface.co/acme/tiny-GGUF?library=gguf#files')).toBe('acme/tiny-GGUF')
    expect(ref('https://hf.co/acme/tiny-GGUF')).toBe('acme/tiny-GGUF')
    expect(ref('https://huggingface.co/models/acme/tiny-GGUF')).toBe('acme/tiny-GGUF')
    expect(ref('https://huggingface.co/acme/tiny-GGUF/tree/main')).toBe('acme/tiny-GGUF')
    expect(ref('https://huggingface.co/acme/tiny-GGUF/tree/0123abc')).toBe('acme/tiny-GGUF@0123abc')
    expect(ref('https://huggingface.co/acme/tiny-GGUF/blob/main/tiny-Q4_K_M.gguf')).toBe('acme/tiny-GGUF:tiny-Q4_K_M.gguf')
    expect(ref('https://huggingface.co/acme/tiny-GGUF/resolve/0123abc/sub/tiny-Q8_0.gguf?download=true')).toBe('acme/tiny-GGUF@0123abc:sub/tiny-Q8_0.gguf')
  })

  it('refuses everything else, saying what it takes', () => {
    for (const bad of [
      '', '   ', 'acme', 'acme/', '/acme/tiny', 'acme/tiny/extra', 'acme/tiny:Q4 K', 'acme/tiny:Q4:K', 'acme/tiny@a@b',
      '../etc', 'acme/..', './x', 'acme/tiny@..', 'acme/tiny:../secret.gguf', 'acme/tiny:a/../b.gguf', 'acme/ti ny', 'acme/tiny;rm',
      '/home/someone/model.gguf', 'C:\\models\\tiny.gguf', 'file:///tmp/tiny.gguf', 'ftp://huggingface.co/acme/tiny',
      'http://huggingface.co/acme/tiny', 'https://example.com/acme/tiny', 'https://huggingface.co.example.com/acme/tiny',
      'https://user:pw@huggingface.co/acme/tiny', 'https://huggingface.co:8443/acme/tiny', 'https://huggingface.co/acme',
      'https://huggingface.co/datasets/acme/tiny', 'https://huggingface.co/spaces/acme/tiny',
      'https://huggingface.co/acme/tiny/blob/main/model.safetensors', 'https://huggingface.co/acme/tiny/tree/main/sub',
      'https://huggingface.co/acme/tiny/discussions/1', 'https://huggingface.co/acme/tiny/blob/main',
      'https://huggingface.co/acme/tiny/resolve/main/..%2F..%2Fx.gguf', 'javascript:alert(1)',
      // names the Hub doesn't allow, and revisions git doesn't
      'acme/a..b', '.acme/tiny', '-acme/tiny', 'acme/tiny.', 'acme/tiny-', 'acme/a--b', `${'a'.repeat(97)}/tiny`,
      'acme/tiny@v1..2', 'acme/tiny@-x', 'acme/tiny@.x',
      // a URL is read as written, not as the URL parser resolves or drops it
      'https://huggingface.co/x/y/../../acme/tiny', 'https://huggingface.co/x/y/%2e%2e/%2E%2E/acme/tiny',
      'https://huggingface.co/acme/tiny/tree/./main', 'https://huggingface.co\\acme\\tiny', 'https://huggingface.co/acme\\tiny',
      'https://huggingface.co:443/acme/tiny', 'https://@huggingface.co/acme/tiny', 'https://huggingface.co:/acme/tiny',
    ]) {
      const p = parseModel(bad)
      expect('problem' in p, `${bad} → ${JSON.stringify(p)}`).toBe(true)
      if ('problem' in p) expect(p.problem.length).toBeGreaterThan(0)
    }
  })

  it('says why a page isn\'t a model\'s, and what a non-GGUF file is', () => {
    expect(parseModel('https://example.com/acme/tiny')).toEqual({ problem: expect.stringContaining('example.com isn\'t one') })
    expect(parseModel('https://huggingface.co/acme/tiny/blob/main/model.safetensors')).toEqual({ problem: expect.stringContaining('isn\'t a GGUF file') })
    expect(parseModel('https://huggingface.co/datasets/acme/tiny')).toEqual({ problem: expect.stringContaining('dataset') })
  })
})

describe('a short name, with a server (fornax-studio#156)', () => {
  it('goes through as it is for the backend to resolve, only where short names are taken', () => {
    expect(parseModel(' bge-m3 ', true)).toEqual({ ref: 'bge-m3' })
    expect(parseModel('qwen3-embedding-0.6b', true)).toEqual({ ref: 'qwen3-embedding-0.6b' })
    expect(parseModel('qwen3-reranker-0.6b', true), 'a reranker by its short name (#215)').toEqual({ ref: 'qwen3-reranker-0.6b' })
    expect(parseModel('bge-m3')).toEqual({ problem: expect.stringContaining('Hugging Face reference') })
  })
  it('still reads a reference strictly, and asks for a short name too where one is taken', () => {
    expect(parseModel('acme/tiny-GGUF:Q4_K_M', true)).toEqual({ ref: 'acme/tiny-GGUF:Q4_K_M' })
    expect(parseModel('../etc', true)).toEqual({ problem: expect.stringContaining('short name, such as bge-m3') })
    expect(parseModel('bge m3', true)).toEqual({ problem: expect.stringContaining('short name, such as bge-m3') })
    expect(parseModel('bge m3')).toEqual({ problem: expect.not.stringContaining('short name') })
    expect(parseModel('', true)).toEqual({ problem: expect.stringContaining('short name, such as bge-m3') })
  })
})
