/* ==========================================================================
   FltSumm EFB — FTL calculator (MAB OM Part A, Chapter 7, Rev 10.3.0)
   Pure functions, no DOM. All times are minutes; clock times are minutes
   after local midnight (0..1439) at the reporting station.

   SOURCE NOTES
   - Text rules are taken from OM-A 7.4 / 7.5 (report times 7.5.8(1),
     post-flight 7.5.8(3), long sectors 7.5.9, in-flight relief 7.5.10,
     split duty 7.5.11, rest 7.5.12, discretion 7.5.13, cumulative 7.5.16 /
     7.5.17, long haul 7.5.18, delayed report 7.5.5, standby 7.5.7).
   - FDP Tables A-D (Fig 7.5.8(1)/(2)) are images in the source; values here
     follow the CAD 1901 / CAP 371 tables the scheme is based on and were
     cross-checked against the legible digits of the OM-A figure.
     VERIFY AGAINST THE PRINTED OM-A BEFORE OPERATIONAL USE.
   ========================================================================== */
(function (global) {
  'use strict';

  const h = (x) => Math.round(x * 60);

  /** Local time-of-start bands (Tables A and C). */
  const BANDS = [
    { key: '0600-0759', from: 6 * 60, to: 8 * 60 - 1 },
    { key: '0800-1259', from: 8 * 60, to: 13 * 60 - 1 },
    { key: '1300-1759', from: 13 * 60, to: 18 * 60 - 1 },
    { key: '1800-2159', from: 18 * 60, to: 22 * 60 - 1 },
    { key: '2200-0559', from: 22 * 60, to: 6 * 60 - 1 } // wraps midnight
  ];

  /** Max FDP (hours) by number of sectors: index 0 = 1 sector ... index 7 = 8 or more. */
  const TABLES = {
    A: {
      title: 'Table A — Two or more flight crew, acclimatized',
      rows: {
        '0600-0759': [13, 12.25, 11.5, 10.75, 10, 9.5, 9, 9],
        '0800-1259': [14, 13.25, 12.5, 11.75, 11, 10.5, 10, 9.5],
        '1300-1759': [13, 12.25, 11.5, 10.75, 10, 9.5, 9, 9],
        '1800-2159': [12, 11.25, 10.5, 9.75, 9, 9, 9, 9],
        '2200-0559': [11, 10.25, 9.5, 9, 9, 9, 9, 9]
      }
    },
    B: {
      title: 'Table B — Two or more flight crew, not acclimatized',
      rows: {
        'UP TO 18 OR OVER 30': [13, 12.25, 11.5, 10.75, 10, 9.5, 9, 9],
        'BETWEEN 18-30': [11.5, 11, 10.5, 9.75, 9, 9, 9, 9]
      }
    },
    C: {
      title: 'Table C — Cabin crew, acclimatized',
      rows: {
        '0600-0759': [14, 13.25, 12.5, 11.75, 11, 10.5, 10, 10],
        '0800-1259': [15, 14.25, 13.5, 12.75, 12, 11.5, 11, 10.5],
        '1300-1759': [14, 13.25, 12.5, 11.75, 11, 10.5, 10, 10],
        '1800-2159': [13, 12.25, 11.5, 10.75, 10, 10, 10, 10],
        '2200-0559': [12, 11.25, 10.5, 10, 10, 10, 10, 10]
      }
    },
    D: {
      title: 'Table D — Cabin crew, not acclimatized',
      rows: {
        'UP TO 18 OR OVER 30': [14, 13.25, 12.5, 11.75, 11, 10.5, 10, 10],
        'BETWEEN 18-30': [12.5, 12, 11.5, 10.75, 10, 10, 10, 10]
      }
    }
  };

  /** Table 7.5.8(1) Reporting Time (minutes before first STD). null = not specified in OM-A. */
  const REPORT_MINS = {
    FC: { B737: { base: 75, station: 60 }, WB: { base: null, station: null } },
    CC: { B737: { base: 75, station: 60 }, WB: { base: 90, station: null } }
  };

  const LIMITS = {
    discretionMax: h(3), // 7.5.13(1)
    discretionMultiSectorEarly: h(2), // 7.5.13(2): prior to first / subsequent sectors (not the last)
    inflightRestMin: h(3), // 7.5.10(4)
    inflightCap: { FC: { bunk: h(18), seat: h(15) }, CC: { bunk: h(19), seat: h(16) } },
    splitMin: h(3),
    splitMax: h(10),
    restMin: h(12),
    restLocalNightIfDutyOver: h(18), // 7.5.12(5)
    longHaulFC: { scheduled: h(17), permissible: h(19.25), discretion: h(2.25) }, // 7.5.18(1)
    longHaulCC: { scheduled: h(18), permissible: h(20.25) }, // 7.5.18(2)
    standbyMax: h(12),
    standbyFree: h(6),
    cumulative: {
      FC: { d7: h(55), d7Ext: h(60), d14: h(95), d28: h(190) },
      CC: { d7: h(60), d7Ext: h(65), d14: h(105), d28: h(210) }
    },
    flyingHours: { d28: h(100), m12: h(1000) } // 7.5.16, flight crew only
  };

  const wrap = (m) => ((m % 1440) + 1440) % 1440;

  function fleetGroup(fleet) {
    const f = String(fleet || '').toUpperCase();
    return /33|35|A3|WB|WIDE/.test(f) ? 'WB' : 'B737';
  }

  function bandFor(localMins) {
    const t = wrap(localMins);
    return BANDS.find((b) => (b.from <= b.to ? t >= b.from && t <= b.to : t >= b.from || t <= b.to)).key;
  }

  function reportOffsetMins(crew, fleet, atBase) {
    const row = (REPORT_MINS[crew] || REPORT_MINS.FC)[fleetGroup(fleet)];
    return row[atBase ? 'base' : 'station'];
  }

  /** 7.5.8(3): post-flight duty after on-chocks. */
  function postFlightMins(crew, fleet) {
    if (crew === 'CC') return 30;
    return fleetGroup(fleet) === 'WB' ? 45 : 30;
  }

  /** 7.5.12(1) minimum rest after a duty of `dutyMins`. */
  function minRestMins(crew, dutyMins) {
    const base = crew === 'CC' ? dutyMins - 60 : dutyMins;
    return Math.max(LIMITS.restMin, base);
  }

  /**
   * 7.5.9 two-pilot long sector: the longest scheduled sector counts as N sectors.
   * Interpretation used (conservative): effective = (actual sectors - 1) + N.
   */
  function effectiveSectors({ crew, sectors, longestSectorMins, twoPilot, acclimatised }) {
    const n = Math.max(1, Math.min(8, Math.round(sectors || 1)));
    const res = { sectors: n, counted: 1, notAllowed: false, applied: false };
    if (crew !== 'FC' || !twoPilot || !Number.isFinite(longestSectorMins) || longestSectorMins <= h(7)) return res;
    let counted;
    if (longestSectorMins <= h(9)) counted = acclimatised ? 2 : 4;
    else if (longestSectorMins <= h(11)) counted = acclimatised ? 3 : 4;
    else if (acclimatised) counted = 4;
    else return Object.assign(res, { notAllowed: true, applied: true });
    return Object.assign(res, { sectors: Math.min(8, n - 1 + counted), counted, applied: true });
  }

  /** Table lookup. restBand: '18-30' or 'other' (not acclimatized only). */
  function tableFdp({ crew, acclimatised, restBand, startLocalMins, sectors }) {
    const tKey = crew === 'CC' ? (acclimatised ? 'C' : 'D') : acclimatised ? 'A' : 'B';
    const table = TABLES[tKey];
    const rowKey = acclimatised ? bandFor(startLocalMins) : restBand === '18-30' ? 'BETWEEN 18-30' : 'UP TO 18 OR OVER 30';
    const idx = Math.max(1, Math.min(8, sectors)) - 1;
    return { table: tKey, title: table.title, row: rowKey, col: idx + 1, mins: h(table.rows[rowKey][idx]) };
  }

  function dutyFlags(reportLocal, dutyEndLocal, dutyMins) {
    const flags = [];
    const r = wrap(reportLocal);
    if (r >= 300 && r <= 419) flags.push({ key: 'early', text: 'Early Start Duty (report 0500–0659 LT)' });
    if (Number.isFinite(dutyEndLocal)) {
      const e = wrap(dutyEndLocal);
      if (e >= 60 && e <= 119) flags.push({ key: 'late', text: 'Late Finish Duty (ends 0100–0159 LT)' });
    }
    if (Number.isFinite(dutyMins)) {
      // Night duty: any part of the duty within 0200-0459 LT
      for (let t = 0; t <= dutyMins; t += 5) {
        const c = wrap(r + t);
        if (c >= 120 && c <= 299) {
          flags.push({ key: 'night', text: 'Night Duty (part of duty 0200–0459 LT)' });
          break;
        }
      }
    }
    if (flags.length) {
      flags.push({ key: 'run', text: 'Max 3 consecutive / 4 in 7 days touching 0100–0659 LT; a run breaks only with 34 h free (7.5.2, acclimatized flight crew)' });
    }
    return flags;
  }

  /**
   * Full calculation.
   * input: {
   *   crew: 'FC'|'CC', fleet, atBase, acclimatised, restBand ('18-30'|'other'),
   *   reportLocal (mins) | firstStdLocal (mins), sectors,
   *   twoPilot, longestSectorMins,
   *   originalReportLocal (mins, delayed report 7.5.5),
   *   inflightRestMins, inflightRestIn ('bunk'|'seat'), splitRestMins,
   *   longHaul (bool), standbyMins,
   *   lastOnChocksLocal (mins, planned or actual), finalSector (bool),
   *   cum: { d7, d14, d28, fh28, fh12m, thisFlightMins }
   * }
   */
  function calculate(input) {
    const crew = input.crew === 'CC' ? 'CC' : 'FC';
    const fleet = input.fleet || 'B737';
    const notes = [];
    const warnings = [];
    const out = { crew, fleet, fleetGroup: fleetGroup(fleet), notes, warnings };

    // 1. Reporting time
    const repOff = reportOffsetMins(crew, fleet, input.atBase !== false);
    out.reportOffsetMins = repOff;
    let report = Number.isFinite(input.reportLocal) ? wrap(input.reportLocal) : null;
    if (report === null && Number.isFinite(input.firstStdLocal)) {
      if (repOff === null) {
        warnings.push('OM-A Table 7.5.8(1) gives no reporting time for this crew / fleet / station — enter the report time.');
      } else {
        report = wrap(input.firstStdLocal - repOff);
        notes.push(`Report = first STD − ${fmt(repOff)} (Table 7.5.8(1), ${crew === 'CC' ? 'cabin' : 'flight'} crew, ${out.fleetGroup === 'WB' ? 'A330/A350' : 'B737'}, ${input.atBase !== false ? 'base' : 'station'}).`);
      }
    }
    if (report === null) {
      out.ok = false;
      warnings.push('Enter a report time or the first STD.');
      return out;
    }
    out.reportLocal = report;

    // 2. Delayed reporting (7.5.5): FDP start and the band used for the table
    let fdpStart = report;
    let bandStart = report;
    if (Number.isFinite(input.originalReportLocal)) {
      const orig = wrap(input.originalReportLocal);
      let delay = wrap(report - orig);
      if (delay > 720) delay = 0; // earlier than planned: treat as not delayed
      if (delay > 0) {
        if (delay < h(4)) {
          bandStart = orig;
          fdpStart = report;
          notes.push(`Delayed report ${fmt(delay)} (< 4 h): max FDP from original report ${clock(orig)}, FDP starts at actual report (7.5.5(1)(a)).`);
        } else {
          fdpStart = wrap(orig + h(4));
          out.delayedBandCompare = [orig, report];
          notes.push(`Delayed report ${fmt(delay)} (≥ 4 h): more limiting band of planned / actual report; FDP starts 4 h after original report at ${clock(fdpStart)} (7.5.5(1)(b)).`);
        }
        out.delayMins = delay;
      }
    }
    out.fdpStartLocal = fdpStart;

    // 3. Sectors (7.5.9) and table value
    const acclimatised = input.acclimatised !== false;
    const eff = effectiveSectors({ crew, sectors: input.sectors, longestSectorMins: input.longestSectorMins, twoPilot: input.twoPilot, acclimatised });
    out.sectors = eff;
    if (eff.notAllowed) {
      out.ok = false;
      warnings.push('Two-pilot, not acclimatized, sector over 11 h: NOT ALLOWED (Table 7.5.9(1)).');
      return out;
    }
    if (eff.applied) notes.push(`Two-pilot long sector (7.5.9): longest sector counts as ${eff.counted} sectors → table entered with ${eff.sectors} sector(s). Interpretation: other sectors count as 1 each.`);

    let tf = tableFdp({ crew, acclimatised, restBand: input.restBand, startLocalMins: bandStart, sectors: eff.sectors });
    if (out.delayedBandCompare && acclimatised) {
      const alt = tableFdp({ crew, acclimatised, restBand: input.restBand, startLocalMins: out.delayedBandCompare[1], sectors: eff.sectors });
      const first = tableFdp({ crew, acclimatised, restBand: input.restBand, startLocalMins: out.delayedBandCompare[0], sectors: eff.sectors });
      tf = alt.mins < first.mins ? alt : first;
    }
    out.table = tf;
    let maxFdp = tf.mins;

    // 4. Standby (7.5.7 Case A / B)
    if (Number.isFinite(input.standbyMins) && input.standbyMins > 0) {
      if (input.standbyMins > LIMITS.standbyMax) warnings.push('Standby exceeds 12 h maximum (Table 7.5.7(1)).');
      if (input.standbyMins >= LIMITS.standbyFree) {
        const red = input.standbyMins - LIMITS.standbyFree;
        maxFdp -= red;
        notes.push(`Standby ${fmt(input.standbyMins)} (Case B): FDP reduced by ${fmt(red)}; total duty allowed = standby + FDP (7.5.7(6)).`);
      } else {
        notes.push(`Standby ${fmt(input.standbyMins)} (Case A): FDP not reduced; total duty allowed = standby + FDP (7.5.7(5)).`);
      }
    }

    // 5. Extensions: long haul (7.5.18) OR in-flight relief (7.5.10) / split duty (7.5.11)
    let ext = 0;
    let cap = null;
    let discretion = LIMITS.discretionMax;
    if (input.longHaul) {
      if (crew === 'FC') {
        maxFdp = Math.max(maxFdp, LIMITS.longHaulFC.scheduled);
        cap = LIMITS.longHaulFC.scheduled;
        discretion = LIMITS.longHaulFC.discretion;
        notes.push('Long-haul variation (7.5.18(1)): 4 flight crew, single sector, bunk — max scheduled FDP 17:00, max permissible 19:15 (discretion 2:15).');
      } else {
        maxFdp = Math.max(maxFdp, LIMITS.longHaulCC.scheduled);
        cap = LIMITS.longHaulCC.scheduled;
        discretion = LIMITS.longHaulCC.permissible - LIMITS.longHaulCC.scheduled;
        notes.push('Long-haul variation (7.5.18(2)): single sector, planned FDP > 12 h, ≥ 3 h in-flight rest — max FDP 18:00, discretion to 20:15.');
      }
      if (eff.sectors > 1) warnings.push('Long-haul variation applies to a single planned sector only.');
    } else {
      const rest = input.inflightRestMins;
      if (Number.isFinite(rest) && rest > 0) {
        if (rest < LIMITS.inflightRestMin) {
          notes.push('In-flight rest under 3 h: no FDP extension (7.5.10(4)).');
        } else {
          const where = input.inflightRestIn === 'seat' ? 'seat' : 'bunk';
          const e = Math.floor(where === 'bunk' ? rest / 2 : rest / 3);
          cap = LIMITS.inflightCap[crew][where];
          ext += e;
          notes.push(`In-flight relief: ${fmt(rest)} rest in ${where} → +${fmt(e)} (${where === 'bunk' ? '½' : '⅓'} of rest), FDP capped at ${fmt(cap)} (Table 7.5.10(${crew === 'CC' ? 2 : 1})).`);
        }
      }
      const split = input.splitRestMins;
      if (Number.isFinite(split) && split > 0) {
        if (split < LIMITS.splitMin) {
          notes.push('Split duty rest under 3 h: no extension (Table 7.5.11(1)).');
        } else if (split > LIMITS.splitMax) {
          warnings.push('Split duty rest over 10 h: outside Table 7.5.11(1) — check whether it is a rest period.');
        } else {
          const e = Math.floor(split / 2);
          ext += e;
          notes.push(`Split duty: ${fmt(split)} consecutive rest → +${fmt(e)} (Table 7.5.11(1)). Excludes the ${out.fleetGroup === 'WB' ? 45 : 30} min post/pre-flight allowance; > 6 h needs suitable accommodation; not after reduced rest.`);
        }
      }
    }
    let allowable = maxFdp + ext;
    if (cap !== null && !input.longHaul) allowable = Math.min(allowable, Math.max(cap, maxFdp));
    out.extensionMins = allowable - maxFdp;
    out.maxFdpMins = maxFdp;
    out.allowableFdpMins = allowable;
    out.latestOnChocksLocal = wrap(fdpStart + allowable);

    // 6. PIC discretion (7.5.13)
    const multi = eff.sectors > 1 && Math.round(input.sectors || 1) > 1;
    out.discretionMins = discretion;
    out.discretionEarlyMins = multi ? Math.min(discretion, LIMITS.discretionMultiSectorEarly) : discretion;
    out.withDiscretionFdpMins = allowable + discretion;
    out.withDiscretionOnChocksLocal = wrap(fdpStart + allowable + discretion);
    if (multi) notes.push('Discretion: up to 2:00 before the first / intermediate sectors; full amount only immediately before the last sector (7.5.13(2)). Report any extension (CAAM/BOP/FTL/1).');
    else notes.push('Discretion: full amount available before a single sector (7.5.13(2)). Report any extension (CAAM/BOP/FTL/1).');

    // 7. Duty, rest, flags (planned or actual last on-chocks)
    const post = postFlightMins(crew, fleet);
    out.postFlightMins = post;
    const standby = Number.isFinite(input.standbyMins) && input.standbyMins > 0 ? input.standbyMins : 0;
    let onChocks = Number.isFinite(input.lastOnChocksLocal) ? wrap(input.lastOnChocksLocal) : null;
    out.usingLatest = onChocks === null;
    if (onChocks === null) onChocks = out.latestOnChocksLocal;
    const fdpUsed = wrap(onChocks - fdpStart);
    out.fdpUsedMins = fdpUsed;
    out.fdpMarginMins = allowable - fdpUsed;
    const dutyMins = standby + wrap(onChocks - report) + post;
    out.dutyMins = dutyMins;
    out.dutyEndLocal = wrap(onChocks + post);
    out.lastOnChocksLocal = onChocks;
    if (!out.usingLatest) {
      if (fdpUsed > allowable + discretion) warnings.push(`FDP ${fmt(fdpUsed)} exceeds allowable + maximum discretion (${fmt(allowable + discretion)}). Emergency only (7.5.13 Note a).`);
      else if (fdpUsed > allowable) warnings.push(`FDP ${fmt(fdpUsed)} exceeds allowable ${fmt(allowable)} by ${fmt(fdpUsed - allowable)} — PIC discretion required and must be reported.`);
    }
    out.minRestMins = minRestMins(crew, dutyMins);
    out.earliestNextReportLocal = wrap(out.dutyEndLocal + out.minRestMins);
    if (dutyMins > LIMITS.restLocalNightIfDutyOver) notes.push('Duty over 18 h: the following rest must include a local night (2200–0800 LT, 8 h) (7.5.12(5)).');
    if (out.minRestMins === LIMITS.restMin) notes.push('Away from base with suitable accommodation, a 12 h rest may be reduced by 1 h (room available ≥ 10 h; travel > 30 min each way adds back) (7.5.12(3)). Never below 10 h at accommodation (7.5.14).');
    out.flags = dutyFlags(report, out.dutyEndLocal, dutyMins);

    // 8. Cumulative (7.5.17) and flying hours (7.5.16, flight crew)
    const c = input.cum || {};
    const lim = LIMITS.cumulative[crew];
    const cum = [];
    const addCum = (label, prior, limit, extra) => {
      if (!Number.isFinite(prior)) return;
      const total = prior + dutyMins;
      cum.push({ label, total, limit, remaining: limit - total, over: total > limit, extra });
    };
    addCum('Duty 7 days', c.d7, lim.d7, `extendable to ${fmt(lim.d7Ext)} for unforeseen delays`);
    addCum('Duty 14 days', c.d14, lim.d14);
    addCum('Duty 28 days', c.d28, lim.d28);
    if (crew === 'FC' && Number.isFinite(c.fh28)) {
      cum.push({ label: 'Flying 28 days (before this flight)', total: c.fh28, limit: LIMITS.flyingHours.d28, remaining: LIMITS.flyingHours.d28 - c.fh28, over: c.fh28 > LIMITS.flyingHours.d28, extra: 'checked at the beginning of each flight (7.5.16)' });
    }
    if (crew === 'FC' && Number.isFinite(c.fh12m)) {
      cum.push({ label: 'Flying 12 months (to end of last month)', total: c.fh12m, limit: LIMITS.flyingHours.m12, remaining: LIMITS.flyingHours.m12 - c.fh12m, over: c.fh12m > LIMITS.flyingHours.m12 });
    }
    out.cumulative = cum;
    cum.filter((x) => x.over).forEach((x) => warnings.push(`${x.label}: ${fmt(x.total)} exceeds ${fmt(x.limit)} (OM-A ${/^Flying/.test(x.label) ? '7.5.16' : '7.5.17'}).`));

    out.ok = true;
    return out;
  }

  function fmt(mins) {
    if (!Number.isFinite(mins)) return '--:--';
    const neg = mins < 0;
    const a = Math.abs(Math.round(mins));
    return `${neg ? '-' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
  }

  function clock(mins) {
    if (!Number.isFinite(mins)) return '--:--';
    const t = wrap(Math.round(mins));
    return `${String(Math.floor(t / 60)).padStart(2, '0')}${String(t % 60).padStart(2, '0')}`;
  }

  global.FTL = {
    BANDS,
    TABLES,
    REPORT_MINS,
    LIMITS,
    fleetGroup,
    bandFor,
    reportOffsetMins,
    postFlightMins,
    minRestMins,
    effectiveSectors,
    tableFdp,
    calculate,
    fmt,
    clock
  };
})(typeof window !== 'undefined' ? window : globalThis);
