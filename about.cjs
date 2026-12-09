// about.cjs: what is running, for the About window: this app's side of it (Electron), and what the backend says of itself
// (GET /api/health). Null for anything that can't be read, never a guess. Paths have the home folder shortened before
// they leave the main process, and only the fields named here do: no environment, no token, no secret.
const fs = require('fs');
const path = require('path');

/** The text with a home folder (one, or several names for it) as ~, wherever it is in it, and on one line. */
function shortened(text, homes) {
  if (typeof text !== 'string' || !text.trim()) return null;
  let line = text.replace(/\s+/g, ' ').trim();
  // The longest first: /home/me is inside /var/home/me.
  for (const home of [...new Set([homes].flat())].filter(Boolean).sort((a, b) => b.length - a.length)) {
    if (home === path.parse(home).root) continue;
    const whole = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    line = line.replace(new RegExp(`${whole}(?=$|[^\\w.-])`, 'g'), '~');
  }
  return line.slice(0, 500);
}

/** The bytes of the files in a folder, each counted once (Hugging Face's cache links to its blobs); null when it can't be told. */
async function folderBytes(dir, { maxEntries = 200000, timeoutMs = 5000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let entries = 0;
  let bytes = 0;
  const seen = new Set();
  const walk = async folder => {
    for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
      if (++entries > maxEntries || Date.now() > deadline) throw new Error('too much to count');
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) {
        const stat = await fs.promises.stat(file, { bigint: true });
        const id = `${stat.dev}:${stat.ino}`;
        if (!seen.has(id)) bytes += Number(stat.size);
        seen.add(id);
      }
    }
  };
  try {
    await walk(dir);
    return bytes;
  } catch {
    return null;
  }
}

// A page reads the facts again while the backend starts, and more than one window does: a folder measured in the last
// minute isn't walked again.
let measured = null;
function recentBytes(dir) {
  if (measured?.dir !== dir || Date.now() - measured.at > 60000) {
    const mine = measured = { dir, at: Date.now(), bytes: folderBytes(dir) };
    // One that failed quickly (not there yet, or changed as it was read) is worth another try; one too large isn't.
    mine.bytes.then(bytes => {
      if (bytes === null && Date.now() - mine.at < 1000 && measured === mine) measured = null;
    });
  }
  return measured.bytes;
}

const str = value => (typeof value === 'string' && value.trim() ? value : typeof value === 'number' ? String(value) : null);

