# Fornax4j Studio

Try models with Fornax: chat with a GGUF model and watch the tokens per second,
watch it call tools, make an image, a song or a video clip, ask a vision model about a picture, transcribe a recording,
and see what is loaded and how much memory it holds. Fornax
runs the engines (llama.cpp, stable-diffusion.cpp, acestep.cpp, yue2.cpp, whisper.cpp) inside one JVM, through Java's FFM API; Fornax4j Studio is the
desktop app around it, the sibling of [Drivine Studio](https://github.com/liberation-data/drivine-studio) and built the
same way: Next.js and Electron, on the [desk](https://www.npmjs.com/package/@liberation-data/desk).

> **Kiln Studio is now Fornax4j Studio.** It's the same app under a new name, so it installs alongside Kiln Studio rather
> than upgrading it. Uninstall Kiln Studio, then install Fornax4j Studio. Your settings (`~/.config/Kiln Studio`) and
> outputs (`~/.kiln-studio`) carry over: Fornax4j Studio keeps using them until it has its own. The command it installs is
> now `fornax`, not `kiln`. On disk it keeps the name Fornax Studio, so an update stays where it is installed: `Fornax
> Studio.app`, `/opt/Fornax Studio`, and its settings in `~/.config/Fornax Studio`.

![Fornax4j Studio's Chat window: Qwen3 0.6B answering, at 190 tokens a second](docs/screenshots/chat-light.png)

## Install on Linux

Studio doesn't update itself yet. Until it does, the same command installs it and upgrades an older install to the latest
release, and your settings (`~/.config/Fornax Studio`) carry over. `dnf` or `apt` also installs what it needs (the Vulkan loader, a
Vulkan driver, OpenMP, and the ALSA and GBM libraries a minimal system may lack).

Fedora, RHEL:

```sh
sudo dnf install https://github.com/liberation-data/fornax-studio/releases/latest/download/fornax-studio-linux-x86_64.rpm
```

dnf warns that it skips the OpenPGP check for a package given on the command line: the `.rpm` comes from this
repository's releases rather than a signed package repository.

Debian, Ubuntu:

```sh
curl -LO https://github.com/liberation-data/fornax-studio/releases/latest/download/fornax-studio-linux-amd64.deb
sudo apt install ./fornax-studio-linux-amd64.deb
```

Both are x64. For macOS (Apple silicon), the `.dmg` is on the [releases](https://github.com/liberation-data/fornax-studio/releases/latest) page.

## Windows

- **Models**: what in the Hugging Face cache Fornax can run (every GGUF chat model, and the image, song, video, vision
  and transcription presets whose files are all there), and which are loaded in Fornax's `ModelPool`. Load and unload from here. The window has two tabs (fornax-studio#213):
  **Installed** (**On server** with a server), chosen when it opens, and **Get models**, chosen instead when nothing is
  installed. Where models can't be got (hosted with no server, or a server that doesn't download on request) the window
  is the installed models alone, without the row. Each tab keeps its own chosen row, and the detail beside the list is
  the chosen tab's. Installed lists only what is there, and what is loaded or loading whatever its files, so it can be unloaded: a preset with some or none of its files is Get models' to get. Installed is a list and a detail beside it (fornax-studio#187): each model once, with every kind it does ("Chat, Vision"), a light for its state (off, amber while
  loading or, on a server, downloading, green when loaded, red when its load or its download on the server failed; the words in its tooltip and the detail), a pin after a
  pinned one's name, its kind and size. The detail is the chosen model's (the first until one is chosen): its engine,
  files (on a server, which other apps use it and the reference it is served as, where its title isn't it), licence,
  size and memory, and for each kind its state, context, Load or Unload and Pinned switch.
  Under the facts (fornax-studio#191): the summary of its Hugging Face card, fetched once and kept so it reads offline;
  how often it has been used here, when last, and its typical speed (tokens a second, time to the first token), kept
  as a small rolling summary in Studio's home; and your notes on it, saved as you leave the field. Each is the
  model's, whichever of its kinds is used. Without a server, and not hosted, the detail ends with the model's **Files**:
  every file in the cache in the repos its files come from (a README too), with its size and **Delete**, which asks
  first, with keeping the file as the default; a file a download or a loaded model holds is refused, in the backend's
  words. At the foot of Installed, **Can't be used** lists the files no model can use, each with why: an unreadable
  file (its GGUF header can't be read, so nothing loads it), and a download that stopped part way of a model
  Get models' catalogue doesn't offer (one added by reference, or of a kind no window here runs), which **Resume**
  finishes and **Delete** removes. A stopped download of a set the catalogue offers is Get models' to resume or discard. A backend older than the files view lists no files.
  With a Fornax4j server (`FORNAX_SERVER`, or the host's when Studio is hosted), the list is the server's models instead
  (its `GET /v1/models`), not this computer's cache: every model the server serves, of every kind. The window's title
  bar names the server once, by host and port (fornax-studio#236); off a desk, with no title bar, the footer does. Studio runs chat and
  vision models there, and, where the backend runs them there (its placement says `server` for the feature), the Image,
  Sound, Video and Transcribe windows too: the work runs on the server's model and the result comes back, with no steps as it
  goes (a clip does show its steps), and a run's figures say which server it ran on. A server's word times come without how sure it was of each, and where a
  model there times nothing the transcript says so; stopping only stops waiting: the server finishes the work (but stopping a clip stops it there). On a server with no
  ffmpeg, the Video window says video is off. Any window whose
  feature the backend doesn't run on the server says "Not supported in server mode yet" and runs nothing, here or there. Embedding, speech, stems and rerank models,
  which no window here runs, are there "for its other apps": Studio loads them for the server's other clients (a
  Desk host's apps). Each is listed with its state there (loaded, downloading with its progress, or a download that failed, in the server's words). Chat
  and Inspect pick from those, so a model downloaded to the server is picked and chatted with there without being on
  this computer; one still downloading, or whose download failed, is listed but can't be picked. Load, Unload, Pin and
  Unpin act on the server, hosted too: a load is strict (the server unloads nothing to make room, and says what holds
  the memory when it doesn't fit), an unload waits for the replies running on the model and unpins it, and a pinned
  model stays loaded until it is unpinned or unloaded. Unloading or unpinning a pinned model asks first, with keeping it
  as the default; Memory's **Unload All** leaves pinned models loaded. The four actions show when the server takes them (its `/health` says how it
  loads); one still downloading, or whose download failed, can't be loaded or pinned, and the detail says why. Where the
  server's `/health` says how long it keeps an unpinned model loaded unused (`idle_minutes`), the detail says so under
  a model's actions ("Unpinned, a model unloads after 15 idle minutes; pin one to keep it loaded"), as does **Load…**; a server that
  never unloads one, or doesn't say, gets no such line. A
  refusal is shown in the model's detail in the server's words, and its name in the list is marked, until the list shows the
  model as the action asked (or no longer lists it) or the next action is asked. A load, pin or unload the server is still
  doing when Studio stops waiting for it is said to be under way until it has done so, or a load stopped loading or an
  unload's model is no longer in use; Unload held back while the
  model is in use, and Pin while it loads, say why; and Refresh reads again how the server loads. A server older than those routes leaves
  the list without them, and says so. A chat or vision model's **Load…**, and turning **Pinned** on for one not loaded, ask its context size first: its
  default, 8K, 32K and 128K where its window holds them, and its window (the most it was trained for), each with the
  memory it would take and what is left of the model budget (Studio's, or the server's); a size that won't fit can't be chosen, and says why (for a pin, one over the server's pin cap too, where the server
  says it). A
  loaded or loading model's detail says its context of its window ("Context 32K of 40K"). A loaded model is pinned with the
  context it has; to load one with another, unload it first. Hosted with no Fornax4j server (the launch line's `fornax` is
  `null`), the detail has no Load either, and says the host's server is off and that it is turned on in the host. A filter row above both tabs
  narrows both lists: **All**, then a segment for each kind there is a model of (Chat; Tools, for the models of any kind
  that call tools, as the catalogue's and the server's capabilities say; Vision; Image; Video; Audio, for song, speech,
  stems and transcription models; Embedding; and Rerank), which the arrow keys, Home and End move between. A model added by reference is listed under
  the kind its lookup read from the start of its GGUF (an embedding model under Embedding), and under Chat when the lookup
  couldn't tell, as for one added before Studio kept its kind; never under Tools. Adding one under a segment of another kind
  goes to All. The search on its right, which says **Search** with a magnifier before what is typed
  (Tab or Ctrl+F, ⌘F on a Mac, reaches it, from either tab) filters by name, engine, kind, repo and licence (every word must match; Esc
  clears it): starting one searches every kind, each segment shows how many it matches, choosing one narrows the results, and the tab not chosen shows how many of its models match. In a narrow window the search takes its own row
  below the segments, which scroll sideways. Only the lists scroll (fornax-studio#206): the filter row stays
  above them and the detail beside them, scrolling on its own when it is taller than the window; in a narrow window the
  detail goes under the lists, and the two scroll together. The row lasts while the window is open. **Get models** lists the models Fornax knows by name that aren't all on
  disk, what is under way or incomplete first: downloading (its amber light pulses gently, and holds still under reduced
  motion, the words saying "Downloading 42%"; Cancel), stopped part way ("Partial, 1.20 GB of 4.50 GB"; Resume), some of
  its files there ("1 of 2 files"; Get) and failed (red, with the reason; Retry), then the rest. While downloads are
  under way the tab shows how many. Each row can be chosen: the detail beside the list gives its kind, engine, licence
  (and for a gated repo, a link to its terms), what it does, its files with their sizes where known, what the download
  takes against the free disk (asked as the row is shown, as the sheet asks), its Hugging Face card and your notes, and
  the row's own action; a partial download of it in this computer's cache can be discarded there, which asks first.
  Before each download a sheet gives its licence and its size against the free disk, and the download shows its
  rate and time left, carries on when the window closes, and resumes where it stopped. A gated repo (Gemma, LTX) needs
  its terms accepted on Hugging Face and a read token. `HF_TOKEN` or your `hf auth login` is used as it is; if the Hub
  refuses, the sheet says which token was sent, links the terms and asks for a token. The app keeps that one in the
  system's keychain and gives it to the backend, never to the page (with no keychain, or in a browser, set `HF_TOKEN`
  instead). A kept token is sent before the others, until you forget it in a gated model's sheet. A token the Hub
  refuses for a repo that isn't gated (mistyped, expired or revoked) is said as the token's fault, not as a gated repo,
  and the sheet offers to replace it, or to forget it when it is the one the app keeps. With a Fornax4j
  server (`FORNAX_SERVER`, or the host's when Studio is hosted), Get models downloads to the server's disk through its
  download route, never to this computer. It offers every set the server downloads, of every kind it runs (chat, vision,
  image, song, transcription, and speech, embedding and rerank "for its other apps", such as Qwen3-Reranker 0.6B), where here it offers only the kinds Studio
  has a window for. The list says what the server has, the progress and Cancel are the server's,
  the server checks its own free disk and uses its own Hugging Face token, and a refusal (no room, a name it hasn't, a
  model it can't run) names the server. A model the server's own Hugging Face access can't read says so plainly and
  gives the command for the server's admin to install it (`fornax pull` of the name it was asked for), with a button to
  copy it. A server that doesn't download on request (`--no-download-route`) turns Get
  models off, and the window says who manages the models. **Add any model…**, the (+) beside the window's title (fornax-studio#209; its name and tooltip say so) and
  a button where the search matches nothing, gets a GGUF model the catalogue doesn't name (it shows the Get models tab): paste a Hugging Face reference (`org/name:Q4_K_M`,
  `org/name@<commit>:Q4_K_M`) or the model's huggingface.co page, and nothing else (with a server, also one of its
  embedding models' or rerankers' short names, as `bge-m3` or `qwen3-reranker-0.6b`, looked up as the reference it is pinned to); a search that is one is looked up
  at once. The sheet first says that the model's own licence applies, that a gated repo needs its terms accepted on
  Hugging Face and a token (and whose: this computer's, and with a server its own as well), and which files come (the quantisation
  after the colon, or the repo's only GGUF model, with all of a split model's parts). Before anything downloads, the sheet shows the files and their size, the licence as the
  model's card states it (or "not stated") and a link to the card, and Download stays off until you tick "I accept
  this model's licence", which is never ticked for you. A gated repo, a repo with no GGUF, an architecture llama.cpp
  doesn't run, or too little disk is refused in words; with a server, the admin's `fornax pull` for a repo its access
  can't read is pinned to the revision shown. The model then downloads like a catalogue one (to the server,
  with one) and shows in the list as any GGUF chat model does. **Added by you** lists what you added, with each
  licence and card; Remove forgets one there and leaves its files.
- **Anatomy** (fornax-studio#290, #294): a model's detail shows a small plate of what it is made of, its parts and flows with
  each part's name (a single file's stack of layers), with an expand mark in its corner. Clicking it, or Enter or Space,
  opens the full plate in a window of its own (where the backend can't describe the model, or the read fails, a **Show
  anatomy** button opens it instead, and says why),
  drawn as a plate after Leonardo's anatomical notebooks: ink lines, light hatching, notes on thin leaders. A set (LTX-2.5,
  FLUX, Qwen-Image…) is its pipeline, its parts in the order the data flows from the prompt to the frames or the image, each
  part's note saying what it does, its file, precision, size, and for a fine-tune whether it came from the fine-tune or the
  base set; a supporting file (a tokenizer, a config) is named in its part's note. A single file is its stack of layers,
  with its architecture, layers, context and tokenizer. It is the backend's GET /api/models/anatomy (fornax4j#899), read
  again as the model loads and unloads. On a catalogue set, where Get models is on, **Use a fine-tune…** searches Hugging Face for the set's fine-tunes, each
  with its downloads, likes, licence and whether it is gated (fornax-studio#305), or takes a pasted repo, and reads the one
  chosen against the set's parts (fornax4j#890): each part's note then lists the repo's files for it, one that doesn't fit held back with why, and
  the base set's; **Pull** downloads what is chosen, once you have accepted the fine-tune's licence, and gives it a short name
  to run by (fornax4j#980): Models then lists it by that name, beside its base. The same plate is drawn
  without a browser, as a standalone SVG in light or dark, for the docs (fornax4j#901):
  `npm run --silent anatomy-svg -- anatomy.json [--scheme dark] [--width 1216] > plate.svg`, or `--alt` for its alt text.
- **Chat**: a conversation streamed token by token, with tokens per second, time to the first token and token counts.
  A conversation longer than the model's context says so, with its size; where the model takes a larger one,
  **Unload and choose a larger context…** unloads it and opens the Models window's picker on the next size up (to pin it again, where it was pinned).
  **Thinking** shows the model's reasoning (off asks it to answer without, where its chat template can). **Tools**
  offers the model a clock and a calculator through `LlamaModel.chatJson`: each call it makes is run by the backend and
  its answer handed back. A reply is drawn as GitHub-flavoured markdown (headings, emphasis, lists and task lists,
  links, quotes, tables, inline code, and fenced code with a Copy button); while it streams, an unclosed code fence or a
  table still being written shows as text until it closes. **Show as text** shows a reply as the model wrote it, and
  **Copy** copies that. Chat shows exactly what the model emits, drawn as markdown: Studio is for trying models, so it
  changes nothing in a reply (an application that puts a model to work does that in its own framework). Links open as
  written, a mail link with all it carries, and only web (http, https) and mail links are handed to the system; any
  other is shown as text. A web link to this computer (localhost, 127.0.0.1, ::1 and the like) isn't opened; the Logs
  window says so. HTML in a reply shows as text, and an image isn't fetched (its alt text and address show instead).
  Thinking stays plain text.
- **Image**: a prompt, size, steps, guidance and seed in; the image out, with the steps as they go and their timings.
  An editor (Qwen-Image-Edit) takes a reference image to edit, and FLUX.2 klein up to four to draw from: dropped on or
  chosen, the first one's shape sizing the image unless a size was typed. FLUX 3 Image Klein can rewrite the prompt
  first with its prompt upsampler ("Rewrite the prompt first"), and the image then shows the prompt it was drawn from,
  as the upsampler wrote it. The upsampler is an optional download (`fornax pull flux3-klein --with pup`, about
  10 GB), which the window offers when it isn't on disk.
- **Sound**: songs and music, in two modes chosen at the top of the window (it was the Song window: links and its kept
  place and pane width carry over).
  - **Song:** a style, lyrics, length, BPM and key in; a 48 kHz song out, played in the window, with the time it took
    and the request as the engine resolved it. Two engines: ACE-Step 1.5, and YuE2 (style, lyrics and length only; it
    also shows the ABC score it composes first). YuE2's weights are CC BY-NC 4.0, no commercial use, which the window
    says when it is chosen.
  - **Music:** a style, length, BPM and key in, music with no voice out, through ACE-Step 1.5 (asked for
    `[Instrumental]` lyrics). YuE2 only sings lyrics, so the window says to choose an ACE-Step model instead.

  Splitting a track into stems joins as a third mode once Studio's backend can run it (fornax4j#1031); sound effects
  once there's a model for them.
- **Video**: LTX-2.5 through stable-diffusion.cpp: a prompt, an optional first frame, size, frames, fps, and sound on or
  off in; an .mp4 out, played in the window. Two-stage (the default) is Fornax's VideoClip recipe: a draft, the x2 latent
  upscaler, a refine at twice the size. It's for the recommended model only; the experimental one renders in one pass. A
  clip takes its first frame's shape, unless you typed a size (Undo puts the size back), and says how much of the picture a typed size cuts off. Low
  frame rates are marked: faces and textures break up. Progress shows each stage's steps. A clip takes minutes; Stop cancels it at the
  next step. Needs `ffmpeg` (on the `PATH`, in `/opt/homebrew/bin` or `/usr/local/bin`, or `FORNAX_STUDIO_FFMPEG`) to make
  the .mp4.
- **Inspect**: an image (dropped on, chosen, or one of the samples) and a prompt in; a vision model's answer out,
  streamed with tokens per second, as free text or as JSON held to a schema (`LlamaModel.chatJson` with images, through
  llama.cpp's mtmd). Four models: Qwen3-VL 4B (the default), PaddleOCR-VL 1.6, MedGemma 1.5 4B and OCRia-1, which
  transcribes a page to markdown (leave the prompt empty for its own). A free-text answer is drawn as markdown, as Chat's is. Three presets fill the prompt and schema:
  **Read an invoice** (vendor, number, date, line items and totals, shown as JSON and as tables), **Find defects**
  (boxes as JSON, drawn over the image) and **Describe for review** (free text, with MedGemma: an aid for a clinician's
  review, not a diagnosis). PaddleOCR-VL takes task prompts (`OCR:`); given a schema, it reads the
  text and Qwen3-VL fills the schema from it. The samples are in `public/samples` (see its `NOTICE.md`): the invoice and
  the tray are drawn by `scripts/DrawSamples.java`, with made-up data; the chest X-ray is CC0, from Wikimedia Commons.
  MedGemma's weights are under Google's Health AI Developer Foundations terms, which the window says when it is chosen.
- **Transcribe**: a recording (dropped on, or chosen) in; its text out, to copy, with the time it took against the
  audio's length. The models are `fornax transcribe`'s: Whisper large-v3-turbo (the default) and base.en, through
  whisper.cpp, which can give each word's start and end and take the language spoken, or detect it (base.en hears English only); or Qwen3-ASR 0.6B
  (marked fast: about twice large-v3-turbo's speed) and 1.7B, through llama.cpp's mtmd, which detect the language
  themselves and give the text alone, so the window turns off the language and word times for them; or LFM3-Audio 2B,
  through llama.cpp too, which gives the text alone but takes the language spoken from a list of its 18 (or Automatic),
  here or on a Fornax4j server. Its weights are under the LFM Open License, which
  Get models shows before the download. Any audio the page
  can decode (WAV, MP3, M4A, OGG, FLAC) is sent as a 16 kHz mono WAV, the models' own rate; no ffmpeg is needed.
  It can be up to 52 minutes long (a request is at most 128 MB): split a longer one, unless it is a WAV that
  fits as it is (a phone call's, at 8 kHz), which is sent so. **Stop** stops at the next token or
  percent, once any audio being encoded is done. A transcript from Qwen3-ASR that may be cut short is marked.
- **Memory**: the models loaded in Fornax's `ModelPool`, the memory they hold against its budget, and the GPU's own memory
  use. Unload one (a pinned one asks first), or all that aren't in use or pinned. A Desk widget in the desk's top right corner says the same in brief, with
  the GPU engine, and opens this window; with a Fornax4j server, and hosted, it says what is loaded on the server, by
  Studio or any other client, and the memory it holds there, KV cache included (its files' size is in the tooltip; from
  a server that doesn't say, the files' size, marked "about"), or that Studio couldn't list its models. On the shared server
  (Settings → Server: Shared), its **Server** area says where the server is, with **Stop server**, which asks first
  ("Stop the shared server? Other apps using it lose their models too.", Cancel the default), then says what happened:
  stopped, not running, or couldn't, with the reason. Studio's backend stops it (fornax4j#1384), holding itself off it
  first, so nothing Studio asks starts it again; stopped, the area says so, with **Start server**, which joins it again,
  or starts it. A server that couldn't be stopped still runs, and Studio goes on using it; a backend too old to stop it
  says so. Whether the server is stopped is the backend's alone to say, in its placement, which each window reads as it
  opens and again after every change, and every few seconds while it can't be read (the backend starting, say); Stop
  and Start wait for that read, and Settings asks before a switch until it has answered. When Stop or Start ends with no
  answer Studio knows (it timed out, say), it says it couldn't tell how it ended, and the area shows what the backend then
  says; when the backend turns the call away before acting on it, it says it couldn't, with the backend's reason.
  Switching to Private leaves the server stopped; Shared again joins it, or starts it. The app keeps what is chosen and
  what was last said, and every window shows the same: while one change is made, from either window, both wait for it. It is behind the windows unless you tick it (**Status**) under **Fornax4j Studio → Widgets in front**,
  which is kept as the theme is; a small screen, where the desk shows one window at a time, goes without it. The app's title
  bar also says when the backend isn't answering.
- **Help** (the right-most menu; in a Desk host, at the foot of the Fornax4j Studio menu): the Fornax website, starring Fornax on GitHub (not in a Desk host, where Studio promotes nothing), and reporting an issue.
- **Settings** (Fornax4j Studio menu, the dock, Ctrl+, or ⌘,): Appearance. Light, dark or the system's, in Fornax's colours or neutral
  ones, and in Fornax's, behind the windows, Ember glow (the default) or Clay glow ([docs/walls.md](docs/walls.md)); each applies at
  once and is kept. Desk's standard Settings window. **Memory**: the model budget, how much memory the
  models loaded here may hold together; empty is Automatic, the machine's as Fornax works it out, with its reason. It applies when Studio next starts, and `FORNAX_STUDIO_BUDGET_GB`
  wins over it. Load and Pin point here when a size is over it. **Server**, in the desktop app: where models run, as two cards. **Shared**, which is opt-in:
  on the Fornax4j server this user's apps share on this computer, which Studio joins, or starts with its own `fornax`
  launcher where Fornax4j isn't installed, and which keeps running after Studio quits. Video runs there too, waiting its turn
  in the server's line and following each set's own recipe. Where a server can't make videos (no ffmpeg), or with an older
  backend that can't send them to a server, the Video window says so and its models are shown not available now, saying why.
  **Private**, the default: in Studio's own server, which only Studio uses, as before. A change takes effect at once: the app starts
  its backend again with the other engine and says so ("Now using the shared server", "Now using Studio's own server").
  Every window's models follow at once, with no restart.
  When a model is loaded, or work is running, where Studio is switching away from, it asks first, naming what goes ("This
  will unload Qwen3 8B", "This will stop the running video"), with Cancel the default; when it can't check what is loaded or running, it asks too, and says so; the shared server keeps its models
  for the apps that use it. It replaces Other apps' switch, keeping its choice: on is Shared, off is Private.
  `FORNAX_STUDIO_ENGINE` wins over it, as does `FORNAX_SERVER`, and Settings says so. With
  `FORNAX_STUDIO_ENGINE=server`: the address other apps on this computer use, normally `http://127.0.0.1:54154`
  (when another program has that port, the server takes a free one, and this says so), with Copy, and in the desktop app a
  Copy for the key they send as a bearer token, which goes straight to the clipboard and is never shown. Neither is shown in
  hosted Studio, where models run on the host's server or the shared one. Hosted, Settings is opened from the host's
  Settings and has one section, Appearance, which says that the host's theme applies and is changed in the host's Settings.
- **About** (Fornax4j Studio menu, and the dock): the version and Help's links, and in the desktop app what is running (the app, the
  engine, what models run on, here or on the server, the GPU the window draws with, Java, the model folder, the logs), with a button that copies it as text for a bug report, the home folder shortened
  and a path in someone's home left out. What can't be read says unknown. Desk's standard About window.
- **Logs** (in the dock, in the desktop app and, hosted, where the host shares logs): what the app, its backend and its server say, live: follow or pause, search, filter by level and
  source, wrap, copy, open the file, and earlier lines from it. Tokens are taken out before a line is kept. When the
  backend fails to start, this window opens with the reason. Hosted, it is in the dock when the host shares logs (Desk's
  `hostLogs`), and shows them: the host's Fornax4j server's first, and, when the host shares more than one, the others
  from the Log menu (Worlds shares its Fornax4j server's, Me's and its own). It has no Source filter and no file to open;
  a line's time shows `--:--:--` when the host's line has none. Hosted with none to show, it says the host doesn't share
  the server's log (fornax-studio#266).

Each window's model picker lists the models of its kind in the cache, the loaded ones first, then those loading. One not
loaded says it loads when used, and about how long its last load took. The chosen model's light is on the picker (green loaded,
amber loading), and its state is said in words beside it.

An image, track, clip or transcript that finishes while its window is behind another or minimised, or Studio is hidden or behind another app,
puts a count on that window's dock item ("Image, 2 new images" to a screen reader), until the window is in front again.
Closing the window lets its results go, and the count with them.

## The fornax command

Fornax has one download, and this is it: **Install fornax command…** (in the Fornax4j Studio menu) puts Fornax's
command-line tool, `fornax` (`fornax pull`, `list`, `chat`, `test`, `info`), on your `PATH`, as VS Code does for `code`.
It writes fornax-cli's launcher, filled in with the app's own Java, the fornax command's jars and the app's native
libraries, so nothing else needs installing:

- Linux: `~/.local/bin/fornax` (the dialog says when `~/.local/bin` isn't on your `PATH`). The `.deb` and `.rpm` also
  write `/usr/bin/fornax` for every user when they install, and remove it when they're removed.
- macOS: `/usr/local/bin/fornax`, with an administrator's password when that folder isn't yours, or `~/.local/bin/fornax`.
  The app must be in Applications: it refuses to from its disk image, or from the temporary copy macOS runs an app
  from Downloads in, since the launcher points into the app.
- Windows: not yet (there is no Windows build).

A `fornax` that Fornax4j Studio didn't write is replaced only when you say so, and **Uninstall fornax command** removes only
Fornax4j Studio's own (it marks it with a `# fornax-studio-launcher` line). Install it again after moving the app. Then try
`fornax list`. The item is disabled when the app was built from a Fornax without fornax-cli.

So that other apps' fornax-api finds Studio's server (fornax4j#1457), Studio writes the account's install record,
`~/.local/share/fornax/install.json`, at each launch, on macOS and on Linux when no package installed it, though not
from a disk image, a copy macOS translocated or an AppImage, which go away when it quits: it names the
launcher Studio renders into its settings folder (`<userData>/shared-server/fornax`), the bundled server's version,
`"installedBy": "fornax-studio"`, and `app`, the folder that launcher points into (the `.app`, or the folder the app runs
from), so a record left by an app since moved or removed is passed over. It writes one only where there is none or the
one there is its own, so an install.sh install's record stays as it is. The `.deb` and `.rpm` write the machine's record,
`/usr/share/fornax4j/install.json`, naming `/usr/bin/fornax` (`"installedBy": "dnf"` or `"apt"`), and remove it with the
app. On macOS, a fornax command of Studio's that points anywhere but this copy (it moved, or another copy was opened last) is written again at
launch when that needs no administrator; otherwise the log says to install it again from the menu.

## How it fits together

```
Electron (main.cjs)
 ├─ starts Fornax's backend:  java -jar server/fornax-studio-server.jar   (127.0.0.1:5191, FORNAX_STUDIO_PORT)
 ├─ starts the studio's Next.js server in Electron's own Node        (localhost:5190, PORT)
 └─ opens a window on it
page ──/api/*──▶ Next.js (src/app/api/[...path]) ──▶ fornax-studio-server ──FFM──▶ llama.cpp · stable-diffusion.cpp · acestep.cpp · yue2.cpp · whisper.cpp
```

The backend is `fornax-studio-server`, a module of the Fornax repository: JDK-only HTTP (`com.sun.net.httpserver`), replies
streamed as server-sent events, models kept in Fornax's `ModelPool`. The page talks only to the studio's own server, which
passes `/api/*` on as it is, so the browser app works the same from `npm start`. The backend is told the app's pid and
exits with it, so a model never stays on the GPU after the app has gone.

Listening on loopback doesn't keep out web pages in your browser, so both servers check who is calling. The studio's
server answers `/api/*` only for a loopback `Host` (not a DNS-rebound name), an `Origin` that is its own, and a
`Sec-Fetch-Site` of `same-origin` or `none`. The backend refuses any `Origin` and any non-loopback `Host`. The app also
makes a secret each launch and passes it, in the environment, to both servers as `FORNAX_STUDIO_SECRET`. The studio's
server adds it to every request it passes on, and the backend refuses a request without it. `npm run electron:dev` makes
no secret, so it works with a backend and dev server started on their own. The studio's server sends
`X-Content-Type-Options: nosniff` on every reply, hosted or not. The app's window grants Studio's own page two
permissions, the clipboard write (the Copy buttons) and full screen (the video player), and refuses every other request,
and any request from another page.

On Linux the backend's JVM reads and writes paths in the locale's character set, so it is started with a UTF-8 one: the
environment's own `LC_ALL`, `LC_CTYPE` or `LANG` (the first one set) when that names UTF-8, else `LC_CTYPE=C.UTF-8`, which
keeps the user's language and number format, though the JVM then names days and months in English (`LC_ALL=C.UTF-8` when
a non-UTF-8 `LC_ALL` is set). Without one, a data folder with a non-ASCII name, `/home/zoë/...` for example, fails at
start (`-Dsun.jnu.encoding` and `-Dfile.encoding` don't change it). Hosted, the host's `LANG`, `LC_ALL` and `LC_CTYPE` pass on to the backend.

### Theming and links

Studio's colours are `src/studio/theme.css`, loaded after Desk's tokens (which are in `:where()`, so Studio's win). It
sets Desk's accent and its words (`--desk-accent`, `--desk-on-accent`) for each palette, light and dark. Desk works the
link, focus ring and mark out from that accent, so Studio's own CSS draws with `--desk-link`, `--desk-focus-ring` and
`--desk-accent-mark`, never `--desk-accent` itself (a test holds studio.css to that). Studio's dark accents are light,
under dark words, so it fills default buttons with the accent itself (`--desk-accent-fill`). Hosted, a host's accent
comes with its own words, so Studio drops that fill and Desk's comes back, unless the host gives a fill of its own
(`wearHostTheme`, hosted.ts). `theme.test.ts` checks the contrast of every palette, wall and scheme as Desk paints them.

Every link in a window takes `className="desk-link"` (Markdown's chat links too) and is drawn in `--desk-link`; a test
fails on a bare `<a>`. The one exception is the empty desk's host welcome link, which takes the panel's ink so it reads on
any wall or wallpaper.

### Hosted in a Desk host

A Desk host runs `desk-server.cjs` with its own Node, from `.next/standalone`, and writes one line of JSON on stdin; stdin
then stays open as the lease. `desk-server.cjs` starts the backend with `FORNAX_LOCAL=off`, placed on the host's Fornax4j
server or the shared one, so it loads no native library and runs no model of its own, and serves the page behind the host's attestation
gate. Hosted, Studio sends the host's bar one menu, Fornax4j Studio: Reload the Cache, Arrange, then its Help links under a
header, since a host's bar leaves out an app's menu named like one of its own, and a host has its own Help. Its windows open from the host's dock. Hosted, Studio has every window but Memory, whose meters are this machine's, and Logs when the host shares no log: Image, Sound, Video and Transcribe make their work on the host's server or the shared one, and Video says so where that server can't make videos. Studio wears the host's theme whole, its accent included, so its badges, tints and meters take the host's colour too; its orange stays in its icon, in the glow of its own wall where the host shows no wallpaper, and when it runs on its own. Where the host's theme has a wallpaper, or the host draws one itself under every app, Studio draws no wall of its own and the host's wallpaper shows; an empty desk's words sit on Desk's on-wallpaper panel, which keeps them readable whatever the picture, as they do on Studio's own. Where the host says a welcome for Studio (Desk's `useHostWelcome`), the empty desk shows the host's words in place of Studio's: its title (or Studio's name) and its body as plain text with its line breaks, and its one action as a link or a button that sends its command back to the host; Studio's work buttons stay under it. The launch line:

| Field | |
|---|---|
| `schema` | `1` |
| `deskSession` | `{ secret, workspace: "fornax-studio", origin }`: this launch's secret, and the origin Studio listens on |
| `listen` | `{ host: "127.0.0.1", port }` |
| `fornax` | `{ origin, key }`, the host's Fornax4j server and its key; or `{ engine: "shared", serverCommand }`, the Fornax4j Server this user's apps share on this computer, which the backend joins, or starts when none runs (`FORNAX_STUDIO_ENGINE=shared`, with no `FORNAX_SERVER` or key); or `null` when it has none running: the backend then runs no model, and Models says the host's server is off. With `engine`, which must be `"shared"`, the only other field is `serverCommand`, optional: the absolute path of an existing regular file, not a symlink, with no control characters or line breaks in it and no space at either end, the host's own launcher of its `fornax`, which the backend runs to start the shared server (`FORNAX_STUDIO_SERVER_COMMAND`). Without it, only an installed Fornax4j can start that server. Any other field is refused |
| `dataDir` | an absolute path: Studio's own folder (`FORNAX_STUDIO_HOME`) |
| `java` | optional: the absolute path of the host's `java` executable (`<java home>/bin/java`, not the Java home), a Java of at least `deskHost.hostJava.feature` and with its `modules`, with no control characters or line breaks in it. The backend runs on it, as `FORNAX_STUDIO_JAVA`. Absent or `null`, it runs on Studio's `server/jre` |

`deskHost` in `package.json` tells the host what it may leave out of what it packs:

| Field | |
|---|---|
| `protocol` | `1` |
| `unhosted` | `server/native` and `server/fornax-cli`: hosted Studio never uses them |
| `hostJava.feature` | `25`: the Java feature version the backend needs |
| `hostJava.modules` | the modules `server/jre` is linked with, sorted. `scripts/build-jre.sh` fails when jdeps' list for the jars (the server's and the fornax command's) differs, printing both: update this one to match |
| `hostJava.jre` | `server/jre`, where `scripts/build-jre.sh` writes the runtime. The host leaves it out only when it gives `java`, a Java that meets `feature` and `modules` |

Each path is a plain relative path inside the resources folder: no leading `/`, no backslashes, no `.`, `..` or empty segments, and none starts with `app`.

## Running it

Needs Node 22+, Java 25, and Fornax's native libraries (`native/build.sh` in the Fornax checkout).

```sh
npm install
npm run server:build   # builds fornax-studio-server in FORNAX_HOME (default ../fornax) into server/, with the native libraries
                       # and, when that Fornax has fornax-cli, the fornax command (server/fornax-cli)
npm run server:jre     # optional: a Java runtime for the app of its own, in server/jre (what a release ships)
npm run electron       # builds the page, then starts the app (and with it, the backend)
```

In development, each part on its own:

```sh
npm run server         # the backend on 5191
npm run dev            # the page on http://localhost:5190, with hot reload
npm run electron:dev   # the app on the dev server (uses the backend already running)
```

Settings, from the environment:

| Variable | |
|---|---|
| `HF_HUB_CACHE` / `HF_HOME` | where the models are (default `~/.cache/huggingface/hub`) |
| `HF_TOKEN` | a Hugging Face token for gated repos (one kept in the app is sent before it) |
| `FORNAX_STUDIO_STUB` | kinds of work answered by a stub that loads nothing, as `image,song,video` (or `chat`, `vision`, `transcription`): for trying the app without the GPU |
| `FORNAX_STUDIO_FFMPEG` | the ffmpeg that makes a video's .mp4 (else the `PATH`'s) |
| `GGML_VK_MAX_NODES_PER_SUBMIT` | Vulkan only: 8 unless set, so an LTX decode stays under amdgpu's compute timeout |
| `FORNAX_STUDIO_BUDGET_GB` | the pool's memory budget; wins over the one saved in Settings → Memory (else that, else the machine's) |
| `FORNAX_STUDIO_IDLE_MINUTES` | unload a model idle this long (15) |
| `FORNAX_STUDIO_HOME` | where images, songs and videos are kept (`~/.fornax-studio`, in `outputs/`) |
| `FORNAX_HOME`, `FORNAX_NATIVE`, `FORNAX_BACKEND` | for `npm run server:build`: the Fornax checkout, and which native libraries to ship |
| `FORNAX_VERSION` | for `npm run server:build`: the version to build Fornax as (default its own, a `-SNAPSHOT`) |
| `FORNAX_CLI_HOME` | for `npm run server:build`: the Fornax checkout to build the fornax command from (default `FORNAX_HOME`) |
| `FORNAX_STUDIO_JAR`, `FORNAX_LIBRARY_PATH`, `FORNAX_STUDIO_JAVA` | to run another backend jar, libraries or Java (`FORNAX_STUDIO_JAVA` before `server/jre`; hosted, the launch's `java` sets it) |
| `PORT`, `FORNAX_STUDIO_PORT` | the page's and the backend's ports (5190, 5191) |
| `FORNAX_STUDIO_TEST_WINDOWS` | `background`: the window opens without focus, small, at the bottom right (set by `npm run electron:test` where there's no Xvfb; unpackaged builds only) |
| `FORNAX_STUDIO_SECRET` | set by the app each launch; when set, the backend answers only requests that carry it, and the studio's server adds it |
| `FORNAX_STUDIO_ENGINE` | `server` runs every model on a Fornax4j Server inside the backend, on loopback (fornax4j#728; never hosted); `shared` on the Fornax4j Server this user's apps share on this computer; `studio` in Studio's own pool. Each wins over Settings → Server's choice, which starts the backend with `shared` or `studio` (and `FORNAX_STUDIO_SERVER_COMMAND`, Studio's own launcher, rendered to `<userData>/shared-server/fornax`). Not with `FORNAX_SERVER`. With `server`, other apps on this computer reach it with a key the app makes, kept encrypted by the OS keychain beside the Hub token, whose hash it writes to `<home>/server/keys` (0600) before the backend starts; revoking it (`studio-apps`) makes the app make a new one at the next start. Settings → Server gives the address and copies the key. With no keychain, or where the server would refuse the file (a folder on its path that group or others may write), it writes none and says why in the log; Studio still runs, unless such a file is already there, which the server refuses, and the backend with it |

`npm run package:linux` packs the app with electron-builder, with the backend jar, the native libraries and, after
`npm run server:jre`, a Java runtime as resources (in `server/`). `server:jre` jlinks one from the JDK at `JAVA_HOME`
with only the modules the jar and the fornax command use, `deskHost.hostJava.modules` in `package.json` (about 60 MB; it fails when jdeps' list differs); the app and the fornax command it installs run it, `server/jre/bin/java`, and without it
`$JAVA_HOME/bin/java`, or `java` on the `PATH`.

## Releases

GitHub Actions builds what a release ships, from the Fornax commit in `fornax.ref` (bump it to take a newer Fornax). For a release,
that must be the commit of the Fornax release of the same version, and `package.json` must say that version too, or the build fails:

- `fornax-backend.yml`, called by the three below: checks out Fornax, builds the engines the studio and the fornax
  command run (`native/build.sh vulkan|metal llama tts sd acestep yue2 whisper demucs`, cached), the backend jar and its
  jlink'd Java runtime, and checks that all seven libraries are there and that the backend starts on it.
- `linux-build.yml`: a `.deb` and an `.rpm`, x64, Vulkan. They depend on the Vulkan loader, a Vulkan driver (Mesa's,
  unless NVIDIA's is already there), OpenMP, ALSA and GBM, so `dnf` or `apt` installs whatever is missing. The `.rpm` is installed,
  upgraded to and removed in a Fedora container (`scripts/check-rpm.sh`). Each owns
  `/usr/share/fornax-studio/installed-by-package` (`build/linux/`), which tells Studio that apt or dnf updates it
  (`package-install.cjs`), and the checks hold both packages to it.
- `macos-signed.yml`: a `.dmg` and a `.zip` for Apple silicon (Intel Macs aren't supported), Metal, signed with a Developer ID and
  notarized, in the `apple-signing` environment.
- `main-backend.yml`: only the Linux backend, on a push to main that changes it, for the caches pull requests start from.
  It keeps no artifacts.

By hand (Actions, Run workflow) the two packaging workflows keep what they built as the run's artifacts; on a published release (a `v*` tag)
they attach it to the release. Models are never bundled: the app finds them in the Hugging Face cache.

The workflows read the Fornax repository with a deploy key: a read-only deploy key on `liberation-data/fornax4j`,
its private half in this repository's `KILN_DEPLOY_KEY` secret.

## Tests

```sh
npm test                                   # the page's helpers, the proxy, how the app starts the backend, hosted Studio, the fornax command's launcher, the packaging scripts and the hosting marker, file names
./gradlew :fornax-studio-server:test         # in the Fornax checkout: every route, over HTTP, with the engines stubbed
FORNAX_STUDIO_E2E_JAR=<jar> FORNAX_LIBRARY_PATH=<native> npx vitest run server-keys.e2e.test.mjs   # the keys file and the Hugging Face token against a real backend (FORNAX_STUDIO_ENGINE=server); npm test skips it without these
```

To start the app for a test or a check, use `npm run electron:test`, not `npm run electron`. On Linux it runs under
Xvfb (`xorg-x11-server-Xvfb` on Fedora, `xvfb` on Ubuntu), so no window appears on anyone's screen. Without Xvfb, as on
macOS, it warns and sets `FORNAX_STUDIO_TEST_WINDOWS=background`: the window opens without taking focus, small, at the
bottom right, and a second launch doesn't bring it forward. Only an unpackaged build reads that flag. A run that's meant
to be seen uses `npm run electron`.

`checks.yml` runs `npm run typecheck` and `npm test` on every pull request and on main. Among them, `file-names.test.mjs`
fails on tracked paths that differ only in case (such as `Inspect.tsx` and `inspect.ts`), which a case-blind file system,
macOS's, takes for one.

## License

Apache 2.0.
