import type { Anatomy, AnatomyPart } from './anatomyLayout'

/** Documents as fornax4j#899 gives them, for tests and screenshots: a fine-tune of LTX-2.5, and Qwen3 4B in one GGUF. */
const GB = 1e9
const ltxPart = (id: string, role: string, label: string, about: string, file: string, sizeBytes: number, precision: string, extra: Partial<AnatomyPart> = {}): AnatomyPart => ({
  id, role, label, about, file, repo: 'Lightricks/LTX-2.5', revision: null, from: 'base', onDisk: 'yes', precision, sizeBytes, memoryBytes: null, facts: {}, ...extra,
})

export const LTX_TUNE: Anatomy = {
  id: 'ltx-2.5-distilled+someone/ltx-2.5-tune:q8_0',
  name: 'LTX-2.5 22B distilled, someone/ltx-2.5-tune Q8_0',
  kind: 'video', form: 'set', engine: 'stable-diffusion.cpp',
  base: { set: 'ltx-2.5-distilled', repo: 'Lightricks/LTX-2.5' },
  loaded: { state: 'loaded', memoryBytes: 41.2 * GB, device: 'Vulkan0' },
  inputs: [{ id: 'prompt', label: 'Prompt' }],
  outputs: [{ id: 'frames', label: 'Frames' }, { id: 'soundtrack', label: 'Soundtrack' }],
  parts: [
    ltxPart('llm', 'text-encoder', 'Text encoder', 'Reads your prompt into what the diffusion model follows',
      'text_encoders/gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors', 13.0 * GB, 'int8',
      { facts: { architecture: 'gemma4', parameters: 12.2e9, layers: 48, width: 3840 } }),
    ltxPart('diffusion_model', 'diffusion', 'Diffusion model', 'Draws the video and its sound from noise, step by step',
      'split/diffusion_models/ltx-2.5-22b-distilled-tune-Q8_0.gguf', 23.4 * GB, 'Q8_0',
      { repo: 'someone/ltx-2.5-tune', from: 'fine-tune', facts: { architecture: 'ltxv', parameters: 22.0e9, layers: 48 } }),
    ltxPart('upscaler', 'upscaler', 'Upscaler', 'Doubles the draft’s size before it is finished',
      'latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors', 1.0 * GB, 'bf16'),
    ltxPart('vae', 'video-vae', 'Video VAE', 'Turns latents into frames you can see', 'vae/ltx-2.5-video-vae-conv-bf16.safetensors', 0.8 * GB, 'bf16'),
    ltxPart('audio_vae', 'audio-vae', 'Audio VAE', 'Turns audio latents into sound', 'vae/ltx-2.5-audio-vae-bf16.safetensors', 0.2 * GB, 'bf16'),
  ],
  edges: [
    { from: 'prompt', to: 'llm', label: 'tokens' }, { from: 'llm', to: 'diffusion_model', label: 'conditioning' },
    { from: 'diffusion_model', to: 'upscaler', label: 'latents' }, { from: 'upscaler', to: 'vae', label: 'latents ×2' },
    { from: 'vae', to: 'frames' }, { from: 'diffusion_model', to: 'audio_vae', label: 'audio latents' }, { from: 'audio_vae', to: 'soundtrack' },
  ],
}

export const QWEN: Anatomy = {
  id: 'chat:Qwen/Qwen3-4B-GGUF/Qwen3-4B-Q4_K_M.gguf', name: 'Qwen3 4B', kind: 'chat', form: 'single', engine: 'llama.cpp', base: null,
  loaded: { state: 'unloaded', memoryBytes: null, device: null },
  inputs: [{ id: 'prompt', label: 'Prompt' }],
  outputs: [{ id: 'text', label: 'Text' }],
  parts: [{
    id: 'model', role: 'model', label: 'Language model', about: 'Predicts the next word, one token at a time',
    file: 'Qwen3-4B-Q4_K_M.gguf', repo: 'Qwen/Qwen3-4B-GGUF', revision: null, from: null, onDisk: 'yes', precision: 'Q4_K_M', sizeBytes: 2.5 * GB, memoryBytes: null,
    facts: { architecture: 'qwen3', layers: 36, width: 2560, parameters: 4.02e9, contextLength: 32768, quantization: 'Q4_K_M', tokenizer: 'gpt2', vocabSize: 151936 },
  }],
  edges: [{ from: 'prompt', to: 'model', label: 'tokens' }, { from: 'model', to: 'text', label: 'tokens' }],
}

/** The catalogue set itself, as a plain set's anatomy: no base, no origins. */
export const LTX_SET: Anatomy = {
  ...LTX_TUNE,
  id: 'ltx-2.5-distilled', name: 'LTX-2.5 22B distilled', base: null,
  parts: LTX_TUNE.parts.map(p => p.id === 'diffusion_model'
    ? { ...p, repo: 'Lightricks/LTX-2.5', from: null, file: 'diffusion_models/ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors', precision: 'int8', sizeBytes: 23.1 * GB, facts: { parameters: 22.0e9 } }
    : { ...p, from: null }),
}

const TUNE = 'someone/ltx-2.5-tune'
const choice = (file: string, variant: string, precision: string, sizeBytes: number, fits = true, why: string | null = null) =>
  ({ repo: TUNE, file, variant, precision, sizeBytes, fits, why })

/** A plan for a fine-tune of the set: the repo has a diffusion model in three precisions (one that doesn't fit) and a video VAE. */
export const LTX_PLAN: Anatomy = {
  ...LTX_TUNE,
  loaded: { state: 'unloaded', memoryBytes: null, device: null },
  reference: 'ltx-2.5-distilled+someone/ltx-2.5-tune@3f9c2e1:q8_0', keep: [], license: 'LTX-2 Community License', gated: false,
  parts: LTX_TUNE.parts.map(p => {
    if (p.id === 'diffusion_model') {
      return { ...p, onDisk: 'no' as const, chosen: p.file, choices: [
        choice('split/diffusion_models/ltx-2.5-22b-distilled-tune-Q8_0.gguf', 'q8_0', 'Q8_0', 23.4 * GB),
        choice('split/diffusion_models/ltx-2.5-22b-distilled-tune-Q4_K_M.gguf', 'q4_k_m', 'Q4_K_M', 13.1 * GB),
        choice('split/diffusion_models/ltx-2.5-22b-distilled-tune-fp8.safetensors', 'fp8', 'fp8', 22.2 * GB, false, 'Made for LTX-2, not LTX-2.5: its blocks have other shapes'),
      ] }
    }
    if (p.id === 'vae') {
      const file = 'split/vae/ltx-2.5-tune-video-vae-bf16.safetensors'
      return { ...p, repo: TUNE, from: 'fine-tune' as const, onDisk: 'no' as const, file, chosen: file, choices: [choice(file, 'q8_0', 'bf16', 0.8 * GB)] }
    }
    return { ...p, choices: [], chosen: null }
  }),
}