async function readJson(url, secret, fetchImpl) {
  try {
    const res = await fetchImpl(url, { headers: secret ? { 'x-fornax-studio-secret': secret } : {}, signal: AbortSignal.timeout(3000) });
    const body = res.ok ? await res.json() : null;
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

/** PCI vendor ids, for a GPU known by nothing else. */
const VENDORS = { 0x1002: 'AMD', 0x10de: 'NVIDIA', 0x8086: 'Intel', 0x106b: 'Apple', 0x5143: 'Qualcomm' };

/** The text inside the outer brackets split at its own commas, not those in brackets of their own. */
function topLevel(text) {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map(part => part.trim());
}

/**
 * A renderer string as the device it names and the driver in it, if one is. ANGLE's are "ANGLE (vendor, device, API)":
 * "ANGLE (AMD, AMD Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2 Mesa 26.2.8)" is the AMD Radeon 8060S
 * Graphics on Mesa 26.2.8, "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)" the Apple M4 Max.
 * Any other is the device as it is.
 */
function rendered(text) {
  const angle = /^ANGLE \((.*)\)$/s.exec(text);
  if (!angle) return { name: text, driver: null };
  const [, device = '', ...api] = topLevel(angle[1]);
  const name = device.replace(/^ANGLE \w+ Renderer: /, '').replace(/\s*\([^()]*\)/g, '').replace(/\s+Direct3D.*$/, '').trim();
  return { name: name || null, driver: /\bMesa \d[\w.-]*/.exec(api.join(', '))?.[0] ?? null };
}

/**
 * The GPU Electron draws with, which is most often the one the engines use, but is not asked of them. Electron's GPU info
 * names it on macOS and Windows (glRenderer, the device's driverVersion); on Linux it holds the PCI ids alone, even once
 * the GPU process draws with ANGLE (Electron 45 on Wayland), so the renderer WebGL reports is asked next, then the ids.
 */
async function displayGpu(gpuInfo, webglRenderer) {
  const software = text => /swiftshader|llvmpipe|softpipe|software|disabled/i.test(text ?? '');
  let info = null;
  try {
    info = await gpuInfo();
  } catch {
    // Not known: the renderer WebGL reports may still say.
  }
  const device = info?.gpuDevice?.find(d => d?.active) ?? info?.gpuDevice?.[0];
  const driverVersion = str(device?.driverVersion);
  let renderer = str(info?.auxAttributes?.glRenderer);
  if (!renderer) {
    try {
      // A page that doesn't answer (busy, or going) is waited for 2 s at most.
      renderer = str(await Promise.race([webglRenderer?.(), new Promise(resolve => setTimeout(resolve, 2000, null).unref?.())]));
    } catch {
      renderer = null;
    }
  }
  if (software(renderer)) return { name: null, driver: null };
  if (renderer) {
    const r = rendered(renderer);
    if (r.name) return { name: r.name, driver: driverVersion ?? r.driver };
  }
  const vendor = VENDORS[device?.vendorId];
  const name = str(device?.deviceString) ?? (vendor ? `${vendor}${device?.deviceId ? `, device 0x${device.deviceId.toString(16).padStart(4, '0')}` : ''}` : null);
  return { name, driver: name ? driverVersion : null };
}

/** What a page runs (in a world of its own) for WebGL's renderer: the GPU it draws with, as the GPU process names it. */
const WEBGL_RENDERER = `(() => {
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return renderer;
})()`;

/** Whether ROCm's runtime is on this Linux machine, where Fedora, Debian and AMD's own packages put it. */
function rocmInstalled(platform, readdir = fs.readdirSync) {
  if (platform !== 'linux') return false;
  return ['/usr/lib64', '/usr/lib/x86_64-linux-gnu', '/opt/rocm/lib', '/opt/rocm/lib64'].some(dir => {
    try {
      return readdir(dir).some(name => name.startsWith('libamdhip64.so'));
    } catch {
      return false;
    }
  });
}

/** The devices a backend says, as About shows them: each one's type and label, strings only; at most 16. */
function devicesOf(listed) {
  if (!Array.isArray(listed)) return [];
  return listed.slice(0, 16).flatMap(d => (typeof d?.label === 'string' && d.label.trim() ? [{ type: typeof d.type === 'string' ? d.type : null, label: d.label.trim() }] : []));
}

async function aboutFacts({ app, versions, system, gpuInfo, webglRenderer, backend, secret, homes, logPath, outputs, platform = process.platform, readdir, fetchImpl = fetch }) {
  const [health, placement, gpu] = await Promise.all([readJson(`${backend}/api/health`, secret, fetchImpl),
    readJson(`${backend}/api/placement`, secret, fetchImpl), displayGpu(gpuInfo, webglRenderer)]);
  // what models run on: the server's devices where they run there, as its health says (the backend asks it), else this
  // computer's; an older backend says neither
  const onServer = placement?.placement === 'server';
  const root = str(health?.cacheRoot);
  const short = value => shortened(str(value), homes);
  return {
    studio: short(app.version), packaged: app.packaged,
    electron: short(versions.electron), chromium: short(versions.chrome), node: short(versions.node), system: short(system),
    displayGpu: short(gpu.name), displayGpuDriver: short(gpu.driver),
    answering: health != null,
    java: short(health?.java),
    libraries: short(health?.fornaxLibraryPath),
    stubs: Array.isArray(health?.stubs) ? health.stubs.map(short).filter(Boolean) : [],
    models: short(root), modelsBytes: root ? await recentBytes(root) : null,
    // An older backend doesn't say the commit, the engines or the devices: shown as unknown.
    fornax: short(health?.fornaxVersion), fornaxCommit: short(health?.fornaxCommit),
    engines: (Array.isArray(health?.engines) ? health.engines : []).slice(0, 20).flatMap(e => (short(e?.name) ? [{ name: short(e.name), version: short(e.version) }] : [])),
    backend: short(health?.gpuBackend),
    devices: devicesOf(onServer ? placement?.devices : health?.devices), devicesOnServer: onServer,
    rocm: rocmInstalled(platform, readdir),
    logs: short(logPath), outputs: short(outputs),
  };
}

module.exports = { aboutFacts, shortened, folderBytes, rocmInstalled, WEBGL_RENDERER };
