/**
 * FltSumm — iFlightNEO Crew Trip Report Parser & Local-Time Utilities
 * Parses multi-day, multi-sector Crew Trip Reports (PDF text or raw text),
 * maps IATA -> ICAO offline via window.AIRPORTS, extracts per-sector cabin crew
 * rosters (including mid-day step-downs), and converts UTC <-> Local Time
 * using exact OFP vs Crew Report schedule offsets.
 */
(function (global) {
  'use strict';

  const MONTHS = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12'
  };

  /** Preferred ICAO for common MH / regional IATA hubs when multiple airports share codes. */
  const PREFERRED_IATA_ICAO = {
    KUL: 'WMKK', SZB: 'WMSA', PEN: 'WMKP', LGK: 'WMKL', JHB: 'WMKJ',
    KBR: 'WMKC', TGG: 'WMKN', KUA: 'WMKD', AOR: 'WMKA', IPH: 'WMKI',
    BKI: 'WBKK', KCH: 'WBGG', MYY: 'WBGR', SBW: 'WBGS', TWU: 'WBKW',
    SDK: 'WBKS', LBU: 'WBKL', BTU: 'WBGB',
    SIN: 'WSSS', SGN: 'VVTS', HAN: 'VVNB', DAD: 'VVDN', BKK: 'VTBS',
    HKT: 'VTSP', CNX: 'VTCC', CGK: 'WIII', DPS: 'WADD', SUB: 'WARR',
    KNO: 'WIMM', MNL: 'RPLL', CEB: 'RPVM', PNH: 'VDPP', RGN: 'VYYY',
    HKG: 'VHHH', TPE: 'RCTP', CAN: 'ZGGG', PVG: 'ZSPD', PEK: 'ZBAA',
    PKX: 'ZBAD', XMN: 'ZSAM', ICN: 'RKSI', NRT: 'RJAA', HND: 'RJTT',
    KIX: 'RJBB', BOM: 'VABB', DEL: 'VIDP', MAA: 'VOMM', BLR: 'VOBL',
    HYD: 'VOHS', COK: 'VOCI', ATQ: 'VIAR', TRV: 'VOTV', DAC: 'VGHS',
    KTM: 'VNKT', CMB: 'VCBI', MLE: 'VRMM',
    SYD: 'YSSY', MEL: 'YMML', PER: 'YPPH', ADL: 'YPAD', BNE: 'YBBN',
    AKL: 'NZAA', LHR: 'EGLL', DOH: 'OTHH', JED: 'OEJN', MED: 'OEMA'
  };

  /** B737 Cabin Crew working positions in briefing order. */
  const B737_CABIN_POSITIONS = [
    { key: 'P1', label: 'P1 (ICC)', door: 'D1L', required: true },
    { key: 'P2', label: 'P2', door: 'D2L', required: true },
    { key: 'P3', label: 'P3', door: 'D2R', required: true },
    { key: 'P4', label: 'P4', door: 'D1R', required: true },
    { key: 'A1', label: 'A1', door: 'Addl 1', required: false },
    { key: 'A2', label: 'A2', door: 'Addl 2', required: false }
  ];

  const DECK_RANKS = new Set(['CAPT', 'CPT', 'PIC', 'FO', 'SFO', 'SO', 'CMD', 'TRI', 'TRE', 'LTC', 'CDT']);
  const ICC_RANKS = new Set(['LS', 'CSS', 'IFS', 'ICC', 'IFM', 'PUR', 'SCC', 'CS']);
  const CABIN_RANKS = new Set(['LS', 'FS', 'CSS', 'IFS', 'ICC', 'IFM', 'CC', 'FA', 'CA', 'SS', 'CS', 'PUR', 'SCC']);

  let iataToIcaoCache = null;

  function buildIataToIcaoMap() {
    if (iataToIcaoCache) return iataToIcaoCache;
    iataToIcaoCache = Object.assign({}, PREFERRED_IATA_ICAO);
    const airports = global.AIRPORTS;
    if (airports && typeof airports === 'object') {
      for (const icao of Object.keys(airports)) {
        const entry = airports[icao];
        const iata = entry && entry[2] ? String(entry[2]).toUpperCase().trim() : '';
        if (iata && iata.length === 3 && !iataToIcaoCache[iata]) {
          iataToIcaoCache[iata] = icao;
        }
      }
    }
    return iataToIcaoCache;
  }

  function resolveIcaoFromIata(iata) {
    const code = String(iata || '').toUpperCase().trim();
    if (!code) return '';
    if (code.length === 4) return code;
    const map = buildIataToIcaoMap();
    return map[code] || '';
  }

  function resolveIataFromIcao(icao) {
    const code = String(icao || '').toUpperCase().trim();
    if (!code) return '';
    if (code.length === 3) return code;
    const airports = global.AIRPORTS;
    if (airports && airports[code] && airports[code][2]) {
      return String(airports[code][2]).toUpperCase();
    }
    return '';
  }

  function isValidHHMM(str) {
    return typeof str === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(str);
  }

  function hhmmToMinutes(hhmm) {
    if (!isValidHHMM(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function minutesToHHMM(totalMins) {
    const norm = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const h = String(Math.floor(norm / 60)).padStart(2, '0');
    const m = String(norm % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  /**
   * Derive exact timezone offset in minutes (Local - UTC) from a station's
   * scheduled Local Time (Crew Report) and scheduled UTC Time (OFP).
   * Returns a signed integer in [-720, +840] (e.g. +480 for KUL UTC+8, +420 for SGN UTC+7).
   */
  function deriveOffsetMinutes(localHHMM, utcHHMM) {
    const l = hhmmToMinutes(localHHMM);
    const u = hhmmToMinutes(utcHHMM);
    if (l === null || u === null) return null;
    let diff = l - u;
    if (diff > 840) diff -= 1440;
    if (diff < -720) diff += 1440;
    return diff;
  }

  /**
   * Convert a UTC HH:MM time to Local HH:MM using a signed offset in minutes.
   */
  function utcToLocalHHMM(utcHHMM, offsetMins) {
    const u = hhmmToMinutes(utcHHMM);
    if (u === null || offsetMins === null || offsetMins === undefined || !Number.isFinite(offsetMins)) {
      return '';
    }
    return minutesToHHMM(u + offsetMins);
  }

  function formatOffsetLabel(offsetMins) {
    if (offsetMins === null || offsetMins === undefined || !Number.isFinite(offsetMins)) return '';
    const sign = offsetMins >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMins);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
  }

  /**
   * Normalize a 3-letter Malaysian registration suffix (e.g. MXA -> 9M-MXA) when MH flight.
   */
  function normalizeCrewRego(rawRego, flightNumber) {
    const r = String(rawRego || '').toUpperCase().trim();
    if (!r) return '';
    if (/^[A-Z]{3}$/.test(r) && /^MH\d/i.test(String(flightNumber || ''))) {
      return `9M-${r}`;
    }
    if (global.OFPParser && typeof global.OFPParser.normalizeRegistration === 'function') {
      return global.OFPParser.normalizeRegistration(r);
    }
    return r;
  }

  /**
   * Detect whether raw text (pasted or extracted from PDF) is an iFlightNEO Crew Trip Report.
   */
  function isCrewTripReport(rawText) {
    const text = String(rawText || '');
    if (!text.trim()) return false;
    const hasTitle = /crew\s+trip\s+report/i.test(text);
    const hasIFlight = /iflightneo/i.test(text);
    const hasTableCols = /\bReport\b[\s\S]{0,40}\bDep\b[\s\S]{0,20}\bArr\b[\s\S]{0,40}\bDebrief\b/i.test(text);
    const hasSigning = /\bSIGNING\s+(?:ON|OFF)\b/i.test(text);
    return hasTitle || (hasIFlight && (hasTableCols || hasSigning)) || (hasTableCols && hasSigning);
  }

  function parseDateDDMMMYYYY(dayStr, monStr, yearStr) {
    const mon = MONTHS[String(monStr || '').toUpperCase()];
    if (!mon) return '';
    const dd = String(dayStr).padStart(2, '0');
    const yr = String(yearStr).length === 2 ? `20${yearStr}` : String(yearStr);
    return `${yr}-${mon}-${dd}`;
  }

  function cleanCrewName(raw) {
    return String(raw || '')
      .replace(/[*#|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  /**
   * Parse the Inbound / Outbound crew section of an iFlightNEO Crew Trip Report.
   * Handles both clean single-column lines and pdf.js two-column interleaved text
   * (where Inbound and Outbound columns are merged on the same horizontal line).
   */
  /** "Crew On My Pairing" row: <STAFF_ID> <NAME> <RANK> <BASE> (no flight, no SIGNING ON/OFF). */
  const PAIRING_ROW = /^(\d{5,8}\s+)([A-Z'.\/\-\s]*?)\s*\b([A-Z]{2,5}\s+[A-Z]{3})$/i;

  /**
   * Long names wrap over 4+ lines in the PDF, vertically centred on the crew row. pdf.js merges the
   * name lines nearest the row into it, but the outer ones come out as lines of their own, e.g.
   *   KHAIREN
   *   MH1438 2361823 HAMEZAN BIN KHAIRUL FO OP KUL SIGNING ON
   *   ANNUWAR
   * Fold those orphan lines back into their row before the text is flattened. A centred name has as
   * many orphan lines below its row as above, so each row claims below it as many as it had above;
   * a name still ending in BIN / BINTI / AP / AL always takes the next line. Only applies to lines
   * that are a single crew row or a pure name fragment; interleaved two-column text is left as is.
   */
  function foldWrappedNameLines(sectionText) {
    const ROW = /^([A-Z]{2}\d{2,4}[A-Z]?\s+\d{5,8}\s+)([A-Z'.\/\-\s]*?)\s*\b([A-Z]{2,5}\s+[A-Z]{2,4}\s+[A-Z]{3}\s+SIGNING\s+(?:ON|OFF))\s*$/i;
    const NAME_ONLY = /^[A-Z][A-Z'.\/\-]*(?:\s+[A-Z][A-Z'.\/\-]*){0,4}$/;
    const NOT_NAME = /\b(?:Inbound|Outbound|Item|Name|Rank|Report|SIGNING|Arrives|Departs)\b/i;
    const OPEN_END = /\b(?:BIN|BINTI|BT|AP|AL|A\/P|A\/L|VAN|DE|DA)$/i;
    const lines = String(sectionText).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let prev = null; // { idx, claim }
    let pending = [];
    const build = (r) => `${r.lead}${[...r.prefix, r.name, ...r.suffix].filter(Boolean).join(' ')} ${r.tail}`;
    const flushPending = () => {
      if (!pending.length) return;
      if (prev) {
        prev.row.suffix.push(...pending.map((x) => x.text));
        out[prev.idx] = build(prev.row);
      } else out.push(...pending.map((x) => x.raw));
      pending = [];
    };
    lines.forEach((raw) => {
      const t = raw.replace(/\s+/g, ' ').trim();
      const m = t.match(ROW) || t.match(PAIRING_ROW);
      if (m) {
        const row = { lead: m[1], name: m[2].trim(), tail: m[3], prefix: pending.map((x) => x.text), suffix: [] };
        pending = [];
        out.push(build(row));
        prev = { idx: out.length - 1, row, claim: row.prefix.length };
        return;
      }
      if (t && NAME_ONLY.test(t) && !NOT_NAME.test(t)) {
        const curName = prev ? [...prev.row.prefix, prev.row.name, ...prev.row.suffix].join(' ') : '';
        if (prev && (prev.claim > 0 || (OPEN_END.test(curName) && !pending.length))) {
          prev.claim = Math.max(0, prev.claim - 1);
          prev.row.suffix.push(t);
          out[prev.idx] = build(prev.row);
        } else pending.push({ text: t, raw });
        return;
      }
      // Header, footer or anything else ends the block: leftover fragments finish the last row
      flushPending();
      prev = null;
      out.push(raw);
    });
    flushPending();
    return out.join('\n');
  }

  /**
   * Full crew list: the Inbound / Outbound tables plus "Crew On My Pairing" (crew who stay with the
   * report owner for the whole pairing, often the FO, are listed only there).
   */
  function parseCrewRosterSection(sectionText, ownerStaffNo) {
    if (!sectionText || !sectionText.trim()) return [];
    const pairingCrew = [];
    const signingText = foldWrappedNameLines(sectionText)
      .split('\n')
      .filter((line) => {
        const t = line.replace(/\s+/g, ' ').trim();
        const m = t.match(PAIRING_ROW);
        if (m) {
          const [rank, base] = m[3].toUpperCase().split(' ');
          pairingCrew.push({ id: m[1].trim(), name: cleanCrewName(m[2]), rank, base });
          return false;
        }
        return !/^#*\s*Crew On My Pairing\b/i.test(t) && !/^ID Name Rank Base$/i.test(t);
      })
      .join('\n');
    const roster = parseSigningCrew(signingText);
    pairingCrew.forEach((c) => {
      if (c.id === ownerStaffNo || roster.some((r) => r.id === c.id)) return;
      roster.push({
        id: c.id,
        name: c.name || `CREW ${c.id}`,
        rank: c.rank,
        wt: '',
        base: c.base,
        signOnFlight: '',
        signOffFlight: '',
        role: DECK_RANKS.has(c.rank) ? 'deck' : 'cabin',
        isIcc: ICC_RANKS.has(c.rank)
      });
    });
    return roster;
  }

  /** Crew in the Inbound (SIGNING ON) / Outbound (SIGNING OFF) tables; names already folded. */
  function parseSigningCrew(sectionText) {
    if (!sectionText.trim()) return [];

    // Strip header line(s) and footer
    let body = sectionText
      .replace(/\r\n/g, '\n')
      .replace(/^.*?\bInbound\b.*?\bOutbound\b.*$/gim, '')
      .replace(/^.*?\bItem\b.*?\bID\b.*?\bName\b.*?\bRank\b.*$/gim, '')
      .replace(/Report\s+generated\s+by[\s\S]*$/i, '')
      .replace(/\*\*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!body) return [];

    // Match each structured crew record anchor:
    //   <FLIGHT> <STAFF_ID (5-8 digits)> <OPTIONAL MIDDLE NAME TOKENS> <RANK> <WT> <BASE> SIGNING (ON|OFF)
    // The rank is taken by position, not from a list: an unlisted rank (e.g. CDT) used to drop the person.
    const entryRegex = /\b([A-Z]{2}\d{2,4}[A-Z]?)\s+(\d{5,8})\s+([A-Z'.\/\-\s]{0,80}?)\b([A-Z]{2,5})\s+([A-Z]{2,4})\s+([A-Z]{3})\s+SIGNING\s+(ON|OFF)\b/gi;

    const matches = [];
    let m;
    while ((m = entryRegex.exec(body)) !== null) {
      matches.push({
        index: m.index,
        end: entryRegex.lastIndex,
        flight: m[1].toUpperCase(),
        id: m[2],
        midName: cleanCrewName(m[3]),
        rank: m[4].toUpperCase(),
        wt: m[5].toUpperCase(),
        base: m[6].toUpperCase(),
        action: m[7].toUpperCase() // 'ON' | 'OFF'
      });
    }

    if (matches.length === 0) return [];

    // Collect text gaps between consecutive matches.
    // In pdf.js two-column output, wrapped name parts appear in the gap right before
    // the next entry's flight number, or right after SIGNING ON/OFF.
    const rawEntries = [];
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const prevEnd = i === 0 ? 0 : matches[i - 1].end;
      const gapBefore = cleanCrewName(body.slice(prevEnd, cur.index));

      // Peek at the gap after the LAST match (may contain trailing surname)
      const trailingGap = i === matches.length - 1 ? cleanCrewName(body.slice(cur.end)) : '';

      rawEntries.push({
        flight: cur.flight,
        id: cur.id,
        rank: cur.rank,
        wt: cur.wt,
        base: cur.base,
        action: cur.action,
        midName: cur.midName,
        gapBefore,
        trailingGap
      });
    }

    // Reconstruct clean names:
    // When Inbound & Outbound columns interleave in pdf.js, each person appears TWICE
    // (once SIGNING ON, once SIGNING OFF) with the same 7-digit Staff ID!
    // We can reconstruct their full name accurately by merging name tokens by Staff ID.
    // First, attribute gap tokens cleanly:
    // - In single-column clean lines, gapBefore belongs to cur (if midName is empty) or is empty.
    // - In two-column interleaved PDF text:
    //   Look at: "RYAN WERN WEI SHARIFAH MH758 2362082 FO SFP KUL SIGNING ON TEO MH759 2105034 SHAHRIN BINTI FS OP KUL SIGNING OFF ..."
    //   Here, when two rows share the same visual line, name parts before entry[0] can contain
    //   tokens from entry[0] and entry[1], while the single word right after entry[0] ("TEO")
    //   completes entry[0]'s name!
    //   Even simpler and super reliable: group by Staff ID, collect all midNames, and handle
    //   both clean single-column and interleaved layouts.

    const byId = new Map();
    for (let i = 0; i < rawEntries.length; i++) {
      const e = rawEntries[i];
      const rec = byId.get(e.id) || {
        id: e.id,
        rank: e.rank,
        wt: e.wt,
        base: e.base,
        signOnFlight: '',
        signOffFlight: '',
        midNames: [],
        gapCandidates: []
      };
      if (e.action === 'ON' && !rec.signOnFlight) rec.signOnFlight = e.flight;
      if (e.action === 'OFF' && !rec.signOffFlight) rec.signOffFlight = e.flight;
      if (e.midName) rec.midNames.push(e.midName);
      if (e.gapBefore) rec.gapCandidates.push({ pos: 'before', text: e.gapBefore, idx: i });
      if (e.trailingGap) rec.gapCandidates.push({ pos: 'after', text: e.trailingGap, idx: i });
      byId.set(e.id, rec);
    }

    // Also inspect next-entry gapBefore for entries whose midName is empty (classic pdf.js wrap
    // where first-line name is before <FLT> and wrapped surname is right after SIGNING ON/OFF).
    for (let i = 0; i < rawEntries.length; i++) {
      const e = rawEntries[i];
      const next = rawEntries[i + 1];
      const rec = byId.get(e.id);

      // If this entry has no midName, check if next entry DOES have a midName (meaning the
      // gap right after `e` is likely `e`'s wrapped surname, or belongs to `next` if `next` has no midName).
      if (next && next.gapBefore) {
        const words = next.gapBefore.split(' ').filter(Boolean);
        // Heuristic: if `e` had no midName and `next` HAS a midName, the first 1-3 words of next.gapBefore
        // often finish `e`'s name (e.g., "TEO" after RYAN WERN WEI, "SYED ARIS" after SAYID RUZAIMI...).
        if (!e.midName && next.midName && words.length <= 4) {
          rec.gapCandidates.push({ pos: 'afterWrap', text: next.gapBefore, idx: i });
        }
      }
    }

    // Build final name for each staff member
    const roster = [];
    for (const rec of byId.values()) {
      let bestName = '';

      // Pick longest midName if present
      const sortedMid = rec.midNames.slice().sort((a, b) => b.length - a.length);
      const primaryMid = sortedMid[0] || '';

      // Look for gapBefore text that doesn't collide with another person's primaryMid
      const otherMids = [];
      for (const other of byId.values()) {
        if (other.id !== rec.id && other.midNames.length) {
          otherMids.push(...other.midNames);
        }
      }

      const cleanGap = (txt) => {
        let out = txt;
        for (const om of otherMids) {
          if (om.length >= 4 && out.includes(om)) {
            out = out.replace(om, ' ').replace(/\s+/g, ' ').trim();
          }
        }
        return out;
      };

      const beforeGaps = rec.gapCandidates
        .filter((g) => g.pos === 'before')
        .map((g) => cleanGap(g.text))
        .filter(Boolean);
      const afterWraps = rec.gapCandidates
        .filter((g) => g.pos === 'afterWrap' || g.pos === 'after')
        .map((g) => cleanGap(g.text))
        .filter(Boolean);

      if (primaryMid) {
        // If both ON and OFF occurrences had the exact same multi-word midName (e.g. "CHENG SOON LEE"),
        // it's already a complete name — don't pollute it with a previous row's wrapped surname.
        const midWordCount = primaryMid.split(' ').filter(Boolean).length;
        const isConsistentMultiWord =
          rec.midNames.length >= 2 &&
          midWordCount >= 2 &&
          rec.midNames.every((n) => n === primaryMid);

        let prefix = '';
        let suffix = '';
        if (!isConsistentMultiWord) {
          for (const bg of beforeGaps) {
            // Skip tokens that look like a wrapped surname from the previous row (e.g. "BINTI TAJUDIN", "TEO")
            if (/^(?:BIN|BINTI|BT|SYED|TEO|SAMIT|ZULPIKRI|DIANA)\b/i.test(bg)) continue;
            if (bg.length >= 3 && bg.length <= 28 && !primaryMid.includes(bg)) {
              const words = bg.split(' ');
              const candidate = words.length > 3 ? words.slice(-2).join(' ') : bg;
              if (candidate && !primaryMid.includes(candidate)) {
                prefix = candidate;
                break;
              }
            }
          }
          for (const aw of afterWraps) {
            if (aw.length >= 2 && aw.length <= 24 && !primaryMid.includes(aw) && !prefix.includes(aw)) {
              suffix = aw;
              break;
            }
          }
        }
        bestName = [prefix, primaryMid, suffix].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      } else {
        // No midName — assemble from beforeGap + afterWrap (deduplicated)
        const parts = [];
        const sortedBefore = beforeGaps.slice().sort((a, b) => a.length - b.length);
        if (sortedBefore[0]) parts.push(sortedBefore[0]);
        for (const aw of afterWraps) {
          if (aw && !parts.some((p) => p.includes(aw))) {
            parts.push(aw);
            break;
          }
        }
        bestName = parts.join(' ').replace(/\s+/g, ' ').trim();
      }

      // Final dedupe of repeated adjacent words (in case prefix+mid overlapped)
      const dedupWords = [];
      for (const w of bestName.split(' ').filter(Boolean)) {
        if (dedupWords[dedupWords.length - 1] !== w) dedupWords.push(w);
      }
      bestName = dedupWords.join(' ') || `CREW ${rec.id}`;

      const isDeck = DECK_RANKS.has(rec.rank);
      const isIcc = ICC_RANKS.has(rec.rank);
      const isCabin = !isDeck && (CABIN_RANKS.has(rec.rank) || isIcc);

      roster.push({
        id: rec.id,
        name: bestName,
        rank: rec.rank,
        wt: rec.wt,
        base: rec.base,
        signOnFlight: rec.signOnFlight,
        signOffFlight: rec.signOffFlight,
        role: isDeck ? 'deck' : isCabin ? 'cabin' : 'cabin',
        isIcc
      });
    }

    return roster;
  }

  /**
   * Parse an iFlightNEO Crew Trip Report into structured duty days, sectors, and crew rosters.
   * @param {string} rawText
   * @returns {object}
   */
  function parseCrewTripReport(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n');

    // 1. Split main schedule section vs Inbound/Outbound crew section
    const inboundIdx = text.search(/^#*\s*Inbound\s+Outbound\b/im);
    const scheduleText = inboundIdx >= 0 ? text.slice(0, inboundIdx) : text;
    const crewSectionText = inboundIdx >= 0 ? text.slice(inboundIdx) : '';

    // 2. Parse Header line:
    //    "SHAFIQ FAKHRI BIN OTHMAN | 2106537 | 738T | KUL | CAPT 758-51/25112026/F"
    let pilotName = '';
    let pilotStaffNo = '';
    let fleet = '';
    let base = '';
    let pilotRank = '';
    let pairing = '';

    const headerPipeMatch = scheduleText.match(
      /^[^\S\n]*([A-Z][A-Z'.\- \t]{2,55}?)[^\S\n]*\|\s*(\d{5,8})\s*\|\s*([A-Z0-9]{2,6})\s*\|\s*([A-Z]{3})\s*\|\s*([A-Z]{2,5})(?:\s+([A-Z0-9\-\/]+))?/im
    );
    if (headerPipeMatch) {
      pilotName = cleanCrewName(headerPipeMatch[1]);
      pilotStaffNo = headerPipeMatch[2].trim();
      fleet = headerPipeMatch[3].trim().toUpperCase();
      base = headerPipeMatch[4].trim().toUpperCase();
      pilotRank = headerPipeMatch[5].trim().toUpperCase();
      pairing = (headerPipeMatch[6] || '').trim().toUpperCase();
    } else {
      // Fallback: pdf.js may strip pipe characters into spaces
      const headerSpaceMatch = scheduleText.match(
        /^[^\S\n]*([A-Z][A-Z'.\- \t]{3,55}?)[^\S\n]+(\d{5,8})\s+([0-9A-Z]{3,5})\s+([A-Z]{3})\s+(CAPT|FO|SFO|LS|FS)\s+([A-Z0-9\-]+\/\d{6,8}\/[A-Z])/im
      );
      if (headerSpaceMatch) {
        pilotName = cleanCrewName(headerSpaceMatch[1]);
        pilotStaffNo = headerSpaceMatch[2].trim();
        fleet = headerSpaceMatch[3].trim().toUpperCase();
        base = headerSpaceMatch[4].trim().toUpperCase();
        pilotRank = headerSpaceMatch[5].trim().toUpperCase();
        pairing = headerSpaceMatch[6].trim().toUpperCase();
      }
    }

    // 3. Parse Duty Days & Flight Sector Rows
    // Row pattern examples:
    //   25-Nov-2026 13:25 MH758 CAPT LT KUL 14:40 SGN 15:40 01:00 02:00 7382LT2X 73H MXA
    //   MH759 CAPT LT SGN 16:40 KUL 19:45 02:35 02:05 7382LT2X 73H MXA
    //   MH1194 CAPT LT KUL 22:20 PEN 23:20 31:10 23:50 01:00 10:25 7382LT2X 73H MLT AC HOTEL PENANG
    const days = [];
    let currentDay = null;
    const allFlightNumbers = [];

    const lines = scheduleText
      .split('\n')
      .map((l) => l.replace(/\*\*/g, '').trim())
      .filter(Boolean);

    // Times may carry a next-day marker, e.g. "MAA 00:20(+1) KUL 06:50(+1) 07:20(+1)"
    const sectorRowRegex = /^(?:(\d{1,2})-(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)-(\d{2,4})\s+([01]\d|2[0-3]):([0-5]\d)\s+)?([A-Z]{2}\d{2,4}[A-Z]?)\s+(CAPT|CPT|FO|SFO|SO|LS|FS|CSS|IFS|CC)\s+([A-Z]{2,3})\s+([A-Z]{3})\s+((?:[01]\d|2[0-3]):[0-5]\d)(\(\+\d\))?\s+([A-Z]{3})\s+((?:[01]\d|2[0-3]):[0-5]\d)(\(\+\d\))?\s+(.*)$/i;

    for (const line of lines) {
      const mRaw = line.match(sectorRowRegex);
      if (!mRaw) continue;
      // Normalise groups to the original layout (next-day markers kept separately)
      const stdNextDay = Boolean(mRaw[11]);
      const staNextDay = Boolean(mRaw[14]);
      const m = [mRaw[0], mRaw[1], mRaw[2], mRaw[3], mRaw[4], mRaw[5], mRaw[6], mRaw[7], mRaw[8], mRaw[9], mRaw[10], mRaw[12], mRaw[13], mRaw[15]];

      const hasNewDate = Boolean(m[1] && m[2] && m[3]);
      if (hasNewDate) {
        const isoDate = parseDateDDMMMYYYY(m[1], m[2], m[3]);
        const reportLocal = `${m[4]}:${m[5]}`;
        currentDay = {
          date: isoDate,
          reportLocal,
          debriefLocal: '',
          dutyHours: '',
          hotel: '',
          sectors: []
        };
        days.push(currentDay);
      } else if (!currentDay) {
        currentDay = {
          date: '',
          reportLocal: '',
          debriefLocal: '',
          dutyHours: '',
          hotel: '',
          sectors: []
        };
        days.push(currentDay);
      }

      const flightNumber = m[6].toUpperCase();
      const depIata = m[9].toUpperCase();
      const stdLocal = m[10];
      const arrIata = m[11].toUpperCase();
      const staLocal = m[12];
      const tail = (m[13] || '').trim();

      // Parse tail columns: [GT] [Debrief] [FH] [DH] <SDC> <ACS> [Rego] [Hotel]
      // SDC looks like 7382LT2X (6-10 alphanum), ACS looks like 73H / 738 / 333 / 359
      let groundTime = '';
      let debriefLocal = '';
      let flightHours = '';
      let dutyHours = '';
      let registration = '';
      let hotel = '';

      // SDC is usually like 7382LT2X, but can be a short code (e.g. OBS on an observer duty)
      const sdcAcsMatch = tail.match(/^(.*?)\b([A-Z][A-Z0-9]{2,11}|[0-9][A-Z0-9]{4,11})\s+([0-9][0-9A-Z]{2})\b(.*)$/i);
      const timeTokens = (sdcAcsMatch ? sdcAcsMatch[1] : tail).match(/\b\d{2}:\d{2}\b/g) || [];

      if (timeTokens.length === 2) {
        // [GT, FH] (intermediate sector) OR [Debrief, FH]
        groundTime = timeTokens[0];
        flightHours = timeTokens[1];
      } else if (timeTokens.length === 3) {
        // [Debrief, FH, DH] (last sector of trip with no layover GT)
        debriefLocal = timeTokens[0];
        flightHours = timeTokens[1];
        dutyHours = timeTokens[2];
      } else if (timeTokens.length >= 4) {
        // [GT (layover), Debrief, FH, DH]
        groundTime = timeTokens[0];
        debriefLocal = timeTokens[1];
        flightHours = timeTokens[2];
        dutyHours = timeTokens[3];
      } else if (timeTokens.length === 1) {
        flightHours = timeTokens[0];
      }

      if (sdcAcsMatch && sdcAcsMatch[4]) {
        const afterAcs = sdcAcsMatch[4].trim();
        if (afterAcs) {
          const parts = afterAcs.split(/\s+/);
          // First token is Rego if it's 3-6 uppercase letters/digits (e.g. MXA, MLT, MLS, 9M-MXA)
          if (parts[0] && /^[A-Z0-9-]{3,7}$/i.test(parts[0]) && !/^(AC|HOTEL|IBIS|HILTON|HYATT)$/i.test(parts[0])) {
            registration = normalizeCrewRego(parts[0], flightNumber);
            hotel = parts.slice(1).join(' ').trim();
          } else {
            hotel = afterAcs;
          }
        }
      }

      if (debriefLocal) currentDay.debriefLocal = debriefLocal;
      if (dutyHours) currentDay.dutyHours = dutyHours;
      if (hotel) currentDay.hotel = hotel;

      allFlightNumbers.push(flightNumber);

      currentDay.sectors.push({
        date: currentDay.date,
        flightNumber,
        depIata,
        arrIata,
        depIcao: resolveIcaoFromIata(depIata),
        arrIcao: resolveIcaoFromIata(arrIata),
        stdLocal,
        staLocal,
        stdNextDay,
        staNextDay,
        ownerDuty: (m[8] || '').toUpperCase(),
        groundTime,
        flightHours,
        registration
      });
    }

    // 4. Parse Inbound / Outbound Crew Roster
    const roster = parseCrewRosterSection(crewSectionText, pilotStaffNo);

    // 5. Assign per-sector active Flight Deck & Cabin Crew (handling mid-day step-downs)
    const flightIndexMap = {};
    allFlightNumbers.forEach((fn, idx) => {
      if (flightIndexMap[fn] === undefined) flightIndexMap[fn] = idx;
    });
    const lastTripIdx = Math.max(0, allFlightNumbers.length - 1);

    let globalSectorIdx = 0;
    for (const day of days) {
      const dayFlightSet = new Set(day.sectors.map((s) => s.flightNumber));
      const dayLastFlight = day.sectors.length ? day.sectors[day.sectors.length - 1].flightNumber : '';

      for (const sec of day.sectors) {
        const sIdx = globalSectorIdx++;
        const activeDeck = [];
        const activeCabin = [];

        for (const member of roster) {
          const onIdx = member.signOnFlight && flightIndexMap[member.signOnFlight] !== undefined
            ? flightIndexMap[member.signOnFlight]
            : 0;
          const offIdx = member.signOffFlight && flightIndexMap[member.signOffFlight] !== undefined
            ? flightIndexMap[member.signOffFlight]
            : lastTripIdx;

          if (sIdx >= onIdx && sIdx <= offIdx) {
            // Does this crew member step down before the end of THIS duty day?
            const stepsDownAfter =
              member.signOffFlight &&
              dayFlightSet.has(member.signOffFlight) &&
              member.signOffFlight !== dayLastFlight
                ? member.signOffFlight
                : '';

            const entry = {
              id: member.id,
              name: member.name,
              rank: member.rank,
              wt: member.wt,
              isIcc: member.isIcc,
              signOnFlight: member.signOnFlight,
              signOffFlight: member.signOffFlight,
              stepsDownAfter
            };

            if (member.role === 'deck') {
              activeDeck.push(entry);
            } else {
              activeCabin.push(entry);
            }
          }
        }

        // Determine FO & ICC for this sector
        const fo = activeDeck.find((c) => c.rank === 'FO' || c.rank === 'SFO') || activeDeck.find((c) => c.rank !== 'CDT' && c.wt !== 'OBS') || null;
        const icc = activeCabin.find((c) => c.isIcc) || activeCabin[0] || null;

        // Total crew on board = PIC (1) + other active deck crew + active cabin crew
        const otherDeckCount = activeDeck.filter((c) => c.id !== pilotStaffNo).length;
        const totalCrewCount = (pilotName || pilotStaffNo ? 1 : 0) + otherDeckCount + activeCabin.length;

        sec.picName = pilotName;
        sec.picStaffNo = pilotStaffNo;
        sec.foName = fo ? fo.name : '';
        sec.foStaffNo = fo ? fo.id : '';
        // Report owner rostered as observer (Opt = OBS): the operating captain is PIC,
        // the owner rides as Other Crew (OBS)
        if (sec.ownerDuty === 'OBS') {
          const opCapt = activeDeck.find((c) => c.id !== pilotStaffNo && ['CAPT', 'CPT', 'TRI', 'TRE', 'CMD'].includes(c.rank));
          if (opCapt) {
            sec.picName = opCapt.name;
            sec.picStaffNo = opCapt.id;
            sec.thirdCrewName = pilotName;
            sec.thirdCrewStaffNo = pilotStaffNo;
            sec.thirdCrewRank = 'OBS';
            sec.thirdCrewShown = true;
          }
        }
        sec.iccName = icc ? icc.name : '';
        sec.iccStaffNo = icc ? icc.id : '';
        sec.crewCount = totalCrewCount > 0 ? String(totalCrewCount) : '';
        sec.cabinCrew = activeCabin;
        sec.deckCrew = activeDeck;

        // Pre-assign P1 (ICC / D1L) automatically
        sec.cabinPositions = {
          P1: icc ? icc.id : '',
          P2: '',
          P3: '',
          P4: '',
          A1: '',
          A2: ''
        };
      }
    }

    return {
      pilotName,
      pilotStaffNo,
      fleet,
      base,
      pilotRank,
      pairing,
      days,
      roster,
      totalSectors: allFlightNumbers.length
    };
  }

  /** Built-in sample iFlightNEO Crew Trip Report for testing. */
  const SAMPLE_CREW_REPORT = [
    '# Crew Trip Report',
    'SHAFIQ FAKHRI BIN OTHMAN | 2106537 | 738T | KUL | CAPT 758-51/25112026/F',
    'Opt Date Report Item WT Dep Arr GT Debrief FH DH SDC ACS Rego Hotel Rank',
    '25-Nov-2026 13:25 MH758 CAPT LT KUL 14:40 SGN 15:40 01:00 02:00 7382LT2X 73H MXA',
    'MH759 CAPT LT SGN 16:40 KUL 19:45 02:35 02:05 7382LT2X 73H MXA',
    'MH1194 CAPT LT KUL 22:20 PEN 23:20 31:10 23:50 01:00 10:25 7382LT2X 73H MLT AC HOTEL PENANG',
    '27-Nov-2026 05:30 MH1137 CAPT LT PEN 06:30 KUL 07:35 01:35 01:05 7382LT2X 73H MLS',
    'MH1432 CAPT LT KUL 09:10 LGK 10:20 00:35 01:10 7382LT2X 73H',
    'MH1433 CAPT LT LGK 10:55 KUL 12:10 12:40 01:15 07:10 7382LT2X 73H',
    '## Inbound Outbound',
    'Item ID Name Rank WT Base Flight Arrives Item ID Name Rank WT Base Flight Departs',
    'MH758 2362082 RYAN WERN WEI TEO FO SFP KUL SIGNING ON',
    'MH1433 2362082 RYAN WERN WEI TEO FO SFP KUL SIGNING OFF',
    'MH758 2100284 CHENG SOON LEE LS OP KUL SIGNING ON',
    'MH1433 2100284 CHENG SOON LEE LS OP KUL SIGNING OFF',
    'MH758 2105034 SHARIFAH SHAHRIN BINTI FS OP KUL SIGNING ON',
    'MH759 2105034 SHARIFAH SHAHRIN BINTI FS OP KUL SIGNING OFF',
    'MH758 2353252 NOOR SYAFIQAH DIANA FS OP KUL SIGNING ON',
    'MH1433 2353252 NOOR SYAFIQAH DIANA FS OP KUL SIGNING OFF',
    'MH758 2362593 NUR AMIRAH BALQIS BINTI SAMIT FS OP KUL SIGNING ON',
    'MH1433 2362593 NUR AMIRAH BALQIS BINTI SAMIT FS OP KUL SIGNING OFF',
    'MH758 2363087 TJUT IZYAN ZALIKHA BINTI ZULPIKRI FS OP KUL SIGNING ON',
    'MH1433 2363087 TJUT IZYAN ZALIKHA BINTI ZULPIKRI FS OP KUL SIGNING OFF',
    'MH758 2363193 NATASHA ELINA BINTI TAJUDIN FS OP KUL SIGNING ON',
    'MH759 2363193 NATASHA ELINA BINTI TAJUDIN FS OP KUL SIGNING OFF',
    'Report generated by SHAFIQ FAKHRI BIN OTHMAN at 25-Nov-2026 11:33:03 Powered by iFlightNEO, IBS'
  ].join('\n');

  global.CrewReportParser = {
    B737_CABIN_POSITIONS,
    SAMPLE_CREW_REPORT,
    isCrewTripReport,
    parseCrewTripReport,
    resolveIcaoFromIata,
    resolveIataFromIcao,
    deriveOffsetMinutes,
    utcToLocalHHMM,
    formatOffsetLabel
  };
})(window);
