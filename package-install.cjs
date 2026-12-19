// package-install.cjs: whether this running copy of Studio was installed by dnf or apt from Liberation Data's package
// repository, which then updates it: Studio must never update itself over a package manager's files. The package owns
// /usr/share/fornax-studio/installed-by-package (build/linux/installed-by-package.{deb,rpm}); its prefix must hold the
// running app, so a copy unpacked elsewhere on the same machine isn't taken for the packaged one.
const fs = require('node:fs');
const path = require('node:path');

/**
 * 'dnf' or 'apt' when the package manager of that name installed the running app, else null: not Linux, no marker,
 * a marker for another package, or an app that isn't under the marker's prefix.
 */
function installedByPackage({ pkg = 'fornax-studio', file = `/usr/share/${pkg}/installed-by-package`,
  execPath = process.execPath, platform = process.platform } = {}) {
  if (platform !== 'linux') return null;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const fields = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0 && !line.startsWith('#')) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (fields.package !== pkg || !['dnf', 'apt'].includes(fields.manager) || !fields.prefix) return null;
  try {
    const here = fs.realpathSync(path.dirname(execPath));
    const prefix = fs.realpathSync(fields.prefix);
    if (here !== prefix && !here.startsWith(prefix + path.sep)) return null;
  } catch { return null; }
  return fields.manager;
}

module.exports = { installedByPackage };
