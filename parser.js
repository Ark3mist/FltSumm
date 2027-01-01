/**
 * FltSumm — Operational Flight Plan (OFP) Parser
 * Isolated module supporting LIDO, Jeppesen, Sabre, and ICAO ATS Flight Plan formats.
 *
 * Easily customize regex rules in `OFP_PATTERNS` below to match airline-specific OFP layouts.
 */
(function (global) {
  'use strict';

  const MONTHS = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12'
  };

  /**
   * Non-airport 4-letter aviation keywords to ignore when scanning bare ICAO route pairs.
   */
  const ICAO_STOPWORDS = new Set([
    'DATE', 'TIME', 'FUEL', 'TRIP', 'RAMP', 'TAXI', 'BURN', 'CONT', 'ALTN',
    'FINL', 'RESV', 'XTRA', 'TANK', 'PLAN', 'FROM', 'DEST', 'ORIG', 'ROUT',
    'FLGT', 'TYPE', 'REGN', 'TAIL', 'COST', 'INDX', 'WIND', 'TEMP', 'ISA0',
    'MACH', 'CI00', 'ZERO', 'MASS', 'LOAD', 'PAXX', 'CREW', 'CAPT', 'PAGE',
    'LIDO', 'JEPP', 'SABR', 'ACFT', 'ETOP', 'RVSM', 'PBN1', 'NAV1', 'CODE',
    'HOLD', 'MINS', 'MAXS', 'UNIT', 'KGS0', 'LBS0', 'AUTO', 'NONE', 'NULL'
  ]);

  /**
   * Customizable Regex Dictionary for Airline OFP Formats
   */
  const OFP_PATTERNS = {
    // 1. Flight Number (e.g., MAS1436, BAW117, LH 400, FLT NO: UAL901, (FPL-MAS180-IS))
    flightNumber: [
      /\(FPL-([A-Z0-9]{2,3}\d{1,4}[A-Z]?)-[ISVG]/i,
      /\b(MAS\s?\d{1,4}[A-Z]?)\b/i,
      /\b([A-Z]{2,3}\s?\d{1,4}[A-Z]?)\s+OFP\s+\d+\b/i,
      /\bOFP\s+\d+\s+([A-Z]{2,3}\s?\d{1,4}[A-Z]?)\b/i,
      /(?:FLT\s*(?:NO|NBR|#)?|FLIGHT(?:\s*NO)?|CALLSIGN|CS)\s*[:./-]?\s*([A-Z]{2,3}\s?\d{1,4}[A-Z]?)\b/i,
      /\b([A-Z]{3}\d{1,4}[A-Z]?)\s*\/\s*\d{2}[A-Z]{3}\d{2,4}\b/i,
      // Page header "<FLT>/<DDMMMYY>/<STD>/<DEP>-<ARR>" (e.g., MH 180/27Nov26/1340/KUL-MAA)
      /\b((?:[A-Z]{2,3}|[A-Z]\d|\d[A-Z])\s?\d{1,4}[A-Z]?)\s*\/\s*\d{1,2}[A-Z]{3}\d{2,4}\s*\/\s*\d{4}\s*\/\s*[A-Z]{3,4}-[A-Z]{3,4}\b/i
    ],

    // 2. UTC Date (e.g., 2026-11-30, 30NOV26, 30 NOV 2026, DOF/261130)
    date: [
      // ICAO Item 18 DOF/YYMMDD
      {
        regex: /\bDOF\/(\d{2})(\d{2})(\d{2})\b/i,
        parse: (m) => `20${m[1]}-${m[2]}-${m[3]}`
      },
      // Page header "<FLT>/<DDMMMYY>/<STD>/<DEP>-<ARR>" (e.g., MH 180/27Nov26/1340/KUL-MAA)
      {
        regex: /\b(?:[A-Z]{2,3}|[A-Z]\d|\d[A-Z])\s?\d{1,4}[A-Z]?\s*\/\s*(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(20\d{2}|\d{2})\s*\/\s*\d{4}\s*\/\s*[A-Z]{3,4}-[A-Z]{3,4}\b/i,
        parse: (m) => {
          const day = String(m[1]).padStart(2, '0');
          const mon = MONTHS[m[2].toUpperCase()];
          const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
          return mon ? `${yr}-${mon}-${day}` : null;
        }
      },
      // Labeled ISO YYYY-MM-DD
      {
        regex: /(?:DATE|DOF|FLT\s*DATE|UTC\s*DATE)\s*[:./-]?\s*(20\d{2})[-/.](\d{2})[-/.](\d{2})\b/i,
        parse: (m) => `${m[1]}-${m[2]}-${m[3]}`
      },
      // Aviation DDMMMYYYY or DDMMMYY (e.g., 30NOV2026, 30-NOV-26, 30 NOV 26)
      {
        regex: /(?:DATE|DOF|STD|OFP|\/|\b)\s*(\d{1,2})[-\s]?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[-\s]?(20\d{2}|\d{2})\b/i,
        parse: (m) => {
          const day = String(m[1]).padStart(2, '0');
          const mon = MONTHS[m[2].toUpperCase()];
          const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
          return mon ? `${yr}-${mon}-${day}` : null;
        }
      },
      // Bare ISO YYYY-MM-DD
      {
        regex: /\b(20\d{2})-(\d{2})-(\d{2})\b/,
        parse: (m) => `${m[1]}-${m[2]}-${m[3]}`
      }
    ],

    // 3. Departure & Arrival ICAO Pair or Individual Labels
    routePair: [
      // Explicit FROM / TO or DEP / DEST
      /(?:DEP(?:ARTURE)?|ORIG(?:IN)?|FROM)\s*[:./-]?\s*([A-Z]{4})\b[\s\S]{0,80}?(?:ARR(?:IVAL)?|DEST(?:INATION)?|TO)\s*[:./-]?\s*([A-Z]{4})\b/i,
      // Route pair with separator: EGLL/KJFK, EGLL - KJFK, EGLL TO KJFK (optionally with IATA like EGLL/LHR - KJFK/JFK)
      /\b([A-Z]{4})(?:\/[A-Z]{3})?\s*(?:-|\/|TO|->|>)\s*([A-Z]{4})(?:\/[A-Z]{3})?\b/
    ],

    // DEP/DEST block with ICAO/IATA + scheduled UTC time
    // (e.g., "WMKK/KUL 0845 UTC   WMKC/KBR 0950 UTC") -> DEP, STD, ARR, STA
    stationTimePair: /\b([A-Z]{4})\s*\/\s*[A-Z]{3}\s+([01]\d|2[0-3]):?([0-5]\d)\s*(?:UTC|Z)\b[\s\S]{0,160}?\b([A-Z]{4})\s*\/\s*[A-Z]{3}\s+([01]\d|2[0-3]):?([0-5]\d)\s*(?:UTC|Z)\b/i,

    // ICAO ATS Flight Plan strip: -(DEP)(EOBT) ... -(ARR)(EET)
    fplStrip: /\(FPL-[A-Z0-9]+-[A-Z]+[\s\S]{0,160}?-\s*([A-Z]{4})(\d{4})\b[\s\S]{0,600}?-\s*([A-Z]{4})(\d{4})\b/i,

    // 4. Aircraft Registration (e.g., G-STBC, N789UA, D-AIMA, VH-OQA, REG/GSTBC, 9MMXW)
    registration: [
      /(?:A\/C\s*REG|ACFT\s*REG|REG(?:ISTRATION)?|TAIL(?:\s*NO)?|FIN\/REG)\s*[:./-]?\s*(?:\d+\s*\/\s*)?([A-Z0-9]{1,3}-[A-Z0-9]{2,5}|N[1-9]\d{0,4}[A-Z]{0,2}|JA\d{2,4}[A-Z0-9]{0,2}|HL\d{4})\b/i,
      /\bREG\/([A-Z0-9-]{4,8})\b/i,
      // Lido mBriefing top bar: "MAS786/22  9MMXW  MAS786  WMKK (01:10) - VTSP (02:50)"
      /\b[A-Z]{3}\s?\d{1,4}[A-Z]?\/\d{1,2}[^\S\n|]*\|?[^\S\n]*([A-Z0-9]{5,6})[^\S\n|]*\|?[^\S\n]*[A-Z]{3}\s?\d{1,4}\b/,
      // Unlabeled reg on the header line before "DEP:" (e.g., "9MMLR   DEP:   DEST:", tolerating OCR box border "|")
      /^[^\S\n]*[|[\]()]*[^\S\n]*([A-Z0-9]{4,6})[^\S\n]+DEP\s*:/m,
      // Same, with screenshot OCR noise before it (e.g., iPad sidebar "General 9MMXO   DEP:")
      /\b([0-9I1LGQSB][A-Z][A-Z]{3,4})[^\S\n]+DEP\s*:/,
      // Column-flow copy: callsign line, reg line, ICAO type line (e.g., "MAS 180\n9MMLR\nB738")
      /^[^\S\n]*[A-Z]{3}[^\S\n]?\d{1,4}[A-Z]?[^\S\n]*\n[^\S\n]*[|[\]()]*[^\S\n]*([A-Z0-9]{4,6})[^\S\n]*\n[^\S\n]*[A-Z]\d{2,3}[A-Z0-9]?[^\S\n]*$/m,
      /\b([A-Z]{1,2}-[A-Z]{3,5}|N[1-9]\d{2,4}[A-Z]{1,2})\b/
    ],

    // 5. Scheduled Off-Chocks (STD / SCHED OUT / EOBT)
    std: [
      /(?:STD|SCHED(?:ULED)?\s*(?:OUT|DEP|OFF[\s-]*CHOCKS|OFF[\s-]*BLOCK)|EOBT|OUT\s*\(SCHED\)|ETD)\s*[:./-]?\s*([01]\d|2[0-3]):?([0-5]\d)\s*(?:Z|UTC)?\b/i,
      /\b([A-Z]{4})\s+STD\s*[:./-]?\s*([01]\d|2[0-3]):?([0-5]\d)\s*(?:Z|UTC)?\b/i
    ],

    // 6. Scheduled On-Chocks (STA / SCHED IN / ETA)
    sta: [
      /(?:STA|SCHED(?:ULED)?\s*(?:IN|ARR|ON[\s-]*CHOCKS|ON[\s-]*BLOCK)|IN\s*\(SCHED\)|ETA)\s*[:./-]?\s*([01]\d|2[0-3]):?([0-5]\d)\s*(?:Z|UTC)?\b/i,
      /\b([A-Z]{4})\s+STA\s*[:./-]?\s*([01]\d|2[0-3]):?([0-5]\d)\s*(?:Z|UTC)?\b/i
    ],

    // 6b. Planned Flight Time (airborne duration) from OFP header
    plannedFlightTime: [
      // Column header pair "BLK TIME   FLT TIME" with values on the next line -> take the FLT value
      /BLK\s*TIME\s+FLT\s*TIME\s+\d{1,2}:\d{2}\s*(?:HRS?)?\s+(\d{1,2}):(\d{2})\b/i,
      // Labeled (e.g., "FLT TIME 3:15 HRS", "FLIGHT TIME: 07:22", "ETE: 10:02", "AIR TIME 0315")
      /\b(?:FLT\s*TIME|FLIGHT\s*TIME|AIR\s*TIME|ETE)\s*[:./-]?\s*(\d{1,2}):?(\d{2})\b/i
    ],

    // 6c. Planned Block Time (chocks-to-chocks duration) from OFP header
    plannedBlockTime: [
      // Column header pair "BLK TIME   FLT TIME" with values on the next line -> take the BLK value
      /BLK\s*TIME\s+FLT\s*TIME\s+(\d{1,2}):(\d{2})\b/i,
      // Labeled (e.g., "BLK TIME 3:47 HRS", "BLOCK TIME: 03:47")
      /\b(?:BLK|BLOCK)\s*TIME\s*[:./-]?\s*(\d{1,2}):?(\d{2})\b/i
    ],

    // 9b. Planned Taxi Fuel (e.g., "TAXI KUL 394 00:25", "TAXI FUEL 2,500 LBS", "TAXI 1500")
    plannedTaxiFuel: [
      /\bTAXI(?:[^\S\n]*FUEL)?[^\S\n]*[:./-]?[^\S\n]*(?:[A-Z]{3,4}[^\S\n]+)?(\d{1,3}(?:,\d{3})+|\d{2,6})\b/i,
      /\bTAXI(?:\s*FUEL)?\s*[:./-]?\s*(?:[A-Z]{3,4}\s+)?(\d{1,3}(?:,\d{3})+|\d{2,6})\b/i
    ],

    // 10. Pilot in Command name (e.g., "PIC: FARUQ HASYIM BIN NOR", "CAPTAIN: J SMITH")
    picName: [
      /^[^\S\n]*(?:PIC|CAPT(?:AIN)?|COMMANDER|CMDR)(?:[^\S\n]+NAME)?[^\S\n]*:[^\S\n]*([A-Z][A-Z'.\-]*(?:[^\S\n]+[A-Z][A-Z'.\-]*){0,6})[^\S\n]*$/m
    ],

    // 7. Fuel Unit Detection (KG vs LBS)
    fuelUnit: [
      { regex: /\b(?:WEIGHTS?\s+IN\s+(?:LBS?|POUNDS)|FUEL\s+IN\s+(?:LBS?|POUNDS)|UNITS?\s*[:=-]?\s*LBS?)\b/i, unit: 'lbs' },
      { regex: /\b(?:WEIGHTS?\s+IN\s+(?:KGS?|KILOS?|KILOGRAMS?)|FUEL\s+IN\s+(?:KGS?|KILOS?)|UNITS?\s*[:=-]?\s*KGS?)\b/i, unit: 'kg' },
      { regex: /(?:BLOCK|RAMP|TRIP)\s*(?:FUEL)?[\s:./-]*\d[\d,]*\s*(LBS?|LB)\b/i, unit: 'lbs' },
      { regex: /(?:BLOCK|RAMP|TRIP)\s*(?:FUEL)?[\s:./-]*\d[\d,]*\s*(KGS?|KG)\b/i, unit: 'kg' }
    ],

    // 8. Planned Block / Ramp / Gate Fuel (supports both FUEL-TIME and TIME-FUEL column orders)
    plannedBlockFuel: [
      /(?:PLN\s*BLK|PLANNED\s*BLOCK|MIN\s*BLOCK|BLOCK\s*FUEL|RAMP\s*FUEL|GATE\s*FUEL|TOTAL\s*BLOCK)\s*(?:FUEL)?\s*[:./-]?\s*(?:[A-Z]{3,4}\s+)?(?:\d{2}:\d{2}\s+)?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:[^\S\n]+(\d{1,3}(?:,\d{3})+|\d{3,6}))?\b/i,
      /^[^\S\n]*(?:BLOCK|RAMP|GATE)[^\S\n]+(?:[A-Z]{3,4}[^\S\n]+)?(?:\d{2}:\d{2}[^\S\n]+)?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:[^\S\n]+(\d{1,3}(?:,\d{3})+|\d{3,6}))?\b/im
    ],

    // 8b. Minimum Sector Fuel (e.g., "MINIMUM SECTOR FUEL 4300 01:57", "MIN SECTOR FUEL: 4,300 KG")
    plannedSectorFuel: [
      /(?:MIN(?:IMUM)?\.?\s*SECT(?:OR)?|MIN\.?\s*SEC(?:T|TOR)?|SECTOR)\s*(?:FUEL)?\s*[:./-]?\s*(?:[A-Z]{3,4}\s+)?(?:\d{2}:\d{2}\s+)?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:[^\S\n]+(\d{1,3}(?:,\d{3})+|\d{3,6}))?\b/i
    ],

    // 9. Planned Trip / Enroute Burn Fuel (supports both FUEL-TIME and TIME-FUEL column orders)
    plannedTripFuel: [
      /(?:PLN\s*TRIP|PLANNED\s*TRIP|TRIP\s*FUEL|ENROUTE\s*BURN|FLT\s*BURN|BURN\s*\/\s*TRIP|DEST\s*BURN)\s*(?:FUEL)?\s*[:./-]?\s*(?:[A-Z]{3,4}\s+)?(?:\d{2}:\d{2}\s+)?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:[^\S\n]+(\d{1,3}(?:,\d{3})+|\d{3,6}))?\b/i,
      /^[^\S\n]*(?:TRIP|BURN)[^\S\n]+(?:[A-Z]{3,4}[^\S\n]+)?(?:\d{2}:\d{2}[^\S\n]+)?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:[^\S\n]+(\d{1,3}(?:,\d{3})+|\d{3,6}))?\b/im
    ]
  };

  /**
   * Built-in sample OFPs (LIDO, Jeppesen, Sabre) for testing & demonstration.
   */
  const SAMPLE_OFPS = {
    lido: [
      'LIDO/FMS OPERATIONAL FLIGHT PLAN',
      '--------------------------------------------------------------------',
      'FLT NO: BAW117        DATE: 30NOV2026       A/C REG: G-STBC (B77W)',
      'DEP: EGLL             ARR:  KJFK            COST INDEX: 80',
      'STD: 14:20Z           STA:  22:05Z          DIST: 3042 NM',
      '--------------------------------------------------------------------',
      'WEIGHTS IN KGS',
      'FUELCALC              TIME     FUEL',
      'TRIP                  0722     52400',
      'CONT 5%               0022      2620',
      'ALTN KEWR             0028      3100',
      'FINRES                0030      2980',
      'EXTRA                 0015      1600',
      'TAXI                            1500',
      '------------------------------------',
      'BLOCK FUEL                     64200',
      '',
      'ATS FLIGHT PLAN:',
      '(FPL-BAW117-IS-B77W/H-SDE1E2E3FGHIJ2J3J4J5M1RWXY/LB1D1',
      '-EGLL1420-N0486F340 CPT UL9 KENET UN14 BAKUR DCT 54N020W',
      '-KJFK0722 KEWR',
      '-PBN/A1B1C1D1L1O1S2 DOF/261130 REG/GSTBC SEL/FJKM)'
    ].join('\n'),

    jeppesen: [
      'JEPPESEN JETPLAN OPERATIONAL FLIGHT PLAN',
      'COMPUTED 1110Z FOR FLT: UAL901   30-NOV-2026',
      'ORIGIN: KSFO   DESTINATION: EGLL   TAIL: N27958   EQP: B789',
      'SCHED OUT: 1935Z   SCHED IN: 0555Z   ETE: 10:02',
      'ALL WEIGHTS IN LBS',
      '-------------------------------------------------------------',
      'PLN TRIP FUEL       118,400 LBS    10:02',
      'RESERVE / CONT        6,200 LBS    00:32',
      'ALTN (EGKK)           7,800 LBS    00:38',
      'HOLD / FINRES         5,600 LBS    00:30',
      'TAXI FUEL             2,500 LBS',
      'RAMP FUEL           140,500 LBS',
      '-------------------------------------------------------------',
      '(FPL-UAL901-IS-B789/H-KSFO1935-N0492F350-EGLL1002 EGKK-DOF/261130 REG/N27958)'
    ].join('\n'),

    sabre: [
      'SABRE FLIGHT PLAN MANAGER - DISPATCH RELEASE',
      'DAL412 / 30NOV26   KJFK - EHAM   REG: N832MH   A330-300',
      'ETD 2250 UTC   ETA 0615 UTC   UNITS: KG',
      '--------------------------------------------------------',
      'ENROUTE BURN    38200 KG   07:02',
      'CONTINGENCY      1910 KG   00:21',
      'ALTERNATE EBRU   2450 KG   00:29',
      'FINAL RESERVE    2340 KG   00:30',
      'TAXI              900 KG',
      'GATE FUEL       45800 KG',
      '--------------------------------------------------------',
      '(FPL-DAL412-IS-A333/H-KJFK2250-N0474F370-EHAM0702 EBRU-DOF/261130 REG/N832MH)'
    ].join('\n')
  };

  function isValidDateISO(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const [y, m, d] = iso.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function isLikelyIcao(code) {
    if (!code || !/^[A-Z]{4}$/.test(code)) return false;
    return !ICAO_STOPWORDS.has(code);
  }

  /**
   * Two-character ICAO nationality prefixes commonly printed without a hyphen
   * (e.g., 9MMLR -> 9M-MLR). Only applied to unhyphenated 5-6 char registrations.
   */
  const REG_PREFIXES_2 = new Set([
    '9M', '9V', '9H', '9K', '9N', '9G', '9Y', 'VT', 'VH', 'VN', 'VP', 'VQ', 'PK', 'HS', 'RP',
    'XY', 'XU', 'JY', 'HZ', 'A6', 'A7', 'A9', 'A4', 'AP', 'EP', 'EI', 'EC', 'CS', 'OE', 'OO',
    'OY', 'OH', 'OK', 'OM', 'PH', 'SE', 'SP', 'SX', 'TC', 'HA', 'HB', 'LN', 'LX', 'LY', 'YL',
    'ES', 'YR', 'LZ', 'UR', 'RA', 'ZS', 'ET', 'SU', 'CN', '5Y', '5N', '4R', '4X', '4K', 'S2',
    'ZK', 'CC', 'LV', 'PR', 'PP', 'PT', 'XA', 'HK', 'OB', 'YV', 'TF', 'UK', 'EX', 'EK', 'UP'
  ]);

  function normalizeRegistration(reg, opts) {
    const r = String(reg || '').toUpperCase().trim().replace(/^[|[\]()]+|[|[\]()]+$/g, '');
    if (!r) return '';
    // On Malaysia Airlines OFPs (MH/MAS), OCR sometimes reads leading '9' as '0' or 'O' (e.g. 0MMXW, OMMXW -> 9M-MXW)
    if (opts && opts.isMalaysia) {
      const zeroO = r.match(/^[0O]M-?([A-Z]{3})$/);
      if (zeroO) return `9M-${zeroO[1]}`;
    }
    // Standard unhyphenated 5-6 char registration with known 2-char ICAO prefix (e.g. 9MMXW -> 9M-MXW)
    if (/^[A-Z0-9]{5,6}$/.test(r) && REG_PREFIXES_2.has(r.slice(0, 2)) && /^[A-Z]{3,4}$/.test(r.slice(2))) {
      return `${r.slice(0, 2)}-${r.slice(2)}`;
    }
    // OCR box-border vertical bar merged as I/1/L before a valid 2-char prefix reg (e.g. I9MMXW -> 9M-MXW)
    const borderMerged = r.match(/^[I1L]([A-Z0-9]{2})([A-Z]{3})$/);
    if (borderMerged && REG_PREFIXES_2.has(borderMerged[1])) {
      return `${borderMerged[1]}-${borderMerged[2]}`;
    }
    // OCR digit-'9' confusions on 9M registrations (IM, 1M, LM, GM, QM, SM, BM, 0M are not valid ICAO 2-char prefixes)
    const nineM = r.match(/^[I1LGQSB0]M-?([A-Z]{3})$/);
    if (nineM) {
      return `9M-${nineM[1]}`;
    }
    return r;
  }

  function addMinutesHHMM(hhmm, deltaMinutes) {
    const [h, m] = hhmm.split(':').map(Number);
    const total = ((h * 60 + m + deltaMinutes) % 1440 + 1440) % 1440;
    const nh = String(Math.floor(total / 60)).padStart(2, '0');
    const nm = String(total % 60).padStart(2, '0');
    return `${nh}:${nm}`;
  }

  /**
   * Parse raw OFP text and return structured fields plus extraction metadata.
   * @param {string} rawText
   * @returns {object}
   */
  /**
   * Planned route distance from an OFP, in NM. Prefers ground / great-circle / planned distance,
   * then a plain DIST/DISTANCE label, then air distance. Values given in KM are converted to NM.
   */
  function parseOfpDistanceNm(text) {
    const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d{2,5})';
    const UNIT = '[^\\S\\n]*(NM|KM|N\\.?M\\.?)?';
    const SEP = '[^\\S\\n]*[:=./-]?[^\\S\\n]*';
    const rules = [
      new RegExp('\\b(?:GND|GROUND|G\\/C|GC|GCD|GREAT[^\\S\\n]*CIRCLE|PLN|PLANNED|ROUTE|RTE|TRIP|FPL|TOTAL)[^\\S\\n]*DIST(?:ANCE)?\\b' + SEP + NUM + UNIT, 'i'),
      new RegExp('\\b(?:GDIST?|GDIS|GNDDIST|GCDIST)\\b' + SEP + NUM + UNIT, 'i'),
      new RegExp('(?:^|[^A-Z])DIST(?:ANCE)?\\b' + SEP + NUM + UNIT, 'i'),
      new RegExp('\\b(?:AIR[^\\S\\n]*DIST(?:ANCE)?|ADIST?|AIRD)\\b' + SEP + NUM + UNIT, 'i')
    ];
    for (const re of rules) {
      const m = text.match(re);
      if (!m) continue;
      const n = parseInt(m[1].replace(/,/g, ''), 10);
      if (!Number.isFinite(n) || n < 20 || n > 12000) continue;
      const isKm = m[2] && /^KM$/i.test(m[2]);
      return String(isKm ? Math.round(n / 1.852) : n);
    }
    return null;
  }

  function parseOFPText(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    const extracted = {
      date: null,
      flightNumber: null,
      depIcao: null,
      arrIcao: null,
      registration: null,
      std: null,
      sta: null,
      plannedFlightTime: null,
      plannedBlockTime: null,
      plannedBlockFuel: null,
      plannedSectorFuel: null,
      plannedTripFuel: null,
      plannedTaxiFuel: null,
      picName: null,
      fuelUnit: null,
      plannedDistanceNm: null
    };

    if (!text.trim()) {
      return {
        extracted,
        autoFilledFields: [],
        missingFields: ['date', 'flightNumber', 'depIcao', 'arrIcao', 'registration', 'std', 'sta', 'plannedFlightTime', 'plannedBlockTime', 'plannedBlockFuel', 'plannedTripFuel', 'plannedTaxiFuel', 'picName']
      };
    }

    // 1. Flight Number (standardize Malaysia Airlines ICAO MAS -> IATA MH, same as the crew trip report)
    for (const pattern of OFP_PATTERNS.flightNumber) {
      const m = text.match(pattern);
      if (m && m[1]) {
        extracted.flightNumber = m[1].replace(/\s+/g, '').toUpperCase().replace(/^MAS(?=\d)/, 'MH');
        break;
      }
    }

    // 2. Date (UTC)
    for (const rule of OFP_PATTERNS.date) {
      const m = text.match(rule.regex);
      if (m) {
        const candidate = rule.parse(m);
        if (candidate && isValidDateISO(candidate)) {
          extracted.date = candidate;
          break;
        }
      }
    }

    // 3. Route (DEP / ARR) - check ICAO ATS FPL strip and explicit route patterns
    const fplMatch = text.match(OFP_PATTERNS.fplStrip);
    const stnMatch = text.match(OFP_PATTERNS.stationTimePair);
    if (stnMatch && isLikelyIcao(stnMatch[1]) && isLikelyIcao(stnMatch[4]) && stnMatch[1] !== stnMatch[4]) {
      extracted.depIcao = stnMatch[1].toUpperCase();
      extracted.arrIcao = stnMatch[4].toUpperCase();
    }
    for (const pattern of OFP_PATTERNS.routePair) {
      if (extracted.depIcao && extracted.arrIcao) break;
      const m = text.match(pattern);
      if (m && m[1] && m[2]) {
        const dep = m[1].toUpperCase();
        const arr = m[2].toUpperCase();
        if (isLikelyIcao(dep) && isLikelyIcao(arr) && dep !== arr) {
          extracted.depIcao = dep;
          extracted.arrIcao = arr;
          break;
        }
      }
    }
    if ((!extracted.depIcao || !extracted.arrIcao) && fplMatch) {
      const dep = fplMatch[1].toUpperCase();
      const arr = fplMatch[3].toUpperCase();
      if (isLikelyIcao(dep) && isLikelyIcao(arr)) {
        extracted.depIcao = extracted.depIcao || dep;
        extracted.arrIcao = extracted.arrIcao || arr;
      }
    }

    // 4. Aircraft Registration
    const isMalaysiaFlight = /^(?:MH|MAS)\d/i.test(extracted.flightNumber || '');
    const isRecognizedReg = (r) =>
      /^[A-Z0-9]{1,3}-[A-Z0-9]{2,5}$/.test(r) ||
      /^N[1-9]\d{0,4}[A-Z]{0,2}$/.test(r) ||
      /^JA\d{2,4}[A-Z0-9]{0,2}$/.test(r) ||
      /^HL\d{4}$/.test(r);
    let fallbackReg = '';
    for (const pattern of OFP_PATTERNS.registration) {
      const m = text.match(pattern);
      if (m && m[1]) {
        const reg = normalizeRegistration(m[1], { isMalaysia: isMalaysiaFlight });
        // Avoid accidentally matching flight numbers, airports or airport pairs
        if (
          /[A-Z]/.test(reg) &&
          reg !== extracted.flightNumber &&
          reg !== String(extracted.flightNumber || '').replace(/^MH(?=\d)/, 'MAS') &&
          reg !== extracted.depIcao &&
          reg !== extracted.arrIcao &&
          reg !== `${extracted.depIcao}-${extracted.arrIcao}`
        ) {
          if (isRecognizedReg(reg)) {
            extracted.registration = reg;
            break;
          }
          if (!fallbackReg) fallbackReg = reg;
        }
      }
    }
    if (!extracted.registration && fallbackReg) {
      extracted.registration = fallbackReg;
    }

    // 5. STD (Scheduled Off-Chocks)
    for (const pattern of OFP_PATTERNS.std) {
      const m = text.match(pattern);
      if (m) {
        const hh = m.length === 4 ? m[2] : m[1];
        const mm = m.length === 4 ? m[3] : m[2];
        extracted.std = `${hh}:${mm}`;
        break;
      }
    }
    if (!extracted.std && stnMatch && stnMatch[1].toUpperCase() === extracted.depIcao) {
      extracted.std = `${stnMatch[2]}:${stnMatch[3]}`;
    }
    if (!extracted.std && fplMatch && fplMatch[2]) {
      const hh = fplMatch[2].slice(0, 2);
      const mm = fplMatch[2].slice(2, 4);
      if (Number(hh) < 24 && Number(mm) < 60) {
        extracted.std = `${hh}:${mm}`;
      }
    }

    // 6. STA (Scheduled On-Chocks)
    for (const pattern of OFP_PATTERNS.sta) {
      const m = text.match(pattern);
      if (m) {
        const hh = m.length === 4 ? m[2] : m[1];
        const mm = m.length === 4 ? m[3] : m[2];
        extracted.sta = `${hh}:${mm}`;
        break;
      }
    }
    if (!extracted.sta && stnMatch && stnMatch[4].toUpperCase() === extracted.arrIcao) {
      extracted.sta = `${stnMatch[5]}:${stnMatch[6]}`;
    }
    // Fallback: if FPL strip gives EOBT + EET and STA wasn't explicitly printed, estimate STA = STD + EET + 15m taxi
    if (!extracted.sta && extracted.std && fplMatch && fplMatch[4]) {
      const eetH = Number(fplMatch[4].slice(0, 2));
      const eetM = Number(fplMatch[4].slice(2, 4));
      if (eetH < 24 && eetM < 60) {
        extracted.sta = addMinutesHHMM(extracted.std, eetH * 60 + eetM + 15);
      }
    }

    // 6b. Planned Flight Time (duration HH:MM)
    for (const pattern of OFP_PATTERNS.plannedFlightTime) {
      const m = text.match(pattern);
      if (m && Number(m[1]) < 24 && Number(m[2]) < 60) {
        extracted.plannedFlightTime = `${String(m[1]).padStart(2, '0')}:${m[2]}`;
        break;
      }
    }

    // 6c. Planned Block Time = Dest Time − Dep Time (with 00:00Z midnight rollover; ignore printed OFP BLK TIME)
    if (extracted.std && extracted.sta) {
      const [dh, dm] = extracted.std.split(':').map(Number);
      const [ah, am] = extracted.sta.split(':').map(Number);
      if ([dh, dm, ah, am].every(Number.isFinite)) {
        let diffMins = (ah * 60 + am) - (dh * 60 + dm);
        if (diffMins <= 0) diffMins += 1440;
        if (diffMins > 0 && diffMins < 1440) {
          extracted.plannedBlockTime = `${String(Math.floor(diffMins / 60)).padStart(2, '0')}:${String(diffMins % 60).padStart(2, '0')}`;
        }
      }
    }

    // Fallback: ICAO FPL total EET (e.g., "-KJFK0722")
    if (!extracted.plannedFlightTime && fplMatch && fplMatch[4]) {
      const eetH = Number(fplMatch[4].slice(0, 2));
      const eetM = Number(fplMatch[4].slice(2, 4));
      if (eetH < 24 && eetM < 60) {
        extracted.plannedFlightTime = `${fplMatch[4].slice(0, 2)}:${fplMatch[4].slice(2, 4)}`;
      }
    }

    // 7. Fuel Unit
    for (const rule of OFP_PATTERNS.fuelUnit) {
      if (rule.regex.test(text)) {
        extracted.fuelUnit = rule.unit;
        break;
      }
    }
    // Fallback: majority vote on any number suffixed with a unit (e.g., "-0215KG")
    if (!extracted.fuelUnit) {
      const kgHits = (text.match(/\d\s?KGS?\b/gi) || []).length;
      const lbHits = (text.match(/\d\s?LBS?\b/gi) || []).length;
      if (kgHits > lbHits) extracted.fuelUnit = 'kg';
      else if (lbHits > kgHits) extracted.fuelUnit = 'lbs';
    }

    const pickFuelFromMatch = (m) => {
      if (!m || !m[1]) return null;
      const n1 = parseInt(m[1].replace(/,/g, ''), 10);
      const n2 = m[2] ? parseInt(m[2].replace(/,/g, ''), 10) : 0;
      const best = Math.max(Number.isFinite(n1) ? n1 : 0, Number.isFinite(n2) ? n2 : 0);
      return best > 0 ? String(best) : null;
    };

    // 8. Planned Block Fuel
    for (const pattern of OFP_PATTERNS.plannedBlockFuel) {
      const val = pickFuelFromMatch(text.match(pattern));
      if (val) {
        extracted.plannedBlockFuel = val;
        break;
      }
    }

    // 8b. Minimum Sector Fuel
    for (const pattern of OFP_PATTERNS.plannedSectorFuel) {
      const val = pickFuelFromMatch(text.match(pattern));
      if (val) {
        extracted.plannedSectorFuel = val;
        break;
      }
    }

    // 9. Planned Trip Fuel
    for (const pattern of OFP_PATTERNS.plannedTripFuel) {
      const val = pickFuelFromMatch(text.match(pattern));
      if (val) {
        extracted.plannedTripFuel = val;
        break;
      }
    }

    // 9b. Planned Taxi Fuel
    for (const pattern of OFP_PATTERNS.plannedTaxiFuel) {
      const m = text.match(pattern);
      if (m && m[1]) {
        const n = parseInt(m[1].replace(/,/g, ''), 10);
        if (Number.isFinite(n) && n > 0) {
          extracted.plannedTaxiFuel = String(n);
          break;
        }
      }
    }

    // 10. PIC name
    for (const pattern of OFP_PATTERNS.picName) {
      const m = text.match(pattern);
      if (m && m[1] && m[1].trim().length >= 3) {
        extracted.picName = m[1].replace(/\s+/g, ' ').trim().toUpperCase();
        break;
      }
    }

    // 11. Planned distance (ground / great-circle preferred over air distance). Stored in NM.
    extracted.plannedDistanceNm = parseOfpDistanceNm(text);

    const trackableKeys = [
      'date',
      'flightNumber',
      'depIcao',
      'arrIcao',
      'registration',
      'std',
      'sta',
      'plannedFlightTime',
      'plannedBlockTime',
      'plannedBlockFuel',
      'plannedTripFuel',
      'plannedTaxiFuel',
      'picName'
    ];

    const autoFilledFields = trackableKeys.filter((k) => Boolean(extracted[k]));
    if (extracted.plannedSectorFuel) autoFilledFields.push('plannedSectorFuel');
    const missingFields = trackableKeys.filter((k) => !extracted[k]);

    return {
      extracted,
      autoFilledFields,
      missingFields
    };
  }

  /**
   * Extract raw text from an uploaded PDF file using client-side pdf.js.
   * Gracefully rejects with an actionable message if pdf.js is unavailable offline.
   * @param {File} file
   * @returns {Promise<string>}
   */
  /** Heavy CDN libraries, loaded only when first needed (saves ~0.7 MB of script parsing at app start). */
  const LIB_URLS = {
    pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    tesseract: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
  };
  const LIB_READY = {
    pdfjs: () => Boolean(global.pdfjsLib),
    jspdf: () => Boolean(global.jspdf && global.jspdf.jsPDF),
    tesseract: () => Boolean(global.Tesseract && typeof global.Tesseract.recognize === 'function')
  };
  const libPromises = {};

  function loadLib(name) {
    if (LIB_READY[name] && LIB_READY[name]()) return Promise.resolve(true);
    if (libPromises[name]) return libPromises[name];
    libPromises[name] = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = LIB_URLS[name];
      s.async = true;
      s.onload = () => resolve(LIB_READY[name]());
      s.onerror = () => {
        delete libPromises[name]; // allow a retry later (e.g. back online)
        s.remove();
        resolve(false);
      };
      document.head.appendChild(s);
    });
    return libPromises[name];
  }

  async function extractTextFromPDF(file) {
    return (await extractPackageFromPDF(file)).text;
  }

  /**
   * One page as monospaced lines (LIDO packages are set in Courier): items on one baseline become one
   * line, and the x position sets the column, so side-by-side tables keep their gaps.
   */
  function buildMonoPageText(items) {
    const rows = [];
    const widths = [];
    for (const it of items) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      if (it.width > 0 && it.str.length > 3) widths.push(it.width / it.str.length);
      const y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      if (!row) {
        row = { y, cells: [] };
        rows.push(row);
      }
      row.cells.push({ x: it.transform[4], w: it.width, str: it.str });
    }
    if (!rows.length) return '';
    widths.sort((p, q) => p - q);
    const cw = widths.length ? widths[Math.floor(widths.length / 2)] : 6;
    return rows
      .sort((p, q) => q.y - p.y)
      .map((r) => {
        let line = '';
        r.cells.sort((p, q) => p.x - q.x).forEach((c) => {
          const col = Math.max(0, Math.round((c.x - 30) / cw));
          const gap = r.end === undefined ? Infinity : Math.round((c.x - r.end) / cw);
          // Close to the last piece: count the real gap, so column rounding cannot add a space
          if (gap <= 2) line += ' '.repeat(Math.max(0, gap));
          else line = line.length < col ? line.padEnd(col, ' ') : `${line}  `;
          line += c.str;
          r.end = c.x + (c.w > 0 ? c.w : c.str.length * cw);
        });
        return line.replace(/\s+$/, '');
      })
      .join('\n');
  }

  /**
   * Read a PDF. `text` is what the flight-data, crew report and roster parsers use (first 12 pages).
   * For a full flight package (OFP + weather + NOTAM), `briefing` also holds every page as
   * monospaced lines, `pageCount` the number of pages and `imagePages` the pages with no text (charts).
   * @param {File} file
   * @param {(done:number,total:number)=>void} [onProgress]
   */
  async function extractPackageFromPDF(file, onProgress) {
    await loadLib('pdfjs');
    const pdfjsLib = global.pdfjsLib;
    if (!pdfjsLib) {
      throw new Error(
        'PDF parser library (pdf.js) is unavailable offline. Please paste raw OFP text or enter flight details manually.'
      );
    }

    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    const arrayBuffer = await file.arrayBuffer();
    let pdfDoc;
    try {
      pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    } catch (workerErr) {
      // Fallback if Web Worker script could not be fetched while offline
      pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer, disableWorker: true }).promise;
    }

    // Scan up to first 12 pages of the OFP (summary & ATS strip are always near the front)
    const maxPages = Math.min(pdfDoc.numPages, 12);
    const pageTexts = [];
    const layoutTexts = [];
    const monoTexts = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const content = await page.getTextContent();
      try {
        layoutTexts.push(buildLayoutPageText(content.items, page.getViewport({ scale: 1 }), pdfjsLib));
      } catch (layoutErr) {
        layoutTexts.push('');
      }
      monoTexts.push(buildMonoPageText(content.items));
      let lastY = null;
      let pageStr = '';

      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          pageStr += '\n';
        } else if (pageStr && !pageStr.endsWith('\n') && !pageStr.endsWith(' ')) {
          pageStr += ' ';
        }
        pageStr += item.str;
        lastY = y;
      }
      pageTexts.push(pageStr);
    }

    const streamText = pageTexts.join('\n\n');
    const layoutText = layoutTexts.join('\n\n');

    // iFlightNEO Crew Trip Report PDFs (HTML-to-PDF, often rotated landscape, Inbound/Outbound
    // tables side by side, wrapped multi-line names) come out of the raw content stream in
    // scrambled column order. Use the visual-row reconstruction for them; keep the legacy
    // stream text for OFPs so OFP parsing behaviour is unchanged.
    const crew = global.CrewReportParser;
    if (crew && layoutText.trim() && (crew.isCrewTripReport(streamText) || crew.isCrewTripReport(layoutText))) {
      const score = (txt) => {
        try {
          const r = crew.parseCrewTripReport(txt);
          return (r.totalSectors || 0) * 100 + ((r.roster && r.roster.length) || 0);
        } catch (e) {
          return -1;
        }
      };
      return { text: score(layoutText) >= score(streamText) ? layoutText : streamText, briefing: '', pageCount: pdfDoc.numPages, imagePages: [] };
    }

    const pkg = { text: streamText, briefing: '', pageCount: pdfDoc.numPages, imagePages: [] };
    const engine = global.BriefingEngine;
    if (!engine || !engine.looksLikeOfp(monoTexts.join('\n'))) return pkg;

    for (let pageNum = maxPages + 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      monoTexts.push(buildMonoPageText((await page.getTextContent()).items));
      page.cleanup();
      if (onProgress && pageNum % 5 === 0) onProgress(pageNum, pdfDoc.numPages);
    }
    // A chart page carries at most its "Page n of N" footer
    monoTexts.forEach((t, i) => {
      if (t.replace(/Page\s+\d+\s+of\s+\d+/i, '').trim().length < 20) pkg.imagePages.push(i + 1);
    });
    pkg.briefing = monoTexts.join('\f');
    return pkg;
  }

  /**
   * Rebuild a PDF page's text in visual reading order (top-to-bottom rows, left-to-right cells),
   * honouring page rotation. Designed for table reports:
   *  - Row centres are y-positions shared by >= 3 text items (real table rows); single wrapped
   *    name lines (above/below the row centre) are snapped to the nearest row centre.
   *  - Cells stacked in the same column (wrapped names) are joined top-to-bottom.
   *  - Side-by-side blocks (e.g. "Inbound" | "Outbound") are emitted one after the other.
   */
  function buildLayoutPageText(items, viewport, pdfjsLib) {
    const toDisplay = (t) =>
      pdfjsLib && pdfjsLib.Util && viewport && viewport.transform
        ? pdfjsLib.Util.transform(viewport.transform, t)
        : t;

    const cells = [];
    for (const it of items) {
      const str = (it.str || '').replace(/\s+/g, ' ').trim();
      if (!str || !it.transform) continue;
      const m = toDisplay(it.transform);
      const h = Math.hypot(m[2], m[3]) || it.height || 10;
      // Display coords: origin top-left, y grows downward; m[5] is the text baseline.
      cells.push({ str, x: m[4], y: m[5] - h / 2, h });
    }
    if (!cells.length) return '';

    // Detect side-by-side section headers (Inbound | Outbound) and split the area below them.
    const inb = cells.find((c) => /^Inbound$/i.test(c.str));
    const outb = cells.find((c) => /^Outbound$/i.test(c.str));
    let blocks;
    if (inb && outb && Math.abs(inb.y - outb.y) < Math.max(inb.h, outb.h) && outb.x > inb.x + 50) {
      const splitY = Math.min(inb.y, outb.y) - inb.h / 2;
      const splitX = outb.x - 5;
      const above = cells.filter((c) => c.y < splitY);
      const headerRow = cells.filter((c) => c === inb || c === outb);
      const below = cells.filter((c) => c.y >= splitY && c !== inb && c !== outb);
      blocks = [
        above,
        headerRow,
        below.filter((c) => c.x < splitX),
        below.filter((c) => c.x >= splitX)
      ];
    } else {
      blocks = [cells];
    }

    const out = [];
    for (const block of blocks) {
      if (block.length) out.push(...layoutBlockLines(block));
    }
    // Page footers can land inside a side-by-side block; move them to the end so the
    // roster parser (which stops at "Report generated by") sees every crew row first.
    const isFooter = (l) => /^(Report\s+generated\s+by|Powered\s+by)\b/i.test(l);
    return out.filter((l) => !isFooter(l)).concat(out.filter(isFooter)).join('\n');
  }

  function layoutBlockLines(cells) {
    const key = (y) => Math.round(y * 2) / 2;
    const counts = new Map();
    for (const c of cells) counts.set(key(c.y), (counts.get(key(c.y)) || 0) + 1);

    const centres = [...counts.entries()].filter(([, n]) => n >= 3).map(([y]) => y).sort((a, b) => a - b);

    const rows = new Map();
    const loose = [];
    for (const c of cells) {
      let best = null;
      let bestD = Infinity;
      for (const y of centres) {
        const d = Math.abs(y - c.y);
        if (d < bestD) {
          bestD = d;
          best = y;
        }
      }
      // Snap to a row centre if within ~1.5 line heights (wrapped 3-line cells are +/- 1.2 lines).
      if (best !== null && bestD <= c.h * 1.5) {
        if (!rows.has(best)) rows.set(best, []);
        rows.get(best).push(c);
      } else {
        loose.push(c);
      }
    }

    // Loose items (titles, footers, 1-2 cell lines) grouped by plain y proximity.
    loose.sort((a, b) => a.y - b.y);
    for (const c of loose) {
      let target = null;
      for (const [y] of rows) {
        if (Math.abs(y - c.y) <= c.h * 0.6) {
          target = y;
          break;
        }
      }
      if (target === null) {
        target = c.y;
        rows.set(target, []);
      }
      rows.get(target).push(c);
    }

    const lines = [];
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const row = rows.get(y);
      // Same column (x within 3pt) -> top-to-bottom; otherwise left-to-right.
      row.sort((a, b) => (Math.abs(a.x - b.x) <= 3 ? a.y - b.y : a.x - b.x));
      lines.push(row.map((c) => c.str).join(' '));
    }
    return lines;
  }

  /**
   * Preprocess an OFP screenshot on an offscreen canvas:
   * - Automatically detects & crops to a bright white OFP paper region when surrounded
   *   by dark iPad/mBriefing UI chrome (sidebar, top/bottom bars).
   * - Upscales small screenshots and converts to crisp high-contrast grayscale for OCR.
   */
  function preprocessOFPImage(img) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    const probe = document.createElement('canvas');
    probe.width = srcW;
    probe.height = srcH;
    const pCtx = probe.getContext('2d', { willReadFrequently: true });
    pCtx.drawImage(img, 0, 0, srcW, srcH);

    // Scan a downsampled grid to find the bright white OFP paper bounding box (if present)
    const step = Math.max(2, Math.floor(Math.min(srcW, srcH) / 240));
    const data = pCtx.getImageData(0, 0, srcW, srcH).data;
    const cols = Math.ceil(srcW / step);
    const rows = Math.ceil(srcH / step);
    const colBright = new Uint32Array(cols);
    const rowBright = new Uint32Array(rows);
    let brightCount = 0;

    for (let gy = 0; gy < rows; gy++) {
      const y = gy * step;
      for (let gx = 0; gx < cols; gx++) {
        const x = gx * step;
        const idx = (y * srcW + x) * 4;
        if (data[idx] > 215 && data[idx + 1] > 215 && data[idx + 2] > 215) {
          colBright[gx]++;
          rowBright[gy]++;
          brightCount++;
        }
      }
    }

    let cropX = 0;
    let cropY = 0;
    let cropW = srcW;
    let cropH = srcH;

    const brightRatio = brightCount / (cols * rows);
    // If 18%–85% of the screenshot is bright white paper (classic dark-UI EFB screenshot), crop to the paper
    if (brightRatio > 0.18 && brightRatio < 0.85) {
      const colThresh = rows * 0.25;
      const rowThresh = cols * 0.2;
      let minGx = 0, maxGx = cols - 1, minGy = 0, maxGy = rows - 1;
      while (minGx < cols && colBright[minGx] < colThresh) minGx++;
      while (maxGx > minGx && colBright[maxGx] < colThresh) maxGx--;
      while (minGy < rows && rowBright[minGy] < rowThresh) minGy++;
      while (maxGy > minGy && rowBright[maxGy] < rowThresh) maxGy--;

      const candidateW = (maxGx - minGx + 1) * step;
      const candidateH = (maxGy - minGy + 1) * step;
      if (candidateW > srcW * 0.28 && candidateH > srcH * 0.35) {
        cropX = Math.max(0, minGx * step);
        cropY = Math.max(0, minGy * step);
        cropW = Math.min(srcW - cropX, candidateW);
        cropH = Math.min(srcH - cropY, candidateH);
      }
    }

    // Upscale cropped OFP to ~2200px wide for sharp monospace digit & letter OCR
    const scale = cropW < 2000 ? Math.min(3, 2200 / cropW) : 1;
    const outW = Math.round(cropW * scale);
    const outH = Math.round(cropH * scale);

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(probe, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    // Convert to clean grayscale (preserving native anti-aliasing for sharp digit/letter OCR)
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const lum = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      px[i] = px[i + 1] = px[i + 2] = lum;
    }
    ctx.putImageData(imgData, 0, 0);
    return out;
  }

  /**
   * Extract raw text from an uploaded OFP screenshot/image using client-side Tesseract.js OCR.
   * @param {File|Blob} file
   * @param {(progressPct: number, status: string) => void} [onProgress]
   * @returns {Promise<string>}
   */
  async function extractTextFromImage(file, onProgress) {
    await loadLib('tesseract');
    const Tesseract = global.Tesseract;
    if (!Tesseract || typeof Tesseract.recognize !== 'function') {
      throw new Error(
        'Image OCR library (Tesseract.js) is unavailable offline. Please paste OFP text, upload an OFP PDF, or enter details manually.'
      );
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode the selected image file.'));
        el.src = url;
      });

      const canvas = preprocessOFPImage(img);
      const result = await Tesseract.recognize(canvas, 'eng', {
        logger: (m) => {
          if (typeof onProgress === 'function' && m && typeof m.progress === 'number') {
            onProgress(Math.round(m.progress * 100), m.status || '');
          }
        }
      });

      const text = (result && result.data && result.data.text) ? result.data.text.trim() : '';
      if (!text) {
        throw new Error('No readable OFP text was detected in the image. Try a clearer screenshot of the OFP page.');
      }
      return text;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  global.OFPParser = {
    OFP_PATTERNS,
    SAMPLE_OFPS,
    normalizeRegistration,
    parseOFPText,
    extractTextFromPDF,
    extractPackageFromPDF,
    extractTextFromImage,
    loadLib
  };
})(window);
