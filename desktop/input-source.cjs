const { ipcMain } = require('electron');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Manages macOS keyboard input source switching via bundled Carbon helper.
// Modeled after Input Source Pro: debounced, restores previous source on window blur,
// and respects manual user overrides inside the same editor zone.
function helperPath() {
  const candidates = [
    path.join(__dirname, 'native', 'input-source'),
    path.join(process.resourcesPath || '', 'app', 'native', 'input-source'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function runHelper(args) {
  return new Promise((resolve) => {
    const bin = helperPath();
    if (process.platform !== 'darwin' || !bin) return resolve(null);
    cp.execFile(bin, args, { timeout: 1500 }, (err, stdout) => {
      if (err) return resolve(null);
      try { resolve(JSON.parse(stdout)); } catch { resolve(null); }
    });
  });
}

function pickDefaults(sources) {
  if (!Array.isArray(sources)) return { asciiId: '', chineseId: '' };
  const ascii = sources.find((s) => s.id === 'com.apple.keylayout.ABC')
    || sources.find((s) => s.isAscii);
  const chinese = sources.find((s) => /sogou/i.test(s.id))
    || sources.find((s) => !s.isAscii && (s.languages || []).some((l) => /^zh/i.test(l)))
    || sources.find((s) => !s.isAscii);
  return { asciiId: ascii?.id || '', chineseId: chinese?.id || '' };
}

function installInputSource(win, dataDir, verify) {
  const cfgPath = path.join(dataDir, 'input-source.json');
  let savedConfig = null;
  let restoredOnBlur = null;
  let lastAutoTarget = null;
  let lastZone = null;
  let manualOverrideZone = null;
  let busy = false;
  let pending = null;

  function readConfig() {
    if (savedConfig) return savedConfig;
    try { savedConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { savedConfig = {}; }
    return savedConfig;
  }

  function writeConfig(next) {
    savedConfig = { ...readConfig(), ...next };
    try {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      fs.writeFileSync(cfgPath, JSON.stringify(savedConfig, null, 2));
    } catch { /* ignore */ }
    return savedConfig;
  }

  async function effectiveConfig() {
    const cfg = readConfig();
    const sources = (await runHelper(['list'])) || [];
    const defaults = pickDefaults(sources);
    const hasId = (id) => id && sources.some((s) => s.id === id);
    return {
      supported: process.platform === 'darwin' && !!helperPath(),
      enabled: cfg.enabled !== false,
      asciiId: hasId(cfg.asciiId) ? cfg.asciiId : defaults.asciiId,
      chineseId: hasId(cfg.chineseId) ? cfg.chineseId : defaults.chineseId,
      sources,
    };
  }

  async function switchTo(targetId, { remember = false, isAuto = true } = {}) {
    if (verify || !targetId) return { ok: false, skipped: true };
    if (busy) {
      pending = { targetId, remember, isAuto };
      return { ok: true, queued: true };
    }
    busy = true;
    try {
      const cur = await runHelper(['get']);
      if (!cur || !cur.id) return { ok: false };
      if (isAuto && lastAutoTarget && cur.id !== lastAutoTarget && lastZone && lastZone === pendingZone) {
        // User manually changed input source inside the same zone: respect it.
        manualOverrideZone = lastZone;
        return { ok: false, overridden: true };
      }
      if (remember && !restoredOnBlur && cur.id !== targetId) {
        restoredOnBlur = cur.id;
      }
      if (cur.id === targetId) {
        lastAutoTarget = targetId;
        return { ok: true, unchanged: true, actual: cur.id };
      }
      const res = await runHelper(['select', targetId]);
      if (res?.ok) {
        lastAutoTarget = targetId;
        // Third-party IMEs like Sogou occasionally settle one frame late; check once softly.
        if (res.actual && res.actual !== targetId) {
          await new Promise((r) => setTimeout(r, 90));
          const verifyCur = await runHelper(['get']);
          if (verifyCur?.id) lastAutoTarget = verifyCur.id;
        }
      }
      return res || { ok: false };
    } finally {
      busy = false;
      if (pending) {
        const next = pending;
        pending = null;
        void switchTo(next.targetId, next);
      }
    }
  }

  let pendingZone = null;

  const handler = async (_event, operation, payload = {}) => {
    if (operation === 'status') {
      const cfg = await effectiveConfig();
      const cur = await runHelper(['get']);
      return { ...cfg, current: cur || null };
    }
    if (operation === 'config') {
      const next = {};
      if (typeof payload.enabled === 'boolean') next.enabled = payload.enabled;
      if (typeof payload.asciiId === 'string') next.asciiId = payload.asciiId;
      if (typeof payload.chineseId === 'string') next.chineseId = payload.chineseId;
      writeConfig(next);
      manualOverrideZone = null;
      lastAutoTarget = null;
      return effectiveConfig();
    }
    if (operation === 'select') {
      manualOverrideZone = null;
      lastAutoTarget = null;
      return switchTo(String(payload.id || ''), { isAuto: false });
    }
    if (operation === 'context') {
      // payload.zone: 'code' | 'text' | 'other'
      const zone = payload.zone;
      if (verify || !win || win.isDestroyed() || !win.isFocused()) return { ok: false, skipped: true };
      const cfg = await effectiveConfig();
      if (!cfg.supported || !cfg.enabled) return { ok: false, disabled: true };
      if (zone === 'other') {
        lastZone = 'other';
        pendingZone = 'other';
        manualOverrideZone = null;
        return { ok: true, skipped: true };
      }
      if (manualOverrideZone === zone) {
        return { ok: false, overridden: true };
      }
      if (lastZone !== zone) {
        manualOverrideZone = null;
        lastAutoTarget = null;
      }
      pendingZone = zone;
      const targetId = zone === 'code' ? cfg.asciiId : cfg.chineseId;
      const res = await switchTo(targetId, { remember: true, isAuto: true });
      lastZone = zone;
      return res;
    }
    if (operation === 'restore') {
      const prev = restoredOnBlur;
      restoredOnBlur = null;
      lastAutoTarget = null;
      lastZone = null;
      pendingZone = null;
      manualOverrideZone = null;
      if (prev) return switchTo(prev, { isAuto: false });
      return { ok: true, skipped: true };
    }
    return null;
  };

  ipcMain.removeHandler('sx:input-source');
  ipcMain.handle('sx:input-source', handler);

  win.on('blur', () => {
    if (verify) return;
    const prev = restoredOnBlur;
    restoredOnBlur = null;
    lastAutoTarget = null;
    lastZone = null;
    pendingZone = null;
    manualOverrideZone = null;
    if (prev) void switchTo(prev, { isAuto: false });
  });
}

module.exports = { installInputSource };
