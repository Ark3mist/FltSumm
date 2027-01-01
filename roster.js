/**
 * FltSumm — Monthly Roster (ROST tab)
 * Parses the monthly crew roster PDF text (station local times), converts every time to UTC,
 * audits the parse against the roster's own columns and footer, merges flown sectors from
 * History (your log > company actual > plan), projects FTL cumulative limits, works out FDP /
 * rest per duty, and builds a "flown with" crew log from History + uploaded Crew Trip Reports.
 *
 * Data stays on this device (localStorage key fltsumm_roster_v1). Only parsed fields are kept:
 * no raw roster or crew report text is stored.
 */
(function (global) {
  'use strict';

  const STORE_KEY = 'fltsumm_roster_v1';
  const DAY = 86400000;
  const MIN = 60000;
  const DEFAULT_RULES = {
    groundPrefixes: '738, B738',
    noPairingIsGround: true,
    diffThresholdMins: 5,
    useCompanyActual: true,
    keepMonths: 6,
    shareCrewNames: false,
    allowanceGrade: 'C2-P',
    mealRule: 'whole',
    allowRegionByStn: {}
  };
  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON_ABBR = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /* ======================================================================
     Time zones: IANA zone per station, offsets via Intl (works offline and
     handles daylight saving). Single-zone countries by ISO code; stations in
     multi-zone countries listed by IATA.
     ====================================================================== */
  const COUNTRY_TZ = {
    MY: 'Asia/Kuala_Lumpur', SG: 'Asia/Singapore', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh',
    KH: 'Asia/Phnom_Penh', LA: 'Asia/Vientiane', MM: 'Asia/Yangon', PH: 'Asia/Manila', BN: 'Asia/Brunei',
    HK: 'Asia/Hong_Kong', MO: 'Asia/Macau', TW: 'Asia/Taipei', CN: 'Asia/Shanghai', JP: 'Asia/Tokyo',
    KR: 'Asia/Seoul', IN: 'Asia/Kolkata', BD: 'Asia/Dhaka', LK: 'Asia/Colombo', NP: 'Asia/Kathmandu',
    MV: 'Indian/Maldives', PK: 'Asia/Karachi', AE: 'Asia/Dubai', QA: 'Asia/Qatar', SA: 'Asia/Riyadh',
    OM: 'Asia/Muscat', BH: 'Asia/Bahrain', KW: 'Asia/Kuwait', TR: 'Europe/Istanbul', GB: 'Europe/London',
    IE: 'Europe/Dublin', FR: 'Europe/Paris', DE: 'Europe/Berlin', NL: 'Europe/Amsterdam', IT: 'Europe/Rome',
    CH: 'Europe/Zurich', BE: 'Europe/Brussels', AT: 'Europe/Vienna', NZ: 'Pacific/Auckland', TL: 'Asia/Dili',
    PG: 'Pacific/Port_Moresby', FJ: 'Pacific/Fiji', EG: 'Africa/Cairo', ZA: 'Africa/Johannesburg',
    KE: 'Africa/Nairobi', IR: 'Asia/Tehran', JO: 'Asia/Amman', MU: 'Indian/Mauritius'
  };
  const IATA_TZ = {
    // Indonesia (WIB / WITA / WIT)
    CGK: 'Asia/Jakarta', HLP: 'Asia/Jakarta', SUB: 'Asia/Jakarta', BDO: 'Asia/Jakarta', JOG: 'Asia/Jakarta',
    YIA: 'Asia/Jakarta', SRG: 'Asia/Jakarta', SOC: 'Asia/Jakarta', KNO: 'Asia/Jakarta', PDG: 'Asia/Jakarta',
    PKU: 'Asia/Jakarta', PLM: 'Asia/Jakarta', BTH: 'Asia/Jakarta', TNJ: 'Asia/Jakarta', BTJ: 'Asia/Jakarta',
    DJB: 'Asia/Jakarta', BKS: 'Asia/Jakarta', TKG: 'Asia/Jakarta', PGK: 'Asia/Jakarta', PNK: 'Asia/Pontianak',
    DPS: 'Asia/Makassar', LOP: 'Asia/Makassar', UPG: 'Asia/Makassar', BPN: 'Asia/Makassar', BDJ: 'Asia/Makassar',
    MDC: 'Asia/Makassar', KOE: 'Asia/Makassar', LBJ: 'Asia/Makassar', TRK: 'Asia/Makassar',
    DJJ: 'Asia/Jayapura', AMQ: 'Asia/Jayapura', TIM: 'Asia/Jayapura', SOQ: 'Asia/Jayapura',
    // Australia
    SYD: 'Australia/Sydney', CBR: 'Australia/Sydney', NTL: 'Australia/Sydney', MEL: 'Australia/Melbourne',
    AVV: 'Australia/Melbourne', HBA: 'Australia/Hobart', BNE: 'Australia/Brisbane', OOL: 'Australia/Brisbane',
    CNS: 'Australia/Brisbane', TSV: 'Australia/Brisbane', ADL: 'Australia/Adelaide', DRW: 'Australia/Darwin',
    PER: 'Australia/Perth',
    // Others commonly seen
    LAX: 'America/Los_Angeles', SFO: 'America/Los_Angeles', JFK: 'America/New_York', ORD: 'America/Chicago',
    YVR: 'America/Vancouver', SVO: 'Europe/Moscow', DME: 'Europe/Moscow', MAD: 'Europe/Madrid', BCN: 'Europe/Madrid'
  };

  const fmtCache = new Map();
  function tzOffsetMins(tz, utcMs) {
    let f = fmtCache.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
      });
      fmtCache.set(tz, f);
    }
    const p = {};
    f.formatToParts(new Date(utcMs)).forEach((x) => { p[x.type] = x.value; });
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    return Math.round((asUtc - Math.floor(utcMs / MIN) * MIN) / MIN);
  }

  let iataIndex = null;
  function iataCountry(iata) {
    if (!iataIndex) {
      iataIndex = {};
      const A = global.AIRPORTS || {};
      Object.keys(A).forEach((icao) => {
        const e = A[icao];
        const code = e && e[2] ? String(e[2]).toUpperCase() : '';
        if (code && !iataIndex[code]) iataIndex[code] = e[3];
      });
      const crp = global.CrewReportParser;
      if (crp) {
        ['KUL', 'PEN', 'BKI', 'KCH', 'CGK', 'BKK', 'HKT', 'SIN', 'HYD', 'MAA'].forEach((c) => {
          const icao = crp.resolveIcaoFromIata(c);
          if (icao && A[icao]) iataIndex[c] = A[icao][3];
        });
      }
    }
    return iataIndex[String(iata || '').toUpperCase()] || '';
  }

  /** Station time-zone resolver. Returns { tz, fixed } where fixed is a fixed offset in minutes. */
  function makeTzResolver(derived) {
    const cache = {};
    return function resolve(iata) {
      const code = String(iata || '').toUpperCase();
      if (cache[code]) return cache[code];
      let r = null;
      if (IATA_TZ[code]) r = { tz: IATA_TZ[code], how: 'table' };
      else {
        const cc = iataCountry(code);
        if (cc && COUNTRY_TZ[cc]) r = { tz: COUNTRY_TZ[cc], how: 'country' };
        else if (cc === 'ID') r = { tz: 'Asia/Jakarta', how: 'assumed' };
      }
      if (!r && derived && Number.isFinite(derived[code])) r = { fixed: derived[code], how: 'derived' };
      cache[code] = r;
      return r;
    };
  }

  function offsetAt(zone, utcMs) {
    if (!zone) return null;
    if (Number.isFinite(zone.fixed)) return zone.fixed;
    try {
      return tzOffsetMins(zone.tz, utcMs);
    } catch (e) {
      return null;
    }
  }

  /** Local wall clock (date ISO + HH:MM) at a zone -> UTC ms. */
  function localToUtc(dateIso, hhmm, zone) {
    if (!zone || !dateIso || !hhmm) return null;
    const [y, m, d] = dateIso.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    const wall = Date.UTC(y, m - 1, d, hh, mm);
    const o1 = offsetAt(zone, wall);
    if (o1 === null) return null;
    let utc = wall - o1 * MIN;
    const o2 = offsetAt(zone, utc);
    if (o2 !== null && o2 !== o1) utc = wall - o2 * MIN;
    return utc;
  }

  function utcToLocalParts(utcMs, zone) {
    const off = offsetAt(zone, utcMs);
    if (off === null) return null;
    const t = new Date(utcMs + off * MIN);
    return {
      date: t.toISOString().slice(0, 10),
      hhmm: t.toISOString().slice(11, 16),
      mins: t.getUTCHours() * 60 + t.getUTCMinutes(),
      off
    };
  }

  /* ======================================================================
     Small helpers
     ====================================================================== */
  const isTime = (s) => /^\d{1,2}:\d{2}$/.test(s || '');
  const tmins = (s) => {
    const m = String(s || '').match(/^(\d{1,3}):(\d{2})$/);
    return m ? +m[1] * 60 + +m[2] : null;
  };
  const pad = (n) => String(n).padStart(2, '0');
  function hm(mins, { sign = false } = {}) {
    if (!Number.isFinite(mins)) return '--:--';
    const neg = mins < 0;
    const a = Math.round(Math.abs(mins));
    return `${neg ? '−' : sign ? '+' : ''}${Math.floor(a / 60)}:${pad(a % 60)}`;
  }
  const zClock = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 16).replace(':', '') + 'Z' : '----Z');
  const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
  const utcHHMM = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 16) : '');
  function rosterDateToIso(s) {
    const m = String(s || '').match(/^(\d{2})-([A-Z]{3})-(\d{4})$/i);
    if (!m || !MONTHS[m[2].toUpperCase()]) return '';
    return `${m[3]}-${pad(MONTHS[m[2].toUpperCase()])}-${m[1]}`;
  }
  function addDaysIso(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function fmtDay(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const dow = DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${dow} ${pad(d)} ${MON_ABBR[m - 1].charAt(0)}${MON_ABBR[m - 1].slice(1).toLowerCase()}`;
  }
  const canonFlt = (f) => String(f || '').replace(/\s+/g, '').toUpperCase().replace(/^MAS(?=\d)/, 'MH');
  function toIata(code) {
    const c = String(code || '').toUpperCase().trim();
    if (c.length === 3) return c;
    if (c.length === 4 && global.CrewReportParser) return global.CrewReportParser.resolveIataFromIcao(c) || c;
    return c;
  }
  const esc = (s) =>
    String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function groundPrefixList(rules) {
    return String(rules.groundPrefixes || '')
      .split(/[,\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  }

  /* ======================================================================
     Roster text parser (monthly roster PDF, station local times)
     ====================================================================== */
  function isRosterText(text) {
    const t = String(text || '').replace(/\s+/g, ' ');
    return /\d{2}-[A-Z]{3}-\d{4} to \d{2}-[A-Z]{3}-\d{4}/i.test(t) && /Duty Start/i.test(t) && /Block Hrs/i.test(t) && /Station\s+local/i.test(t);
  }

  /**
   * A month's roster can start on the last day of the month before (31-DEC to 31-JAN). File it under the
   * month it is for, and drop up to 7 days of overhang, keeping a duty that runs past midnight into the month.
   */
  function clipToMonth(rec, zone) {
    const p = rec.period;
    if (!p || !p.from || !p.to) return Object.assign({}, rec, { month: '' });
    const span = Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY);
    const month = addDaysIso(p.from, Math.floor(span / 2)).slice(0, 7);
    const first = `${month}-01`;
    const last = addDaysIso(`${addDaysIso(first, 31).slice(0, 7)}-01`, -1);
    const over = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
    if (over(p.from, first) > 7 || over(last, p.to) > 7) return Object.assign({}, rec, { month: p.from.slice(0, 7) });
    const from = p.from < first ? first : p.from;
    const to = p.to > last ? last : p.to;
    const start = localToUtc(from, '00:00', zone);
    return Object.assign({}, rec, {
      month,
      period: { from, to },
      days: (rec.days || []).filter((d) => d.date >= from && d.date <= to),
      duties: (rec.duties || []).filter((d) => d.date <= to && (d.date >= from || d.endMs > start))
    });
  }

  function parseRosterText(text, rules) {
    rules = Object.assign({}, DEFAULT_RULES, rules || {});
    const prefixes = groundPrefixList(rules);
    const flat = String(text || '').replace(/[ \t]+/g, ' ');
    const audit = [];
    const owner = {};
    const hdr = flat.match(/^(.*?)\s(\d{5,8})\s*·\s*([A-Z0-9]+)\s*·\s*([A-Z]{3})\s*·\s*([A-Z]+)\s*·\s*(\d{2}-[A-Z]{3}-\d{4})\s+to\s+(\d{2}-[A-Z]{3}-\d{4})/im);
    if (hdr) {
      owner.name = hdr[1].replace(/\s+/g, ' ').trim();
      owner.staffNo = hdr[2];
      owner.fleet = hdr[3];
      owner.base = hdr[4];
      owner.rank = hdr[5];
    }
    const period = hdr ? { from: rosterDateToIso(hdr[6]), to: rosterDateToIso(hdr[7]) } : null;
    const genM = flat.match(/Generated\s+(\d{2}-[A-Z]{3}-\d{4})/i);
    const generated = genM ? rosterDateToIso(genM[1]) : '';

    const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    let i0 = lines.findIndex((l) => /^Date Day Duty Start Item/i.test(l));
    if (i0 < 0) i0 = lines.findIndex((l) => /^\d{2}-[A-Z]{3}-\d{4}\s/i.test(l)) - 1;
    const iEnd = lines.findIndex((l, i) => i > i0 && /^Statistics\b/i.test(l));
    const body = lines.slice(i0 + 1, iEnd > 0 ? iEnd : lines.length);

    const days = {};
    const rawDuties = [];
    let cur = null;
    let pending = null;
    let rowDate = '';

    const closeDuty = () => {
      if (cur) rawDuties.push(cur);
      cur = null;
    };

    body.forEach((line) => {
      let tok = line.split(' ');
      let report = '';
      const dm = tok[0] && rosterDateToIso(tok[0]);
      if (dm) {
        rowDate = dm;
        tok = tok.slice(1);
        if (tok[0] && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i.test(tok[0])) tok = tok.slice(1);
        if (!days[rowDate]) days[rowDate] = { date: rowDate, codes: [] };
      }
      if (!rowDate) return;
      // E/N/L column (Early start / Night duty / Late finish) sits before Duty Start, e.g.
      // "16-DEC-2026 Wed E 06:40 MH1384 KUL 07:55 KBR 09:00 ..." or "N 23:30 MH199 > dep next day".
      // Without this the flag was read as the item and the whole line (first sector) was lost.
      let flag = '';
      if (tok.length > 1 && /^[ENL]$/i.test(tok[0]) && (isTime(tok[1]) || /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/i.test(tok[1]))) {
        flag = tok[0].toUpperCase();
        tok = tok.slice(1);
      }
      if (tok[0] && isTime(tok[0])) {
        report = tok[0];
        tok = tok.slice(1);
      }
      const item = (tok[0] || '').toUpperCase();
      if (!item) return;
      const rest = tok.slice(1);

      // "MH199 > dep next day": report marker for the next row's sector
      if (rest[0] === '>' || /^>?\s*dep\b/i.test(rest.join(' '))) {
        pending = { date: rowDate, time: report, item };
        return;
      }
      const hasTimes = rest.length >= 4 && /^[A-Z]{3}$/.test(rest[0]) && isTime(rest[1]) && /^[A-Z]{3}$/.test(rest[2]) && isTime(rest[3]);
      if (!hasTimes) {
        if (/^[A-Z]{1,4}$/.test(item)) {
          days[rowDate].codes.push({ code: item, station: /^[A-Z]{3}$/.test(rest[0] || '') ? rest[0] : '' });
        } else {
          audit.push({ level: 'caution', text: `Line not understood on ${fmtDay(rowDate)}: "${line}"` });
        }
        return;
      }
      const dep = rest[0];
      const depT = rest[1];
      const arr = rest[2];
      const arrT = rest[3];
      const tail = rest.slice(4);
      let dutyEnd = '';
      let plus1 = false;
      let wt = '';
      let ac = '';
      let block = null;
      let dutyHrs = null;
      const wtIdx = tail.findIndex((t) => /^[A-Z]{2,4}$/.test(t));
      const timeRe = /^(\d{1,2}:\d{2})(\(\+1\))?$/;
      const before = (wtIdx >= 0 ? tail.slice(0, wtIdx) : tail).filter((t) => timeRe.test(t));
      const after = wtIdx >= 0 ? tail.slice(wtIdx + 1) : [];
      if (wtIdx >= 0) {
        wt = tail[wtIdx];
        if (before[0]) {
          const mm = before[0].match(timeRe);
          dutyEnd = mm[1];
          plus1 = !!mm[2];
        }
        const at = after.filter(isTime);
        block = at[0] !== undefined ? tmins(at[0]) : null;
        dutyHrs = at[1] !== undefined ? tmins(at[1]) : null;
        const lastTok = after[after.length - 1];
        if (lastTok && !isTime(lastTok) && /^[A-Z0-9]{3}$/.test(lastTok)) ac = lastTok;
      } else {
        // no work type (ground duty): [duty end] [duty hours]
        if (before[0]) {
          const mm = before[0].match(timeRe);
          dutyEnd = mm[1];
          plus1 = !!mm[2];
        }
        if (before[1]) dutyHrs = tmins(before[1].match(timeRe)[1]);
      }
      const flightLike = /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(item);
      const prefixGround = prefixes.some((p) => item.startsWith(p));
      const ground = prefixGround || (rules.noPairingIsGround && dep === arr) || !flightLike;

      const startNew = !!report || !!pending || !cur || ground;
      if (startNew) {
        closeDuty();
        const rep = report ? { date: rowDate, time: report } : pending ? { date: pending.date, time: pending.time } : null;
        cur = { report: rep, items: [], end: null, dutyHrs: null, ground, flag };
        pending = null;
        if (!rep) audit.push({ level: 'caution', text: `${item} on ${fmtDay(rowDate)}: no report time on the roster (duty may start in the previous month).` });
      }
      cur.items.push({ item, date: rowDate, dep, depT, arr, arrT, wt, block, ac, ground });
      if (dutyHrs !== null) cur.dutyHrs = (cur.dutyHrs || 0) + dutyHrs;
      if (dutyEnd) {
        cur.end = { date: rowDate, time: dutyEnd, plus1, station: arr };
        closeDuty();
      }
    });
    closeDuty();

    // Footer statistics
    const fl = flat.replace(/\s+/g, ' ');
    const grab = (re) => {
      const m = fl.match(re);
      return m ? tmins(m[1]) : null;
    };
    let dutyHoursStat = null;
    const dutyRe = /(Flying )?Duty Hours (\d+:\d{2})/g;
    let dmm;
    while ((dmm = dutyRe.exec(fl)) !== null) if (!dmm[1]) dutyHoursStat = tmins(dmm[2]);
    const sectorsM = fl.match(/Sectors (\d+)/);
    const stats = {
      block: grab(/Block Hours (\d+:\d{2})/),
      flyingDuty: grab(/Flying Duty Hours (\d+:\d{2})/),
      duty: dutyHoursStat,
      sectors: sectorsM ? +sectorsM[1] : null
    };

    // Time zones: table / country first; unknown stations derived from block time where possible
    const stations = new Set();
    rawDuties.forEach((d) => d.items.forEach((it) => { stations.add(it.dep); stations.add(it.arr); }));
    const derived = {};
    let resolver = makeTzResolver(derived);
    const unknown = [...stations].filter((s) => !resolver(s));
    if (unknown.length) {
      rawDuties.forEach((d) => d.items.forEach((it) => {
        if (it.ground || !it.block) return;
        const zd = resolver(it.dep);
        const za = resolver(it.arr);
        if (zd && !za && !Number.isFinite(derived[it.arr])) {
          const depU = localToUtc(it.date, it.depT, zd);
          const arrU = depU + it.block * MIN;
          const [yy, mo, dd] = it.date.split('-').map(Number);
          const [ah, am] = it.arrT.split(':').map(Number);
          let off = Math.round((Date.UTC(yy, mo - 1, dd, ah, am) - arrU) / MIN);
          while (off > 14 * 60) off -= 1440;
          while (off < -12 * 60) off += 1440;
          derived[it.arr] = off;
        }
      }));
      resolver = makeTzResolver(derived);
      unknown.forEach((s) => {
        const z = resolver(s);
        if (!z) audit.push({ level: 'caution', text: `No time zone for ${s}: its times cannot be converted to UTC.` });
        else audit.push({ level: 'info', text: `${s}: UTC offset ${hm(z.fixed, { sign: true })} worked out from block time (station not in the time-zone table).` });
      });
    }
    [...stations].forEach((s) => {
      const z = resolver(s);
      if (z && z.how === 'assumed') audit.push({ level: 'info', text: `${s}: assumed Western Indonesia time (WIB). Check if this station is in WITA / WIT.` });
    });

    // Build duties in UTC
    const allDuties = [];
    rawDuties.forEach((rd, idx) => {
      const first = rd.items[0];
      const last = rd.items[rd.items.length - 1];
      const sectors = rd.items.map((it) => {
        const zd = resolver(it.dep);
        const za = resolver(it.arr);
        const depMs = localToUtc(it.date, it.depT, zd);
        let arrMs = localToUtc(it.date, it.arrT, za);
        if (Number.isFinite(depMs) && Number.isFinite(arrMs)) while (arrMs <= depMs) arrMs += DAY;
        const calc = Number.isFinite(depMs) && Number.isFinite(arrMs) ? Math.round((arrMs - depMs) / MIN) : null;
        return {
          flt: it.item,
          dep: it.dep,
          arr: it.arr,
          date: it.date,
          depLocal: it.depT,
          arrLocal: it.arrT,
          depMs,
          arrMs,
          wt: it.wt,
          ac: it.ac,
          blockRoster: it.block,
          blockCalc: calc,
          ground: it.ground,
          company: !!(generated && it.date < generated)
        };
      });
      const repStn = first.dep;
      let reportMs = rd.report ? localToUtc(rd.report.date, rd.report.time, resolver(repStn)) : null;
      if (Number.isFinite(reportMs) && Number.isFinite(sectors[0].depMs) && reportMs > sectors[0].depMs) reportMs -= DAY;
      let endMs = null;
      if (rd.end) {
        endMs = localToUtc(rd.end.date, rd.end.time, resolver(rd.end.station));
        if (rd.end.plus1 && Number.isFinite(endMs)) endMs += DAY;
        const lastArr = sectors[sectors.length - 1].arrMs;
        if (Number.isFinite(endMs) && Number.isFinite(lastArr)) while (endMs < lastArr) endMs += DAY;
      }
      if (!Number.isFinite(reportMs) && Number.isFinite(sectors[0].depMs)) reportMs = rd.ground ? sectors[0].depMs : sectors[0].depMs - 75 * MIN;
      if (!Number.isFinite(endMs)) {
        const la = sectors[sectors.length - 1].arrMs;
        if (Number.isFinite(la)) endMs = la + (rd.ground ? 0 : 30 * MIN);
        audit.push({ level: 'caution', text: `${first.item} on ${fmtDay(first.date)}: no duty end on the roster; using last arrival${rd.ground ? '' : ' + 30 min'}.` });
      }
      const dutyCalc = Number.isFinite(reportMs) && Number.isFinite(endMs) ? Math.round((endMs - reportMs) / MIN) : null;
      const d = {
        id: `${first.date}-${first.item}-${idx}`,
        kind: rd.ground ? 'ground' : 'flight',
        item: rd.ground ? first.item : '',
        date: rd.report ? rd.report.date : first.date,
        reportLocal: rd.report ? rd.report.time : '',
        reportStn: repStn,
        endStn: rd.end ? rd.end.station : last.arr,
        endLocal: rd.end ? rd.end.time : '',
        reportMs,
        endMs,
        dutyRoster: rd.dutyHrs,
        dutyCalc,
        company: !!(generated && first.date < generated),
        sectors: rd.ground ? [] : sectors,
        groundStart: rd.ground ? sectors[0] : null
      };
      if (d.dutyRoster !== null && dutyCalc !== null && Math.abs(d.dutyRoster - dutyCalc) > 1) {
        audit.push({ level: 'caution', text: `${rd.ground ? first.item : rd.items.map((x) => x.item).join(' ')} on ${fmtDay(d.date)}: duty ${hm(dutyCalc)} from the times ≠ ${hm(d.dutyRoster)} on the roster.` });
      }
      d.sectors.forEach((s) => {
        if (s.wt !== 'OBS' && s.blockRoster && s.blockCalc !== null && Math.abs(s.blockRoster - s.blockCalc) > 1) {
          audit.push({ level: 'info', text: `${s.flt} ${s.dep}–${s.arr} (${fmtDay(s.date)}): block ${hm(s.blockRoster)} on the roster ≠ ${hm(s.blockCalc)} from the times. Totals use the times.` });
        }
      });
      allDuties.push(d);
    });

    // Lead-in / run-out days belong to the neighbouring month's roster, and the footer leaves them out
    const cut = clipToMonth({ period, days: Object.values(days), duties: allDuties }, zoneFor(owner.base || 'KUL'));
    const duties = cut.duties;

    // Parse-completeness checks against the roster's own footer
    const sumBlockCol = duties.reduce((n, d) => n + d.sectors.reduce((k, s) => k + (s.blockRoster || 0), 0), 0);
    const sumDutyCol = duties.reduce((n, d) => n + (d.dutyRoster || 0), 0);
    const nSectors = duties.reduce((n, d) => n + d.sectors.length, 0);
    const checks = [];
    if (stats.block !== null) checks.push({ label: 'Block column', got: sumBlockCol, want: stats.block, ok: Math.abs(sumBlockCol - stats.block) <= 1, fmt: hm });
    if (stats.duty !== null) checks.push({ label: 'Duty column', got: sumDutyCol, want: stats.duty, ok: Math.abs(sumDutyCol - stats.duty) <= 1, fmt: hm });
    if (stats.sectors !== null) checks.push({ label: 'Sectors', got: nSectors, want: stats.sectors, ok: nSectors === stats.sectors, fmt: String });
    const groundDuties = duties.filter((d) => d.kind === 'ground');
    if (stats.flyingDuty !== null && stats.duty !== null) {
      const g = groundDuties.reduce((n, d) => n + (d.dutyRoster || 0), 0);
      checks.push({ label: 'Ground duty', got: g, want: stats.duty - stats.flyingDuty, ok: Math.abs(g - (stats.duty - stats.flyingDuty)) <= 1, fmt: hm });
    }
    const dutyMatches = duties.filter((d) => d.dutyRoster !== null && d.dutyCalc !== null && Math.abs(d.dutyRoster - d.dutyCalc) <= 1).length;
    const dutyChecked = duties.filter((d) => d.dutyRoster !== null && d.dutyCalc !== null).length;

    const ok = !!(period && duties.length);
    return {
      ok,
      owner,
      period: cut.period,
      month: cut.month,
      generated,
      days: cut.days,
      duties,
      stats,
      checks,
      dutyCheck: { matched: dutyMatches, checked: dutyChecked },
      groundItems: groundDuties.map((d) => d.item),
      audit
    };
  }

  /* ======================================================================
     Store
     ====================================================================== */
  function blankStore() {
    return { version: 1, rosters: {}, rules: Object.assign({}, DEFAULT_RULES), crew: {}, overrides: {}, extras: {}, lastImport: null };
  }
  let store = blankStore();
  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const s = raw ? JSON.parse(raw) : null;
      store = Object.assign(blankStore(), s || {});
      store.rules = Object.assign({}, DEFAULT_RULES, store.rules || {});
      // Rosters saved under the wrong month by v108 and earlier
      Object.keys(store.rosters).forEach((mk) => {
        const rec = store.rosters[mk];
        if (!rec || !rec.period) return;
        const fixed = clipToMonth(rec, zoneFor((rec.owner && rec.owner.base) || 'KUL'));
        if (fixed.month === mk || !fixed.month) return;
        delete store.rosters[mk];
        const there = store.rosters[fixed.month];
        if (!there || String(there.importedAt || '') < String(rec.importedAt || '')) store.rosters[fixed.month] = fixed;
        if (store.lastImport && store.lastImport.month === mk) store.lastImport = { month: fixed.month, at: rec.importedAt, changes: null, previousGenerated: '' };
      });
    } catch (e) {
      store = blankStore();
    }
    return store;
  }
  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
      return true;
    } catch (e) {
      return false;
    }
  }

  const sectorKey = (s) => `${canonFlt(s.flt)}|${s.dep}|${s.date}`;

  /** Import a parsed roster: keep the earlier plan for sectors that now carry actual times; list changes. */
  function importParsed(parsed) {
    const old = store.rosters[parsed.month];
    const oldSecs = [];
    if (old) old.duties.forEach((d) => d.sectors.forEach((s) => oldSecs.push(s)));
    const changes = [];
    const usedOld = new Set();
    const dutyOf = new Map();
    if (old) old.duties.forEach((d) => d.sectors.forEach((s) => dutyOf.set(s, d)));
    parsed.duties.forEach((d) => {
      d.sectors.forEach((s, si) => {
        const o = oldSecs.find((x) => !usedOld.has(x) && canonFlt(x.flt) === canonFlt(s.flt) && x.dep === s.dep && Math.abs((x.plan ? x.plan.depMs : x.depMs) - s.depMs) < 12 * 3600000);
        if (o) {
          usedOld.add(o);
          s.plan = o.plan || (!o.company ? { depMs: o.depMs, arrMs: o.arrMs } : null);
          // Flown rows carry actual times: keep the last published plan beside them
          if (s.company) s.pub = o.company ? o.pub || o.plan || null : { depMs: o.depMs, arrMs: o.arrMs };
          const od = dutyOf.get(o);
          if (d.company && od && si === d.sectors.length - 1 && od.sectors.indexOf(o) === od.sectors.length - 1) {
            d.pub = od.company ? od.pub || null : { reportMs: od.reportMs, endMs: od.endMs };
          }
          if (o.depMs !== s.depMs || o.arrMs !== s.arrMs) changes.push(`${s.flt} ${fmtDay(s.date)}: ${zClock(o.depMs)}–${zClock(o.arrMs)} → ${zClock(s.depMs)}–${zClock(s.arrMs)}${s.company ? ' (actual)' : ''}`);
        } else if (old) {
          changes.push(`${s.flt} ${s.dep}–${s.arr} ${fmtDay(s.date)}: new`);
        }
      });
    });
    if (old) {
      oldSecs.filter((x) => !usedOld.has(x)).forEach((x) => changes.push(`${x.flt} ${x.dep}–${x.arr} ${fmtDay(x.date)}: removed`));
      const oldG = old.duties.filter((d) => d.kind === 'ground');
      const newG = parsed.duties.filter((d) => d.kind === 'ground');
      oldG.forEach((g) => {
        if (!newG.some((n) => n.item === g.item && n.date === g.date)) changes.push(`${g.item} ${fmtDay(g.date)}: removed`);
      });
      newG.forEach((g) => {
        if (!oldG.some((o) => o.item === g.item && o.date === g.date)) changes.push(`${g.item} ${fmtDay(g.date)}: new`);
      });
    }
    const rec = {
      month: parsed.month,
      owner: parsed.owner,
      period: parsed.period,
      generated: parsed.generated,
      importedAt: new Date().toISOString(),
      days: parsed.days,
      duties: parsed.duties,
      stats: parsed.stats,
      checks: parsed.checks,
      dutyCheck: parsed.dutyCheck,
      groundItems: parsed.groundItems,
      audit: parsed.audit
    };
    store.rosters[parsed.month] = rec;
    // Retention: keep the newest N months
    const months = Object.keys(store.rosters).sort();
    const keep = Math.max(1, +store.rules.keepMonths || DEFAULT_RULES.keepMonths);
    while (months.length > keep) delete store.rosters[months.shift()];
    store.lastImport = { month: parsed.month, at: rec.importedAt, changes: old ? changes : null, previousGenerated: old ? old.generated : '' };
    saveStore();
    return store.lastImport;
  }

  /** Attach crew from a parsed Crew Trip Report (only names, ranks, staff numbers per sector are kept). */
  function attachCrewReport(parsed) {
    if (!parsed || !Array.isArray(parsed.days)) return 0;
    let n = 0;
    const ownerId = String(parsed.pilotStaffNo || '');
    parsed.days.forEach((day) => {
      (day.sectors || []).forEach((sec) => {
        const deck = (sec.deckCrew || []).filter((c) => c && c.id && c.id !== ownerId).map((c) => ({ id: c.id, name: c.name, rank: c.rank }));
        const cabin = (sec.cabinCrew || []).filter((c) => c && c.id).map((c) => ({ id: c.id, name: c.name, rank: c.rank, icc: !!c.isIcc, stepsDownAfter: c.stepsDownAfter || '' }));
        if (!deck.length && !cabin.length) return;
        const key = `${canonFlt(sec.flightNumber)}|${String(sec.depIata || '').toUpperCase()}|${sec.date || day.date || ''}`;
        store.crew[key] = { flt: sec.flightNumber, dep: sec.depIata, arr: sec.arrIata, date: sec.date || day.date, deck, cabin, ownerId, at: new Date().toISOString() };
        n++;
      });
    });
    if (n) saveStore();
    return n;
  }

  /* ======================================================================
     Merge roster + History into one timeline
     ====================================================================== */
  let bridge = null;
  function historyDuties() {
    try {
      return bridge && bridge.historyDuties ? bridge.historyDuties() || [] : [];
    } catch (e) {
      return [];
    }
  }

  function postFlight(fleet) {
    return global.FTL ? global.FTL.postFlightMins('FC', fleet || 'B737') : 30;
  }

  function buildTimeline(nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const rules = store.rules;
    const thr = Math.max(0, +rules.diffThresholdMins || 0);
    const hist = historyDuties();
    const hSecs = [];
    hist.forEach((hd, hi) => hd.sectors.forEach((s, si) => hSecs.push({ hd, hi, si, s, used: false })));
    const duties = [];
    const months = Object.keys(store.rosters).sort();
    months.forEach((mk) => {
      const r = store.rosters[mk];
      r.duties.forEach((d) => {
        // Overnight duty from the month before: that month's own roster has it
        if (d.date.slice(0, 7) < mk && store.rosters[d.date.slice(0, 7)]) return;
        const out = {
          id: d.id,
          month: mk,
          kind: d.kind,
          item: d.item,
          date: d.date,
          reportStn: d.reportStn,
          endStn: d.endStn,
          rosterReportMs: d.reportMs,
          rosterEndMs: d.endMs,
          reportMs: d.reportMs,
          endMs: d.endMs,
          fleet: r.owner && r.owner.fleet,
          base: r.owner && r.owner.base,
          company: d.company,
          source: 'roster',
          sectors: [],
          histIdx: new Set()
        };
        d.sectors.forEach((s) => {
          const ref = s.plan ? s.plan.depMs : s.depMs;
          let best = null;
          hSecs.forEach((h) => {
            if (h.used) return;
            if (canonFlt(h.s.flt) !== canonFlt(s.flt) || toIata(h.s.dep) !== s.dep) return;
            if (!Number.isFinite(h.s.stdMs)) return;
            const diff = Math.min(Math.abs(h.s.stdMs - ref), Math.abs(h.s.stdMs - s.depMs));
            if (diff <= 6 * 3600000 && (!best || diff < best.diff)) best = { h, diff };
          });
          const key = sectorKey(s);
          const sec = {
            key,
            flt: s.flt,
            dep: s.dep,
            arr: s.arr,
            date: s.date,
            wt: s.wt,
            ac: s.ac,
            plan: s.plan || (!s.company ? { depMs: s.depMs, arrMs: s.arrMs } : null),
            companyTimes: s.company ? { depMs: s.depMs, arrMs: s.arrMs } : null,
            rosterDepMs: s.depMs,
            rosterArrMs: s.arrMs,
            blockRoster: s.blockRoster,
            blockCalc: s.blockCalc,
            mine: null,
            status: 'planned',
            flags: []
          };
          if (best) {
            best.h.used = true;
            out.histIdx.add(best.h.hi);
            const hs = best.h.s;
            sec.mine = { outMs: hs.outMs, inMs: hs.inMs, blockMins: hs.blockMins, arr: toIata(hs.arr), ref: hs.ref, stdMs: hs.stdMs, staMs: hs.staMs };
            sec.status = 'logged';
            sec.crew = hs.crew || [];
            if (sec.mine.arr && sec.mine.arr !== s.arr) sec.flags.push({ level: 'caution', text: `diverted to ${sec.mine.arr}` });
            if (sec.companyTimes && Number.isFinite(hs.outMs) && Number.isFinite(hs.inMs)) {
              const dOut = Math.round((hs.outMs - s.depMs) / MIN);
              const dIn = Math.round((hs.inMs - s.arrMs) / MIN);
              const parts = [];
              if (Math.abs(dOut) > thr) parts.push(`OUT ${hm(dOut, { sign: true })}`);
              if (Math.abs(dIn) > thr) parts.push(`IN ${hm(dIn, { sign: true })}`);
              if (parts.length) sec.flags.push({ level: 'caution', text: `${parts.join(' · ')} vs company` });
            }
          } else {
            const ov = store.overrides[key];
            const ref2 = Number.isFinite(s.depMs) ? s.depMs : 0;
            if (ov === 'cancelled') sec.status = 'cancelled';
            else if (s.company) sec.status = rules.useCompanyActual ? 'company' : 'not-logged';
            else if (ov === 'flown') sec.status = 'flown';
            else if (ref2 + 12 * 3600000 < now) sec.status = 'not-logged';
          }
          out.sectors.push(sec);
        });
        duties.push(out);
      });
    });

    // Unrostered sectors of History duties that matched a roster duty; whole History duties with no roster match
    const histToDuty = new Map();
    duties.forEach((d) => d.histIdx.forEach((hi) => histToDuty.set(hi, d)));
    hSecs.forEach((h) => {
      if (h.used) return;
      const d = histToDuty.get(h.hi);
      if (!d) return;
      h.used = true;
      d.sectors.push({
        key: `H|${h.hi}|${h.si}`,
        flt: h.s.flt,
        dep: toIata(h.s.dep),
        arr: toIata(h.s.arr),
        date: h.hd.date,
        mine: { outMs: h.s.outMs, inMs: h.s.inMs, blockMins: h.s.blockMins, arr: toIata(h.s.arr), ref: h.s.ref },
        status: 'unrostered',
        crew: h.s.crew || [],
        flags: [{ level: 'caution', text: 'not on the roster' }]
      });
      d.sectors.sort((a, b) => effDep(a) - effDep(b));
    });
    hist.forEach((hd, hi) => {
      if (histToDuty.has(hi) || !hd.sectors.length) return;
      duties.push({
        id: `H-${hi}`,
        month: hd.date ? hd.date.slice(0, 7) : '',
        kind: 'flight',
        date: hd.date,
        reportStn: toIata(hd.sectors[0] && hd.sectors[0].dep),
        endStn: toIata(hd.sectors[hd.sectors.length - 1] && hd.sectors[hd.sectors.length - 1].arr),
        reportMs: hd.reportMs,
        endMs: hd.endMs,
        historyOnly: true,
        source: 'history',
        sectors: hd.sectors.map((s, si) => ({
          key: `H|${hi}|${si}`,
          flt: s.flt,
          dep: toIata(s.dep),
          arr: toIata(s.arr),
          date: hd.date,
          wt: s.wt || '',
          mine: { outMs: s.outMs, inMs: s.inMs, blockMins: s.blockMins, arr: toIata(s.arr), ref: s.ref },
          status: 'logged',
          crew: s.crew || [],
          flags: []
        })),
        histIdx: new Set([hi])
      });
    });

    // Effective duty times: your report time and last IN where logged
    duties.forEach((d) => {
      if (d.kind === 'ground' || d.historyOnly) return;
      const live = d.sectors.filter((s) => s.status !== 'cancelled');
      if (!live.length) {
        d.cancelled = true;
        return;
      }
      const hdList = [...d.histIdx].map((hi) => hist[hi]).filter(Boolean);
      const hRep = hdList.find((hd) => Number.isFinite(hd.reportMs) && !hd.reportEst);
      if (hRep && Number.isFinite(d.rosterReportMs) && Math.abs(hRep.reportMs - d.rosterReportMs) < 12 * 3600000) d.reportMs = hRep.reportMs;
      const last = live[live.length - 1];
      const lastIn = last.mine && Number.isFinite(last.mine.inMs) ? last.mine.inMs : null;
      if (lastIn !== null) d.endMs = lastIn + postFlight(d.fleet) * MIN;
      else if (last.status === 'unrostered') d.endMs = Math.max(d.endMs || 0, effArr(last) + postFlight(d.fleet) * MIN);
      d.flown = live.every((s) => ['logged', 'company', 'unrostered', 'flown'].includes(s.status));
      d.actualSource = live.some((s) => s.status === 'logged') ? 'log' : live.some((s) => s.status === 'company') ? 'company' : 'plan';
    });
    applySwapsAndExtras(duties);
    duties.forEach((d) => {
      d.dutyMins = Number.isFinite(d.reportMs) && Number.isFinite(d.endMs) ? Math.round((d.endMs - dutyStart(d)) / MIN) : null;
    });
    const list = duties.filter((d) => !d.cancelled && Number.isFinite(d.reportMs)).sort((a, b) => a.reportMs - b.reportMs);
    // FDP / rest / flags
    list.forEach((d, i) => {
      d.metrics = dutyMetrics(d, list[i - 1]);
    });
    return list;
  }

  /** Start of the duty period: standby start when called out, else report. */
  const dutyStart = (d) => (Number.isFinite(d.standbyStartMs) ? d.standbyStartMs : d.reportMs);
  const clash = (a, b, c, d) => Math.min(b, d) - Math.max(a, c) > 30 * MIN;
  const hasLogged = (d) => d.sectors.some((s) => s.mine);

  /** Home standby wholly inside 2200-0800 LT with no call-out counts half (OM-A 7.5.17(4)c); anything else in full. */
  function standbyWeight(x) {
    if (x.called || x.place !== 'home') return 1;
    const z = baseZone();
    const a = utcToLocalParts(x.startMs, z);
    if (!a) return 1;
    const from = a.mins < 480 ? a.mins + 1440 : a.mins; // minutes on a 2200 (1320) .. 0800 (1920) scale
    return from >= 1320 && from + (x.endMs - x.startMs) / MIN <= 1920 ? 0.5 : 1;
  }

  /**
   * 1. A rostered flight duty that overlaps one you actually logged was swapped: it must not count twice.
   * 2. Standby and call-ups entered in ROST 0C. A call-up is a placeholder until its flights are closed.
   */
  function applySwapsAndExtras(duties) {
    const timed = (d) => !d.cancelled && Number.isFinite(d.reportMs) && Number.isFinite(d.endMs);
    const flown = duties.filter((d) => timed(d) && d.kind === 'flight' && hasLogged(d));
    duties.forEach((d) => {
      if (d.kind !== 'flight' || d.historyOnly || !timed(d) || hasLogged(d)) return;
      if (flown.some((f) => clash(d.reportMs, d.endMs, f.reportMs, f.endMs))) d.cancelled = true;
    });
    Object.values(store.extras || {}).forEach((x) => {
      if (!x || !x.id) return;
      const base = { id: `X-${x.id}`, extra: x.id, kind: 'ground', reportStn: baseStn(), endStn: baseStn(), source: 'extra', sectors: [], histIdx: new Set() };
      const add = (o) => {
        const day = utcToLocalParts(o.reportMs, baseZone());
        duties.push(Object.assign(base, { date: day ? day.date : '', month: day ? day.date.slice(0, 7) : '' }, o));
      };
      if (!x.called) {
        duties.forEach((d) => {
          if (d.kind === 'ground' && !d.extra && timed(d) && clash(d.reportMs, d.endMs, x.startMs, x.endMs)) d.cancelled = true; // same standby on the roster
        });
        add({ item: 'STANDBY', reportMs: x.startMs, endMs: x.endMs, weight: standbyWeight(x) });
        return;
      }
      const target =
        flown.find((d) => clash(d.reportMs, d.endMs, x.reportMs, x.endMs)) ||
        duties.find((d) => d.kind === 'flight' && timed(d) && Math.abs(d.reportMs - x.reportMs) <= 90 * MIN);
      if (target) {
        if (Number.isFinite(x.startMs) && x.startMs < target.reportMs) target.standbyStartMs = x.startMs;
        return;
      }
      duties.forEach((d) => {
        if (d.kind === 'flight' && !d.extra && timed(d) && !hasLogged(d) && clash(d.reportMs, d.endMs, x.reportMs, x.endMs)) d.cancelled = true;
      });
      add({ item: 'CALL-UP', reportMs: x.reportMs, endMs: x.endMs, standbyStartMs: Number.isFinite(x.startMs) ? x.startMs : null, flyMins: x.flyMins || 0 });
    });
  }

  function effDep(s) {
    if (s.mine && Number.isFinite(s.mine.outMs)) return s.mine.outMs;
    if (s.companyTimes) return s.companyTimes.depMs;
    return Number.isFinite(s.rosterDepMs) ? s.rosterDepMs : s.plan ? s.plan.depMs : 0;
  }
  function effArr(s) {
    if (s.mine && Number.isFinite(s.mine.inMs)) return s.mine.inMs;
    if (s.companyTimes) return s.companyTimes.arrMs;
    return Number.isFinite(s.rosterArrMs) ? s.rosterArrMs : s.plan ? s.plan.arrMs : 0;
  }
  function effBlock(s) {
    if (s.status === 'cancelled' || s.wt === 'OBS') return 0;
    if (s.mine && Number.isFinite(s.mine.blockMins)) return s.mine.blockMins;
    const a = effDep(s);
    const b = effArr(s);
    return a && b && b > a ? Math.round((b - a) / MIN) : 0;
  }

  let sharedResolver = null;
  function zoneFor(stn) {
    if (!sharedResolver) sharedResolver = makeTzResolver(null);
    return sharedResolver(stn);
  }

  function dutyMetrics(d, prev) {
    const m = { flags: [] };
    const zr = zoneFor(d.reportStn);
    const rep = Number.isFinite(d.reportMs) ? utcToLocalParts(d.reportMs, zr) : null;
    if (rep) m.reportLocal = rep.hhmm;
    const ze = zoneFor(d.endStn);
    const end = Number.isFinite(d.endMs) ? utcToLocalParts(d.endMs, ze) : null;
    if (end) m.endLocal = end.hhmm;
    if (prev && Number.isFinite(prev.endMs) && Number.isFinite(d.reportMs)) {
      m.restMins = Math.round((dutyStart(d) - prev.endMs) / MIN);
      m.minRestMins = global.FTL && Number.isFinite(prev.dutyMins) ? global.FTL.minRestMins('FC', prev.dutyMins) : 720;
    }
    if (d.kind !== 'flight' || !rep || !global.FTL) return m;
    const live = d.sectors.filter((s) => s.status !== 'cancelled');
    if (!live.length) return m;
    const lastIn = effArr(live[live.length - 1]);
    const post = postFlight(d.fleet);
    const res = global.FTL.calculate({
      crew: 'FC',
      fleet: d.fleet || 'B737',
      atBase: !d.base || d.reportStn === d.base,
      acclimatised: true,
      reportLocal: rep.mins,
      sectors: Math.min(8, live.length),
      standbyMins: Number.isFinite(d.standbyStartMs) ? Math.round((d.reportMs - d.standbyStartMs) / MIN) : undefined,
      lastOnChocksLocal: rep.mins + Math.round((lastIn - d.reportMs) / MIN)
    });
    if (res && Number.isFinite(res.allowableFdpMins)) {
      res.allowableFdpMins = standbyFdpCap(res.allowableFdpMins, d.standbyStartMs, d.reportMs, live.length, zr);
      m.maxFdpMins = res.allowableFdpMins;
      m.fdpMins = Math.round((lastIn - d.reportMs) / MIN);
      m.fdpMarginMins = res.allowableFdpMins - m.fdpMins;
      m.latestOnMs = d.reportMs + res.allowableFdpMins * MIN;
    }
    // Disruptive-duty flags (report-station local clock, as ftl.js)
    if (rep.mins >= 300 && rep.mins <= 419) m.flags.push('early');
    const dur = d.dutyMins || Math.round((lastIn + post * MIN - d.reportMs) / MIN);
    const endClock = (rep.mins + dur) % 1440;
    if (endClock >= 60 && endClock <= 119) m.flags.push('late');
    for (let t = 0; t <= dur; t += 5) {
      const c = (rep.mins + t) % 1440;
      if (c >= 120 && c <= 299) {
        m.flags.push('night');
        break;
      }
    }
    return m;
  }

  /* ======================================================================
     Cumulative totals
     ====================================================================== */
  function overlap(a, b, lo, hi) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    return Math.max(0, (Math.min(b, hi) - Math.max(a, lo)) / MIN);
  }
  function sumWindow(list, lo, hi) {
    let duty = 0;
    let fly = 0;
    list.forEach((d) => {
      duty += overlap(dutyStart(d), d.endMs, lo, hi) * (d.weight || 1);
      if (d.flyMins && d.endMs > d.reportMs) fly += (d.flyMins * overlap(d.reportMs, d.endMs, lo, hi)) / ((d.endMs - d.reportMs) / MIN);
      if (d.kind === 'flight') {
        d.sectors.forEach((s) => {
          if (s.status === 'cancelled' || s.wt === 'OBS') return;
          const a = s.mine && Number.isFinite(s.mine.outMs) ? s.mine.outMs : effDep(s);
          const b = s.mine && Number.isFinite(s.mine.inMs) ? s.mine.inMs : effArr(s);
          fly += overlap(a, b, lo, hi);
        });
      }
    });
    return { duty: Math.round(duty), fly: Math.round(fly) };
  }
  function coverageStartMs() {
    const months = Object.keys(store.rosters).sort();
    if (!months.length) return null;
    const r = store.rosters[months[0]];
    return localToUtc(r.period.from, '00:00', zoneFor((r.owner && r.owner.base) || 'KUL'));
  }

  /** True when every base-local date from..to (inclusive) falls inside a loaded roster. */
  function datesCovered(fromIso, toIso) {
    const periods = Object.values(store.rosters).map((r) => r.period).filter((p) => p && p.from && p.to);
    if (!periods.length) return false;
    let iso = fromIso;
    while (iso <= toIso) {
      const p = periods.find((x) => x.from <= iso && x.to >= iso);
      if (!p) return false;
      iso = addDaysIso(p.to, 1);
    }
    return true;
  }

  function rosterOwner() {
    const months = Object.keys(store.rosters).sort();
    const r = months.length ? store.rosters[months[months.length - 1]] : null;
    return (r && r.owner) || {};
  }
  const baseStn = () => rosterOwner().base || 'KUL';
  function baseZone() {
    return zoneFor(baseStn());
  }

  /** 7.5.7(1): the standby start sets the FDP band unless the report time's band is more limiting (lower one used). */
  function standbyFdpCap(allowed, standbyMs, reportMs, sectors, zone) {
    if (!Number.isFinite(standbyMs) || !global.FTL) return allowed;
    const p = utcToLocalParts(standbyMs, zone);
    const t = p && global.FTL.tableFdp({ crew: 'FC', acclimatised: true, startLocalMins: p.mins, sectors: Math.max(1, Math.min(8, sectors)) });
    if (!t || !Number.isFinite(t.mins)) return allowed;
    return Math.min(allowed, t.mins - Math.max(0, (reportMs - standbyMs) / MIN - 360));
  }

  /* ======================================================================
     Rest and days off (OM-A 7.5.12 / 7.5.15, flight crew)
     A day off = 34 h free of duty including 2 local nights (8 h within 2200-0800). Days marked AD on a
     training roster count as off when nothing was assigned, which is what the timeline shows.
     ====================================================================== */
  function dutyLegality(nowMs, listIn) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = listIn || buildTimeline(now);
    const zone = baseZone();
    const home = baseStn();
    const today = utcToLocalParts(now, zone).date;
    // Unbroken roster cover around today (else the latest)
    const blocks = [];
    Object.values(store.rosters)
      .map((r) => r.period)
      .filter((p) => p && p.from && p.to)
      .sort((a, b) => a.from.localeCompare(b.from))
      .forEach((p) => {
        const last = blocks[blocks.length - 1];
        if (last && p.from <= addDaysIso(last.to, 1)) last.to = p.to > last.to ? p.to : last.to;
        else blocks.push({ from: p.from, to: p.to });
      });
    if (!blocks.length) return null;
    const cover = blocks.find((b) => b.from <= today && b.to >= today) || blocks[blocks.length - 1];
    const lo = localToUtc(cover.from, '00:00', zone);
    const hi = localToUtc(addDaysIso(cover.to, 1), '00:00', zone);
    const inCover = list.filter((d) => Number.isFinite(d.endMs) && d.endMs > lo && dutyStart(d) < hi);

    const off = new Map(); // date -> 'base' | 'away'
    const nightsIn = (a, b, stn) => {
      if (!(b - a >= 34 * 60 * MIN)) return [];
      const z = zoneFor(stn) || zone;
      const nights = [];
      let iso = addDaysIso(utcToLocalParts(a, z).date, -1);
      const end = utcToLocalParts(b, z).date;
      for (; iso <= end; iso = addDaysIso(iso, 1)) {
        const n0 = localToUtc(iso, '22:00', z);
        const n1 = localToUtc(addDaysIso(iso, 1), '08:00', z);
        if (Math.min(b, n1) - Math.max(a, n0) >= 480 * MIN) nights.push(iso);
      }
      return nights;
    };
    const freeGap = (a, b, stn, atBase) => {
      const nights = nightsIn(a, b, stn);
      for (let i = 1; i < nights.length; i++) off.set(nights[i], atBase ? 'base' : 'away');
      return nights;
    };
    // Days off that a late finish would cost (or has cost), at base
    const thin = [];
    const lost = [];
    let prev = null;
    const checkMargin = (d, nights) => {
      const next = dutyStart(d);
      const z = zoneFor(home) || zone;
      const planEnd = Number.isFinite(prev.rosterEndMs) ? prev.rosterEndMs : prev.endMs;
      const planned = nightsIn(planEnd, next, home);
      const night1 = planned.length ? localToUtc(addDaysIso(planned[0], 1), '08:00', z) - 480 * MIN : 0;
      if (planned.length > 1 && prev.endMs > planEnd && nights.length < planned.length) {
        planned.slice(1).filter((iso) => !off.has(iso)).forEach((iso) => lost.push({ date: iso, end: prev.endMs, planEnd, next, fix: prev.endMs + 34 * 60 * MIN, night1 }));
      }
      if (nights.length < 2 || next <= now || prev.flown) return;
      // One day off: 34 h before the next report. Any block: 8 h of the first night left before 0800
      const by = Math.min(localToUtc(addDaysIso(nights[0], 1), '08:00', z) - 480 * MIN, nights.length === 2 ? next - 34 * 60 * MIN : Infinity);
      const margin = Math.round((by - prev.endMs) / MIN);
      if (margin < 60) thin.push({ date: nights[1], margin, by, next, end: prev.endMs, night1, flt: prev.sectors.length ? prev.sectors[prev.sectors.length - 1].flt : prev.item || '' });
    };
    let end = lo;
    let stn = inCover.length ? inCover[0].reportStn || home : home;
    const short = [];
    let tight = null;
    inCover.forEach((d) => {
      const atBase = stn === home && (d.reportStn || home) === home;
      const nights = freeGap(end, dutyStart(d), stn, atBase);
      if (prev && atBase) checkMargin(d, nights);
      if (d.endMs > end) {
        prev = d;
        end = d.endMs;
        stn = d.endStn || home;
      }
      const m = d.metrics || {};
      if (Number.isFinite(m.restMins)) {
        const margin = m.restMins - m.minRestMins;
        const row = { date: d.date, rest: m.restMins, min: m.minRestMins, margin };
        if (margin < 0) short.push(row);
        if (!tight || margin < tight.margin) tight = row;
      }
    });
    freeGap(end, hi, stn, stn === home);

    const dates = [];
    for (let iso = cover.from; iso <= cover.to; iso = addDaysIso(iso, 1)) dates.push(iso);
    // (3)a: days between days off
    let run = { n: 0, from: '', to: '' };
    let cur = 0;
    dates.forEach((iso, i) => {
      cur = off.has(iso) ? 0 : cur + 1;
      if (cur > run.n) run = { n: cur, from: dates[i - cur + 1], to: iso };
    });
    // (3)b: a pair of days off within 14 days of the previous pair
    const pairCheck = (has) => {
      const isPair = (iso) => has(iso) && has(addDaysIso(iso, 1));
      const late = [];
      let due = null;
      dates.forEach((iso) => {
        if (!isPair(iso) || isPair(addDaysIso(iso, 1))) return; // last pair of each run
        const last = addDaysIso(iso, 1);
        const limit = addDaysIso(last, 14);
        let ok = false;
        for (let k = addDaysIso(last, 1); addDaysIso(k, 1) <= limit; k = addDaysIso(k, 1)) if (isPair(k)) ok = true;
        if (ok) return;
        if (limit <= cover.to) late.push({ last, limit });
        else due = { last, limit };
      });
      return { late, due };
    };
    const isPair = (iso) => off.has(iso) && off.has(addDaysIso(iso, 1));
    const { late, due } = pairCheck((d) => off.has(d));
    // (3)c: 8 days off at base in any 4 weeks
    const n28 = (iso) => {
      let n = 0;
      for (let i = 0; i < 28; i++) if (off.get(addDaysIso(iso, -i)) === 'base') n++;
      return n;
    };
    // OM-A defines a week as Monday 0000 to Sunday 2359 LT, so "any consecutive 4 weeks" is four of those
    const sundayOf = (iso) => addDaysIso(iso, (7 - new Date(`${iso}T00:00:00Z`).getUTCDay()) % 7);
    let least = null;
    dates.forEach((iso) => {
      if (sundayOf(iso) !== iso || addDaysIso(iso, -27) < cover.from) return;
      const n = n28(iso);
      if (!least || n < least.n) least = { n, from: addDaysIso(iso, -27), to: iso };
    });
    // The 4-week blocks that would drop below 8 without that day
    [...thin, ...lost].forEach((t) => {
      const spare = lost.includes(t) ? 0 : 1;
      t.blocks = dates.filter((iso) => sundayOf(iso) === iso && iso >= t.date && addDaysIso(iso, -27) <= t.date && addDaysIso(iso, -27) >= cover.from && n28(iso) - spare < 8);
      // Days in a row without a day off, and the pair rule, if that day does not count
      const has = (d) => d !== t.date && off.has(d);
      let a = t.date;
      let b = t.date;
      while (addDaysIso(a, -1) >= cover.from && !has(addDaysIso(a, -1))) a = addDaysIso(a, -1);
      while (addDaysIso(b, 1) <= cover.to && !has(addDaysIso(b, 1))) b = addDaysIso(b, 1);
      t.run = { n: Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1, from: a, to: b };
      const other = lost.includes(t) ? pairCheck((d) => d === t.date || off.has(d)).late : late;
      t.pairs = pairCheck(has).late.filter((l) => !other.some((o) => o.limit === l.limit && o.last === l.last));
    });
    const state = {};
    dates.forEach((iso) => {
      const a = localToUtc(iso, '00:00', zone);
      const b = a + DAY;
      const on = inCover.filter((d) => dutyStart(d) < b && d.endMs > a);
      state[iso] = off.has(iso) ? 'off' : on.length ? (on.every((d) => d.item === 'STANDBY') ? 'standby' : 'duty') : 'free';
    });
    /** Running counts at the end of one day, across month ends. */
    const on = (iso) => {
      const to4 = sundayOf(iso);
      const from4 = addDaysIso(to4, -27);
      let streak = 0;
      let k = iso;
      while (k >= cover.from && !off.has(k)) {
        streak++;
        k = addDaysIso(k, -1);
      }
      let pair = '';
      for (let d = iso; !pair && addDaysIso(d, -1) >= cover.from; d = addDaysIso(d, -1)) if (isPair(addDaysIso(d, -1))) pair = d;
      return {
        date: iso,
        from4,
        to4,
        off4: n28(to4), // whole weeks, so the rest of this week counts as rostered
        full4: from4 >= cover.from && to4 <= cover.to,
        off28: n28(iso),
        full28: addDaysIso(iso, -27) >= cover.from,
        streak,
        streakOpen: k < cover.from, // no day off found since the first loaded roster
        lastOff: k >= cover.from ? k : '',
        pair,
        pairDue: pair ? addDaysIso(pair, 14) : ''
      };
    };
    return { cover, today, asOf: today < cover.from ? cover.from : today > cover.to ? cover.to : today, off, state, run, late, due, least, short, tight, thin, lost, home, on };
  }

  /** Before / after figures for a standby or call-up that is not saved yet. */
  function whatIf(x, nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const before = { limits: limitStatus(now), legal: dutyLegality(now) };
    const keep = store.extras;
    const rostered = buildTimeline(now);
    store.extras = Object.assign({}, keep, { [x.id]: x });
    try {
      const list = buildTimeline(now);
      const i = list.findIndex((d) => d.extra === x.id || (x.called && d.standbyStartMs === x.startMs && Math.abs(d.reportMs - x.reportMs) <= 90 * MIN));
      const mine = i >= 0 ? list[i] : null;
      const ids = new Set(list.map((d) => d.id));
      return {
        before,
        after: { limits: limitStatus(now), legal: dutyLegality(now, list) },
        rest: mine && mine.metrics,
        next: i >= 0 && list[i + 1] ? { date: list[i + 1].date, item: list[i + 1].item, m: list[i + 1].metrics } : null,
        replaced: rostered.filter((d) => !ids.has(d.id)).map((d) => `${d.sectors.map((s) => s.flt).join(' / ') || d.item} (${fmtDay(d.date)})`),
        weight: mine ? mine.weight || 1 : 1
      };
    } finally {
      store.extras = keep;
    }
  }

  /** The 12 calendar months ending with the month before `iso` (OM-A 7.5.16 b). */
  function twelveMonthsBefore(iso) {
    const [y, m] = iso.split('-').map(Number);
    const d = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
    return { from: d(y - 1, m - 1, 1), to: d(y, m - 1, 0) };
  }

  /**
   * Live cumulative limits (OM-A 7.5.16 / 7.5.17, flight crew).
   * now    = duty done so far: closed flights, plus rostered duties already past. A duty in progress
   *          counts from report to the last closed on-chocks only.
   * ahead  = highest total on any day from today to the end of the loaded rosters, as planned.
   * Windows are whole base-local days ending today, as in ROST 0E.
   */
  function limitStatus(nowMs) {
    const F = global.FTL && global.FTL.LIMITS;
    if (!F) return null;
    const clock = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = buildTimeline(clock);
    if (!list.length) return null;
    const live = (d) => d.sectors.filter((s) => s.status !== 'cancelled');
    const lastLoggedIn = (d) => Math.max(-Infinity, ...d.sectors.map((s) => (s.mine && Number.isFinite(s.mine.inMs) ? s.mine.inMs : -Infinity)));
    let ref = clock;
    const done = [];
    let assumed = 0;
    list.forEach((d) => {
      const logged = d.kind === 'flight' ? lastLoggedIn(d) : -Infinity;
      const secs = live(d);
      let cut = null;
      if (Number.isFinite(logged)) {
        const all = secs.every((s) => s.mine && Number.isFinite(s.mine.inMs));
        cut = all && Number.isFinite(d.endMs) ? d.endMs : logged;
        if (Number.isFinite(d.endMs) && d.endMs <= clock) cut = Math.max(cut, d.endMs);
      } else if (Number.isFinite(d.endMs) && d.endMs <= clock) cut = d.endMs;
      if (cut === null) return;
      if (cut > ref) ref = cut;
      done.push({ d, cut });
    });
    const zone = baseZone();
    const today = utcToLocalParts(ref, zone).date;
    const hiOf = (iso) => localToUtc(addDaysIso(iso, 1), '00:00', zone);
    const flown = done.map(({ d, cut }) => Object.assign({}, d, { endMs: cut, sectors: d.sectors.filter((s) => effDep(s) < cut) }));
    const lo28 = hiOf(today) - 28 * DAY;
    done.forEach(({ d, cut }) => {
      if (d.kind === 'flight' && cut > lo28) assumed += live(d).filter((s) => !s.mine && s.status !== 'company' && effDep(s) < cut).length;
    });
    const total = (src, iso, n) => sumWindow(src, hiOf(iso) - n * DAY, hiOf(iso));
    const lastIso = list.reduce((m, d) => (d.extra && d.date > m ? d.date : m), Object.values(store.rosters).reduce((m, r) => (r.period && r.period.to > m ? r.period.to : m), ''));
    const defs = [
      { key: 'd7', short: '7D', label: 'Duty 7 days', n: 7, f: 'duty', limit: F.cumulative.FC.d7 },
      { key: 'd14', short: '14D', label: 'Duty 14 days', n: 14, f: 'duty', limit: F.cumulative.FC.d14 },
      { key: 'd28', short: '28D', label: 'Duty 28 days', n: 28, f: 'duty', limit: F.cumulative.FC.d28 },
      { key: 'fh28', short: 'FLY 28D', label: 'Flying 28 days', n: 28, f: 'fly', limit: F.flyingHours.d28 }
    ];
    const rows = defs.map((x) => {
      const now = total(flown, today, x.n)[x.f];
      let ahead = null;
      for (let iso = today; lastIso && iso <= lastIso; iso = addDaysIso(iso, 1)) {
        const mins = total(list, iso, x.n)[x.f];
        if (!ahead || mins > ahead.mins) ahead = { mins, date: iso };
      }
      const complete = datesCovered(addDaysIso(today, -(x.n - 1)), today);
      const level = now > x.limit ? 'over' : now > 0.9 * x.limit || (ahead && ahead.mins > 0.9 * x.limit) ? 'near' : complete ? 'ok' : 'unknown';
      return Object.assign({}, x, { from: addDaysIso(today, -(x.n - 1)), to: today, now, left: x.limit - now, ahead, aheadOver: !!(ahead && ahead.mins > x.limit), complete, level });
    });
    const m12 = twelveMonthsBefore(today);
    const fly12 = sumWindow(list, localToUtc(m12.from, '00:00', zone), hiOf(m12.to)).fly;
    const c12 = datesCovered(m12.from, m12.to);
    rows.push({ key: 'fh12', short: 'FLY 12M', label: 'Flying 12 months', limit: F.flyingHours.m12, now: fly12, left: F.flyingHours.m12 - fly12, ahead: null, aheadOver: false, complete: c12, level: fly12 > F.flyingHours.m12 ? 'over' : fly12 > 0.9 * F.flyingHours.m12 ? 'near' : c12 ? 'ok' : 'unknown', from: m12.from, to: m12.to });
    return { rows, today, assumed, hasRoster: !!lastIso };
  }

  /** Totals before a given moment (for SETT 5A "before this duty"). */
  function cumulativeBefore(ms, list) {
    list = list || buildTimeline();
    const w = (n) => sumWindow(list, ms - n * DAY, ms);
    const zone = baseZone();
    const iso = utcToLocalParts(ms, zone).date;
    const m12 = twelveMonthsBefore(iso);
    const cov = (n) => datesCovered(utcToLocalParts(ms - n * DAY, zone).date, iso);
    return {
      d7: w(7).duty,
      d14: w(14).duty,
      d28: w(28).duty,
      fh28: w(28).fly,
      fh12: sumWindow(list, localToUtc(m12.from, '00:00', zone), localToUtc(addDaysIso(m12.to, 1), '00:00', zone)).fly,
      complete: { d7: cov(7), d14: cov(14), d28: cov(28), fh12: datesCovered(m12.from, m12.to) },
      coverageMs: coverageStartMs()
    };
  }

  /** Daily rolling totals for one roster month (windows end at local midnight at base). */
  function rollingForMonth(mk, list) {
    const r = store.rosters[mk];
    if (!r) return [];
    list = list || buildTimeline();
    const zb = zoneFor((r.owner && r.owner.base) || 'KUL');
    const out = [];
    for (let iso = r.period.from; iso <= r.period.to; iso = addDaysIso(iso, 1)) {
      const hi = localToUtc(addDaysIso(iso, 1), '00:00', zb);
      const row = { date: iso };
      [7, 14, 28].forEach((n) => {
        row[`d${n}`] = sumWindow(list, hi - n * DAY, hi).duty;
        row[`c${n}`] = datesCovered(addDaysIso(iso, -(n - 1)), iso);
      });
      row.fh28 = sumWindow(list, hi - 28 * DAY, hi).fly;
      out.push(row);
    }
    return out;
  }

  /** Roster ground-duty minutes by UTC report date (for History's Duty Range Summary). */
  function groundDutyByUtcDate() {
    const map = new Map();
    Object.values(store.rosters).forEach((r) => {
      r.duties.forEach((d) => {
        if (d.kind !== 'ground' || !Number.isFinite(d.reportMs) || !Number.isFinite(d.endMs)) return;
        const k = isoDate(d.reportMs);
        map.set(k, (map.get(k) || 0) + Math.round((d.endMs - d.reportMs) / MIN));
      });
    });
    Object.values(store.extras || {}).forEach((x) => {
      // Standby time only: the flights of a call-up are in History once closed
      if (!x || !Number.isFinite(x.startMs)) return;
      const stop = x.called ? x.reportMs : x.endMs;
      const k = isoDate(x.startMs);
      if (stop > x.startMs) map.set(k, (map.get(k) || 0) + Math.round(((stop - x.startMs) / MIN) * standbyWeight(x)));
    });
    return map;
  }
  function coversDates(fromIso, toIso) {
    return Object.values(store.rosters).some((r) => r.period && r.period.from <= toIso && r.period.to >= fromIso);
  }

  /* ======================================================================
     Load a rostered duty (whole pairing) into the app
     ====================================================================== */
  /** All rostered flight duties across loaded months, in time order, with their roster month owner. */
  function rawFlightDuties() {
    const out = [];
    Object.keys(store.rosters).sort().forEach((mk) => {
      const r = store.rosters[mk];
      r.duties.forEach((d) => {
        if (d.kind === 'flight' && d.sectors.length && Number.isFinite(d.reportMs)) out.push({ d, r });
      });
    });
    return out.sort((a, b) => a.d.reportMs - b.d.reportMs);
  }

  /**
   * The pairing a duty belongs to: duties chained by layovers (ends away from base, next duty
   * reports at that station within 4 days) until the crew is back at base.
   */
  function pairingFor(dutyId) {
    const all = rawFlightDuties();
    const i = all.findIndex((x) => x.d.id === dutyId);
    if (i < 0) return null;
    const base = (all[i].r.owner && all[i].r.owner.base) || 'KUL';
    const linked = (a, b) => a.d.endStn !== base && a.d.endStn === b.d.reportStn && b.d.reportMs - a.d.endMs < 4 * DAY && b.d.reportMs > a.d.endMs;
    let lo = i;
    while (lo > 0 && linked(all[lo - 1], all[lo])) lo--;
    let hi = i;
    while (hi < all.length - 1 && linked(all[hi], all[hi + 1])) hi++;
    return { items: all.slice(lo, hi + 1), activeIdx: i - lo, base };
  }

  /** First pairing that still has a duty not yet flown (in progress or ahead). */
  function nextPairing(nowMs, list) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const tl = list || buildTimeline(now);
    const flown = new Set(tl.filter((d) => d.flown).map((d) => d.id));
    const next = rawFlightDuties().find((x) => !flown.has(x.d.id) && Number.isFinite(x.d.endMs) && x.d.endMs > now - 2 * 3600000);
    if (!next) return null;
    const p = pairingFor(next.d.id);
    if (p) p.activeIdx = p.items.findIndex((x) => x.d.id === next.d.id);
    return p;
  }

  /* ======================================================================
     Plan against log: what was rostered, and what you closed
     ====================================================================== */
  /** Planned duty: {reportMs, endMs, block, known}. known is false where only actual times were ever loaded. */
  function planOf(rd, d, fleet) {
    const block = (x) => (Number.isFinite(x.depMs) && Number.isFinite(x.arrMs) && x.arrMs > x.depMs ? Math.round((x.arrMs - x.depMs) / MIN) : 0);
    if (rd.kind === 'ground') return { reportMs: rd.reportMs, endMs: rd.endMs, block: 0, known: true };
    let known = true;
    let log = false;
    let sum = 0;
    let lastArr = null;
    rd.sectors.forEach((s) => {
      let t = s.company ? s.pub || s.plan : s;
      if (!t && d) {
        // The schedule your own log carries for that flight
        const m = (d.sectors.find((x) => x.key === sectorKey(s)) || {}).mine;
        if (m && Number.isFinite(m.stdMs) && Number.isFinite(m.staMs)) {
          t = { depMs: m.stdMs, arrMs: m.staMs };
          log = true;
        }
      }
      if (!t) {
        known = false;
        t = s;
      }
      lastArr = t.arrMs;
      if (s.wt !== 'OBS') sum += block(t);
    });
    if (rd.pub) return { reportMs: rd.pub.reportMs, endMs: rd.pub.endMs, block: sum, known, log };
    const endMs = rd.company && known && Number.isFinite(lastArr) ? lastArr + postFlight(fleet) * MIN : rd.endMs;
    return { reportMs: rd.reportMs, endMs, block: sum, known, log };
  }

  const isAway = (stn, base) => !!toIata(stn) && toIata(stn) !== toIata(base);

  /**
   * One row per flight duty of the month, with both sides, and totals over the duties you have closed.
   * Only fully closed (or dropped) duties with a known plan count, on both sides, so a part-flown
   * month compares like with like. month = the whole month as planned.
   */
  function planVsLog(mk, nowMs, timeline) {
    const r = store.rosters[mk];
    if (!r) return null;
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = timeline || buildTimeline(now);
    const inPeriod = (iso) => iso && iso >= r.period.from && iso <= r.period.to;
    const base = toIata((r.owner && r.owner.base) || 'KUL');
    const A = global.Allowances;
    const rate = A ? A.paRate(store.rules.allowanceGrade) : 0;
    const byId = new Map(list.map((d) => [d.id, d]));
    const mins = (x) => (Number.isFinite(x.reportMs) && Number.isFinite(x.endMs) ? Math.round((x.endMs - x.reportMs) / MIN) : 0);
    const paid = (secs) => secs.some((s) => s.wt !== 'OBS');
    const isLogged = (d) => {
      const live = d.sectors.filter((s) => s.status !== 'cancelled');
      return live.length > 0 && Number.isFinite(d.dutyMins) && live.every((s) => s.mine && Number.isFinite(s.mine.blockMins));
    };
    // The planned sequence, across month ends, gives the planned layovers
    const seq = [];
    Object.keys(store.rosters).sort().forEach((m) => {
      const R = store.rosters[m];
      R.duties.forEach((rd) => {
        if (rd.date.slice(0, 7) < m && store.rosters[rd.date.slice(0, 7)]) return;
        seq.push({ rd, m, plan: planOf(rd, byId.get(rd.id), R.owner && R.owner.fleet) });
      });
    });
    seq.sort((a, b) => a.plan.reportMs - b.plan.reportMs);
    const meals = (stn, from, to) => (A && Number.isFinite(from) && Number.isFinite(to) ? layoverMeals(stn, from, to).amount : 0);

    const month = { flightDuties: 0, groundDuties: 0, sectors: 0, block: 0, duty: 0, pa: 0, meals: 0, noPlan: 0 };
    const rows = [];
    const callUp = (p) => list.some((d) => d.extra && d.item === 'CALL-UP' && clash(d.reportMs, d.endMs, p.reportMs, p.endMs));
    const logMeals = (d) => {
      if (!isAway(d.endStn, base)) return 0;
      const next = list[list.indexOf(d) + 1];
      if (!next || !(next.kind === 'ground' || isLogged(next))) return null; // the layover is not finished in your log
      return meals(d.endStn, d.endMs, dutyStart(next));
    };
    seq.forEach(({ rd, m, plan }, i) => {
      if (m !== mk || !inPeriod(rd.date)) return;
      const next = seq[i + 1];
      const away = isAway(rd.endStn, base);
      const planMeals = away ? (next ? meals(rd.endStn, plan.endMs, next.plan.reportMs) : 0) : 0;
      const duty = mins(plan);
      month.duty += duty;
      month.meals += planMeals;
      if (rd.kind === 'ground') {
        month.groundDuties++;
        return;
      }
      const pa = paid(rd.sectors) ? (duty / 60) * rate : 0;
      month.flightDuties++;
      month.sectors += rd.sectors.length;
      month.block += plan.block;
      month.pa += pa;
      if (!plan.known) month.noPlan++;
      const d = byId.get(rd.id);
      const row = {
        id: rd.id,
        date: rd.date,
        flights: rd.sectors.map((s) => s.flt).join(' '),
        plan: { duties: 1, sectors: rd.sectors.length, duty, block: plan.block, pa, meals: away && !next ? null : planMeals },
        known: plan.known,
        fromLog: !!plan.log,
        log: null,
        state: ''
      };
      if (!d) {
        if (callUp(plan)) row.state = 'open';
        else {
          row.state = 'dropped';
          row.log = { duties: 0, sectors: 0, duty: 0, block: 0, pa: 0, meals: 0 };
        }
      } else if (isLogged(d)) {
        const live = d.sectors.filter((s) => s.status !== 'cancelled');
        row.state = 'logged';
        row.flights = d.sectors.map((s) => s.flt).join(' ');
        row.log = { duties: 1, sectors: live.length, duty: d.dutyMins, block: d.sectors.reduce((n, s) => n + effBlock(s), 0), pa: paid(live) ? (d.dutyMins / 60) * rate : 0, meals: logMeals(d) };
      } else row.state = d.sectors.some((s) => s.mine) ? 'part' : d.endMs > now ? 'ahead' : 'open';
      rows.push(row);
    });
    list.forEach((d) => {
      if (!d.historyOnly || !inPeriod(d.date) || !isLogged(d)) return;
      rows.push({
        id: d.id,
        date: d.date,
        flights: d.sectors.map((s) => s.flt).join(' '),
        plan: { duties: 0, sectors: 0, duty: 0, block: 0, pa: 0, meals: 0 },
        known: true,
        log: { duties: 1, sectors: d.sectors.length, duty: d.dutyMins, block: d.sectors.reduce((n, s) => n + effBlock(s), 0), pa: paid(d.sectors) ? (d.dutyMins / 60) * rate : 0, meals: logMeals(d) },
        state: 'extra'
      });
    });
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const zero = () => ({ duties: 0, sectors: 0, duty: 0, block: 0, pa: 0, meals: 0 });
    const T = { plan: zero(), log: zero() };
    let counted = 0;
    let mealsOpen = 0;
    rows.forEach((x) => {
      x.counts = !!x.log && x.known;
      if (!x.counts) return;
      counted++;
      ['duties', 'sectors', 'duty', 'block', 'pa'].forEach((k) => {
        T.plan[k] += x.plan[k];
        T.log[k] += x.log[k];
      });
      x.mealsCount = x.plan.meals !== null && x.log.meals !== null;
      if (x.mealsCount) {
        T.plan.meals += x.plan.meals;
        T.log.meals += x.log.meals;
      } else mealsOpen++;
    });
    if (A) {
      month.excess = (Math.max(0, month.block - A.PA_EXCESS.thresholdMins) / 60) * A.paExcessRate(store.rules.allowanceGrade);
      month.total = month.pa + month.excess + month.meals;
    }
    return {
      rows,
      T,
      month,
      counted,
      mealsOpen,
      notClosed: rows.filter((x) => x.state === 'open' || x.state === 'part').length,
      ahead: rows.filter((x) => x.state === 'ahead').length,
      noPlan: rows.filter((x) => x.log && !x.known).length,
      planById: new Map(seq.map((x) => [x.rd.id, x.plan]))
    };
  }

  /**
   * Duty-day payload in the Crew Trip Report shape the app already understands, plus UTC times
   * and station offsets from the roster (so duty / FDP work before any OFP is loaded).
   */
  function dutyLoadPayload(dutyId) {
    const p = pairingFor(dutyId);
    if (!p) return null;
    const own = p.items[0].r.owner || {};
    const isCapt = /^(CAPT|CPT|CMD|TRI|TRE)$/i.test(own.rank || '');
    const days = p.items.map(({ d }) => {
      const sectors = d.sectors
        .filter((s) => store.overrides[sectorKey(s)] !== 'cancelled')
        .map((s) => {
          const zd = zoneFor(s.dep);
          const za = zoneFor(s.arr);
          const dep = utcToLocalParts(s.depMs, zd);
          const arr = utcToLocalParts(s.arrMs, za);
          const crew = crewForSector({ flt: s.flt, dep: s.dep, date: s.date }) || [];
          const obs = s.wt === 'OBS';
          return {
            rosterKey: sectorKey(s),
            date: isoDate(s.depMs),
            flightNumber: canonFlt(s.flt),
            depIata: s.dep,
            arrIata: s.arr,
            stdLocal: dep ? dep.hhmm : s.depLocal || '',
            staLocal: arr ? arr.hhmm : s.arrLocal || '',
            stdNextDay: !!(dep && dep.date > d.date),
            staNextDay: !!(arr && arr.date > d.date),
            std: utcHHMM(s.depMs),
            sta: utcHHMM(s.arrMs),
            depTzOffsetMins: dep ? dep.off : null,
            arrTzOffsetMins: arr ? arr.off : null,
            ownerDuty: s.wt || '',
            aircraft: s.ac || '',
            picName: isCapt && !obs ? own.name || '' : '',
            picStaffNo: isCapt && !obs ? own.staffNo || '' : '',
            deckCrew: crew.filter((c) => c.role === 'deck').map((c) => ({ id: c.id, name: c.name, rank: c.rank })),
            cabinCrew: crew.filter((c) => c.role === 'cabin').map((c) => ({ id: c.id, name: c.name, rank: c.rank, isIcc: !!c.icc, stepsDownAfter: c.stepsDownAfter || '' }))
          };
        });
      const zr = zoneFor(d.reportStn);
      const ze = zoneFor(d.endStn);
      const rep = utcToLocalParts(d.reportMs, zr);
      const end = Number.isFinite(d.endMs) ? utcToLocalParts(d.endMs, ze) : null;
      return {
        rosterDutyId: d.id,
        date: d.date,
        reportLocal: rep ? rep.hhmm : d.reportLocal || '',
        debriefLocal: end ? end.hhmm : d.endLocal || '',
        dutyHours: Number.isFinite(d.dutyCalc) ? hm(d.dutyCalc) : '',
        endStn: d.endStn,
        sectors
      };
    }).filter((d) => d.sectors.length);
    if (!days.length) return null;
    return {
      source: 'roster',
      pilotName: own.name || '',
      pilotStaffNo: own.staffNo || '',
      pilotRank: own.rank || '',
      fleet: /^7[37]/.test(own.fleet || '') || /737|738/.test(own.fleet || '') ? 'B737' : own.fleet || 'B737',
      base: p.base,
      activeDayIndex: Math.max(0, Math.min(days.length - 1, p.activeIdx)),
      days
    };
  }

  function pairingLabel(p) {
    if (!p) return '';
    const first = p.items[0].d;
    const last = p.items[p.items.length - 1].d;
    const n = p.items.length;
    return `${n} day${n === 1 ? '' : 's'} · ${fmtDay(first.date)}${n > 1 ? ` – ${fmtDay(last.date)}` : ''}`;
  }

  /* ======================================================================
     Month summary (roster as published vs final: your log > company actual > plan)
     ====================================================================== */
  function monthSummary(mk, nowMs) {
    const r = store.rosters[mk];
    if (!r) return null;
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = buildTimeline(now);
    const log = buildCrewLog(list, now);
    const inMonth = list.filter((d) => d.date >= r.period.from && d.date <= r.period.to);
    const PL = planVsLog(mk, now, list);
    const rows = [];
    const T = {
      flightDuties: { roster: 0, final: 0 },
      groundDuties: { roster: 0, final: 0 },
      sectors: { roster: 0, final: 0 },
      block: { roster: 0, final: 0 },
      duty: { roster: 0, final: 0 },
      status: { logged: 0, company: 0, flown: 0, planned: 0, 'not-logged': 0, cancelled: 0, unrostered: 0 },
      flags: { night: 0, early: 0, late: 0 }
    };
    T.flightDuties.roster = PL.month.flightDuties;
    T.groundDuties.roster = PL.month.groundDuties;
    T.sectors.roster = PL.month.sectors;
    T.block.roster = PL.month.block;
    T.duty.roster = PL.month.duty;
    let tightest = null;
    let minRest = null;
    inMonth.forEach((d) => {
      const m = d.metrics || {};
      const plan = PL.planById.get(d.id);
      const rosterDur = plan && Number.isFinite(plan.reportMs) && Number.isFinite(plan.endMs) ? Math.round((plan.endMs - plan.reportMs) / MIN) : null;
      let blkFinal = 0;
      const live = (d.sectors || []).filter((s) => s.status !== 'cancelled');
      (d.sectors || []).forEach((s) => {
        T.status[s.status] = (T.status[s.status] || 0) + 1;
        blkFinal += effBlock(s);
      });
      if (d.kind === 'ground') T.groundDuties.final++;
      else if (live.length) T.flightDuties.final++;
      T.sectors.final += live.length;
      T.block.final += blkFinal;
      T.duty.final += d.dutyMins || 0;
      (m.flags || []).forEach((f) => (T.flags[f] = (T.flags[f] || 0) + 1));
      if (Number.isFinite(m.fdpMarginMins) && (!tightest || m.fdpMarginMins < tightest.mins)) tightest = { mins: m.fdpMarginMins, date: d.date, fdp: m.fdpMins, max: m.maxFdpMins };
      if (Number.isFinite(m.restMins) && (!minRest || m.restMins < minRest.mins)) minRest = { mins: m.restMins, min: m.minRestMins, date: d.date };
      const route = d.kind === 'ground' ? `${d.reportStn || ''}` : [live[0] ? live[0].dep : ''].concat(live.map((s) => (s.mine && s.mine.arr) || s.arr)).join('-');
      const notes = [];
      (d.sectors || []).forEach((s) => {
        if (s.status === 'cancelled') notes.push(`${s.flt} cancelled`);
        else if (s.status === 'not-logged') notes.push(`${s.flt} not logged`);
        (s.flags || []).forEach((f) => notes.push(`${s.flt} ${f.text}`));
      });
      rows.push({
        date: d.date,
        kind: d.kind,
        title: d.kind === 'ground' ? d.item : live.map((s) => s.flt).join(' '),
        route,
        reportLocal: m.reportLocal || '',
        endLocal: m.endLocal || '',
        dutyRoster: rosterDur,
        dutyFinal: d.dutyMins,
        blockRoster: d.kind === 'ground' || !plan ? null : plan.block,
        blockFinal: d.kind === 'ground' ? null : blkFinal,
        fdpMargin: Number.isFinite(m.fdpMarginMins) ? m.fdpMarginMins : null,
        source: d.kind === 'ground' ? 'ground' : d.historyOnly ? 'log' : d.actualSource || 'plan',
        flags: m.flags || [],
        notes
      });
    });
    // Days off / available / layovers from the roster's day codes
    const codes = { D: 0, AD: 0, LO: 0 };
    (r.days || []).forEach((x) => (x.codes || []).forEach((c) => {
      if (codes[c.code] !== undefined) codes[c.code]++;
    }));
    const roll = rollingForMonth(mk, list);
    const lim = global.FTL ? global.FTL.LIMITS : null;
    const L = lim ? { d7: lim.cumulative.FC.d7, d14: lim.cumulative.FC.d14, d28: lim.cumulative.FC.d28, fh28: lim.flyingHours.d28 } : { d7: 3300, d14: 5700, d28: 11400, fh28: 6000 };
    const peaks = {};
    ['d7', 'd14', 'd28', 'fh28'].forEach((k) => {
      let best = null;
      roll.forEach((x) => {
        if (!best || x[k] > best.mins) best = { mins: x[k], date: x.date, complete: k === 'fh28' ? x.c28 : x[`c${k.slice(1)}`] };
      });
      peaks[k] = Object.assign({ limit: L[k] }, best || { mins: 0, date: '', complete: false });
    });
    // Crew flown with this month
    const people = [];
    log.people.forEach((p) => {
      const rowsIn = p.rows.filter((x) => x.flown && x.date >= r.period.from && x.date <= r.period.to);
      if (!rowsIn.length) return;
      people.push({ id: p.id, name: p.name, rank: p.rank, sectors: rowsIn.reduce((n, x) => n + x.flights.length, 0), firstTime: p.firstDate >= r.period.from && p.firstDate <= r.period.to });
    });
    people.sort((a, b) => b.sectors - a.sectors || a.name.localeCompare(b.name));
    const unresolved = T.status.planned + T.status['not-logged'];
    const monthEndMs = localToUtc(addDaysIso(r.period.to, 1), '00:00', zoneFor((r.owner && r.owner.base) || 'KUL'));
    return {
      month: mk,
      label: `${MONTH_FULL[+mk.slice(5) - 1]} ${mk.slice(0, 4)}`,
      owner: r.owner || {},
      generated: r.generated,
      period: r.period,
      final: unresolved === 0 && now >= monthEndMs,
      unresolved,
      T,
      cmp: PL,
      codes,
      peaks,
      tightest,
      minRest,
      rows,
      people,
      changes: store.lastImport && store.lastImport.month === mk && store.lastImport.changes ? store.lastImport.changes : []
    };
  }

  /* ======================================================================
     Allowances: Productivity Allowance (per duty hour) and layover meals
     ====================================================================== */
  /** Meals covered by one layover, at the station's region rate. */
  function layoverMeals(stn, startMs, endMs) {
    const A = global.Allowances;
    const any = store.rules.mealRule === 'any';
    const cc = iataCountry(stn);
    const region = (store.rules.allowRegionByStn || {})[stn] || A.regionForCountry(cc);
    const R = region ? A.REGIONS[region] : null;
    const zone = zoneFor(stn);
    const row = { stn, cc, region, regionName: R ? R.name : '', startMs, endMs, meals: [], amount: 0, open: false, noZone: !zone };
    if (Number.isFinite(endMs) && endMs > startMs && zone) {
      row.startLocal = utcToLocalParts(startMs, zone);
      row.endLocal = utcToLocalParts(endMs, zone);
      for (let day = row.startLocal.date; day <= row.endLocal.date; day = addDaysIso(day, 1)) {
        A.MEAL_WINDOWS.forEach((w) => {
          const wFrom = localToUtc(day, w.from, zone);
          const wTo = localToUtc(day, w.to, zone);
          if (!Number.isFinite(wFrom) || !Number.isFinite(wTo)) return;
          const covered = any ? Math.min(endMs, wTo) > Math.max(startMs, wFrom) : startMs <= wFrom && endMs >= wTo;
          if (covered) row.meals.push({ day, key: w.key, amount: R ? R[w.key] : 0 });
        });
      }
      row.amount = row.meals.reduce((n, m) => n + m.amount, 0);
      row.hours = Math.round((endMs - startMs) / MIN);
    }
    return row;
  }

  /**
   * PA: every flight duty in the month with at least one non-OBS sector, paid on its final duty
   * time (your log > company actual > plan) at the grade's hourly rate.
   * Meals: each layover away from base runs from duty end to the next report; a meal is paid for
   * each local-time meal window at that station that the layover covers ('whole' window, or
   * 'any' overlap per the rule setting), at the station region's rate.
   */
  function allowanceSummary(mk, nowMs) {
    const A = global.Allowances;
    const r = store.rosters[mk];
    if (!A || !r) return null;
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const rules = store.rules;
    const grade = A.PA_RATES[rules.allowanceGrade] ? rules.allowanceGrade : A.DEFAULT_GRADE;
    const rate = A.paRate(grade);
    const mealRule = rules.mealRule === 'any' ? 'any' : 'whole';
    const list = buildTimeline(now);
    const inPeriod = (iso) => iso && iso >= r.period.from && iso <= r.period.to;
    const ownerBase = toIata((r.owner && r.owner.base) || 'KUL');

    const pa = [];
    list.forEach((d) => {
      if (!inPeriod(d.date) || d.kind === 'ground') return;
      const live = (d.sectors || []).filter((s) => s.status !== 'cancelled');
      if (!live.length) return;
      const paid = live.filter((s) => s.wt !== 'OBS');
      const mins = Number.isFinite(d.dutyMins) ? d.dutyMins : null;
      const amount = paid.length && mins !== null ? (mins / 60) * rate : 0;
      pa.push({
        date: d.date,
        flights: live.map((s) => s.flt).join(' '),
        route: [live[0].dep].concat(live.map((s) => (s.mine && s.mine.arr) || s.arr)).join('-'),
        dutyMins: mins,
        amount,
        obsOnly: !paid.length,
        someObs: paid.length > 0 && paid.length < live.length,
        source: d.historyOnly ? 'log' : d.actualSource || 'plan',
        future: Number.isFinite(d.reportMs) && d.reportMs > now
      });
    });

    const layovers = [];
    list.forEach((d, i) => {
      if (!inPeriod(d.date)) return;
      const base = toIata(d.base || ownerBase);
      const stn = toIata(d.endStn);
      if (!stn || stn === base || !Number.isFinite(d.endMs)) return;
      const next = list[i + 1];
      const startMs = d.endMs;
      const endMs = next ? dutyStart(next) : null;
      const row = layoverMeals(stn, startMs, endMs);
      row.open = !next;
      if (row.startLocal) row.future = startMs > now;
      layovers.push(row);
    });

    // Table 3.1(2): block hours above 80 in the month, final block (your log > company > plan), OBS = 0
    let blockMins = 0;
    let blockPlanned = false;
    list.forEach((d) => {
      if (!inPeriod(d.date)) return;
      (d.sectors || []).forEach((s) => {
        const b = effBlock(s);
        blockMins += b;
        if (b && !s.mine && !s.companyTimes && s.status !== 'flown') blockPlanned = true;
      });
    });
    const excessRate = A.paExcessRate(grade);
    const threshold = A.PA_EXCESS.thresholdMins;
    const excessMins = Math.max(0, blockMins - threshold);
    const excessAmount = (excessMins / 60) * excessRate;

    const paTotal = pa.reduce((n, x) => n + x.amount, 0);
    const mealTotal = layovers.reduce((n, x) => n + x.amount, 0);
    const paidMins = pa.reduce((n, x) => n + (x.obsOnly || x.dutyMins === null ? 0 : x.dutyMins), 0);
    return {
      month: mk,
      cmp: planVsLog(mk, now, list),
      grade,
      gradeLabel: A.PA_RATES[grade].label,
      rate,
      mealRule,
      pa,
      layovers,
      paTotal,
      mealTotal,
      blockMins,
      blockPlanned,
      threshold,
      excessRate,
      excessMins,
      excessAmount,
      total: paTotal + excessAmount + mealTotal,
      paidMins,
      unmapped: layovers.filter((x) => !x.region).map((x) => x.stn),
      provisional: blockPlanned || pa.some((x) => x.source === 'plan' || x.future) || layovers.some((x) => x.open || x.future)
    };
  }

  function allowanceText(AS) {
    const A = global.Allowances;
    if (!AS || !A) return [];
    const L = [];
    L.push(`ALLOWANCES (${AS.grade} ${AS.gradeLabel}, PA ${A.rm(AS.rate)}/h)${AS.provisional ? ' (PROVISIONAL)' : ''}`);
    L.push(`PA ${hm(AS.paidMins)} duty = ${A.rm(AS.paTotal)} · Block ${hm(AS.blockMins)}${AS.excessMins ? `, ${hm(AS.excessMins)} over 80 h × ${A.rm(AS.excessRate)}/h = ${A.rm(AS.excessAmount)}` : ' (not over 80 h)'} · Meals ${A.rm(AS.mealTotal)} · Total ${A.rm(AS.total)}`);
    const C = AS.cmp;
    L.push(`Whole month as planned ${A.rm(C.month.total)}`);
    if (C.counted) L.push(`Plan vs log, closed duties: PA ${A.rm(C.T.plan.pa)} vs ${A.rm(C.T.log.pa)} · Meals ${A.rm(C.T.plan.meals)} vs ${A.rm(C.T.log.meals)}`);
    AS.layovers.forEach((x) => {
      if (!x.startLocal) return;
      L.push(`  ${x.stn} ${x.regionName || 'region ?'} ${x.startLocal.date} ${x.startLocal.hhmm}-${x.endLocal.date} ${x.endLocal.hhmm} LT: ${x.meals.map((m) => m.key).join('') || 'no meals'} ${A.rm(x.amount)}`);
    });
    return L;
  }

  function monthSummaryText(S) {
    const o = S.owner;
    const L = [];
    L.push(`ROSTER SUMMARY ${S.label.toUpperCase()}${S.final ? '' : ' (PROVISIONAL)'}`);
    L.push(`${[o.name, o.staffNo, o.fleet, o.rank, o.base].filter(Boolean).join(' · ')} · roster generated ${S.generated || '?'}`);
    L.push(`Status: ${S.T.status.logged} logged, ${S.T.status.company} company actual, ${S.T.status.flown} marked flown, ${S.T.status.planned} planned, ${S.T.status['not-logged']} not logged, ${S.T.status.cancelled} cancelled, ${S.T.status.unrostered} unrostered`);
    L.push('');
    L.push(`                   PLAN    FINAL`);
    const row = (lbl, a, b) => L.push(`${lbl.padEnd(16)} ${String(a).padStart(7)}  ${String(b).padStart(7)}`);
    row('Flight duties', S.T.flightDuties.roster, S.T.flightDuties.final);
    row('Ground duties', S.T.groundDuties.roster, S.T.groundDuties.final);
    row('Sectors', S.T.sectors.roster, S.T.sectors.final);
    row('Block', hm(S.T.block.roster), hm(S.T.block.final));
    row('Duty', hm(S.T.duty.roster), hm(S.T.duty.final));
    const C = S.cmp;
    if (C.counted) {
      const sg = (a, b, f) => (a === b ? '0' : `${b > a ? '+' : '-'}${f(Math.abs(b - a))}`);
      const cr = (lbl, k, f) => L.push(`${lbl.padEnd(16)} ${f(C.T.plan[k]).padStart(7)}  ${f(C.T.log[k]).padStart(7)}  ${sg(C.T.plan[k], C.T.log[k], f).padStart(7)}`);
      L.push('');
      L.push(`PLAN VS LOG, ${C.counted} closed ${C.counted === 1 ? 'duty' : 'duties'}`);
      L.push('                   PLAN      LOG     DIFF');
      cr('Flight duties', 'duties', String);
      cr('Sectors', 'sectors', String);
      cr('Block', 'block', hm);
      cr('Duty', 'duty', hm);
      L.push('');
    }
    L.push(`Night ${S.T.flags.night} · Early ${S.T.flags.early} · Late ${S.T.flags.late} · Days off ${S.codes.D} · AD ${S.codes.AD} · Layovers ${S.codes.LO}`);
    const pk = S.peaks;
    L.push(`Peaks: 7D ${hm(pk.d7.mins)}/${hm(pk.d7.limit)} (${pk.d7.date}) · 14D ${hm(pk.d14.mins)}/${hm(pk.d14.limit)} · 28D ${hm(pk.d28.mins)}/${hm(pk.d28.limit)} · 28D flying ${hm(pk.fh28.mins)}/${hm(pk.fh28.limit)}`);
    if (S.tightest) L.push(`Tightest FDP margin ${hm(S.tightest.mins)} (${S.tightest.date}, FDP ${hm(S.tightest.fdp)} / ${hm(S.tightest.max)})`);
    if (S.minRest) L.push(`Shortest rest ${hm(S.minRest.mins)} before ${S.minRest.date} (min ${hm(S.minRest.min)})`);
    L.push('');
    L.push('DATE        DUTY / FLIGHTS            ROUTE               RPT LT  DUTY    BLOCK   SRC      NOTES');
    S.rows.forEach((x) => {
      L.push(`${x.date}  ${x.title.slice(0, 24).padEnd(24)}  ${x.route.slice(0, 18).padEnd(18)}  ${(x.reportLocal || '--:--').padEnd(6)}  ${hm(x.dutyFinal).padEnd(6)}  ${(x.blockFinal === null ? '' : hm(x.blockFinal)).padEnd(6)}  ${x.source.padEnd(7)}  ${[x.flags.map((f) => f[0].toUpperCase()).join(''), x.notes.join('; ')].filter(Boolean).join(' ')}`);
    });
    if (S.people.length) {
      L.push('');
      L.push(`Crew flown with: ${S.people.length} (${S.people.filter((p) => p.firstTime).length} first time)`);
    }
    L.push('');
    const AS = allowanceSummary(S.month, Date.now());
    if (AS) {
      L.push('');
      allowanceText(AS).forEach((x) => L.push(x));
    }
    L.push('');
    L.push('Final = your log > company actual > plan. Plan = roster before the flight. Duty includes ground duties. Times UTC unless LT.');
    return L.join('\n');
  }

  /* ======================================================================
     Crew log ("flown with")
     ====================================================================== */
  function ownerIds() {
    const ids = new Set();
    Object.values(store.rosters).forEach((r) => r.owner && r.owner.staffNo && ids.add(String(r.owner.staffNo)));
    Object.values(store.crew).forEach((c) => c.ownerId && ids.add(String(c.ownerId)));
    try {
      if (bridge && bridge.ownerStaffNos) bridge.ownerStaffNos().forEach((x) => x && ids.add(String(x)));
    } catch (e) {
      /* optional */
    }
    return ids;
  }

  function crewForSector(sec) {
    const key = `${canonFlt(sec.flt)}|${sec.dep}|${sec.date}`;
    let c = store.crew[key];
    if (!c) {
      const k1 = `${canonFlt(sec.flt)}|${sec.dep}|${addDaysIso(sec.date, -1)}`;
      const k2 = `${canonFlt(sec.flt)}|${sec.dep}|${addDaysIso(sec.date, 1)}`;
      c = store.crew[k1] || store.crew[k2];
    }
    if (!c) return null;
    return [].concat(
      c.deck.map((x) => ({ id: x.id, name: x.name, rank: x.rank, role: 'deck' })),
      c.cabin.map((x) => ({ id: x.id, name: x.name, rank: x.rank, role: 'cabin', icc: x.icc, stepsDownAfter: x.stepsDownAfter }))
    );
  }

  function buildCrewLog(list, nowMs) {
    list = list || buildTimeline(nowMs);
    const me = ownerIds();
    const people = new Map();
    let firstMs = null;
    let sinceDate = '';
    const touch = (p, d, sec, flown) => {
      const id = String(p.id || '').trim();
      if (!id || me.has(id)) return;
      let r = people.get(id);
      if (!r) {
        r = { id, name: '', rank: '', flownSectors: 0, flownDuties: new Set(), firstMs: null, lastMs: null, nextMs: null, firstDate: '', lastDate: '', nextDate: '', rows: [] };
        people.set(id, r);
      }
      const nm = String(p.name || '').trim();
      if (nm.length > r.name.length) r.name = nm;
      if (p.rank) r.rank = p.rank;
      const t = effDep(sec) || d.reportMs;
      if (flown) {
        r.flownSectors++;
        r.flownDuties.add(d.id);
        // Dates shown are the roster's local duty date (a 2355Z departure stays on its rostered day)
        if (r.firstMs === null || t < r.firstMs) [r.firstMs, r.firstDate] = [t, d.date];
        if (r.lastMs === null || t > r.lastMs) [r.lastMs, r.lastDate] = [t, d.date];
      } else if (t > (nowMs || Date.now())) {
        if (r.nextMs === null || t < r.nextMs) [r.nextMs, r.nextDate] = [t, d.date];
      }
      let row = r.rows.find((x) => x.dutyId === d.id);
      if (!row) {
        row = { dutyId: d.id, date: d.date, ms: d.reportMs, flights: [], role: '', flown };
        r.rows.push(row);
      }
      row.flights.push(sec.flt);
      row.flown = row.flown && flown;
      row.role = p.icc ? 'ICC' : p.rank || row.role;
    };
    list.forEach((d) => {
      if (d.kind !== 'flight') return;
      d.sectors.forEach((sec) => {
        if (sec.status === 'cancelled') return;
        const flown = sec.status === 'logged' || sec.status === 'unrostered';
        const crew = flown && sec.crew && sec.crew.length ? sec.crew : crewForSector(sec) || [];
        if (flown && crew.length && (firstMs === null || effDep(sec) < firstMs)) [firstMs, sinceDate] = [effDep(sec), d.date];
        crew.forEach((p) => touch(p, d, sec, flown));
      });
    });
    people.forEach((r) => r.rows.sort((a, b) => b.ms - a.ms));
    return { people, sinceMs: firstMs, sinceDate };
  }

  /* ======================================================================
     UI
     ====================================================================== */
  const ui = { month: '', view: 'list', query: '', selected: '' };
  const $ = (id) => document.getElementById(id);
  function toast(msg) {
    if (bridge && bridge.showToast) bridge.showToast(msg);
  }

  function statusChip(s) {
    const map = {
      logged: ['is-ok', '✓ logged'],
      company: ['is-neutral', 'company actual'],
      flown: ['is-ok', 'flown (marked)'],
      planned: ['is-neutral', 'planned'],
      'not-logged': ['is-caution', 'not logged'],
      unrostered: ['is-caution', 'unrostered'],
      cancelled: ['is-neutral', 'cancelled']
    };
    const [cls, txt] = map[s.status] || ['is-neutral', s.status];
    return `<span class="rst-chip ${cls}">${txt}</span>`;
  }

  /** Month switcher shown in 0A, 0G and 0H; every copy drives the same ui.month. */
  function monthSwitchHtml(months, mk, where) {
    if (months.length < 2) {
      const only = `${MON_ABBR[+mk.slice(5) - 1]} ${mk.slice(0, 4)}`;
      return `<div class="rst-meta"><span class="rst-chip is-neutral">Showing ${only}</span><span class="field-hint">Only this month's roster is loaded. Upload another month's roster in 0A to see it here.</span></div>`;
    }
    const btns = months
      .map((m) => `<button type="button" class="seg-btn mono" data-rst-month="${m}" aria-pressed="${m === mk}">${MON_ABBR[+m.slice(5) - 1]} ${m.slice(0, 4)}</button>`)
      .join('');
    return `<div class="segmented-toggle rst-months" role="group" aria-label="Roster month${where ? ` (${where})` : ''}">${btns}</div>`;
  }

  function render0A(list) {
    const el = $('roster-0a-body');
    if (!el) return;
    const months = Object.keys(store.rosters).sort();
    if (!months.length) {
      el.innerHTML = `<p class="field-hint">No roster loaded. Upload the monthly roster PDF here or on the OFP tab (it is detected automatically). Parsed on this device; nothing is sent anywhere.</p>`;
      return;
    }
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const r = store.rosters[mk];
    const nSec = r.duties.reduce((n, d) => n + d.sectors.length, 0);
    const blk = r.duties.reduce((n, d) => n + d.sectors.reduce((k, s) => k + (s.wt === 'OBS' ? 0 : s.blockCalc || 0), 0), 0);
    const duty = r.duties.reduce((n, d) => n + (d.dutyCalc || 0), 0);
    const ageDays = r.generated ? Math.round((Date.now() - Date.parse(r.generated + 'T00:00:00Z')) / DAY) : null;
    const checks = (r.checks || [])
      .map((c) => `<li class="rst-check ${c.ok ? 'is-ok' : 'is-caution'}"><span class="rst-ic">${c.ok ? '✓' : '!'}</span><span><b>${esc(c.label)}</b> ${c.ok ? 'matches the roster footer' : `parsed ${esc(c.label === 'Sectors' ? c.got : hm(c.got))} ≠ footer ${esc(c.label === 'Sectors' ? c.want : hm(c.want))}`}</span></li>`)
      .join('');
    const dc = r.dutyCheck || { matched: 0, checked: 0 };
    const auditHtml = (r.audit || [])
      .map((a) => `<li class="rst-check ${a.level === 'caution' ? 'is-caution' : 'is-info'}"><span class="rst-ic">${a.level === 'caution' ? '!' : 'i'}</span><span>${esc(a.text)}</span></li>`)
      .join('');
    const li = store.lastImport && store.lastImport.month === mk ? store.lastImport : null;
    const changes = li && li.changes
      ? `<div class="rst-sub">Re-import vs roster of ${esc(li.previousGenerated || 'earlier')}: ${li.changes.length ? `${li.changes.length} change${li.changes.length === 1 ? '' : 's'}` : 'no changes'}</div>${li.changes.length ? `<ul class="rst-changes mono">${li.changes.slice(0, 40).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}`
      : '';
    const monthBtns = months
      .map((m) => `<button type="button" class="seg-btn mono" data-rst-month="${m}" aria-pressed="${m === mk}">${MON_ABBR[+m.slice(5) - 1]} ${m.slice(0, 4)}</button>`)
      .join('');
    el.innerHTML = `
      ${nextDutyCardHtml(list)}
      <div class="rst-meta">
        <span class="rst-chip is-neutral">${esc([r.owner.fleet, r.owner.rank, r.owner.base].filter(Boolean).join(' · '))}</span>
        <span class="rst-chip ${ageDays !== null && ageDays > 7 ? 'is-caution' : 'is-ok'}">Generated ${esc(r.generated || '?')}${ageDays !== null ? ` · ${ageDays} d ago` : ''}</span>
        <span class="rst-chip is-neutral">Parsed on this device</span>
      </div>
      ${months.length > 1 ? `<div class="segmented-toggle rst-months" role="group" aria-label="Roster month">${monthBtns}</div>` : ''}
      <div class="rst-tiles">
        <div class="rst-tile"><span class="rst-tile-label">Duties</span><strong class="mono">${r.duties.length}</strong><span class="rst-tile-sub">${(r.groundItems || []).length} ground</span></div>
        <div class="rst-tile"><span class="rst-tile-label">Sectors</span><strong class="mono">${nSec}</strong></div>
        <div class="rst-tile"><span class="rst-tile-label">Block (from times)</span><strong class="mono">${hm(blk)}</strong><span class="rst-tile-sub">roster ${hm(r.stats && r.stats.block)}</span></div>
        <div class="rst-tile"><span class="rst-tile-label">Duty (from times)</span><strong class="mono">${hm(duty)}</strong><span class="rst-tile-sub">roster ${hm(r.stats && r.stats.duty)}</span></div>
      </div>
      <div class="rst-sub">Cross-check</div>
      <ul class="rst-checks">
        <li class="rst-check ${dc.matched === dc.checked ? 'is-ok' : 'is-caution'}"><span class="rst-ic">${dc.matched === dc.checked ? '✓' : '!'}</span><span><b>${dc.matched} of ${dc.checked} duty lengths match</b> when re-timed in UTC</span></li>
        ${checks}
        ${(r.groundItems || []).length ? `<li class="rst-check is-info"><span class="rst-ic">i</span><span>Ground duty: <span class="mono">${esc(r.groundItems.join(' · '))}</span> (SETT 5E rules)</span></li>` : ''}
        ${auditHtml}
      </ul>
      ${changes}
      <div class="rst-actions">
        <button type="button" class="btn btn-sm btn-danger-ghost" data-rst-delete="${mk}">Remove ${MON_ABBR[+mk.slice(5) - 1]} ${mk.slice(0, 4)} roster</button>
      </div>`;
  }

  function loadedDutyIds() {
    try {
      return new Set(bridge && bridge.activeDutyIds ? bridge.activeDutyIds() || [] : []);
    } catch (e) {
      return new Set();
    }
  }

  /** ROST 0A: the next pairing still to fly, one tap to load it into OFP / FLT / OOOI. */
  function nextDutyCardHtml(list) {
    const p = nextPairing(Date.now(), list);
    if (!p) return '';
    const loaded = loadedDutyIds();
    const isLoaded = p.items.every((x) => loaded.has(x.d.id));
    const days = p.items
      .map(({ d }) => {
        const route = [d.sectors[0].dep].concat(d.sectors.map((s) => s.arr)).join('–');
        const crewN = d.sectors.filter((s) => crewForSector(s)).length;
        return `<li><span class="mono">${esc(fmtDay(d.date))}</span> <b class="mono">${esc(d.sectors.map((s) => s.flt).join(' '))}</b> <span class="muted mono">${esc(route)}</span> · report <span class="mono">${esc(d.reportLocal || '--:--')} LT</span>${crewN ? ` <span class="rst-chip is-ok">crew ${crewN}/${d.sectors.length}</span>` : ''}</li>`;
      })
      .join('');
    return `<div class="rst-next">
        <div class="rst-next-head"><span class="rst-tile-label">Next duty</span><b>${esc(pairingLabel(p))}</b>${isLoaded ? '<span class="rst-chip is-ok">In app</span>' : ''}</div>
        <ul class="rst-next-days">${days}</ul>
        <div class="rst-actions"><button type="button" class="btn btn-sm ${isLoaded ? '' : 'btn-primary'}" data-rst-load="${esc(p.items[p.activeIdx >= 0 ? p.activeIdx : 0].d.id)}">${isLoaded ? 'Reload from roster' : `Load ${p.items.length > 1 ? `all ${p.items.length} days` : 'duty'} into app`}</button></div>
        <p class="field-hint">Fills the Duty Day strip (sectors, STD/STA UTC and LT, report time). Upload the Crew Trip Report next: it confirms the duty and adds the crew. Upload each OFP for fuel.</p>
      </div>`;
  }

  function sectorTimesCell(t) {
    return t ? `${zClock(t.depMs)}–${zClock(t.arrMs)}` : '—';
  }

  function crewLineHtml(sec, log) {
    const crew = sec.crew && sec.crew.length ? sec.crew : crewForSector(sec);
    if (!crew || !crew.length) return '';
    const me = ownerIds();
    return crew
      .filter((p) => p.id && !me.has(String(p.id)))
      .map((p) => {
        const r = log.people.get(String(p.id));
        const flownBefore = r ? r.rows.filter((x) => x.flown && x.ms < (Number.isFinite(sec.rosterDepMs) ? sec.rosterDepMs : Date.now())).length : 0;
        const badge = flownBefore ? `<span class="rst-chip is-ok">×${r.flownSectors}</span>` : `<span class="rst-chip is-advisory">first in log</span>`;
        return `<button type="button" class="rst-crew" data-rst-person="${esc(p.id)}"><span class="rst-crew-name">${esc(p.name || p.id)}</span><span class="rst-crew-rank mono">${esc(p.icc ? 'ICC' : p.rank || '')}</span>${badge}</button>`;
      })
      .join('');
  }

  function render0B(list, log) {
    const el = $('roster-0b-body');
    if (!el) return;
    const months = Object.keys(store.rosters).sort();
    if (!months.length) {
      el.innerHTML = '<p class="field-hint">Load a roster to see the month.</p>';
      return;
    }
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const r = store.rosters[mk];
    const inMonth = list.filter((d) => d.date >= r.period.from && d.date <= r.period.to);
    const flownSecs = inMonth.reduce((n, d) => n + d.sectors.filter((s) => ['logged', 'company', 'flown', 'unrostered'].includes(s.status)).length, 0);
    const allSecs = inMonth.reduce((n, d) => n + d.sectors.filter((s) => s.status !== 'cancelled').length, 0);
    const notLogged = inMonth.reduce((n, d) => n + d.sectors.filter((s) => s.status === 'not-logged').length, 0);
    const tight = inMonth.filter((d) => d.metrics && Number.isFinite(d.metrics.fdpMarginMins) && d.metrics.fdpMarginMins < 60 && d.date >= isoDate(Date.now()));
    const head = `
      <div class="rst-meta">
        <span class="rst-chip is-ok">${flownSecs} of ${allSecs} sectors flown</span>
        ${notLogged ? `<span class="rst-chip is-caution">${notLogged} not logged</span>` : ''}
        ${tight.length ? `<span class="rst-chip is-caution">${tight.length} upcoming FDP margin${tight.length === 1 ? '' : 's'} &lt; 1:00</span>` : ''}
        <div class="segmented-toggle" role="group" aria-label="View">
          <button type="button" class="seg-btn mono" data-rst-view="list" aria-pressed="${ui.view === 'list'}">LIST</button>
          <button type="button" class="seg-btn mono" data-rst-view="timeline" aria-pressed="${ui.view === 'timeline'}">TIMELINE</button>
        </div>
      </div>`;
    el.innerHTML = head + (ui.view === 'timeline' ? timelineSvg(r, inMonth) : listHtml(r, inMonth, log));
  }

  function listHtml(r, inMonth, log) {
    const loaded = loadedDutyIds();
    const byDate = new Map();
    inMonth.forEach((d) => {
      if (!byDate.has(d.date)) byDate.set(d.date, []);
      byDate.get(d.date).push(d);
    });
    const dayCodes = new Map((r.days || []).map((x) => [x.date, x.codes || []]));
    let rows = '';
    for (let iso = r.period.from; iso <= r.period.to; iso = addDaysIso(iso, 1)) {
      const ds = byDate.get(iso) || [];
      const codes = (dayCodes.get(iso) || []).filter((c) => !ds.length || c.code === 'LO');
      if (!ds.length) {
        rows += `<tr class="rst-off"><td class="mono">${esc(fmtDay(iso))}</td><td colspan="7" class="muted">${codes.map((c) => `${esc(c.code)}${c.station ? ' ' + esc(c.station) : ''}`).join(' · ') || '—'}</td></tr>`;
        continue;
      }
      ds.forEach((d) => {
        const m = d.metrics || {};
        const durTxt = d.dutyMins !== null ? hm(d.dutyMins) : '--:--';
        const rosterDur = Number.isFinite(d.rosterReportMs) && Number.isFinite(d.rosterEndMs) ? Math.round((d.rosterEndMs - d.rosterReportMs) / MIN) : null;
        const changed = rosterDur !== null && d.dutyMins !== null && rosterDur !== d.dutyMins;
        const flagHtml = (m.flags || []).map((f) => `<span class="rst-flag" title="${f === 'night' ? 'Night duty (0200–0459 LT)' : f === 'early' ? 'Early start (report 0500–0659 LT)' : 'Late finish (ends 0100–0159 LT)'}">${f === 'night' ? 'N' : f === 'early' ? 'E' : 'L'}</span>`).join('');
        const fdp = Number.isFinite(m.fdpMarginMins)
          ? `<span class="rst-fdp ${m.fdpMarginMins < 0 ? 'is-warning' : m.fdpMarginMins < 60 ? 'is-caution' : ''}">FDP ${hm(m.fdpMins)} / ${hm(m.maxFdpMins)} · margin ${hm(m.fdpMarginMins)}</span>`
          : '';
        const rest = Number.isFinite(m.restMins)
          ? `<span class="rst-rest ${m.restMins < m.minRestMins ? 'is-warning' : ''}">rest ${hm(m.restMins)} (min ${hm(m.minRestMins)}${m.restMins < m.minRestMins ? ', OM-A 7.5.12(2)' : ''})</span>`
          : '';
        const title = d.kind === 'ground'
          ? `<b>${esc(d.item)}</b> · ground duty`
          : `<b>${esc(d.sectors.map((s) => s.flt).join(' '))}</b>`;
        const canLoad = d.kind === 'flight' && !d.historyOnly && !d.flown && Number.isFinite(d.endMs) && d.endMs > Date.now() - 2 * 3600000;
        const loadBtn = canLoad
          ? loaded.has(d.id)
            ? '<span class="rst-chip is-ok">In app</span>'
            : `<button type="button" class="btn btn-xs" data-rst-load="${esc(d.id)}">Load</button>`
          : '';
        rows += `<tr class="rst-dayhead${d.flown ? ' is-flown' : ''}"><td class="mono">${esc(fmtDay(d.date))}</td><td colspan="7">
          ${title} · report <span class="mono">${esc(m.reportLocal || d.reportLocal || '--:--')} LT (${zClock(d.reportMs)})</span> ·
          duty ${changed ? `<span class="rst-strike mono">${hm(rosterDur)}</span> ` : ''}<b class="mono">${durTxt}</b>
          ${fdp} ${rest} ${flagHtml}
          ${d.historyOnly ? '<span class="rst-chip is-neutral">History only</span>' : ''}
          ${loadBtn}
        </td></tr>`;
        if (d.kind === 'ground') return;
        d.sectors.forEach((s) => {
          const blkPlan = s.plan ? Math.round((s.plan.arrMs - s.plan.depMs) / MIN) : null;
          const blkNow = effBlock(s);
          const mineCell = s.mine && Number.isFinite(s.mine.outMs) ? `${zClock(s.mine.outMs)}–${zClock(s.mine.inMs)}` : '—';
          const strikePlan = s.plan && (s.companyTimes || s.mine);
          const action = s.status === 'not-logged'
            ? `<span class="rst-acts"><button type="button" class="btn btn-xs" data-rst-ov="flown" data-rst-key="${esc(s.key)}">Flown</button><button type="button" class="btn btn-xs" data-rst-ov="cancelled" data-rst-key="${esc(s.key)}">Cancelled</button></span>`
            : s.status === 'cancelled' || s.status === 'flown'
              ? `<button type="button" class="btn btn-xs" data-rst-ov="" data-rst-key="${esc(s.key)}">Undo</button>`
              : '';
          const flags = (s.flags || []).map((f) => `<span class="rst-chip is-caution">${esc(f.text)}</span>`).join('');
          const crew = crewLineHtml(s, log);
          rows += `<tr class="rst-sec is-${s.status}">
            <td class="mono">${esc(s.flt)}</td>
            <td class="mono muted">${esc(s.dep)}→${esc((s.mine && s.mine.arr) || s.arr)}</td>
            <td class="mono ${strikePlan ? 'rst-strike' : ''}">${sectorTimesCell(s.plan)}</td>
            <td class="mono muted">${sectorTimesCell(s.companyTimes)}</td>
            <td class="mono"><b>${mineCell}</b></td>
            <td class="mono ${s.wt === 'OBS' ? 'muted' : ''}">${blkPlan !== null && (s.mine || s.companyTimes) && blkPlan !== blkNow ? `<span class="rst-strike">${hm(blkPlan)}</span> ` : ''}<b>${s.wt === 'OBS' ? '0:00 OBS' : hm(blkNow)}</b></td>
            <td>${statusChip(s)}${flags}${action}</td>
          </tr>${crew ? `<tr class="rst-crewrow"><td></td><td colspan="6"><div class="rst-crewlist">${crew}</div></td></tr>` : ''}`;
        });
      });
    }
    return `<div class="rst-table-wrap"><table class="rst-table">
      <thead><tr><th>Flight</th><th>Route</th><th>Plan</th><th>Company actual</th><th>Your log</th><th>Block</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <p class="field-hint">Newest trusted value in bold, superseded values struck through: your log &gt; company actual &gt; plan. Your log vs company actual is flagged above ${esc(store.rules.diffThresholdMins)} min, never overwritten. Times UTC.</p>`;
  }

  function timelineSvg(r, inMonth) {
    const zb = zoneFor((r.owner && r.owner.base) || 'KUL');
    const nDays = Math.round((Date.parse(r.period.to) - Date.parse(r.period.from)) / DAY) + 1;
    const W = 1000;
    const L = 70;
    const R = 190;
    const ROW = 20;
    const T = 26;
    const pw = W - L - R;
    const x = (mins) => L + (mins / 1440) * pw;
    const H = T + nDays * ROW + 26;
    const parts = [`<svg class="rst-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Month duty timeline, base local time">`];
    // Disruptive windows (base local clock): late finish 0100–0159, night 0200–0459, early start 0500–0659
    [
      ['rst-band-late', 'rst-svg-late', 60, 120, 'LATE'],
      ['rst-night', 'rst-svg-night', 120, 300, 'NIGHT'],
      ['rst-band-early', 'rst-svg-early', 300, 420, 'EARLY']
    ].forEach(([cls, tcls, a, b, lbl]) => {
      parts.push(`<rect class="${cls}" x="${x(a)}" y="${T}" width="${x(b) - x(a)}" height="${nDays * ROW}"/>`);
      parts.push(`<text class="${tcls}" x="${(x(a) + x(b)) / 2}" y="${T - 8}" text-anchor="middle">${lbl}</text>`);
    });
    for (let h = 0; h <= 24; h += 3) {
      parts.push(`<line class="rst-grid" x1="${x(h * 60)}" x2="${x(h * 60)}" y1="${T}" y2="${T + nDays * ROW}"/>`);
      parts.push(`<text class="rst-svg-axis" x="${x(h * 60)}" y="${T + nDays * ROW + 16}" text-anchor="middle">${pad(h)}</text>`);
    }
    const dayIdx = (iso) => Math.round((Date.parse(iso) - Date.parse(r.period.from)) / DAY);
    const dayCodes = new Map((r.days || []).map((d) => [d.date, d.codes || []]));
    for (let i = 0; i < nDays; i++) {
      const iso = addDaysIso(r.period.from, i);
      const y = T + i * ROW;
      parts.push(`<text class="rst-svg-label" x="4" y="${y + 14}">${esc(fmtDay(iso).slice(0, 6))}</text>`);
      parts.push(`<line class="rst-row" x1="${L}" x2="${W - R}" y1="${y + ROW}" y2="${y + ROW}"/>`);
    }
    const busy = new Set();
    const bar = (aMs, bMs, cls, inner) => {
      let cur = aMs;
      let guard = 0;
      while (cur < bMs && guard++ < 4) {
        const lp = utcToLocalParts(cur, zb);
        if (!lp) return;
        const di = dayIdx(lp.date);
        const minsLeft = 1440 - lp.mins;
        const segEnd = Math.min(bMs, cur + minsLeft * MIN);
        const a = lp.mins;
        const b = a + (segEnd - cur) / MIN;
        if (di >= 0 && di < nDays) {
          busy.add(di);
          const y = T + di * ROW;
          parts.push(inner ? `<rect class="${cls}" x="${x(a) + 1}" y="${y + 7}" width="${Math.max(1, x(b) - x(a) - 2)}" height="${ROW - 14}" rx="2"/>` : `<rect class="${cls}" x="${x(a)}" y="${y + 3}" width="${Math.max(1, x(b) - x(a))}" height="${ROW - 6}" rx="4"/>`);
        }
        cur = segEnd;
      }
    };
    inMonth.forEach((d) => {
      if (!Number.isFinite(d.reportMs) || !Number.isFinite(d.endMs)) return;
      const m = d.metrics || {};
      const fl = m.flags || [];
      const night = fl.includes('night');
      bar(d.reportMs, d.endMs, `${d.kind === 'ground' ? 'rst-bar-ground' : d.flown ? 'rst-bar-flown' : 'rst-bar'}${night ? ' is-night' : ''}`);
      if (d.kind === 'flight') d.sectors.forEach((s) => s.status !== 'cancelled' && bar(effDep(s), effArr(s), 'rst-bar-block', true));
      // Flags come from the report-station clock (ftl rules), so markers sit on the duty's own report / end
      const cap = (ms, cls) => {
        const p = utcToLocalParts(ms, zb);
        if (!p) return;
        const di = dayIdx(p.date);
        if (di < 0 || di >= nDays) return;
        parts.push(`<rect class="${cls}" x="${x(p.mins) - 2.5}" y="${T + di * ROW + 1}" width="5" height="${ROW - 2}" rx="1.5"/>`);
      };
      if (fl.includes('early')) cap(d.reportMs, 'rst-cap-early');
      if (fl.includes('late')) cap(d.endMs, 'rst-cap-late');
      const lp = utcToLocalParts(d.reportMs, zb);
      if (!lp) return;
      const y = T + dayIdx(lp.date) * ROW;
      let bx = W - R + 6;
      ['early', 'night', 'late'].forEach((f) => {
        if (!fl.includes(f)) return;
        parts.push(`<rect class="rst-badge-${f}" x="${bx}" y="${y + 3}" width="14" height="${ROW - 6}" rx="3"/><text class="rst-svg-badge" x="${bx + 7}" y="${y + 14}" text-anchor="middle">${f[0].toUpperCase()}</text><title>${f === 'night' ? 'Night duty (0200–0459 LT)' : f === 'early' ? 'Early start (report 0500–0659 LT)' : 'Late finish (ends 0100–0159 LT)'}</title>`);
        bx += 17;
      });
      const lab = d.kind === 'ground' ? d.item : d.sectors.slice(0, 2).map((s) => s.flt).join(' ') + (d.sectors.length > 2 ? ' …' : '');
      parts.push(`<text class="rst-svg-label" x="${Math.max(bx + 2, W - R + 8)}" y="${y + 14}">${esc(lab)}</text>`);
      if (Number.isFinite(m.fdpMarginMins)) {
        parts.push(`<text class="rst-svg-margin ${m.fdpMarginMins < 0 ? 'is-warning' : m.fdpMarginMins < 60 ? 'is-caution' : ''}" x="${W - 4}" y="${y + 14}" text-anchor="end">${hm(m.fdpMarginMins)}</text>`);
      }
    });
    for (let i = 0; i < nDays; i++) {
      if (busy.has(i)) continue;
      const iso = addDaysIso(r.period.from, i);
      const codes = dayCodes.get(iso) || [];
      if (codes.length) parts.push(`<text class="rst-svg-code" x="${L + 6}" y="${T + i * ROW + 14}">${esc(codes.map((c) => c.code + (c.code === 'LO' && c.station ? ' ' + c.station : '')).join(' '))}</text>`);
    }
    parts.push('</svg>');
    return `<div class="rst-svg-wrap">${parts.join('')}</div><p class="field-hint">Base local time. Solid = flight duty (dark inner bar = block), green = flown, dashed = ground duty. Highlights: <span class="rst-key rst-key-early">E</span> early start (report 0500–0659), <span class="rst-key rst-key-night">N</span> night duty (any part 0200–0459, pink outline), <span class="rst-key rst-key-late">L</span> late finish (ends 0100–0159). Flags use the report station's local time, so marks on outstation duties can sit outside the base-time bands. Right column: FDP margin (amber &lt; 1:00, red over).</p>`;
  }

  function render0C(list) {
    const el = $('roster-0c-body');
    if (!el) return;
    const months = Object.keys(store.rosters).sort();
    if (!months.length) {
      el.innerHTML = '<p class="field-hint">Load a roster to project cumulative limits.</p>';
      return;
    }
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const rows = rollingForMonth(mk, list);
    const lim = global.FTL ? global.FTL.LIMITS : null;
    const L = lim ? { d7: lim.cumulative.FC.d7, d14: lim.cumulative.FC.d14, d28: lim.cumulative.FC.d28, fh28: lim.flyingHours.d28 } : { d7: 3300, d14: 5700, d28: 11400, fh28: 6000 };
    const mini = (key, title, limit, ckey) => {
      const w = 250;
      const h = 170;
      const l = 30;
      const t = 18;
      const b = 22;
      const pw = w - l - 8;
      const ph = h - t - b;
      const vals = rows.map((r) => r[key]);
      const ymax = limit * 1.12;
      const n = rows.length;
      const X = (i) => l + ((i + 0.5) * pw) / n;
      const Y = (v) => t + ph - (v / ymax) * ph;
      const s = [`<svg class="rst-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">`];
      const inc = rows.filter((r) => !r[ckey]).length;
      if (inc) {
        s.push(`<rect class="rst-incomplete" x="${l}" y="${t}" width="${(inc * pw) / n}" height="${ph}"><title>Window reaches into a month that is not loaded: understated</title></rect>`);
      }
      [0, limit / 2].forEach((gv) => s.push(`<line class="rst-grid" x1="${l}" x2="${l + pw}" y1="${Y(gv)}" y2="${Y(gv)}"/><text class="rst-svg-axis" x="${l - 3}" y="${Y(gv) + 3}" text-anchor="end">${Math.round(gv / 60)}</text>`));
      vals.forEach((v, i) => {
        const bw = Math.max(1, pw / n - 2);
        s.push(`<rect class="${v > 0.9 * limit ? 'rst-col-caution' : 'rst-col'}${v > limit ? ' is-over' : ''}" x="${X(i) - bw / 2}" y="${Y(v)}" width="${bw}" height="${Math.max(0, t + ph - Y(v))}" rx="1.5"><title>${esc(fmtDay(rows[i].date))}: ${hm(v)} / ${hm(limit)}${rows[i][ckey] ? '' : ' (incomplete)'}</title></rect>`);
      });
      s.push(`<line class="rst-limit" x1="${l}" x2="${l + pw}" y1="${Y(limit)}" y2="${Y(limit)}"/><text class="rst-svg-limit" x="${l + pw}" y="${Y(limit) - 4}" text-anchor="end">limit ${hm(limit)}</text>`);
      [0, 7, 14, 21, 28].forEach((i) => i < n && s.push(`<text class="rst-svg-axis" x="${X(i)}" y="${h - 6}" text-anchor="middle">${+rows[i].date.slice(8)}</text>`));
      let pk = 0;
      vals.forEach((v, i) => {
        if (v > vals[pk]) pk = i;
      });
      s.push('</svg>');
      const margin = limit - vals[pk];
      return { html: `<div class="rst-mini"><div class="rst-mini-head"><b>${esc(title)}</b><span class="rst-chip ${vals[pk] > limit ? 'is-warning' : margin < 0.1 * limit ? 'is-caution' : 'is-ok'}">${hm(vals[pk])} · ${esc(fmtDay(rows[pk].date).slice(4))}</span></div>${s.join('')}<div class="rst-mini-foot">Peak margin <b class="mono">${hm(margin)}</b>${rows[pk][ckey] ? '' : ' <span class="muted">(incomplete window)</span>'}</div></div>`, margin, pk, key, limit, peak: vals[pk], complete: rows[pk][ckey] };
    };
    const tiles = [mini('d7', 'Duty 7D', L.d7, 'c7'), mini('d14', 'Duty 14D', L.d14, 'c14'), mini('d28', 'Duty 28D', L.d28, 'c28'), mini('fh28', 'Flying 28D', L.fh28, 'c28')];
    const tightest = tiles.slice().sort((a, b) => a.margin / a.limit - b.margin / b.limit)[0];
    let callout = '';
    if (tightest) {
      const endIso = rows[tightest.pk].date;
      const n = tightest.key === 'd7' ? 7 : tightest.key === 'd14' ? 14 : 28;
      const startIso = addDaysIso(endIso, -(n - 1));
      const inWin = list.filter((d) => d.date >= startIso && d.date <= endIso && d.dutyMins);
      const parts = tightest.key === 'fh28' ? '' : inWin.map((d) => `${hm(d.dutyMins)}${d.kind === 'ground' ? ` (${esc(d.item)})` : ''}`).join(' + ');
      callout = `<div class="rst-callout ${tightest.peak > tightest.limit ? 'is-warning' : tightest.margin < 0.1 * tightest.limit ? 'is-caution' : 'is-ok'}"><b>Tightest point: ${esc(tightest.key === 'fh28' ? 'flying 28 days' : `${n}-day duty`)} ending ${esc(fmtDay(endIso))} = ${hm(tightest.peak)} of ${hm(tightest.limit)} (margin ${hm(tightest.margin)})</b>${parts ? `<div class="rst-callout-sub">Window ${esc(fmtDay(startIso))} – ${esc(fmtDay(endIso))}: ${parts}</div>` : ''}</div>`;
    }
    el.innerHTML = `<div class="rst-minis">${tiles.map((t) => t.html).join('')}</div>${callout}
      <p class="field-hint">Planned duties from the roster, replaced by flown values as sectors close (your log, then company actual). Ground duties count as duty. Hatched = window reaches into a month that is not loaded, so totals there are understated. Flying excludes OBS sectors. Limits OM-A 7.5.17 (duty) and 7.5.16 (flying), flight crew; 7-day duty extendable to ${hm(lim ? lim.cumulative.FC.d7Ext : 3600)} only for unforeseen delays.</p>`;
  }

  function render0D(log) {
    const el = $('roster-0d-body');
    if (!el) return;
    const q = ui.query.trim().toUpperCase();
    const people = [...log.people.values()];
    const since = log.sinceDate || '';
    const head = `<div class="rst-meta"><span class="rst-chip is-ok">${people.length} people</span>${since ? `<span class="rst-chip is-neutral">log since ${esc(fmtDay(since))}</span>` : ''}</div>
      <input type="search" id="roster-crew-search" class="input-control mono rst-search" placeholder="Search name or staff number" value="${esc(ui.query)}" autocomplete="off">`;
    let listHtml2 = '';
    if (!people.length) {
      listHtml2 = '<p class="field-hint">No crew yet. Crew comes from closed flights in History and from uploaded Crew Trip Reports (OFP tab).</p>';
    } else {
      const shown = people
        .filter((p) => !q || p.name.toUpperCase().includes(q) || p.id.includes(q))
        .sort((a, b) => (b.lastMs || b.nextMs || 0) - (a.lastMs || a.nextMs || 0))
        .slice(0, q ? 60 : 12);
      listHtml2 = shown
        .map((p) => {
          const sel = ui.selected === p.id;
          const meta = p.flownSectors
            ? `${p.flownSectors} sector${p.flownSectors === 1 ? '' : 's'} · ${p.flownDuties.size} dut${p.flownDuties.size === 1 ? 'y' : 'ies'} · first ${esc(fmtDay(p.firstDate))} · last ${esc(fmtDay(p.lastDate))}`
            : 'not flown together in your log';
          const next = p.nextMs ? ` · next <b>${esc(fmtDay(p.nextDate))}</b>` : '';
          const rows = sel
            ? `<table class="rst-table rst-person"><thead><tr><th>Date</th><th>Flights</th><th>Role</th><th></th></tr></thead><tbody>${p.rows
                .map((r) => `<tr><td class="mono">${esc(fmtDay(r.date))}</td><td class="mono">${esc(r.flights.join(' '))}</td><td>${esc(r.role)}</td><td><span class="rst-chip ${r.flown ? 'is-ok' : 'is-advisory'}">${r.flown ? 'flown' : 'rostered'}</span></td></tr>`)
                .join('')}</tbody></table>`
            : '';
          return `<div class="rst-person-row${sel ? ' is-open' : ''}"><button type="button" class="rst-person-btn" data-rst-person="${esc(p.id)}"><span class="rst-crew-name">${esc(p.name || p.id)}</span> <span class="rst-crew-rank mono">${esc(p.rank)} · ${esc(maskId(p.id))}</span><span class="rst-person-meta">${meta}${next}</span></button>${rows}</div>`;
        })
        .join('');
    }
    el.innerHTML = `${head}<div class="rst-people">${listHtml2}</div>
      <p class="field-hint">"Flown" = a closed sector in History; crew only rostered together show as "rostered". Staff number is the key (crew reports cut long names short). Kept on this device; no notes on people.</p>`;
  }

  /** ROST 0G: month summary, roster as published vs final values. */
  /** RM amount without the unit, for columns already headed RM. */
  const amt = (n) => global.Allowances.rm(n).slice(2);

  /** Plan | Log | Difference, for 0G (hours) and 0H (money). cols: [label, key, format]. */
  function compareHtml(C, kind, cols, sumRows) {
    const diff = (a, b, f) => {
      const d = Math.round((b - a) * 100) / 100;
      return d ? `${d > 0 ? '+' : '−'}${f(Math.abs(d))}` : '0';
    };
    const notes = [];
    if (C.notClosed) notes.push(`${plural(C.notClosed, 'past duty', 'past duties')} not fully closed`);
    if (C.ahead) notes.push(`${plural(C.ahead, 'duty', 'duties')} still to fly`);
    if (C.noPlan) notes.push(`${plural(C.noPlan, 'closed duty', 'closed duties')} with no plan kept`);
    if (kind === 'allow' && C.mealsOpen) notes.push(`meals for ${plural(C.mealsOpen, 'layover')} (next duty not closed)`);
    const left = notes.length ? ` Left out of both sides: ${notes.join(', ')}.` : '';
    if (!C.counted) return `<div class="rst-sub">Plan vs log</div><p class="field-hint">No closed duty to compare yet.${left}</p>`;
    const sum = sumRows
      .map(([label, k, f]) => `<tr><th scope="row">${label}</th><td class="mono">${f(C.T.plan[k])}</td><td class="mono"><b>${f(C.T.log[k])}</b></td><td class="mono cmp-diff">${diff(C.T.plan[k], C.T.log[k], f)}</td></tr>`)
      .join('');
    const total = kind === 'allow'
      ? (() => {
          const a = C.T.plan.pa + C.T.plan.meals;
          const b = C.T.log.pa + C.T.log.meals;
          const f = amt;
          return `<tfoot><tr><th scope="row">Total</th><td class="mono">${f(a)}</td><td class="mono"><b>${f(b)}</b></td><td class="mono cmp-diff"><b>${diff(a, b, f)}</b></td></tr></tfoot>`;
        })()
      : '';
    const chip = { extra: ['is-caution', 'not on roster'], dropped: ['is-neutral', 'not flown'], logged: ['is-caution', 'no plan kept'] };
    const body = C.rows
      .filter((x) => x.log)
      .map((x) => {
        const c = x.state === 'logged' && x.known ? null : chip[x.state];
        const cells = cols
          .map(([, k, f]) => {
            const p = x.known ? x.plan[k] : null;
            const l = x.log[k];
            const both = p !== null && l !== null;
            return `<td class="mono">${p === null ? '—' : f(p)}</td><td class="mono"><b>${l === null ? '—' : f(l)}</b></td><td class="mono cmp-diff">${both ? diff(p, l, f) : '—'}</td>`;
          })
          .join('');
        return `<tr><td class="mono">${esc(fmtDay(x.date))}</td><td><b class="mono">${esc(x.flights)}</b>${c ? `<div><span class="rst-chip ${c[0]}">${c[1]}</span></div>` : ''}</td>${cells}</tr>`;
      })
      .join('');
    return `
      <div class="rst-sub">Plan vs log · ${plural(C.counted, 'closed duty', 'closed duties')}</div>
      <div class="rst-table-wrap"><table class="rst-table cmp-table">
        <thead><tr><th>${kind === 'allow' ? 'RM' : ''}</th><th>Plan</th><th>Log</th><th>Diff</th></tr></thead>
        <tbody>${sum}</tbody>${total}
      </table></div>
      <details class="cmp-more" data-cmp="${kind}" ${ui[`cmp_${kind}`] ? 'open' : ''}>
        <summary>Duty by duty</summary>
        <div class="rst-table-wrap"><table class="rst-table cmp-rows">
          <thead>
            <tr><th rowspan="2">Date</th><th rowspan="2">Flights</th>${cols.map(([label]) => `<th colspan="3" scope="colgroup">${label}</th>`).join('')}</tr>
            <tr>${cols.map(() => '<th>Plan</th><th>Log</th><th>Diff</th>').join('')}</tr>
          </thead>
          <tbody>${body}</tbody>
        </table></div>
      </details>
      <p class="field-hint">Plan = the roster before the flight${C.rows.some((x) => x.counts && x.fromLog) ? ', or the scheduled times in your log where the roster only has actual times' : ''}. Log = flights you closed.${left}</p>`;
  }

  function render0E() {
    const el = $('roster-0e-body');
    if (!el) return;
    const months = Object.keys(store.rosters).sort();
    if (!months.length) {
      el.innerHTML = '<p class="field-hint">Load a roster to build the month summary.</p>';
      return;
    }
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const S = monthSummary(mk, Date.now());
    ui.summary = S;
    if (!S) return;
    const T = S.T;
    const delta = (a, b, fmt) => {
      const d = b - a;
      if (!d) return '';
      return `<span class="rst-tile-sub ${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '+' : '−'}${fmt ? hm(Math.abs(d)) : Math.abs(d)} vs plan</span>`;
    };
    const tile = (label, a, b, fmt) =>
      `<div class="rst-tile"><span class="rst-tile-label">${label}</span><strong class="mono">${fmt ? hm(b) : b}</strong><span class="rst-tile-sub">plan ${fmt ? hm(a) : a}</span>${delta(a, b, fmt)}</div>`;
    const st = T.status;
    const chips = [
      [st.logged, 'logged', 'is-ok'],
      [st.company, 'company actual', 'is-neutral'],
      [st.flown, 'marked flown', 'is-neutral'],
      [st.planned, 'planned', 'is-advisory'],
      [st['not-logged'], 'not logged', 'is-caution'],
      [st.cancelled, 'cancelled', 'is-neutral'],
      [st.unrostered, 'unrostered', 'is-caution']
    ]
      .filter((x) => x[0])
      .map((x) => `<span class="rst-chip ${x[2]}">${x[0]} ${x[1]}</span>`)
      .join('');
    const pk = S.peaks;
    const peak = (k, label) => {
      const p = pk[k];
      const pct = p.limit ? p.mins / p.limit : 0;
      return `<div class="rst-tile"><span class="rst-tile-label">${label}</span><strong class="mono">${hm(p.mins)}</strong><span class="rst-tile-sub">/ ${hm(p.limit)} · ${esc(fmtDay(p.date))}${p.complete ? '' : ' · understated'}</span><span class="rst-tile-sub ${pct > 1 ? 'is-warning' : pct > 0.9 ? 'is-up' : ''}">margin ${hm(p.limit - p.mins)}</span></div>`;
    };
    const srcLbl = { log: 'your log', company: 'company', plan: 'plan', ground: 'ground' };
    const rows = S.rows
      .map((x) => {
        const dChanged = x.dutyRoster !== null && x.dutyFinal !== null && x.dutyRoster !== x.dutyFinal;
        const bChanged = x.blockRoster !== null && x.blockFinal !== null && x.blockRoster !== x.blockFinal;
        return `<tr class="${x.kind === 'ground' ? 'rst-ground' : ''}">
          <td class="mono">${esc(fmtDay(x.date))}</td>
          <td><b class="mono">${esc(x.title)}</b><div class="muted mono rst-route">${esc(x.route)}</div></td>
          <td class="mono">${esc(x.reportLocal || '--:--')}</td>
          <td class="mono">${dChanged ? `<span class="rst-strike">${hm(x.dutyRoster)}</span> ` : ''}<b>${hm(x.dutyFinal)}</b></td>
          <td class="mono">${x.blockFinal === null ? '—' : `${bChanged ? `<span class="rst-strike">${hm(x.blockRoster)}</span> ` : ''}<b>${hm(x.blockFinal)}</b>`}</td>
          <td class="mono ${x.fdpMargin !== null && x.fdpMargin < 60 ? 'rst-fdp is-caution' : ''}">${x.fdpMargin === null ? '—' : hm(x.fdpMargin)}</td>
          <td><span class="rst-chip ${x.source === 'log' ? 'is-ok' : x.source === 'plan' ? 'is-advisory' : 'is-neutral'}">${srcLbl[x.source] || x.source}</span>${x.flags.map((f) => `<span class="rst-flag">${f === 'night' ? 'N' : f === 'early' ? 'E' : 'L'}</span>`).join('')}${x.notes.map((n) => `<span class="rst-chip is-caution">${esc(n)}</span>`).join('')}</td>
        </tr>`;
      })
      .join('');
    const crew = S.people.length
      ? `<div class="rst-sub">Crew flown with this month · ${S.people.length}${S.people.some((p) => p.firstTime) ? ` · ${S.people.filter((p) => p.firstTime).length} first time` : ''}</div>
         <div class="rst-crewlist">${S.people
           .slice(0, 40)
           .map((p) => `<button type="button" class="rst-crew" data-rst-person="${esc(p.id)}"><span class="rst-crew-name">${esc(p.name || p.id)}</span><span class="rst-crew-rank mono">${esc(p.rank || '')}</span><span class="rst-chip ${p.firstTime ? 'is-advisory' : 'is-ok'}">${p.firstTime ? 'first' : `×${p.sectors}`}</span></button>`)
           .join('')}</div>`
      : '';
    el.innerHTML = `
      ${monthSwitchHtml(months, mk, 'month summary')}
      <div class="rst-meta">
        <span class="rst-chip ${S.final ? 'is-ok' : 'is-advisory'}">${S.final ? 'Final' : `Provisional · ${S.unresolved} sector${S.unresolved === 1 ? '' : 's'} still planned or not logged`}</span>
        ${chips}
      </div>
      <div class="rst-tiles">
        ${tile('Duty', T.duty.roster, T.duty.final, true)}
        ${tile('Block', T.block.roster, T.block.final, true)}
        ${tile('Sectors', T.sectors.roster, T.sectors.final)}
        ${tile('Flight duties', T.flightDuties.roster, T.flightDuties.final)}
      </div>
      ${compareHtml(S.cmp, 'hours', [['Duty', 'duty', hm], ['Block', 'block', hm]], [['Duty', 'duty', hm], ['Block', 'block', hm], ['Sectors', 'sectors', String], ['Flight duties', 'duties', String]])}
      <div class="rst-meta">
        <span class="rst-chip is-neutral">${T.groundDuties.final} ground</span>
        <span class="rst-chip is-neutral">${T.flags.night} night · ${T.flags.early} early · ${T.flags.late} late</span>
        <span class="rst-chip is-neutral">${S.codes.D} days off · ${S.codes.AD} AD · ${S.codes.LO} layover${S.codes.LO === 1 ? '' : 's'}</span>
        ${S.tightest ? `<span class="rst-chip ${S.tightest.mins < 60 ? 'is-caution' : 'is-neutral'}">tightest FDP margin ${hm(S.tightest.mins)} · ${esc(fmtDay(S.tightest.date))}</span>` : ''}
        ${S.minRest ? `<span class="rst-chip ${S.minRest.mins < S.minRest.min ? 'is-warning' : 'is-neutral'}">shortest rest ${hm(S.minRest.mins)} · ${esc(fmtDay(S.minRest.date))}</span>` : ''}
      </div>
      <div class="rst-sub">Peak rolling totals (OM-A 7.5.16 / 7.5.17)</div>
      <div class="rst-tiles">${peak('d7', 'Duty 7D')}${peak('d14', 'Duty 14D')}${peak('d28', 'Duty 28D')}${peak('fh28', 'Flying 28D')}</div>
      <div class="rst-table-wrap"><table class="rst-table rst-sum-table">
        <thead><tr><th>Date</th><th>Flights / item</th><th>Rpt LT</th><th>Duty time</th><th>Block</th><th>FDP margin</th><th>Source</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td>Total</td><td>${T.flightDuties.final} flight · ${T.groundDuties.final} ground</td><td></td><td class="mono"><b>${hm(T.duty.final)}</b></td><td class="mono"><b>${hm(T.block.final)}</b></td><td></td><td></td></tr></tfoot>
      </table></div>
      ${crew}
      ${S.changes.length ? `<div class="rst-sub">Roster changes at last re-import · ${S.changes.length}</div><ul class="rst-changes mono">${S.changes.slice(0, 40).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      <div class="rst-actions">
        <button type="button" class="btn btn-sm" data-rst-sum="copy">Copy text</button>
        <button type="button" class="btn btn-sm btn-primary" data-rst-sum="pdf">Export PDF</button>
      </div>
      <p class="field-hint">Final = your log &gt; company actual &gt; plan; struck-through = plan. Top figures cover the whole month: closed flights from your log, the rest as planned.${S.cmp.month.noPlan ? ` ${plural(S.cmp.month.noPlan, 'duty has', 'duties have')} no plan kept, so the roster's actual times stand in.` : ''} Duty includes ground duties. Updates as you close flights.</p>`;
  }

  async function copySummary() {
    const S = ui.summary;
    if (!S) return;
    const text = monthSummaryText(S);
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.className = 'sr-only';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (err) {
        /* ignore */
      }
      ta.remove();
    }
    toast(`Roster summary ${S.label} copied.`);
  }

  async function exportSummaryPdf() {
    const S = ui.summary;
    if (!S) return;
    if (!(global.jspdf && global.jspdf.jsPDF) && global.OFPParser && global.OFPParser.loadLib) {
      try {
        await global.OFPParser.loadLib('jspdf');
      } catch (e) {
        /* falls through to the message below */
      }
    }
    if (!global.jspdf || !global.jspdf.jsPDF) {
      toast('PDF library unavailable offline — use Copy text.');
      return;
    }
    const doc = new global.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 12;
    const INK = [15, 23, 42];
    const SUB = [71, 85, 105];
    const LINE = [203, 213, 225];
    const ZEBRA = [241, 245, 249];
    const WARN = [185, 28, 28];
    let y = 14;
    const T = S.T;
    const o = S.owner;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...INK);
    doc.text(`ROSTER SUMMARY — ${S.label.toUpperCase()}${S.final ? '' : ' (PROVISIONAL)'}`, M, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...SUB);
    doc.text(`${[o.name, o.staffNo, o.fleet, o.rank, o.base].filter(Boolean).join(' · ')}   ·   roster generated ${S.generated || '?'}   ·   printed ${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z`, M, y);
    y += 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(`DUTY ${hm(T.duty.final)} (plan ${hm(T.duty.roster)})   BLOCK ${hm(T.block.final)} (plan ${hm(T.block.roster)})   SECTORS ${T.sectors.final} (plan ${T.sectors.roster})   FLIGHT DUTIES ${T.flightDuties.final}   GROUND ${T.groundDuties.final}`, M, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const st = T.status;
    doc.text(`Sectors: ${st.logged} logged · ${st.company} company actual · ${st.flown} marked flown · ${st.planned} planned · ${st['not-logged']} not logged · ${st.cancelled} cancelled · ${st.unrostered} unrostered      Night ${T.flags.night} · Early ${T.flags.early} · Late ${T.flags.late} · Days off ${S.codes.D} · AD ${S.codes.AD} · Layovers ${S.codes.LO}`, M, y);
    y += 5;
    const pk = S.peaks;
    const pkTxt = (k, l) => `${l} ${hm(pk[k].mins)} / ${hm(pk[k].limit)} (${pk[k].date ? pk[k].date.slice(8) : '--'})${pk[k].complete ? '' : '*'}`;
    doc.text(`Peaks: ${pkTxt('d7', '7D duty')}   ${pkTxt('d14', '14D duty')}   ${pkTxt('d28', '28D duty')}   ${pkTxt('fh28', '28D flying')}${S.tightest ? `   Tightest FDP margin ${hm(S.tightest.mins)} (${S.tightest.date.slice(8)})` : ''}${S.minRest ? `   Shortest rest ${hm(S.minRest.mins)}` : ''}`, M, y);
    y += 6;
    const cols = [
      { l: 'Date', w: 22 }, { l: 'Duty / Flights', w: 50 }, { l: 'Route', w: 40 }, { l: 'Rpt LT', w: 14 }, { l: 'Duty', w: 24 },
      { l: 'Block', w: 22 }, { l: 'FDP margin', w: 18 }, { l: 'Source', w: 15 }, { l: 'Notes', w: W - M * 2 - 205 }
    ];
    const rowH = 6.6;
    const draw = (vals, opt = {}) => {
      if (y + rowH > H - 14) {
        doc.addPage();
        y = 14;
      }
      if (opt.fill) {
        doc.setFillColor(...opt.fill);
        doc.rect(M, y, W - M * 2, rowH, 'F');
      }
      doc.setDrawColor(...LINE);
      doc.rect(M, y, W - M * 2, rowH);
      let x = M;
      cols.forEach((c, i) => {
        doc.setFont('helvetica', opt.bold ? 'bold' : 'normal');
        doc.setTextColor(...(opt.color || (opt.warnCol === i ? WARN : INK)));
        const v = String(vals[i] === undefined || vals[i] === null ? '' : vals[i]);
        doc.text(doc.splitTextToSize(v, c.w - 3)[0] || '', x + 1.6, y + 4.5);
        x += c.w;
      });
      y += rowH;
    };
    doc.setFontSize(8);
    draw(cols.map((c) => c.l), { fill: INK, color: [255, 255, 255], bold: true });
    const two = (a, b) => (a !== null && b !== null && a !== b ? `${hm(b)} (${hm(a)})` : hm(b));
    S.rows.forEach((x, i) => {
      draw(
        [
          fmtDay(x.date),
          x.title,
          x.route,
          x.reportLocal || '--:--',
          two(x.dutyRoster, x.dutyFinal),
          x.blockFinal === null ? '' : two(x.blockRoster, x.blockFinal),
          x.fdpMargin === null ? '' : hm(x.fdpMargin),
          x.source,
          [x.flags.map((f) => f[0].toUpperCase()).join(''), x.notes.join('; ')].filter(Boolean).join(' ')
        ],
        { fill: i % 2 ? ZEBRA : null, warnCol: x.fdpMargin !== null && x.fdpMargin < 60 ? 6 : -1 }
      );
    });
    draw(['TOTAL', `${T.flightDuties.final} flight · ${T.groundDuties.final} ground`, '', '', hm(T.duty.final), hm(T.block.final), '', '', ''], { fill: [226, 232, 240], bold: true });
    y += 5;
    if (S.people.length) {
      if (y + 12 > H - 10) {
        doc.addPage();
        y = 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      doc.text(`Crew flown with: ${S.people.length}${S.people.some((p) => p.firstTime) ? ` (${S.people.filter((p) => p.firstTime).length} first time)` : ''}`, M, y);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      // Names only when SETT 5E allows sharing colleagues' names (a PDF tends to travel)
      const line = store.rules.shareCrewNames
        ? S.people.map((p) => `${p.name || p.id} ${p.rank || ''} ×${p.sectors}${p.firstTime ? ' (first)' : ''}`).join(' · ')
        : 'Names left out (SETT 5E: colleagues\' names in Share is off). Full list in ROST 0G on this device.';
      doc.splitTextToSize(line, W - M * 2).slice(0, 6).forEach((ln) => {
        doc.text(ln, M, y);
        y += 4;
      });
      y += 2;
    }
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Duty / Block: final (roster). Final = your log > company actual > plan. * window reaches into a month not loaded: understated. Max FDP assumes acclimatised. Times UTC unless LT.', M, Math.min(y, H - 8));
    doc.save(`${S.month.replace('-', '')}_Roster_Summary.pdf`);
  }

  function render0H() {
    const el = $('roster-0h-body');
    const A = global.Allowances;
    if (!el) return;
    const months = Object.keys(store.rosters).sort();
    if (!months.length || !A) {
      el.innerHTML = '<p class="field-hint">Load a roster to calculate the month\'s allowances.</p>';
      return;
    }
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const AS = allowanceSummary(mk, Date.now());
    if (!AS) return;
    const srcLbl = { log: 'your log', company: 'company', plan: 'plan' };
    const paRows = AS.pa
      .map((x) => `<tr class="${x.obsOnly ? 'rst-ground' : ''}">
          <td class="mono">${esc(fmtDay(x.date))}</td>
          <td><b class="mono">${esc(x.flights)}</b><div class="muted mono rst-route">${esc(x.route)}</div></td>
          <td class="mono">${x.dutyMins === null ? '—' : hm(x.dutyMins)}</td>
          <td class="mono"><b>${x.obsOnly ? '—' : A.rm(x.amount)}</b></td>
          <td><span class="rst-chip ${x.source === 'log' ? 'is-ok' : x.source === 'plan' ? 'is-advisory' : 'is-neutral'}">${srcLbl[x.source] || x.source}</span>${x.obsOnly ? '<span class="rst-chip is-neutral">OBS · no PA</span>' : ''}${x.someObs ? '<span class="rst-chip is-caution">part OBS · paid in full</span>' : ''}</td>
        </tr>`)
      .join('');
    const regionSelect = (x) =>
      `<select class="input-control alw-region" data-alw-stn="${esc(x.stn)}" aria-label="Region for ${esc(x.stn)}">
        <option value="">${x.region ? 'Auto' : 'Choose region…'}</option>
        ${Object.keys(A.REGIONS).map((k) => `<option value="${k}" ${(store.rules.allowRegionByStn || {})[x.stn] === k ? 'selected' : ''}>${esc(A.REGIONS[k].name)}</option>`).join('')}
      </select>`;
    const mealCell = (x, key) => {
      const n = x.meals.filter((m) => m.key === key).length;
      return `<td class="mono alw-meal ${n ? 'is-on' : ''}">${n ? (n > 1 ? `✓×${n}` : '✓') : '—'}</td>`;
    };
    const loRows = AS.layovers
      .map((x) => {
        const when = x.startLocal
          ? `${esc(fmtDay(x.startLocal.date))} ${x.startLocal.hhmm} → ${x.endLocal.date !== x.startLocal.date ? `${esc(fmtDay(x.endLocal.date))} ` : ''}${x.endLocal.hhmm} LT<div class="muted mono">${hm(x.hours)} on layover</div>`
          : x.open
          ? '<span class="rst-chip is-advisory">awaiting next duty</span>'
          : x.noZone
          ? '<span class="rst-chip is-caution">station time zone unknown</span>'
          : '—';
        return `<tr>
          <td><b class="mono">${esc(x.stn)}</b><div class="muted">${x.regionName ? esc(x.regionName) : '<span class="rst-chip is-caution">region?</span>'}</div>${regionSelect(x)}</td>
          <td class="mono">${when}</td>
          ${mealCell(x, 'B')}${mealCell(x, 'L')}${mealCell(x, 'D')}
          <td class="mono"><b>${x.startLocal ? A.rm(x.amount) : '—'}</b></td>
        </tr>`;
      })
      .join('');
    const tile = (label, val, sub) => `<div class="rst-tile"><span class="rst-tile-label">${label}</span><strong class="mono">${val}</strong><span class="rst-tile-sub">${sub}</span></div>`;
    el.innerHTML = `
      ${monthSwitchHtml(months, mk, 'allowances')}
      <div class="rst-meta">
        <span class="rst-chip is-neutral">${MONTH_FULL[+mk.slice(5) - 1]} ${mk.slice(0, 4)}</span>
        <span class="rst-chip is-ok">${esc(AS.grade)} ${esc(AS.gradeLabel)} · PA ${A.rm(AS.rate)}/h</span>
        <span class="rst-chip ${AS.provisional ? 'is-advisory' : 'is-ok'}">${AS.provisional ? 'Provisional · includes planned duties or open layovers' : 'Final'}</span>
        ${AS.unmapped.length ? `<span class="rst-chip is-caution">choose a region for ${esc([...new Set(AS.unmapped)].join(', '))}</span>` : ''}
      </div>
      <div class="rst-tiles alw-tiles">
        ${tile('Productivity (PA)', A.rm(AS.paTotal), `${hm(AS.paidMins)} duty × ${A.rm(AS.rate)}/h`)}
        ${tile('Block over 80 h', A.rm(AS.excessAmount), AS.excessMins ? `${hm(AS.excessMins)} over × ${A.rm(AS.excessRate)}/h` : `${hm(AS.blockMins)} block · ${hm(AS.threshold - AS.blockMins)} to go`)}
        ${tile('Meals (layovers)', A.rm(AS.mealTotal), `${AS.layovers.length} layover${AS.layovers.length === 1 ? '' : 's'}`)}
        ${tile('Total', A.rm(AS.total), `plan ${A.rm(AS.cmp.month.total)}`)}
      </div>
      ${compareHtml(AS.cmp, 'allow', [['PA (RM)', 'pa', amt], ['Meals (RM)', 'meals', amt]], [['PA', 'pa', amt], ['Meals', 'meals', amt]])}
      <p class="field-hint">Block over 80 h is settled on the whole month, so it is only in the Total above: plan ${A.rm(AS.cmp.month.excess)}, now ${A.rm(AS.excessAmount)}.</p>
      <div class="rst-sub">Productivity Allowance · per actual duty hour, operating and positioning flights (not OBS)</div>
      ${AS.pa.length ? `<div class="rst-table-wrap"><table class="rst-table alw-table">
        <thead><tr><th>Date</th><th>Flights</th><th>Duty</th><th>PA</th><th>Source</th></tr></thead>
        <tbody>${paRows}</tbody>
        <tfoot><tr><td>Total</td><td></td><td class="mono"><b>${hm(AS.paidMins)}</b></td><td class="mono"><b>${A.rm(AS.paTotal)}</b></td><td></td></tr></tfoot>
      </table></div>` : '<p class="field-hint">No flight duties this month.</p>'}
      <div class="rst-sub">Block hours above 80 · Table 3.1(2) · ${A.rm(AS.excessRate)} per hour above 80 h, by the minute</div>
      <div class="alw-block">
        <div class="alw-bar" role="img" aria-label="${hm(AS.blockMins)} block of 80:00"><span style="width:${Math.min(100, (AS.blockMins / AS.threshold) * 100).toFixed(1)}%"></span></div>
        <div class="mono alw-block-line"><b>${hm(AS.blockMins)}</b> block this month${AS.blockPlanned ? ' (includes planned sectors)' : ''} · ${AS.excessMins ? `<b>${hm(AS.excessMins)}</b> over 80 h × ${A.rm(AS.excessRate)}/h = <b>${A.rm(AS.excessAmount)}</b>` : `${hm(AS.threshold - AS.blockMins)} below 80 h · no additional PA`}</div>
      </div>
      <div class="rst-sub">Meals · from duty end at the layover station to the next report, station local time (B 0701–0900 · L 1201–1400 · D 1901–2100)</div>
      ${AS.layovers.length ? `<div class="rst-table-wrap"><table class="rst-table alw-table">
        <thead><tr><th>Layover</th><th>Duty end → next report</th><th>B</th><th>L</th><th>D</th><th>Meals</th></tr></thead>
        <tbody>${loRows}</tbody>
        <tfoot><tr><td>Total</td><td></td><td></td><td></td><td></td><td class="mono"><b>${A.rm(AS.mealTotal)}</b></td></tr></tfoot>
      </table></div>` : '<p class="field-hint">No layovers away from base this month.</p>'}
      <p class="field-hint">Rates: Table 3.1(1) and Daily Allowance effective ${esc(`${+A.DAILY_EFFECTIVE.slice(8)} ${MON_ABBR[+A.DAILY_EFFECTIVE.slice(5, 7) - 1]} ${A.DAILY_EFFECTIVE.slice(0, 4)}`)}. PA is paid on the month's total actual duty hours; block above 80 h uses the month's total actual block (OBS counts as 0). A meal counts when the layover covers ${AS.mealRule === 'any' ? 'any part of' : 'the whole of'} its window (Settings → Roster Rules). Estimate only: check against your payslip.</p>`;
  }

  function maskId(id) {
    const s = String(id || '');
    return s.length > 4 ? `${s.slice(0, 2)}•••${s.slice(-2)}` : s;
  }

  function render() {
    loadStore();
    const now = Date.now();
    const list = buildTimeline(now);
    const log = buildCrewLog(list, now);
    render0A(list);
    render0B(list, log);
    render0C(list);
    render0D(log);
    render0E();
    render0H();
    render0F(list, now);
    render0G();
    renderMinis(list, log, now);
    renderRules();
    const tag = $('tabbtn-roster-dot');
    if (tag) {
      const notLogged = list.some((d) => d.sectors && d.sectors.some((s) => s.status === 'not-logged'));
      tag.hidden = !notLogged;
    }
    if (bridge && bridge.onRender) bridge.onRender();
  }

  /* ======================================================================
     Minimised panels: the key figure of each, in its header
     ====================================================================== */
  /** items: [text, level, big] — level ok | caution | warning | advisory | neutral. */
  function setMini(panelId, items) {
    const panel = $(panelId);
    const group = panel && panel.querySelector('.panel-heading-group');
    if (!group) return;
    let box = panel.querySelector('.panel-mini');
    if (!box) {
      box = document.createElement('div');
      box.className = 'panel-mini';
      group.after(box);
    }
    box.innerHTML = items.map(([text, lv, big]) => `<span class="rst-chip mono is-${lv || 'neutral'}${big ? ' is-big' : ''}">${esc(text)}</span>`).join('');
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

  function miniItems(list, log, now) {
    const months = Object.keys(store.rosters).sort();
    const none = [['No roster loaded']];
    const mk = ui.month && store.rosters[ui.month] ? ui.month : months[months.length - 1];
    const r = store.rosters[mk];
    const mon = mk ? `${MON_ABBR[+mk.slice(5) - 1]} ${mk.slice(0, 4)}` : '';
    const clk = (ms) => utcToLocalParts(ms, baseZone());
    const rank = (x) => (x.lv === 'warning' ? 0 : 1);
    const found = alerts(now).filter((x) => x.tag).sort((x, y) => rank(x) - rank(y));
    /** The two most serious alerts of a panel by name, then how many more. */
    const tagged = (panel) => {
      const xs = found.filter((x) => x.panel === panel);
      const out = xs.slice(0, 2).map((x) => [x.tag, x.lv]);
      if (xs.length > 2) out.push([`+${xs.length - 2} more`, xs[2].lv]);
      return out;
    };
    return {
      'panel-roster-import': () => {
        if (!r) return none;
        const bad = (r.checks || []).filter((c) => !c.ok).length + (r.audit || []).filter((a) => a.level === 'caution').length;
        const age = r.generated ? Math.max(0, Math.round((now - Date.parse(`${r.generated}T00:00:00Z`)) / DAY)) : null;
        return [[mon], age === null ? null : [age ? `${plural(age, 'day')} old` : 'Issued today', age > 7 ? 'caution' : 'neutral'], bad ? [`${bad} to check`, 'caution'] : ['Checks OK', 'ok']];
      },
      'panel-roster-legal': () => {
        const G = dutyLegality(now, list);
        if (!G) return none;
        const R = G.on(G.asOf);
        const out = [[`${R.full4 ? '' : '≥'}${R.off4}/8 days off`, R.off4 >= 8 ? 'ok' : R.full4 ? 'warning' : 'neutral']];
        const tags = tagged('panel-roster-legal');
        const next = [...G.off.keys()].filter((d) => d > G.today).sort()[0];
        out.push(...tags);
        if (next && !tags.some((t) => t[0].startsWith(shortDay(next)))) out.push([`Next off ${shortDay(next)}`]);
        return out;
      },
      'panel-roster-callup': () => {
        const xs = Object.values(store.extras || {})
          .filter((x) => x && x.id && x.endMs > now)
          .sort((a, b) => (a.startMs || a.reportMs) - (b.startMs || b.reportMs));
        if (!xs.length) return [['None coming up']];
        const p = clk(Number.isFinite(xs[0].startMs) ? xs[0].startMs : xs[0].reportMs);
        return [[`${xs[0].called ? 'Call-up' : 'Standby'} ${shortDay(p.date)} ${p.hhmm}`, 'advisory'], xs.length > 1 ? [`+${xs.length - 1} more`] : null];
      },
      'panel-roster-duties': () => {
        if (!r) return none;
        const out = [];
        const d = list.filter((x) => !x.cancelled && !x.flown && x.endMs > now && Number.isFinite(x.reportMs)).sort((a, b) => a.reportMs - b.reportMs)[0];
        if (d) {
          const p = utcToLocalParts(d.reportMs, zoneFor(d.reportStn) || baseZone());
          const flts = (d.sectors || []).filter((s) => s.status !== 'cancelled').map((s) => s.flt);
          out.push([`${d.reportMs <= now ? 'Now' : 'Next'} ${shortDay(p.date)} ${p.hhmm}`, 'advisory']);
          out.push([flts.length > 2 ? `${flts[0]} +${flts.length - 1}` : flts.join(' / ') || d.item || 'Duty']);
        } else out.push(['No duty ahead']);
        const open = list.reduce((n, x) => n + (x.date >= r.period.from && x.date <= r.period.to ? (x.sectors || []).filter((s) => s.status === 'not-logged').length : 0), 0);
        out.push(...tagged('panel-roster-duties'));
        if (open) out.push([`${open} not closed`, 'caution']);
        return out;
      },
      'panel-roster-limits': () => {
        const L = r ? limitStatus(now) : null;
        if (!L) return none;
        const rows = L.rows.filter((x) => x.key !== 'fh12' || x.level === 'over');
        const peak = (x) => Math.max(x.now, x.ahead ? x.ahead.mins : 0);
        const over = (x) => x.level === 'over' || x.aheadOver;
        const top = rows.slice().sort((a, b) => over(b) - over(a) || peak(b) / b.limit - peak(a) / a.limit)[0];
        const lv = (v) => (v > top.limit ? 'warning' : v > 0.9 * top.limit ? 'caution' : 'ok');
        const out = [[`${top.short} ${hm(top.now)}/${Math.round(top.limit / 60)}`, top.complete || top.now > 0.9 * top.limit ? lv(top.now) : 'neutral']];
        if (top.ahead && top.ahead.mins > top.now) out.push([`Peak ${hm(top.ahead.mins)} · ${shortDay(top.ahead.date)}`, lv(top.ahead.mins)]);
        if (!top.complete) out.push(['Month missing', 'caution']);
        return out;
      },
      'panel-roster-crew': () => {
        const people = [...log.people.values()];
        if (!people.length) return [['No crew yet']];
        const flown = people.filter((p) => p.flownSectors).length;
        return [[plural(flown, 'person flown with', 'people flown with')], log.sinceDate ? [`Since ${shortDay(log.sinceDate)}`] : null];
      },
      'panel-roster-summary': () => {
        const S = r && ui.summary;
        if (!S) return none;
        return [[mon], [`Block ${hm(S.T.block.final)}`], [`Duty ${hm(S.T.duty.final)}`], [plural(S.T.sectors.final, 'sector')]];
      },
      'panel-roster-allowances': () => {
        const A = global.Allowances;
        const AS = r && A ? allowanceSummary(mk, now) : null;
        if (!AS) return none;
        return [[mon], [A.rm(AS.total), 'ok', true], AS.unmapped.length ? ['Region needed', 'caution'] : AS.provisional ? ['Provisional', 'advisory'] : ['Final', 'ok']];
      }
    };
  }

  function renderMinis(list, log, now) {
    const all = miniItems(list, log, now);
    Object.keys(all).forEach((id) => {
      let items;
      try {
        items = all[id]().filter(Boolean);
      } catch (err) {
        console.warn(`Header figure for ${id} failed:`, err);
        items = [['Not available', 'caution']];
      }
      setMini(id, items);
    });
  }

  /* ======================================================================
     ROST 0B Rest & Days Off, 0C Standby & Call-Up
     ====================================================================== */
  const shortDay = (iso) => fmtDay(iso).slice(4);

  /** Every flag names the OM-A paragraph it comes from. */
  const omaRef = (p) => `<span class="oma-ref">OM-A ${p}</span>`;

  function legalRows(G) {
    const chip = (lv, t) => `<span class="rst-chip ${lv}">${t}</span>`;
    const row = (title, rule, lv, word, text) => `<div class="leg-row"><div class="leg-head"><b>${title}</b>${chip(lv, word)}</div><div class="leg-text">${text}</div><div class="field-hint">${rule}</div></div>`;
    const out = [];
    out.push(
      G.short.length
        ? row('Rest between duties', 'OM-A 7.5.12(2): at least 12 h, or as long as the duty before if longer', 'is-warning', 'SHORT', G.short.map((r) => `before ${esc(shortDay(r.date))}: ${hm(r.rest)} (min ${hm(r.min)})`).join('; '))
        : row('Rest between duties', 'OM-A 7.5.12(2): at least 12 h, or as long as the duty before if longer', 'is-ok', 'OK', G.tight ? `Tightest before ${esc(shortDay(G.tight.date))}: ${hm(G.tight.rest)}, min ${hm(G.tight.min)}` : 'No duties to check')
    );
    out.push(
      G.least
        ? row('8 days off in 4 weeks', 'OM-A 7.5.15(3)c: at least 8 days off in any 4 weeks, at base. A week is Monday to Sunday', G.least.n >= 8 ? 'is-ok' : 'is-warning', G.least.n >= 8 ? 'OK' : 'QUERY', `Fewest: ${G.least.n} from ${esc(shortDay(G.least.from))} to ${esc(shortDay(G.least.to))}`)
        : row('8 days off in 4 weeks', 'OM-A 7.5.15(3)c: at least 8 days off in any 4 weeks, at base. A week is Monday to Sunday', 'is-neutral', 'INCOMPLETE', 'Needs 4 whole weeks, Monday to Sunday, of roster in a row')
    );
    out.push(row('7 days between days off', 'OM-A 7.5.15(3)a: no more than 7 days on duty in a row between days off. May position to base on the 8th day if 2 days off follow', G.run.n <= 7 ? 'is-ok' : 'is-warning', G.run.n <= 7 ? 'OK' : 'QUERY', `Longest: ${G.run.n} day${G.run.n === 1 ? '' : 's'}${G.run.n ? `, ${esc(shortDay(G.run.from))} to ${esc(shortDay(G.run.to))}` : ''}`));
    const pair = 'OM-A 7.5.15(3)b: 2 days off together in the 14 days after the last pair';
    out.push(
      G.late.length
        ? row('2 days off together', pair, 'is-warning', 'QUERY', G.late.map((l) => `after the pair ending ${esc(shortDay(l.last))}, no other pair by ${esc(shortDay(l.limit))}`).join('; '))
        : row('2 days off together', pair, G.due ? 'is-neutral' : 'is-ok', G.due ? 'DUE' : 'OK', G.due ? `Last pair ended ${esc(shortDay(G.due.last))}. Next needed by ${esc(shortDay(G.due.limit))}: load the next roster` : 'Met throughout')
    );
    return out.join('');
  }

  /** Warnings for days off that a late finish has cost, or could cost, with the reason and OM-A paragraph. */
  function dayOffAlerts(G, showLost, showThin) {
    const z = baseZone();
    const clk = (ms) => {
      const p = utcToLocalParts(ms, z);
      return `${p.hhmm} on ${shortDay(p.date)}`;
    };
    const why = (t, gone) => {
      const li = [
        `<li><b>Why:</b> ${esc(clk(t.end))} to ${esc(clk(t.next))} is ${hm(Math.round((t.next - t.end) / MIN))} free. A single day off needs at least 34:00 and 2 local nights (8 h between 2200 and 0800). ${omaRef('7.5.15(2)')}</li>`
      ];
      if (t.blocks.length) li.push(`<li><b>8 days off in 4 weeks:</b> ${gone ? 'now' : 'would drop'} below 8 in ${t.blocks.map((e) => `${esc(shortDay(addDaysIso(e, -27)))} to ${esc(shortDay(e))}`).join('; ')}. ${omaRef('7.5.15(3)c')}</li>`);
      if (t.run.n > 7) li.push(`<li><b>7 days between days off:</b> ${gone ? 'now' : 'would be'} ${t.run.n} days, ${esc(shortDay(t.run.from))} to ${esc(shortDay(t.run.to))}. ${omaRef('7.5.15(3)a')}</li>`);
      if (t.pairs.length) li.push(`<li><b>2 days off together:</b> ${gone ? 'now' : 'would be'} missing by ${t.pairs.map((l) => esc(shortDay(l.limit))).join('; ')}. ${omaRef('7.5.15(3)b')}</li>`);
      if (li.length === 1) li.push(`<li>The other days-off limits ${gone ? 'are' : 'would'} still ${gone ? 'met' : 'be met'} on the loaded roster. ${omaRef('7.5.15(3)')}</li>`);
      return `<ul class="leg-why">${li.join('')}</ul>`;
    };
    return [
      ...G.lost.filter(showLost).map((t) => `<div class="rst-callout is-warning"><b>${esc(shortDay(t.date))} no longer counts as a day off.</b> Duty ended ${esc(clk(t.end))}, rostered ${esc(clk(t.planEnd))}.${why(t, true)}${esc(t.fix <= t.night1 + 34 * 60 * MIN ? `Call crew control. A report at ${clk(t.fix)} or later restores the day off.` : 'Call crew control before the next report. The first local night is lost, so ask for another day off.')}</div>`),
      ...G.thin.filter(showThin).map((t) => `<div class="rst-callout is-caution"><b>${esc(shortDay(t.date))} day off: ${t.margin ? `only ${t.margin} min margin` : 'no margin'}.</b> ${esc(t.flt)} duty must end by ${esc(clk(t.by))}.${why(t, false)}${t.by < t.night1 ? `If late, ask for a report later than ${esc(clk(t.next))}. After ${esc(clk(t.night1))} the first local night is lost, so ask for another day off instead.` : 'If late, the first local night is lost and a later report may not restore it: ask crew control for another day off.'}</div>`)
    ].join('');
  }

  /** For the close-flight box: the day off after the duty being flown (next report still ahead). */
  function closeAlertsHtml(nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const G = dutyLegality(now);
    if (!G) return '';
    return dayOffAlerts(G, (t) => t.next > now && t.end < now + DAY, (t) => t.by < now + DAY);
  }

  /**
   * Everything on the roster that needs attention from today on: { lv: 'warning' | 'caution', html, panel }.
   * What is past and cannot be changed is left out, so the header count means "act on this".
   */
  function alerts(nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const out = [];
    const list = buildTimeline(now);
    const add = (lv, panel, title, text, ref, tag) => out.push({ lv, panel, tag: tag || '', html: `<b>${title}.</b> ${text}${ref ? ` ${omaRef(ref)}` : ''}` });
    const G = dutyLegality(now, list);
    if (G) {
      const strip = (h) => h.replace(/^<div class="[^"]*">|<\/div>$/g, '');
      G.lost.filter((t) => t.next > now).forEach((t) => out.push({ lv: 'warning', panel: 'panel-roster-legal', tag: `${shortDay(t.date)} off lost`, html: strip(dayOffAlerts(G, (x) => x === t, () => false)) }));
      G.thin.forEach((t) => out.push({ lv: 'caution', panel: 'panel-roster-legal', tag: `${shortDay(t.date)} off: ${t.margin ? `${t.margin} min margin` : 'no margin'}`, html: strip(dayOffAlerts(G, () => false, (x) => x === t)) }));
      G.short
        .filter((r) => r.date >= G.today)
        .forEach((r) => add('warning', 'panel-roster-legal', `Short rest before ${esc(shortDay(r.date))}`, `${hm(r.rest)} free, minimum ${hm(r.min)}: 12 h, or as long as the duty before if longer.`, '7.5.12(2)', `Short rest ${shortDay(r.date)}`));
      const told = G.lost.filter((t) => t.next > now);
      let run = null;
      for (let d = G.today; d <= G.cover.to; d = addDaysIso(d, 1)) {
        const x = d >= G.cover.from ? G.on(d) : null;
        if (!x) continue;
        if (x.streak > 7 && (!run || x.streak > run.n)) run = { n: x.streak, to: d };
        if (d === x.to4 && x.full4 && x.off4 < 8 && !told.some((t) => t.blocks.includes(d))) {
          add('warning', 'panel-roster-legal', `Only ${x.off4} days off in 4 weeks`, `${esc(shortDay(x.from4))} to ${esc(shortDay(d))}, minimum 8. Ask crew control.`, '7.5.15(3)c', `${x.off4}/8 off by ${shortDay(d)}`);
        }
      }
      if (run && !told.some((t) => t.run.n > 7 && t.run.to >= run.to && t.run.from <= run.to)) {
        add('warning', 'panel-roster-legal', `${run.n} days without a day off`, `Up to ${esc(shortDay(run.to))}, maximum 7. Ask crew control.`, '7.5.15(3)a', `${run.n} days no day off`);
      }
      G.late
        .filter((l) => l.limit >= G.today || (G.on(G.today) || {}).pair === l.last)
        .forEach((l) => add('warning', 'panel-roster-legal', '2 days off together overdue', `Last pair ended ${esc(shortDay(l.last))}; the next was due by ${esc(shortDay(l.limit))}. Ask crew control.`, '7.5.15(3)b', '2 off together overdue'));
    }
    list.forEach((d) => {
      const m = d.metrics || {};
      if (d.flown || d.cancelled || d.kind === 'ground' || !Number.isFinite(m.fdpMarginMins) || m.fdpMarginMins >= 60 || !(d.endMs > now)) return;
      const over = m.fdpMarginMins < 0;
      add(over ? 'warning' : 'caution', 'panel-roster-duties', `FDP ${over ? `over by ${hm(-m.fdpMarginMins)}` : `margin only ${hm(m.fdpMarginMins)}`} on ${esc(shortDay(d.date))}`, `${esc(d.sectors.map((s) => s.flt).join(' / '))}: ${hm(m.fdpMins)} of ${hm(m.maxFdpMins)}.`, '7.5.8', `FDP ${shortDay(d.date)} ${over ? `over ${hm(-m.fdpMarginMins)}` : `margin ${hm(m.fdpMarginMins)}`}`);
    });
    const r28 = addDaysIso(utcToLocalParts(now, baseZone()).date, -27);
    const open = list.reduce((a, d) => a.concat(d.date >= r28 ? (d.sectors || []).filter((s) => s.status === 'not-logged') : []), []);
    if (open.length) add('caution', 'panel-roster-duties', `${open.length} past flight${open.length === 1 ? '' : 's'} not closed`, `${esc(open.slice(0, 6).map((s) => s.flt).join(', '))}${open.length > 6 ? ' and more' : ''}. Roster times are used in your totals. Close them, or mark them flown or cancelled.`);
    const thisMonth = utcToLocalParts(now, baseZone()).date.slice(0, 7);
    Object.keys(store.rosters).filter((mk) => mk >= thisMonth).forEach((mk) => {
      const r = store.rosters[mk];
      const bad = (r.checks || []).filter((c) => !c.ok).length + (r.audit || []).filter((a) => a.level === 'caution').length;
      if (bad) add('caution', 'panel-roster-import', `${bad} item${bad === 1 ? '' : 's'} to check in the ${MON_ABBR[+mk.slice(5) - 1]} ${mk.slice(0, 4)} roster`, 'The app may have read part of it wrongly. Compare it with the PDF.');
    });
    return out;
  }

  function render0F(list, now) {
    const el = $('roster-0f-body');
    if (!el) return;
    const G = dutyLegality(now, list);
    if (!G) {
      el.innerHTML = '<p class="field-hint">Load a roster to check rest and days off.</p>';
      return;
    }
    const first = addDaysIso(G.asOf, -27) > G.cover.from ? addDaysIso(G.asOf, -27) : G.cover.from;
    const days = Object.keys(G.state).filter((d) => d >= first);
    if (!days.includes(ui.legalDay)) ui.legalDay = '';
    const pick = ui.legalDay || G.asOf;
    const R = G.on(pick);
    const word = { off: 'day off', duty: 'duty', standby: 'standby', free: 'free, but not a full day off' };
    const thinDays = new Set(G.thin.map((t) => t.date));
    // Under each date: days in a row since the last day off
    let prevMonth = '';
    const cells = days
      .map((d) => {
        const n = G.on(d).streak;
        const m = d.slice(0, 7);
        const head = m !== prevMonth ? `<span class="leg-month">${MON_ABBR[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}</span>` : '';
        prevMonth = m;
        return `${head}<button type="button" data-leg-day="${d}" class="leg-day is-${G.state[d]}${d === G.today ? ' is-today' : ''}${d === pick ? ' is-pick' : ''}${thinDays.has(d) ? ' is-thin' : ''}${d >= R.from4 && d <= R.to4 ? ' in-28' : ''}" aria-pressed="${d === pick}" aria-label="${esc(shortDay(d))}: ${word[G.state[d]]}${n ? `, day ${n} since the last day off` : ''}${thinDays.has(d) ? ', little or no margin' : ''}"><b>${+d.slice(8)}</b><i>${n || 'OFF'}</i></button>`;
      })
      .join('');
    const tile = (label, value, sub, lv) => `<div class="leg-run ${lv}"><span class="icc-meta-label">${label}</span><strong class="mono">${value}</strong><span class="field-hint">${sub}</span></div>`;
    const late = R.pairDue && pick > R.pairDue;
    const alerts = dayOffAlerts(G, (t) => t.date >= first, () => true);
    const cal = `${alerts}<p class="rs-sub-head">Running to ${esc(fmtDay(pick))}${pick === G.today ? ' (today)' : ''}</p>
      <div class="leg-runs">
        ${tile('Days off, these 4 weeks', `${R.full4 ? '' : '&ge;'}${R.off4} / 8`, `Mon ${esc(shortDay(R.from4))} to Sun ${esc(shortDay(R.to4))}${R.full4 ? '' : '. Part of this is not loaded'}<br>For information, any 28 days to ${esc(shortDay(pick))}: ${R.full28 ? '' : '&ge;'}${R.off28}<br>${omaRef('7.5.15(3)c')}`, R.off4 >= 8 ? 'is-ok' : R.full4 ? 'is-warning' : 'is-neutral')}
        ${tile('Days since last day off', `${R.streakOpen ? '&ge;' : ''}${R.streak} / 7`, `${R.lastOff ? `Last day off ${esc(shortDay(R.lastOff))}` : 'None since the first loaded roster'}<br>${omaRef('7.5.15(3)a')}`, R.streak > 7 ? 'is-warning' : R.streakOpen ? 'is-neutral' : 'is-ok')}
        ${tile('Last 2 days off together', R.pair ? `${esc(shortDay(addDaysIso(R.pair, -1)))} &ndash; ${esc(shortDay(R.pair))}` : '--', `${R.pair ? `Next pair due by ${esc(shortDay(R.pairDue))}` : 'None since the first loaded roster'}<br>${omaRef('7.5.15(3)b')}`, late ? 'is-warning' : R.pair ? 'is-ok' : 'is-neutral')}
      </div>
      <div class="leg-cal" role="group" aria-label="Days, tap one to see the running counts">${cells}</div>
      <p class="leg-key"><span class="leg-day is-off"></span>Day off <span class="leg-day is-duty"></span>Duty <span class="leg-day is-standby"></span>Standby <span class="leg-day is-free"></span>Free, not a full day off. Yellow = a day off with under 1 hour of margin. Underlined = the 4 weeks counted (Monday to Sunday). Small number = days since the last day off. Tap a day to count to it.</p>
      <p class="rs-sub-head">Whole period checked</p>`;
    el.innerHTML = `${cal}<div class="leg-grid">${legalRows(G)}</div>
      <p class="field-hint">Checked ${esc(shortDay(G.cover.from))} to ${esc(shortDay(G.cover.to))}. A day off is 34 h free of duty with 2 local nights; AD days count as off when nothing was assigned. QUERY means the roster looks outside the rule as written: ask crew control. Days off owed after 5 or more days away, and early / late / night runs, are not checked. References: OM-A Part A Rev 10.3.0, 10-MAR-2026.</p>`;
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const readClock = (v) => {
    const m = String(v || '').trim().match(/^(\d{1,2}):?(\d{2})$/);
    return m && +m[1] < 24 && +m[2] < 60 ? `${pad2(+m[1])}:${m[2]}` : '';
  };

  /** Form -> extra. Times are base local; the date is that of the report (or of the standby start). */
  function readCallForm() {
    const v = (id) => ($(id) ? $(id).value : '');
    const called = v('cu-type') === 'called';
    const date = v('cu-date');
    const start = readClock(v('cu-start'));
    const z = baseZone();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { err: 'Choose the date.' };
    const at = (iso, t) => localToUtc(iso, t, z);
    const x = { id: `x${Date.now().toString(36)}`, called, place: v('cu-place') };
    if (!called) {
      const end = readClock(v('cu-end'));
      if (!start || !end) return { err: 'Enter the standby start and end, as HHMM.' };
      x.startMs = at(date, start);
      x.endMs = at(end > start ? date : addDaysIso(date, 1), end);
      return { x };
    }
    const rep = readClock(v('cu-report'));
    const last = readClock(v('cu-in'));
    if (!rep || !last) return { err: 'Enter the report time and the last on-chocks, as HHMM.' };
    if (v('cu-start').trim() && !start) return { err: 'Standby start: use HHMM, or leave it empty.' };
    x.reportMs = at(date, rep);
    x.startMs = start ? at(start <= rep ? date : addDaysIso(date, -1), start) : null;
    x.lastInMs = at(last > rep ? date : addDaysIso(date, 1), last);
    x.endMs = x.lastInMs + postFlight(rosterOwner().fleet) * MIN;
    x.sectors = Math.max(1, Math.min(8, parseInt(v('cu-sectors'), 10) || 1));
    const f = String(v('cu-fly')).trim().match(/^(\d{1,2}):?(\d{2})$/);
    x.flyMins = f ? +f[1] * 60 + +f[2] : 0;
    return { x };
  }

  const CALL_RULES = {
    'Rest before': 'OM-A 7.5.12(2): at least 12 h, or as long as the duty before if longer',
    'Rest after': 'OM-A 7.5.12(2): at least 12 h, or as long as the duty before if longer',
    'Standby length': 'OM-A 7.5.7(4): standby 12 h at most',
    FDP: 'OM-A 7.5.8 Table A, less any standby over 6 h (7.5.7(6))',
    'Duty 7 days': 'OM-A 7.5.17(1)a: 55 h in any 7 consecutive days',
    'Duty 14 days': 'OM-A 7.5.17(1)b: 95 h in any 14 consecutive days',
    'Duty 28 days': 'OM-A 7.5.17(1)c: 190 h in any 28 consecutive days',
    'Flying 28 days': 'OM-A 7.5.16(1)a: 100 h in 28 days, checked at the start of each flight',
    'Days off': 'OM-A 7.5.15(3): 8 in 4 weeks, no more than 7 days between, 2 together within 14 days'
  };

  function callResultHtml(x) {
    const W = whatIf(x, Date.now());
    const items = [];
    let bad = 0;
    const line = (lv, title, text) => {
      if (lv === 'is-warning') bad++;
      items.push(`<div class="leg-row"><div class="leg-head"><b>${title}</b><span class="rst-chip ${lv}">${lv === 'is-ok' ? 'OK' : lv === 'is-neutral' ? 'INFO' : /^Rest/.test(title) ? 'SHORT' : title === 'Days off' ? 'QUERY' : 'OVER'}</span></div><div class="leg-text">${text}</div>${CALL_RULES[title] ? `<div class="field-hint">${CALL_RULES[title]}</div>` : ''}</div>`);
    };
    const z = baseZone();
    if (W.replaced.length) line('is-neutral', 'Replaces', esc(W.replaced.join(', ')));
    if (W.rest && Number.isFinite(W.rest.restMins)) line(W.rest.restMins >= W.rest.minRestMins ? 'is-ok' : 'is-warning', 'Rest before', `${hm(W.rest.restMins)}, min ${hm(W.rest.minRestMins)}`);
    const sby = Number.isFinite(x.startMs) ? Math.round(((x.called ? x.reportMs : x.endMs) - x.startMs) / MIN) : 0;
    if (sby) line(sby <= 720 ? 'is-ok' : 'is-warning', 'Standby length', `${hm(sby)} of 12:00${W.weight === 0.5 ? ', counts half (home, 2200 to 0800)' : ''}`);
    if (x.called && global.FTL) {
      const rep = utcToLocalParts(x.reportMs, z).mins;
      const r = global.FTL.calculate({ crew: 'FC', fleet: rosterOwner().fleet || 'B737', atBase: true, acclimatised: true, reportLocal: rep, sectors: x.sectors, standbyMins: sby || undefined, lastOnChocksLocal: rep + Math.round((x.lastInMs - x.reportMs) / MIN) });
      if (r && Number.isFinite(r.allowableFdpMins)) {
        const max = standbyFdpCap(r.allowableFdpMins, x.startMs, x.reportMs, x.sectors, z);
        const used = Math.round((x.lastInMs - x.reportMs) / MIN);
        const latest = utcToLocalParts(x.reportMs + max * MIN, z);
        line(used <= max ? 'is-ok' : 'is-warning', 'FDP', `${hm(used)} of ${hm(max)}. Latest on-chocks ${latest.hhmm} LT`);
      }
    }
    if (W.next && W.next.m && Number.isFinite(W.next.m.restMins)) line(W.next.m.restMins >= W.next.m.minRestMins ? 'is-ok' : 'is-warning', 'Rest after', `${hm(W.next.m.restMins)}, min ${hm(W.next.m.minRestMins)} before ${esc(shortDay(W.next.date))}`);
    const A = W.after.limits;
    const P = W.before.limits;
    if (A) {
      A.rows.filter((r) => r.key !== 'fh12').forEach((r) => {
        const peak = (y) => (y ? Math.max(y.now, y.ahead ? y.ahead.mins : 0) : 0);
        const b = P ? peak(P.rows.find((k) => k.key === r.key)) : 0;
        const a = peak(r);
        line(a > r.limit ? 'is-warning' : r.complete ? 'is-ok' : 'is-neutral', r.label, `Peak ${hm(b)} &rarr; <b>${hm(a)}</b> of ${hm(r.limit)}${r.complete ? '' : ' (a roster month is missing)'}`);
      });
    }
    const L0 = W.before.legal;
    const L1 = W.after.legal;
    if (L0 && L1) {
      const lost = [...L0.off.keys()].filter((d) => !L1.off.has(d)).sort();
      const worse = (L1.least && L1.least.n < 8) || L1.run.n > 7 || L1.late.length > L0.late.length;
      line(worse ? 'is-warning' : 'is-ok', 'Days off', `${lost.length ? `Loses ${lost.map((d) => esc(shortDay(d))).join(', ')}` : 'None lost'}${L1.least ? `. Fewest in 4 weeks: ${L1.least.n} (min 8)` : ''}`);
    }
    return `<div class="rst-callout ${bad ? 'is-warning' : 'is-ok'}"><b>${bad ? `${bad} item${bad === 1 ? '' : 's'} outside the limits` : 'No limit exceeded on what is loaded here'}</b></div><div class="leg-grid">${items.join('')}</div>`;
  }

  function render0G() {
    const box = $('cu-list');
    if (!box) return;
    const z = baseZone();
    const t = (ms) => {
      const p = utcToLocalParts(ms, z);
      return `${shortDay(p.date)} ${p.hhmm}`;
    };
    const clk = (ms) => utcToLocalParts(ms, z).hhmm;
    const xs = Object.values(store.extras || {}).filter((x) => x && x.id).sort((a, b) => (b.startMs || b.reportMs) - (a.startMs || a.reportMs));
    box.innerHTML = xs.length
      ? xs
          .map((x) => `<div class="leg-row cu-item"><span class="leg-text">${x.called ? `<b>Call-up</b> ${esc(t(x.reportMs))}${Number.isFinite(x.startMs) ? `, standby from ${esc(clk(x.startMs))}` : ''}` : `<b>Standby</b> ${esc(t(x.startMs))}&ndash;${esc(clk(x.endMs))}${standbyWeight(x) === 0.5 ? ' (counts half)' : ''}`}</span><button type="button" class="btn btn-sm btn-danger-ghost" data-cu-del="${esc(x.id)}">Remove</button></div>`)
          .join('')
      : '<p class="field-hint">No standby or call-up saved.</p>';
    if ($('cu-date') && !$('cu-date').value) $('cu-date').value = utcToLocalParts(Date.now(), z).date;
    const called = $('cu-type') && $('cu-type').value === 'called';
    document.querySelectorAll('[data-cu-for]').forEach((e) => (e.hidden = (e.getAttribute('data-cu-for') === 'called') !== called));
    if ($('cu-zone')) $('cu-zone').textContent = `Times in ${baseStn()} local, as HHMM`;
  }

  function runCallForm(save) {
    loadStore();
    const res = $('cu-result');
    const { x, err } = readCallForm();
    if (err) {
      res.innerHTML = `<div class="rst-callout is-caution">${esc(err)}</div>`;
      return;
    }
    if (!save) {
      res.innerHTML = callResultHtml(x);
      return;
    }
    store.extras = Object.assign({}, store.extras, { [x.id]: x });
    if (!saveStore()) {
      delete store.extras[x.id];
      toast('Could not save (storage full?).');
      return;
    }
    res.innerHTML = '';
    render();
    toast(x.called ? 'Call-up saved. It counts now, and is replaced by your flights once you close them.' : 'Standby saved. It counts in the limits.');
  }

  function renderRules() {
    const r = store.rules;
    const set = (id, prop, v) => {
      const el = $(id);
      if (el && document.activeElement !== el) el[prop] = v;
    };
    set('rst-rule-prefixes', 'value', r.groundPrefixes);
    set('rst-rule-nopair', 'checked', !!r.noPairingIsGround);
    set('rst-rule-threshold', 'value', r.diffThresholdMins);
    set('rst-rule-company', 'checked', !!r.useCompanyActual);
    set('rst-rule-keep', 'value', r.keepMonths);
    set('rst-rule-share', 'checked', !!r.shareCrewNames);
    set('rst-rule-grade', 'value', r.allowanceGrade || 'C2-P');
    set('rst-rule-meal', 'value', r.mealRule === 'any' ? 'any' : 'whole');
  }

  /** Import roster text (from the OFP intake or the ROST upload). */
  function importText(raw) {
    loadStore();
    const parsed = parseRosterText(raw, store.rules);
    if (!parsed.ok) {
      toast('Roster detected, but no duties could be read. Check the file.');
      return null;
    }
    const li = importParsed(parsed);
    ui.month = parsed.month;
    render();
    const issues = (parsed.audit || []).filter((a) => a.level === 'caution').length + (parsed.checks || []).filter((c) => !c.ok).length;
    toast(`Roster ${MON_ABBR[+parsed.month.slice(5) - 1]} ${parsed.month.slice(0, 4)} imported: ${parsed.duties.length} duties${li.changes ? `, ${li.changes.length} change${li.changes.length === 1 ? '' : 's'}` : ''}${issues ? `, ${issues} item${issues === 1 ? '' : 's'} to check` : ''}.`);
    return parsed;
  }

  function bindUi() {
    const root = $('tab-roster');
    if ($('cu-type')) {
      $('cu-type').addEventListener('change', () => {
        $('cu-result').innerHTML = '';
        render0G();
      });
    }
    const rules = $('panel-settings-roster');
    if (root) {
      root.addEventListener('change', (e) => {
        const sel = e.target.closest('[data-alw-stn]');
        if (!sel) return;
        loadStore();
        const map = Object.assign({}, store.rules.allowRegionByStn || {});
        const stn = sel.getAttribute('data-alw-stn');
        if (sel.value) map[stn] = sel.value;
        else delete map[stn];
        store.rules.allowRegionByStn = map;
        saveStore();
        render();
      });
    document.addEventListener(
      'toggle',
      (e) => {
        const k = e.target.getAttribute && e.target.getAttribute('data-cmp');
        if (k) ui[`cmp_${k}`] = e.target.open; // keep it open when the panel is redrawn
      },
      true
    );
      root.addEventListener('click', (e) => {
        const ld0 = e.target.closest('[data-leg-day]');
        if (ld0) {
          ui.legalDay = ld0.getAttribute('data-leg-day');
          render();
          const again = root.querySelector(`[data-leg-day="${ui.legalDay}"]`);
          if (again) again.focus({ preventScroll: true });
          return;
        }
        const cuDel = e.target.closest('[data-cu-del]');
        if (cuDel) {
          loadStore();
          delete store.extras[cuDel.getAttribute('data-cu-del')];
          saveStore();
          render();
          return;
        }
        if (e.target.closest('#btn-cu-check')) return void runCallForm(false);
        if (e.target.closest('#btn-cu-save')) return void runCallForm(true);
        const mb = e.target.closest('[data-rst-month]');
        if (mb) {
          ui.month = mb.getAttribute('data-rst-month');
          const panel = mb.closest('.panel');
          render();
          const again = panel && panel.id ? document.querySelector(`#${panel.id} [data-rst-month="${ui.month}"]`) : null;
          if (again) again.focus({ preventScroll: true });
          return;
        }
        const vb = e.target.closest('[data-rst-view]');
        if (vb) {
          ui.view = vb.getAttribute('data-rst-view');
          render();
          return;
        }
        const ov = e.target.closest('[data-rst-ov]');
        if (ov) {
          const key = ov.getAttribute('data-rst-key');
          const v = ov.getAttribute('data-rst-ov');
          loadStore();
          if (v) store.overrides[key] = v;
          else delete store.overrides[key];
          saveStore();
          render();
          return;
        }
        const pb = e.target.closest('[data-rst-person]');
        if (pb) {
          const id = pb.getAttribute('data-rst-person');
          ui.selected = ui.selected === id ? '' : id;
          if (!pb.classList.contains('rst-person-btn')) {
            ui.query = '';
            const panel = $('roster-0d-body');
            render();
            if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
          render();
          return;
        }
        const ld = e.target.closest('[data-rst-load]');
        if (ld) {
          loadStore();
          const payload = dutyLoadPayload(ld.getAttribute('data-rst-load'));
          if (!payload) {
            toast('That duty has no sectors to load.');
            return;
          }
          if (bridge && bridge.loadDuty) bridge.loadDuty(payload);
          return;
        }
        const sb = e.target.closest('[data-rst-sum]');
        if (sb) {
          if (sb.getAttribute('data-rst-sum') === 'pdf') exportSummaryPdf();
          else copySummary();
          return;
        }
        const del = e.target.closest('[data-rst-delete]');
        if (del) {
          const mk = del.getAttribute('data-rst-delete');
          if (!global.confirm(`Remove the ${mk} roster from this device? History is not affected.`)) return;
          loadStore();
          delete store.rosters[mk];
          if (store.lastImport && store.lastImport.month === mk) store.lastImport = null;
          saveStore();
          ui.month = '';
          render();
        }
      });
      root.addEventListener('input', (e) => {
        if (e.target.id === 'roster-crew-search') {
          ui.query = e.target.value;
          const pos = e.target.selectionStart;
          render();
          const inp = $('roster-crew-search');
          if (inp) {
            inp.focus();
            try {
              inp.setSelectionRange(pos, pos);
            } catch (err) {
              /* search inputs on some browsers */
            }
          }
        }
      });
      const up = $('roster-file-input');
      const upBtn = $('btn-roster-upload');
      if (up && upBtn) {
        upBtn.addEventListener('click', () => up.click());
        up.addEventListener('change', async () => {
          const f = up.files && up.files[0];
          if (!f) return;
          upBtn.disabled = true;
          const label = upBtn.querySelector('span');
          const old = label ? label.textContent : '';
          if (label) label.textContent = 'Reading roster...';
          try {
            const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
            const txt = isPdf ? await global.OFPParser.extractTextFromPDF(f) : await f.text();
            if (!isRosterText(txt)) toast('This file does not look like a monthly roster.');
            else importText(txt);
          } catch (err) {
            toast(err && err.message ? err.message : 'Unable to read the roster file.');
          } finally {
            upBtn.disabled = false;
            if (label) label.textContent = old;
            up.value = '';
          }
        });
      }
    }
    if (rules) {
      const onRule = () => {
        loadStore();
        const r = store.rules;
        const v = (id) => $(id);
        if (v('rst-rule-prefixes')) r.groundPrefixes = v('rst-rule-prefixes').value;
        if (v('rst-rule-nopair')) r.noPairingIsGround = v('rst-rule-nopair').checked;
        if (v('rst-rule-threshold')) r.diffThresholdMins = Math.max(0, Math.min(60, parseInt(v('rst-rule-threshold').value, 10) || 0));
        if (v('rst-rule-company')) r.useCompanyActual = v('rst-rule-company').checked;
        if (v('rst-rule-keep')) r.keepMonths = Math.max(1, Math.min(24, parseInt(v('rst-rule-keep').value, 10) || DEFAULT_RULES.keepMonths));
        if (v('rst-rule-share')) r.shareCrewNames = v('rst-rule-share').checked;
        if (v('rst-rule-grade')) r.allowanceGrade = v('rst-rule-grade').value;
        if (v('rst-rule-meal')) r.mealRule = v('rst-rule-meal').value === 'any' ? 'any' : 'whole';
        saveStore();
        const st = $('rst-rule-status');
        if (st) st.textContent = 'Saved. Ground-duty rules apply to the next roster import.';
        render();
      };
      rules.addEventListener('change', onRule);
    }
  }

  function init(b) {
    bridge = b || null;
    loadStore();
    bindUi();
    render();
  }

  function refresh() {
    try {
      render();
    } catch (e) {
      console.warn('Roster refresh failed:', e);
    }
  }

  global.RosterEngine = {
    DEFAULT_RULES,
    isRosterText,
    parseRosterText,
    localToUtc,
    utcToLocalParts,
    tzOffsetMins,
    zoneFor,
    loadStore,
    getStore: () => store,
    importParsed,
    attachCrewReport,
    buildTimeline,
    buildCrewLog,
    cumulativeBefore,
    limitStatus,
    dutyLegality,
    closeAlertsHtml,
    alerts,
    whatIf,
    rollingForMonth,
    pairingFor,
    nextPairing,
    dutyLoadPayload,
    monthSummary,
    monthSummaryText,
    allowanceSummary,
    groundDutyByUtcDate,
    coversDates,
    nextDuty(nowMs) {
      const now = Number.isFinite(nowMs) ? nowMs : Date.now();
      return buildTimeline(now).find((d) => d.reportMs > now) || null;
    },
    rules: () => Object.assign({}, DEFAULT_RULES, loadStore().rules)
  };
  global.RosterApp = { init, refresh, importText, render };
})(window);
