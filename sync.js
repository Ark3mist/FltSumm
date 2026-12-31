/**
 * FltSumm — device sync through the user's own PRIVATE GitHub repository (SETT 5F).
 *
 * Off until connected. Everything is encrypted on the device (PBKDF2-SHA256 -> AES-256-GCM) before
 * upload; GitHub only ever holds one encrypted file. Synced: closed flights (History), rosters, and
 * preferences. NOT synced: the open flight / duty day, PIC licence numbers, theme.
 *
 * Merge is three-way per item against the last synced state, so an edit or deletion on one device
 * is told apart from an item the other device never had. No server, no third-party library.
 */
(function (global) {
  'use strict';

  const API = 'https://api.github.com';
  const FILE = 'fltsumm-sync.json';
  const APP = 'fltsumm-sync';
  const ITER = 600000;
  const CFG = 'fltsumm_sync_config_v1'; // IndexedDB: { repo, token, key (non-extractable), salt, iter }
  const META = 'fltsumm_sync_meta_v1'; // IndexedDB: { base: { id: hash | null (deleted) }, sha, rev, at }
  const ROSTER_KEY = 'fltsumm_roster_v1';
  const PREF_KEYS = ['fltsumm_settings_v1', 'fltsumm_airport_names_v1', 'fltsumm_custom_pa_v1', 'fltsumm_ms_offsets_v1', 'fltsumm_ms_defaults_v1', 'fltsumm_logbook_v1'];
  const OLDER_MAX = 40;

  let B = null; // bridge from app.js
  let cfg = null;
  let meta = null;
  let busy = false;
  let again = false;
  let timer = null;
  let lastPull = 0;
  let status = { level: 'off', text: 'Not connected', pending: 0 };

  /* ---------- helpers ---------- */
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const stable = (v) =>
    Array.isArray(v) ? `[${v.map(stable).join(',')}]` : isObj(v) ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v === undefined ? null : v);
  function hash(v) {
    const s = stable(v);
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}${s.length.toString(36)}`;
  }
  const union = (remote, local) => {
    if (!isObj(remote) || !isObj(local)) return remote === undefined ? local : remote;
    const out = Object.assign({}, local);
    Object.keys(remote).forEach((k) => (out[k] = union(remote[k], local[k])));
    return out;
  };
  const toB64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (b64) => Uint8Array.from(atob(String(b64).replace(/\s/g, '')), (c) => c.charCodeAt(0));
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  class SyncError extends Error {
    constructor(msg, code) {
      super(msg);
      this.code = code || '';
    }
  }

  /* ---------- encryption ---------- */
  async function deriveKey(pass, salt, iter) {
    const raw = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function pipe(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function seal(doc, key, salt, iter) {
    let bytes = enc.encode(JSON.stringify(doc));
    const gz = typeof CompressionStream === 'function';
    if (gz) bytes = await pipe(bytes, new CompressionStream('gzip'));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(APP) }, key, bytes));
    return JSON.stringify({ app: APP, v: 1, kdf: 'PBKDF2-SHA256', iter, salt: toB64(salt), iv: toB64(iv), gz, data: toB64(data) });
  }
  function readEnvelope(text) {
    let e = null;
    try {
      e = JSON.parse(text);
    } catch (err) {
      e = null;
    }
    if (!e || e.app !== APP || !e.data || !e.salt || !e.iv) throw new SyncError('The file in the repository is not a FltSumm sync file.', 'format');
    if (e.v !== 1) throw new SyncError('The online copy was made by a newer version of FltSumm. Update this device first.', 'format');
    if (!(e.iter >= 100000 && e.iter <= 5000000)) throw new SyncError('The online copy has unexpected encryption settings.', 'format');
    return e;
  }
  async function unseal(e, key) {
    let bytes;
    try {
      bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.iv), additionalData: enc.encode(APP) }, key, fromB64(e.data)));
    } catch (err) {
      throw new SyncError('Wrong passphrase for the online copy.', 'pass');
    }
    if (e.gz) {
      if (typeof DecompressionStream !== 'function') throw new SyncError('This device needs a newer iPadOS / browser to read the online copy.', 'format');
      bytes = await pipe(bytes, new DecompressionStream('gzip'));
    }
    const doc = JSON.parse(dec.decode(bytes));
    if (!isObj(doc) || !isObj(doc.items)) throw new SyncError('The online copy could not be read.', 'format');
    return doc;
  }

  /* ---------- GitHub ---------- */
  async function gh(c, path, opt = {}) {
    let res;
    try {
      res = await fetch(`${API}/repos/${c.repo}${path}`, {
        method: opt.method || 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${c.token}` },
        body: opt.body ? JSON.stringify(opt.body) : undefined
      });
    } catch (err) {
      throw new SyncError('No connection to GitHub. Will try again.', 'offline');
    }
    if (res.status === 401) throw new SyncError('GitHub rejected the access key. It may have expired or been cancelled.', 'auth');
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw new SyncError('GitHub is limiting requests. Will try again later.', 'offline');
    if (res.status === 403) throw new SyncError('The access key cannot write to this repository. Give it Contents: Read and write.', 'auth');
    if (res.status >= 500) throw new SyncError('GitHub is not responding. Will try again.', 'offline');
    return res;
  }
  async function checkRepo(c) {
    const res = await gh(c, '');
    if (res.status === 404) throw new SyncError('Repository not found, or the access key does not include it.', 'auth');
    if (!res.ok) throw new SyncError(`GitHub error ${res.status}.`, 'auth');
    const r = await res.json();
    if (r.private !== true) throw new SyncError('That repository is PUBLIC. Use a private one.', 'auth');
  }
  async function pull(c) {
    const res = await gh(c, `/contents/${FILE}`);
    if (res.status === 404) {
      await checkRepo(c); // tell "no file yet" from "no access any more"
      return { sha: null, text: null };
    }
    if (!res.ok) throw new SyncError(`GitHub error ${res.status}.`);
    const j = await res.json();
    if (j.content) return { sha: j.sha, text: dec.decode(fromB64(j.content)) };
    const blob = await gh(c, `/git/blobs/${j.sha}`); // files over 1 MB
    if (!blob.ok) throw new SyncError(`GitHub error ${blob.status}.`);
    return { sha: j.sha, text: dec.decode(fromB64((await blob.json()).content)) };
  }
  async function push(c, text, sha) {
    const body = { message: 'FltSumm sync', content: toB64(enc.encode(text)) };
    if (sha) body.sha = sha;
    const res = await gh(c, `/contents/${FILE}`, { method: 'PUT', body });
    if (res.status === 409 || res.status === 422) return null; // another device wrote first
    if (res.status === 404) throw new SyncError('The access key cannot write to this repository. Give it Contents: Read and write.', 'auth');
    if (!res.ok) throw new SyncError(`GitHub error ${res.status}.`);
    return (await res.json()).content.sha;
  }

  /* ---------- local items ---------- */
  const readKey = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch (err) {
      return null;
    }
  };
  /** Everything syncable on this device: Map id -> value. crew=false leaves crew names out. */
  function gather(crew) {
    const m = new Map();
    B.history().forEach((r) => {
      if (r && r.recordId && r.isClosed) m.set(`H:${r.recordId}`, crew ? B.slim(r) : B.strip(B.slim(r)));
    });
    PREF_KEYS.forEach((k) => {
      const v = readKey(k);
      if (v !== null) m.set(`K:${k}`, v);
    });
    const ros = readKey(ROSTER_KEY);
    if (isObj(ros)) {
      Object.keys(ros.rosters || {}).forEach((mk) => m.set(`R:${mk}`, ros.rosters[mk]));
      if (isObj(ros.rules)) m.set('K:roster.rules', ros.rules);
      if (isObj(ros.overrides)) m.set('K:roster.overrides', ros.overrides);
      if (isObj(ros.extras) && Object.keys(ros.extras).length) m.set('K:roster.extras', ros.extras);
      if (crew && isObj(ros.crew)) m.set('K:roster.crew', ros.crew);
    }
    return m;
  }

  /* ---------- three-way merge (pure) ---------- */
  const flightKey = (r) => `${String(r.flightNumber || '').toUpperCase().replace(/^MAS(?=\d)/, 'MH')}|${r.depIcao || ''}|${r.date || ''}`;
  const mins = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : null);

  /**
   * local: Map id->value, base: { id: hash|null }, remote: { id: {v,h} | {del} }
   * -> { items (new online content), apply: [[id, value|undefined]], older: [], deletions: n, changed }
   */
  function merge(local, base, remote, fillNames) {
    const items = {};
    const apply = [];
    const older = [];
    let deletions = 0;
    let changed = false;
    const ids = new Set([...local.keys(), ...Object.keys(base), ...Object.keys(remote)]);
    ids.forEach((id) => {
      const kind = id[0];
      const has = local.has(id);
      const lv = has ? local.get(id) : undefined;
      const lh = has ? hash(lv) : null;
      const known = Object.prototype.hasOwnProperty.call(base, id);
      const bh = known ? base[id] : undefined;
      const r = remote[id];
      const rh = r ? (r.del ? null : r.h) : undefined;
      const lChanged = known ? lh !== bh : has;
      const rChanged = r ? (known ? rh !== bh : true) : false;
      const keepRemote = () => {
        if (!r) return;
        items[id] = r;
        if (rh !== lh) apply.push([id, r.del ? undefined : r.v]);
      };
      const takeLocal = () => {
        if (has) {
          items[id] = { v: lv, h: lh };
          if (rh !== lh) changed = true;
        } else {
          items[id] = { del: 1 };
          if (rh !== null) {
            changed = true;
            if (kind === 'H') deletions++;
          }
        }
      };
      // Rosters / preferences missing here (old months trimmed, never set) are not deletions
      if (!has && kind !== 'H') {
        if (r) items[id] = r;
        if (r && !r.del && rChanged) apply.push([id, r.v]);
        return;
      }
      if (!r) {
        if (has) takeLocal();
        return;
      }
      if (rh === lh) {
        items[id] = r;
        return;
      }
      if (!lChanged) return keepRemote();
      if (!rChanged) return takeLocal();
      // Changed on both devices
      if (!has) return keepRemote(); // deleted here, edited there: the edit wins
      if (r.del) return takeLocal(); // edited here, deleted there: the edit wins
      if (kind === 'K') {
        const v = union(r.v, lv);
        const h = hash(v);
        items[id] = { v, h };
        if (h !== rh) changed = true;
        if (h !== lh) apply.push([id, v]);
        return;
      }
      const stamp = (v) => String(kind === 'H' ? v.closedAt || '' : v.importedAt || '');
      if (kind === 'H' && stamp(lv) === stamp(r.v)) {
        // Same closing, different details: online copy, with crew names it lacks filled in from here
        const v = fillNames ? fillNames(r.v, lv) : r.v;
        const h = hash(v);
        items[id] = { v, h };
        if (h !== rh) changed = true;
        if (h !== lh) apply.push([id, v]);
        return;
      }
      if (stamp(lv) > stamp(r.v)) {
        older.push({ id, v: r.v });
        takeLocal();
      } else {
        older.push({ id, v: lv });
        changed = true; // the older version is stored online too
        keepRemote();
      }
    });

    // Same flight closed separately on two devices (different ids): keep the one closed last
    const byFlight = new Map();
    Object.keys(items).forEach((id) => {
      if (id[0] !== 'H' || !items[id].v) return;
      const k = flightKey(items[id].v);
      if (!byFlight.has(k)) byFlight.set(k, []);
      byFlight.get(k).push(id);
    });
    let duplicates = 0;
    byFlight.forEach((list) => {
      if (list.length < 2) return;
      const onlyLocal = list.filter((id) => local.has(id) && !(remote[id] && remote[id].v));
      const onlyRemote = list.filter((id) => !local.has(id) && remote[id] && remote[id].v);
      onlyLocal.forEach((a) => {
        const b = onlyRemote.find((x) => {
          if (!items[x].v || !items[a].v) return false;
          const d = Math.abs((mins(items[x].v.out) || 0) - (mins(items[a].v.out) || 0));
          return Math.min(d, 1440 - d) <= 60;
        });
        if (!b) return;
        const loser = String(items[a].v.closedAt || '') >= String(items[b].v.closedAt || '') ? b : a;
        older.push({ id: loser, v: items[loser].v });
        items[loser] = { del: 1 };
        for (let i = apply.length - 1; i >= 0; i--) if (apply[i][0] === loser) apply.splice(i, 1);
        if (local.has(loser)) apply.push([loser, undefined]);
        duplicates++;
        changed = true;
      });
    });
    return { items, apply, older, deletions, duplicates, changed };
  }

  /* ---------- write merged items back to this device ---------- */
  function applyLocal(list, seen, crew) {
    if (!list.length) return { done: [], flights: 0 };
    const now = gather(crew);
    // Skip anything edited here while the sync was running; the next run settles it
    const safe = list.filter(([id]) => (now.has(id) ? hash(now.get(id)) : null) === (seen.has(id) ? hash(seen.get(id)) : null));
    const hist = safe.filter(([id]) => id[0] === 'H');
    if (hist.length) {
      const cur = new Map(B.history().map((r) => [r.recordId, r]));
      hist.forEach(([id, v]) => {
        const rid = id.slice(2);
        if (v === undefined) cur.delete(rid);
        else if (isObj(v) && v.recordId === rid) cur.set(rid, B.keepNames(v, cur.get(rid)));
      });
      if (!B.setHistory([...cur.values()])) throw new SyncError('This device could not save the synced flights (storage full?).', 'storage');
    }
    const ros = readKey(ROSTER_KEY) || {};
    let rosTouched = false;
    let prefs = false;
    safe.forEach(([id, v]) => {
      if (id[0] === 'H' || v === undefined) return;
      const name = id.slice(2);
      if (id[0] === 'R' && /^\d{4}-\d{2}$/.test(name) && isObj(v)) {
        ros.rosters = Object.assign({}, ros.rosters, { [name]: v });
        rosTouched = true;
      } else if (['roster.rules', 'roster.overrides', 'roster.extras', 'roster.crew'].includes(name) && isObj(v)) {
        ros[name.slice(7)] = v;
        rosTouched = true;
      } else if (PREF_KEYS.includes(name)) {
        localStorage.setItem(name, JSON.stringify(v));
        prefs = true;
      }
    });
    if (rosTouched) localStorage.setItem(ROSTER_KEY, JSON.stringify(ros));
    if (rosTouched || prefs) B.reload();
    return { done: safe.map(([id]) => id), flights: hist.length };
  }

  /* ---------- run ---------- */
  function pendingCount(crew) {
    if (!meta) return 0;
    const local = gather(crew);
    let n = 0;
    local.forEach((v, id) => {
      if (meta.base[id] !== hash(v)) n++;
    });
    Object.keys(meta.base).forEach((id) => {
      if (id[0] === 'H' && meta.base[id] !== null && !local.has(id)) n++;
    });
    return n;
  }

  function setStatus(level, text) {
    let pending = 0;
    try {
      pending = cfg ? pendingCount(!!meta.crew) : 0;
    } catch (err) {
      pending = 0;
    }
    status = { level, text, pending };
    render();
  }

  async function runOnce({ allowDeletes = false, crewChoice } = {}) {
    const c = cfg;
    for (let attempt = 0; attempt < 4; attempt++) {
      const got = await pull(c);
      lastPull = Date.now();
      let doc = { v: 1, rev: 0, crew: null, items: {}, older: [] };
      if (got.text) {
        const e = readEnvelope(got.text);
        if (e.salt !== toB64(c.salt) || e.iter !== c.iter) throw new SyncError('The online copy was reset with another passphrase. Disconnect, then connect again.', 'pass');
        doc = await unseal(e, c.key);
      }
      // Crew names: one setting for all devices, held in the online copy
      const crew = crewChoice !== undefined ? !!crewChoice : doc.crew === null || doc.crew === undefined ? !!meta.crew : !!doc.crew;
      const remote = {};
      Object.keys(doc.items).forEach((id) => {
        const it = doc.items[id];
        if (!it || !/^[HRK]:/.test(id)) return;
        if (it.del) remote[id] = { del: 1 };
        else if (!crew && id === 'K:roster.crew') return;
        else if (id[0] === 'H' && !crew) {
          const v = B.strip(it.v);
          remote[id] = { v, h: hash(v) };
        } else remote[id] = { v: it.v, h: hash(it.v) };
      });
      // Online copy missing or rolled back: treat as unknown, so nothing is deleted because of it
      const trusted = got.text && (doc.rev || 0) >= (meta.rev || 0) && crew === !!meta.crew;
      const base = trusted ? meta.base : {};
      const local = gather(crew);
      const m = merge(local, base, remote, crew ? B.keepNames : null);
      const had = Object.keys(base).filter((id) => id[0] === 'H' && base[id] !== null).length;
      if (m.deletions && !allowDeletes && m.deletions >= Math.max(3, Math.ceil(had * 0.2))) {
        throw Object.assign(new SyncError(`${m.deletions} flights were deleted on this device. Delete them on every device?`, 'deletes'), { count: m.deletions });
      }
      let sha = got.sha;
      let rev = doc.rev || 0;
      if (m.changed || !got.text || crew !== doc.crew) {
        rev = Math.max(rev, meta.rev || 0) + 1;
        const oldStore = (doc.older || []).map((o) => (crew || o.id[0] !== 'H' ? o : { id: o.id, at: o.at, v: B.strip(o.v) }));
        const at = new Date().toISOString();
        const out = { v: 1, rev, at, crew, items: {}, older: [...m.older.map((o) => Object.assign({ at }, o)), ...oldStore].slice(0, OLDER_MAX) };
        Object.keys(m.items).forEach((id) => (out.items[id] = m.items[id].del ? { del: 1 } : { v: m.items[id].v }));
        sha = await push(c, await seal(out, c.key, c.salt, c.iter), got.sha);
        if (!sha) continue; // someone else saved first: read again and merge again
      }
      if (cfg !== c) return null; // disconnected meanwhile
      const res = applyLocal(m.apply, local, crew);
      const done = new Set(res.done);
      const wanted = new Set(m.apply.map(([id]) => id));
      const next = {};
      Object.keys(m.items).forEach((id) => {
        if (wanted.has(id) && !done.has(id)) {
          if (Object.prototype.hasOwnProperty.call(base, id)) next[id] = base[id];
        } else next[id] = m.items[id].del ? null : m.items[id].h;
      });
      meta = { base: next, sha, rev, at: new Date().toISOString(), crew };
      await B.idbPut(META, meta);
      return { received: res.done.length, flights: res.flights, conflicts: m.older.length - m.duplicates, duplicates: m.duplicates };
    }
    throw new SyncError('Another device keeps saving at the same time. Will try again.', 'offline');
  }

  async function sync(opt = {}) {
    if (!cfg) return null;
    if (busy) {
      again = true;
      return null;
    }
    busy = true;
    clearTimeout(timer);
    setStatus('busy', 'Syncing…');
    let result = null;
    try {
      result = await runOnce(opt);
      if (result) {
        setStatus('ok', '');
        const parts = [];
        if (result.flights) parts.push(`${result.flights} flight${result.flights === 1 ? '' : 's'} updated from your other device`);
        if (result.duplicates) parts.push(`${result.duplicates} duplicate${result.duplicates === 1 ? '' : 's'} joined`);
        if (parts.length) B.toast(`Sync: ${parts.join(', ')}.`);
        else if (opt.manual) B.toast('Synced.');
      }
    } catch (err) {
      const e = err instanceof SyncError ? err : new SyncError('Sync failed. Will try again.', 'error');
      if (!(err instanceof SyncError)) console.warn('Sync failed:', err);
      setStatus(e.code === 'offline' ? 'wait' : e.code === 'deletes' ? 'deletes' : 'error', e.message);
      if (opt.manual && e.code !== 'deletes') B.toast(e.message);
    } finally {
      busy = false;
    }
    if (again) {
      again = false;
      changed();
    }
    return result;
  }

  /** Something may have changed here: sync shortly, but only go online when there is a reason to. */
  function changed() {
    if (!cfg) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (busy || ['deletes', 'error'].includes(status.level)) {
        if (!busy) setStatus(status.level, status.text);
        return;
      }
      if (pendingCount(!!meta.crew) > 0 || Date.now() - lastPull > 5 * 60000) sync();
    }, 3000);
  }

  /* ---------- connect / disconnect ---------- */
  const $ = (id) => document.getElementById(id);

  /** Accepts "owner/name", "owner / name", a pasted GitHub link, or just "name". '' when unusable. */
  function parseRepo(text) {
    const t = String(text || '')
      .replace(/[\s\u200b-\u200d\ufeff]+/g, '')
      .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
      .replace(/^git@github\.com:/i, '')
      .replace(/^[@/]+|[?#].*$/g, '');
    const [a, b] = t.split('/').filter(Boolean);
    const name = String(b || a || '').replace(/\.git$/i, '');
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return '';
    if (b === undefined) return name;
    return /^[A-Za-z0-9-]+$/.test(a) ? `${a}/${name}` : '';
  }

  async function ownerOf(token) {
    let res;
    try {
      res = await fetch(`${API}/user`, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` } });
    } catch (err) {
      throw new SyncError('No connection to GitHub.', 'offline');
    }
    if (res.status === 401) throw new SyncError('GitHub rejected the access key. Check that you copied all of it.', 'auth');
    const login = res.ok ? (await res.json()).login : '';
    if (!login) throw new SyncError('Type your GitHub username too, for example: yourname/fltsumm-data', 'auth');
    return login;
  }

  function showChoices(names) {
    const box = $('sync-choices');
    box.hidden = !names.length;
    box.innerHTML = '';
    names.slice(0, 8).forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = `Use ${n}`;
      b.addEventListener('click', () => {
        $('sync-repo').value = n;
        connect();
      });
      box.appendChild(b);
    });
  }

  /**
   * GitHub answers "not found" both for a missing repository and for one the key may not open.
   * Ask which private repositories the key does open, so the user is told which problem it is.
   */
  async function findRepo(token, login, repo) {
    const get = async (path) => {
      try {
        return await fetch(`${API}${path}`, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` } });
      } catch (err) {
        throw new SyncError('No connection to GitHub.', 'offline');
      }
    };
    if (repo) {
      const res = await get(`/repos/${repo}`);
      if (res.status !== 404) return repo;
    }
    const res = await get('/user/repos?visibility=private&per_page=100');
    const list = res.ok ? await res.json() : [];
    const names = (Array.isArray(list) ? list : []).filter((r) => r && r.private === true).map((r) => r.full_name);
    if (!repo && names.length === 1) return names[0];
    if (names.length) {
      showChoices(names);
      throw new SyncError(repo ? `This key cannot open ${repo}. It can open the private repositories below.` : 'Choose the private repository to use.', 'auth');
    }
    throw new SyncError(`The key works (account: ${login}), but it cannot open any private repository. On GitHub, edit the key: Repository access > Only select repositories > pick your private one > Save. If your list there is empty, create the private repository first.`, 'auth');
  }

  async function connect() {
    const msg = $('sync-form-msg');
    const say = (t) => (msg.textContent = t);
    let repo = parseRepo($('sync-repo').value);
    const blank = !$('sync-repo').value.trim();
    showChoices([]);
    const token = $('sync-token').value.trim();
    const pass = $('sync-pass').value;
    const pass2 = $('sync-pass2').value;
    if (!repo && !blank) return say('Type your GitHub username, a slash, then the repository name. Example: yourname/fltsumm-data');
    if (/(^|\/)fltsumm$/i.test(repo)) return say('That is the app’s own repository. Create a separate private one for your data.');
    if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(token)) return say('Use a fine-grained key: it starts with github_pat_. Older ghp_ keys open every repository you have.');
    if (pass.length < 12) return say('The passphrase needs at least 12 characters.');
    if (!(global.crypto && crypto.subtle)) return say('This browser cannot encrypt. Open the app from its https address.');
    const btn = $('btn-sync-connect');
    btn.disabled = true;
    say('Checking the repository…');
    try {
      const login = await ownerOf(token); // also proves the key itself is good
      if (repo && !repo.includes('/')) repo = `${login}/${repo}`; // name only: in the key owner's account
      repo = await findRepo(token, login, repo);
      $('sync-repo').value = repo;
      const c = { repo, token };
      await checkRepo(c);
      const got = await pull(c);
      if (got.text) {
        const e = readEnvelope(got.text);
        c.salt = fromB64(e.salt);
        c.iter = e.iter;
        c.key = await deriveKey(pass, c.salt, c.iter);
        await unseal(e, c.key);
      } else {
        if (pass !== pass2) throw new SyncError(pass2 ? 'The two passphrases are different.' : 'First device: type the passphrase a second time.', 'pass');
        c.salt = crypto.getRandomValues(new Uint8Array(16));
        c.iter = ITER;
        c.key = await deriveKey(pass, c.salt, c.iter);
      }
      const m = { base: {}, sha: null, rev: 0, at: '', crew: $('sync-crew-new').checked };
      if (!(await B.idbPut(CFG, c)) || !(await B.idbPut(META, m))) throw new SyncError('This device could not save the connection.', 'storage');
      cfg = c;
      meta = m;
      ['sync-token', 'sync-pass', 'sync-pass2'].forEach((id) => ($(id).value = ''));
      say('');
      await sync({ manual: true });
    } catch (err) {
      if (!(err instanceof SyncError)) console.warn('Sync connect failed:', err);
      say(err instanceof SyncError ? err.message : 'Could not connect.');
    } finally {
      btn.disabled = false;
      render();
    }
  }

  async function disconnect() {
    if (!global.confirm('Stop syncing on this device?\n\nThe access key is removed from this device. Your flights stay here and in the online copy.')) return;
    clearTimeout(timer);
    cfg = null;
    meta = null;
    await B.idbDelete(CFG);
    await B.idbDelete(META);
    setStatus('off', 'Not connected');
  }

  async function resolveDeletes(del) {
    if (del) return sync({ allowDeletes: true, manual: true });
    // Bring back: forget that this device had them, so they arrive again as new
    const local = gather(!!meta.crew);
    Object.keys(meta.base).forEach((id) => {
      if (id[0] === 'H' && meta.base[id] !== null && !local.has(id)) delete meta.base[id];
    });
    await B.idbPut(META, meta);
    return sync({ manual: true });
  }

  /* ---------- UI ---------- */
  function when() {
    if (!meta || !meta.at) return 'never';
    const d = new Date(meta.at);
    const p = (n) => String(n).padStart(2, '0');
    const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
    return d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10) ? time : `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${time}`;
  }
  function summary() {
    if (!cfg) return '';
    const wait = status.pending ? ` • ${status.pending} change${status.pending === 1 ? '' : 's'} waiting` : '';
    return `Last synced ${when()}${wait}`;
  }
  function render() {
    if (B && B.onStatus) B.onStatus();
    const on = !!cfg;
    const head = $('btn-sync-head');
    if (head) {
      const lv = status.level === 'ok' && status.pending ? 'wait' : status.level;
      const say = { off: 'not connected', busy: 'syncing', ok: 'up to date', wait: 'changes waiting', deletes: 'needs your decision', error: 'stopped' }[lv];
      head.className = `btn btn-sync-head is-${lv}`;
      head.setAttribute('aria-label', `Sync devices: ${say}`);
      head.title = on ? `Sync: ${say}. ${summary()}` : 'Sync devices: tap to set up';
    }
    if (!$('sync-setup')) return;
    $('sync-setup').hidden = on;
    $('sync-live').hidden = !on;
    const chip = $('sync-chip');
    const word = { off: 'OFF', busy: 'SYNCING', ok: status.pending ? 'WAITING' : 'SYNCED', wait: 'WAITING', deletes: 'YOUR DECISION', error: 'STOPPED' };
    chip.textContent = word[status.level];
    chip.className = `sync-chip mono is-${status.level === 'ok' && status.pending ? 'wait' : status.level}`;
    if (on) {
      $('sync-where').textContent = cfg.repo;
      $('sync-when').textContent = summary();
      $('sync-note').textContent = status.level === 'busy' ? 'Syncing…' : status.text;
      $('sync-crew').disabled = status.level === 'busy';
      if (status.level !== 'busy') $('sync-crew').checked = !!meta.crew;
      $('sync-deletes').hidden = status.level !== 'deletes';
      $('btn-sync-now').disabled = status.level === 'busy';
    }
    const line = $('sync-modal-status');
    if (line) {
      line.hidden = !on;
      $('btn-sync-modal-now').hidden = !on;
      line.textContent = on ? `${summary()}${status.text && status.level !== 'busy' ? ` • ${status.text}` : ''}` : '';
    }
  }

  async function init(bridge) {
    B = bridge;
    const c = await B.idbGet(CFG);
    const m = await B.idbGet(META);
    if (c && c.key && c.token && c.repo && m && isObj(m.base)) {
      cfg = c;
      meta = m;
    }
    const on = (id, f) => $(id) && $(id).addEventListener('click', f);
    on('btn-sync-connect', connect);
    on('btn-sync-now', () => sync({ manual: true }));
    // Header icon: sync now, or open SETT 5F when there is something to set up or decide
    on('btn-sync-head', () => (cfg && !['deletes', 'error'].includes(status.level) ? sync({ manual: true }) : B.openPanel()));
    on('btn-sync-modal-now', () => sync({ manual: true }));
    on('btn-sync-off', disconnect);
    on('btn-sync-del-yes', () => resolveDeletes(true));
    on('btn-sync-del-no', () => resolveDeletes(false));
    if ($('sync-crew')) $('sync-crew').addEventListener('change', (e) => sync({ manual: true, crewChoice: e.target.checked }));
    setStatus(cfg ? 'ok' : 'off', cfg ? '' : 'Not connected');
    document.addEventListener('visibilitychange', () => {
      if (cfg && document.visibilityState === 'visible' && status.level !== 'deletes') sync();
    });
    global.addEventListener('online', () => cfg && status.level !== 'deletes' && sync());
    setInterval(() => cfg && document.visibilityState === 'visible' && !['deletes', 'error'].includes(status.level) && sync(), 5 * 60000);
    if (cfg) setTimeout(() => sync(), 1500);
  }

  global.FltSync = { init, changed, sync, summary, connected: () => !!cfg, status: () => Object.assign({}, status), _test: { merge, hash, seal, unseal, deriveKey, readEnvelope, parseRepo } };
})(window);
