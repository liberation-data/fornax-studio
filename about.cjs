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

/** The GPU Electron draws with, which is most often the one the engines use, but is not asked of them. */
async function displayGpu(gpuInfo) {
  try {
    const info = await gpuInfo();
    const renderer = str(info?.auxAttributes?.glRenderer);
    const device = info?.gpuDevice?.find(d => d.active) ?? info?.gpuDevice?.[0];
    const software = /swiftshader|llvmpipe|disabled/i.test(renderer ?? '');
    return { name: software ? null : renderer, driver: software ? null : str(device?.driverVersion) };
  } catch {
    return { name: null, driver: null };
  }
}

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

async function aboutFacts({ app, versions, system, gpuInfo, backend, secret, homes, logPath, outputs, platform = process.platform, readdir, fetchImpl = fetch }) {
  const [health, gpu] = await Promise.all([readJson(`${backend}/api/health`, secret, fetchImpl), displayGpu(gpuInfo)]);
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
    // The backend doesn't say these yet: shown as unknown until it does.
    fornax: short(health?.fornaxVersion), fornaxCommit: short(health?.fornaxCommit),
    engines: (Array.isArray(health?.engines) ? health.engines : []).slice(0, 20).flatMap(e => (short(e?.name) ? [{ name: short(e.name), version: short(e.version) }] : [])),
    backend: short(health?.gpuBackend), gpu: short(health?.gpuName), gpuDriver: short(health?.gpuDriver),
    rocm: rocmInstalled(platform, readdir),
    logs: short(logPath), outputs: short(outputs),
  };
}

module.exports = { aboutFacts, shortened, folderBytes, rocmInstalled };
