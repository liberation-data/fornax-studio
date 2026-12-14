# Anatomy and fine-tune plan fixtures (fornax4j#899)

The real response bodies of two Studio server routes, from the code on branch `anatomy-899` (PR liberation-data/fornax4j#903, head `308d0ec4`):

- `GET /api/models/anatomy?id=…`
- `POST /api/models/finetune/plan`

To get them, a throwaway JUnit class started the real `StudioServer` in-process, the same way `AnatomyTest` does, and called it over HTTP on 127.0.0.1. Each body was saved as returned. The only change since is pretty-printing (2-space indent, key order kept). The engines are stubs, so nothing is loaded and every `loaded` is `{"state": "unloaded", "memoryBytes": null, "device": null}`.

There are two sources:

- **Real cache.** A server read a real Hugging Face cache, mounted read-only. Its Hub endpoint was an empty local fake, and the fake was asked 0 times. Repo names, revisions, sizes and header facts are real. Every catalogue set happened to be fully downloaded on that machine, so all of these say `onDisk: "yes"`.
- **Synthetic.** A temporary cache held tiny files with real headers, and the Hub was a `FakeHub` on localhost, as in `AnatomyTest` and `FineTunesTest`. The repos are `acme/…`, and the LTX-2.5 base files are the tests' tiny ones, so sizes and parameter counts are tiny. Nothing contacted huggingface.co.

## GET /api/models/anatomy: every catalogue set (real cache)

There is one file per set in `ModelCatalog.all()`: `anatomy-set-<set>.json`. Most were asked for by the plain alias. Four use the id Studio itself uses, taken from `GET /api/models`, and the document's `id` echoes it:

- `anatomy-set-ltx-2.5-distilled.json`: id `video:ltx-2.5-distilled`
- `anatomy-set-flux2-klein.json`: id `image:flux2-klein`
- `anatomy-set-qwen3-vl-4b.json`: id `vision:qwen3-vl-4b`
- `anatomy-single-studio-chat-id.json`: id `chat:TheBloke/TinyLlama-1.1B-Chat-v1.0-GGUF/tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf`, a cached GGUF by Studio's chat id

By shape:

- **`form: single`, one `model` part.** These are the llama.cpp chat, embedding and rerank sets (qwen3-0.6b, qwen3-4b, gpt-oss-20b/120b, qwen3-coder-30b, hy-mt3-1.8b/7b, deepseek-r1-8b/14b/32b, all-minilm-l6-v2, bge-small-en-v1.5, nomic-embed-text-v1.5, qwen3-embedding-0.6b, bge-m3, qwen3-reranker-0.6b), and the whisper.cpp ones (whisper-large-v3-turbo, whisper-base.en, silero-vad).
- **Vision, speech and transcription sets: a model plus a projector (`mmproj`).** These are qwen3-vl-4b, paddleocr-vl, glm-ocr, lightonocr-2-1b, medgemma-4b, ocria-1, qwen3.5-4b/9b, gemma4-e4b/26b, qwen3.8-27b, inkling-2-mini, kokoro, zonos3-mini, voxcpm2, lfm3-audio, lfm3-audio-asr, qwen3-asr-0.6b/1.7b.
- **Image sets (diffusion, image VAE, text encoder).** These are flux2-klein, flux3-klein, qwen-image, qwen-image-edit, z-image-turbo, ernie-image-turbo.
- **Song sets.** These are ace-step-turbo, ace-step, ace-step-xl-turbo, ace-step-xl and yue2.
- **Video sets: 5 parts.** These are ltx-2.5-distilled and ltx-2.5-dev (diffusion, text encoder, video VAE, audio VAE, upscaler).
- **Supporting files (`of` set, no edges).** These are:
  - `anatomy-set-sam2.1-tiny.json` and `anatomy-set-sam2.1-small.json`: `encoder data` and `decoder data`, role `data`.
  - `anatomy-set-grounding-dino-tiny.json`: `tokenizer`, role `config`, `of: model`.
  - `anatomy-set-florence-2-base.json`: `tokenizer`, `preprocessor` and `generation`, role `config`.

The one optional group is FLUX 3 Klein's `pup`, and the route does not show it. `flux3-klein` lists only its 3 core parts. Asking for `flux3-klein+pup` is a 400, because the id is read as a fine-tune reference: see `error-400-optional-group-flux3-klein+pup.json`.

## GET /api/models/anatomy: single GGUFs and not-on-disk cases

| File | Source | Case |
|---|---|---|
| `anatomy-single-split-gguf.json` | synthetic | `acme/Split-GGUF:Q4_K_M`, a GGUF split across 3 files (`-0000N-of-00003`). Part `gguf` (role `model`) has the whole model's `parameters`. The 2 later files are `data` parts `of: "gguf"` with no `parameters`. The edges reach only `gguf`. No split GGUF was in the real cache. |
| `anatomy-single-gguf-with-tokenizer-beside.json` | synthetic | `acme/Tokenized-GGUF:Q8_0`, a GGUF repo with `tokenizer.json` and `tokenizer_config.json` beside it in the snapshot. The route lists **only** the GGUF: a by-reference single never includes repo files beside it. The `tokenizer` fact comes from the GGUF header. No such repo was in the real cache. |
| `anatomy-single-no-variant-word.json` | real | `PaddlePaddle/PaddleOCR-VL-1.6-GGUF`, no tag. The only model file is `PaddleOCR-VL-1.6-GGUF.gguf`, which has no quant word in its name, so `precision` comes from the header alone. The mmproj beside it is not listed for a by-reference id. Compare `anatomy-set-paddleocr-vl.json`, the catalogue set with its projector. |
| `anatomy-single-by-reference-q4_k_m.json` | real | `unsloth/Qwen3-4B-Instruct-2507-GGUF:Q4_K_M`, an ordinary by-reference single GGUF with full header facts. |
| `anatomy-single-studio-chat-id.json` | real | A cached GGUF by Studio's `chat:org/repo/file` id. |
| `anatomy-synthetic-set-partly-here-ltx-2.5-dev.json` | synthetic | `ltx-2.5-dev` with its transformer missing. `diffusion_model` is `onDisk: "no"`, with a name-only `precision`, null `sizeBytes` and empty `facts`; the other parts are `"yes"`. |
| `anatomy-synthetic-set-not-downloaded-qwen3-4b.json` | synthetic | `chat:qwen3-4b` in a cache that lacks it. Its one part is `onDisk: "no"`. |
| `error-404-unknown-id.json` | real | 404 for `nonesuch`. |
| `error-404-finetune-not-pulled.json` | real | 404 for `ltx-2.5-distilled+acme/Tune:q8_0`: a GET never plans, it finds only a fine-tune that has been pulled. |
| `error-400-malformed-reference.json` | real | 400 for `a/b/c:d`. |
| `error-400-optional-group-flux3-klein+pup.json` | real | 400 for `flux3-klein+pup` (see above). |

## POST /api/models/finetune/plan (all synthetic, FakeHub)

The base is `ltx-2.5-distilled`, with the tests' tiny headers on disk. `acme/Tune` has:

- `split/diffusion_models/tune-Q4_K_M.gguf` and `tune-Q8_0.gguf`
- `split/text_encoders/tune-encoder-fp8.safetensors`
- `split/vae/tune-video-vae.safetensors` (no variant word in its name)

Its model card says `license: other`, `license_name: ltx-2-community-license`. `acme/Bad` has one diffusion GGUF of the wrong shape. Every plan returned HTTP 200, the FakeHub saw only header reads, and nothing was downloaded.

| File | Request body | Result |
|---|---|---|
| `plan-refused-several-variants.json` | `{"base": "video:ltx-2.5-distilled", "repo": "acme/Tune"}` | `refusal.reason: SEVERAL_VARIANTS`. `diffusion_model` has `chosen: null` and `file: null`, with choices `q4_k_m` and `q8_0`. `reference` and `keep` are null. |
| `plan-settled-by-variant-q8_0.json` | `{"base": "ltx-2.5-distilled", "repo": "acme/Tune", "variant": "q8_0"}` | Settled. The diffusion model is Q8_0 and the text encoder fp8. The VAE takes its only file, which has no variant. `reference` is `ltx-2.5-distilled+acme/Tune@<commit>:q8_0` and `keep` is `[]`. |
| `plan-settled-by-keep-diffusion_model.json` | `{"base": "ltx-2.5-distilled", "repo": "acme/Tune", "keep": ["diffusion_model"]}` | Settled with no variant: keeping the ambiguous part from the base removes the ambiguity. `diffusion_model` is `from: base`, `chosen: null`, and still lists its 2 choices. `reference` has no `:variant`. |
| `plan-settled-by-variant-and-keep-llm.json` | `{"base": "video:ltx-2.5-distilled", "repo": "acme/Tune", "variant": "Q8_0", "keep": ["llm"]}` | Settled with both. `llm` is `from: base`, `chosen: null`, and keeps its 1 choice. `keep` is `["llm"]`. |
| `plan-refused-misfit.json` | `{"base": "ltx-2.5-distilled", "repo": "acme/Bad"}` | `refusal.reason: MISFIT`. The choice has `fits: false` and `why: "blocks.0.w.weight is [8, 5] in it, and [8, 4] in the base"`. `license` is null because `acme/Bad` has no card. |
| `plan-refused-no-variant.json` | `{"base": "ltx-2.5-distilled", "repo": "acme/Tune", "variant": "bf16"}` | `refusal.reason: NO_VARIANT` (an extra case). |

The `revision` and `@<commit>` values in these files are the FakeHub's synthetic commit for each repo.
