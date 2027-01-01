/**
 * FltSumm: flight package analyser (OFP + weather + NOTAM / INTAM).
 *
 * BriefingEngine (no DOM): reads a LIDO-style flight package and works out what matters at the time
 * the aircraft is there. Everything is rule-based and on-device. It never invents a limit: each line
 * comes from the package, and items the rules cannot judge are left visible, not dropped.
 *
 *   parse(text, meta)      package text -> structured data
 *   analyse(pkg, ctx)      data + times  -> threats, weather, SIGMET, NOTAM and fuel findings
 */
(function (global) {
  'use strict';

  const MIN = 60000;
  const HOUR = 60 * MIN;
  const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

  /** Screening values: they decide what gets highlighted. They are NOT operating minima. */
  const SCREEN = { visCaution: 5000, visWarn: 1500, ceilCaution: 1000, ceilWarn: 500, wind: 20, gust: 25, cross: 15, tail: 3, nearNm: 60 };

  const toMins = (hhmm) => {
    const m = /^(\d{1,2}):?(\d{2})$/.exec(hhmm || '');
    return m ? +m[1] * 60 + +m[2] : null;
  };
  const num = (v) => (v === undefined || v === null || v === '' ? null : Number(String(v).replace(/,/g, '')));
  const z = (ms) => {
    const d = new Date(ms);
    return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
  };
  const dz = (ms) => `${String(new Date(ms).getUTCDate()).padStart(2, '0')}/${z(ms)}`;
  const kg = (n) => `${Math.round(n).toLocaleString('en-US')} kg`;
  const hm = (mins) => `${Math.floor(mins / 60)}h${String(Math.round(mins % 60)).padStart(2, '0')}`;
  const overlap = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;

  /* ---------------------------------------------------------------- geometry */
  const RAD = Math.PI / 180;
  function distNm(a, b) {
    const dLat = (b.lat - a.lat) * RAD;
    const dLon = (b.lon - a.lon) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b) {
    const dLon = (b.lon - a.lon) * RAD;
    const y = Math.sin(dLon) * Math.cos(b.lat * RAD);
    const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  function inPolygon(p, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if (a.lat > p.lat !== b.lat > p.lat && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) inside = !inside;
    }
    return inside;
  }
  /** Distance (NM) from a point to a segment, on a local flat projection. */
  function segDistNm(p, a, b) {
    const k = Math.cos(p.lat * RAD) * 60;
    const ax = (a.lon - p.lon) * k, ay = (a.lat - p.lat) * 60;
    const bx = (b.lon - p.lon) * k, by = (b.lat - p.lat) * 60;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  }
  function polyDistNm(p, poly) {
    if (poly.length > 2 && inPolygon(p, poly)) return 0;
    if (poly.length === 1) return distNm(p, poly[0]);
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) best = Math.min(best, segDistNm(p, poly[i], poly[(i + 1) % poly.length]));
    return best;
  }
  function circle(c, r) {
    const out = [];
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * 2 * Math.PI;
      out.push({ lat: c.lat + (r / 60) * Math.cos(t), lon: c.lon + ((r / 60) * Math.sin(t)) / Math.cos(c.lat * RAD) });
    }
    return out;
  }
  /** "N0120 E10420", "N01 E104" (SIGMET order: hemisphere first, degrees + minutes). */
  function sigCoords(text) {
    return [...text.matchAll(/\b([NS])(\d{2})(\d{2})?\s*([EW])(\d{3})(\d{2})?\b/g)].map((m) => ({
      lat: (m[1] === 'S' ? -1 : 1) * (+m[2] + +(m[3] || 0) / 60),
      lon: (m[4] === 'W' ? -1 : 1) * (+m[5] + +(m[6] || 0) / 60)
    }));
  }
  /** NOTAM order: "171050N 1192005E", "1401N 12059E", "161906.03N 1211915.15E". */
  function notamCoords(text) {
    const conv = (s, degLen) => {
      const [i, f] = s.split('.');
      const d = +i.slice(0, degLen);
      const mm = +(i.slice(degLen, degLen + 2) || 0);
      const ss = i.length > degLen + 2 ? +(i.slice(degLen + 2) + (f ? `.${f}` : '')) : f ? +`0.${f}` * 60 : 0;
      return d + mm / 60 + ss / 3600;
    };
    return [...text.matchAll(/(\d{4}(?:\d{2})?(?:\.\d+)?)\s?([NS])\s?(\d{5}(?:\d{2})?(?:\.\d+)?)\s?([EW])/g)]
      .map((m) => ({ lat: (m[2] === 'S' ? -1 : 1) * conv(m[1], 2), lon: (m[4] === 'W' ? -1 : 1) * conv(m[3], 3) }))
      .filter((c) => Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180);
  }

  /* ---------------------------------------------------------------- package */
  function looksLikeOfp(text) {
    return /\bOFP\b/.test(text) && /(BLOCK FUEL|FUEL ORDER|FUEL ANALYSIS)/.test(text);
  }

  function cleanPages(text) {
    const pages = String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/^.*\b(PASSCODE|PASSWORD)\b.*$/gim, (l, k) => `${l.slice(0, l.toUpperCase().indexOf(k.toUpperCase()))}${k} (not stored)`)
      .split('\f')
      .map((p) =>
        p
          .split('\n')
          .filter((l) => !/^\s*Page\s+\d+\s+of\s+\d+\s*$/i.test(l) && !/^\s*[A-Z0-9]{2,3}\s?\d{1,4}[A-Z]?\/\d{1,2}[A-Za-z]{3}\d{2}\/\d{4}\/[A-Z]{3}-[A-Z]{3}\s*$/.test(l) && !/^\s*PAGE\s+\d+\s*\/\s*\d+\s*$/.test(l))
          .join('\n')
      );
    // PDF readers differ in the left margin they report; the section rules need it to be zero
    const margins = {};
    pages.forEach((p) => {
      const ind = p.split('\n').filter((l) => l.trim()).map((l) => l.search(/\S/));
      if (ind.length > 5) {
        const m = Math.min(...ind);
        margins[m] = (margins[m] || 0) + 1;
      }
    });
    const margin = Number(Object.keys(margins).sort((a, b) => margins[b] - margins[a])[0] || 0);
    const text1 = pages.join('\n');
    return margin ? text1.replace(new RegExp(`^ {1,${margin}}`, 'gm'), '') : text1;
  }

  /** Text held for a package: page furniture removed, device passwords masked. */
  const storageText = (text) => cleanPages(text);

  function between(text, from, to) {
    const a = text.search(from);
    if (a < 0) return '';
    const rest = text.slice(a);
    const b = to ? rest.slice(1).search(to) : -1;
    return b < 0 ? rest : rest.slice(0, b + 1);
  }

  function parse(raw, meta = {}) {
    const text = cleanPages(raw);
    const pkg = { meta, ok: looksLikeOfp(text), gaps: [] };
    const first = String(raw || '').replace(/\f/g, '\n');
    const head = /\b([A-Z0-9]{2,3})\s?(\d{1,4}[A-Z]?)\/(\d{1,2})([A-Za-z]{3})(\d{2})\/(\d{4})\/([A-Z]{3})-([A-Z]{3})\b/.exec(first);
    const stn = /\b([A-Z]{4})\/([A-Z]{3})\s+(\d{4})\s*UTC\s+([A-Z]{4})\/([A-Z]{3})\s+(\d{4})\s*UTC(?:\s+([A-Z]{4})\/([A-Z]{3}))?/.exec(text);
    const dt = head ? { d: +head[3], mo: MON[head[4].toUpperCase()], y: 2000 + +head[5] } : meta.date ? { d: +meta.date.slice(8), mo: +meta.date.slice(5, 7) - 1, y: +meta.date.slice(0, 4) } : null;
    if (!stn || !dt || dt.mo === undefined) {
      pkg.ok = false;
      return pkg;
    }
    const at = (hhmm) => Date.UTC(dt.y, dt.mo, dt.d, +hhmm.slice(0, 2), +hhmm.slice(2));
    pkg.flight = head ? `${head[1]}${head[2]}` : '';
    pkg.dep = { icao: stn[1], iata: stn[2] };
    pkg.dest = { icao: stn[4], iata: stn[5] };
    pkg.std = at(stn[3]);
    pkg.sta = at(stn[6]);
    if (pkg.sta <= pkg.std) pkg.sta += 24 * HOUR;
    const ty = new RegExp(`^\\s*([A-Z]\\d{1,2}[A-Z0-9]{1,2})\\s+${stn[1]}/`, 'm').exec(text);
    pkg.type = ty ? ty[1] : '';
    const comp = /OFP\s+([\d/]+)\s*\((\d{2})([A-Z]{3})(\d{2})\s+(\d{2}):?(\d{2})\)/.exec(text);
    if (comp) pkg.ofp = { no: comp[1], at: Date.UTC(2000 + +comp[4], MON[comp[3]], +comp[2], +comp[5], +comp[6]) };
    const bt = /BLK\s*TIME\s+FLT\s*TIME\s+(\d{1,2}:\d{2})\s*(?:HRS)?\s+(\d{1,2}:\d{2})/.exec(text);
    pkg.blockMins = bt ? toMins(bt[1]) : null;
    pkg.flightMins = bt ? toMins(bt[2]) : null;

    parseFuel(text, pkg);
    parseMisc(text, pkg);
    parseNavLog(text, pkg);
    parseWinds(text, pkg);
    parseWeather(text, pkg);
    parseNotams(text, pkg);
    parseCrewAlerts(text, pkg);
    parseRaim(text, pkg);
    return pkg;
  }

  /* ---------------------------------------------------------------- fuel, weights */
  function parseFuel(text, pkg) {
    const sec = between(text, /FUEL (ORDER|ANALYSIS)/, /I HEREBY/);
    const rows = [];
    for (const line of sec.split('\n')) {
      const m = /(?:^|\s{3,})([A-Z][A-Z/%.\-]*(?: [A-Z0-9%/.\-]+)*)\s+(?:([A-Z]{3})\s+)?(\d{1,6})\s+(\d{1,2}:\d{2})\s*$/.exec(line);
      if (!m) continue;
      // "TRIP MNL 7173" can arrive with single spaces: the trailing 3 letters are then the airport
      const lab = m[2] ? m[1] : m[1].replace(/^(TRIP|ALTN|TAXI|BLOCK FUEL) ([A-Z]{3})$/, '$1');
      rows.push({ label: lab.trim(), apt: m[2] || '', kg: +m[3], mins: toMins(m[4]) });
      if (/MIN DIV/.test(lab)) break;
    }
    const get = (re) => rows.find((r) => re.test(r.label)) || null;
    const iMin = rows.findIndex((r) => /MIN(IMUM)?\s+SECTOR/.test(r.label));
    const iTof = rows.findIndex((r) => /^T\/OFF/.test(r.label));
    const f = { rows };
    f.trip = get(/^TRIP/);
    f.minSector = rows[iMin] || null;
    f.required = iMin > 0 ? rows.slice(0, iMin) : [];
    f.extras = iMin >= 0 && iTof > iMin ? rows.slice(iMin + 1, iTof) : [];
    f.tof = rows[iTof] || null;
    f.taxi = get(/^TAXI/);
    f.block = get(/^BLOCK/);
    f.minDiv = get(/^MIN DIV/);
    f.hold = get(/HOLD/);
    f.finalRsv = get(/^FINAL RSV/);
    f.altn = get(/^ALTN/);
    const pe = /POSS EXTRA\s+(\d+)\s?([A-Z])?/.exec(sec);
    f.possExtra = pe ? { kg: +pe[1], code: pe[2] || '' } : null;
    const w2 = (lab) => {
      const m = new RegExp(`^\\s*${lab}\\s+(\\d{4,6})\\s+(\\d{4,6})\\b`, 'm').exec(sec);
      return m ? { est: +m[1], max: +m[2] } : null;
    };
    f.zfw = w2('ZFW');
    f.tow = w2('TOW');
    f.ldw = w2('LDW');
    const perf = /RTOW\s*\(PERF\)\s+(\d+)/.exec(sec);
    f.rtowPerf = perf ? +perf[1] : null;
    const all = text.slice(0, 20000);
    const up = /\bUP\s+([\d.]+)\s+\+?(\d+)\s*KG/.exec(all);
    const dn = /\bDN\s+([\d.]+)\s+-(\d+)\s*KG/.exec(all);
    f.up = up ? +up[2] / (+up[1] * 1000) : null; // extra burn per kg carried
    f.down = dn ? +dn[2] / (+dn[1] * 1000) : null;
    const tk = between(text, /TANKERING SECTOR/, /\n-{20,}/);
    const leg = /([A-Z]{2}\s?\d{1,4})\s+([A-Z]{4})\/([A-Z]{3}).*?-\s*([A-Z]{4})\/([A-Z]{3})/.exec(tk);
    const pt = /PLNTOF:\s*([\d.]+).*?TAXI:\s*([\d.]+)/.exec(tk);
    f.next = leg && pt ? { flight: leg[1].replace(/\s/g, ''), from: leg[3], to: leg[5], needKg: (+pt[1] + +pt[2]) * 1000 } : null;
    pkg.fuel = f;
    if (!f.block || !f.trip) pkg.gaps.push('Fuel table not read');
  }

  function parseMisc(text, pkg) {
    const grab = (re) => ((re.exec(text) || [])[1] || '').trim();
    pkg.route = grab(/^\s*(?:ROUTE: [A-Z0-9]+\n)?([A-Z]{4} \S+ [A-Z0-9 \n]{10,200}?\b[A-Z]{4})\n\n?\s*[A-Z]{4}\/F\d{3}/m).replace(/\s+/g, ' ');
    pkg.levels = grab(/([A-Z]{4}\/F\d{3}(?: [A-Z0-9-]+\/F\d{3})*)/);
    pkg.ci = grab(/FMS COST INDEX:\s*(?:CI)?(\d+)/);
    pkg.windComp = grab(/AVG W\/C:?\s*([PM]\d+)/);
    pkg.isa = grab(/AVG ISA:\s*([PM]\d+)/);
    pkg.edto = grab(/^\s*EDTO:\s*(\S+)/m);
    pkg.toAltn = grab(/TAKEOFF ALTN:?\s*:?\s*([A-Z0-9/ ]+?)\s*$/m);
    pkg.mel = (between(text, /MEL \/ CDL:/, /SPECIAL NOTES:/).replace(/^MEL \/ CDL:/, '') || '').replace(/\s+/g, ' ').trim();
    pkg.notes = (between(text, /SPECIAL NOTES:/, /\n-{20,}/).replace(/^SPECIAL NOTES:/, '') || '').replace(/\s+/g, ' ').trim();
    pkg.slot = grab(/SLOT TIME \(UTC\):[^\n]*\n[^\n]*?\b(\d{4})Z?\s+\d:\d{2} HRS/);
    const perf = (blk) => {
      const m = /A\/D RWY:\s*(\d{2}[LRC]?)\S*\s+RWY COND:\s*([A-Z]+)/.exec(blk);
      if (!m) return null;
      const t = /TEMP\s*:\s*([PM]\d+)/.exec(blk);
      const q = /QNH\s*:\s*(\d+)/.exec(blk);
      const l = /PER LIM (?:TOW|LDG):\s*(\d+)/.exec(blk);
      return { rwy: m[1], cond: m[2], temp: t ? t[1] : '', qnh: q ? q[1] : '', limit: l ? +l[1] : null };
    };
    pkg.toPerf = perf(between(text, /TAKE-OFF DISPATCH PLANNED/, /ATIS:/));
    pkg.ldgPerf = perf(between(text, /LANDING DISPATCH PLANNED/, /ATIS:/));
    const star = new RegExp(`\\b${pkg.dest.icao}/(\\d{2}[LRC]?)/(\\S+)`).exec(text);
    const sid = new RegExp(`\\b${pkg.dep.icao}/(\\d{2}[LRC]?)/(\\S+)`).exec(text);
    pkg.depRwy = (pkg.toPerf && pkg.toPerf.rwy) || (sid && sid[1]) || '';
    pkg.sid = sid ? sid[2] : '';
    pkg.arrRwy = (pkg.ldgPerf && pkg.ldgPerf.rwy) || (star && star[1]) || '';
    pkg.star = star ? star[2] : '';
    pkg.altns = [...between(text, /ALTERNATE ROUTE TO/, /TAKEOFF ALTN/).matchAll(/^\s*([A-Z]{4})\s+(\d{3})\s+(\d+)\s+(.*?)\s+(\d{2,3})\s+([PM]\d{3})\s+(\d+)\s+(\d{1,2}:\d{2})\s+([\d.]+)/gm)].map((m) => ({
      icao: m[1], trk: +m[2], dist: +m[3], via: m[4].replace(/\s+/g, ' ').trim(), fl: +m[5], mora: +m[7], mins: toMins(m[8]), kg: +m[9] * 1000
    }));
    pkg.era = (grab(/ENROUTE ALTN\s*:\s*(?:ERA:)?\s*([A-Z]{4}(?:-[A-Z]{4})*)/).match(/[A-Z]{4}/g) || []).filter((c) => c !== pkg.dep.icao && c !== pkg.dest.icao);
    pkg.permits = between(text, /OVERFLIGHT PERMISSION/, /\n\s*\n\s*\n|ATC Flight Plan/).split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
    pkg.terrain = [...text.matchAll(/\b(DD|DP) CHECK - ([^\n]+)/g)].map((m) => `${m[1]}: ${m[2].trim()}`);
  }

  /* ---------------------------------------------------------------- navigation log */
  function parseNavLog(text, pkg) {
    const coords = {};
    const cs = between(text, /COORDINATES INFORMATION/, /Dispatch Information|ATC Flight Plan|D I S P A T C H/).split('\n').slice(1);
    let names = [];
    for (const l of cs) {
      const c = [...l.matchAll(/([NS])(\d{2})(\d{2}\.\d)\s*([EW])(\d{3})(\d{2}\.\d)/g)];
      if (c.length) {
        c.forEach((m, i) => {
          if (names[i]) coords[names[i]] = { lat: (m[1] === 'S' ? -1 : 1) * (+m[2] + +m[3] / 60), lon: (m[4] === 'W' ? -1 : 1) * (+m[5] + +m[6] / 60) };
        });
        names = [];
      } else if (l.trim()) names = l.trim().split(/\s+/).filter((t) => t !== 'WPT');
    }
    const pts = [];
    const firs = [];
    let pending = '';
    let cur = null;
    for (const l of between(text, /\bWPT\s+FL\s+W\/V/, /WIND INFORMATION/).split('\n')) {
      let m = /^\s*([A-Z]{4})\/(\d{2}[LRC]?)\/\S+\s*$/.exec(l);
      if (m) {
        pending = m[1];
        continue;
      }
      m = /^\s*([A-Z]{4})\s+([A-Z][A-Z ]+ (?:FIR|UIR))\s*$/.exec(l);
      if (m) {
        firs.push({ icao: m[1], name: m[2].trim(), idx: pts.length });
        continue;
      }
      m = /^\s*(?:(\S+)\s+)?(CLB|DES|\d{3})\s+(\d{3})\/(\d{3})(.*?)\|\s*(?:\d{1,2}\s+)?(\d{4})\s*\|\s*(\d+)?\s*$/.exec(l);
      if (m) {
        const shear = /\d{3}\s+\d{3}\s+(\d{1,2})\s*$/.exec(m[5]);
        cur = { name: m[1] || pending, phase: m[2], fl: /\d/.test(m[2]) ? +m[2] : null, wdir: +m[3], wspd: +m[4], shear: shear ? +shear[1] : null, mins: toMins(m[6]), used: num(m[7]) || 0 };
        pending = '';
        continue;
      }
      m = /^(.*?)\|\s*(\d+)?\s*\.{2,}\s*\/\s*\.{2,}\s*\|\s*(\d+)/.exec(l);
      if (m && cur) {
        const mo = /^\s*\S+\s+(\d{2,3})\b/.exec(m[1]);
        const td = /\b([PM])(\d{2})\b/.exec(m[1]);
        cur.dist = num(m[2]) || 0;
        cur.efob = +m[3];
        cur.mora = mo ? +mo[1] : null;
        cur.tdev = td ? (td[1] === 'M' ? -1 : 1) * +td[2] : null;
        Object.assign(cur, coords[cur.name] || {});
        pts.push(cur);
        cur = null;
      }
    }
    pkg.points = pts;
    pkg.firs = firs;
    pkg.track = pts.filter((p) => p.lat !== undefined);
    if (pts.length < 3) pkg.gaps.push('Navigation log not read');
    else if (pkg.track.length < pts.length) pkg.gaps.push(`${pts.length - pkg.track.length} waypoint(s) without coordinates`);
    pkg.setps = [...text.matchAll(/^\s*(SETP\d+)\s+([A-Z]{4})\/([A-Z]{4})\s+(\d{4})\s+(\d{4}).*?([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(DX|1X|DC)\s*$/gm)].map((m) => ({
      name: m[1], a: m[2], b: m[3], mins: toMins(m[4]), divMins: toMins(m[5]), need: +m[7] * 1000, fob: +m[8] * 1000
    }));
  }

  function parseWinds(text, pkg) {
    const out = {};
    let cols = [];
    for (const l of between(text, /WIND INFORMATION/, /RVSM CHECK|COORDINATES INFORMATION/).split('\n').slice(1)) {
      const c = [...l.matchAll(/\*?(\d{3})\s(\d{3})\/(\d{3})\s([MP])(\d{2})/g)];
      if (c.length) {
        c.forEach((m) => {
          const col = cols.reduce((b, x) => (!b || Math.abs(x.at - m.index) < Math.abs(b.at - m.index) ? x : b), null);
          if (col) (out[col.name] = out[col.name] || {})[+m[1]] = { dir: +m[2], spd: +m[3] };
        });
      } else if (/[A-Z]{3}/.test(l)) cols = [...l.matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));
    }
    pkg.winds = out;
  }

  /* ---------------------------------------------------------------- weather */
  /** ddhhmm / ddhh -> UTC ms, on the day nearest the flight. */
  function dayTime(ref, dd, hh, mi = 0) {
    const r = new Date(ref);
    let best = null;
    for (const k of [-1, 0, 1]) {
      const t = Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + k, dd, hh, mi);
      if (new Date(t - (hh === 24 ? HOUR : 0)).getUTCDate() !== dd) continue;
      if (best === null || Math.abs(t - ref) < Math.abs(best - ref)) best = t;
    }
    return best;
  }

  function parseCond(s) {
    const c = { raw: s.trim() };
    const w = /\b(\d{3}|VRB)P?(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\b/.exec(s);
    if (w) {
      const k = w[4] === 'MPS' ? 1.944 : 1;
      c.wind = { dir: w[1] === 'VRB' ? null : +w[1], spd: Math.round(+w[2] * k), gust: w[3] ? Math.round(+w[3] * k) : null };
    }
    const body = ` ${s.replace(/\bRMK\b.*$/s, '')} `;
    if (/\bCAVOK\b/.test(body)) {
      c.vis = 9999;
      c.cavok = true;
      c.clouds = [];
    }
    const v = /\s(\d{4})(?:NDV)?(?=\s)(?!\/)/.exec(body.replace(/\b(\d{3}|VRB)P?\d{2,3}(G\d+)?(KT|MPS)\b/, 'WIND'));
    if (v) c.vis = +v[1];
    const sm = /\s(?:(\d+)\s)?(\d+)(?:\/(\d+))?SM\b/.exec(body);
    if (sm) c.vis = Math.round(((+sm[1] || 0) + +sm[2] / (+sm[3] || 1)) * 1609);
    const wx = [...body.matchAll(/\s([+-]|VC)?((?:MI|BC|PR|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS){1,3}|TS|SH)(?=\s)/g)].map((m) => (m[1] || '') + m[2]);
    if (wx.length) c.wx = wx;
    if (/\bNSW\b/.test(body)) c.wx = [];
    const cl = [...body.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?\b/g)].map((m) => ({ amt: m[1], ft: +m[2] * 100, type: m[3] || '' }));
    if (cl.length) c.clouds = cl;
    else if (/\b(NSC|SKC|NCD|CLR)\b/.test(body)) c.clouds = [];
    return c;
  }
  const merge = (a, b) => ({ raw: b.raw, wind: b.wind || a.wind, vis: b.vis !== undefined ? b.vis : a.vis, wx: b.wx !== undefined ? b.wx : b.cavok ? [] : a.wx, clouds: b.clouds !== undefined ? b.clouds : a.clouds });
  const ceiling = (c) => (c.clouds || []).filter((x) => /BKN|OVC|VV/.test(x.amt)).reduce((m, x) => Math.min(m, x.ft), Infinity);

  function parseTaf(body, ref) {
    const t = body.replace(/\s+/g, ' ').trim();
    const head = /^(?:(\d{6})Z?\s+)?(\d{2})(\d{2})\/(\d{2})(\d{2})\s+/.exec(t);
    if (!head) return null;
    const P = (d1, h1, d2, h2) => [dayTime(ref, +d1, +h1), dayTime(ref, +d2, +h2)];
    const [from, to] = P(head[2], head[3], head[4], head[5]);
    const taf = { raw: t, from, to, issued: head[1] ? dayTime(ref, +head[1].slice(0, 2), +head[1].slice(2, 4), +head[1].slice(4)) : null, groups: [] };
    const rest = t.slice(head[0].length);
    const re = /\b(BECMG|TEMPO|INTER|PROB\d{2}(?: TEMPO)?)\s+(\d{2})(\d{2})\/(\d{2})(\d{2})\s|\bFM(\d{2})(\d{2})(\d{2})\s/g;
    const marks = [...rest.matchAll(re)];
    taf.base = parseCond(rest.slice(0, marks.length ? marks[0].index : undefined));
    marks.forEach((m, i) => {
      const s = rest.slice(m.index + m[0].length, marks[i + 1] ? marks[i + 1].index : undefined);
      const g = m[1] ? { kind: m[1] } : { kind: 'FM' };
      [g.from, g.to] = m[1] ? P(m[2], m[3], m[4], m[5]) : [dayTime(ref, +m[6], +m[7], +m[8]), to];
      g.cond = parseCond(s);
      taf.groups.push(g);
    });
    return taf;
  }

  function parseWeather(text, pkg) {
    const sec = between(text, /WEATHER SERVICE|SIGMETs:/, /AIRPORTLIST ENDED|NOTAM-BULLETIN|CREW ALERT/);
    pkg.wx = { airports: [], sigmets: [], sigFirs: [] };
    if (!sec) {
      pkg.gaps.push('No weather section in this file');
      return;
    }
    const pr = /DATE\s*:\s*(\d{2})([A-Za-z]{3})(\d{4})\s+TIME\s*:\s*(\d{2}):(\d{2})/.exec(sec);
    if (pr) pkg.wx.printed = Date.UTC(+pr[3], MON[pr[2].toUpperCase()], +pr[1], +pr[4], +pr[5]);
    const ref = pkg.std;
    const split = sec.search(/^\s*(DESTINATION|DEPARTURE) AIRPORT:/m);
    const sig = split < 0 ? sec : sec.slice(0, split);
    const apt = split < 0 ? '' : sec.slice(split);

    for (const l of sig.split('\n')) {
      const m = /^\s{0,2}([A-Z]{4})\s+([A-Z ]+ (?:FIR|UIR))\s*$/.exec(l);
      if (m) pkg.wx.sigFirs.push(m[1]);
    }
    for (const m of sig.matchAll(/\b(W[SCVA])\s+(SIGMET|AIRMET)\s+(\S+)\s+VALID\s+(\d{6})\/(\d{6})([^=]*)=?/g)) {
      const t = (k) => dayTime(ref, +k.slice(0, 2), +k.slice(2, 4), +k.slice(4));
      const body = m[6].replace(/\s+/g, ' ').trim();
      const fir = /-\s*([A-Z]{4}) ([A-Z ]+?) (?:FIR|UIR|CTA)/.exec(body);
      const now = body.split(/\bFCST AT\b|\bFCST AREA\b/)[0];
      const s = { kind: m[2], no: m[3], from: t(m[4]), to: t(m[5]), raw: `${m[1]} ${m[2]} ${m[3]} VALID ${m[4]}/${m[5]} ${body}`, fir: fir ? fir[1] : '', firName: fir ? fir[2] : '' };
      const rest = fir ? body.slice(fir.index + fir[0].length) : body;
      s.phen = (/^(.*?)\s+(?:OBS|FCST)\b/.exec(rest.trim()) || [, rest.trim().split(' ').slice(0, 3).join(' ')])[1].trim();
      s.status = /\bOBS AND FCST\b/.test(rest) ? 'observed and forecast' : /\bOBS\b/.test(rest) ? 'observed' : 'forecast';
      const top = /TOP (?:ABV )?FL(\d{3})/.exec(rest);
      const band = /\bFL(\d{3})\/(\d{3})/.exec(rest);
      s.top = top ? +top[1] : band ? +band[2] : null;
      s.base = band ? +band[1] : null;
      s.move = (/\b(STNR|MOV [NSEW]{1,3}(?: \d+KT)?)/.exec(rest) || [])[1] || '';
      s.trend = (/\b(NC|INTSF|WKN)\b/.exec(rest) || [])[1] || '';
      const pts = sigCoords(now);
      const rad = /(\d+)\s?NM OF\b/.exec(now);
      if (rad && pts.length) s.poly = circle(pts[0], +rad[1]);
      else if (/\bWI\b/.test(now) && pts.length >= 3) {
        s.poly = pts;
        if (pts.length > 3 && pts[0].lat === pts[pts.length - 1].lat && pts[0].lon === pts[pts.length - 1].lon) s.poly = pts.slice(0, -1);
      } else if (/OF LINE/.test(now)) s.lines = true;
      pkg.wx.sigmets.push(s);
    }
    pkg.wx.sigExpected = (sig.match(/\b(?:SIGMET|AIRMET)\s+\S+\s+VALID\b/g) || []).length;

    let role = '';
    let cur = null;
    const buf = [];
    const flush = () => {
      if (!cur) return;
      const body = buf.join('\n');
      for (const m of body.matchAll(/^\s*(SA|SP|FT|FC)\s+([\s\S]*?)=/gm)) {
        if (m[1] === 'SA' || m[1] === 'SP') {
          const ob = /^(\d{2})(\d{2})(\d{2})Z?\s/.exec(m[2]);
          if (ob && !cur.metar) cur.metar = Object.assign(parseCond(m[2].slice(ob[0].length).replace(/\b(NOSIG|BECMG|TEMPO)\b[\s\S]*$/, '')), { at: dayTime(ref, +ob[1], +ob[2], +ob[3]), raw: m[2].replace(/\s+/g, ' ').trim() });
        } else {
          const t = parseTaf(m[2], ref);
          if (t) cur.tafs.push(t);
        }
      }
      buf.length = 0;
    };
    for (const l of apt.split('\n')) {
      const r = /^\s*(DEPARTURE AIRPORT|DESTINATION AIRPORT|DESTINATION ALTERNATE|TAKE-?OFF ALTERNATE|ENROUTE AIRPORT)[A-Z()/]*:\s*$/.exec(l);
      const a = /^\s{0,2}([A-Z]{4})\/([A-Z]{3})\s+([A-Z].*)$/.exec(l);
      if (r || a) flush();
      if (r) {
        role = { DEP: 'dep', TAK: 'toaltn', ENR: 'enr' }[r[1].slice(0, 3)] || (/ALT/.test(r[1]) ? 'altn' : 'dest');
        cur = null;
      } else if (a) {
        cur = { icao: a[1], iata: a[2], name: a[3].trim(), role, tafs: [], metar: null };
        pkg.wx.airports.push(cur);
      } else if (cur) buf.push(l);
    }
    flush();
    // A section that is there but does not parse must never look like good weather
    if (!pkg.wx.airports.length) pkg.gaps.push('METAR and TAF pages could not be read: use the original weather pages');
    else {
      const reports = (apt.match(/^\s*(?:FT|FC)\s+\d{6}/gm) || []).length;
      const got = pkg.wx.airports.reduce((n, a) => n + a.tafs.length, 0);
      if (reports > got) pkg.gaps.push(`${reports - got} TAF(s) could not be read: use the original weather pages`);
    }
  }

  /** Forecast for a time window: what prevails, what is temporary, and whether the TAF covers it. */
  function tafAt(ap, w1, w2) {
    if (!ap || !ap.tafs.length) return null;
    const cover = (t) => Math.max(0, Math.min(t.to, w2) - Math.max(t.from, w1));
    const taf = ap.tafs.slice().sort((a, b) => cover(b) - cover(a) || (b.issued || 0) - (a.issued || 0))[0];
    const full = taf.from <= w1 && taf.to >= w2;
    const none = taf.to < w1 || taf.from > w2;
    const states = [];
    let base = taf.base;
    const temps = [];
    for (const g of taf.groups) {
      if (g.kind === 'BECMG') {
        const next = merge(base, g.cond);
        if (g.from >= w2) continue;
        if (g.to > w1) states.push(base); // still changing: the old state counts too
        base = next;
      } else if (g.kind === 'FM') {
        if (g.from >= w2) continue;
        if (g.from > w1) states.push(base);
        base = merge({}, g.cond);
      } else if (overlap(g.from, g.to, w1, w2) && g.to > w1 && g.from < w2) temps.push({ kind: g.kind, from: g.from, to: g.to, cond: merge(base, g.cond), own: g.cond });
    }
    states.push(base);
    return { taf, full, none, states, temps };
  }

  const windOn = (rwy, w, gust) => {
    if (!rwy || !w || w.dir === null) return null;
    const a = (w.dir - parseInt(rwy, 10) * 10) * RAD;
    const s = gust && w.gust ? w.gust : w.spd;
    return { head: Math.round(s * Math.cos(a)), cross: Math.round(Math.abs(s * Math.sin(a))) };
  };
  const reciprocal = (rwy) => {
    const n = ((parseInt(rwy, 10) + 17) % 36) + 1;
    return String(n).padStart(2, '0') + ({ L: 'R', R: 'L', C: 'C' }[rwy.slice(2)] || '');
  };

  /** Flags for one set of conditions: [level, text]. */
  function condFlags(c, rwy) {
    const f = [];
    const wx = (c.wx || []).join(' ');
    if (/TS/.test(wx)) f.push([2, /\+/.test(wx) ? 'heavy thunderstorm' : 'thunderstorm']);
    else if ((c.clouds || []).some((x) => x.type === 'CB')) f.push([1, 'CB']);
    if (/FZ|SN|PL|GR/.test(wx)) f.push([3, 'freezing or frozen precipitation']);
    if (/VA/.test(wx)) f.push([3, 'volcanic ash']);
    if (/SQ|FC/.test(wx)) f.push([3, 'squall / funnel cloud']);
    if (c.vis !== undefined && c.vis < SCREEN.visCaution) f.push([c.vis < SCREEN.visWarn ? 3 : 2, `visibility ${c.vis} m`]);
    const ce = ceiling(c);
    if (ce < SCREEN.ceilCaution) f.push([ce < SCREEN.ceilWarn ? 3 : 2, `ceiling ${ce} ft`]);
    if (c.wind && (c.wind.spd >= SCREEN.wind || (c.wind.gust || 0) >= SCREEN.gust)) f.push([2, `wind ${c.wind.spd}${c.wind.gust ? `G${c.wind.gust}` : ''} kt`]);
    const w = windOn(rwy, c.wind, true);
    if (w && w.cross >= SCREEN.cross) f.push([2, `crosswind ${w.cross} kt on RWY ${rwy}`]);
    return f;
  }
  const isWet = (c) => /RA|DZ|SH/.test((c.wx || []).join(' '));

  function condText(c) {
    const p = [];
    if (c.wind) p.push(c.wind.dir === null ? `variable ${c.wind.spd} kt` : `${String(c.wind.dir).padStart(3, '0')}/${String(c.wind.spd).padStart(2, '0')}${c.wind.gust ? `G${c.wind.gust}` : ''}`);
    if (c.vis !== undefined) p.push(c.vis >= 9999 ? '10 km+' : c.vis >= 5000 ? `${c.vis / 1000} km` : `${c.vis} m`);
    if (c.wx && c.wx.length) p.push(c.wx.join(' '));
    if (c.clouds) p.push(c.clouds.length ? c.clouds.map((x) => `${x.amt} ${x.ft}${x.type ? ` ${x.type}` : ''}`).join(', ') : 'no significant cloud');
    return p.join(' · ');
  }

  /* ---------------------------------------------------------------- NOTAM / INTAM */
  const NOTAM_HEAD = /^\s{0,3}(\d?[A-Z]{1,3}\d{1,5}\/\d{2})\s+VALID:\s+(\d{2})-([A-Z]{3})-(\d{2})\s+(\d{4})\s+-\s+(PERM|UFN|(\d{2})-([A-Z]{3})-(\d{2})\s+(\d{4})(\s+EST)?)\s*$/;

  function parseNotams(text, pkg) {
    const sec = between(text, /NOTAM-BULLETIN INCLUDES/, /END OF LIDO-NOTAM-BULLETIN/);
    pkg.notams = [];
    pkg.notamCheck = { expected: 0, complete: false };
    if (!sec) {
      pkg.gaps.push('No NOTAM section in this file');
      return;
    }
    pkg.notamCheck.complete = /END OF LIDO-NOTAM-BULLETIN/.test(text);
    if (!pkg.notamCheck.complete) pkg.gaps.push('NOTAM section is cut short (no end marker)');
    const SECT = [[/^DEPARTURE AIRPORT/, 'dep'], [/^DESTINATION AIRPORT/, 'dest'], [/^DESTINATION ALTERNATE/, 'altn'], [/^TAKE-?OFF ALT/, 'toaltn'], [/^ENROUTE AIRPORT/, 'enr'], [/^(EXTENDED AREA|AREA ENROUTE|FIR|ENROUTE)/, 'area']];
    let role = '';
    let place = '';
    let cat = '';
    let cur = null;
    const lines = sec.split('\n');
    pkg.notamCheck.expected = lines.filter((l) => /\bVALID:\s+\d{2}-[A-Z]{3}-\d{2}/.test(l)).length;
    lines.forEach((l, i) => {
      if (/^\s*[=\-]{5,}\s*$/.test(l)) return;
      const up = (lines[i - 1] || '').trim();
      const under = (lines.slice(i + 1).find((x) => x.trim()) || '').trim();
      if (/^={5,}$/.test(up) && /^={5,}$/.test(under)) {
        const s = SECT.find(([re]) => re.test(l.trim()));
        role = s ? s[1] : 'area';
        cur = null;
        place = '';
        cat = '';
        return;
      }
      if (/^-{5,}$/.test(under) && l.trim() && !NOTAM_HEAD.test(l)) {
        const a = /^\s*([A-Z]{4})\s*\/([A-Z]{3})\b/.exec(l);
        place = a ? a[1] : l.trim().replace(/\s+/g, ' ');
        cat = '';
        cur = null;
        return;
      }
      const c = /^\s*\+{5,}\s*([A-Z /]+?)\s*\+{5,}\s*$/.exec(l);
      if (c) {
        cat = c[1];
        cur = null;
        return;
      }
      const h = NOTAM_HEAD.exec(l);
      if (h) {
        cur = {
          id: h[1].replace(/^1(?=[A-Z])/, ''), role, place, cat, lines: [],
          from: Date.UTC(2000 + +h[4], MON[h[3]], +h[2], +h[5].slice(0, 2), +h[5].slice(2)),
          to: h[7] ? Date.UTC(2000 + +h[9], MON[h[8]], +h[7], +h[10].slice(0, 2), +h[10].slice(2)) : null,
          est: Boolean(h[11]), until: h[7] ? '' : h[6], company: /^CO\d/.test(h[1])
        };
        pkg.notams.push(cur);
        return;
      }
      if (cur) cur.lines.push(l.replace(/^\s{1,2}/, '').replace(/\s+$/, ''));
    });
    pkg.notams.forEach(finishNotam);
    if (pkg.notams.length !== pkg.notamCheck.expected) pkg.gaps.push(`${pkg.notamCheck.expected - pkg.notams.length} NOTAM(s) could not be separated: read the bulletin`);
  }

  const BOILER = /^(SX\d+\/\d+ AIP SUPP|AX\d+\/\d+ AIP|CO\d+\/\d+ COMPANY|[A-Z]{4}\/\s?[A-Z]|VALIDITY|FPM REF|AUTHORITY|ATTN\b|ATTENTION TO|CHIEF PILOT|THIS (AIRAC )?AIP SUP)/;

  function finishNotam(n) {
    while (n.lines.length && !n.lines[n.lines.length - 1].trim()) n.lines.pop();
    n.text = n.lines.join('\n');
    n.flat = n.lines.join(' ').replace(/\s+/g, ' ').trim();
    const sub = /SUBJECT\s*:\s*([^\n]+(?:\n(?![A-Z0-9 ().&-]*[.:])[A-Z][^\n.]{0,40}$)?)/m.exec(n.text);
    const hrs = n.lines.slice(0, 2).map((l) => /^\s*(?:DAILY |DLY )?(\d{4}-\d{4}(?:[ ,]+\d{4}-\d{4})*)(?: DAILY| DLY)?\s*$/.exec(l)).find(Boolean);
    if (hrs) n.hours = [...hrs[1].matchAll(/(\d{4})-(\d{4})/g)].map((m) => [toMins(m[1]), toMins(m[2])]);
    else if (/\b(DAILY|DLY|EVERY (MON|TUE|WED|THU|FRI|SAT|SUN))\b/.test(n.flat) && /\d{4}\s?(?:UTC)?\s?-\s?\d{4}/.test(n.flat)) {
      const one = [...n.flat.matchAll(/\b([0-2]\d[0-5]\d)\s?-\s?([0-2]\d[0-5]\d)(?:\s?UTC)?\b/g)];
      if (one.length === 1 && !/EVERY (MON|TUE|WED|THU|FRI|SAT|SUN)/.test(n.flat)) n.hours = [[toMins(one[0][1]), toMins(one[0][2])]];
      else n.hoursInText = true;
    }
    if (sub) n.title = sub[1].replace(/\s+/g, ' ').trim();
    else {
      const body = n.lines.map((l) => l.trim()).filter((l) => l && !BOILER.test(l) && !/^(?:DAILY |DLY )?\d{4}-\d{4}/.test(l));
      n.title = body.join(' ').replace(/\s+/g, ' ').slice(0, 170).trim();
      const stop = n.title.search(/[a-zA-Z)]\.\s/);
      if (stop > 25) n.title = n.title.slice(0, stop + 1);
      else if (n.title.length === 170) n.title = `${n.title.replace(/\s\S*$/, '')} …`;
    }
    n.rwys = [...new Set([...n.flat.matchAll(/\bR(?:WYS?|UNWAYS?|UNAWAY|W)\.?\s*((?:\d{2}[LRC]?)(?:\s*(?:\/|AND|,|&)\s*\d{2}[LRC]?)*)/g)].flatMap((m) => m[1].match(/\d{2}[LRC]?/g)))].filter((r) => +r.slice(0, 2) >= 1 && +r.slice(0, 2) <= 36);
    const co = notamCoords(n.flat);
    const rad = /(\d+(?:\.\d+)?)\s?NM RADIUS/.exec(n.flat);
    if (co.length) n.geo = rad ? circle(co[0], +rad[1]) : co;
    n.geoPoint = co.length === 1 && !rad;
  }

  /** Does the NOTAM apply inside [w1, w2]? */
  function notamActive(n, w1, w2) {
    if (n.from > w2) return { on: false, why: `starts ${dz(n.from)}` };
    if (n.to && n.to < w1) return n.est ? { on: true, why: 'end time is an estimate: treat as active' } : { on: false, why: `ended ${dz(n.to)}` };
    if (n.hours) {
      const day0 = Math.floor(w1 / (24 * HOUR)) * 24 * HOUR;
      const hit = n.hours.some(([a, b]) => [-1, 0, 1].some((k) => {
        const s = day0 + k * 24 * HOUR + a * MIN;
        const e = day0 + k * 24 * HOUR + (b <= a ? b + 1440 : b) * MIN;
        return s < w2 && e > w1;
      }));
      if (!hit) return { on: false, why: 'outside its daily hours' };
    }
    return { on: true, why: '' };
  }

  const DOWN = '(?:U/S|UNSERVICEABLE|UNSERVICEABILITY|OUT OF SERVICE|NOT AVBL|NOT AVAILABLE|UNAVAILABLE|SUSPENDED|SUSPEND|WITHDRAWN|INOP)';
  // The ILS itself stays available: only its LOC-only or VOR procedures are withdrawn
  const ILS_KEPT = /\bAVBL ILS\b/;
  const RULES = [
    // level, tag, pattern, (optional) exclusion
    [3, 'AIRPORT CLOSED', /\b(?:AD|AERODROME|AIRPORT|AP) (?:IS |WILL BE |TEMPO )?(?:CLSD|CLOSED)\b/],
    [3, 'RUNWAY CLOSED', /\bR(?:WYS?|UNWAYS?) \d{2}[LRC]?(?:\s?\/\s?\d{2}[LRC]?)?(?:\s(?:IS|WILL BE|TEMPO|TEMPORARILY|CLOSURE)){0,3}\s?(?:CLSD|CLOSED|CLOSURE)\b|\bCLOSURE OF R(?:WY|UNWAY)\b|\bR(?:WY|UNWAY) CLOSURE\b/, /DURING RUNWAY CLOSURE HOURS/],
    [3, 'BRAKING / FRICTION', /\bFRICTION\b.*\b(?:BLW|BELOW)\b|\bSLIPPERY\b/],
    [3, 'FUEL', /\b(?:FUEL|JET ?A-?1|AVTUR)\b[^.]{0,40}\b(?:NOT AVBL|NOT AVAILABLE|UNAVAILABLE|SHORTAGE)\b/],
    [3, 'FIRE COVER', /\b(?:RFF|RFFS|FIRE FIGHTING|FIRE FLIGHTING)\b[^.]{0,60}\b(?:DOWNGRADED|REDUCED|CAT(?:EGORY)? [1-6]\b)/],
    [3, 'ILS / LOC / GP', new RegExp(`\\b(?:ILS|GP|GLIDE ?PATH|LOC|LLZ)\\b[^.]{0,60}${DOWN}|${DOWN}[^.]{0,12}\\b(?:ILS|LOC)\\b`), ILS_KEPT],
    [3, 'RUNWAY SHORTENED', /\b(?:DECLARED DIST(?:ANCES?)?|TORA|LDA|THR(?:ESHOLD)?)\b[^.]{0,60}\b(?:REDUCED|DISPLACED|CHANGED|CHG)\b/],
    [2, 'APPROACH', new RegExp(`\\b(?:VOR|DME|NDB|RNP|RNAV|IAP|INSTR FLT PROC)\\b[^.]{0,60}${DOWN}|\\bAPPROACH MINIMA\\b|PROHIBITION OF VISUAL APP|VISUAL APPROACH[^.]{0,80}PROHIBITED`)],
    [2, 'GPS', /\b(?:GPS|GNSS)\b[^.]{0,40}\b(?:INTERFERENCE|JAMMING|SPOOFING|UNRELIABLE|OUTAGE)\b/],
    [2, 'RUNWAY SURFACE', /\bR(?:WY|UNWAY)\b.*\b(?:PAVEMENT DISTRESS|DTRT PAVEMENT|POTHOLES?|UNEVEN|RUBBER|WATER PATCH|STANDING WATER)|\bLDG\/TKOF RWY \d{2}[LRC]?\/\d{2}[LRC]? DUE\b/],
    [2, 'RUNWAY LIGHTS', new RegExp(`\\b(?:PAPI|APCH LGT|APPROACH LIGHT\\w*|RCLL|TDZL|SEQUENCED? FL\\w+|SFL|R(?:WY|UNWAY)[A-Z/ 0-9]{0,20}(?:EDGE|CENTRE ?LINE|CL) L(?:GT|IGHT)S?)\\b[^.]{0,70}(?:${DOWN}|DOWNGRADE)|${DOWN} OF THE SEQUENCE`)],
    [2, 'TAXI HAZARD', /\bHOT ?SPOT\b|\bTAXIWAY \w+ CONFUSION\b|\bSURFACE DEPRESSIONS?\b|\bRUNWAY INCURSION\b|\bSINGLE[- ]ENGINE TAXI\b|\bHOLDING POSITION MARKINGS\b/],
    [2, 'PUSHBACK', /\bNO PUSHBACK\b|\bPUSHBACK JET BLAST\b/],
    [2, 'VOLCANO', /\bVOLCANO\b|\bVOLCANIC ASH\b/],
    [2, 'FLOW / SLOT', /\bCTOTS?\b|\bGDP\b|\bATFM\b|\bFLOW CONTROL\b/],
    [2, 'OBSTACLE', /EXTREME (?:CTN|CAUTION) (?:DRG|DURING) (?:LDG|LANDING)/],
    [2, 'AIRSPACE', /\b(?:MIL(?:ITARY)? EXER|AIR EXER|EXER WILL TAKE PLACE|GUN ?FIRING|MISSILE|ROCKET|AIRSPACE RESERVATION|CLD SEEDING|WEATHER MODIFICATION)\b|\b(?:ACT|HR OF OPS CHANGED)\b.*F\) SFC/],
    [2, 'RADAR / COMMS', new RegExp(`\\b(?:RADAR|MSSR|SSR|FREQ(?:UENCY)?|VHF|ATIS|D-ATIS|CPDLC)\\b[^.]{0,60}(?:${DOWN}|LIMITED|LIMITATION|CHANGED)`)],
    [1, 'SID / STAR', /\b(?:SID|STAR|STANDARD (?:ARRIVAL|DEPARTURE))\b/],
    [1, 'TAXIWAY', /\b(?:TWYS?|TAXIWAYS?|TXLS?)\b/],
    [1, 'STAND', /\b(?:STANDS?|BAYS?|APN|APRON|VDGS)\b/],
    [0, 'OBSTACLE', /\b(?:CRANES?|OBST(?:ACLES?)?|RIGS?)\b/]
  ];

  function classify(n, ctx) {
    // Coordinates carry full stops that would cut a sentence short
    const body = n.flat.replace(/\d{4,7}(?:\.\d+)?\s?[NS]\s?\d{5,8}(?:\.\d+)?\s?[EW]/g, '');
    const hit = RULES.find(([, , re, not]) => re.test(body) && !(not && (not === ILS_KEPT ? not.test(body) : !re.test(body.replace(not, '')))));
    let level = hit ? hit[0] : n.company ? 1 : 0;
    const tags = [hit ? hit[1] : n.company ? 'COMPANY' : n.cat || 'OTHER'];
    if (/\bGA (?:MOV AREA|RAMP)|\bRPA GA\b|APN GA\b|\bHEL(?:ICOPTER|IPAD)? OPS\b/.test(n.flat) && level < 3) level = 0;
    if (level === 1 && /\b(?:CRANES? ERECT|HANGAR|ACFT STAND NR \d+ CHANGED)/.test(n.flat)) level = 0;
    const rwy = n.role === 'dep' ? ctx.depRwy : n.role === 'dest' ? ctx.arrRwy : '';
    const planned = rwy && n.rwys.some((r) => r === rwy);
    if (planned) tags.push(`PLANNED RWY ${rwy}`);
    if (planned && level === 0 && !/CRANE ERECT/.test(n.flat)) level = 1;
    // Obstacle notes matter for the runway planned; the rest stay one tap away
    if (tags[0] === 'OBSTACLE' && level === 2 && !planned) level = n.role === 'dest' && !n.rwys.length ? 2 : 1;
    if (tags[0] === 'ILS / LOC / GP' && n.role === 'dep') level = 2; // matters for a return, not the take-off
    if (['RUNWAY LIGHTS', 'RUNWAY SURFACE'].includes(tags[0]) && rwy && n.rwys.length && !planned && !n.rwys.includes(n.role === 'dep' ? ctx.depOther : ctx.arrOther)) level = 1;
    if (tags[0] === 'FLOW / SLOT' && ((n.role === 'dep' && /\bFOR DEP FM\b/.test(n.flat)) || (n.role === 'area' && !ctx.firs.includes(n.place.slice(0, 4))))) level = 1;
    const ty = { B38M: /\b(?:B38M|B737-8(?!00)|B737|737)\b/, B738: /\b(?:B738|B737-800|B737|737)\b/ }[ctx.type];
    if (n.company && ty && ty.test(n.flat)) {
      tags.push(ctx.type);
      level = Math.max(level, 2);
    }
    return { level, tags };
  }

  function parseCrewAlerts(text, pkg) {
    const sec = between(text, /\bCREW ALERT\b/, /NOTAM-BULLETIN INCLUDES/);
    pkg.crewAlerts = [];
    let cur = null;
    for (const l of sec.split('\n')) {
      const h = /^\s*(CO\d+\/\d{2}) COMPANY NOTAM\s*$/.exec(l);
      if (h) {
        cur = { id: h[1], lines: [] };
        pkg.crewAlerts.push(cur);
      } else if (/^\s*={5,}\s*$/.test(l)) cur = null;
      else if (cur) cur.lines.push(l.trim());
    }
    pkg.crewAlerts.forEach((c) => {
      c.text = c.lines.join('\n').trim();
      const s = /SUBJECT\s*:\s*([^\n]+)/.exec(c.text);
      c.title = s ? s[1].trim() : c.lines.find(Boolean) || '';
    });
    pkg.safety = [...text.matchAll(/FLIGHT SAFETY ALERT[\s\S]{0,400}?\bREF\s+(\S+)[\s\S]{0,40}?\bDATE\s+(\d{1,2} [A-Z]+ \d{4})[\s\S]{0,40}?\bVALIDITY\s+(\d{1,2} [A-Z]+ \d{4})[\s\S]{0,60}?\bSUBJECT\s+([^\n]+)/g)].map((m) => ({
      ref: m[1], date: m[2], valid: Date.parse(`${m[3]} 23:59 UTC`), validText: m[3], title: m[4].trim()
    }));
  }

  function parseRaim(text, pkg) {
    const sec = between(text, /RAIM BRIEFING|\n\s*RAIM\s*\n/, /Additional Briefing|FLIGHT SAFETY ALERT/);
    pkg.raim = null;
    if (!sec) return;
    pkg.raim = { rows: 0, outages: [] };
    let apt = '';
    for (const l of sec.split('\n')) {
      const a = /^\s*([A-Z]{4}) \/ ([A-Z]{3})\b/.exec(l);
      if (a) apt = a[1];
      const r = /^\s*RNP\s+([\d.]+)\s+\S+\s+[\d.]+\s+(.+?)\s*$/.exec(l);
      if (r) {
        pkg.raim.rows++;
        if (!/NO OUTAGES/.test(r[2])) pkg.raim.outages.push({ apt, rnp: r[1], text: r[2] });
      }
    }
  }

  /* ================================================================== analysis */
  /**
   * ctx: { outMs, offMs, allow:{dev,hold,rwy} } (all optional). With no actual times the plan is
   * STD + the OFP taxi time.
   */
  const T0 = (ctx) => ctx.nowMs || Date.now();
  const ALLOW = { dev: 10, hold: 20, rwy: 5 };

  function analyse(pkg, ctx = {}) {
    const A = { pkg, threats: [] };
    const allow = Object.assign({}, ALLOW, ctx.allow);
    const taxiOut = pkg.fuel.taxi && pkg.fuel.taxi.mins !== null ? pkg.fuel.taxi.mins : 15;
    const flt = pkg.flightMins || (pkg.fuel.trip && pkg.fuel.trip.mins) || (pkg.points.length ? pkg.points[pkg.points.length - 1].mins : 0);
    const off = ctx.offMs || (ctx.outMs || pkg.std) + taxiOut * MIN;
    const eta = off + flt * MIN;
    const taxiIn = pkg.blockMins ? Math.max(0, pkg.blockMins - taxiOut - flt) : 0;
    A.times = { off, eta, onBlocks: eta + taxiIn * MIN, taxiOut, taxiIn, actual: Boolean(ctx.offMs || ctx.outMs), slack: Math.round((pkg.sta - eta - taxiIn * MIN) / MIN) };
    const at = (mins) => off + mins * MIN;
    const lastPts = pkg.points;

    analyseAirports(pkg, A, at);
    analyseSigmets(pkg, A, at);
    analyseNotams(pkg, A);
    analyseAlternates(A);
    analyseLevels(pkg, A);
    analyseFuel(pkg, A, allow);
    // FIR boundaries: the next waypoint after the boundary line gives the latest crossing time
    A.firs = pkg.firs.map((f) => {
      const p1 = lastPts[f.idx - 1];
      const p2 = lastPts[f.idx];
      return { icao: f.icao, name: f.name, after: p1 ? p1.name : '', from: p1 ? at(p1.mins) : off, to: p2 ? at(p2.mins) : eta };
    });
    A.caveats = [];
    if (pkg.wx.printed && pkg.wx.printed > pkg.std) A.caveats.push(`Weather and NOTAMs were printed ${dz(pkg.wx.printed)}, after STD. Newer TAFs may have replaced the ones for this flight.`);
    else if (pkg.wx.printed && T0(ctx) - pkg.wx.printed > 3 * HOUR && T0(ctx) < eta) A.caveats.push(`Weather is ${Math.round((T0(ctx) - pkg.wx.printed) / HOUR)} h old (printed ${dz(pkg.wx.printed)}). Get a fresh copy.`);
    if (pkg.ofp && pkg.std - pkg.ofp.at > 6 * HOUR) A.caveats.push(`OFP was computed ${hm((pkg.std - pkg.ofp.at) / MIN)} before STD: check for a later release.`);
    if (pkg.wx.sigExpected > pkg.wx.sigmets.length) A.caveats.push(`${pkg.wx.sigExpected - pkg.wx.sigmets.length} SIGMET(s) could not be read: open the weather pages.`);
    if (A.sigSilent.length && pkg.wx.airports.length) A.caveats.push(`No SIGMET in the package for ${A.sigSilent.join(', ')}. That is not proof of clear weather.`);
    buildThreats(pkg, A);
    return A;
  }

  function nearestOnTrack(pkg, p) {
    let best = null;
    for (let i = 1; i < pkg.track.length; i++) {
      const a = pkg.track[i - 1];
      const b = pkg.track[i];
      const d = segDistNm(p, a, b);
      if (!best || d < best.nm) {
        const da = distNm(a, p);
        const db = distNm(b, p);
        best = { nm: d, mins: a.mins + (b.mins - a.mins) * (da / (da + db || 1)), name: da < db ? a.name : b.name };
      }
    }
    return best;
  }

  function airportPos(icao) {
    const a = global.AIRPORTS && global.AIRPORTS[icao];
    return a && Number.isFinite(a[4]) ? { lat: a[4], lon: a[5] } : null;
  }

  function analyseAirports(pkg, A, at) {
    const T = A.times;
    const list = [];
    const add = (role, icao, t, rwy, extra) => {
      const ap = pkg.wx.airports.find((x) => x.icao === icao) || null;
      const o = Object.assign({ role, icao, iata: ap ? ap.iata : '', name: ap ? ap.name : '', t, rwy, flags: [], notes: [], metar: ap ? ap.metar : null, tafs: ap ? ap.tafs : [] }, extra);
      const w1 = Math.max(t - HOUR, role === 'dep' ? pkg.std : role === 'enr' ? T.off : 0);
      const w2 = t + HOUR;
      const f = tafAt(ap, w1, w2);
      const noneAt = f && (f.taf.from > t || f.taf.to < t);
      o.fc = f;
      o.metarUse = o.metar ? (o.metar.at > t ? 'late' : t - o.metar.at > 3 * HOUR ? 'old' : 'ok') : 'none';
      if (f && !f.none) {
        const seen = new Set();
        const push = (lv, txt, when) => {
          if (seen.has(txt)) return;
          seen.add(txt);
          o.flags.push({ lv, txt, when });
        };
        f.states.forEach((c) => condFlags(c, rwy).forEach(([lv, txt]) => push(lv, txt, 'prevailing')));
        f.temps.forEach((g) => condFlags(g.cond, rwy).forEach(([lv, txt]) => push(/PROB/.test(g.kind) ? Math.min(lv, 2) : lv, txt, `${g.kind} ${z(g.from).slice(0, 2)}-${z(g.to).slice(0, 2)}Z`)));
        o.wet = f.states.some(isWet) || f.temps.some((g) => isWet(g.cond));
        // The step to the next forecast change just outside the window
        const soon = f.taf.groups.find((g) => /TEMPO|PROB|INTER/.test(g.kind) && g.from >= w2 && g.from - w2 <= 2 * HOUR && condFlags(g.cond, rwy).some(([lv]) => lv >= 2));
        if (soon) o.notes.push(`${soon.kind} ${soon.cond.raw} from ${z(soon.from)}: inside this window if you are ${Math.max(1, Math.round((soon.from - w2) / MIN))} min late`);
        if (rwy) {
          const w = f.states[f.states.length - 1].wind;
          const c = windOn(rwy, w);
          if (c) {
            o.comp = c;
            o.windBase = w;
            if (c.head <= -SCREEN.tail) o.other = { rwy: reciprocal(rwy), tail: -c.head, head: -c.head };
          }
        }
      }
      if (!f) o.notes.push('No TAF in the package');
      else if (f.none) o.notes.push(`TAF does not cover your time (valid ${dz(f.taf.from)} to ${dz(f.taf.to)})`);
      else if (noneAt) o.notes.push(f.taf.from > t ? `TAF starts ${dz(f.taf.from)}, ${Math.round((f.taf.from - t) / MIN)} min after your time there` : `TAF ends ${dz(f.taf.to)}, before your time there`);
      else if (!f.full) o.notes.push(`TAF covers only part of your time ±1 h (${f.taf.from > w1 ? `starts ${dz(f.taf.from)}` : `ends ${dz(f.taf.to)}`})`);
      if (o.metarUse === 'late') o.notes.push(`METAR ${z(o.metar.at)} is from after your time there: not used`);
      if (o.metarUse === 'old') o.notes.push(`METAR ${z(o.metar.at)} is over 3 h older than your time there: not used`);
      o.level = o.flags.reduce((m, x) => Math.max(m, x.lv), 0);
      o.weak = !f || f.none || noneAt;
      list.push(o);
      return o;
    };
    A.dep = add('dep', pkg.dep.icao, T.off, pkg.depRwy, {});
    A.dest = add('dest', pkg.dest.icao, T.eta, pkg.arrRwy, {});
    const ids = pkg.altns.length ? pkg.altns : pkg.wx.airports.filter((x) => x.role === 'altn').map((x) => ({ icao: x.icao, mins: 45 }));
    A.altns = ids.map((a, i) => add('altn', a.icao, T.eta + a.mins * MIN, '', { alt: a, filed: i === 0 }));
    // En-route airports: the time abeam, for a diversion off the route
    A.enr = pkg.wx.airports.filter((x) => x.role === 'enr').map((x) => {
      const pos = airportPos(x.icao);
      const n = pos && pkg.track.length > 1 ? nearestOnTrack(pkg, pos) : null;
      const o = add('enr', x.icao, n ? at(n.mins) : T.off + (T.eta - T.off) / 2, '', { pos, off: n ? Math.round(n.nm) : null, abeam: n ? n.name : '', era: pkg.era.includes(x.icao) });
      return o;
    });
    pkg.era.filter((c) => !A.enr.some((e) => e.icao === c)).forEach((c) => {
      const pos = airportPos(c);
      const n = pos && pkg.track.length > 1 ? nearestOnTrack(pkg, pos) : null;
      A.enr.push(add('enr', c, n ? at(n.mins) : T.off, '', { pos, off: n ? Math.round(n.nm) : null, abeam: n ? n.name : '', era: true }));
    });
    A.airports = list;
  }

  function analyseSigmets(pkg, A, at) {
    const tk = pkg.track;
    const samples = [];
    const levelAt = (p, i) => {
      if (p.fl) return p.fl;
      const cr = tk.find((q) => q.fl);
      const ref = p.phase === 'CLB' ? tk.find((q) => q.name === 'T-O-C') || cr : [...tk].reverse().find((q) => q.fl);
      const end = p.phase === 'CLB' ? 0 : tk[tk.length - 1].mins;
      if (!ref) return null;
      const top = (ref.fl || (cr && cr.fl)) || 350;
      return Math.round(top * Math.max(0, Math.min(1, p.phase === 'CLB' ? p.mins / (ref.mins || 1) : (end - p.mins) / (end - ref.mins || 1))));
    };
    for (let i = 1; i < tk.length; i++) {
      const a = tk[i - 1];
      const b = tk[i];
      const n = Math.max(1, Math.ceil(distNm(a, b) / 4));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const f = k / n;
        samples.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, t: at(a.mins + (b.mins - a.mins) * f), a: a.name, b: b.name, fl: levelAt(a, i - 1) + (levelAt(b, i) - levelAt(a, i - 1)) * f });
      }
    }
    A.samples = samples;
    const routeFirs = new Set(pkg.firs.map((f) => f.icao));
    A.sigmets = pkg.wx.sigmets.map((s) => {
      const o = Object.assign({}, s, { level: 0 });
      if (!s.poly) {
        o.status2 = routeFirs.has(s.fir) ? 'check' : 'off';
        o.level = routeFirs.has(s.fir) ? 2 : 0;
        o.say = routeFirs.has(s.fir) ? 'Area given as lines, not a closed shape: plot it yourself' : `Area given as lines. The route does not enter ${s.firName || s.fir} FIR`;
        return o;
      }
      const inside = samples.filter((p) => inPolygon(p, s.poly));
      o.nm = samples.reduce((m, p) => Math.min(m, polyDistNm(p, s.poly)), Infinity);
      const near = samples.reduce((b, p) => {
        const d = polyDistNm(p, s.poly);
        return !b || d < b.d ? { d, p } : b;
      }, null);
      if (inside.length) {
        const i = inside[0];
        const e = inside[inside.length - 1];
        o.enter = i.t;
        o.exit = e.t;
        o.between = [i.a, e.b];
        o.flAt = [Math.round(i.fl), Math.round(e.fl)];
        const live = overlap(i.t, e.t, s.from, s.to);
        const lower = s.top !== null && Math.min(i.fl, e.fl) > s.top;
        o.status2 = live ? 'cross' : 'cross-time';
        o.level = live ? (lower ? 2 : 3) : s.to < i.t && i.t - s.to < 3 * HOUR ? 2 : 1;
        o.say = `Route is inside from ${z(i.t)} to ${z(e.t)} (${i.a} to ${e.b}), about FL${Math.min(...o.flAt)}–${Math.max(...o.flAt)}${s.top ? `. Tops FL${s.top}${lower ? ', below you' : ''}` : ''}${live ? '' : `. Not valid then (${dz(s.from)}–${z(s.to)}): expect a replacement`}`;
      } else {
        const live = near && near.p.t >= s.from - HOUR && near.p.t <= s.to + HOUR;
        o.status2 = o.nm <= SCREEN.nearNm && live ? 'near' : 'off';
        o.level = o.status2 === 'near' ? 2 : 0;
        o.say = `Closest ${Math.round(o.nm)} NM, near ${near ? near.p.a : ''} at ${near ? z(near.p.t) : ''}${live ? '' : '. Not valid at that time'}`;
      }
      return o;
    }).sort((a, b) => b.level - a.level || (a.nm || 999) - (b.nm || 999));
    A.sigSilent = [...routeFirs].filter((f) => !pkg.wx.sigFirs.includes(f));
  }

  function analyseNotams(pkg, A) {
    const T = A.times;
    const win = {
      dep: [pkg.std - HOUR, T.off + HOUR],
      dest: [T.eta - HOUR, T.eta + 2 * HOUR],
      area: [T.off, T.eta + 2 * HOUR],
      enr: [T.off, T.eta]
    };
    const ctx = { depRwy: pkg.depRwy, arrRwy: pkg.arrRwy, depOther: A.dep.other ? A.dep.other.rwy : '', arrOther: A.dest.other ? A.dest.other.rwy : '', type: pkg.type, firs: pkg.firs.map((f) => f.icao) };
    const spots = [[pkg.dep.iata, pkg.track[0]], [pkg.dest.iata, pkg.track[pkg.track.length - 1]], ...pkg.altns.map((a) => [a.icao, airportPos(a.icao)])].filter((x) => x[1]);
    A.notams = pkg.notams.map((n) => {
      const alt = n.role === 'altn' ? A.altns.find((a) => a.icao === n.place) : null;
      const w = alt ? [alt.t - HOUR, alt.t + 2 * HOUR] : win[n.role] || win.area;
      const act = notamActive(n, w[0], w[1]);
      const c = classify(n, ctx);
      const o = Object.assign({}, n, c, { active: act.on, why: act.why });
      if (n.role === 'area' && n.geo && pkg.track.length > 1) {
        const d = A.samples.reduce((m, p) => Math.min(m, polyDistNm(p, n.geo)), Infinity);
        const near = spots.map(([nm, p]) => [nm, polyDistNm(p, n.geo)]).sort((a, b) => a[1] - b[1])[0];
        o.nm = Math.round(d);
        o.nearest = near ? { at: near[0], nm: Math.round(near[1]) } : null;
        const close = Math.min(d, near ? near[1] : Infinity);
        if (o.level === 2 && close > (o.tags[0] === 'AIRSPACE' ? 40 : 60)) o.level = 1;
      } else if (n.role === 'area' && o.tags[0] === 'AIRSPACE') o.level = 1; // no position given
      if (n.role === 'enr') o.keyAirport = pkg.era.includes(n.place);
      o.shown = o.active && (n.role === 'enr' ? o.level >= 3 && o.keyAirport : o.level >= 2);
      o.isNew = T.off - n.from < 7 * 24 * HOUR;
      return o;
    });
    A.notamCount = { total: A.notams.length, active: A.notams.filter((n) => n.active).length, shown: A.notams.filter((n) => n.shown).length };
  }

  /**
   * Findings per alternate. sev 3 = it may not work, 2 = works with a limitation. An ILS out counts
   * fully only when the forecast is poor or missing; low friction only when rain is forecast.
   */
  function analyseAlternates(A) {
    A.altns.forEach((a) => {
      const keys = A.notams.filter((n) => n.place === a.icao && n.active && n.level >= 3);
      const list = a.flags.filter((x) => x.lv >= 2).map((x) => ({ sev: x.lv, txt: x.txt }));
      if (a.weak) list.push({ sev: 2, txt: a.fc && !a.fc.none ? 'TAF does not cover the arrival time' : 'no usable TAF' });
      const by = new Map();
      keys.forEach((n) => by.set(n.tags[0], [...(by.get(n.tags[0]) || []), n]));
      by.forEach((ns, tag) => {
        const rw = [...new Set(ns.flatMap((n) => n.rwys))].slice(0, 4).join('/');
        if (tag === 'ILS / LOC / GP') list.push({ sev: a.level >= 2 ? 3 : 2, txt: `ILS out${rw ? ` RWY ${rw}` : ''}` });
        else if (tag === 'BRAKING / FRICTION') list.push({ sev: a.wet || a.weak ? 3 : 2, txt: `low runway friction${rw ? ` RWY ${rw}` : ''}`, note: a.wet ? 'Rain is forecast.' : 'It matters when wet; no rain in the forecast.' });
        else list.push({ sev: ns.some((n) => n.hoursInText) ? 2 : 3, txt: `${tag.toLowerCase()}${rw ? ` RWY ${rw}` : ''}` });
      });
      a.issues = list;
      a.keyNotams = keys;
      a.sev = list.reduce((m, x) => Math.max(m, x.sev), 0);
    });
  }

  /** Mean cruise wind component at other levels, from the OFP wind table (tail +, head -). */
  function analyseLevels(pkg, A) {
    const cr = pkg.track.filter((p) => p.fl && pkg.winds[p.name]);
    if (cr.length < 3) return;
    const windAt = (w, fl) => {
      if (w[fl]) return w[fl];
      const ls = Object.keys(w).map(Number).sort((a, b) => a - b);
      const lo = [...ls].reverse().find((l) => l < fl);
      const hi = ls.find((l) => l > fl);
      if (!lo || !hi) return null;
      const k = (fl - lo) / (hi - lo);
      const v = (x) => [x.spd * Math.sin(x.dir * RAD), x.spd * Math.cos(x.dir * RAD)];
      const [a, b] = [v(w[lo]), v(w[hi])];
      const e = a[0] + (b[0] - a[0]) * k;
      const n = a[1] + (b[1] - a[1]) * k;
      return { dir: (Math.atan2(e, n) / RAD + 360) % 360, spd: Math.hypot(e, n) };
    };
    const mean = (flOf) => {
      let sum = 0;
      let d = 0;
      for (let i = 0; i < cr.length - 1; i++) {
        const w = windAt(pkg.winds[cr[i].name], flOf(cr[i]));
        if (!w) return null;
        const leg = distNm(cr[i], cr[i + 1]);
        sum += -w.spd * Math.cos((w.dir - bearing(cr[i], cr[i + 1])) * RAD) * leg;
        d += leg;
      }
      return d ? Math.round(sum / d) : null;
    };
    const plan = mean((p) => p.fl);
    A.levels = { plan, rows: [290, 310, 330, 350, 370, 390, 410].map((fl) => ({ fl, comp: mean(() => fl) })).filter((r) => r.comp !== null) };
  }

  function analyseFuel(pkg, A, allow) {
    const f = pkg.fuel;
    if (!f.block || !f.trip || !f.tof) return;
    const sum = (rows) => rows.reduce((t, r) => t + r.kg, 0);
    const taxi = f.taxi ? f.taxi.kg : 0;
    const req = sum(f.required);
    const extra = sum(f.extras);
    const F = { req, extra, taxi, minBlock: req + taxi, checks: [], allow: [] };
    const chk = (ok, text) => F.checks.push({ ok, text });
    chk(Math.abs(req + extra - f.tof.kg) <= 2, `Parts add up to take-off fuel: ${kg(req + extra)} against ${kg(f.tof.kg)}`);
    chk(Math.abs(f.tof.kg + taxi - f.block.kg) <= 2, `Take-off fuel + taxi = block: ${kg(f.tof.kg + taxi)} against ${kg(f.block.kg)}`);
    if (f.zfw && f.tow) chk(Math.abs(f.zfw.est + f.tof.kg - f.tow.est) <= 2, `ZFW + take-off fuel = TOW: ${kg(f.zfw.est + f.tof.kg)} against ${kg(f.tow.est)}`);
    if (f.tow && f.ldw) chk(Math.abs(f.tow.est - f.trip.kg - f.ldw.est) <= 2, `TOW − trip = landing weight: ${kg(f.tow.est - f.trip.kg)} against ${kg(f.ldw.est)}`);
    if (f.minDiv && f.altn && f.finalRsv) chk(Math.abs(f.altn.kg + f.finalRsv.kg - f.minDiv.kg) <= 2, `Alternate + final reserve = minimum diversion fuel: ${kg(f.minDiv.kg)}`);

    // Rates from this OFP
    const cr = pkg.points.filter((p) => p.fl);
    F.cruise = cr.length > 1 ? (cr[cr.length - 1].used - cr[0].used) / (cr[cr.length - 1].mins - cr[0].mins) : f.trip.kg / f.trip.mins;
    const h = [f.hold, f.finalRsv].find((r) => r && r.kg && r.mins);
    F.holdRate = h ? h.kg / h.mins : F.cruise * 0.8;

    const last = pkg.points[pkg.points.length - 1];
    F.arr = last && last.efob ? last.efob : f.tof.kg - f.trip.kg;
    F.overDiv = f.minDiv ? F.arr - f.minDiv.kg : null;
    F.arrBlocks = F.arr - (A.times.taxiIn && f.taxi && f.taxi.mins ? (taxi / f.taxi.mins) * A.times.taxiIn : 0);
    if (f.next) F.spare = Math.round(F.arrBlocks - f.next.needKg);

    // Weight room, and whether POSS EXTRA is set by weight
    const room = [];
    if (f.tow) room.push(['MTOW', f.tow.max - f.tow.est]);
    if (f.ldw) room.push(['max landing weight', f.ldw.max - f.ldw.est]);
    if (f.rtowPerf && f.tow) room.push(['take-off performance', f.rtowPerf - f.tow.est]);
    F.room = room.sort((a, b) => a[1] - b[1]);
    if (F.room.length && f.possExtra) F.tankLimited = f.possExtra.kg < F.room[0][1] - 200;

    // Threat allowances
    const put = (key, label, mins, kgv, why) => F.allow.push({ key, label, mins, kg: Math.round(kgv), why });
    const crossing = A.sigmets.filter((s) => s.level >= 2 && ['cross', 'cross-time', 'near'].includes(s.status2));
    if (crossing.length) put('dev', 'Weather deviation en route', allow.dev, allow.dev * F.cruise, `SIGMET ${crossing.map((s) => s.no).join(', ')} on or near the route`);
    const destBad = A.dest.flags.filter((x) => x.lv >= 2);
    if (destBad.length) put('hold', `Extra holding at ${pkg.dest.iata}`, allow.hold, allow.hold * F.holdRate, destBad.map((x) => `${x.txt} (${x.when})`).join(', '));
    if (A.dest.other) put('rwy', `Longer arrival for RWY ${A.dest.other.rwy}`, allow.rwy, allow.rwy * F.cruise, `Forecast wind gives ${A.dest.other.tail} kt tailwind on planned RWY ${pkg.arrRwy}`);
    const first = A.altns[0];
    if (first && first.alt.kg && A.altns.length > 1) {
      const next = A.altns.slice(1).find((a) => a.sev < 3 && a.alt.kg > first.alt.kg);
      if (first.sev >= 3 && next) put('altn', `Use ${next.iata || next.icao} instead of ${first.iata || first.icao}`, null, next.alt.kg - first.alt.kg, `${first.iata || first.icao}: ${first.issues.map((x) => x.txt).join(', ')}`);
    }
    F.allowKg = F.allow.reduce((t, x) => t + x.kg, 0);
    F.floor = Math.ceil((F.minBlock + F.allowKg) / 100) * 100;
    F.short = Math.max(0, F.floor - f.block.kg);
    F.tanker = f.extras.find((r) => /TANKER|ECON/.test(r.label)) || null;
    if (F.tanker && F.tanker.kg && f.down) {
      F.carryCost = Math.round(F.tanker.kg * f.down);
      F.breakEven = F.tanker.kg / (F.tanker.kg - F.carryCost);
    }
    // Minimum fuel at each fix to arrive with minimum diversion fuel
    if (f.minDiv) {
      F.gates = pkg.points.filter((p) => p.efob !== undefined).map((p) => ({ name: p.name, mins: p.mins, t: A.times.off + p.mins * MIN, plan: p.efob, min: p.efob - F.arr + f.minDiv.kg, fl: p.fl, mora: p.mora }));
    }
    A.fuel = F;
  }

  /** What a different block figure does to weights and time in hand. */
  function whatIf(A, blockKg) {
    const f = A.pkg.fuel;
    const F = A.fuel;
    if (!F || !(blockKg > 0)) return null;
    const d = blockKg - f.block.kg;
    const burn = d >= 0 ? d * (f.up || 0) : d * (f.down || 0);
    const arr = F.arr + d - burn;
    const tow = f.tow ? f.tow.est + d : null;
    const ldw = f.ldw ? f.ldw.est + d - burn : null;
    const over = f.minDiv ? arr - f.minDiv.kg : null;
    return {
      d, burn, arr, tow, ldw, over, holdMins: over === null ? null : over / F.holdRate,
      towRoom: f.tow ? f.tow.max - tow : null, ldwRoom: f.ldw ? f.ldw.max - ldw : null,
      belowMin: blockKg < F.minBlock, belowFloor: blockKg < F.floor,
      overTank: f.possExtra ? d > f.possExtra.kg : false
    };
  }

  /* ---------------------------------------------------------------- threats */
  function buildThreats(pkg, A) {
    const add = (lv, phase, title, detail, action, go) => A.threats.push({ lv, phase, title, detail, action, go });
    const T = A.times;
    const nt = (place, tag, lv = 2) => A.notams.filter((n) => n.place === place && n.active && n.level >= lv && n.tags[0] === tag);
    const ids = (xs) => xs.map((n) => n.id).join(', ');
    const D = pkg.dep;
    const R = pkg.dest;

    // Package health first: a wrong or old package undermines everything else
    if (A.fuel) A.fuel.checks.filter((c) => !c.ok).forEach((c) => add(3, 'FUEL', 'OFP fuel figures do not add up', c.text, 'Check the OFP with dispatch before signing.', 'fuel'));

    A.sigmets.filter((s) => s.status2 === 'cross' || (s.status2 === 'cross-time' && s.level >= 2)).forEach((s) => {
      const clb = s.enter < T.off + 25 * MIN;
      add(s.level, clb ? 'CLIMB' : 'CRUISE', `${phenText(s.phen)} across the route, ${z(s.enter)}–${z(s.exit)}`, `SIGMET ${s.no}, ${s.between[0]} to ${s.between[1]}. ${s.top ? `Tops FL${s.top}. ` : ''}${s.move ? `${moveText(s.move)}. ` : ''}${s.status2 === 'cross' ? '' : 'It expires before you get there: expect a new one.'}`.trim(), clb ? 'Plan radar use and the cabin seated before departure. Ask for the deviation early.' : 'Check for a newer SIGMET before this point. Ask for the deviation early.', 'route');
    });
    A.sigmets.filter((s) => s.status2 === 'check').forEach((s) => add(2, 'CRUISE', `SIGMET ${s.no} in ${s.firName} FIR: plot it`, `${phenText(s.phen)}. The area is given as lines, so the app cannot tell if it is on your track.`, 'Read the SIGMET text in 1C.', 'route'));
    A.sigmets.filter((s) => s.status2 === 'near').forEach((s) => add(1, 'CRUISE', `${phenText(s.phen)} within ${Math.round(s.nm)} NM of the route`, `SIGMET ${s.no}. ${s.say}.`, 'Monitor; deviate away from it.', 'route'));

    const ap = (o, phase, what) => {
      const bad = o.flags.filter((x) => x.lv >= 2);
      if (bad.length) add(Math.max(...bad.map((x) => x.lv)), phase, `${o.iata || o.icao}: ${bad.map((x) => x.txt).join(', ')}`, `${what} ${z(o.t)}. ${[...new Set(bad.map((x) => x.when))].join(', ')}.`, '', 'wx');
    };
    ap(A.dep, 'DEP', 'Take-off about');
    ap(A.dest, 'ARR', 'Arrival about');
    if (A.dest.other) {
      const o = A.dest.other;
      const conf = pkg.notams.find((n) => n.place === R.icao && /CONFUSION/.test(n.flat) && n.flat.includes(`RUNWAY ${o.rwy}`));
      add(2, 'ARR', `Wind favours RWY ${o.rwy} at ${R.iata}; the OFP plans RWY ${pkg.arrRwy}`, `Forecast ${String(A.dest.windBase.dir).padStart(3, '0')}/${String(A.dest.windBase.spd).padStart(2, '0')} gives ${o.tail} kt tailwind on the planned runway. OFP landing figures and ${pkg.star || 'the arrival'} are for RWY ${pkg.arrRwy}.${conf ? ` ${conf.id}: ${conf.title} after vacating RWY ${o.rwy}.` : ''}`, `Load both runways. Run landing performance for RWY ${o.rwy} as well.`, 'wx');
    }
    if (A.dep.other) add(2, 'DEP', `Wind favours RWY ${A.dep.other.rwy} at ${D.iata}; the OFP plans RWY ${pkg.depRwy}`, `Forecast wind gives ${A.dep.other.tail} kt tailwind on the planned runway. OFP take-off figures and ${pkg.sid || 'the SID'} are for RWY ${pkg.depRwy}.`, `Run take-off performance for RWY ${A.dep.other.rwy} as well.`, 'wx');
    if (pkg.ldgPerf && pkg.ldgPerf.cond === 'DRY' && A.dest.wet) add(2, 'ARR', `OFP landing weight limit assumes a dry runway`, `Rain is forecast at ${R.iata} in your window.`, 'Work out the landing distance for wet.', 'wx');

    [['dep', D, pkg.depRwy, 'DEP'], ['dest', R, pkg.arrRwy, 'ARR']].forEach(([role, a, rwy, phase]) => {
      A.notams.filter((n) => n.role === role && n.active && n.level >= 3).forEach((n) => add(n.rwys.length && rwy && !n.rwys.includes(rwy) ? 2 : 3, phase, `${a.iata}: ${n.tags[0].toLowerCase()}${n.rwys.length ? ` (RWY ${n.rwys.slice(0, 2).join('/')})` : ''}`, `${n.id}: ${n.title}`, n.hoursInText ? 'Hours are in the NOTAM text: check them against your time.' : '', 'notam'));
    });
    const gp = nt(D.icao, 'ILS / LOC / GP').filter((n) => n.rwys.includes(pkg.depRwy));
    if (gp.length) add(2, 'DEP', `Return to ${D.iata}: RWY ${pkg.depRwy} has no full ILS`, `${ids(gp)}: ${gp[0].title}`, 'Brief a different approach or runway for an immediate return.', 'notam');
    const gps = A.notams.filter((n) => n.active && n.tags[0] === 'GPS' && ['dep', 'dest', 'altn'].includes(n.role));
    if (gps.length) add(2, gps.some((n) => n.role === 'dep') ? 'DEP' : 'ARR', `GPS interference at ${[...new Set(gps.map((n) => (n.place === D.icao ? D.iata : n.place === R.icao ? R.iata : n.place)))].join(', ')}`, `${ids(gps)}. The company asks for it in the TEM brief.`, 'Brief the cues and the raw-data fallback.', 'notam');
    const taxi = A.notams.filter((n) => n.active && n.role === 'dep' && n.tags[0] === 'TAXI HAZARD' && pkg.depRwy && n.flat.includes(pkg.depRwy));
    taxi.forEach((n) => add(2, 'DEP', `${D.iata} taxi hazard near RWY ${pkg.depRwy}`, `${n.id}: ${clip(n.flat.replace(/^.*?SUBJECT:\s*/, '').replace(n.company ? n.title : '', '').replace(/AUTHORITY.*$/, '').trim(), 230)}`, 'Mark it on the taxi chart.', 'notam'));

    // Alternates
    const f0 = A.altns[0];
    if (f0 && f0.issues.length) {
      const nm = (a) => a.iata || a.icao;
      const opt = A.altns.slice(1).find((a) => a.sev < 3);
      add(f0.sev, 'ALTN', `Filed alternate ${nm(f0)}: ${f0.issues.map((x) => x.txt).join(', ')}`, [...new Set(f0.issues.map((x) => x.note).filter(Boolean)), f0.keyNotams.length ? `${f0.keyNotams[0].id}: ${clip(f0.keyNotams[0].title, 150)}` : f0.notes.join('. ')].join(' '), opt && opt.alt.kg ? `Next option ${nm(opt)}: ${opt.alt.dist} NM, ${kg(opt.alt.kg - f0.alt.kg)} more fuel${opt.issues.length ? ` (${opt.issues.map((x) => x.txt).join(', ')})` : ''}.` : 'Compare the alternates in 1F.', 'div');
    }
    A.enr.filter((o) => o.era && o.level >= 2).forEach((o) => add(1, 'CRUISE', `En-route alternate ${o.iata || o.icao}: ${o.flags.filter((x) => x.lv >= 2).map((x) => `${x.txt} (${x.when})`).join(', ')}`, `Abeam about ${z(o.t)}.`, '', 'route'));
    const volc = A.notams.filter((n) => n.active && n.tags[0] === 'VOLCANO' && n.nearest).sort((a, b) => Math.min(a.nm, a.nearest.nm) - Math.min(b.nm, b.nearest.nm));
    if (volc.length && Math.min(volc[0].nm, volc[0].nearest.nm) <= 60) {
      const v = volc[0];
      const nm = (/^([A-Z ]+?) VOLCANO/.exec(v.flat) || [, 'Volcano'])[1];
      const lv = (/ALERT LVL (\d)/.exec(v.flat) || [])[1];
      add(1, 'ARR', `${title(nm)} volcano ${v.nearest.nm} NM from ${v.nearest.at}, ${v.nm} NM from the route${lv ? `, alert level ${lv}` : ''}`, `${v.id}.${v.why ? ` ${cap(v.why)}.` : ''}`, 'Stay clear of its vicinity if vectored or diverting.', 'notam');
    }
    if (pkg.raim && pkg.raim.outages.length) add(2, 'ARR', `RAIM outage: ${[...new Set(pkg.raim.outages.map((o) => o.apt))].join(', ')}`, pkg.raim.outages.slice(0, 3).map((o) => `${o.apt} RNP ${o.rnp}: ${o.text}`).join('; '), 'Plan a non-GNSS approach for that period.', 'div');
    if (pkg.mel) add(2, 'DEP', 'MEL / CDL item on the OFP', pkg.mel, 'Check the operational procedure and any fuel or performance penalty.', 'fuel');
    if (A.fuel && A.fuel.short) add(3, 'FUEL', `Block is ${kg(A.fuel.short)} below the suggested floor`, 'The threats above need more than the OFP extra covers.', 'See 1E.', 'fuel');
    if (T.slack < 10 && T.slack > -600) add(1, 'DEP', T.slack < 0 ? `Arrival ${-T.slack} min late on these times` : `Only ${T.slack} min of schedule margin`, `On blocks ${z(T.onBlocks)} against STA ${z(pkg.sta)}.`, '', 'div');
    const phase = { FUEL: 0, DEP: 1, CLIMB: 2, CRUISE: 3, ARR: 4, ALTN: 5 };
    A.threats.sort((a, b) => b.lv - a.lv || phase[a.phase] - phase[b.phase]);
  }

  const clip = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s\S*$/, '')} …` : s);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const title = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const PHEN = { 'EMBD TS': 'Embedded thunderstorms', 'OBSC TS': 'Obscured thunderstorms', 'FRQ TS': 'Frequent thunderstorms', 'SQL TS': 'Squall-line thunderstorms', 'EMBD TSGR': 'Embedded thunderstorms with hail', 'FRQ TSGR': 'Frequent thunderstorms with hail', 'SEV TURB': 'Severe turbulence', 'SEV ICE': 'Severe icing', 'VA CLD': 'Volcanic ash cloud', 'SEV MTW': 'Severe mountain wave' };
  const phenText = (p) => PHEN[p] || p;
  const moveText = (m) => (m === 'STNR' ? 'Stationary' : m.replace(/^MOV /, 'Moving ').replace(/ (\d+)KT/, (_, k) => ` ${+k} kt`));

  global.BriefingEngine = { looksLikeOfp, storageText, parse, analyse, whatIf, condText, phenText, moveText, fmt: { z, dz, kg, hm }, SCREEN, ALLOW };
})(typeof window !== 'undefined' ? window : globalThis);
