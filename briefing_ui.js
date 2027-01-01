/**
 * FltSumm: OFP tab panels 1A-1F for the flight package read by briefing.js.
 *
 * The package text is kept on this device only (IndexedDB, newest 6 flights) and is analysed again
 * each time it is shown, so actual OUT / OFF times move every weather and NOTAM window with the flight.
 */
(function () {
  'use strict';

  const E = window.BriefingEngine;
  const STORE = 'fltsumm_briefings_v1';
  const ALLOW_KEY = 'fltsumm_briefing_allow_v1';
  const KEEP = 6;
  const PANELS = { brief: 'panel-brief', wx: 'panel-brief-wx', route: 'panel-brief-route', notam: 'panel-brief-notam', fuel: 'panel-brief-fuel', div: 'panel-brief-div' };
  const { z, dz, kg } = E.fmt;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LV = ['neutral', 'neutral', 'caution', 'warning'];

  let bridge = null;
  let store = null;
  let loading = null;
  let allow = {};
  const ui = { key: '', sig: '', view: 'key', q: '', block: '', pkg: null, A: null };

  /* ---------------------------------------------------------------- storage */
  function loadStore() {
    if (store) return Promise.resolve(store);
    if (!loading) {
      loading = bridge.idbGet(STORE).then((v) => {
        store = Object.assign({}, v && typeof v === 'object' ? v : {}, store || {});
        return store;
      });
    }
    return loading;
  }

  const keyOf = (pkg) => `${pkg.flight}|${pkg.dep.icao}|${pkg.dest.icao}|${pkg.std}`;

  /** Take a new package. Returns { key, pkg } or null when the text is not a readable package. */
  function attach(text, meta) {
    if (!text || !E.looksLikeOfp(text)) return null;
    let pkg;
    try {
      pkg = E.parse(text, meta);
    } catch (err) {
      console.warn('Flight package analysis failed:', err);
      return null;
    }
    // A plain OFP page with no weather, NOTAM or navigation log is not worth six empty panels
    if (!pkg.ok || (!pkg.points.length && !pkg.wx.airports.length && !pkg.notams.length)) return null;
    const key = keyOf(pkg);
    // The text box holds only the first 12 pages: re-parsing it must not replace the full package
    const held = !meta.pageCount && store && store[key];
    if (held && held.text.length > text.length) {
      if (ui.key !== key) ui.pkg = null;
      return { key };
    }
    const rec = { text: E.storageText(text), meta: { pageCount: meta.pageCount || 0, imagePages: meta.imagePages || [] }, head: headLine(text), at: Date.now() };
    loadStore().then(() => {
      store[key] = rec;
      Object.keys(store).sort((a, b) => store[b].at - store[a].at).slice(KEEP).forEach((k) => delete store[k]);
      bridge.idbPut(STORE, store);
    });
    ui.key = key;
    ui.sig = '';
    ui.pkg = pkg;
    ui.block = '';
    ui.q = '';
    ui.view = 'key';
    return { key, pkg };
  }

  // The page header holds the flight and date; it is stripped from the stored text, so keep one copy
  const headLine = (text) => (/^.*\b[A-Z0-9]{2,3}\s?\d{1,4}[A-Z]?\/\d{1,2}[A-Za-z]{3}\d{2}\/\d{4}\/[A-Z]{3}-[A-Z]{3}.*$/m.exec(text.replace(/\f/g, '\n')) || [''])[0].trim();

  /* ---------------------------------------------------------------- refresh */
  function hide() {
    Object.values(PANELS).forEach((id) => {
      const p = $(id);
      if (p) p.hidden = true;
    });
    ui.key = '';
    ui.sig = '';
    ui.pkg = null;
    ui.A = null;
  }

  function near(hhmm, ref) {
    const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
    if (!m) return null;
    const d = new Date(ref);
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +m[1], +m[2]);
    return [t - 864e5, t, t + 864e5].sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0];
  }

  /** Called on every app render: cheap unless the flight or its actual times changed. */
  function refresh(key, times) {
    if (!bridge) return;
    if (!key) {
      if (ui.key || ui.pkg) hide();
      return;
    }
    const sig = JSON.stringify([key, times.out, times.off, allow]);
    if (sig === ui.sig) return;
    ui.sig = sig;
    if (ui.pkg && ui.key === key) {
      render(times);
      return;
    }
    ui.key = key;
    ui.pkg = null;
    loadStore().then(() => {
      if (ui.key !== key || ui.pkg) return;
      const rec = store[key];
      if (!rec) {
        hide();
        ui.sig = sig; // analysed copy no longer on this device: do not look again each render
        return;
      }
      ui.pkg = E.parse(`${rec.head}\n${rec.text}`, rec.meta);
      ui.block = '';
      render(times);
    });
  }

  function render(times) {
    const pkg = ui.pkg;
    try {
      ui.A = E.analyse(pkg, { outMs: near(times.out, pkg.std), offMs: near(times.off, pkg.std), allow });
    } catch (err) {
      console.warn('Flight package analysis failed:', err);
      hide();
      const p = $(PANELS.brief);
      if (p) {
        p.hidden = false;
        $('brief-body').innerHTML = '<div class="rst-callout is-warning"><b>The package analysis did not run.</b> Brief from the original PDF.</div>';
      }
      return;
    }
    Object.values(PANELS).forEach((id) => ($(id).hidden = false));
    renderBrief();
    renderWx();
    renderRoute();
    renderNotams();
    renderFuel();
    renderDiv();
  }

  function setMini(id, items) {
    const panel = $(id);
    const group = panel.querySelector('.panel-heading-group');
    let box = panel.querySelector('.panel-mini');
    if (!box) {
      box = document.createElement('div');
      box.className = 'panel-mini';
      group.after(box);
    }
    box.innerHTML = items.map(([t, lv]) => chip(t, lv)).join('');
  }
  const chip = (t, lv) => `<span class="rst-chip mono is-${lv || 'neutral'}">${esc(t)}</span>`;
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  /* ---------------------------------------------------------------- 1A */
  function ranges(pages) {
    const out = [];
    pages.forEach((p) => {
      const l = out[out.length - 1];
      if (l && l[1] === p - 1) l[1] = p;
      else out.push([p, p]);
    });
    return out.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(', ');
  }

  function renderBrief() {
    const { pkg, A } = ui;
    const T = A.times;
    const n = (lv) => A.threats.filter((t) => t.lv === lv).length;
    const head = [
      `${pkg.flight} ${pkg.dep.iata}–${pkg.dest.iata}`, pkg.type, pkg.ofp ? `OFP ${pkg.ofp.no}` : '',
      `OFF ${z(T.off)}${T.actual ? '' : ' plan'}`, `LDG ${z(T.eta)}`, `ON BLKS ${z(T.onBlocks)}`
    ].filter(Boolean);
    const row = (t) => `
      <li class="brf-threat is-${LV[t.lv]}">
        <span class="brf-phase mono">${esc(t.phase)}</span>
        <div class="brf-threat-body">
          <b>${esc(t.title)}</b>
          <p>${esc(t.detail)}</p>
          ${t.action ? `<p class="brf-do">${esc(t.action)}</p>` : ''}
        </div>
        <button type="button" class="btn btn-sm" data-brf-go="${t.go}" aria-label="Show details: ${esc(t.title)}">Show</button>
      </li>`;
    const m = pkg.meta || {};
    const read = [
      pkg.fuel.block ? 'fuel table' : '', pkg.points.length ? `${pkg.points.length} waypoints` : '',
      `${pkg.wx.airports.length} airports' weather`, count(pkg.wx.sigmets.length, 'SIGMET'),
      `${pkg.notams.length} of ${pkg.notamCheck.expected} NOTAMs`, pkg.raim ? `${pkg.raim.rows} RAIM checks` : ''
    ].filter(Boolean).join(', ');
    const warn = pkg.gaps.concat(A.caveats);
    $('brief-body').innerHTML = `
      <div class="rst-meta">${head.map((t) => chip(t)).join('')}
        <button type="button" class="btn btn-sm" id="btn-brief-copy">Copy brief</button></div>
      ${A.threats.length ? `<ul class="brf-threats">${A.threats.map(row).join('')}</ul>` : '<div class="rst-callout is-ok">No threat found by the rules. Read the package as usual.</div>'}
      ${warn.length ? `<div class="rst-callout is-caution"><b>Before you rely on this</b><ul class="brf-list">${warn.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <p class="brf-note">Read: ${esc(read)}.${m.imagePages && m.imagePages.length ? ` <b>Not read: pages ${ranges(m.imagePages)}</b> (charts and satellite pictures: SIGWX, turbulence, winds). Look at them yourself.` : ''}
      Rule-based screening. The OFP, the full NOTAMs and your manuals decide.</p>`;
    setMini(PANELS.brief, [n(3) ? [`${n(3)} high`, 'warning'] : null, n(2) ? [`${n(2)} caution`, 'caution'] : null, [`LDG ${z(T.eta)}`]].filter(Boolean));
  }

  function briefText() {
    const { pkg, A } = ui;
    const T = A.times;
    const F = A.fuel;
    return [
      `${pkg.flight} ${pkg.dep.icao}-${pkg.dest.icao} ${pkg.type}  OFF ${z(T.off)} LDG ${z(T.eta)}`,
      '',
      'THREATS',
      ...A.threats.map((t) => `- [${t.phase}] ${t.title}. ${t.detail}${t.action ? ` > ${t.action}` : ''}`),
      '',
      F ? `FUEL: block ${kg(pkg.fuel.block.kg)}, minimum block ${kg(F.minBlock)}, suggested floor ${kg(F.floor)}` : '',
      ...pkg.gaps.concat(A.caveats).map((c) => `NOTE: ${c}`)
    ].join('\n').trim();
  }

  /* ---------------------------------------------------------------- 1B */
  const ROLE = { dep: 'Departure', dest: 'Destination', altn: 'Alternate' };

  function wxCard(o) {
    const f = o.fc;
    const now = f ? f.states[f.states.length - 1] : null;
    const usable = f && !f.none;
    const flags = o.flags.map((x) => chip(`${x.txt}${x.when === 'prevailing' ? '' : ` · ${x.when}`}`, LV[x.lv])).join('');
    const rwy = o.rwy && usable
      ? o.comp ? `<div class="brf-wind mono">RWY ${esc(o.rwy)}: ${o.comp.head >= 0 ? `head ${o.comp.head}` : `tail ${-o.comp.head}`} kt, cross ${o.comp.cross} kt${o.other ? ` · RWY ${esc(o.other.rwy)}: head ${o.other.head} kt` : ''}</div>`
        : now && now.wind && now.wind.dir === null ? `<div class="brf-wind mono">RWY ${esc(o.rwy)}: wind variable ${now.wind.spd} kt</div>` : ''
      : '';
    const raw = [o.metar ? `METAR ${o.metar.raw}` : '', ...o.tafs.map((t) => `TAF ${t.raw}`)].filter(Boolean);
    return `
      <article class="brf-card is-${o.weak ? 'caution' : LV[o.level]}">
        <header><span class="brf-role">${ROLE[o.role]}${o.filed ? ' (filed)' : ''}</span><b class="mono">${esc(o.iata || o.icao)}</b><span class="mono brf-at">${z(o.t)}</span></header>
        <div class="brf-cond mono">${usable ? esc(E.condText(now)) : 'No forecast for this time'}${f && f.none ? ' <span class="brf-note">(nearest TAF state)</span>' : ''}</div>
        ${usable ? f.temps.map((g) => `<div class="brf-temp mono">${esc(g.kind)} ${z(g.from).slice(0, 2)}–${z(g.to).slice(0, 2)}Z: ${esc(E.condText(g.own))}</div>`).join('') : ''}
        ${rwy}
        <div class="brf-chips">${flags || (usable && !o.weak ? chip('Weather: nothing flagged', 'ok') : '')}${(o.issues || []).filter((x) => !o.flags.some((y) => y.txt === x.txt)).map((x) => chip(x.txt, LV[x.sev])).join('')}</div>
        ${o.notes.map((t) => `<p class="brf-note">${esc(t)}</p>`).join('')}
        ${raw.length ? `<details class="brf-raw"><summary>METAR / TAF</summary><pre class="mono">${esc(raw.join('\n\n'))}</pre></details>` : ''}
      </article>`;
  }

  function renderWx() {
    const { A } = ui;
    const S = E.SCREEN;
    const cards = [A.dep, A.dest, ...A.altns];
    $('brief-wx-body').innerHTML = `
      <div class="brf-cards">${cards.map(wxCard).join('')}</div>
      <p class="brf-note">TAF used at your time ±1 h. Flagged when: visibility under ${S.visCaution} m, ceiling under ${S.ceilCaution} ft, wind ${S.wind} kt or gust ${S.gust} kt, crosswind ${S.cross} kt, thunderstorm. These are screening values, <b>not minima</b>. Winds are true, runway headings are rounded.</p>`;
    setMini(PANELS.wx, cards.slice(0, 3).map((o) => [`${o.iata || o.icao} ${o.weak ? 'no TAF' : o.level >= 2 ? o.flags[0].txt : 'wx OK'}`, o.weak ? 'caution' : o.level >= 2 ? LV[o.level] : 'ok']));
  }

  /* ---------------------------------------------------------------- 1C */
  function mapSvg() {
    const { pkg, A } = ui;
    const tk = pkg.track;
    if (tk.length < 3) return '';
    const alts = A.altns.filter((a, i) => !i || !a.alt.dist || a.alt.dist <= 400).map((a) => ({ a, p: posOf(a.icao) })).filter((x) => x.p);
    const sig = A.sigmets.filter((s) => s.poly);
    const box = tk.concat(alts.map((x) => x.p), ...sig.filter((s) => s.nm < 200).map((s) => s.poly));
    let [x1, x2, y1, y2] = [Math.min(...box.map((p) => p.lon)), Math.max(...box.map((p) => p.lon)), Math.min(...box.map((p) => p.lat)), Math.max(...box.map((p) => p.lat))];
    const pad = Math.max(x2 - x1, y2 - y1) * 0.05 + 0.2;
    x1 -= pad; x2 += pad; y1 -= pad; y2 += pad;
    const k = Math.cos(((y1 + y2) / 2) * Math.PI / 180);
    const W = 720;
    const H = Math.max(260, Math.min(640, (W * (y2 - y1)) / ((x2 - x1) * k)));
    const sc = Math.min(W / ((x2 - x1) * k), H / (y2 - y1));
    const X = (p) => (W - (x2 - x1) * k * sc) / 2 + (p.lon - x1) * k * sc;
    const Y = (p) => (H - (y2 - y1) * sc) / 2 + (y2 - p.lat) * sc;
    const pts = (l) => l.map((p) => `${X(p).toFixed(1)},${Y(p).toFixed(1)}`).join(' ');
    const used = [];
    const line = [];
    for (let i = 1; i < tk.length; i++) for (let j = 0; j <= 12; j++) line.push([X(tk[i - 1]) + ((X(tk[i]) - X(tk[i - 1])) * j) / 12, Y(tk[i - 1]) + ((Y(tk[i]) - Y(tk[i - 1])) * j) / 12]);
    const free = (x, y, w, any) => {
      if (x < 2 || x + w > W - 2 || used.some((u) => x < u.x + u.w + 3 && x + w + 3 > u.x && Math.abs(y - u.y) < 13)) return false;
      if (!any && line.some(([a, b]) => a > x - 2 && a < x + w + 2 && b > y - 11 && b < y + 3)) return false; // text over the route
      used.push({ x, y, w });
      return true;
    };
    const label = (p, t, cls) => {
      const main = cls === 'brf-m-main';
      const w = t.length * (main ? 8.2 : 7);
      const spots = [[8, 4], [-w - 8, 4], [-w / 2, -9], [-w / 2, 18]];
      for (const [dx, dy, any] of main ? spots.concat(spots.map((q) => [...q, true])) : spots) {
        const x = X(p) + dx;
        const y = Y(p) + dy;
        if (free(x, y, w, any)) return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${cls || ''}">${esc(t)}</text>`;
      }
      return '';
    };
    const dot = (p, r, cls) => `<circle cx="${X(p).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="${r}" class="${cls}"/>`;
    const top = [
      dot(tk[0], 5, 'brf-m-apt') + label(tk[0], pkg.dep.iata, 'brf-m-main'),
      dot(tk[tk.length - 1], 5, 'brf-m-apt') + label(tk[tk.length - 1], pkg.dest.iata, 'brf-m-main'),
      ...alts.map(({ a, p }) => dot(p, 4, `brf-m-altn is-${a.sev >= 2 ? LV[a.sev] : 'ok'}`) + label(p, a.iata || a.icao, 'brf-m-main'))
    ];
    const enr = A.enr.filter((o) => o.pos && o.off <= 250 && (o.era || (o.level >= 2 && o.off <= 150)) && !alts.some((x) => x.a.icao === o.icao)).map((o) => dot(o.pos, 3.5, `brf-m-altn is-${o.level >= 2 ? LV[o.level] : 'ok'}`) + label(o.pos, o.iata || o.icao));
    const fixes = tk.slice(1, -1).map((p) => dot(p, 2, 'brf-m-fix') + label(p, p.name));
    const volc = A.notams.filter((n) => n.active && n.tags[0] === 'VOLCANO' && n.geoPoint).map((n) => `<path d="M${X(n.geo[0])},${Y(n.geo[0]) - 6}l6,10h-12z" class="brf-m-volc"/>` + label(n.geo[0], (/^(\w+) VOLCANO/.exec(n.flat) || ['', 'VA'])[1]));
    const area = A.notams.filter((n) => n.shown && n.tags[0] === 'AIRSPACE' && n.geo && n.geo.length > 2).map((n) => `<polygon points="${pts(n.geo)}" class="brf-m-area"><title>${esc(n.id)}</title></polygon>`);
    const sg = sig.map((s) => {
      const c = s.poly.reduce((a, p) => ({ lat: a.lat + p.lat / s.poly.length, lon: a.lon + p.lon / s.poly.length }), { lat: 0, lon: 0 });
      const on = c.lat > y1 && c.lat < y2 && c.lon > x1 && c.lon < x2;
      return `<polygon points="${pts(s.poly)}" class="brf-m-sig is-${s.level >= 3 ? 'warning' : s.level === 2 ? 'caution' : 'off'}"><title>${esc(s.raw)}</title></polygon>${on ? label(c, `SIGMET ${s.no}`, 'brf-m-sigt') : ''}`;
    });
    return `
      <div class="rst-svg-wrap"><svg class="rst-svg brf-map" viewBox="0 0 ${W} ${Math.round(H)}" role="img" aria-label="Route map with SIGMET areas">
        ${area.join('')}${sg.join('')}
        <polyline points="${pts(tk)}" class="brf-m-route"/>
        ${top.join('')}${enr.join('')}${volc.join('')}${fixes.join('')}
      </svg></div>
      <p class="brf-note">North up, no coastline. Red or amber area: SIGMET on or near your route at your time. Grey: clear of it or not valid then. Dashed: active airspace NOTAM. Triangle: volcano NOTAM.</p>`;
  }
  const posOf = (icao) => {
    const a = window.AIRPORTS && window.AIRPORTS[icao];
    return a ? { lat: a[4], lon: a[5] } : null;
  };

  function renderRoute() {
    const { pkg, A } = ui;
    const sig = A.sigmets.map((s) => `
      <tr><td>${chip(s.level >= 3 ? 'ON ROUTE' : s.level === 2 ? (s.status2 === 'near' ? 'NEAR' : 'CHECK') : 'CLEAR', s.level ? LV[Math.max(2, s.level)] : 'ok')}</td>
        <td><b>${esc(E.phenText(s.phen))}</b> · ${esc(s.fir)} ${esc(s.no)}<div class="brf-note">${esc(s.say)}.${s.move ? ` ${esc(E.moveText(s.move))}.` : ''}</div>
        <details class="brf-raw"><summary>Text</summary><pre class="mono">${esc(s.raw)}</pre></details></td>
        <td class="mono">${dz(s.from)}–${z(s.to)}</td></tr>`).join('');
    const flagged = A.enr.filter((o) => o.era || (o.level >= 2 && o.off !== null && o.off <= 150)).sort((a, b) => b.era - a.era || a.t - b.t);
    const enr = flagged.map((o) => `
      <tr><td class="mono"><b>${esc(o.iata || o.icao)}</b>${o.era ? ' <span class="rst-chip is-advisory">ERA</span>' : ''}</td>
        <td class="mono">${z(o.t)}</td><td class="mono">${o.off === null ? '--' : `${o.off} NM`}</td>
        <td>${o.flags.filter((x) => x.lv >= 2).map((x) => chip(`${x.txt}${x.when === 'prevailing' ? '' : ` · ${x.when}`}`, LV[x.lv])).join(' ') || (o.weak ? chip('No TAF for this time', 'caution') : chip('OK', 'ok'))}</td></tr>`).join('');
    const late = A.enr.filter((o) => !flagged.includes(o)).length;
    const shear = pkg.points.reduce((m, p) => (p.shear !== null && p.shear > (m ? m.shear : -1) ? p : m), null);
    const L = A.levels;
    const comp = (v) => (v === 0 ? '0' : v > 0 ? `+${v}` : String(v).replace('-', '−'));
    $('brief-route-body').innerHTML = `
      ${mapSvg()}
      <h3 class="brf-h">SIGMETs in the package</h3>
      ${sig ? `<div class="rst-table-wrap"><table class="rst-table"><thead><tr><th>Route</th><th>Hazard</th><th>Valid</th></tr></thead><tbody>${sig}</tbody></table></div>` : `<p class="brf-note">${pkg.wx.sigExpected ? `${pkg.wx.sigExpected} listed but not readable: open the weather pages.` : 'None listed.'}</p>`}
      <h3 class="brf-h">Airspace boundaries</h3>
      <div class="brf-chips">${A.firs.map((f) => chip(`${f.icao} ${z(f.from)}–${z(f.to).slice(0, 4)}Z`)).join('') || '--'}</div>
      <h3 class="brf-h">Airports along the route</h3>
      ${enr ? `<div class="rst-table-wrap"><table class="rst-table"><thead><tr><th>Airport</th><th>Abeam</th><th>Off track</th><th>Forecast at that time</th></tr></thead><tbody>${enr}</tbody></table></div>` : ''}
      <p class="brf-note">${late} other en-route airports have nothing flagged at your time, or are over 150 NM away.</p>
      ${L && L.rows.length ? `<h3 class="brf-h">Mean wind by cruise level (kt, + tail)</h3>
      <div class="brf-chips">${chip(`OFP profile ${comp(L.plan)}`, 'advisory')}${L.rows.map((r) => chip(`FL${r.fl} ${comp(r.comp)}`, r.comp - L.plan >= 5 ? 'ok' : 'neutral')).join('')}</div>
      <p class="brf-note">Wind only, from the OFP wind table. It does not include the fuel cost of flying off the best level.${shear && shear.shear !== null ? ` Highest OFP shear index ${shear.shear} near ${esc(shear.name)}.` : ''}</p>` : ''}`;
    const hot = A.sigmets.filter((s) => s.level >= 2);
    setMini(PANELS.route, [hot.length ? [`SIGMET ${hot.map((s) => s.no).join(', ')} on route`, LV[hot[0].level]] : (pkg.wx.sigExpected || 0) > pkg.wx.sigmets.length || !pkg.wx.airports.length ? ['SIGMETs not read', 'caution'] : ['No SIGMET on route', 'ok']]);
  }

  /* ---------------------------------------------------------------- 1D */
  const SECT = { dep: 'Departure', toaltn: 'Take-off alternate', dest: 'Destination', altn: 'Alternate', area: 'Airspace', enr: 'En route' };

  function notamRow(n, open) {
    const when = `${dz(n.from)}${n.from < Date.UTC(new Date(ui.pkg.std).getUTCFullYear(), new Date(ui.pkg.std).getUTCMonth(), 1) ? ` ${new Date(n.from).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })}` : ''} to ${n.to ? `${dz(n.to)} ${new Date(n.to).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })}${n.est ? ' est' : ''}` : n.until}`;
    const more = n.company ? n.flat.replace(/^.*?SUBJECT\s*:\s*/, '').replace(n.title, '').trim() : '';
    return `
      <details class="brf-notam is-${n.active ? LV[n.level] : 'off'}"${open ? ' open' : ''}>
        <summary>
          <span class="brf-tags">${n.tags.map((t, i) => chip(t, !n.active ? 'neutral' : i ? 'advisory' : LV[n.level])).join('')}${n.active ? '' : chip(`not at your time: ${n.why}`)}${n.active && n.hoursInText ? chip('hours in text', 'caution') : ''}${n.nearest ? chip(`${n.nearest.nm} NM from ${n.nearest.at}`) : ''}</span>
          <span class="brf-ntitle">${esc(n.title)}${more ? ` <span class="brf-note">${esc(more.slice(0, 140))}${more.length > 140 ? ' …' : ''}</span>` : ''}</span>
        </summary>
        <pre class="mono">${esc(`${n.id}  ${when}\n${n.text}`)}</pre>
      </details>`;
  }

  function renderNotams() {
    const { pkg, A } = ui;
    const q = ui.q.trim().toUpperCase();
    const hit = (t) => !q || t.toUpperCase().includes(q);
    let list = A.notams.filter((n) => hit(`${n.id} ${n.place} ${n.flat}`));
    if (ui.view === 'key' && !q) list = list.filter((n) => n.shown);
    if (ui.view === 'co') list = list.filter((n) => n.company && n.role !== 'enr');
    const groups = [];
    for (const n of list) {
      let g = groups.find((x) => x.role === n.role && (n.role === 'area' || x.place === n.place));
      if (!g) {
        g = { role: n.role, place: n.place, items: [] };
        groups.push(g);
      }
      g.items.push(n);
    }
    const iata = (icao) => {
      const a = pkg.wx.airports.find((x) => x.icao === icao);
      return a ? `${a.iata} ` : '';
    };
    const html = groups.map((g) => {
      g.items.sort((a, b) => b.active - a.active || b.level - a.level || b.from - a.from);
      const name = g.role === 'area' ? 'Airspace, volcanoes and flow' : `${SECT[g.role] || ''} ${iata(g.place)}${g.place}`;
      const rows = g.items.map((n) => notamRow(n)).join('');
      return ui.view === 'all' && !q
        ? `<details class="brf-group"><summary><b>${esc(name)}</b> <span class="brf-note">${g.items.length}</span></summary>${rows}</details>`
        : `<h3 class="brf-h">${esc(name)}</h3>${rows}`;
    }).join('');
    const crew = ui.view === 'co' ? pkg.crewAlerts.filter((c) => hit(`${c.id} ${c.text}`)) : [];
    const now = Date.now();
    const safety = ui.view === 'co' && !q && pkg.safety.length
      ? `<h3 class="brf-h">Flight safety alerts attached</h3>${pkg.safety.map((s) => `<p class="brf-note"><b>${esc(s.title)}</b> · ${esc(s.ref)} · ${esc(s.date)}${s.valid && s.valid < now ? ` · validity ended ${esc(s.validText)}` : ''}</p>`).join('')}` : '';
    const C = A.notamCount;
    const btn = (v, t) => `<button type="button" class="btn btn-sm${ui.view === v ? ' btn-primary' : ''}" data-brf-view="${v}" aria-pressed="${ui.view === v}">${t}</button>`;
    $('brief-notam-body').innerHTML = `
      <div class="brf-filter">${btn('key', `Key ${C.shown}`)}${btn('co', `INTAM ${A.notams.filter((n) => n.company && n.role !== 'enr').length + pkg.crewAlerts.length}`)}${btn('all', `All ${C.total}`)}
        <input type="search" id="brief-notam-q" class="input-control" placeholder="Search: RWY 06, TWY D, CO56" value="${esc(ui.q)}" autocomplete="off" aria-label="Search NOTAMs"></div>
      <div id="brief-notam-list">${html || (crew.length ? '' : '<p class="brf-note">Nothing matches.</p>')}
      ${crew.length ? `<h3 class="brf-h">Crew alerts (all flights)</h3>${crew.map((c) => `<details class="brf-notam is-neutral"><summary><span class="brf-tags">${chip(c.id)}</span><span class="brf-ntitle">${esc(c.title)}</span></summary><pre class="mono">${esc(c.text)}</pre></details>`).join('')}` : ''}${safety}</div>
      <p class="brf-note">${ui.view === 'key' ? `Key shows ${C.shown} of ${C.total}: items active at your time that the rules rate important. Routine taxiway, stand and crane items are under All.` : 'Every item opens to its full text.'} Sorting is by keyword rules and can miss something: scan All for departure and destination.</p>`;
    setMini(PANELS.notam, [[`${C.shown} key of ${C.total}`, A.notams.some((n) => n.shown && n.level >= 3) ? 'warning' : C.shown ? 'caution' : 'ok']]);
  }

  /* ---------------------------------------------------------------- 1E */
  function renderFuel() {
    const { pkg, A } = ui;
    const f = pkg.fuel;
    const F = A.fuel;
    if (!F) {
      $('brief-fuel-body').innerHTML = '<div class="rst-callout is-caution">The fuel table could not be read. Use the OFP.</div>';
      setMini(PANELS.fuel, [['Not read', 'caution']]);
      return;
    }
    const over = f.block.kg - F.floor;
    const cap = f.possExtra && F.short > f.possExtra.kg;
    const say = F.short
      ? `<div class="rst-callout is-warning"><b>Suggest ${kg(F.short)} PIC extra: order ${kg(F.floor)} block.</b><div class="rst-callout-sub">The OFP block of ${kg(f.block.kg)} does not cover the allowances below.${cap ? ` That is more than POSS EXTRA (${kg(f.possExtra.kg)}): talk to dispatch.` : ''}</div></div>`
      : `<div class="rst-callout is-ok"><b>OFP block ${kg(f.block.kg)} covers it. No extra suggested.</b><div class="rst-callout-sub">${F.tanker && F.tanker.kg ? `The margin comes from ${kg(F.tanker.kg)} of tankering. ` : ''}If the block is cut for any reason, suggested floor: <b>${kg(F.floor)}</b> (${kg(over)} less).</div></div>`;
    const input = (x) => (x.mins === null ? '--' : `<input type="number" class="input-control brf-mins mono" min="0" max="120" step="1" inputmode="numeric" value="${x.mins}" data-brf-allow="${x.key}" aria-label="Minutes for ${esc(x.label)}"> min`);
    const line = (a, b, c, cls) => `<tr class="${cls || ''}"><td>${a}</td><td class="mono">${b}</td><td class="mono brf-num">${c}</td></tr>`;
    const notes = [];
    if (f.minSector && Math.abs(f.minSector.kg - F.req) <= 100 && F.taxi) notes.push(`The OFP "Minimum Sector Fuel" of ${kg(f.minSector.kg)} is a <b>take-off</b> figure. Minimum at the gate is ${kg(F.minBlock)} with taxi.`);
    if (f.possExtra) notes.push(`POSS EXTRA ${kg(f.possExtra.kg)}${F.room.length ? `; weight room is ${kg(F.room[0][1])} (${F.room[0][0]})` : ''}.${F.tankLimited ? ' Weight is not the limit, so it is probably tank capacity (app\'s inference).' : ''}`);
    if (f.next) notes.push(F.spare >= 200
      ? `Tankering for ${esc(f.next.flight)}: about ${kg(F.spare)} spare on blocks at ${esc(pkg.dest.iata)} after its ${kg(f.next.needKg)}.`
      : `Tankering for ${esc(f.next.flight)} has <b>${F.spare >= 0 ? `only about ${kg(F.spare)} spare` : `a shortfall of about ${kg(-F.spare)}`}</b> (OFP needs are rounded to 100 kg). If you use holding or contingency fuel, expect to refuel at ${esc(pkg.dest.iata)}. Warn the station early.`);
    if (F.carryCost) notes.push(`Carrying the ${kg(F.tanker.kg)} burns about ${kg(F.carryCost)}. It pays only if fuel at ${esc(pkg.dest.iata)} costs over ${Math.round((F.breakEven - 1) * 100)}% more than at ${esc(pkg.dep.iata)} (estimate from the OFP ±3.0 t figures).`);
    if (f.ldw) notes.push(`Landing weight ${kg(f.ldw.est)}, ${kg(f.ldw.max - f.ldw.est)} under the limit.`);
    $('brief-fuel-body').innerHTML = `
      ${say}
      <div class="rst-table-wrap"><table class="rst-table brf-fuel"><thead><tr><th>Build-up</th><th>Time</th><th class="brf-num">Fuel</th></tr></thead><tbody>
        ${f.required.filter((r) => r.kg).map((r) => line(`${esc(r.label)}${r.apt ? ` ${esc(r.apt)}` : ''}`, hhmm(r.mins), kg(r.kg))).join('')}
        ${f.taxi ? line(`Taxi ${esc(f.taxi.apt)}`, hhmm(f.taxi.mins), kg(f.taxi.kg)) : ''}
        ${line('<b>Minimum block</b>', '', `<b>${kg(F.minBlock)}</b>`, 'brf-sum')}
        ${F.allow.map((x) => line(`${esc(x.label)}<div class="brf-note">${esc(x.why)}</div>`, input(x), `+${kg(x.kg)}`)).join('') || line('No threat allowance needed', '', '0 kg')}
        ${line('<b>Suggested floor</b> (rounded up)', '', `<b>${kg(F.floor)}</b>`, 'brf-sum')}
        ${line('OFP block', '', kg(f.block.kg))}
      </tbody></table></div>
      <p class="brf-note">Minutes are the app's planning allowances, not OM-A figures: change them to suit. Burn rates are from this OFP (cruise ${Math.round(F.cruise)} kg/min, hold ${Math.round(F.holdRate)} kg/min).</p>
      <h3 class="brf-h">Try a block figure</h3>
      <div class="brf-try"><input type="number" id="brief-block" class="input-control mono" inputmode="numeric" step="100" min="0" value="${esc(ui.block || f.block.kg)}" aria-label="Block fuel to try, in kg"><span>kg</span></div>
      <div id="brief-block-out">${tryHtml()}</div>
      <h3 class="brf-h">Worth knowing</h3>
      <ul class="brf-list">${notes.map((t) => `<li>${t}</li>`).join('')}</ul>
      <details class="brf-raw"><summary>OFP arithmetic check: ${F.checks.every((c) => c.ok) ? 'all agree' : 'does NOT agree'}</summary><ul class="brf-list">${F.checks.map((c) => `<li>${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul></details>`;
    setMini(PANELS.fuel, [F.short ? [`+${kg(F.short)} suggested`, 'warning'] : [`Block ${kg(f.block.kg)} OK`, 'ok'], [`Floor ${kg(F.floor)}`]]);
  }
  const hhmm = (m) => (m === null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);

  function tryHtml() {
    const { pkg, A } = ui;
    const w = E.whatIf(A, Number(ui.block || pkg.fuel.block.kg));
    if (!w) return '<p class="brf-note">Enter a block figure in kg.</p>';
    const bad = [];
    if (w.belowMin) bad.push(['Below the OFP minimum block', 'warning']);
    else if (w.belowFloor) bad.push(['Below the suggested floor', 'caution']);
    if (w.towRoom !== null && w.towRoom < 0) bad.push([`TOW over by ${kg(-w.towRoom)}`, 'warning']);
    if (w.ldwRoom !== null && w.ldwRoom < 0) bad.push([`Landing weight over by ${kg(-w.ldwRoom)}`, 'warning']);
    if (w.overTank) bad.push(['More than POSS EXTRA', 'warning']);
    return `
      <div class="brf-chips">
        ${w.tow ? chip(`TOW ${kg(w.tow)}`) : ''}${w.ldw ? chip(`LDW ${kg(w.ldw)}`) : ''}${chip(`Fuel at ${pkg.dest.iata} ${kg(w.arr)}`)}
        ${w.holdMins === null ? '' : chip(w.holdMins < 0 ? 'Under minimum diversion fuel' : `Hold ${E.fmt.hm(w.holdMins)} before minimum diversion fuel`, w.holdMins < 0 ? 'warning' : 'advisory')}
        ${bad.map(([t, l]) => chip(t, l)).join('')}
      </div>
      <p class="brf-note">Hold time counts contingency and OFP holding fuel as available. Trip burn adjusted with the OFP ±3.0 t figures.</p>`;
  }

  /* ---------------------------------------------------------------- 1F */
  function renderDiv() {
    const { pkg, A } = ui;
    const F = A.fuel;
    const T = A.times;
    const alts = A.altns.filter((a) => a.alt.dist).map((a) => `
      <tr><td class="mono"><b>${esc(a.iata || a.icao)}</b>${a.filed ? ' <span class="rst-chip is-advisory">FILED</span>' : ''}<div class="brf-note">${esc(a.alt.via)}</div></td>
        <td class="mono">${String(a.alt.trk).padStart(3, '0')}° ${a.alt.dist} NM<div class="brf-note">FL${a.alt.fl}, MORA ${a.alt.mora}</div></td>
        <td class="mono">${hhmm(a.alt.mins)}<div class="brf-note">ETA ${z(a.t)}</div></td>
        <td class="mono">${kg(a.alt.kg)}${pkg.fuel.finalRsv ? `<div class="brf-note">min div ${kg(a.alt.kg + pkg.fuel.finalRsv.kg)}</div>` : ''}</td>
        <td>${a.issues.length ? a.issues.map((x) => chip(x.txt, LV[x.sev])).join(' ') : chip('Nothing flagged', 'ok')}</td></tr>`).join('');
    const pick = /^(T-O-C|T-O-D)$|^SETP/;
    const gates = F && F.gates ? F.gates.filter((g, i, l) => pick.test(g.name) || i === l.length - 1 || (pkg.firs.some((x) => pkg.points[x.idx] && pkg.points[x.idx].name === g.name)) || (g.fl && i && l[i - 1].fl && l[i - 1].fl !== g.fl)) : [];
    const gRows = gates.map((g) => `<tr><td class="mono"><b>${esc(g.name)}</b></td><td class="mono">${z(g.t)}</td><td class="mono brf-num">${kg(g.plan)}</td><td class="mono brf-num"><b>${kg(g.min)}</b></td><td class="mono brf-num">${g.mora ? `${g.mora}00 ft` : '--'}</td></tr>`).join('');
    const etp = pkg.setps.map((s) => `<tr><td class="mono"><b>${esc(s.a)} / ${esc(s.b)}</b></td><td class="mono">${z(T.off + s.mins * 6e4)}</td><td class="mono">${hhmm(s.divMins)}</td><td class="mono brf-num">${kg(s.need)}</td><td class="mono brf-num">${kg(s.fob)}</td></tr>`).join('');
    const facts = [
      ['Schedule', T.slack >= 0 ? `On blocks ${z(T.onBlocks)}, ${T.slack} min before STA` : `On blocks ${z(T.onBlocks)}, ${-T.slack} min after STA`],
      ['Runways planned', [pkg.depRwy && `${pkg.dep.iata} ${pkg.depRwy}${pkg.sid ? ` ${pkg.sid}` : ''}`, pkg.arrRwy && `${pkg.dest.iata} ${pkg.arrRwy}${pkg.star ? ` ${pkg.star}` : ''}`].filter(Boolean).join(' · ')],
      ['Levels', pkg.levels], ['Cost index', pkg.ci], ['Average ISA', pkg.isa.replace('P', '+').replace('M', '−')],
      ['Take-off alternate', pkg.toAltn], ['EDTO', pkg.edto], ['MEL / CDL', pkg.mel || 'None on the OFP (check the tech log)'],
      ['Terrain', pkg.terrain.length && pkg.terrain.every((t) => /NO LIMITATIONS/.test(t)) ? 'DD and DP checks: no limitations' : pkg.terrain.join('; ')],
      ['RAIM', pkg.raim ? (pkg.raim.outages.length ? `${pkg.raim.outages.length} outage(s)` : `No outages (${pkg.raim.rows} checks)`) : 'Not in the package'],
      ['Overflight permits', pkg.permits.join('; ')], ['Slot', pkg.slot]
    ].filter(([, v]) => v);
    $('brief-div-body').innerHTML = `
      ${alts ? `<h3 class="brf-h">From ${esc(pkg.dest.iata)} to</h3><div class="rst-table-wrap"><table class="rst-table"><thead><tr><th>Alternate</th><th>Track</th><th>Time</th><th>Fuel</th><th>At that time</th></tr></thead><tbody>${alts}</tbody></table></div>` : ''}
      ${gRows ? `<h3 class="brf-h">Minimum fuel on the way</h3><div class="rst-table-wrap"><table class="rst-table"><thead><tr><th>Fix</th><th>ETO</th><th class="brf-num">Plan</th><th class="brf-num">Minimum</th><th class="brf-num">MORA</th></tr></thead><tbody>${gRows}</tbody></table></div>
      <p class="brf-note">Minimum = planned burn from there + minimum diversion fuel (${kg(pkg.fuel.minDiv.kg)}). Below it, you land at ${esc(pkg.dest.iata)} with less than alternate + final reserve.</p>` : ''}
      ${etp ? `<h3 class="brf-h">Equal-time points</h3><div class="rst-table-wrap"><table class="rst-table"><thead><tr><th>Between</th><th>ETO</th><th>Time to either</th><th class="brf-num">Needed</th><th class="brf-num">On board</th></tr></thead><tbody>${etp}</tbody></table></div>` : ''}
      <h3 class="brf-h">Release facts</h3>
      <dl class="brf-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
    const a0 = A.altns[0];
    setMini(PANELS.div, a0 ? [[`${a0.iata || a0.icao} ${a0.issues.length ? a0.issues[0].txt : 'OK'}`, a0.sev ? LV[a0.sev] : 'ok']] : []);
  }

  /* ---------------------------------------------------------------- events */
  function go(name) {
    const panel = $(PANELS[name]);
    if (!panel) return;
    const t = panel.querySelector('.panel-collapse-btn[aria-expanded="false"]');
    if (t) t.click();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function bind() {
    const root = $('tab-ofp');
    root.addEventListener('click', (e) => {
      const g = e.target.closest('[data-brf-go]');
      if (g) return go(g.getAttribute('data-brf-go'));
      const v = e.target.closest('[data-brf-view]');
      if (v) {
        ui.view = v.getAttribute('data-brf-view');
        ui.q = '';
        return renderNotams();
      }
      if (e.target.closest('#btn-brief-copy')) {
        const text = briefText();
        const ok = () => bridge.showToast('Brief copied.');
        const no = () => bridge.showToast('Copy is not available in this browser.');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, no);
        else no();
      }
      return undefined;
    });
    root.addEventListener('input', (e) => {
      if (e.target.id === 'brief-notam-q') {
        ui.q = e.target.value;
        const at = e.target.selectionStart;
        renderNotams();
        const el = $('brief-notam-q');
        el.focus();
        try {
          el.setSelectionRange(at, at);
        } catch (_) {
          /* not supported on this input type */
        }
      } else if (e.target.id === 'brief-block') {
        ui.block = e.target.value;
        $('brief-block-out').innerHTML = tryHtml();
      }
    });
    root.addEventListener('change', (e) => {
      const k = e.target.getAttribute && e.target.getAttribute('data-brf-allow');
      if (!k) return;
      const v = Math.round(Number(e.target.value));
      if (e.target.value === '' || !(v >= 0 && v <= 120)) delete allow[k];
      else allow[k] = v;
      try {
        localStorage.setItem(ALLOW_KEY, JSON.stringify(allow));
      } catch (_) {
        /* optional preference */
      }
      bridge.rerender();
    });
    // Enter in these fields must not submit the flight form
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('#brief-notam-q, #brief-block, [data-brf-allow]')) {
        e.preventDefault();
        e.target.blur();
      }
    });
  }

  function init(b) {
    bridge = b;
    try {
      allow = JSON.parse(localStorage.getItem(ALLOW_KEY) || '{}') || {};
    } catch (_) {
      allow = {};
    }
    bind();
    loadStore();
  }

  window.BriefingApp = { init, attach, refresh, go };
})();
