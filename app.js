/**
 * FltSumm — Airline EFB Post-Flight OOOI & Fuel Logger
 * Core Application Logic: Persistence, Live UTC, Validation, IATA Delays, History, & PDF Export
 */
(function () {
  'use strict';

  const STORAGE_KEYS = {
    ACTIVE_FLIGHT: 'fltsumm_active_flight_v1',
    HISTORY: 'fltsumm_flight_history_v1',
    THEME: 'fltsumm_theme_v1',
    SETTINGS: 'fltsumm_settings_v1',
    TAB: 'fltsumm_active_tab_v1',
    PA_PREFS: 'fltsumm_custom_pa_v1',
    DUTY_DAY: 'fltsumm_duty_day_v1'
  };

  const TAB_ORDER = ['roster', 'ofp', 'flight', 'oooi', 'summary', 'settings'];
  /** Crew identity fields offered for carry-over when a new sector starts. */
  const CREW_KEEP_KEYS = ['picName', 'picStaffNo', 'picLicence', 'foName', 'foStaffNo', 'foRole', 'iccName', 'iccStaffNo', 'thirdCrewName', 'thirdCrewStaffNo', 'thirdCrewRank', 'thirdCrewShown'];
  const KG_PER_LB = 0.45359237;
  const DEFAULT_SETTINGS = {
    taxiOutMins: 15,
    taxiInMins: 5,
    taxiOutFuel: 200,
    taxiInFuel: 100,
    taxiFuelUnit: 'kg',
    taxiFuelDefaultsV2: true
  };

  /** OOOI & fuel boxes that can hold a greyed planned value until the pilot enters the actual. */
  const PLAN_KEYS = ['out', 'off', 'on', 'in', 'fuelOffChocks', 'fuelTakeoff', 'fuelLanding', 'fuelOnChocks'];
  const PLAN_LABELS = {
    out: 'OUT',
    off: 'OFF',
    on: 'ON',
    in: 'IN',
    fuelOffChocks: 'Block Fuel',
    fuelTakeoff: 'Takeoff Fuel',
    fuelLanding: 'Landing Fuel',
    fuelOnChocks: 'On-Chock Fuel'
  };

  /**
   * Standard IATA AHM 730 Delay Codes grouped by operational category
   */
  const IATA_DELAY_GROUPS = [
    {
      group: 'Passenger & Baggage (11–19)',
      codes: [
        { code: '11', label: '11 — Late check-in (acceptance after deadline)' },
        { code: '14', label: '14 — Oversales / booking errors' },
        { code: '15', label: '15 — Boarding / discrepancies / paging / missing pax' },
        { code: '16', label: '16 — Commercial publicity / passenger convenience' },
        { code: '18', label: '18 — Baggage processing / sorting' }
      ]
    },
    {
      group: 'Cargo & Mail (21–29)',
      codes: [
        { code: '21', label: '21 — Cargo documentation / errors' },
        { code: '22', label: '22 — Late positioning of cargo' },
        { code: '27', label: '27 — Mail / cargo loading' }
      ]
    },
    {
      group: 'Aircraft & Ramp Handling (31–39)',
      codes: [
        { code: '31', label: '31 — Aircraft documentation late / inaccurate (loadsheet)' },
        { code: '32', label: '32 — Loading / unloading (bulky, special load, cabin)' },
        { code: '33', label: '33 — Loading equipment lack / breakdown' },
        { code: '34', label: '34 — Servicing equipment / stairs / pushback tug' },
        { code: '35', label: '35 — Aircraft cleaning' },
        { code: '36', label: '36 — Fuelling / defuelling' },
        { code: '37', label: '37 — Catering late delivery / loading' },
        { code: '39', label: '39 — Technical ramp equipment lack / breakdown' }
      ]
    },
    {
      group: 'Technical & Aircraft Equipment (41–49)',
      codes: [
        { code: '41', label: '41 — Aircraft defects (MEL / technical snag)' },
        { code: '42', label: '42 — Scheduled maintenance / late release' },
        { code: '43', label: '43 — Non-scheduled maintenance / additional checks' },
        { code: '46', label: '46 — Aircraft change for technical reasons' }
      ]
    },
    {
      group: 'Flight Operations & Crewing (61–69)',
      codes: [
        { code: '61', label: '61 — Flight plan / late dispatch paperwork' },
        { code: '62', label: '62 — Operational requirements (fuel / payload alteration)' },
        { code: '63', label: '63 — Late crew boarding / departure procedures / security' },
        { code: '64', label: '64 — Flight deck crew shortage / sickness / FTL' },
        { code: '66', label: '66 — Late cabin crew boarding / procedures' },
        { code: '67', label: '67 — Cabin crew shortage / sickness' },
        { code: '68', label: '68 — Captain discretion / operational security check' }
      ]
    },
    {
      group: 'Weather (71–77)',
      codes: [
        { code: '71', label: '71 — Weather at departure station' },
        { code: '72', label: '72 — Weather at destination station' },
        { code: '73', label: '73 — Weather en-route or alternate' },
        { code: '75', label: '75 — De-icing / anti-icing of aircraft' },
        { code: '76', label: '76 — Removal of snow / ice / water / sand from airport' },
        { code: '77', label: '77 — Ground handling impaired by adverse weather' }
      ]
    },
    {
      group: 'ATFM / ATC & Airport Restrictions (81–89)',
      codes: [
        { code: '81', label: '81 — ATFM due to ATC en-route demand / capacity (CTOT)' },
        { code: '82', label: '82 — ATFM due to ATC staff / equipment en-route' },
        { code: '83', label: '83 — ATFM due to restriction at destination airport' },
        { code: '84', label: '84 — ATFM due to weather at destination' },
        { code: '85', label: '85 — Mandatory security' },
        { code: '86', label: '86 — Immigration / customs / health' },
        { code: '87', label: '87 — Airport facilities (stand occupied, runway/taxiway)' },
        { code: '89', label: '89 — Restrictions at departure airport (pushback/start/taxi)' }
      ]
    },
    {
      group: 'Reactionary / Rotational & Misc (91–99)',
      codes: [
        { code: '91', label: '91 — Load connection (awaiting connecting passengers)' },
        { code: '93', label: '93 — Aircraft rotation (late arrival of incoming aircraft)' },
        { code: '94', label: '94 — Cabin crew rotation' },
        { code: '95', label: '95 — Flight deck / entire crew rotation' },
        { code: '96', label: '96 — Operations control (rerouting / diversion / consolidation)' },
        { code: '99', label: '99 — Other / Miscellaneous (specify in remarks)' }
      ]
    }
  ];

  const IATA_CODE_MAP = {};
  IATA_DELAY_GROUPS.forEach((grp) => {
    grp.codes.forEach((c) => {
      IATA_CODE_MAP[c.code] = c.label;
    });
  });

  /**
   * Priority-ordered keyword/phrase rules mapping free-text pilot delay remarks
   * to all 44 standard IATA AHM 730 delay codes.
   */
  const IATA_REMARK_RULES = [
    // Technical & Aircraft Equipment (specific before generic)
    { code: '33', re: /\b(?:high\s*loader|belt\s*loader|cargo\s*loader|loading\s*equip|loader\s*(?:u\/s|fault|breakdown|lack))\b/i },
    { code: '39', re: /\b(?:ramp\s*equip|\bgse\b|ground\s*equip|technical\s*ramp)\b/i },
    { code: '46', re: /\b(?:aircraft\s*(?:change|swap)|a\/c\s*(?:change|swap)|tail\s*swap|equipment\s*change|change\s*of\s*aircraft)\b/i },
    { code: '42', re: /\b(?:sched(?:uled)?\s*(?:maint(?:enance)?|mx)|daily\s*check|weekly\s*check|late\s*(?:mx|maint(?:enance)?)\s*release|hangar\s*release)\b/i },
    { code: '43', re: /\b(?:non[\s-]*sched(?:uled)?\s*(?:maint(?:enance)?|mx)|unsched(?:uled)?\s*(?:maint(?:enance)?|mx)|additional\s*check|bird\s*strike|lightning\s*(?:strike|check)|tyre\s*change|tire\s*change|brake\s*change|eng(?:ineering)?\s*inspection)\b/i },
    { code: '41', re: /\b(?:tech(?:nical)?|mel|snag|defect|fault|ecam|eicas|maint(?:enance)?|\bmx\b|engineer|hydraulic|bleed|apu|avionics|radar\s*fault|pack\s*fault|aog|discrepancy\s*tech)\b/i },

    // Weather (specific before generic)
    { code: '75', re: /\b(?:de[\s-]*ic(?:e|ing)|anti[\s-]*ic(?:e|ing)|glycol|wing\s*spray)\b/i },
    { code: '76', re: /\b(?:snow\s*removal|ice\s*removal|runway\s*clear(?:ing)?|slush|standing\s*water|sand\s*removal)\b/i },
    { code: '77', re: /\b(?:ramp\s*(?:closed|lightning|storm|weather)|lightning\s*(?:on\s*)?ramp|red\s*alert|ground\s*handling\s*(?:impaired|weather)|adverse\s*weather\s*ramp)\b/i },
    { code: '73', re: /\b(?:en[\s-]*route\s*(?:weather|wx)|head\s*wind|strong\s*wind|turbulence|cb\s*avoid|weather\s*dev(?:iation)?|storm\s*avoid|alternate\s*(?:weather|wx)|volcanic\s*ash|typhoon|hurricane|cyclone)\b/i },
    { code: '72', re: /\b(?:dest(?:ination)?\s*(?:weather|wx)|arr(?:ival)?\s*(?:weather|wx)|go[\s-]*around|missed\s*approach|low\s*vis(?:ibility)?\s*(?:arr|dest|landing)|fog\s*at\s*dest)\b/i },
    { code: '71', re: /\b(?:dep(?:arture)?\s*(?:weather|wx)|origin\s*(?:weather|wx)|low\s*vis(?:ibility)?\s*dep|fog\s*at\s*dep)\b/i },

    // Reactionary / Rotational (specific before generic crew/pax)
    { code: '91', re: /\b(?:connect(?:ing|ion)\s*(?:pax|pass|load|bag)|transit\s*pax|transfer\s*pax|load\s*connection|misconnect|awaiting\s*connect)/i },
    { code: '94', re: /\b(?:cabin\s*crew\s*rotat|cc\s*rotat|incoming\s*cabin\s*crew|late\s*inbound\s*cabin\s*crew)/i },
    { code: '95', re: /\b(?:flight\s*deck\s*rotat|pilot\s*rotat|crew\s*rotat|incoming\s*(?:flight\s*)?crew|late\s*inbound\s*crew)/i },
    { code: '93', re: /\b(?:late\s*inbound|inbound\s*(?:a\/c|aircraft|flt|flight)|incoming\s*(?:a\/c|aircraft)|aircraft\s*rotat|rotational|reactionary|prev(?:ious)?\s*sector|late\s*arrival\s*of|late\s*turn(?:around)?)/i },
    { code: '96', re: /\b(?:ops\s*control|\bocc\b|rerout(?:e|ing)|re[\s-]*rout(?:e|ing)|diversion|divert|consolidation|commercial\s*change)/i },

    // Flight Operations & Crewing (specific before generic boarding)
    { code: '61', re: /\b(?:flight\s*plan|ofp|late\s*dispatch|dispatch\s*(?:paper|release|doc)|briefing\s*pack|cfp)/i },
    { code: '62', re: /\b(?:extra\s*fuel|fuel\s*alter|payload\s*alter|operational\s*req|weight\s*restrict|perf(?:ormance)?\s*calc)/i },
    { code: '67', re: /\b(?:cabin\s*crew\s*(?:shortage|sick|ill)|(?:fa|cc)\s*(?:shortage|sick)|standby\s*cabin\s*crew)/i },
    { code: '66', re: /\b(?:late\s*cabin\s*crew|cabin\s*crew\s*(?:late|board|proc|brief)|cc\s*late|icc\s*late)/i },
    { code: '64', re: /\b(?:flight\s*deck\s*(?:crew\s*)?(?:shortage|sick)|pilot\s*(?:shortage|sick|ill)|(?:capt|captain|fo)\s*sick|crew\s*shortage|\bftl\b|flight\s*time\s*limit|standby\s*(?:pilot|crew))/i },
    { code: '63', re: /\b(?:late\s*(?:flight\s*)?crew|crew\s*(?:late|board|security|bus|transport|proc)|flight\s*crew\s*late)/i },
    { code: '68', re: /\b(?:captain\s*discretion|pic\s*discretion|commander\s*discretion|operational\s*security|cabin\s*security\s*check)/i },

    // Passenger & Baggage (11–18)
    { code: '11', re: /\b(?:late\s*check[\s-]*in|check[\s-]*in\s*(?:late|delay|queue|system)|acceptance\s*after\s*deadline|counter\s*delay)/i },
    { code: '14', re: /\b(?:oversale|overbook|booking\s*error|dupe\s*seat|duplicate\s*seat|denied\s*boarding)/i },
    { code: '18', re: /\b(?:baggage|luggage|bag\s*(?:offload|sort|belt|load|reconcil)|offload\s*bag|late\s*bag|\bbhs\b|\bbrs\b)/i },
    { code: '16', re: /\b(?:vip\b|commercial\s*publicity|passenger\s*convenience|pax\s*convenience|special\s*pax)/i },
    { code: '15', re: /\b(?:board(?:ing)?|missing\s*(?:pax|passenger)|(?:pax|passenger)\s*(?:missing|offload|discrep|count|late)|offload\s*(?:pax|passenger)|paging|head\s*count|wchr|wheelchair|\bprm\b|gate\s*(?:delay|congestion)|late\s*(?:pax|passenger))/i },

    // Cargo & Mail (21–27)
    { code: '21', re: /\b(?:cargo\s*doc|notoc|airway\s*bill|\bawb\b|dg\s*(?:paper|doc)|dangerous\s*goods\s*doc|cargo\s*manifest)/i },
    { code: '22', re: /\b(?:late\s*cargo|cargo\s*position|awaiting\s*cargo|cargo\s*late)/i },
    { code: '27', re: /\b(?:cargo\s*load|mail\s*load|\bmail\b|freight|uld\s*cargo|courier)/i },

    // Aircraft & Ramp Handling (31–39)
    { code: '31', re: /\b(?:load\s*sheet|trim\s*sheet|\blmc\b|last\s*minute\s*change|weight\s*(?:and|&)\s*balance|\bw&b\b|aircraft\s*doc|late\s*paperwork|manifest)/i },
    { code: '34', re: /\b(?:push\s*back\s*(?:tug|tractor|truck|equip|delay)|tug\b|tow\s*bar|air\s*stairs|pax\s*stairs|stairs|aerobridge|jet\s*bridge|airbridge|\bgpu\b|\basu\b|air\s*start|ground\s*power|\bpca\b|lavatory|toilet\s*serv|potable\s*water|water\s*serv|servicing\s*equip|marshaller)/i },
    { code: '35', re: /\b(?:clean(?:ing|ers)?|cabin\s*clean|aircraft\s*clean)/i },
    { code: '36', re: /\b(?:refuel|fuel(?:l)?ing|defuel|fuel\s*(?:truck|bowser|hydrant|uplift|delay)|bowser|late\s*fuel)/i },
    { code: '37', re: /\b(?:catering|galley|meal\s*cart|catering\s*truck|late\s*catering)/i },
    { code: '32', re: /\b(?:bulky\s*load|special\s*load|cabin\s*load|hold\s*load|ramp\s*load|load(?:ing)?\s*\/\s*unload|unloading|late\s*loading)/i },

    // ATFM / ATC & Airport Restrictions (81–89)
    { code: '85', re: /\b(?:security|pax\s*screen|bomb\s*threat|unattended\s*bag|security\s*(?:sweep|check|delay))/i },
    { code: '86', re: /\b(?:immigration|customs|quarantine|health\s*check|passport|border\s*control|\bciq\b)/i },
    { code: '84', re: /\b(?:atfm\s*(?:dest|weather)|dest(?:ination)?\s*(?:atfm|flow)\s*weather|holding\s*(?:due\s*to\s*)?weather)/i },
    { code: '82', re: /\b(?:atc\s*(?:staff|strike|equip)|radar\s*fail|freq(?:uency)?\s*fail|controller\s*shortage)/i },
    { code: '81', re: /\b(?:ctot|atfm|flow\s*control|oceanic\s*slot|en[\s-]*route\s*(?:atc|slot|demand|capacity)|airspace\s*(?:capacity|congestion)|atc\s*slot|slot\s*(?:restrict|delay|time))/i },
    { code: '87', re: /\b(?:(?:stand|gate|bay)\s*(?:occupied|not\s*ready|busy|blocked|unavailable)|no\s*(?:stand|gate|bay)|wait(?:ing)?\s*(?:for\s*)?(?:stand|gate|bay)|runway\s*(?:clos|inspect)|\bfod\b|taxiway\s*clos|airport\s*facilit|curfew|vdgs)/i },
    { code: '83', re: /\b(?:holding|hold\b|stack|metering|radar\s*vector|vector(?:s|ing)?|arrival\s*(?:flow|slot|seq|congestion|traffic|atc)|dest(?:ination)?\s*(?:atc|restrict|traffic)|late\s*descent|sequencing)/i },
    { code: '89', re: /\b(?:push\s*back\s*clear|start(?:up|\s*up)?\s*(?:clear|delay)|taxi\s*(?:delay|congestion|traffic)|runway\s*queue|dep(?:arture)?\s*(?:queue|restrict|traffic|atc)|line[\s-]*up|late\s*(?:atc\s*)?clearance|atc\s*clearance)/i },

    // Generic Weather / ATC fallbacks (resolved by dep vs arr context)
    { code: '71', arrCode: '72', re: /\b(?:weather|\bwx\b|thunderstorm|storm|tsra|rain|fog|mist|haze|low\s*vis|rvr|crosswind|windshear|microburst|gust)/i },
    { code: '89', arrCode: '83', re: /\b(?:atc|traffic|congestion|slot)\b/i },

    // Misc / Other
    { code: '99', re: /\b(?:other|misc)/i }
  ];

  /**
   * Automatically infer the most appropriate IATA AHM 730 delay code from pilot remarks.
   * Supports explicit code numbers (e.g., "IATA 15", "code 81") and natural aviation phrases.
   * @param {string} remarks
   * @param {'dep'|'arr'} kind
   * @returns {string|null}
   */
  function inferIataDelayCode(remarks, kind) {
    const text = String(remarks || '').trim();
    if (!text) return null;

    // 1. Explicit IATA code mention (e.g. "IATA 15", "code 81", "DL 93", "dly 36")
    const explicit = text.match(/\b(?:iata|code|dl|dly|delay)\s*[:#-]?\s*(\d{2})\b/i);
    if (explicit && IATA_CODE_MAP[explicit[1]]) {
      return explicit[1];
    }

    // 2. Priority-ordered aviation phrase matching across all 44 IATA codes
    for (const rule of IATA_REMARK_RULES) {
      if (rule.re.test(text)) {
        return kind === 'arr' && rule.arrCode ? rule.arrCode : rule.code;
      }
    }
    return null;
  }

  function getTodayUTC() {
    return new Date().toISOString().slice(0, 10);
  }

  function getCurrentUTCHHMM() {
    const now = new Date();
    const hh = String(now.getUTCHours()).padStart(2, '0');
    const mm = String(now.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatUTCClock(dateObj) {
    const hh = String(dateObj.getUTCHours()).padStart(2, '0');
    const mm = String(dateObj.getUTCMinutes()).padStart(2, '0');
    const ss = String(dateObj.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss} Z`;
  }

  function formatUTCDateReadable(dateObj) {
    const dd = String(dateObj.getUTCDate()).padStart(2, '0');
    const mm = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${dateObj.getUTCFullYear()} UTC`;
  }

  /** Display any stored ISO date (YYYY-MM-DD) as DD/MM/YYYY. */
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
  }

  /** Parse DD/MM/YYYY (or D/M/YYYY, DD-MM-YYYY, DD.MM.YYYY) to ISO; null if invalid. */
  function parseDmyToIso(str) {
    const m = /^\s*(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\s*$/.exec(String(str || ''));
    if (!m) return null;
    const d = +m[1];
    const mo = +m[2];
    const y = +m[3];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function formatClosedTimestamp(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    const iso = d.toISOString();
    return `${fmtDate(iso.slice(0, 10))} ${iso.slice(11, 19)} UTC`;
  }

  function createBlankFlightState() {
    return {
      milestones: null,
      recordId: `flt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: getTodayUTC(),
      flightNumber: '',
      registration: '',
      picName: '',
      picStaffNo: '',
      picLicence: '',
      foName: '',
      foStaffNo: '',
      foRole: 'FO',
      thirdCrewName: '',
      thirdCrewStaffNo: '',
      thirdCrewRank: '',
      thirdCrewShown: false,
      iccName: '',
      iccStaffNo: '',
      crewCount: '',
      paxCount: '',
      depIcao: '',
      arrIcao: '',
      depIata: '',
      arrIata: '',
      std: '',
      sta: '',
      stdLocal: '',
      staLocal: '',
      depTzOffsetMins: null,
      arrTzOffsetMins: null,
      plannedFlightTime: '',
      plannedBlockTime: '',
      cabinCrew: [],
      cabinPositions: { P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' },
      cabinPositionsReassign: [],
      ofpAttached: false,
      out: '',
      off: '',
      on: '',
      in: '',
      depDelayCode: '',
      depDelayRemarks: '',
      depDelayAddl: '',
      depDelayEntries: [],
      arrDelayCode: '',
      arrDelayRemarks: '',
      arrDelayAddl: '',
      arrDelayEntries: [],
      fuelUnit: 'kg',
      fuelOffChocks: '',
      fuelTakeoff: '',
      fuelLanding: '',
      fuelOnChocks: '',
      plannedBlockFuel: '',
      plannedSectorFuel: '',
      plannedTripFuel: '',
      plannedTaxiFuel: '',
      plannedDistanceNm: '',
      planFilled: {}, // PLAN_KEYS currently showing a planned (greyed) value
      remarks: '',
      asrRaised: false,
      asrRef: '',
      ftlDiscretion: false,
      ftlRef: '',
      ofpRawText: '',
      briefingKey: '', // flight package analysed in OFP 1A-1F (text kept in IndexedDB)
      fieldSources: {}, // 'auto' | 'manual' | 'edited'
      isClosed: false,
      closedAt: null
    };
  }

  let state = createBlankFlightState();
  let dutyDay = null;
  let summaryMode = 'sector'; // 'sector' | 'day'
  let pendingCrewReport = null;
  let historyRecords = [];
  let settings = Object.assign({}, DEFAULT_SETTINGS);
  let activeTab = 'ofp';
  let toastTimer = null;

  // DOM References
  const dom = {};

  function cacheDom() {
    dom.netBadge = document.getElementById('net-status-badge');
    dom.netText = document.getElementById('net-status-text');
    dom.liveTime = document.getElementById('live-utc-time');
    dom.liveDate = document.getElementById('live-utc-date');

    dom.btnNewFlight = document.getElementById('btn-new-flight');
    dom.btnOpenHistory = document.getElementById('btn-open-history');
    dom.btnCloseHistory = document.getElementById('btn-close-history');
    dom.historyCountBadge = document.getElementById('history-count-badge');
    dom.btnThemeToggle = document.getElementById('btn-theme-toggle');
    dom.metaThemeColor = document.getElementById('meta-theme-color');

    dom.closedStrip = document.getElementById('closed-status-strip');
    dom.closedTimestampDisplay = document.getElementById('closed-timestamp-display');
    dom.btnUnlockFlight = document.getElementById('btn-unlock-flight');
    dom.btnFooterUnlock = document.getElementById('btn-footer-unlock');

    dom.validationBanner = document.getElementById('form-validation-banner');
    dom.validationList = document.getElementById('form-validation-list');

    // OFP Parser
    dom.ofpRawText = document.getElementById('ofp-raw-text');
    dom.ofpDropzone = document.getElementById('ofp-dropzone');
    dom.ofpFileInput = document.getElementById('ofp-file-input');
    dom.btnUploadOfp = document.getElementById('btn-upload-ofp');
    dom.uploadOfpLabel = document.getElementById('upload-ofp-label');
    dom.ofpImageInput = document.getElementById('ofp-image-input');
    dom.btnUploadOfpImg = document.getElementById('btn-upload-ofp-img');
    dom.uploadOfpImgLabel = document.getElementById('upload-ofp-img-label');
    dom.btnClearOfp = document.getElementById('btn-clear-ofp');
    dom.btnParseOfp = document.getElementById('btn-parse-ofp');
    dom.ofpFeedback = document.getElementById('ofp-parse-feedback');

    // Flight ID
    dom.fltDate = document.getElementById('flt-date');
    dom.fltNumber = document.getElementById('flt-number');
    dom.fltReg = document.getElementById('flt-reg');
    dom.fltDep = document.getElementById('flt-dep');
    dom.fltArr = document.getElementById('flt-arr');
    dom.fltStd = document.getElementById('flt-std');
    dom.fltSta = document.getElementById('flt-sta');
    dom.fltPlannedFlightTime = document.getElementById('flt-planned-flight-time');

    // Crew & POB
    dom.crewInputs = {
      picName: document.getElementById('crew-pic-name'),
      picStaffNo: document.getElementById('crew-pic-sn'),
      picLicence: document.getElementById('crew-pic-lic'),
      foName: document.getElementById('crew-fo-name'),
      foStaffNo: document.getElementById('crew-fo-sn'),
      thirdCrewName: document.getElementById('crew-third-name'),
      thirdCrewStaffNo: document.getElementById('crew-third-sn')
    };
    dom.crewFoRole = document.getElementById('crew-fo-role');
    dom.crewThirdRank = document.getElementById('crew-third-rank');
    dom.thirdCrewRows = Array.from(document.querySelectorAll('.crew-third-row'));
    dom.btnAddThirdCrew = document.getElementById('btn-add-third-crew');
    dom.btnRemoveThirdCrew = document.getElementById('btn-remove-third-crew');
    dom.askModal = document.getElementById('ask-modal');
    dom.askTitle = document.getElementById('ask-title');
    dom.askMsg = document.getElementById('ask-msg');
    dom.askActions = document.getElementById('ask-actions');
    dom.crewCount = document.getElementById('crew-count');
    dom.paxCount = document.getElementById('pax-count');
    dom.crewPob = document.getElementById('crew-pob');
    dom.newSectorModal = document.getElementById('new-sector-modal');
    dom.newSectorMsg = document.getElementById('new-sector-msg');
    dom.fltPlannedBlockTime = document.getElementById('flt-planned-block-time');

    // Tabs
    dom.tabList = document.getElementById('tab-list');
    dom.tabSummaryDot = document.getElementById('tab-summary-dot');

    // PA Card
    dom.paFlightTime = document.getElementById('pa-flight-time');
    dom.paFlightWords = document.getElementById('pa-flight-words');
    dom.paFlightNo = document.getElementById('pa-flight-no');
    dom.msList = document.getElementById('ms-list');
    dom.btnMsAdd = document.getElementById('btn-ms-add');
    dom.sopBox = document.getElementById('sop-box');
    dom.sopOffsetPills = document.getElementById('sop-offset-pills');
    dom.sopOffsetInput = document.getElementById('sop-offset-input');
    dom.btnSopAddOffset = document.getElementById('btn-sop-add-offset');
    dom.sopOffsetMsg = document.getElementById('sop-offset-msg');
    dom.btnSopResetOffsets = document.getElementById('btn-sop-reset-offsets');
    dom.sopTaskList = document.getElementById('sop-task-list');
    dom.sopTaskCount = document.getElementById('sop-task-count');
    dom.btnSopAddTask = document.getElementById('btn-sop-add-task');
    dom.btnSopApply = document.getElementById('btn-sop-apply');
    dom.paFlightSub = document.getElementById('pa-flight-sub');
    dom.paSource = document.getElementById('pa-source');
    dom.paRoute = document.getElementById('pa-route');
    dom.paRouteGc = document.getElementById('pa-route-gc');
    dom.paDepName = document.getElementById('pa-dep-name');
    dom.paDepCode = document.getElementById('pa-dep-code');
    dom.paArrName = document.getElementById('pa-arr-name');
    dom.paArrCode = document.getElementById('pa-arr-code');
    dom.paBlock = document.getElementById('pa-block');
    dom.paStd = document.getElementById('pa-std');
    dom.paStdTminus = document.getElementById('pa-std-tminus');
    dom.paSta = document.getElementById('pa-sta');
    dom.paStaTminus = document.getElementById('pa-sta-tminus');

    // Flight Crew Announcements (Section 2C)
    dom.paQuickChips = document.getElementById('pa-quick-chips');
    dom.paAnnSelect = document.getElementById('pa-ann-select');
    dom.paCustomBadge = document.getElementById('pa-custom-badge');
    dom.btnPaLangEn = document.getElementById('btn-pa-lang-en');
    dom.btnPaLangBm = document.getElementById('btn-pa-lang-bm');
    dom.btnPaLangBoth = document.getElementById('btn-pa-lang-both');
    dom.btnPaCustomize = document.getElementById('btn-pa-customize');
    dom.paAnnReader = document.getElementById('pa-ann-reader');
    dom.paAnnEditor = document.getElementById('pa-ann-editor');
    dom.paTokenBar = document.getElementById('pa-token-bar');
    dom.paEditEn = document.getElementById('pa-edit-en');
    dom.paEditBm = document.getElementById('pa-edit-bm');
    dom.groupPaEditEn = document.getElementById('group-pa-edit-en');
    dom.groupPaEditBm = document.getElementById('group-pa-edit-bm');
    dom.btnPaReset = document.getElementById('btn-pa-reset');
    dom.btnPaDone = document.getElementById('btn-pa-done');

    // Summary
    dom.summaryReadiness = document.getElementById('summary-readiness');
    dom.summaryReadinessPill = document.getElementById('summary-readiness-pill');
    dom.closeoutFlightLabel = document.getElementById('closeout-flight-label');

    // Settings
    dom.setTaxiOut = document.getElementById('set-taxi-out');
    dom.setTaxiIn = document.getElementById('set-taxi-in');
    dom.setTaxiOutFuel = document.getElementById('set-taxi-out-fuel');
    dom.setTaxiInFuel = document.getElementById('set-taxi-in-fuel');
    dom.setTaxiFuelKg = document.getElementById('set-taxi-fuel-kg');
    dom.setTaxiFuelLbs = document.getElementById('set-taxi-fuel-lbs');
    dom.btnResetSettings = document.getElementById('btn-reset-settings');
    dom.settingsStatus = document.getElementById('settings-status');
    dom.cacheVersion = document.getElementById('cache-version');
    dom.btnClearCache = document.getElementById('btn-clear-cache');
    dom.storageApp = document.getElementById('storage-app');
    dom.storageOcr = document.getElementById('storage-ocr');
    dom.storageOcrRow = document.getElementById('storage-ocr-row');
    dom.storageData = document.getElementById('storage-data');
    dom.storageDataMeter = document.getElementById('storage-data-meter');
    dom.storageDataHint = document.getElementById('storage-data-hint');
    dom.storageTotal = document.getElementById('storage-total');
    dom.clearCacheFill = document.getElementById('clear-cache-fill');
    dom.clearCacheLabel = document.getElementById('clear-cache-label');

    // OOOI
    dom.oooiOut = document.getElementById('oooi-out');
    dom.oooiOff = document.getElementById('oooi-off');
    dom.oooiOn = document.getElementById('oooi-on');
    dom.oooiIn = document.getElementById('oooi-in');

    dom.chronoBanner = document.getElementById('chrono-warning-banner');
    dom.chronoList = document.getElementById('chrono-warning-list');

    dom.calcBlockTime = document.getElementById('calc-block-time');
    dom.calcBlockSub = document.getElementById('calc-block-sub');
    dom.badgeBlockRollover = document.getElementById('badge-block-rollover');

    dom.calcFlightTime = document.getElementById('calc-flight-time');
    dom.calcFlightSub = document.getElementById('calc-flight-sub');
    dom.badgeFlightRollover = document.getElementById('badge-flight-rollover');

    dom.tileDepVariance = document.getElementById('tile-dep-variance');
    dom.calcDepVariance = document.getElementById('calc-dep-variance');
    dom.calcDepSub = document.getElementById('calc-dep-sub');

    dom.tileArrVariance = document.getElementById('tile-arr-variance');
    dom.calcArrVariance = document.getElementById('calc-arr-variance');
    dom.calcArrSub = document.getElementById('calc-arr-sub');

    dom.depDelayCard = document.getElementById('dep-delay-card');
    dom.depDelayChip = document.getElementById('dep-delay-chip');
    dom.arrDelayChip = document.getElementById('arr-delay-chip');
    dom.delayModal = document.getElementById('delay-modal');
    dom.groupOut = document.getElementById('group-out');
    dom.groupIn = document.getElementById('group-in');
    dom.depDelayPill = document.getElementById('dep-delay-pill');
    dom.depDelayAddl = document.getElementById('dep-delay-addl');
    dom.depDelayRemarks = document.getElementById('dep-delay-remarks');
    dom.depDelayList = document.getElementById('dep-delay-list');
    dom.btnAddDepDelay = document.getElementById('btn-add-dep-delay');

    dom.arrDelayCard = document.getElementById('arr-delay-card');
    dom.arrDelayPill = document.getElementById('arr-delay-pill');
    dom.arrDelayAddl = document.getElementById('arr-delay-addl');
    dom.arrDelayRemarks = document.getElementById('arr-delay-remarks');
    dom.arrDelayList = document.getElementById('arr-delay-list');
    dom.btnAddArrDelay = document.getElementById('btn-add-arr-delay');

    // Fuel
    dom.btnUnitKg = document.getElementById('btn-unit-kg');
    dom.btnUnitLbs = document.getElementById('btn-unit-lbs');
    dom.fuelOffChocks = document.getElementById('fuel-off-chocks');
    dom.fuelTakeoff = document.getElementById('fuel-takeoff');
    dom.fuelOnChocks = document.getElementById('fuel-on-chocks');
    dom.fuelPlannedBlock = document.getElementById('fuel-planned-block');
    dom.fuelPlannedSector = document.getElementById('fuel-planned-sector');
    dom.fuelPlannedTrip = document.getElementById('fuel-planned-trip');
    dom.fuelLanding = document.getElementById('fuel-landing');
    dom.fuelPlannedTaxi = document.getElementById('fuel-planned-taxi');
    dom.tileTaxiInFuel = document.getElementById('tile-taxi-in-fuel');
    dom.calcTaxiInFuel = document.getElementById('calc-taxi-in-fuel');
    dom.calcTaxiInSub = document.getElementById('calc-taxi-in-sub');
    dom.fltRemarks = document.getElementById('flt-remarks');
    dom.flagAsr = document.getElementById('flag-asr');
    dom.flagAsrRef = document.getElementById('flag-asr-ref');
    dom.flagFtl = document.getElementById('flag-ftl');
    dom.flagFtlRef = document.getElementById('flag-ftl-ref');

    dom.fuelErrorBanner = document.getElementById('fuel-error-banner');
    dom.fuelErrorList = document.getElementById('fuel-error-list');

    dom.tileTaxiFuel = document.getElementById('tile-taxi-fuel');
    dom.calcTaxiFuel = document.getElementById('calc-taxi-fuel');
    dom.calcTaxiSub = document.getElementById('calc-taxi-sub');

    dom.tileTripBurn = document.getElementById('tile-trip-burn');
    dom.calcTripBurn = document.getElementById('calc-trip-burn');
    dom.calcTripSub = document.getElementById('calc-trip-sub');

    dom.tileBlockUsed = document.getElementById('tile-block-used');
    dom.calcBlockUsed = document.getElementById('calc-block-used');
    dom.calcBlockUsedSub = document.getElementById('calc-block-used-sub');

    // Footer & Actions
    dom.autosaveStatus = document.getElementById('autosave-status');
    dom.btnCloseFlight = document.getElementById('btn-close-flight');
    dom.closeFlightBtnLabel = document.getElementById('close-flight-btn-label');
    dom.btnExportPdf = document.getElementById('btn-export-pdf');
    dom.btnPrintLog = document.getElementById('btn-print-log');

    // History Drawer
    dom.drawerBackdrop = document.getElementById('drawer-backdrop');
    dom.historyDrawer = document.getElementById('history-drawer');
    dom.historyList = document.getElementById('history-list');
    dom.btnClearHistory = document.getElementById('btn-clear-history');
    dom.btnHistoryEditMode = document.getElementById('btn-history-edit-mode');
    dom.historyEditBar = document.getElementById('history-edit-bar');
    dom.historyDutyName = document.getElementById('history-duty-name');
    dom.btnHistoryCombine = document.getElementById('btn-history-combine');
    dom.btnHistoryEditDone = document.getElementById('btn-history-edit-done');
    dom.btnEraseAll = document.getElementById('btn-erase-all');

    // Duty Day Multi-Sector Strip
    dom.dutyDayStrip = document.getElementById('duty-day-strip');
    dom.dutyStripPairing = document.getElementById('duty-strip-pairing');
    dom.dutyStripTitle = document.getElementById('duty-strip-title');
    dom.dutyStripSub = document.getElementById('duty-strip-sub');
    dom.dutyDaySwitcher = document.getElementById('duty-day-switcher');
    dom.dutySectorTabs = document.getElementById('duty-sector-tabs');
    dom.btnDutyIccJump = document.getElementById('btn-duty-icc-jump');
    dom.btnClearDutyDay = document.getElementById('btn-clear-duty-day');

    // B737 Cabin Crew Working Positions
    dom.cabinPosSection = document.getElementById('cabin-pos-section');
    dom.cabinPosCount = document.getElementById('cabin-pos-count');
    dom.cabinPosAlert = document.getElementById('cabin-pos-alert');
    dom.cabinPosGrid = document.getElementById('cabin-pos-grid');

    // Day Summary (ICC)
    dom.btnPaCollapse = document.getElementById('btn-pa-collapse');
    dom.btnPaCollapseLabel = document.getElementById('btn-pa-collapse-label');
    dom.paAnnPanel = document.getElementById('panel-pa-ann');
    dom.daySummaryView = document.getElementById('day-summary-view');
    dom.iccDayBody = document.getElementById('icc-day-body');
    dom.sectorSummaryWrap = document.getElementById('sector-summary-wrap');
    dom.dayFlightSummaryView = document.getElementById('day-flight-summary-view');
    dom.dayFlightSummaryBody = document.getElementById('day-flight-summary-body');
    dom.btnIccShowScreen = document.getElementById('btn-icc-show-screen');
    dom.btnIccCopyText = document.getElementById('btn-icc-copy-text');
    dom.btnIccExportPdf = document.getElementById('btn-icc-export-pdf');

    // Crew Day Picker & Show ICC Modals
    dom.crewDayModal = document.getElementById('crew-day-modal');
    dom.crewDayMsg = document.getElementById('crew-day-msg');
    dom.crewDayOptions = document.getElementById('crew-day-options');
    dom.iccShowModal = document.getElementById('icc-show-modal');
    dom.iccShowSub = document.getElementById('icc-show-sub');
    dom.iccShowBody = document.getElementById('icc-show-body');
    dom.btnIccModalCopy = document.getElementById('btn-icc-modal-copy');
    dom.btnIccModalPdf = document.getElementById('btn-icc-modal-pdf');

    // Toast & Print
    dom.toast = document.getElementById('app-toast');
    dom.printSheet = document.getElementById('print-flight-log');
  }

  /* ========================================================================
     Time & Fuel Calculation Helpers
     ======================================================================== */
  function isValidHHMM(str) {
    return /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(str || '').trim());
  }

  function normalizeHHMMInput(raw) {
    const cleaned = String(raw || '').trim().replace(/[^0-9:]/g, '');
    if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(cleaned)) return cleaned;
    // Handle 4 digits: 1425 -> 14:25
    if (/^\d{4}$/.test(cleaned)) {
      const hh = cleaned.slice(0, 2);
      const mm = cleaned.slice(2, 4);
      if (Number(hh) < 24 && Number(mm) < 60) return `${hh}:${mm}`;
    }
    // Handle 3 digits on blur: 905 -> 09:05
    if (/^\d{3}$/.test(cleaned)) {
      const hh = `0${cleaned.slice(0, 1)}`;
      const mm = cleaned.slice(1, 3);
      if (Number(mm) < 60) return `${hh}:${mm}`;
    }
    // Handle H:MM on blur: 9:05 -> 09:05
    const shortColon = cleaned.match(/^(\d):([0-5]\d)$/);
    if (shortColon) {
      return `0${shortColon[1]}:${shortColon[2]}`;
    }
    return cleaned;
  }

  function hhmmToMinutes(hhmm) {
    if (!isValidHHMM(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function forwardDuration(startMins, endMins) {
    if (startMins === null || endMins === null) return null;
    return (endMins - startMins + 1440) % 1440;
  }

  /**
   * Circular signed variance (-720 to +719 minutes) to handle midnight 00:00Z schedule crossings
   * e.g. STD 23:50, OUT 00:15 => +25 mins late; STD 00:10, OUT 23:58 => -12 mins early
   */
  function signedScheduleVariance(schedMins, actualMins) {
    if (schedMins === null || actualMins === null) return null;
    return (((actualMins - schedMins + 720) % 1440) + 1440) % 1440 - 720;
  }

  function formatMinutesHHMM(mins) {
    if (mins === null || !Number.isFinite(mins)) return '--:--';
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatDelayDuration(mins) {
    if (mins === null || mins <= 0) return '0m';
    if (mins < 60) return `+${String(mins).padStart(2, '0')} mins`;
    return `+${mins} mins (${formatMinutesHHMM(mins)})`;
  }

  function parseFuelValue(val) {
    if (val === '' || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  const NUMBER_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  function formatNumber(num) {
    if (num === null || !Number.isFinite(num)) return '--';
    return NUMBER_FMT.format(Math.round(num));
  }

  /**
   * Compute derived OOOI durations, chronological warnings, delays, and fuel burns.
   */
  function computeDerivedMetrics(s) {
    const stdM = hhmmToMinutes(s.std);
    const staM = hhmmToMinutes(s.sta);
    const outM = hhmmToMinutes(s.out);
    const offM = hhmmToMinutes(s.off);
    const onM = hhmmToMinutes(s.on);
    const inM = hhmmToMinutes(s.in);

    const blockMins = forwardDuration(outM, inM);
    const blockRollover = outM !== null && inM !== null && inM < outM;

    const flightMins = forwardDuration(offM, onM);
    const flightRollover = offM !== null && onM !== null && onM < offM;

    const taxiOutMins = forwardDuration(outM, offM);
    const taxiInMins = forwardDuration(onM, inM);

    // Chronological validation accounting for legitimate 00:00Z midnight crossings
    const chronoWarnings = [];
    if (outM !== null && offM !== null && taxiOutMins > 360) {
      chronoWarnings.push(
        `Airborne (OFF ${s.off}Z) precedes Off-Chocks (OUT ${s.out}Z). Verify UTC sequence.`
      );
    }
    if (offM !== null && onM !== null && flightMins > 1200) {
      chronoWarnings.push(
        `Landed (ON ${s.on}Z) precedes Airborne (OFF ${s.off}Z). Verify UTC sequence.`
      );
    }
    if (onM !== null && inM !== null && taxiInMins > 360) {
      chronoWarnings.push(
        `On-Chocks (IN ${s.in}Z) precedes Landed (ON ${s.on}Z). Verify UTC sequence.`
      );
    }
    if (
      chronoWarnings.length === 0 &&
      taxiOutMins !== null &&
      flightMins !== null &&
      taxiInMins !== null &&
      (taxiOutMins + flightMins + taxiInMins >= 1440 || blockMins < flightMins)
    ) {
      chronoWarnings.push(
        `Block Time (${formatMinutesHHMM(blockMins)}) is shorter than Flight Time (${formatMinutesHHMM(flightMins)}) or total span exceeds 24h. Check OOOI sequence.`
      );
    }

    // Schedule variances & delay triggers
    const depVariance = signedScheduleVariance(stdM, outM);
    const arrVariance = signedScheduleVariance(staM, inM);
    // Delays are only declared on actual (non-plan) OUT / IN times
    const isDepDelayed = depVariance !== null && depVariance > 0 && !isPlan('out', s);
    const isArrDelayed = arrVariance !== null && arrVariance > 0 && !isPlan('in', s);
    // Arrival delay no larger than the departure delay = consequential: no own reason needed
    const isArrConsequential = isArrDelayed && isDepDelayed && arrVariance <= depVariance;

    // Fuel calculations & validation
    const fOffChocks = parseFuelValue(s.fuelOffChocks);
    const fTakeoff = parseFuelValue(s.fuelTakeoff);
    const fOnChocks = parseFuelValue(s.fuelOnChocks);
    const fLanding = parseFuelValue(s.fuelLanding);
    const fPlannedBlock = parseFuelValue(s.plannedBlockFuel);
    const fPlannedTrip = parseFuelValue(s.plannedTripFuel);

    const fuelErrors = [];
    if (fOffChocks !== null && fOffChocks < 0) {
      fuelErrors.push('Block Fuel cannot be negative.');
    }
    if (fTakeoff !== null && fTakeoff < 0) {
      fuelErrors.push('Takeoff Fuel cannot be negative.');
    }
    if (fOnChocks !== null && fOnChocks < 0) {
      fuelErrors.push('On-Chock Fuel cannot be negative.');
    }
    if (fOffChocks !== null && fTakeoff !== null && fTakeoff > fOffChocks) {
      fuelErrors.push(
        `Takeoff Fuel (${formatNumber(fTakeoff)} ${s.fuelUnit.toUpperCase()}) exceeds Off-Chocks Block Fuel (${formatNumber(fOffChocks)} ${s.fuelUnit.toUpperCase()}).`
      );
    }
    if (fLanding !== null && fLanding < 0) {
      fuelErrors.push('Landing Fuel cannot be negative.');
    }
    if (fTakeoff !== null && fLanding !== null && fLanding > fTakeoff) {
      fuelErrors.push(
        `Landing Fuel (${formatNumber(fLanding)} ${s.fuelUnit.toUpperCase()}) exceeds Takeoff Fuel (${formatNumber(fTakeoff)} ${s.fuelUnit.toUpperCase()}).`
      );
    }
    if (fLanding !== null && fOnChocks !== null && fOnChocks > fLanding) {
      fuelErrors.push(
        `On-Chocks Shutdown Fuel (${formatNumber(fOnChocks)} ${s.fuelUnit.toUpperCase()}) exceeds Landing Fuel (${formatNumber(fLanding)} ${s.fuelUnit.toUpperCase()}).`
      );
    }
    if (fLanding === null && fTakeoff !== null && fOnChocks !== null && fOnChocks > fTakeoff) {
      fuelErrors.push(
        `On-Chocks Shutdown Fuel (${formatNumber(fOnChocks)} ${s.fuelUnit.toUpperCase()}) exceeds Takeoff Fuel (${formatNumber(fTakeoff)} ${s.fuelUnit.toUpperCase()}).`
      );
    }

    const taxiFuel =
      fOffChocks !== null && fTakeoff !== null ? fOffChocks - fTakeoff : null;
    // Trip = T/O - Landing; records made before Landing Fuel existed fall back to T/O - On-Chocks
    const tripBurn =
      fTakeoff !== null && fLanding !== null
        ? fTakeoff - fLanding
        : fTakeoff !== null && fOnChocks !== null
        ? fTakeoff - fOnChocks
        : null;
    const taxiInFuel =
      fLanding !== null && fOnChocks !== null ? fLanding - fOnChocks : null;
    const blockFuelUsed =
      fOffChocks !== null && fOnChocks !== null ? fOffChocks - fOnChocks : null;

    const tripVsPlan =
      tripBurn !== null && fPlannedTrip !== null ? tripBurn - fPlannedTrip : null;
    const blockVsPlan =
      fOffChocks !== null && fPlannedBlock !== null ? fOffChocks - fPlannedBlock : null;

    return {
      blockMins,
      blockRollover,
      flightMins,
      flightRollover,
      taxiOutMins,
      taxiInMins,
      chronoWarnings,
      depVariance,
      arrVariance,
      isDepDelayed,
      isArrDelayed,
      isArrConsequential,
      fuelErrors,
      taxiFuel,
      taxiInFuel,
      tripBurn,
      blockFuelUsed,
      tripVsPlan,
      blockVsPlan
    };
  }

  /* ========================================================================
     Settings, Planned Times & Tab Helpers
     ======================================================================== */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (raw) {
        const saved = JSON.parse(raw);
        // Migrate single taxi fuel setting (earlier build) to taxi-out fuel
        if (saved && saved.taxiFuel !== undefined && saved.taxiOutFuel === undefined) {
          saved.taxiOutFuel = saved.taxiFuel;
        }
        if (saved) delete saved.taxiFuel;
        // One-time: blank taxi fuel settings from earlier builds take the new 200 / 100 KG defaults
        if (saved && !saved.taxiFuelDefaultsV2) {
          const kgUnit = !saved.taxiFuelUnit || saved.taxiFuelUnit === 'kg';
          if (kgUnit && (saved.taxiOutFuel === '' || saved.taxiOutFuel === null || saved.taxiOutFuel === undefined)) saved.taxiOutFuel = 200;
          if (kgUnit && (saved.taxiInFuel === '' || saved.taxiInFuel === null || saved.taxiInFuel === undefined)) saved.taxiInFuel = 100;
          saved.taxiFuelDefaultsV2 = true;
        }
        settings = Object.assign({}, DEFAULT_SETTINGS, saved);
        if (settings.taxiFuelUnit === 'lbs') {
          ['taxiOutFuel', 'taxiInFuel'].forEach((k) => {
            const v = parseFuelValue(settings[k]);
            if (v !== null) settings[k] = Math.round(v * KG_PER_LB);
          });
          settings.taxiFuelUnit = 'kg';
        }
      }
    } catch (err) {
      settings = Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
      if (dom.settingsStatus) dom.settingsStatus.textContent = `Saved on this device (${getCurrentUTCHHMM()}Z)`;
    } catch (err) {
      if (dom.settingsStatus) dom.settingsStatus.textContent = 'Could not save settings on this device';
    }
  }

  function syncSettingsUI() {
    dom.setTaxiOut.value = settings.taxiOutMins === '' ? '' : String(settings.taxiOutMins);
    dom.setTaxiIn.value = settings.taxiInMins === '' ? '' : String(settings.taxiInMins);
    dom.setTaxiOutFuel.value = settings.taxiOutFuel === '' ? '' : String(settings.taxiOutFuel);
    dom.setTaxiInFuel.value = settings.taxiInFuel === '' ? '' : String(settings.taxiInFuel);
    const isKg = settings.taxiFuelUnit !== 'lbs';
    dom.setTaxiFuelKg.setAttribute('aria-pressed', String(isKg));
    dom.setTaxiFuelLbs.setAttribute('aria-pressed', String(!isKg));
  }

  function settingMins(key) {
    const v = settings[key];
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }

  /** Std taxi fuel setting ('taxiOutFuel' | 'taxiInFuel') converted to the sector's fuel unit. */
  function stdFuelIn(key, unit) {
    const v = parseFuelValue(settings[key]);
    if (v === null || v < 0) return null;
    if ((settings.taxiFuelUnit || 'kg') === unit) return v;
    return unit === 'lbs' ? Math.round(v / KG_PER_LB) : Math.round(v * KG_PER_LB);
  }

  /** Taxi-out fuel for planning: Settings value, else the OFP taxi fuel. */
  function effectiveTaxiOutFuel(s) {
    const fromSetting = stdFuelIn('taxiOutFuel', s.fuelUnit);
    if (fromSetting !== null) return fromSetting;
    const ofp = parseFuelValue(s.plannedTaxiFuel);
    return ofp !== null && ofp >= 0 ? ofp : null;
  }

  function isPlan(key, s = state) {
    return Boolean(s.planFilled && s.planFilled[key]);
  }

  /**
   * Fill empty (or still-planned) OOOI & fuel boxes from the plan chain.
   * Each step builds on the box before it, whether that box is actual or planned,
   * so planned values ripple forward as the pilot enters actuals.
   */
  function applyPlanFill() {
    if (state.isClosed) return;
    if (!state.planFilled) state.planFilled = {};
    const pf = state.planFilled;
    const fill = (key, planVal) => {
      const empty = state[key] === '' || state[key] === null || state[key] === undefined;
      if (!empty && !pf[key]) return; // pilot actual: never overwrite
      if (planVal !== null && planVal !== undefined) {
        state[key] = String(planVal);
        pf[key] = true;
      } else if (pf[key]) {
        state[key] = '';
        pf[key] = false;
      }
    };

    const tOut = settingMins('taxiOutMins');
    const tIn = settingMins('taxiInMins');
    const flt = isValidHHMM(state.plannedFlightTime) ? hhmmToMinutes(state.plannedFlightTime) : null;

    fill('out', isValidHHMM(state.std) ? state.std : null);
    fill('off', isValidHHMM(state.out) && tOut !== null ? clockPlus(state.out, tOut).hhmm : null);
    fill('on', isValidHHMM(state.off) && flt !== null ? clockPlus(state.off, flt).hhmm : null);
    fill('in', isValidHHMM(state.on) && tIn !== null ? clockPlus(state.on, tIn).hhmm : null);

    const nonNeg = (v) => (v !== null && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
    const blk = parseFuelValue(state.plannedBlockFuel);
    fill('fuelOffChocks', nonNeg(blk));
    const off = parseFuelValue(state.fuelOffChocks);
    const taxiOut = effectiveTaxiOutFuel(state);
    fill('fuelTakeoff', off !== null && taxiOut !== null ? nonNeg(off - taxiOut) : null);
    const to = parseFuelValue(state.fuelTakeoff);
    const trip = parseFuelValue(state.plannedTripFuel);
    fill('fuelLanding', to !== null && trip !== null ? nonNeg(to - trip) : null);
    const ldg = parseFuelValue(state.fuelLanding);
    const taxiIn = stdFuelIn('taxiInFuel', state.fuelUnit);
    fill('fuelOnChocks', ldg !== null && taxiIn !== null ? nonNeg(ldg - taxiIn) : null);
  }

  /** Mirror planned values into their inputs (greyed) and show the PLAN badges. */
  function renderPlanState() {
    const inputs = {
      out: dom.oooiOut,
      off: dom.oooiOff,
      on: dom.oooiOn,
      in: dom.oooiIn,
      fuelOffChocks: dom.fuelOffChocks,
      fuelTakeoff: dom.fuelTakeoff,
      fuelLanding: dom.fuelLanding,
      fuelOnChocks: dom.fuelOnChocks
    };
    PLAN_KEYS.forEach((key) => {
      const el = inputs[key];
      const planned = isPlan(key);
      if (planned && document.activeElement !== el) el.value = state[key] || '';
      if (!planned && state[key] === '' && document.activeElement !== el) el.value = '';
      el.classList.toggle('is-plan', planned);
      const badge = document.querySelector(`[data-plan-confirm="${key}"]`);
      if (badge) badge.hidden = !planned || state.isClosed;
    });
    // Explain why On-Chocks has no plan when Taxi-In Fuel is not set
    const needsTaxiIn =
      !isPlan('fuelOnChocks') && parseFuelValue(state.fuelLanding) !== null && stdFuelIn('taxiInFuel', state.fuelUnit) === null;
    dom.fuelOnChocks.placeholder = needsTaxiIn ? 'Set Taxi-In Fuel (Settings)' : 'Actual';
  }

  function confirmPlan(key) {
    if (state.isClosed || !isPlan(key)) return;
    state.planFilled[key] = false;
    recalculateAndRender();
    saveActiveFlight();
  }

  const TIME_PLAN_KEYS = ['out', 'off', 'on', 'in'];
  const FUEL_PLAN_KEYS = ['fuelOffChocks', 'fuelTakeoff', 'fuelLanding', 'fuelOnChocks'];

  /** Put a group of boxes back into PLAN mode (asks first if any hold entered values). */
  function resetToPlan(keys, label) {
    if (state.isClosed) return;
    const entered = keys.filter((k) => !isPlan(k) && state[k] !== '' && state[k] !== null && state[k] !== undefined);
    if (entered.length) {
      const ok = window.confirm(
        `Replace your entered ${entered.map((k) => PLAN_LABELS[k]).join(', ')} with planned values?`
      );
      if (!ok) return;
    }
    keys.forEach((k) => {
      state[k] = '';
      if (state.planFilled) state.planFilled[k] = false;
    });
    recalculateAndRender();
    saveActiveFlight();
    const filled = keys.filter((k) => isPlan(k)).length;
    showToast(filled ? `${label} reset to plan.` : `${label}: no plan available yet (parse an OFP / check Settings).`);
  }

  /** After a Settings change, report which planned boxes moved (or why none could). */
  function reportPlanRecalc(keys, before) {
    let msg;
    let toast = false;
    if (state.isClosed) {
      msg = 'Saved. This sector is closed \u2014 unlock it to recalculate its plan.';
      toast = true;
    } else {
      const changed = keys.filter((k) => isPlan(k) && state[k] !== before[k]).map((k) => PLAN_LABELS[k]);
      const entered = keys
        .filter((k) => !isPlan(k) && state[k] !== '' && state[k] !== null && state[k] !== undefined)
        .map((k) => PLAN_LABELS[k]);
      if (changed.length) {
        msg = `Saved. Plan recalculated: ${changed.join(', ')}.`;
      } else if (entered.length) {
        msg = `Saved. ${entered.join(', ')} ${entered.length === 1 ? 'holds an entered value' : 'hold entered values'} \u2014 use \u21BA Reset to plan on OOOI & Fuel to recalculate.`;
        toast = true;
      } else {
        msg = `Saved on this device (${getCurrentUTCHHMM()}Z)`;
      }
    }
    if (dom.settingsStatus) dom.settingsStatus.textContent = msg;
    if (toast) showToast(msg);
  }

  function markActual(key) {
    if (state.planFilled && state.planFilled[key]) state.planFilled[key] = false;
  }

  function delayEntriesKey(kind) {
    return kind === 'arr' ? 'arrDelayEntries' : 'depDelayEntries';
  }

  function delayRemarksKey(kind) {
    return kind === 'arr' ? 'arrDelayRemarks' : 'depDelayRemarks';
  }

  function normalizeDelayTime(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length === 4) {
      const hh = Number(digits.slice(0, 2));
      const mm = Number(digits.slice(2, 4));
      if (hh < 24 && mm < 60) return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
    }
    return String(raw || '').trim();
  }

  function formatDelayTimeCompactZ(raw) {
    const norm = normalizeDelayTime(raw);
    const m = norm.match(/^(\d{2}):(\d{2})$/);
    if (m) return `${m[1]}${m[2]}Z`;
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 4) return `${digits}Z`;
    return norm ? `${norm.replace(/Z$/i, '')}Z` : '';
  }

  function ensureDelayEntries(kind) {
    const eKey = delayEntriesKey(kind);
    const rKey = delayRemarksKey(kind);
    if (!Array.isArray(state[eKey]) || state[eKey].length === 0) {
      const legacy = String(state[rKey] || '').trim().toUpperCase();
      state[eKey] = [{ mainReason: legacy, subReason: '', time: '' }];
    } else {
      // Migrate earlier { reason, time } entries cleanly
      state[eKey] = state[eKey].map((e) => ({
        mainReason: String(e.mainReason !== undefined ? e.mainReason : e.reason || '').toUpperCase(),
        subReason: String(e.subReason || '').toUpperCase(),
        time: String(e.time || '')
      }));
    }
    return state[eKey];
  }

  function formatDelayEntriesSummary(entries) {
    const filled = (entries || []).filter(
      (e) => e && (String(e.mainReason || e.reason || '').trim() || String(e.subReason || '').trim() || String(e.time || '').trim())
    );
    if (!filled.length) return '';
    return filled
      .map((e, idx) => {
        const main = String(e.mainReason !== undefined ? e.mainReason : e.reason || '').trim().toUpperCase();
        const sub = String(e.subReason || '').trim().toUpperCase();
        const tTag = formatDelayTimeCompactZ(e.time);
        const subWithTime = [sub, tTag ? `@${tTag}` : ''].filter(Boolean).join(' ');
        const body = main && subWithTime ? `${main} \u2014 ${subWithTime}` : main || subWithTime;
        return `${idx + 1}. ${body}`;
      })
      .join(' | ');
  }

  function syncDelayRemarksFromEntries(kind) {
    const eKey = delayEntriesKey(kind);
    const rKey = delayRemarksKey(kind);
    state[rKey] = formatDelayEntriesSummary(state[eKey]);
  }

  function renderDelayEntriesList(kind) {
    const listEl = kind === 'arr' ? dom.arrDelayList : dom.depDelayList;
    const addBtn = kind === 'arr' ? dom.btnAddArrDelay : dom.btnAddDepDelay;
    if (!listEl) return;
    const entries = ensureDelayEntries(kind);
    const locked = Boolean(state.isClosed);
    const mainPh =
      kind === 'arr'
        ? 'E.G., HOLDING / GATE OCCUPIED'
        : 'E.G., LATE COMPLETION PAX BOARDING';
    const subPh =
      kind === 'arr'
        ? 'E.G., BAY ASSIGNED'
        : 'E.G., DOOR CLOSED / TOW TRUCK ARRIVE';

    listEl.innerHTML = entries
      .map(
        (entry, idx) => `
      <div class="delay-entry-card" data-delay-kind="${kind}" data-delay-idx="${idx}">
        <div class="delay-entry-head">
          <span class="delay-entry-num mono">DELAY ${idx + 1}</span>
          ${
            entries.length > 1
              ? `<button type="button" class="btn btn-sm delay-entry-remove" data-delay-remove="${idx}" aria-label="Remove delay ${idx + 1}" title="Remove" ${locked ? 'disabled' : ''}>&times;</button>`
              : ''
          }
        </div>
        <div class="delay-entry-field">
          <span class="delay-entry-lbl">Main Reason</span>
          <input
            type="text"
            class="input-control uppercase-input delay-entry-reason"
            data-delay-field="mainReason"
            value="${escapeHtml(entry.mainReason || '')}"
            placeholder="${escapeHtml(mainPh)}"
            maxlength="140"
            autocomplete="off"
            ${locked ? 'disabled' : ''}
          >
        </div>
        <div class="delay-entry-field">
          <span class="delay-entry-lbl">Sub Reason &amp; Time (UTC)</span>
          <div class="delay-entry-sub-row">
            <input
              type="text"
              class="input-control uppercase-input delay-entry-sub"
              data-delay-field="subReason"
              value="${escapeHtml(entry.subReason || '')}"
              placeholder="${escapeHtml(subPh)}"
              maxlength="140"
              autocomplete="off"
              ${locked ? 'disabled' : ''}
            >
            <div class="delay-entry-time-wrap">
              <span class="delay-entry-at mono">@</span>
              <input
                type="text"
                class="input-control mono delay-entry-time"
                data-delay-field="time"
                value="${escapeHtml(entry.time || '')}"
                placeholder="0030"
                inputmode="numeric"
                maxlength="5"
                autocomplete="off"
                aria-label="Delay ${idx + 1} UTC time"
                ${locked ? 'disabled' : ''}
              >
              <span class="delay-entry-z mono">Z</span>
              <button type="button" class="btn btn-sm delay-entry-now mono" data-delay-now="${idx}" title="Stamp current UTC time" ${locked ? 'disabled' : ''}>NOW</button>
            </div>
          </div>
        </div>
      </div>`
      )
      .join('');

    if (addBtn) addBtn.disabled = locked;
  }

  function bindDelayEntriesList(kind) {
    const listEl = kind === 'arr' ? dom.arrDelayList : dom.depDelayList;
    const addBtn = kind === 'arr' ? dom.btnAddArrDelay : dom.btnAddDepDelay;
    if (!listEl) return;

    listEl.addEventListener('input', (e) => {
      if (state.isClosed) return;
      const input = e.target.closest('[data-delay-field]');
      if (!input) return;
      const card = input.closest('.delay-entry-card');
      if (!card) return;
      const idx = Number(card.getAttribute('data-delay-idx'));
      const field = input.getAttribute('data-delay-field');
      const entries = ensureDelayEntries(kind);
      if (!entries[idx]) return;
      if (field === 'mainReason' || field === 'subReason') {
        const pos = input.selectionStart;
        const upper = input.value.toUpperCase();
        if (input.value !== upper) {
          input.value = upper;
          if (pos !== null) {
            try { input.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
          }
        }
        entries[idx][field] = upper;
      } else {
        entries[idx][field] = input.value;
      }
      input.classList.remove('is-invalid');
      syncDelayRemarksFromEntries(kind);
      recalculateAndRender();
      saveActiveFlight();
    });

    listEl.addEventListener('focusout', (e) => {
      const input = e.target.closest('[data-delay-field="time"]');
      if (!input) return;
      const card = input.closest('.delay-entry-card');
      if (!card) return;
      const idx = Number(card.getAttribute('data-delay-idx'));
      const entries = ensureDelayEntries(kind);
      if (!entries[idx]) return;
      const norm = normalizeDelayTime(input.value);
      if (norm !== input.value) {
        input.value = norm;
        entries[idx].time = norm;
        syncDelayRemarksFromEntries(kind);
        recalculateAndRender();
        saveActiveFlight();
      }
    });

    listEl.addEventListener('click', (e) => {
      if (state.isClosed) return;
      const nowBtn = e.target.closest('[data-delay-now]');
      if (nowBtn) {
        const idx = Number(nowBtn.getAttribute('data-delay-now'));
        const entries = ensureDelayEntries(kind);
        if (!entries[idx]) return;
        entries[idx].time = getCurrentUTCHHMM();
        syncDelayRemarksFromEntries(kind);
        renderDelayEntriesList(kind);
        recalculateAndRender();
        saveActiveFlight();
        return;
      }
      const remBtn = e.target.closest('[data-delay-remove]');
      if (remBtn) {
        const idx = Number(remBtn.getAttribute('data-delay-remove'));
        const entries = ensureDelayEntries(kind);
        if (entries.length <= 1) return;
        entries.splice(idx, 1);
        syncDelayRemarksFromEntries(kind);
        renderDelayEntriesList(kind);
        recalculateAndRender();
        saveActiveFlight();
      }
    });

    if (addBtn) {
      addBtn.addEventListener('click', () => {
        if (state.isClosed) return;
        const entries = ensureDelayEntries(kind);
        entries.push({ mainReason: '', subReason: '', time: '' });
        renderDelayEntriesList(kind);
        const inputs = listEl.querySelectorAll('.delay-entry-reason');
        if (inputs.length) inputs[inputs.length - 1].focus();
      });
    }
  }

  function openDelayModal(kind) {
    if (kind !== 'dep' && kind !== 'arr') return;
    dom.depDelayCard.hidden = kind !== 'dep';
    dom.arrDelayCard.hidden = kind !== 'arr';
    renderDelayEntriesList(kind);
    dom.delayModal.hidden = false;
    dom.delayModal.setAttribute('data-kind', kind);
    const listEl = kind === 'dep' ? dom.depDelayList : dom.arrDelayList;
    const firstInput = listEl && listEl.querySelector('.delay-entry-reason');
    if (firstInput) setTimeout(() => firstInput.focus(), 0);
  }

  function closeDelayModal() {
    if (dom.delayModal.hidden) return;
    const kind = dom.delayModal.getAttribute('data-kind');
    dom.delayModal.hidden = true;
    const chip = kind === 'arr' ? dom.arrDelayChip : dom.depDelayChip;
    if (chip && !chip.hidden) chip.focus();
  }

  /** OFP/scheduled block time if present, else STA - STD, else Flight Time + std Taxi-Out + std Taxi-In (flagged est). */
  function resolvePlannedBlock(s) {
    if (isValidHHMM(s.plannedBlockTime)) return { mins: hhmmToMinutes(s.plannedBlockTime), est: false };
    if (isValidHHMM(s.std) && isValidHHMM(s.sta)) {
      return { mins: forwardDuration(hhmmToMinutes(s.std), hhmmToMinutes(s.sta)), est: false };
    }
    const f = isValidHHMM(s.plannedFlightTime) ? hhmmToMinutes(s.plannedFlightTime) : null;
    const tOut = settingMins('taxiOutMins');
    const tIn = settingMins('taxiInMins');
    if (f !== null && tOut !== null && tIn !== null) return { mins: f + tOut + tIn, est: true };
    return null;
  }

  function signedMins(delta) {
    if (delta === 0) return '\u00B10m';
    return `${delta > 0 ? '+' : '-'}${Math.abs(delta)}m`;
  }

  function durationWords(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const parts = [];
    if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
    if (m || !h) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
    return parts.join(' ');
  }

  function clockPlus(hhmm, deltaMins) {
    const total = hhmmToMinutes(hhmm) + deltaMins;
    const wrapped = ((total % 1440) + 1440) % 1440;
    return { hhmm: formatMinutesHHMM(wrapped), nextDay: total >= 1440 };
  }

  function switchTab(name, { focusTab = false, persist = true, scroll = true } = {}) {
    if (!TAB_ORDER.includes(name)) name = 'ofp';
    TAB_ORDER.forEach((t) => {
      const btn = document.getElementById(`tabbtn-${t}`);
      const pane = document.getElementById(`tab-${t}`);
      const on = t === name;
      if (btn) {
        btn.setAttribute('aria-selected', String(on));
        btn.tabIndex = on ? 0 : -1;
        if (on && focusTab) btn.focus();
      }
      if (pane) pane.hidden = !on;
    });
    if (activeTab === 'roster' && name !== 'roster') renderLimitChip(); // roster or its settings may have changed
    if (window.FltSync) window.FltSync.changed();
    activeTab = name;
    if (name === 'summary' && typeof renderDaySummary === 'function') renderDaySummary();
    if (name === 'settings' && typeof renderStorageUsage === 'function') renderStorageUsage();
    if (name === 'roster' && window.RosterApp) window.RosterApp.refresh();
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEYS.TAB, name);
      } catch (err) {
        /* per-viewer convenience only */
      }
    }
    if (scroll) window.scrollTo({ top: 0 });
  }

  function restoreActiveTab() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEYS.TAB);
    } catch (err) {
      saved = null;
    }
    if (saved === 'crew') saved = 'flight'; // crew details now live on the Flight tab
    switchTab(saved || 'ofp', { persist: false, scroll: false });
  }

  function tabLabelFor(el) {
    const pane = el && el.closest ? el.closest('.tab-pane') : null;
    return pane ? pane.getAttribute('data-tab-label') : 'Form';
  }

  function jumpToField(el) {
    if (!el) return;
    const pane = el.closest('.tab-pane');
    if (pane) switchTab(pane.id.replace('tab-', ''), { scroll: false });
    const collapsedPanel = el.closest('.panel.is-collapsed');
    if (collapsedPanel) {
      const btn = collapsedPanel.querySelector(':scope > .panel-header .panel-collapse-btn, :scope > .panel-header #btn-pa-collapse');
      if (btn) btn.click();
    }
    if (el.closest('#delay-modal')) {
      openDelayModal(el.closest('#arr-delay-card') ? 'arr' : 'dep');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
    const target = el.closest('.field-group') || el;
    target.classList.remove('jump-flash');
    void target.offsetWidth; // restart animation
    target.classList.add('jump-flash');
    setTimeout(() => target.classList.remove('jump-flash'), 1500);
  }

  const PLAN_INPUT_IDS = {
    out: 'oooi-out',
    off: 'oooi-off',
    on: 'oooi-on',
    in: 'oooi-in',
    fuelOffChocks: 'fuel-off-chocks',
    fuelTakeoff: 'fuel-takeoff',
    fuelLanding: 'fuel-landing',
    fuelOnChocks: 'fuel-on-chocks'
  };

  /** Tappable rows that jump to the field each item refers to. */
  function outstandingListHtml(items, cls) {
    const rows = items
      .map((e) => {
        const id = e.el && e.el.id ? e.el.id : '';
        const go = id ? `<span class="oi-go">${escapeHtml(tabLabelFor(e.el))} \u203A</span>` : '';
        return `<li><button type="button" class="outstanding-item ${cls}" ${id ? `data-jump-id="${escapeHtml(id)}"` : 'disabled'}><span>${escapeHtml(e.message)}</span>${go}</button></li>`;
      })
      .join('');
    return `<ul class="outstanding-list">${rows}</ul>`;
  }

  function intOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }

  function pobInfo(rec) {
    const crew = intOrNull(rec.crewCount);
    const pax = intOrNull(rec.paxCount);
    return { crew, pax, pob: crew !== null && pax !== null ? crew + pax : null };
  }

  function renderPob() {
    const { crew, pax, pob } = pobInfo(state);
    dom.crewPob.textContent = pob !== null ? String(pob) : crew === null && pax === null ? '--' : 'Enter both';
  }

  /** "NAME (S/N 123, Lic ABC)" with empty parts omitted. */
  function crewLine(name, sn, lic) {
    const extras = [sn ? `S/N ${sn}` : '', lic ? `Lic ${lic}` : ''].filter(Boolean).join(', ');
    if (!name && !extras) return '';
    return `${name || '--'}${extras ? ` (${extras})` : ''}`;
  }

  function hasThirdCrew(rec) {
    return Boolean(rec && (String(rec.thirdCrewName || '').trim() || String(rec.thirdCrewStaffNo || '').trim()));
  }

  const OTHER_CREW_ROLE_LABELS = { SNY: 'SNY', SFP: 'SFP', CHECKER: 'CHECKER', OBS: 'OBS' };

  /** Other Crew role, mapping values saved by earlier builds (CAPT / FO / SO). */
  function otherCrewRole(v) {
    const r = String(v || '').toUpperCase();
    if (OTHER_CREW_ROLE_LABELS[r]) return r;
    if (['CAPT', 'CPT', 'TRI', 'TRE'].includes(r)) return 'CHECKER';
    if (['FO', 'SFO', 'SO'].includes(r)) return 'SNY';
    return r ? 'OBS' : 'SNY';
  }

  function thirdCrewLabel(rec) {
    const name = String(rec.thirdCrewName || '').trim() || '--';
    const sn = String(rec.thirdCrewStaffNo || '').trim();
    return `${name} (${OTHER_CREW_ROLE_LABELS[otherCrewRole(rec.thirdCrewRank)]}${sn ? `, S/N ${sn}` : ''})`;
  }

  function normalizeThirdRank(rank) {
    return otherCrewRole(rank);
  }

  function renderThirdCrewVisibility() {
    const show = Boolean(state.thirdCrewShown || hasThirdCrew(state));
    (dom.thirdCrewRows || []).forEach((el) => {
      el.hidden = !show;
    });
    if (dom.btnAddThirdCrew) dom.btnAddThirdCrew.hidden = show;
  }

  function addThirdCrew() {
    if (state.isClosed) return;
    state.thirdCrewShown = true;
    if (!state.thirdCrewRank) state.thirdCrewRank = 'SNY';
    const n = intOrNull(String(state.crewCount));
    let note = '';
    if (n !== null) {
      state.crewCount = n + 1;
      note = ` Crew count ${n} \u2192 ${n + 1}.`;
    }
    syncInputsFromState();
    recalculateAndRender();
    saveActiveFlight();
    if (dom.crewInputs.thirdCrewName) dom.crewInputs.thirdCrewName.focus();
    showToast(`Other crew added.${note}`);
  }

  function removeThirdCrew() {
    if (state.isClosed) return;
    const had = hasThirdCrew(state) || state.thirdCrewShown;
    state.thirdCrewName = '';
    state.thirdCrewStaffNo = '';
    state.thirdCrewRank = '';
    state.thirdCrewShown = false;
    const n = intOrNull(String(state.crewCount));
    let note = '';
    if (had && n !== null && n > 0) {
      state.crewCount = n - 1;
      note = ` Crew count ${n} \u2192 ${n - 1}.`;
    }
    syncInputsFromState();
    recalculateAndRender();
    saveActiveFlight();
    showToast(`Other crew removed.${note}`);
  }

  /** Generic prompt dialog; resolves with the chosen button value, or 'cancel'. */
  function askChoice({ title, message, buttons, extraHtml }) {
    return new Promise((resolve) => {
      if (!dom.askModal) {
        resolve('cancel');
        return;
      }
      dom.askTitle.textContent = title || '';
      dom.askMsg.textContent = message || '';
      const extraEl = document.getElementById('ask-extra');
      if (extraEl) {
        extraEl.innerHTML = extraHtml || '';
        extraEl.hidden = !extraHtml;
      }
      dom.askActions.innerHTML = '';
      const done = (value) => {
        dom.askModal.hidden = true;
        dom.askModal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKey, true);
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          done('cancel');
        }
      };
      const onBackdrop = (e) => {
        if (e.target.closest('[data-ask-cancel]')) done('cancel');
      };
      (buttons || []).forEach((b) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `btn btn-lg${b.danger ? ' btn-danger' : b.primary ? ' btn-primary' : ''}`;
        el.textContent = b.label;
        el.addEventListener('click', () => done(b.value));
        dom.askActions.appendChild(el);
      });
      dom.askModal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKey, true);
      dom.askModal.hidden = false;
      setTimeout(() => {
        // Keep the top of a long box (warnings) in view: focus must not scroll down to the buttons
        const first = dom.askActions.querySelector('.btn');
        if (first) first.focus({ preventScroll: true });
        const panel = dom.askModal.querySelector('.choice-modal-panel');
        if (panel) panel.scrollTop = 0;
      }, 0);
    });
  }

  function sectorRouteLabel(sec) {
    return `${sec.depIata || sec.depIcao || '---'}\u2192${sec.arrIata || sec.arrIcao || '---'}`;
  }

  /** After Close Flight: offer to move to the next sector / day / summary. */
  /* ---- Live cumulative limits (OM-A 7.5.16 / 7.5.17): refreshed every time a flight is closed ---- */
  function currentLimits() {
    try {
      const E = window.RosterEngine;
      if (!E || !E.limitStatus) return null;
      E.loadStore();
      return E.limitStatus(Date.now());
    } catch (err) {
      console.warn('Cumulative limits unavailable:', err);
      return null;
    }
  }

  const limitDay = (iso) => {
    const [, m, d] = iso.split('-').map(Number);
    return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`;
  };

  /** Window a limit covers, e.g. "16 – 22 Dec", "25 Nov – 22 Dec", "1 Dec 2025 – 30 Nov 2026". */
  const limitPeriod = (from, to) => {
    if (from.slice(0, 4) !== to.slice(0, 4)) return `${limitDay(from)} ${from.slice(0, 4)} \u2013 ${limitDay(to)} ${to.slice(0, 4)}`;
    return from.slice(0, 7) === to.slice(0, 7) ? `${+from.slice(8)} \u2013 ${limitDay(to)}` : `${limitDay(from)} \u2013 ${limitDay(to)}`;
  };

  const LIMIT_RULES = {
    d7: ['7.5.17(1)a', '55 h duty in any 7 consecutive days'],
    d14: ['7.5.17(1)b', '95 h duty in any 14 consecutive days'],
    d28: ['7.5.17(1)c', '190 h duty in any 28 consecutive days'],
    fh28: ['7.5.16(1)a', '100 h flying in 28 days, checked at the start of each flight'],
    fh12: ['7.5.16(1)b', '1000 h flying in 12 months, to the end of last month']
  };
  function limitsHtml(L) {
    if (!L) return '';
    const hm = formatMinutesHHMM;
    const signed = (mins) => (mins < 0 ? `\u2212${hm(-mins)}` : hm(mins));
    const word = { over: 'OVER', near: 'NEAR', ok: 'OK', unknown: 'INCOMPLETE' };
    const rows = L.rows
      .map(
        (r) => `<tr class="is-${r.level}">
          <th scope="row">${escapeHtml(r.label)}<span class="limit-period">${limitPeriod(r.from, r.to)}</span><span class="limit-period">OM-A ${LIMIT_RULES[r.key][0]}</span><span class="limit-state">${r.aheadOver && r.level !== 'over' ? 'OVER AHEAD' : word[r.level]}${r.complete || r.level === 'unknown' ? '' : ' \u2022 INCOMPLETE'}</span></th>
          <td class="mono">${hm(r.now)}<span class="limit-of">/ ${hm(r.limit)}</span></td>
          <td class="mono">${r.complete || r.left < 0 ? signed(r.left) : '--'}</td>
          <td class="mono">${r.ahead ? `<span${r.aheadOver ? ' class="limit-ahead-over"' : ''}>${hm(r.ahead.mins)}</span><span class="limit-peak-date">${limitDay(r.ahead.date)}</span>` : '--'}</td>
        </tr>`
      )
      .join('');
    const notes = [];
    L.rows.forEach((r) => {
      const total = r.level === 'over' ? r.now : r.aheadOver ? r.ahead.mins : null;
      if (total !== null) notes.push(`${r.label} OVER: ${hm(total)}${r.level === 'over' ? '' : ` on ${limitDay(r.ahead.date)}`} against ${LIMIT_RULES[r.key][1]} (OM-A ${LIMIT_RULES[r.key][0]}).`);
    });
    if (L.rows.some((r) => !r.complete)) notes.push('INCOMPLETE: a roster month is not loaded, so the real total may be higher. Load it in ROST.');
    if (L.assumed) notes.push(`${L.assumed} past sector${L.assumed === 1 ? '' : 's'} not closed here: roster times used.`);
    if (L.rows[0].now > L.rows[0].limit) notes.push('Duty 7 days may reach 60:00 only for unforeseen delays once the rostered series has begun (OM-A 7.5.17(1)a).');
    if (window.FltSync && window.FltSync.connected()) notes.push(`${window.FltSync.summary()}. Flights closed on another device count only once synced.`);
    return `<div class="limit-box"><table class="limit-table"><thead><tr><th>Limits to ${limitDay(L.today)}</th><th>Now</th><th>Left</th><th>Peak ahead</th></tr></thead><tbody>${rows}</tbody></table>${notes
      .map((n) => `<p class="limit-note">${escapeHtml(n)}</p>`)
      .join('')}</div>`;
  }

  /* ---- Header alert icon: every open warning and caution in one place ---- */
  let rosterAlerts = [];
  let storagePct = null;
  let alertsTimer = null;
  let alertsStale = true;

  /** Recount soon (many edits in a row give one recount). `roster` = the roster or closed flights changed. */
  function refreshAlerts(roster) {
    if (roster) alertsStale = true;
    clearTimeout(alertsTimer);
    alertsTimer = setTimeout(renderAlertIcon, 300);
  }

  function collectAlerts() {
    if (alertsStale) {
      rosterAlerts = [];
      const fail = (err, what) => {
        console.warn(`${what} check failed:`, err);
        rosterAlerts.push({ lv: 'caution', panel: 'panel-roster-import', html: `<b>${what} check did not run.</b> No warning here does not mean none exists.` });
      };
      const E = window.RosterEngine;
      if (E && E.alerts) {
        try {
          E.loadStore();
          rosterAlerts = E.alerts(Date.now());
        } catch (err) {
          fail(err, 'Rest and days-off');
        }
        try {
          const L = E.limitStatus(Date.now());
          (L ? L.rows : []).forEach((r) => {
            const [ref, rule] = LIMIT_RULES[r.key];
            const over = r.level === 'over' || r.aheadOver;
            if (!over && r.level !== 'near') return;
            const ahead = r.level !== 'over' && r.ahead && r.ahead.mins > r.now;
            rosterAlerts.push({
              lv: over ? 'warning' : 'caution',
              limits: true,
              html: `<b>${escapeHtml(r.label)} ${over ? 'over the limit' : 'near the limit'}.</b> ${formatMinutesHHMM(ahead ? r.ahead.mins : r.now)}${ahead ? ` on ${limitDay(r.ahead.date)}` : ' now'}. Limit: ${rule}. <span class="oma-ref">OM-A ${ref}</span>`
            });
          });
          if (L && L.hasRoster && L.rows.some((r) => r.key !== 'fh12' && !r.complete)) {
            rosterAlerts.push({ lv: 'caution', panel: 'panel-roster-import', html: '<b>A roster month is missing.</b> Your 7, 14 and 28 day totals may be too low. Load last month\'s roster.' });
          }
        } catch (err) {
          fail(err, 'Duty limits');
        }
      }
      alertsStale = false;
    }
    const out = [];
    // The flight and duty open now
    if (!state.isClosed) {
      const m = computeDerivedMetrics(state);
      const flt = escapeHtml(state.flightNumber || 'Current flight');
      m.chronoWarnings.forEach((w) => out.push({ lv: 'warning', tab: 'oooi', html: `<b>${flt} times.</b> ${escapeHtml(w)}` }));
      m.fuelErrors.forEach((w) => out.push({ lv: 'warning', tab: 'oooi', html: `<b>${flt} fuel.</b> ${escapeHtml(w)}` }));
    }
    const day = dutyDay && dutyDay.days ? dutyDay.days[dutyDay.activeDayIndex] : null;
    const duty = day ? computeDutyTime(day, 'FC') : null;
    const f = duty && duty.ftl && duty.ftl.ok ? duty.ftl : null;
    if (f && f.fdpMarginMins < 0) {
      out.push({ lv: 'warning', tab: 'oooi', html: `<b>FDP over by ${formatMinutesHHMM(-f.fdpMarginMins)} on this duty.</b> Maximum ${formatMinutesHHMM(f.allowableFdpMins)}. PIC discretion and a report are needed. <span class="oma-ref">OM-A 7.5.8, 7.5.13</span>` });
    }
    const sy = window.FltSync && window.FltSync.connected() ? window.FltSync.status() : null;
    if (sy && ['error', 'deletes'].includes(sy.level)) {
      out.push({ lv: 'caution', panel: 'panel-settings-sync', html: `<b>${sy.level === 'deletes' ? 'Sync needs your decision' : 'Sync has stopped'}.</b> ${escapeHtml(sy.text || '')}` });
    }
    if (storagePct !== null && storagePct >= 60) {
      out.push({ lv: storagePct >= 85 ? 'warning' : 'caution', tab: 'settings', html: `<b>Flight data is ${Math.round(storagePct)}% of the 20 MB limit.</b> Export History, then delete old entries.` });
    }
    const all = out.concat(rosterAlerts);
    return all.filter((a) => a.lv === 'warning').concat(all.filter((a) => a.lv !== 'warning'));
  }

  function renderAlertIcon() {
    const btn = document.getElementById('btn-alerts');
    if (!btn) return [];
    let list = [];
    let failed = false;
    try {
      list = collectAlerts();
    } catch (err) {
      console.warn('Alert check failed:', err);
      failed = true;
      list = [{ lv: 'caution', tab: 'summary', html: '<b>The warning check did not run.</b> No warning here does not mean none exists.' }];
    }
    const w = list.filter((a) => a.lv === 'warning').length;
    const c = list.length - w;
    btn.className = `btn btn-alerts ${w ? 'is-warning' : c ? 'is-caution' : 'is-clear'}`;
    const badge = document.getElementById('alerts-count');
    badge.hidden = !list.length;
    badge.textContent = list.length > 99 ? '99' : String(list.length);
    const say = failed ? 'check did not run' : list.length ? [w ? `${w} warning${w === 1 ? '' : 's'}` : '', c ? `${c} caution${c === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') : 'none';
    btn.setAttribute('aria-label', `Warnings and cautions: ${say}`);
    btn.title = `Warnings and cautions: ${say}`;
    return list;
  }

  async function openAlerts() {
    alertsStale = true;
    const list = renderAlertIcon();
    const w = list.filter((a) => a.lv === 'warning').length;
    const c = list.length - w;
    const rosterLoaded = !!(window.RosterEngine && Object.keys(window.RosterEngine.loadStore().rosters || {}).length);
    const extraHtml = list
      .map((a, i) => `<div class="rst-callout is-${a.lv}"><span class="alert-word">${a.lv === 'warning' ? 'WARNING' : 'CAUTION'}</span>${a.html}<button type="button" class="btn btn-sm alert-go" data-alert-go="${i}">Show</button></div>`)
      .join('');
    const picked = askChoice({
      title: 'Warnings & Cautions',
      message: `${list.length ? `${w} warning${w === 1 ? '' : 's'}, ${c} caution${c === 1 ? '' : 's'}.` : 'None open.'}${rosterLoaded ? '' : ' No roster is loaded, so rest, days off and duty limits are not checked.'}`,
      extraHtml,
      buttons: [{ label: 'Close', value: 'cancel', primary: true }]
    });
    const box = document.getElementById('ask-extra');
    let go = null;
    const onGo = (e) => {
      const b = e.target.closest('[data-alert-go]');
      if (!b) return;
      go = list[+b.getAttribute('data-alert-go')];
      const close = dom.askActions.querySelector('.btn');
      if (close) close.click();
    };
    if (box) box.addEventListener('click', onGo);
    await picked;
    if (box) box.removeEventListener('click', onGo);
    if (!go) return;
    if (go.limits) {
      openLimits();
      return;
    }
    if (go.tab) {
      switchTab(go.tab);
      return;
    }
    switchTab(go.panel === 'panel-settings-sync' ? 'settings' : 'roster', { scroll: false });
    const panel = document.getElementById(go.panel);
    if (!panel) return;
    const toggle = panel.querySelector('.panel-header button[aria-expanded="false"]');
    if (toggle) toggle.click();
    panel.scrollIntoView({ block: 'start' });
  }

  /** Strip chip: the one limit that matters most now (over > near > smallest share left). */
  function renderLimitChip() {
    refreshAlerts(true);
    const chip = document.getElementById('limit-chip');
    if (!chip) return null;
    const L = currentLimits();
    chip.hidden = !L;
    if (!L) return null;
    const rank = { over: 3, near: 2, ok: 1, unknown: 1 };
    const share = (r) => Math.max(r.now, r.ahead ? r.ahead.mins : 0) / r.limit;
    const list = L.rows.filter((r) => r.key !== 'fh12' || r.complete || r.level === 'over' || r.level === 'near');
    const top = list.slice().sort((a, b) => rank[b.level] - rank[a.level] || share(b) - share(a))[0];
    const incomplete = !top.complete;
    const level = top.aheadOver ? 'over' : top.level;
    chip.className = `limit-chip mono is-${level}`;
    const useAhead = top.aheadOver && top.level !== 'over';
    chip.textContent = `${top.short} ${formatMinutesHHMM(useAhead ? top.ahead.mins : top.now)}/${Math.round(top.limit / 60)}${useAhead ? ` ${limitDay(top.ahead.date)}` : ''}${incomplete ? ' ?' : ''}`;
    chip.title = 'Cumulative duty and flying limits: tap for all';
    chip.setAttribute('aria-label', `${top.label} ${formatMinutesHHMM(top.now)} of ${formatMinutesHHMM(top.limit)}${incomplete ? ', incomplete data' : ''}. Show all limits`);
    return L;
  }

  function openLimits() {
    const L = renderLimitChip();
    if (!L) return;
    askChoice({ title: 'Cumulative Limits', message: 'Closed flights plus roster. Updates each time you close a flight.', extraHtml: limitsHtml(L), buttons: [{ label: 'Close', value: 'cancel', primary: true }] });
  }

  /** Day-off warning for the close box (same rules as ROST 0B). */
  function closeDayOffHtml() {
    try {
      const E = window.RosterEngine;
      if (!E || !E.closeAlertsHtml) return '';
      E.loadStore();
      return E.closeAlertsHtml(Date.now());
    } catch (err) {
      console.warn('Day-off check unavailable:', err);
      return '';
    }
  }

  async function promptAfterClose() {
    const limits = closeDayOffHtml() + limitsHtml(renderLimitChip());
    const closedLbl = `${state.flightNumber || 'Sector'} ${sectorRouteLabel(state)}`;
    const day = dutyDay && dutyDay.days ? dutyDay.days[dutyDay.activeDayIndex] : null;

    if (!day) {
      const choice = await askChoice({
        title: 'Flight Closed',
        extraHtml: limits,
        message: `${closedLbl} closed & saved to Flight History.\n\nStart the next sector now?`,
        buttons: [
          { label: 'Start Next Sector', value: 'new', primary: true },
          { label: 'Not now', value: 'stay' }
        ]
      });
      if (choice === 'new') handleNewSector();
      return;
    }

    const curIdx = dutyDay.activeSectorIndex;
    let nextIdx = day.sectors.findIndex((sec, i) => i > curIdx && !sec.isClosed);
    if (nextIdx < 0) nextIdx = day.sectors.findIndex((sec) => !sec.isClosed);

    if (nextIdx >= 0) {
      const nx = day.sectors[nextIdx];
      const stdTxt = nx.stdLocal ? ` \u2022 STD ${nx.stdLocal} LT` : nx.std ? ` \u2022 STD ${nx.std}Z` : '';
      const choice = await askChoice({
        title: 'Sector Closed',
        extraHtml: limits,
        message: `${closedLbl} closed & saved.\n\nMove to the next sector?\n${nextIdx + 1}. ${nx.flightNumber || 'Sector'} ${sectorRouteLabel(nx)}${stdTxt}`,
        buttons: [
          { label: `Go to ${nx.flightNumber || `Sector ${nextIdx + 1}`}`, value: 'next', primary: true },
          { label: 'Stay on this sector', value: 'stay' }
        ]
      });
      if (choice === 'next') {
        switchDutySector(nextIdx);
        switchTab('ofp');
      }
      return;
    }

    const nextDayIdx = dutyDay.activeDayIndex + 1 < dutyDay.days.length ? dutyDay.activeDayIndex + 1 : -1;
    const buttons = [];
    if (nextDayIdx >= 0) {
      const nd = dutyDay.days[nextDayIdx];
      buttons.push({ label: `Go to Day ${nextDayIdx + 1}${nd.date ? ` (${fmtDate(nd.date)})` : ''}`, value: 'nextday', primary: true });
    }
    buttons.push({ label: 'View Duty Summary', value: 'summary', primary: nextDayIdx < 0 });
    buttons.push({ label: 'Stay', value: 'stay' });
    const choice = await askChoice({
      title: `Day ${dutyDay.activeDayIndex + 1} Complete`,
      extraHtml: limits,
      message: `${closedLbl} closed & saved.\n\nAll ${day.sectors.length} sectors of Day ${dutyDay.activeDayIndex + 1} are closed.`,
      buttons
    });
    if (choice === 'nextday') {
      switchDutyDay(nextDayIdx);
      switchTab('ofp');
    } else if (choice === 'summary') {
      switchTab('summary');
      setSummaryMode('day');
    }
  }

  /** Offer to add any extra flight-deck crew (beyond PIC & FO) found in the Crew Trip Report. */
  async function maybePromptThirdCrew() {
    if (!dutyDay || !Array.isArray(dutyDay.days)) return;
    const extras = new Map();
    dutyDay.days.forEach((d) =>
      d.sectors.forEach((sec) => {
        (sec.deckCrew || []).forEach((c) => {
          if (!c) return;
          const key = c.id || c.name;
          if (!key) return;
          if (c.id && (c.id === sec.picStaffNo || c.id === sec.foStaffNo)) return;
          if (!c.id && (c.name === sec.picName || c.name === sec.foName)) return;
          if (!extras.has(key)) extras.set(key, { member: c, flights: [] });
          extras.get(key).flights.push(sec.flightNumber || '?');
        });
      })
    );
    if (extras.size === 0) return;

    const list = [...extras.values()];
    const pick = list[0];
    const m = pick.member;
    const more = list.length > 1
      ? `\n\nAlso listed (not added): ${list.slice(1).map((e) => `${e.member.name} (${e.member.rank})`).join(', ')}`
      : '';
    const choice = await askChoice({
      title: 'Other Crew Found',
      message: `The Crew Trip Report lists an additional flight-deck crew member:\n\n${m.name} (${m.rank}${m.id ? `, S/N ${m.id}` : ''})\nSectors: ${pick.flights.join(', ')}${more}\n\nAdd as Other Crew on those sectors?`,
      buttons: [
        { label: 'Add as Other Crew', value: 'add', primary: true },
        { label: 'Not now', value: 'skip' }
      ]
    });
    if (choice !== 'add') return;

    const key = m.id || m.name;
    const rank = normalizeThirdRank(m.rank);
    dutyDay.days.forEach((d) =>
      d.sectors.forEach((sec) => {
        if ((sec.deckCrew || []).some((c) => (c.id || c.name) === key)) {
          sec.thirdCrewName = m.name || '';
          sec.thirdCrewStaffNo = m.id || '';
          sec.thirdCrewRank = rank;
          sec.thirdCrewShown = true;
        }
      })
    );
    const cur = dutyDay.days[dutyDay.activeDayIndex].sectors[dutyDay.activeSectorIndex];
    if (cur) {
      ['thirdCrewName', 'thirdCrewStaffNo', 'thirdCrewRank', 'thirdCrewShown'].forEach((k) => {
        state[k] = cur[k] !== undefined ? cur[k] : state[k];
      });
    }
    syncInputsFromState();
    recalculateAndRender();
    saveActiveFlight();
    showToast(`Other crew added on ${pick.flights.length} sector(s).`);
  }

  function hasCrewNames(rec) {
    return CREW_KEEP_KEYS.some((k) => String(rec[k] || '').trim() !== '');
  }

  function renderReportFlags() {
    const asr = Boolean(state.asrRaised);
    const ftl = Boolean(state.ftlDiscretion);
    document.getElementById('group-flag-asr').classList.toggle('is-raised', asr);
    document.getElementById('group-flag-ftl').classList.toggle('is-raised', ftl);
    dom.flagAsrRef.hidden = !asr;
    dom.flagFtlRef.hidden = !ftl;
  }

  /** Text lines for raised reports (used by Summary, print sheet and PDF). */
  function reportFlagLines(rec) {
    const lines = [];
    if (rec.asrRaised) lines.push(['Air Safety Report (ASR)', `RAISED${rec.asrRef ? ` \u2014 ${rec.asrRef}` : ''}`]);
    if (rec.ftlDiscretion) lines.push(["FTL Cmdr's Discretion", `EXERCISED${rec.ftlRef ? ` \u2014 ${rec.ftlRef}` : ''}`]);
    return lines;
  }

  function renderDelayChip(chip, group, delayed, variance, reason, extraDelay, consequential) {
    group.classList.toggle('is-delayed', delayed);
    chip.hidden = !delayed;
    if (!delayed) return;
    const extraTag =
      extraDelay > 0
        ? ` <span class="delay-addl-text">(+${extraDelay}m addl)</span>`
        : consequential
        ? ' <span class="delay-cons-text">(cons)</span>'
        : '';
    const why = String(reason || '').trim();
    if (why) {
      chip.innerHTML = `+${variance}m${extraTag} \u2022 ${escapeHtml(why)}`;
      chip.classList.add('is-set');
    } else if (consequential) {
      chip.innerHTML = `+${variance}m${extraTag} \u2022 Consequential \u2014 no reason required`;
      chip.classList.add('is-set');
    } else {
      chip.innerHTML = `+${variance}m${extraTag} DELAY \u2022 Tap to enter reason`;
      chip.classList.remove('is-set');
    }
  }

  /** ICAO -> { name, city, iata, country, lat, lon } from the bundled OurAirports table (airports.js). */
  function airportInfo(icao) {
    const code = String(icao || '').toUpperCase();
    const a = code && window.AIRPORTS ? window.AIRPORTS[code] : null;
    const own = Object.prototype.hasOwnProperty.call(airportNames, code) ? airportNames[code] : null;
    if (!a && !own) return null;
    const info = a
      ? { name: a[0], city: a[1], iata: a[2], country: a[3], lat: a[4], lon: a[5] }
      : { name: '', city: '', iata: '', country: '', lat: null, lon: null };
    if (own && own.name) info.name = own.name;
    if (own && own.city) info.city = own.city;
    return info;
  }

  /* User's own airport / city names: { ICAO: { name?, city? } }. Only differences from the database are kept. */
  const AIRPORT_NAMES_KEY = 'fltsumm_airport_names_v1';
  let airportNames = {};
  let airportEditIcao = '';

  function loadAirportNames() {
    const saved = readJsonKey(AIRPORT_NAMES_KEY);
    airportNames = {};
    if (!saved || typeof saved !== 'object') return;
    Object.keys(saved).forEach((k) => {
      const v = saved[k];
      if (!/^[A-Z]{4}$/.test(k) || !v || typeof v !== 'object') return;
      const rec = {};
      if (typeof v.name === 'string' && v.name.trim()) rec.name = v.name.trim();
      if (typeof v.city === 'string' && v.city.trim()) rec.city = v.city.trim();
      if (rec.name || rec.city) airportNames[k] = rec;
    });
  }

  function openAirportEdit(icao) {
    const code = String(icao || '').toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) {
      showToast('Enter the route (ICAO) first.');
      return;
    }
    airportEditIcao = code;
    const info = airportInfo(code) || {};
    const db = (window.AIRPORTS && window.AIRPORTS[code]) || null;
    document.getElementById('airport-edit-title').textContent = `Edit Airport Name \u2022 ${[code, info.iata].filter(Boolean).join(' / ')}`;
    const nameEl = document.getElementById('airport-edit-name');
    const cityEl = document.getElementById('airport-edit-city');
    nameEl.value = info.name || '';
    cityEl.value = info.city || '';
    nameEl.placeholder = (db && db[0]) || 'Airport name';
    cityEl.placeholder = (db && db[1]) || 'City';
    document.getElementById('btn-airport-reset').hidden = !airportNames[code];
    document.getElementById('airport-edit-modal').hidden = false;
    setTimeout(() => nameEl.focus(), 0);
  }

  function saveAirportEdit(reset) {
    const code = airportEditIcao;
    const db = (window.AIRPORTS && window.AIRPORTS[code]) || ['', ''];
    const val = (id) => document.getElementById(id).value.replace(/\s+/g, ' ').trim();
    const rec = {};
    if (!reset) {
      const name = val('airport-edit-name');
      const city = val('airport-edit-city');
      if (name && name !== db[0]) rec.name = name;
      if (city && city !== db[1]) rec.city = city;
    }
    const next = Object.assign({}, airportNames);
    if (rec.name || rec.city) next[code] = rec;
    else delete next[code];
    try {
      localStorage.setItem(AIRPORT_NAMES_KEY, JSON.stringify(next));
    } catch (err) {
      showToast('Could not save the airport name (storage full?).');
      return;
    }
    airportNames = next;
    document.getElementById('airport-edit-modal').hidden = true;
    renderPACard();
    showToast(next[code] ? `${code} name saved for every flight.` : `${code} uses the original name.`);
  }

  function bindAirportEdit() {
    const modal = document.getElementById('airport-edit-modal');
    const dep = document.getElementById('pa-dep-edit');
    const arr = document.getElementById('pa-arr-edit');
    if (!modal || !dep || !arr) return;
    dep.addEventListener('click', () => openAirportEdit(state.depIcao));
    arr.addEventListener('click', () => openAirportEdit(state.arrIcao));
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-airport-close]')) modal.hidden = true;
      else if (e.target.closest('#btn-airport-reset')) saveAirportEdit(true);
    });
    document.getElementById('airport-edit-form').addEventListener('submit', (e) => {
      e.preventDefault();
      saveAirportEdit(false);
    });
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        modal.hidden = true;
      }
    });
  }

  /** Great Circle direct distance in NM between two ICAO airports using Haversine formula. */
  function greatCircleDistanceNm(depIcao, arrIcao) {
    const a = airportInfo(depIcao);
    const b = airportInfo(arrIcao);
    if (!a || !b || typeof a.lat !== 'number' || typeof a.lon !== 'number' || typeof b.lat !== 'number' || typeof b.lon !== 'number') {
      return null;
    }
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const nm = 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
    return Number.isFinite(nm) && nm > 0 ? Math.round(nm) : null;
  }

  const COUNTRY_TZ = {
    MY: 'Asia/Kuala_Lumpur', SG: 'Asia/Singapore', BN: 'Asia/Brunei', IN: 'Asia/Kolkata',
    LK: 'Asia/Colombo', BD: 'Asia/Dhaka', NP: 'Asia/Kathmandu', PK: 'Asia/Karachi',
    MV: 'Indian/Maldives', MM: 'Asia/Yangon', TH: 'Asia/Bangkok', KH: 'Asia/Phnom_Penh',
    LA: 'Asia/Vientiane', VN: 'Asia/Ho_Chi_Minh', PH: 'Asia/Manila', HK: 'Asia/Hong_Kong',
    MO: 'Asia/Macau', TW: 'Asia/Taipei', CN: 'Asia/Shanghai', JP: 'Asia/Tokyo',
    KR: 'Asia/Seoul', AE: 'Asia/Dubai', QA: 'Asia/Qatar', SA: 'Asia/Riyadh',
    OM: 'Asia/Muscat', BH: 'Asia/Bahrain', KW: 'Asia/Kuwait', JO: 'Asia/Amman',
    IL: 'Asia/Jerusalem', TR: 'Europe/Istanbul', EG: 'Africa/Cairo', ZA: 'Africa/Johannesburg',
    MA: 'Africa/Casablanca', KE: 'Africa/Nairobi', ET: 'Africa/Addis_Ababa', MU: 'Indian/Mauritius',
    GB: 'Europe/London', IE: 'Europe/Dublin', PT: 'Europe/Lisbon', FR: 'Europe/Paris',
    DE: 'Europe/Berlin', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels', CH: 'Europe/Zurich',
    IT: 'Europe/Rome', ES: 'Europe/Madrid', AT: 'Europe/Vienna', SE: 'Europe/Stockholm',
    NO: 'Europe/Oslo', DK: 'Europe/Copenhagen', FI: 'Europe/Helsinki', GR: 'Europe/Athens',
    PL: 'Europe/Warsaw', CZ: 'Europe/Prague', HU: 'Europe/Budapest', RO: 'Europe/Bucharest',
    NZ: 'Pacific/Auckland', FJ: 'Pacific/Fiji', PG: 'Pacific/Port_Moresby', GU: 'Pacific/Guam',
    TL: 'Asia/Dili', UZ: 'Asia/Tashkent', KZ: 'Asia/Almaty', AZ: 'Asia/Baku',
    GE: 'Asia/Tbilisi', AM: 'Asia/Yerevan', IR: 'Asia/Tehran', IQ: 'Asia/Baghdad',
    LB: 'Asia/Beirut', CY: 'Asia/Nicosia', IS: 'Atlantic/Reykjavik', AR: 'America/Argentina/Buenos_Aires',
    CL: 'America/Santiago', CO: 'America/Bogota', PE: 'America/Lima'
  };

  function resolveAirportTimeZone(icao, info) {
    if (!info) return null;
    const code = String(icao || '').toUpperCase();
    const cc = String(info.country || '').toUpperCase();
    if (COUNTRY_TZ[cc]) return COUNTRY_TZ[cc];
    const lon = typeof info.lon === 'number' ? info.lon : null;
    const lat = typeof info.lat === 'number' ? info.lat : null;
    if (cc === 'ID') {
      if (code.startsWith('WI')) return 'Asia/Jakarta';
      if (lon !== null && lon >= 126.5) return 'Asia/Jayapura';
      return 'Asia/Makassar';
    }
    if (cc === 'AU') {
      if (code === 'YPDN' || (lon !== null && lon >= 129 && lon < 138 && lat !== null && lat > -26)) return 'Australia/Darwin';
      if (code === 'YPAD' || (lon !== null && lon >= 129 && lon < 141 && lat !== null && lat <= -26)) return 'Australia/Adelaide';
      if (lon !== null && lon < 129) return 'Australia/Perth';
      if (code === 'YBBN' || code === 'YBCG' || code === 'YBCS' || (lat !== null && lat > -28.2)) return 'Australia/Brisbane';
      return 'Australia/Sydney';
    }
    if (cc === 'US' || cc === 'CA') {
      if (code.startsWith('PH')) return 'Pacific/Honolulu';
      if (code.startsWith('PA')) return 'America/Anchorage';
      if (lon !== null) {
        if (lon < -114.5) return 'America/Los_Angeles';
        if (lon < -102) return 'America/Denver';
        if (lon < -86.5) return 'America/Chicago';
        return 'America/New_York';
      }
    }
    return null;
  }

  // Intl.DateTimeFormat construction is slow on iPad (ms each); the offset for a zone on a given
  // date never changes, so cache formatters per zone and results per zone + date (or hour, for "now").
  const TZ_FMT_CACHE = new Map();
  const TZ_OFFSET_CACHE = new Map();

  function getUtcOffsetMinsForTz(tz, dateIso) {
    if (!tz) return null;
    const hasDate = dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso);
    const key = `${tz}|${hasDate ? dateIso : new Date().toISOString().slice(0, 13)}`;
    if (TZ_OFFSET_CACHE.has(key)) return TZ_OFFSET_CACHE.get(key);
    const val = computeUtcOffsetMinsForTz(tz, hasDate ? dateIso : null);
    if (TZ_OFFSET_CACHE.size > 2000) TZ_OFFSET_CACHE.clear();
    TZ_OFFSET_CACHE.set(key, val);
    return val;
  }

  function computeUtcOffsetMinsForTz(tz, dateIso) {
    try {
      const refDate = dateIso ? new Date(`${dateIso}T12:00:00Z`) : new Date();
      let fmt = TZ_FMT_CACHE.get(tz);
      if (!fmt) {
        fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' });
        TZ_FMT_CACHE.set(tz, fmt);
      }
      const parts = fmt.formatToParts(refDate);
      const tzPart = parts.find((p) => p.type === 'timeZoneName');
      if (!tzPart) return null;
      const val = tzPart.value.trim();
      if (val === 'GMT' || val === 'UTC') return 0;
      const m = val.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
      if (!m) return null;
      const sign = m[1] === '-' ? -1 : 1;
      const h = parseInt(m[2], 10);
      const mins = m[3] ? parseInt(m[3], 10) : 0;
      return sign * (h * 60 + mins);
    } catch (_) {
      return null;
    }
  }

  /** A real-world UTC offset: whole quarter-hours between UTC-12 and UTC+14. */
  function isPlausibleUtcOffset(mins) {
    return mins !== null && mins !== undefined && Number.isFinite(mins) && mins % 15 === 0 && mins >= -720 && mins <= 840;
  }

  /**
   * UTC offset for an airport. The time-zone database wins; an offset derived from roster LT vs
   * OFP UTC is only used for airports it does not know (a retimed flight or an OFP from another
   * sector makes the derived value wrong, e.g. "LHR UTC +7:20").
   */
  function resolveAirportUtcOffsetMins(icao, explicitOffsetMins, dateIso) {
    const info = airportInfo(icao);
    const tzOffset = info ? getUtcOffsetMinsForTz(resolveAirportTimeZone(icao, info), dateIso) : null;
    if (tzOffset !== null) return tzOffset;
    if (isPlausibleUtcOffset(explicitOffsetMins)) return explicitOffsetMins;
    if (info && typeof info.lon === 'number') return Math.round(info.lon / 15) * 60;
    return null;
  }

  function formatUtcOffsetSpaced(offsetMins) {
    if (offsetMins === null || offsetMins === undefined || !Number.isFinite(offsetMins)) return '';
    const sign = offsetMins >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMins);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return m === 0 ? `UTC ${sign}${h}` : `UTC ${sign}${h}:${String(m).padStart(2, '0')}`;
  }

  function renderAirportName(nameEl, codeEl, icao, explicitOffsetMins) {
    const info = airportInfo(icao);
    if (!/^[A-Z]{4}$/.test(icao || '')) {
      nameEl.textContent = '--';
      nameEl.classList.add('is-unknown');
      codeEl.textContent = '';
    } else if (info) {
      nameEl.textContent = info.name || info.city;
      nameEl.classList.remove('is-unknown');
      const codeStr = [icao, info.iata].filter(Boolean).join(' / ');
      const offsetMins = resolveAirportUtcOffsetMins(icao, explicitOffsetMins, state.date);
      const offsetLabel = formatUtcOffsetSpaced(offsetMins);
      codeEl.innerHTML = offsetLabel
        ? `${escapeHtml(codeStr)} <span class="pa-utc-offset">${escapeHtml(offsetLabel)}</span>`
        : escapeHtml(codeStr);
    } else {
      nameEl.textContent = 'Airport name not in database';
      nameEl.classList.add('is-unknown');
      codeEl.textContent = icao;
    }
  }

  /** "MH180" -> "MH 180", "BAW117" -> "BAW 117" (display only). */
  function formatFlightNoForPA(fn) {
    const v = String(fn || '').toUpperCase().replace(/\s+/g, '');
    const m = v.match(/^([A-Z0-9]{2}[A-Z]?)(\d{1,4}[A-Z]?)$/);
    return m ? `${m[1]} ${m[2]}` : v;
  }

  /** Render text as individual airport split-flap departure board tiles. */
  function renderSplitFlap(el, text, { lightAfterSpace = false } = {}) {
    const str = String(text || '');
    el.setAttribute('aria-label', str);
    let inLightSection = false;
    const html = [];
    for (const ch of str) {
      if (ch === ' ') {
        if (lightAfterSpace) inLightSection = true;
        html.push('<span class="flap-gap" aria-hidden="true"></span>');
        continue;
      }
      const classes = ['flap-cell'];
      if (ch === ':') classes.push('flap-colon');
      if (ch === '-') classes.push('is-empty');
      if (inLightSection && ch !== '-') classes.push('flap-light');
      html.push(`<span class="${classes.join(' ')}" aria-hidden="true">${escapeHtml(ch)}</span>`);
    }
    el.innerHTML = html.join('');
  }

  function renderPACard() {
    const fltDisplay = state.flightNumber ? formatFlightNoForPA(state.flightNumber) : '----';
    renderSplitFlap(dom.paFlightNo, fltDisplay);
    const depIata = (airportInfo(state.depIcao) || {}).iata || state.depIcao || '';
    const arrIata = (airportInfo(state.arrIcao) || {}).iata || state.arrIcao || '';
    dom.paFlightSub.textContent = depIata && arrIata ? `${depIata} \u2192 ${arrIata}` : 'Flight';
    renderAirportName(dom.paDepName, dom.paDepCode, state.depIcao, state.depTzOffsetMins);
    renderAirportName(dom.paArrName, dom.paArrCode, state.arrIcao, state.arrTzOffsetMins);
    const fMins = isValidHHMM(state.plannedFlightTime) ? hhmmToMinutes(state.plannedFlightTime) : null;
    const src = (state.fieldSources || {}).plannedFlightTime;

    const timeDisplay = fMins !== null ? formatMinutesHHMM(fMins) : '--:--';
    renderSplitFlap(dom.paFlightTime, timeDisplay);
    dom.paFlightWords.textContent =
      fMins !== null ? durationWords(fMins) : 'Flight time';

    const distNm = parseFuelValue(state.plannedDistanceNm);
    let isGcDist = false;
    if (distNm !== null && distNm > 0) {
      dom.paRoute.textContent = `${formatNumber(distNm)} NM / ${formatNumber(distNm * 1.852)} KM`;
    } else {
      const gcNm = greatCircleDistanceNm(state.depIcao, state.arrIcao);
      if (gcNm !== null && gcNm > 0) {
        dom.paRoute.textContent = `${formatNumber(gcNm)} NM / ${formatNumber(gcNm * 1.852)} KM`;
        isGcDist = true;
      } else {
        dom.paRoute.textContent = '-- NM / -- KM';
      }
    }
    if (dom.paRouteGc) dom.paRouteGc.hidden = !isGcDist;

    const blk = resolvePlannedBlock(state);
    dom.paBlock.innerHTML = blk
      ? `${formatMinutesHHMM(blk.mins)}${blk.est ? '<span class="pa-est">EST</span>' : ''}`
      : '--:--';

    dom.paStd.textContent = state.std ? `${state.std}Z` : '--:--Z';
    dom.paSta.textContent = state.sta ? `${state.sta}Z` : '--:--Z';
    updatePATMinus();

    const tOut = settingMins('taxiOutMins');
    let computedEtaStr = null;
    if (fMins !== null && isValidHHMM(state.off) && !isPlan('off')) {
      const eta = clockPlus(state.off, fMins);
      computedEtaStr = `${eta.hhmm}Z${eta.nextDay ? ' +1d' : ''}`;
    } else if (fMins !== null && isValidHHMM(state.std) && tOut !== null) {
      const eta = clockPlus(state.std, tOut + fMins);
      computedEtaStr = `${eta.hhmm}Z${eta.nextDay ? ' +1d' : ''}`;
    }

    renderPAAnnouncements(fMins, computedEtaStr);
  }

  /**
   * Compute target UTC epoch ms for a scheduled HH:MM against state.date (when within 36h of header clock),
   * falling back to the nearest [-12h, +12h] UTC window so sample/unmodified dates still show sensible T-minus.
   */
  function resolveScheduleTargetMs(dateIso, hhmm, nowMs) {
    if (!isValidHHMM(hhmm)) return null;
    const [hh, mm] = hhmm.split(':').map(Number);

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso || '')) {
      const [y, m, d] = dateIso.split('-').map(Number);
      const exactMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
      if (Number.isFinite(exactMs) && Math.abs(exactMs - nowMs) <= 36 * 3600 * 1000) {
        return exactMs;
      }
    }

    const nowDate = new Date(nowMs);
    let candidate = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      nowDate.getUTCDate(),
      hh,
      mm,
      0,
      0
    );
    const halfDay = 12 * 3600 * 1000;
    const fullDay = 24 * 3600 * 1000;
    if (candidate - nowMs > halfDay) candidate -= fullDay;
    else if (nowMs - candidate > halfDay) candidate += fullDay;
    return candidate;
  }

  function formatTMinusBadge(targetMs, nowMs) {
    const isPast = nowMs > targetMs;
    const totalMins = isPast
      ? Math.floor((nowMs - targetMs) / 60000)
      : Math.ceil((targetMs - nowMs) / 60000);
    const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return {
      text: `${isPast ? '+' : '-'}${hh}:${mm}`,
      isPast
    };
  }

  function renderSingleTMinus(badgeEl, targetMs, nowMs) {
    if (!badgeEl) return;
    if (targetMs === null) {
      badgeEl.hidden = true;
      badgeEl.textContent = '';
      badgeEl.classList.remove('is-past');
      return;
    }
    const info = formatTMinusBadge(targetMs, nowMs);
    badgeEl.hidden = false;
    badgeEl.textContent = info.text;
    badgeEl.classList.toggle('is-past', info.isPast);
  }

  /* ========================================================================
     Section 2B: Pre-Departure Milestones (offset from STD, live countdown)
     Task names & offsets are remembered across sectors; ticks are per sector.
     ======================================================================== */
  const MS_TEMPLATE_KEY = 'fltsumm_milestones_v1';
  const MS_MAX = 5;
  const MS_DEFAULT = [
    { title: 'APU Start', offset: -15 },
    { title: 'ATC Clearance', offset: -20 },
    { title: '', offset: null }
  ];

  const msId = () => `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /* SETT > Pre-Departure Tasks: user's T-minus options and default sector task list.
     First run migrates from the v58/v59 "last used list" (MS_TEMPLATE_KEY), which is left as is. */
  const MS_OFFSETS_KEY = 'fltsumm_ms_offsets_v1';
  const MS_DEFAULTS_KEY = 'fltsumm_ms_defaults_v1';
  const MS_OFFSET_CHOICES = [-30, -25, -20, -15, -10, -5];
  const MS_OFFSET_MIN = -180;
  const MS_OFFSET_MAX = 60;

  const isValidMsOffset = (o) => Number.isInteger(o) && o !== 0 && o >= MS_OFFSET_MIN && o <= MS_OFFSET_MAX;
  const sortOffsets = (list) => Array.from(new Set(list.filter(isValidMsOffset))).sort((a, b) => a - b);
  const cleanDefaultTask = (t) => ({ title: String((t && t.title) || '').slice(0, 40), offset: t && Number.isFinite(t.offset) ? t.offset : null });

  function readJsonKey(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (err) {
      return null;
    }
  }

  function writeJsonKey(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      showToast('Could not save Pre-Departure settings (storage full?).');
    }
  }

  let msOffsets = null;
  let msDefaults = null;

  function loadMsSettings() {
    const legacy = readJsonKey(MS_TEMPLATE_KEY);
    const legacyList = Array.isArray(legacy) ? legacy.slice(0, MS_MAX).map(cleanDefaultTask) : null;

    const savedDefaults = readJsonKey(MS_DEFAULTS_KEY);
    if (Array.isArray(savedDefaults)) {
      msDefaults = savedDefaults.slice(0, MS_MAX).map(cleanDefaultTask);
    } else {
      msDefaults = (legacyList || MS_DEFAULT).map(cleanDefaultTask);
      writeJsonKey(MS_DEFAULTS_KEY, msDefaults);
    }

    const savedOffsets = readJsonKey(MS_OFFSETS_KEY);
    if (Array.isArray(savedOffsets)) {
      msOffsets = sortOffsets(savedOffsets.map(Number));
    } else {
      // keep any offset the pilot already used (e.g. -45 typed before the dropdown existed)
      msOffsets = sortOffsets(MS_OFFSET_CHOICES.concat(msDefaults.map((t) => t.offset)));
      writeJsonKey(MS_OFFSETS_KEY, msOffsets);
    }
  }

  function getMsOffsets() {
    if (!msOffsets) loadMsSettings();
    return msOffsets;
  }

  function getMsDefaults() {
    if (!msDefaults) loadMsSettings();
    return msDefaults;
  }

  function saveMsOffsets() {
    writeJsonKey(MS_OFFSETS_KEY, msOffsets);
  }

  function saveMsDefaults() {
    writeJsonKey(MS_DEFAULTS_KEY, msDefaults);
  }

  function buildMilestonesFromDefaults() {
    return getMsDefaults().map((t) => ({ id: msId(), title: t.title, offset: t.offset, done: false, doneAtMs: null }));
  }

  function ensureMilestones() {
    if (Array.isArray(state.milestones)) return state.milestones;
    state.milestones = buildMilestonesFromDefaults();
    return state.milestones;
  }

  /** "-15", "15" -> -15 (before STD); "+5" -> +5 (after STD); blank -> null. */
  function parseMilestoneOffset(raw) {
    const v = String(raw || '').trim().replace(/m(in)?$/i, '').trim();
    if (!v) return null;
    const m = v.match(/^([+-]?)(\d{1,3})$/);
    if (!m) return undefined;
    const n = parseInt(m[2], 10);
    return m[1] === '+' ? n : -n;
  }

  function formatMilestoneOffset(off) {
    if (!Number.isFinite(off)) return '';
    return off > 0 ? `+${off}` : off === 0 ? '0' : String(off);
  }

  /** MM:SS countdown (minutes keep counting past 59, e.g. -75:12). */
  function formatCountdownMS(ms) {
    const past = ms < 0;
    const total = Math.floor(Math.abs(ms) / 1000);
    const m = Math.floor(total / 60);
    const sec = total % 60;
    return `${past ? '+' : '-'}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  /** Dropdown options = SETT offset list; a value removed in SETT stays selectable in rows that use it. */
  function milestoneOffsetOptions(current) {
    const list = getMsOffsets().slice();
    if (Number.isFinite(current) && !list.includes(current)) list.push(current);
    list.sort((a, b) => a - b);
    return ['<option value="">--</option>']
      .concat(list.map((o) => `<option value="${o}"${o === current ? ' selected' : ''}>${formatMilestoneOffset(o)}m</option>`))
      .join('');
  }

  function milestoneTargetMs(ms, stdMs) {
    if (stdMs === null || !Number.isFinite(ms.offset)) return null;
    return stdMs + ms.offset * 60000;
  }

  function renderMilestones() {
    if (!dom.msList) return;
    const list = ensureMilestones();
    dom.msList.innerHTML = list
      .map(
        (ms, i) => `
      <div class="ms-row" role="listitem" data-ms-id="${escapeHtml(ms.id)}">
        <input type="text" class="ms-input ms-title" data-ms-field="title" maxlength="40" autocomplete="off" placeholder="Custom task\u2026" value="${escapeHtml(ms.title)}" aria-label="Task ${i + 1} name">
        <span class="ms-offset-wrap"><select class="ms-input ms-offset mono" data-ms-field="offset" aria-label="Task ${i + 1} minutes before STD">${milestoneOffsetOptions(ms.offset)}</select></span>
        <span class="ms-time-wrap"><input type="text" class="ms-input ms-time mono" data-ms-time data-ms-field="time" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="--:--" aria-label="Task ${i + 1} target time UTC (or minutes before STD)" title="Type a UTC time (e.g. 0615) or minutes (e.g. 40) — the T-minus is worked out from STD"><span class="ms-time-z" aria-hidden="true">Z</span></span>
        <span class="ms-count mono" data-ms-count aria-live="off"></span>
        <label class="ms-done" title="Done"><input type="checkbox" data-ms-field="done" ${ms.done ? 'checked' : ''} aria-label="Task ${i + 1} done"></label>
        <button type="button" class="ms-del" data-ms-del aria-label="Delete task ${i + 1}" title="Delete task">&times;</button>
      </div>`
      )
      .join('');
    if (dom.btnMsAdd) {
      dom.btnMsAdd.disabled = list.length >= MS_MAX;
      dom.btnMsAdd.title = list.length >= MS_MAX ? `Maximum ${MS_MAX} tasks` : 'Add a task';
    }
    updateMilestoneTimers();
  }

  /** Per-second refresh: target time, live countdown, overdue flag (frozen once ticked). */
  function updateMilestoneTimers(nowDateObj) {
    if (!dom.msList || !Array.isArray(state.milestones)) return;
    const nowMs = (nowDateObj || new Date()).getTime();
    const stdMs = resolveScheduleTargetMs(state.date, state.std, nowMs);
    const rows = dom.msList.children;
    state.milestones.forEach((ms, i) => {
      const row = rows[i];
      if (!row) return;
      const target = milestoneTargetMs(ms, stdMs);
      const timeEl = row.querySelector('[data-ms-time]');
      const countEl = row.querySelector('[data-ms-count]');
      const timeText = target === null ? '' : formatMinutesHHMM(Math.floor((((target / 60000) % 1440) + 1440) % 1440));
      if (document.activeElement !== timeEl && timeEl.value !== timeText) {
        timeEl.value = timeText;
        timeEl.classList.remove('is-invalid');
      }
      timeEl.classList.toggle('is-empty', target === null);
      let countText = '--:--';
      let overdue = false;
      if (target !== null) {
        const ref = ms.done && Number.isFinite(ms.doneAtMs) ? ms.doneAtMs : nowMs;
        countText = formatCountdownMS(target - ref);
        overdue = !ms.done && nowMs > target;
      }
      if (countEl.textContent !== countText) countEl.textContent = countText;
      countEl.classList.toggle('is-empty', target === null);
      row.classList.toggle('is-done', Boolean(ms.done));
      row.classList.toggle('is-overdue', overdue);
    });
  }

  /**
   * Custom timing: the pilot types a UTC clock time ("0615", "06:15") or minutes ("40", "-40", "+5").
   * A clock time is worked backwards from STD into the task's T-minus offset, so the task keeps its
   * place relative to STD if STD is later amended. Range follows SETT: -180..+60 min.
   */
  function parseMilestoneTimeInput(raw, stdHHMM) {
    const v = String(raw || '').trim().toUpperCase().replace(/Z$/, '').trim();
    if (!v) return { offset: null };
    if (/^[+-]\d{1,3}$/.test(v) || /^\d{1,3}\s*M(IN)?$/.test(v) || /^\d{1,2}$/.test(v)) {
      const off = parseMilestoneOffset(v.replace(/\s*M(IN)?$/, ''));
      return off === undefined ? { error: 'Enter minutes, e.g. 40 or -40' } : { offset: off };
    }
    const m = v.match(/^(\d{1,2}):?(\d{2})$/);
    if (!m) return { error: 'Enter a UTC time (0615) or minutes (40)' };
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh > 23 || mm > 59) return { error: 'Invalid time' };
    if (!isValidHHMM(stdHHMM)) return { error: 'Enter STD first \u2014 the T-minus is worked out from STD' };
    const [sh, sm] = stdHHMM.split(':').map(Number);
    let diff = hh * 60 + mm - (sh * 60 + sm);
    if (diff > 720) diff -= 1440;
    if (diff <= -720) diff += 1440;
    return { offset: diff };
  }

  function applyMilestoneCustomTime(ms, input) {
    const res = parseMilestoneTimeInput(input.value, state.std);
    const bad = res.error || (res.offset !== null && (res.offset < MS_OFFSET_MIN || res.offset > MS_OFFSET_MAX));
    if (bad) {
      input.classList.add('is-invalid');
      showToast(res.error || `Task time must be within ${-MS_OFFSET_MIN} min before to ${MS_OFFSET_MAX} min after STD`);
      return;
    }
    input.classList.remove('is-invalid');
    ms.offset = res.offset;
    const row = input.closest('.ms-row');
    const sel = row && row.querySelector('select[data-ms-field="offset"]');
    if (sel) sel.innerHTML = milestoneOffsetOptions(ms.offset);
    input.blur();
    updateMilestoneTimers();
    saveActiveFlight();
  }

  /* ========================================================================
     SETT 5A: FTL Calculator (logic in ftl.js; OM-A Chapter 7)
     ======================================================================== */
  const FTL_KEY = 'fltsumm_ftl_v1';

  /** "1325", "13:25", "925" -> minutes after midnight; '' -> null; bad -> undefined. */
  function ftlParseClock(raw) {
    const v = String(raw || '').trim().replace(/[zZ]$/, '');
    if (!v) return null;
    const m = v.match(/^(\d{1,2}):?(\d{2})$/);
    if (!m) return undefined;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh > 23 || mm > 59) return undefined;
    return hh * 60 + mm;
  }

  /**
   * Durations: "4:30" -> 270. Digits only: in hours mode (cumulative totals) "150" = 150 h;
   * otherwise "430" = 4:30 and "4" = 4 h. '' -> null; bad -> undefined.
   */
  function ftlParseDuration(raw, hoursMode) {
    const v = String(raw || '').trim();
    if (!v) return null;
    let m = v.match(/^(\d{1,4}):(\d{2})$/);
    if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : undefined;
    m = v.match(/^\d{1,4}(\.\d{1,2})?$/);
    if (!m) return undefined;
    if (hoursMode || v.includes('.')) return Math.round(Number(v) * 60);
    if (v.length <= 2) return Number(v) * 60;
    const mins = Number(v.slice(-2));
    return mins < 60 ? Number(v.slice(0, -2)) * 60 + mins : undefined;
  }

  function ftlInputs() {
    return dom.ftlForm ? Array.from(dom.ftlForm.querySelectorAll('[data-ftl]')) : [];
  }

  function ftlSave() {
    const vals = {};
    ftlInputs().forEach((el) => {
      vals[el.getAttribute('data-ftl')] = el.value;
    });
    writeJsonKey(FTL_KEY, vals);
  }

  function ftlRestore() {
    const vals = readJsonKey(FTL_KEY);
    if (!vals || typeof vals !== 'object') return;
    ftlInputs().forEach((el) => {
      const k = el.getAttribute('data-ftl');
      if (typeof vals[k] === 'string') el.value = vals[k];
    });
  }

  function ftlReadForm() {
    const get = (k) => {
      const el = dom.ftlForm.querySelector(`[data-ftl="${k}"]`);
      return el ? el.value : '';
    };
    const invalid = [];
    const clockOf = (k) => {
      const v = ftlParseClock(get(k));
      if (v === undefined) invalid.push(k);
      return v === undefined ? null : v;
    };
    const durOf = (k, hoursMode) => {
      const v = ftlParseDuration(get(k), hoursMode);
      if (v === undefined) invalid.push(k);
      return v === undefined ? null : v;
    };
    const acclim = get('acclim');
    const input = {
      crew: get('crew') === 'CC' ? 'CC' : 'FC',
      fleet: get('fleet') === 'WB' ? 'A330' : 'B737',
      atBase: get('atBase') !== 'station',
      sectors: Number(get('sectors')) || 1,
      firstStdLocal: clockOf('firstStd'),
      reportLocal: clockOf('report'),
      lastOnChocksLocal: clockOf('onChocks'),
      acclimatised: acclim === 'yes',
      restBand: acclim === '18-30' ? '18-30' : 'other',
      twoPilot: get('twoPilot') !== 'no',
      longestSectorMins: durOf('longest'),
      inflightRestMins: durOf('ifr'),
      inflightRestIn: get('ifrIn') === 'seat' ? 'seat' : 'bunk',
      splitRestMins: durOf('split'),
      originalReportLocal: clockOf('origReport'),
      standbyMins: durOf('standby'),
      longHaul: get('longHaul') === 'yes',
      cum: { d7: durOf('d7', true), d14: durOf('d14', true), d28: durOf('d28', true), fh28: durOf('fh28', true), fh12m: durOf('fh12', true) }
    };
    Object.keys(input).forEach((k) => {
      if (input[k] === null) delete input[k];
    });
    Object.keys(input.cum).forEach((k) => {
      if (input.cum[k] === null) delete input.cum[k];
    });
    return { input, invalid };
  }

  function renderFtl() {
    if (!dom.ftlForm || !dom.ftlResult || !window.FTL) return;
    const F = window.FTL;
    const { input, invalid } = ftlReadForm();
    ftlInputs().forEach((el) => el.classList.toggle('is-invalid', invalid.includes(el.getAttribute('data-ftl'))));
    dom.ftlForm.classList.toggle('is-cabin', input.crew === 'CC');
    const r = F.calculate(input);
    const reportEl = dom.ftlForm.querySelector('[data-ftl="report"]');
    if (reportEl) reportEl.placeholder = Number.isFinite(r.reportLocal) && !Number.isFinite(input.reportLocal) ? F.clock(r.reportLocal) : 'auto from STD';
    const warn = r.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('');
    if (!r.ok) {
      dom.ftlResult.innerHTML = `<ul class="ftl-warnings">${warn}</ul>`;
      return;
    }
    const tile = (label, value, sub, cls = '') =>
      `<div class="ftl-tile ${cls}"><span class="icc-meta-label">${label}</span><strong class="mono">${escapeHtml(value)}</strong>${sub ? `<span class="duty-time-sub">${escapeHtml(sub)}</span>` : ''}</div>`;
    const actual = !r.usingLatest;
    const tiles = [
      tile('Max FDP', F.fmt(r.maxFdpMins), `Table ${r.table.table} • ${r.table.row} • ${r.table.col} sector${r.table.col > 1 ? 's' : ''}`),
      tile('Allowable FDP', F.fmt(r.allowableFdpMins), r.extensionMins ? `incl. +${F.fmt(r.extensionMins)} extension` : 'no extension', 'is-key'),
      tile('Latest on-chocks', `${F.clock(r.latestOnChocksLocal)} LT`, `FDP from ${F.clock(r.fdpStartLocal)} LT`, 'is-key'),
      tile('With PIC discretion', `${F.clock(r.withDiscretionOnChocksLocal)} LT`, `+${F.fmt(r.discretionMins)} max${r.discretionEarlyMins < r.discretionMins ? ` (${F.fmt(r.discretionEarlyMins)} before non-final sectors)` : ''}`)
    ];
    const rows = [
      ['Report', `${F.clock(r.reportLocal)} LT`],
      [actual ? 'Last on-chocks' : 'On-chocks (at latest)', `${F.clock(r.lastOnChocksLocal)} LT`],
      [actual ? 'FDP used / margin' : 'FDP', actual ? `${F.fmt(r.fdpUsedMins)} / ${F.fmt(r.fdpMarginMins)}` : F.fmt(r.allowableFdpMins)],
      [`Duty end (+${r.postFlightMins} min)`, `${F.clock(r.dutyEndLocal)} LT`],
      ['Duty', F.fmt(r.dutyMins)],
      ['Min rest', F.fmt(r.minRestMins)],
      ['Earliest next report', `${F.clock(r.earliestNextReportLocal)} LT`]
    ];
    const cum = r.cumulative.length
      ? `<table class="ftl-cum"><thead><tr><th>Cumulative</th><th class="num">Total</th><th class="num">Limit</th><th class="num">Left</th></tr></thead><tbody>${r.cumulative
          .map((c) => `<tr class="${c.over ? 'is-over' : ''}"><td>${escapeHtml(c.label)}</td><td class="mono num">${F.fmt(c.total)}</td><td class="mono num">${F.fmt(c.limit)}</td><td class="mono num">${F.fmt(c.remaining)}</td></tr>`)
          .join('')}</tbody></table>`
      : '';
    const t = F.TABLES[r.table.table];
    const tableHtml = `<details class="ftl-more ftl-table-ref"><summary>${escapeHtml(t.title)}</summary><div class="icc-table-wrap"><table class="ftl-ref"><thead><tr><th>${r.table.table === 'A' || r.table.table === 'C' ? 'Local start' : 'Preceding rest'}</th>${[1, 2, 3, 4, 5, 6, 7, '8+'].map((n) => `<th class="num">${n}</th>`).join('')}</tr></thead><tbody>${Object.keys(t.rows)
      .map((k) => `<tr><td class="mono">${escapeHtml(k)}</td>${t.rows[k].map((v, i) => `<td class="mono num${k === r.table.row && i + 1 === r.table.col ? ' is-hit' : ''}">${F.fmt(Math.round(v * 60))}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div></details>`;
    dom.ftlResult.innerHTML = `
      ${warn ? `<ul class="ftl-warnings">${warn}</ul>` : ''}
      <div class="ftl-tiles">${tiles.join('')}</div>
      <dl class="ftl-rows">${rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd class="mono">${escapeHtml(v)}</dd></div>`).join('')}</dl>
      ${r.flags.length ? `<ul class="ftl-flags">${r.flags.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ul>` : ''}
      ${cum}
      <ul class="ftl-notes">${r.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
      ${tableHtml}`;
  }

  function ftlSetField(k, v) {
    const el = dom.ftlForm.querySelector(`[data-ftl="${k}"]`);
    if (el) el.value = v;
  }

  /** Fill the calculator from the loaded duty day (crew report times, sectors, last IN / STA). */
  function ftlLoadFromDuty() {
    const ctx = getSummaryDay();
    const day = ctx.day;
    if (!ctx.isDuty || !day || !day.sectors.length) {
      if (dom.ftlLoadStatus) dom.ftlLoadStatus.textContent = 'No duty day loaded — load a Crew Trip Report first.';
      return;
    }
    const crew = (dom.ftlForm.querySelector('[data-ftl="crew"]') || {}).value === 'CC' ? 'CC' : 'FC';
    const first = day.sectors[0];
    const last = day.sectors[day.sectors.length - 1];
    const fleet = dutyFleet();
    ftlSetField('fleet', window.FTL.fleetGroup(fleet) === 'WB' ? 'WB' : 'B737');
    ftlSetField('atBase', dutyStartsAtBase(first) ? 'base' : 'station');
    ftlSetField('sectors', String(Math.min(8, day.sectors.length)));
    ftlSetField('firstStd', first.stdLocal || '');
    ftlSetField('report', crew === 'FC' && isValidHHMM(day.reportLocal) ? day.reportLocal : '');
    // Last on-chocks in report-station local time (IN if logged, else STA)
    const duty = computeDutyTime(day, crew);
    let onChocks = '';
    if (duty && duty.ftl && duty.ftl.ok) onChocks = window.FTL.clock(duty.ftl.lastOnChocksLocal);
    ftlSetField('onChocks', onChocks ? `${onChocks.slice(0, 2)}:${onChocks.slice(2)}` : '');
    // Longest scheduled sector
    let longest = 0;
    day.sectors.forEach((sec) => {
      const o = sectorTzOffsets(sec);
      let mins = null;
      if (isValidHHMM(sec.std) && isValidHHMM(sec.sta)) mins = hhmmToMinutes(sec.sta) - hhmmToMinutes(sec.std);
      else if (isValidHHMM(sec.stdLocal) && isValidHHMM(sec.staLocal) && o.depOff !== null && o.arrOff !== null) {
        mins = hhmmToMinutes(sec.staLocal) - o.arrOff - (hhmmToMinutes(sec.stdLocal) - o.depOff);
      }
      if (mins !== null) longest = Math.max(longest, (((mins % 1440) + 1440) % 1440));
    });
    ftlSetField('longest', longest ? window.FTL.fmt(longest) : '');
    if (dom.ftlLoadStatus) {
      dom.ftlLoadStatus.textContent = `Loaded ${fmtDate(day.date)} • ${day.sectors.length} sector${day.sectors.length > 1 ? 's' : ''} • ${duty && duty.isPlanned ? 'on-chocks from STA' : 'actual IN'}`;
    }
    ftlSave();
    renderFtl();
    // With a roster loaded, fill the cumulative hours too (Roster + History, before this duty)
    if (window.RosterEngine && Object.keys(window.RosterEngine.loadStore().rosters || {}).length) {
      const before = dom.ftlLoadStatus ? dom.ftlLoadStatus.textContent : '';
      if (ftlLoadRosterCumulative({ quiet: true }) && dom.ftlLoadStatus) dom.ftlLoadStatus.textContent = `${before} • ${dom.ftlLoadStatus.textContent}`;
    }
  }

  function bindFtl() {
    dom.ftlForm = document.getElementById('ftl-form');
    dom.ftlResult = document.getElementById('ftl-result');
    dom.ftlLoadStatus = document.getElementById('ftl-load-status');
    if (!dom.ftlForm) return;
    ftlRestore();
    dom.ftlForm.addEventListener('input', (e) => {
      if (!e.target.matches('[data-ftl]')) return;
      ftlSave();
      renderFtl();
    });
    dom.ftlForm.addEventListener('change', (e) => {
      if (!e.target.matches('[data-ftl]')) return;
      ftlSave();
      renderFtl();
    });
    const load = document.getElementById('btn-ftl-load');
    if (load) load.addEventListener('click', ftlLoadFromDuty);
    const rosterCum = document.getElementById('btn-ftl-roster-cum');
    if (rosterCum) rosterCum.addEventListener('click', () => ftlLoadRosterCumulative());
    const reset = document.getElementById('btn-ftl-reset');
    if (reset) {
      reset.addEventListener('click', () => {
        ftlInputs().forEach((el) => {
          if (el.tagName === 'SELECT') el.selectedIndex = el.id === 'ftl-sectors' ? 2 : 0;
          else el.value = '';
        });
        if (dom.ftlLoadStatus) dom.ftlLoadStatus.textContent = '';
        ftlSave();
        renderFtl();
      });
    }
    // Summary: "Show cabin crew duty" toggle (re-rendered with the summary, so delegate)
    document.addEventListener('change', (e) => {
      if (!e.target.matches('[data-duty-cc-toggle]')) return;
      try {
        localStorage.setItem(SHOW_CC_DUTY_KEY, e.target.checked ? '1' : '0');
      } catch (err) {
        /* optional */
      }
      renderDaySummary();
    });
    renderFtl();
  }

  function bindMilestones() {
    if (!dom.msList) return;
    const findMs = (el) => {
      const row = el.closest('[data-ms-id]');
      return row ? (state.milestones || []).find((m) => m.id === row.getAttribute('data-ms-id')) : null;
    };
    dom.msList.addEventListener('input', (e) => {
      const ms = findMs(e.target);
      if (!ms) return;
      const field = e.target.getAttribute('data-ms-field');
      if (field === 'title') {
        ms.title = e.target.value;
      } else if (field === 'offset') {
        const off = parseMilestoneOffset(e.target.value);
        e.target.classList.toggle('is-invalid', off === undefined);
        if (off === undefined) return;
        ms.offset = off;
      } else {
        return;
      }
      updateMilestoneTimers();
      saveActiveFlight();
    });
    dom.msList.addEventListener('change', (e) => {
      const ms = findMs(e.target);
      if (!ms) return;
      const field = e.target.getAttribute('data-ms-field');
      if (field === 'time') {
        applyMilestoneCustomTime(ms, e.target);
        return;
      }
      if (field === 'done') {
        ms.done = e.target.checked;
        ms.doneAtMs = ms.done ? Date.now() : null;
        updateMilestoneTimers();
        saveActiveFlight();
      }
    });
    dom.msList.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-ms-field="time"]')) {
        e.preventDefault();
        e.target.blur();
      }
    });
    dom.msList.addEventListener('click', (e) => {
      const del = e.target.closest('[data-ms-del]');
      if (!del) return;
      const ms = findMs(del);
      if (!ms) return;
      state.milestones = state.milestones.filter((m) => m !== ms);
      renderMilestones();
      saveActiveFlight();
    });
    if (dom.btnMsAdd) {
      dom.btnMsAdd.addEventListener('click', () => {
        const list = ensureMilestones();
        if (list.length >= MS_MAX) return;
        list.push({ id: msId(), title: '', offset: null, done: false, doneAtMs: null });
          renderMilestones();
        saveActiveFlight();
        const inputs = dom.msList.querySelectorAll('.ms-title');
        if (inputs.length) inputs[inputs.length - 1].focus();
      });
    }
  }

  /* ---------- SETT: Pre-Departure Tasks ---------- */
  function showSopMsg(text, isError) {
    if (!dom.sopOffsetMsg) return;
    dom.sopOffsetMsg.hidden = !text;
    dom.sopOffsetMsg.textContent = text || '';
    dom.sopOffsetMsg.classList.toggle('is-error', Boolean(isError));
  }

  function renderSopSettings() {
    if (!dom.sopOffsetPills) return;
    const offsets = getMsOffsets();
    dom.sopOffsetPills.innerHTML = offsets.length
      ? offsets
          .map(
            (o) => `<span class="sop-pill mono" role="listitem">${escapeHtml(formatMilestoneOffset(o))}m<button type="button" class="sop-pill-del" data-sop-offset="${o}" aria-label="Remove ${escapeHtml(formatMilestoneOffset(o))} minutes" title="Remove">&times;</button></span>`
          )
          .join('')
      : '<span class="field-hint">No offsets. Add one below or tap Reset Offsets.</span>';

    const tasks = getMsDefaults();
    dom.sopTaskList.innerHTML = tasks.length
      ? tasks
          .map(
            (t, i) => `
      <div class="sop-task-row" role="listitem" data-sop-idx="${i}">
        <span class="sop-task-num mono">${i + 1}.</span>
        <input type="text" class="ms-input sop-task-name" data-sop-field="title" maxlength="40" autocomplete="off" placeholder="Custom task\u2026" value="${escapeHtml(t.title)}" aria-label="Default task ${i + 1} name">
        <span class="ms-offset-wrap sop-task-offset"><select class="ms-input ms-offset mono" data-sop-field="offset" aria-label="Default task ${i + 1} minutes from STD">${milestoneOffsetOptions(t.offset)}</select></span>
        <button type="button" class="ms-del sop-task-del" data-sop-del="${i}" aria-label="Delete default task ${i + 1}" title="Delete">&times;</button>
      </div>`
          )
          .join('')
      : '<div class="field-hint">No default tasks: new sectors start with an empty 2B list.</div>';
    dom.sopTaskCount.textContent = `${tasks.length}/${MS_MAX}`;
    dom.btnSopAddTask.disabled = tasks.length >= MS_MAX;
  }

  function addSopOffset() {
    const raw = dom.sopOffsetInput.value;
    const off = parseMilestoneOffset(raw);
    if (off === null) return showSopMsg('Enter minutes, e.g. 45 (before STD) or +5 (after STD).', true);
    if (off === undefined) return showSopMsg('Numbers only, e.g. 45, -45 or +5.', true);
    if (off === 0) return showSopMsg('0 is STD itself, so it is not added.', true);
    if (off < MS_OFFSET_MIN || off > MS_OFFSET_MAX) return showSopMsg('Range is -180m to +60m.', true);
    if (getMsOffsets().includes(off)) return showSopMsg(`${formatMilestoneOffset(off)}m is already in the list.`, true);
    msOffsets = sortOffsets(msOffsets.concat(off));
    saveMsOffsets();
    dom.sopOffsetInput.value = '';
    showSopMsg(`Added ${formatMilestoneOffset(off)}m.`, false);
    renderSopSettings();
    renderMilestones();
  }

  function bindSopSettings() {
    if (!dom.sopBox) return;
    dom.btnSopAddOffset.addEventListener('click', addSopOffset);
    dom.sopOffsetInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addSopOffset();
      }
    });
    dom.sopOffsetInput.addEventListener('input', () => showSopMsg(''));
    dom.sopOffsetPills.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sop-offset]');
      if (!btn) return;
      const off = Number(btn.getAttribute('data-sop-offset'));
      msOffsets = msOffsets.filter((o) => o !== off);
      saveMsOffsets();
      showSopMsg(`Removed ${formatMilestoneOffset(off)}m. Tasks already using it keep it.`, false);
      renderSopSettings();
      renderMilestones();
    });
    dom.btnSopResetOffsets.addEventListener('click', async () => {
      const ok = await askChoice({
        title: 'Reset Offsets?',
        message: `Restore the standard list: ${MS_OFFSET_CHOICES.map((o) => `${o}m`).join(', ')}.\nTasks already using a removed offset keep it.`,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: 'Reset', value: 'reset', primary: true }
        ]
      });
      if (ok !== 'reset') return;
      msOffsets = sortOffsets(MS_OFFSET_CHOICES);
      saveMsOffsets();
      showSopMsg('Offsets reset.', false);
      renderSopSettings();
      renderMilestones();
    });
    dom.sopTaskList.addEventListener('input', (e) => {
      const row = e.target.closest('[data-sop-idx]');
      if (!row) return;
      const t = msDefaults[Number(row.getAttribute('data-sop-idx'))];
      if (!t) return;
      const field = e.target.getAttribute('data-sop-field');
      if (field === 'title') t.title = e.target.value;
      else if (field === 'offset') t.offset = e.target.value === '' ? null : Number(e.target.value);
      else return;
      saveMsDefaults();
    });
    dom.sopTaskList.addEventListener('click', (e) => {
      const del = e.target.closest('[data-sop-del]');
      if (!del) return;
      msDefaults.splice(Number(del.getAttribute('data-sop-del')), 1);
      saveMsDefaults();
      renderSopSettings();
    });
    dom.btnSopAddTask.addEventListener('click', () => {
      if (getMsDefaults().length >= MS_MAX) return;
      msDefaults.push({ title: '', offset: null });
      saveMsDefaults();
      renderSopSettings();
      const names = dom.sopTaskList.querySelectorAll('.sop-task-name');
      if (names.length) names[names.length - 1].focus();
    });
    dom.btnSopApply.addEventListener('click', async () => {
      const ok = await askChoice({
        title: 'Apply to Current Flight?',
        message: `Replace the 2B Pre-Departure list on ${state.flightNumber || 'the current sector'} with your ${getMsDefaults().length} default task(s).\nAll ticks on this sector are cleared.`,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: 'Apply', value: 'apply', primary: true }
        ]
      });
      if (ok !== 'apply') return;
      state.milestones = buildMilestonesFromDefaults();
      renderMilestones();
      saveActiveFlight();
      showToast('Default tasks applied to the current sector.');
    });
  }

  function updatePATMinus(nowDateObj) {
    if (!dom.paStdTminus || !dom.paStaTminus) return;
    const nowMs = (nowDateObj || new Date()).getTime();
    const stdTargetMs = resolveScheduleTargetMs(state.date, state.std, nowMs);

    let staTargetMs = null;
    if (isValidHHMM(state.sta)) {
      if (stdTargetMs !== null && isValidHHMM(state.std)) {
        const durMins = forwardDuration(hhmmToMinutes(state.std), hhmmToMinutes(state.sta));
        staTargetMs = stdTargetMs + durMins * 60000;
      } else {
        staTargetMs = resolveScheduleTargetMs(state.date, state.sta, nowMs);
      }
    }

    renderSingleTMinus(dom.paStdTminus, stdTargetMs, nowMs);
    renderSingleTMinus(dom.paStaTminus, staTargetMs, nowMs);
  }

  /* ========================================================================
     Section 2C: Flight Crew Announcements (MH CAM + Pilot Customization)
     ======================================================================== */
  let paPrefs = {
    selectedId: 'welcome_1',
    lang: 'en', // 'en' | 'bm' | 'both'
    custom: {}  // { [id]: { en?: string, bm?: string } }
  };
  let isEditingPA = false;
  let lastFocusedPaTextarea = null;

  function loadPAPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PA_PREFS);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.selectedId === 'string') paPrefs.selectedId = parsed.selectedId;
        if (parsed.lang === 'en' || parsed.lang === 'bm' || parsed.lang === 'both') paPrefs.lang = parsed.lang;
        if (parsed.custom && typeof parsed.custom === 'object') paPrefs.custom = parsed.custom;
      }
    } catch (_) {}
  }

  function savePAPrefs() {
    try {
      localStorage.setItem(STORAGE_KEYS.PA_PREFS, JSON.stringify(paPrefs));
    } catch (_) {}
  }

  function durationWordsBM(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const parts = [];
    if (h) parts.push(`${h} jam`);
    if (m || !h) parts.push(`${m} minit`);
    return parts.join(' ');
  }

  function currentGreetingPair() {
    const hr = new Date().getHours();
    const en = hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening';
    const bm = hr < 12 ? 'pagi' : hr < 14 ? 'tengah hari' : hr < 19 ? 'petang' : 'malam';
    return { en, bm };
  }

  function hasCustomPA(id) {
    const c = paPrefs.custom && paPrefs.custom[id];
    if (!c) return false;
    const base = window.FlightAnnouncements ? window.FlightAnnouncements.getAnnouncementById(id) : null;
    if (!base) return false;
    return (typeof c.en === 'string' && c.en !== base.en) || (typeof c.bm === 'string' && c.bm !== base.bm);
  }

  function getEffectivePAText(id) {
    const base = window.FlightAnnouncements
      ? window.FlightAnnouncements.getAnnouncementById(id)
      : { id: 'welcome_1', title: 'Welcome Announcement', en: '', bm: '' };
    const c = (paPrefs.custom && paPrefs.custom[base.id]) || {};
    return {
      id: base.id,
      title: base.title,
      en: typeof c.en === 'string' ? c.en : base.en,
      bm: typeof c.bm === 'string' ? c.bm : base.bm
    };
  }

  function buildPALiveTokenMap(fMins, computedEtaStr) {
    const greet = currentGreetingPair();
    const depInfo = airportInfo(state.depIcao);
    const arrInfo = airportInfo(state.arrIcao);

    const fltNo = state.flightNumber ? formatFlightNoForPA(state.flightNumber) : null;
    const depCity = (depInfo && (depInfo.city || depInfo.name)) || (state.depIcao ? state.depIcao : null);
    const arrCity = (arrInfo && (arrInfo.city || arrInfo.name)) || (state.arrIcao ? state.arrIcao : null);
    const arrAirport = (arrInfo && arrInfo.name) || arrCity;

    const etaVal = computedEtaStr
      ? computedEtaStr.replace(/\s*\+1d$/, '')
      : isValidHHMM(state.sta)
      ? `${state.sta}Z`
      : null;

    const stdM = hhmmToMinutes(state.std);
    const outM = hhmmToMinutes(state.out);
    const depVar = signedScheduleVariance(stdM, outM);

    return {
      '{GREETING}': { val: greet.en, filled: true },
      '{GREETING_BM}': { val: greet.bm, filled: true },
      '{FLIGHT_NO}': { val: fltNo || '[Flight No]', filled: Boolean(fltNo) },
      '{DEPARTURE}': { val: depCity || '[Departure]', filled: Boolean(depCity) },
      '{DESTINATION}': { val: arrCity || '[Destination]', filled: Boolean(arrCity) },
      '{DESTINATION_AIRPORT}': { val: arrAirport || '[Destination Airport]', filled: Boolean(arrAirport) },
      '{FLIGHT_TIME}': { val: fMins !== null ? durationWords(fMins) : '[Flight Time]', filled: fMins !== null },
      '{FLIGHT_TIME_BM}': { val: fMins !== null ? durationWordsBM(fMins) : '[Masa Penerbangan]', filled: fMins !== null },
      '{PIC_NAME}': { val: state.picName ? state.picName : '[PIC Name]', filled: Boolean(state.picName) },
      '{FO_NAME}': { val: state.foName ? state.foName : '[FO Name]', filled: Boolean(state.foName) },
      '{ICC_NAME}': { val: state.iccName ? state.iccName : '[ICC Name]', filled: Boolean(state.iccName) },
      '{CREW_COUNT}': {
        val: state.crewCount !== '' && state.crewCount !== null && state.crewCount !== undefined ? String(state.crewCount) : '[Crew]',
        filled: state.crewCount !== '' && state.crewCount !== null && state.crewCount !== undefined
      },
      '{ETA}': { val: etaVal || '[ETA]', filled: Boolean(etaVal) },
      '{DEP_DELAY}': {
        val: depVar !== null && depVar > 0 ? `by ${durationWords(depVar)}` : 'shortly',
        filled: true
      },
      '{DEP_DELAY_BM}': {
        val: depVar !== null && depVar > 0 ? `selama ${durationWordsBM(depVar)}` : 'sebentar',
        filled: true
      }
    };
  }

  function renderInlineTokens(rawStr, tokenMap) {
    const str = String(rawStr || '');
    const tokenRegex = /\{[A-Z_]+\}/g;
    let html = '';
    let lastIdx = 0;
    let match;
    while ((match = tokenRegex.exec(str)) !== null) {
      html += escapeHtml(str.slice(lastIdx, match.index)).replace(/\n/g, '<br>');
      const entry = tokenMap[match[0]];
      if (entry) {
        const cls = entry.filled ? 'pa-live-val' : 'pa-live-placeholder';
        html += `<span class="${cls}">${escapeHtml(entry.val)}</span>`;
      } else {
        html += escapeHtml(match[0]);
      }
      lastIdx = match.index + match[0].length;
    }
    html += escapeHtml(str.slice(lastIdx)).replace(/\n/g, '<br>');
    return html;
  }

  function renderChoiceOptionsHTML(options, tokenMap) {
    return options
      .map(
        (opt, idx) =>
          `<span class="pa-choice-opt pa-choice-opt-${idx % 3}">${renderInlineTokens(opt.trim(), tokenMap)}</span>`
      )
      .join('<span class="pa-choice-sep" aria-hidden="true">/</span>');
  }

  function renderClauseWithChoices(clause, tokenMap) {
    // 1. Spaced slash choices (e.g., "runway spacing / weather conditions")
    if (/\s+\/\s+/.test(clause)) {
      let working = clause;
      let prefix = '';
      let suffix = '';

      // Keep trailing sentence punctuation outside the last choice pill
      const trailPunct = working.match(/([.!?]+)$/);
      if (trailPunct) {
        suffix = trailPunct[1];
        working = working.slice(0, -suffix.length);
      }

      // Peel common introductory lead-in before Option 1
      const introMatch = working.match(
        /^(.*?\b(?:while we wait for|due to|because of|expected to be|forecast to be|reported to be|required to|sementara kami menunggu|disebabkan oleh|disebabkan keadaan|disebabkan|atas faktor|diramalkan|dijangka|dilaporkan)\s+)/i
      );
      if (introMatch && /\s+\/\s+/.test(working.slice(introMatch[1].length))) {
        prefix = introMatch[1];
        working = working.slice(prefix.length);
      }

      // Peel common concluding tail after the final Option
      const outroMatch = working.match(
        /(\s+(?:on final approach\b.*|to be completed\b.*|(?:at|in|into|di)\s+(?:\{[A-Z_]+\}|[A-Z][A-Za-z\s]*)$|selesai\b.*))$/i
      );
      if (outroMatch && /\s+\/\s+/.test(working.slice(0, -outroMatch[1].length))) {
        suffix = outroMatch[1] + suffix;
        working = working.slice(0, -outroMatch[1].length);
      }

      const opts = working.split(/\s+\/\s+/).filter(Boolean);
      if (opts.length >= 2) {
        return (
          renderInlineTokens(prefix, tokenMap) +
          renderChoiceOptionsHTML(opts, tokenMap) +
          renderInlineTokens(suffix, tokenMap)
        );
      }
    }

    // 2. Compact word/word slash choices (e.g., "morning/afternoon/evening", ignoring 1-char codes like A/C, S/N)
    const compactSlashRe = /\b([A-Za-z]{2,}(?:\/[A-Za-z]{2,})+)\b/g;
    if (compactSlashRe.test(clause)) {
      compactSlashRe.lastIndex = 0;
      let out = '';
      let last = 0;
      let m;
      while ((m = compactSlashRe.exec(clause)) !== null) {
        out += renderInlineTokens(clause.slice(last, m.index), tokenMap);
        out += renderChoiceOptionsHTML(m[1].split('/'), tokenMap);
        last = m.index + m[0].length;
      }
      out += renderInlineTokens(clause.slice(last), tokenMap);
      return out;
    }

    return renderInlineTokens(clause, tokenMap);
  }

  function renderParagraphWithChoices(para, tokenMap) {
    // Support explicit parenthesized or bracketed choice groups first: (opt1 / opt2) or [opt1 / opt2]
    const bracketChoiceRe = /([(\[])([^()[\]\n]*\/[^()[\]\n]*)([)\]])/g;
    let cursor = 0;
    let m;
    const chunks = [];

    const processUnbracketed = (segment) => {
      if (!segment) return '';
      // Split along clause delimiters while preserving delimiters
      const parts = segment.split(/([.,;!?]\s+|\n)/);
      return parts
        .map((part, i) => (i % 2 === 1 ? escapeHtml(part).replace(/\n/g, '<br>') : renderClauseWithChoices(part, tokenMap)))
        .join('');
    };

    while ((m = bracketChoiceRe.exec(para)) !== null) {
      const inner = m[2];
      // Ignore 1-char aviation codes inside parentheses like (A/C)
      const rawOpts = inner.split(/\s*\/\s*/).filter(Boolean);
      const isShortAbbrev = rawOpts.length === 2 && rawOpts[0].length === 1 && rawOpts[1].length === 1;
      if (rawOpts.length >= 2 && !isShortAbbrev) {
        chunks.push(processUnbracketed(para.slice(cursor, m.index)));
        chunks.push(renderChoiceOptionsHTML(rawOpts, tokenMap));
        cursor = m.index + m[0].length;
      }
    }
    chunks.push(processUnbracketed(para.slice(cursor)));
    return chunks.join('');
  }

  function formatPAScriptHTML(templateText, tokenMap) {
    const paragraphs = String(templateText || '')
      .trim()
      .split(/\n\s*\n/)
      .filter(Boolean);

    if (paragraphs.length === 0) {
      return '<p class="pa-script-p is-muted">No announcement text configured. Tap "Customize Words" to write your script.</p>';
    }

    return paragraphs
      .map((para) => `<p class="pa-script-p">${renderParagraphWithChoices(para, tokenMap)}</p>`)
      .join('');
  }

  function populatePAAnnouncementControls() {
    if (!window.FlightAnnouncements || !dom.paAnnSelect) return;
    const { ANNOUNCEMENT_GROUPS, PA_TOKENS } = window.FlightAnnouncements;

    // 1. Populate Dropdown
    dom.paAnnSelect.innerHTML = '';
    const chipItems = [];
    ANNOUNCEMENT_GROUPS.forEach((grp) => {
      const optgroup = document.createElement('optgroup');
      optgroup.label = grp.group;
      grp.items.forEach((item) => {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.title;
        optgroup.appendChild(opt);
        if (item.shortLabel) chipItems.push(item);
      });
      dom.paAnnSelect.appendChild(optgroup);
    });

    // 2. Populate Quick-Pick Chips
    dom.paQuickChips.innerHTML = chipItems
      .map(
        (item) =>
          `<button type="button" class="pa-chip" data-pa-id="${escapeHtml(item.id)}">${escapeHtml(item.shortLabel)}</button>`
      )
      .join('');

    // 3. Populate Dynamic Token Insert Bar
    dom.paTokenBar.innerHTML = PA_TOKENS.map(
      (t) =>
        `<button type="button" class="pa-token-btn mono" data-pa-token="${escapeHtml(t.token)}" title="Insert ${escapeHtml(t.label)}">+ ${escapeHtml(t.token)}</button>`
    ).join('');
  }

  function syncPAEditorFields() {
    if (!dom.paEditEn || !dom.paEditBm) return;
    const eff = getEffectivePAText(paPrefs.selectedId);
    dom.paEditEn.value = eff.en;
    dom.paEditBm.value = eff.bm;
    dom.groupPaEditEn.hidden = paPrefs.lang === 'bm';
    dom.groupPaEditBm.hidden = paPrefs.lang === 'en';
  }

  function renderPAAnnouncements(fMinsOverride, etaOverride) {
    if (!dom.paAnnReader || !window.FlightAnnouncements) return;
    const fMins =
      fMinsOverride !== undefined
        ? fMinsOverride
        : isValidHHMM(state.plannedFlightTime)
        ? hhmmToMinutes(state.plannedFlightTime)
        : null;

    const eff = getEffectivePAText(paPrefs.selectedId);
    paPrefs.selectedId = eff.id;

    if (dom.paAnnSelect.value !== eff.id) {
      dom.paAnnSelect.value = eff.id;
    }

    // Update quick-chip active state
    dom.paQuickChips.querySelectorAll('[data-pa-id]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-pa-id') === eff.id);
    });

    // Update language toggle state
    dom.btnPaLangEn.setAttribute('aria-pressed', String(paPrefs.lang === 'en'));
    dom.btnPaLangBm.setAttribute('aria-pressed', String(paPrefs.lang === 'bm'));
    dom.btnPaLangBoth.setAttribute('aria-pressed', String(paPrefs.lang === 'both'));

    // Customised badge & Reset button state
    const customised = hasCustomPA(eff.id);
    dom.paCustomBadge.hidden = !customised;
    if (dom.btnPaReset) dom.btnPaReset.disabled = !customised;

    const tokenMap = buildPALiveTokenMap(fMins, etaOverride);

    if (paPrefs.lang === 'en') {
      dom.paAnnReader.innerHTML = `<div class="pa-lang-block">${formatPAScriptHTML(eff.en, tokenMap)}</div>`;
    } else if (paPrefs.lang === 'bm') {
      dom.paAnnReader.innerHTML = `<div class="pa-lang-block">${formatPAScriptHTML(eff.bm, tokenMap)}</div>`;
    } else {
      // Per MH CAM 1.4.1: Bahasa Malaysia first, followed by English
      dom.paAnnReader.innerHTML = `
        <div class="pa-lang-block">
          <div class="pa-lang-heading mono">1. Bahasa Malaysia</div>
          ${formatPAScriptHTML(eff.bm, tokenMap)}
        </div>
        <div class="pa-lang-block">
          <div class="pa-lang-heading mono">2. English</div>
          ${formatPAScriptHTML(eff.en, tokenMap)}
        </div>
      `;
    }

    if (isEditingPA) {
      dom.groupPaEditEn.hidden = paPrefs.lang === 'bm';
      dom.groupPaEditBm.hidden = paPrefs.lang === 'en';
    }
  }

  function renderSummary(m) {
    const unit = state.fuelUnit === 'lbs' ? 'LBS' : 'KG';
    const planTag = (key) => (isPlan(key) ? ' <span class="is-muted">(plan)</span>' : '');
    const t = (v, key) => (v ? `${escapeHtml(v)}Z${key ? planTag(key) : ''}` : '<span class="is-muted">--:--</span>');
    const dash = '<span class="is-muted">--</span>';
    const delta = (d, suffix, label) => {
      if (d === null || d === undefined) return '';
      const cls = d > 0 ? 'is-over' : d < 0 ? 'is-under' : 'is-muted';
      const txt = suffix === 'm' ? signedMins(d) : `${d > 0 ? '+' : ''}${formatNumber(d)}`;
      return ` <span class="${cls}">(${txt} ${label})</span>`;
    };
    const fuel = (v) => (v !== null && v !== undefined ? `${formatNumber(v)} ${unit}` : dash);
    const row = (label, value, cls) => `<dt>${label}</dt><dd${cls ? ` class="${cls}"` : ''}>${value}</dd>`;

    const plannedFlt = isValidHHMM(state.plannedFlightTime) ? hhmmToMinutes(state.plannedFlightTime) : null;
    const plannedBlk = resolvePlannedBlock(state);
    const tOutStd = settingMins('taxiOutMins');
    const tInStd = settingMins('taxiInMins');
    const stdTaxiFuel = stdFuelIn('taxiOutFuel', state.fuelUnit);
    const stdTaxiInFuel = stdFuelIn('taxiInFuel', state.fuelUnit);
    const fPlannedBlock = parseFuelValue(state.plannedBlockFuel);
    const fPlannedTrip = parseFuelValue(state.plannedTripFuel);
    const fOff = parseFuelValue(state.fuelOffChocks);

    if (dom.closeoutFlightLabel) {
      dom.closeoutFlightLabel.textContent = state.flightNumber
        ? `${state.flightNumber} ${sectorRouteLabel(state)}`
        : 'Current Sector';
    }

    // Readiness (dry-run validation, no field highlighting)
    const pill = dom.summaryReadinessPill;
    pill.classList.remove('is-ready', 'is-pending');
    pill.removeAttribute('data-jump-id');
    pill.removeAttribute('role');
    pill.removeAttribute('tabindex');
    if (state.isClosed) {
      pill.textContent = 'CLOSED & LOCKED';
      pill.classList.add('is-ready');
      dom.summaryReadiness.innerHTML = `Sector closed ${escapeHtml(formatClosedTimestamp(state.closedAt))}. Export PDF or Print below.`;
      dom.validationBanner.hidden = true;
      dom.tabSummaryDot.hidden = false;
      dom.tabSummaryDot.classList.remove('is-pending');
      return;
    }
    const { errors } = validateForClose({ highlight: false });
    if (errors.length === 0) {
      dom.validationBanner.hidden = true; // clear stale Close Flight errors once resolved
      pill.textContent = 'READY TO CLOSE';
      pill.classList.add('is-ready');
      const planItems = PLAN_KEYS.filter((k) => isPlan(k)).map((k) => ({
        el: document.getElementById(PLAN_INPUT_IDS[k]),
        message: `${PLAN_LABELS[k]} is still planned (grey) \u2014 enter actual or tap PLAN \u2713`
      }));
      dom.summaryReadiness.innerHTML = planItems.length
        ? `All required items have a value. <strong>Still planned &mdash; tap to review:</strong>${outstandingListHtml(planItems, 'is-plan')}`
        : 'All required items complete. Review the figures above, then Close Flight.';
      dom.tabSummaryDot.hidden = false;
      dom.tabSummaryDot.classList.remove('is-pending');
    } else {
      pill.textContent = `${errors.length} OUTSTANDING \u203A`;
      pill.classList.add('is-pending');
      pill.setAttribute('role', 'button');
      pill.setAttribute('tabindex', '0');
      dom.summaryReadiness.innerHTML = `<strong>Required before Close Flight &mdash; tap an item to go to it:</strong>${outstandingListHtml(errors, 'is-error')}`;
      pill.setAttribute('data-jump-id', errors[0].el && errors[0].el.id ? errors[0].el.id : '');
      dom.tabSummaryDot.hidden = true;
    }
  }

  /* ========================================================================
     Persistence (localStorage + 20 MB IndexedDB mirror & overflow)
     ======================================================================== */
  const STORAGE_LIMIT_BYTES = 20 * 1024 * 1024; // 20 MB flight data storage budget
  const APP_CACHE_LIMIT_BYTES = 20 * 1024 * 1024; // 20 MB offline app cache budget
  const IDB_NAME = 'fltsumm_efb_storage_v1';
  const IDB_STORE = 'kv';
  let idbPromise = null;

  function openStorageDB() {
    if (idbPromise) return idbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  async function idbPut(key, value) {
    const db = await openStorageDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbGet(key) {
    const db = await openStorageDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbDelete(key) {
    const db = await openStorageDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbEstimateBytes() {
    const db = await openStorageDB();
    if (!db) return 0;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          let bytes = 0;
          for (const val of req.result || []) {
            if (typeof val === 'string') bytes += val.length * 2;
            else if (val) bytes += JSON.stringify(val).length * 2;
          }
          resolve(bytes);
        };
        req.onerror = () => resolve(0);
      } catch (_) {
        resolve(0);
      }
    });
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist();
      }
    } catch (_) {
      /* optional browser hint */
    }
  }

  async function hydrateFromIndexedDB() {
    try {
      let changed = false;
      const idbHistRaw = await idbGet(STORAGE_KEYS.HISTORY);
      if (typeof idbHistRaw === 'string') {
        const parsed = JSON.parse(idbHistRaw);
        if (Array.isArray(parsed) && parsed.length > historyRecords.length) {
          historyRecords = parsed;
          normaliseHistoryDates();
          changed = true;
        }
      }
      if (!localStorage.getItem(STORAGE_KEYS.ACTIVE_FLIGHT)) {
        const idbActiveRaw = await idbGet(STORAGE_KEYS.ACTIVE_FLIGHT);
        if (typeof idbActiveRaw === 'string') {
          const parsed = JSON.parse(idbActiveRaw);
          if (parsed && typeof parsed === 'object') {
            state = Object.assign(createBlankFlightState(), parsed);
            if (!state.date) state.date = getTodayUTC();
            convertRecordToKg(state);
            canonFlightNumber(state);
            changed = true;
          }
        }
      }
      if (!dutyDay) {
        const idbDutyRaw = await idbGet(STORAGE_KEYS.DUTY_DAY);
        if (typeof idbDutyRaw === 'string') {
          const parsed = JSON.parse(idbDutyRaw);
          if (parsed && Array.isArray(parsed.days) && parsed.days.length > 0) {
            dutyDay = parsed;
            dutyDay.days.forEach((d) => (d.sectors || []).forEach((sec) => { convertRecordToKg(sec); canonFlightNumber(sec); }));
            changed = true;
          }
        }
      }
      if (changed) {
        syncInputsFromState();
        renderHistoryDrawer();
      }
    } catch (_) {
      /* non-fatal hydration fallback */
    }
  }

  function saveDutyDay() {
    const serialized = dutyDay ? JSON.stringify(dutyDay) : null;
    if (serialized) idbPut(STORAGE_KEYS.DUTY_DAY, serialized);
    else idbDelete(STORAGE_KEYS.DUTY_DAY);
    try {
      if (serialized) {
        localStorage.setItem(STORAGE_KEYS.DUTY_DAY, serialized);
      } else {
        localStorage.removeItem(STORAGE_KEYS.DUTY_DAY);
      }
    } catch (err) {
      console.warn('localStorage dutyDay save fell back to 20 MB IndexedDB:', err);
    }
  }

  /** Open sectors saved before v66 may hold the ICAO form (MAS180): show MH like the crew report. */
  function canonFlightNumber(rec) {
    if (rec && !rec.isClosed && typeof rec.flightNumber === 'string') {
      rec.flightNumber = rec.flightNumber.replace(/^MAS\s?(?=\d)/i, 'MH');
    }
  }

  function loadDutyDay() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DUTY_DAY);
      if (!raw) {
        dutyDay = null;
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.days) && parsed.days.length > 0) {
        dutyDay = parsed;
        dutyDay.days.forEach((d) => (d.sectors || []).forEach((sec) => { convertRecordToKg(sec); canonFlightNumber(sec); }));
      } else {
        dutyDay = null;
      }
    } catch (err) {
      dutyDay = null;
    }
  }

  function syncStateIntoDutyDay() {
    if (!dutyDay || !Array.isArray(dutyDay.days)) return;
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day || !Array.isArray(day.sectors)) return;
    if (dutyDay.activeSectorIndex >= 0 && dutyDay.activeSectorIndex < day.sectors.length) {
      day.sectors[dutyDay.activeSectorIndex] = Object.assign({}, state);
    }
  }

  /*
   * Persistence is debounced: typing used to serialise and write the whole active sector and
   * duty day (tens of KB, incl. OFP text) to localStorage on every keystroke. In-memory state
   * and the UI still update instantly; storage is written 400 ms after the last change, and
   * immediately when the app is hidden / closed, a flight is closed, or a sector/day switches.
   */
  const PERSIST_DELAY_MS = 400;
  let persistTimer = null;
  let persistSuspended = false;

  function flushPersist() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (persistSuspended) return;
    const serialized = JSON.stringify(state);
    idbPut(STORAGE_KEYS.ACTIVE_FLIGHT, serialized);
    let lsOk = true;
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_FLIGHT, serialized);
    } catch (err) {
      lsOk = false;
      console.warn('localStorage save fell back to 20 MB IndexedDB:', err);
    }
    if (dutyDay) saveDutyDay();
    const nowStr = getCurrentUTCHHMM();
    if (dom.autosaveStatus) {
      dom.autosaveStatus.textContent = state.isClosed
        ? `Flight locked & archived in local history`
        : lsOk
          ? `Auto-saved locally (${nowStr}Z)`
          : `Auto-saved to extended 20 MB storage (${nowStr}Z)`;
    }
  }

  /** Stop all further writes (used right before Start Fresh clears storage and reloads). */
  function suspendPersist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    persistSuspended = true;
  }

  function saveActiveFlight({ immediate = false } = {}) {
    syncStateIntoDutyDay();
    if (dutyDay) renderDutyDayStrip();
    if (activeTab === 'summary') renderDaySummary();
    if (immediate) {
      flushPersist();
      return;
    }
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(flushPersist, PERSIST_DELAY_MS);
  }

  /** KG-only app: convert an open sector saved in LBS by an earlier build (closed history keeps its unit). */
  function convertRecordToKg(rec) {
    if (!rec || rec.fuelUnit !== 'lbs' || rec.isClosed) return rec;
    ['fuelOffChocks', 'fuelTakeoff', 'fuelLanding', 'fuelOnChocks', 'plannedBlockFuel', 'plannedTripFuel', 'plannedTaxiFuel'].forEach((k) => {
      const v = parseFuelValue(rec[k]);
      if (v !== null) rec[k] = String(Math.round(v * KG_PER_LB));
    });
    rec.fuelUnit = 'kg';
    return rec;
  }

  function loadActiveFlight() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_FLIGHT);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = Object.assign(createBlankFlightState(), parsed);
        if (!state.date) state.date = getTodayUTC();
        convertRecordToKg(state);
        canonFlightNumber(state);
      }
    } catch (err) {
      console.warn('Failed to restore active flight:', err);
    }
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (!raw) {
        historyRecords = [];
        return;
      }
      const parsed = JSON.parse(raw);
      historyRecords = Array.isArray(parsed) ? parsed : [];
      // One-time slim-down of records saved by earlier builds (they carried the full OFP text)
      if (historyRecords.some((r) => r && (r.ofpRawText || r.deckCrew))) {
        historyRecords = historyRecords.map(slimHistoryRecord);
        try {
          localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(historyRecords));
        } catch (e) {
          /* keep in memory; next successful save persists it */
        }
      }
    } catch (err) {
      historyRecords = [];
    }
    normaliseHistoryDates(); // in memory; saved with the next History change
  }

  /** History keeps the logged figures, not the raw OFP / crew report text (largest field, never re-read). */
  function slimHistoryRecord(rec) {
    if (!rec || typeof rec !== 'object') return rec;
    const out = Object.assign({}, rec);
    delete out.ofpRawText;
    delete out.briefingKey;
    delete out.deckCrew;
    return out;
  }

  /**
   * A record's date is the UTC date of departure, but Crew Trip Reports give the LOCAL duty date, so a
   * closed sector can be filed a day out (MH1384 at 07:55 LT leaves at 23:55Z the day before). For each
   * crew-report duty, find the UTC dates that make one continuous duty and start on its local date.
   * The first departure is on the duty date, or the day after when the report time is later on the clock
   * than the departure (report 23:30, depart 00:30). A duty that already fits is left alone.
   */
  function normaliseHistoryDates() {
    const DAYM = 1440;
    const groups = new Map();
    historyRecords.forEach((r) => {
      if (!r || r.dutySource !== 'crew_report' || !r.dutyGroupId || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) return;
      if (!isValidHHMM(r.std || r.out)) return;
      if (!groups.has(r.dutyGroupId)) groups.set(r.dutyGroupId, []);
      groups.get(r.dutyGroupId).push(r);
    });
    let changed = 0;
    groups.forEach((recs) => {
      if (recs.length > 8) return;
      const items = recs.map((r) => {
        const std = hhmmToMinutes(r.std || r.out);
        const out = isValidHHMM(r.out) ? hhmmToMinutes(r.out) : std;
        const inn = isValidHHMM(r.in || r.sta) ? hhmmToMinutes(r.in || r.sta) : out;
        let start = out; // OUT on the day nearest STD (STD 00:05, OUT 23:55 = the evening before)
        while (start < std - DAYM / 2) start += DAYM;
        while (start > std + DAYM / 2) start -= DAYM;
        const off = resolveAirportUtcOffsetMins(r.depIcao, r.depTzOffsetMins, r.date);
        return { r, std, start, end: start + ((inn - out + DAYM) % DAYM), off: Number.isFinite(off) ? off : 0, base: Date.parse(`${r.date}T00:00:00Z`) / 60000 };
      });
      const lbl = String(recs[0].dutyLabel || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
      const dutyDate = (recs.find((r) => r.dutyDate) || {}).dutyDate || (lbl ? `${lbl[3]}-${lbl[2]}-${lbl[1]}` : '');
      const dutyDay = dutyDate ? Date.parse(`${dutyDate}T00:00:00Z`) / 60000 : null;
      const report = hhmmToMinutes((recs.find((r) => isValidHHMM(r.dutyReportLocal)) || {}).dutyReportLocal || '');
      const judge = (shift) => {
        const pos = items.map((x, k) => ({ x, a: x.base + shift[k] * DAYM + x.start, b: x.base + shift[k] * DAYM + x.end, day: shift[k], std: x.base + shift[k] * DAYM + x.std })).sort((p, q) => p.a - q.a);
        const overlap = pos.some((p, k) => k > 0 && p.a < pos[k - 1].b);
        const span = Math.max(...pos.map((p) => p.b)) - pos[0].a;
        let wrongDay = 0;
        if (dutyDay !== null) {
          const local = pos[0].std + pos[0].x.off;
          const clock = ((local % DAYM) + DAYM) % DAYM;
          const want = dutyDay + (report !== null && report > clock ? DAYM : 0);
          // Sectors closed out of order: a later one alone may be past midnight, so only the full day off counts
          wrongDay = Math.abs(Math.floor(local / DAYM) * DAYM - want) / DAYM;
          if (report === null && wrongDay === 1 && clock < 180) wrongDay = 0.5; // no report time: just after midnight may be either
        }
        return [overlap ? 1 : 0, span > 20 * 60 ? 1 : 0, wrongDay, span, shift.reduce((n, d) => n + Math.abs(d), 0)];
      };
      const less = (a, b) => (a.map((v, k) => v - b[k]).find((v) => v !== 0) || 0) < 0;
      const now = items.map(() => 0);
      let best = { shift: now, score: judge(now) };
      if (!best.score[0] && !best.score[1] && best.score[2] < 1) return;
      for (let n = 0; n < 3 ** items.length; n++) {
        const shift = items.map((_, k) => (Math.floor(n / 3 ** k) % 3) - 1);
        const score = judge(shift);
        if (less(score, best.score)) best = { shift, score };
      }
      items.forEach((x, k) => {
        if (!best.shift[k]) return;
        x.r.date = new Date((x.base + best.shift[k] * DAYM) * 60000).toISOString().slice(0, 10);
        changed++;
      });
    });
    return changed;
  }

  function saveHistory() {
    normaliseHistoryDates();
    const serialized = JSON.stringify(historyRecords);
    const estBytes = serialized.length * 2;
    if (estBytes > STORAGE_LIMIT_BYTES) {
      showToast('20 MB history storage limit reached \u2014 clear old History to free space.');
      renderHistoryDrawer();
      return false;
    }
    idbPut(STORAGE_KEYS.HISTORY, serialized);
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, serialized);
    } catch (err) {
      console.warn('localStorage history exceeded 5 MB, saved to 20 MB IndexedDB:', err);
    }
    renderHistoryDrawer();
    if (activeTab === 'settings') renderCacheInfo();
    if (window.RosterApp) window.RosterApp.refresh();
    renderLimitChip();
    if (window.FltSync) window.FltSync.changed();
    return true;
  }

  /* ========================================================================
     UI Rendering & Field Synchronization
     ======================================================================== */
  function populateDelaySelects() {
    [dom.depDelayCode, dom.arrDelayCode].filter(Boolean).forEach((selectEl) => {
      selectEl.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Select IATA Delay Code...';
      selectEl.appendChild(placeholder);

      IATA_DELAY_GROUPS.forEach((grp) => {
        const optgroup = document.createElement('optgroup');
        optgroup.label = grp.group;
        grp.codes.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item.code;
          opt.textContent = item.label;
          optgroup.appendChild(opt);
        });
        selectEl.appendChild(optgroup);
      });
    });
  }

  /* PIC licence: remembered per PIC (staff no., else name) and carried to every sector */
  const PIC_LICENCE_KEY = 'fltsumm_pic_licences_v1';

  function picKey(rec) {
    return String((rec && (rec.picStaffNo || rec.picName)) || '').trim().toUpperCase();
  }

  function loadPicLicences() {
    try {
      return JSON.parse(localStorage.getItem(PIC_LICENCE_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function rememberPicLicence(rec) {
    const k = picKey(rec);
    const lic = String(rec.picLicence || '').trim();
    if (!k || !lic) return;
    const map = loadPicLicences();
    map[k] = lic;
    try {
      localStorage.setItem(PIC_LICENCE_KEY, JSON.stringify(map));
    } catch (e) {
      /* storage unavailable */
    }
    // Same PIC on other sectors of the loaded duty: carry the licence across (unless closed)
    if (dutyDay && Array.isArray(dutyDay.days)) {
      dutyDay.days.forEach((d) =>
        d.sectors.forEach((sec) => {
          if (!sec.isClosed && picKey(sec) === k) sec.picLicence = lic;
        })
      );
    }
  }

  function fillPicLicence(rec) {
    if (!rec || String(rec.picLicence || '').trim() || rec.isClosed) return;
    const k = picKey(rec);
    if (!k) return;
    const lic = loadPicLicences()[k];
    if (lic) rec.picLicence = lic;
  }

  function syncInputsFromState() {
    fillPicLicence(state);
    renderMilestones();
    dom.fltDate.value = fmtDate(state.date || getTodayUTC());
    dom.fltNumber.value = state.flightNumber || '';
    dom.fltReg.value = state.registration || '';
    dom.fltDep.value = state.depIcao || '';
    dom.fltArr.value = state.arrIcao || '';
    dom.fltStd.value = state.std || '';
    dom.fltSta.value = state.sta || '';
    dom.fltPlannedFlightTime.value = state.plannedFlightTime || '';
    Object.entries(dom.crewInputs).forEach(([k, el]) => {
      if (el) el.value = state[k] || '';
    });
    if (dom.crewFoRole) dom.crewFoRole.value = state.foRole || 'FO';
    if (dom.crewThirdRank) dom.crewThirdRank.value = otherCrewRole(state.thirdCrewRank);
    renderThirdCrewVisibility();
    dom.crewCount.value = state.crewCount === '' || state.crewCount === undefined ? '' : String(state.crewCount);
    dom.paxCount.value = state.paxCount === '' || state.paxCount === undefined ? '' : String(state.paxCount);
    dom.fltPlannedBlockTime.value = state.plannedBlockTime || '';

    dom.oooiOut.value = state.out || '';
    dom.oooiOff.value = state.off || '';
    dom.oooiOn.value = state.on || '';
    dom.oooiIn.value = state.in || '';

    if (dom.depDelayAddl) dom.depDelayAddl.value = state.depDelayAddl || '';
    if (dom.depDelayRemarks) dom.depDelayRemarks.value = state.depDelayRemarks || '';
    renderDelayEntriesList('dep');
    if (dom.arrDelayAddl) dom.arrDelayAddl.value = state.arrDelayAddl || '';
    if (dom.arrDelayRemarks) dom.arrDelayRemarks.value = state.arrDelayRemarks || '';
    renderDelayEntriesList('arr');

    dom.fuelOffChocks.value = state.fuelOffChocks || '';
    dom.fuelTakeoff.value = state.fuelTakeoff || '';
    dom.fuelLanding.value = state.fuelLanding || '';
    dom.fuelOnChocks.value = state.fuelOnChocks || '';
    dom.fuelPlannedTaxi.value = state.plannedTaxiFuel || '';
    dom.fuelPlannedBlock.value = state.plannedBlockFuel || '';
    if (dom.fuelPlannedSector) dom.fuelPlannedSector.value = state.plannedSectorFuel || '';
    dom.fuelPlannedTrip.value = state.plannedTripFuel || '';
    dom.fltRemarks.value = state.remarks || '';
    dom.flagAsr.checked = Boolean(state.asrRaised);
    dom.flagAsrRef.value = state.asrRef || '';
    dom.flagFtl.checked = Boolean(state.ftlDiscretion);
    dom.flagFtlRef.value = state.ftlRef || '';
    dom.ofpRawText.value = state.ofpRawText || '';

    updateFuelUnitUI();
    updateFieldSourceBadges();
    updateLockUI();
    recalculateAndRender();
    renderDutyDayStrip();
    renderCabinPositions();
    updateSummaryModeUI();
  }

  function updateFuelUnitUI() {
    const isKg = state.fuelUnit !== 'lbs';
    dom.btnUnitKg.setAttribute('aria-pressed', String(isKg));
    dom.btnUnitLbs.setAttribute('aria-pressed', String(!isKg));
    const unitUpper = isKg ? 'KG' : 'LBS';
    document.querySelectorAll('[data-fuel-unit-label]').forEach((el) => {
      el.textContent = unitUpper;
    });
  }

  function setSingleBadge(badgeEl, groupEl, status) {
    if (!badgeEl || !groupEl) return;
    groupEl.classList.remove('is-autofilled', 'is-manual-needed');
    if (status === 'auto') {
      badgeEl.hidden = false;
      badgeEl.className = 'field-source-badge is-auto mono';
      badgeEl.textContent = 'OFP Auto';
      groupEl.classList.add('is-autofilled');
    } else if (status === 'manual') {
      badgeEl.hidden = false;
      badgeEl.className = 'field-source-badge is-manual mono';
      badgeEl.textContent = 'Manual Req';
      groupEl.classList.add('is-manual-needed');
    } else {
      badgeEl.hidden = true;
      badgeEl.textContent = '';
    }
  }

  function updateFieldSourceBadges() {
    const fs = state.fieldSources || {};
    setSingleBadge(document.getElementById('badge-date'), document.getElementById('group-date'), fs.date);
    setSingleBadge(document.getElementById('badge-flightNumber'), document.getElementById('group-flightNumber'), fs.flightNumber);
    setSingleBadge(document.getElementById('badge-registration'), document.getElementById('group-registration'), fs.registration);
    setSingleBadge(document.getElementById('badge-std'), document.getElementById('group-std'), fs.std);
    setSingleBadge(document.getElementById('badge-sta'), document.getElementById('group-sta'), fs.sta);
    setSingleBadge(document.getElementById('badge-plannedFlightTime'), document.getElementById('group-plannedFlightTime'), fs.plannedFlightTime);
    setSingleBadge(document.getElementById('badge-picName'), document.getElementById('group-picName'), fs.picName);
    setSingleBadge(document.getElementById('badge-plannedBlockTime'), document.getElementById('group-plannedBlockTime'), fs.plannedBlockTime);
    setSingleBadge(document.getElementById('badge-plannedBlockFuel'), document.getElementById('group-plannedBlockFuel'), fs.plannedBlockFuel);
    setSingleBadge(document.getElementById('badge-plannedSectorFuel'), document.getElementById('group-plannedSectorFuel'), fs.plannedSectorFuel === 'auto' ? 'auto' : null);
    setSingleBadge(document.getElementById('badge-plannedTripFuel'), document.getElementById('group-plannedTripFuel'), fs.plannedTripFuel);
    setSingleBadge(document.getElementById('badge-plannedTaxiFuel'), document.getElementById('group-plannedTaxiFuel'), fs.plannedTaxiFuel);

    // Combined Route badge (DEP + ARR)
    const routeStatus =
      fs.depIcao === 'auto' && fs.arrIcao === 'auto'
        ? 'auto'
        : fs.depIcao === 'manual' || fs.arrIcao === 'manual'
        ? 'manual'
        : null;
    setSingleBadge(document.getElementById('badge-route'), document.getElementById('group-route'), routeStatus);
  }

  function updateLockUI() {
    const locked = Boolean(state.isClosed);

    // Disable/enable form controls while keeping Export/Print/Unlock active
    const lockableControls = [
      dom.fltDate,
      dom.fltNumber,
      dom.fltReg,
      dom.fltDep,
      dom.fltArr,
      dom.fltStd,
      dom.fltSta,
      dom.fltPlannedFlightTime,
      dom.fltPlannedBlockTime,
      ...Object.values(dom.crewInputs).filter(Boolean),
      dom.crewFoRole,
      dom.crewThirdRank,
      dom.btnAddThirdCrew,
      dom.btnRemoveThirdCrew,
      dom.crewCount,
      dom.paxCount,
      dom.oooiOut,
      dom.oooiOff,
      dom.oooiOn,
      dom.oooiIn,
      dom.depDelayRemarks,
      dom.depDelayAddl,
      dom.arrDelayRemarks,
      dom.arrDelayAddl,
      dom.btnUnitKg,
      dom.btnUnitLbs,
      dom.fuelOffChocks,
      dom.fuelTakeoff,
      dom.fuelLanding,
      dom.fuelOnChocks,
      dom.fuelPlannedBlock,
      dom.fuelPlannedSector,
      dom.fuelPlannedTrip,
      dom.fuelPlannedTaxi,
      dom.fltRemarks,
      dom.flagAsr,
      dom.flagAsrRef,
      dom.flagFtl,
      dom.flagFtlRef,
      dom.ofpRawText,
      dom.ofpFileInput,
      dom.btnUploadOfp,
      dom.ofpImageInput,
      dom.btnUploadOfpImg,
      dom.btnParseOfp,
      dom.btnClearOfp
    ];

    lockableControls.forEach((el) => {
      if (el) el.disabled = locked;
    });

    document.querySelectorAll('[data-now-target], [data-sample], [data-plan-reset]').forEach((btn) => {
      btn.disabled = locked;
    });

    dom.closedStrip.hidden = !locked;
    if (locked && state.closedAt) {
      dom.closedTimestampDisplay.textContent = `Flight Closed & Locked — ${formatClosedTimestamp(state.closedAt)}`;
    }

    dom.btnCloseFlight.hidden = locked;
    dom.btnFooterUnlock.hidden = !locked;
    dom.btnExportPdf.disabled = false;
  }

  /** OFP 1A-1F follow the open sector and its actual OUT / OFF times (planned times stay the OFP's own). */
  function refreshBriefing() {
    if (!window.BriefingApp) return;
    const act = (k) => (!isPlan(k) && isValidHHMM(state[k]) ? state[k] : '');
    window.BriefingApp.refresh(state.briefingKey || '', { out: act('out'), off: act('off') });
  }

  function recalculateAndRender() {
    refreshAlerts();
    applyPlanFill();
    renderPlanState();
    refreshBriefing();
    const m = computeDerivedMetrics(state);
    const unitUpper = state.fuelUnit === 'lbs' ? 'LBS' : 'KG';

    // 1. Block & Flight Time Readouts
    dom.calcBlockTime.textContent = formatMinutesHHMM(m.blockMins);
    dom.badgeBlockRollover.hidden = !m.blockRollover;
    const plannedBlk = resolvePlannedBlock(state);
    if (m.blockMins !== null && plannedBlk) {
      dom.calcBlockSub.textContent = `${plannedBlk.est ? 'Est' : 'OFP'} ${formatMinutesHHMM(plannedBlk.mins)} \u2022 ${signedMins(m.blockMins - plannedBlk.mins)} vs plan`;
    } else if (m.blockMins !== null) {
      const decHrs = (m.blockMins / 60).toFixed(2);
      dom.calcBlockSub.textContent = `${m.blockMins} mins (${decHrs} hrs)`;
    } else {
      dom.calcBlockSub.textContent = 'Awaiting OUT & IN';
    }

    dom.calcFlightTime.textContent = formatMinutesHHMM(m.flightMins);
    dom.badgeFlightRollover.hidden = !m.flightRollover;
    if (m.flightMins !== null) {
      const decHrs = (m.flightMins / 60).toFixed(2);
      const taxiSummary =
        m.taxiOutMins !== null && m.taxiInMins !== null
          ? `Taxi ${m.taxiOutMins}m out / ${m.taxiInMins}m in`
          : `${m.flightMins} mins (${decHrs} hrs)`;
      const plannedFltMins = isValidHHMM(state.plannedFlightTime) ? hhmmToMinutes(state.plannedFlightTime) : null;
      if (plannedFltMins !== null) {
        const delta = m.flightMins - plannedFltMins;
        const sign = delta > 0 ? '+' : delta < 0 ? '-' : '\u00B1';
        dom.calcFlightSub.textContent = `OFP ${state.plannedFlightTime} \u2022 ${sign}${Math.abs(delta)}m vs plan`;
      } else {
        dom.calcFlightSub.textContent = taxiSummary;
      }
    } else if (isValidHHMM(state.plannedFlightTime)) {
      dom.calcFlightSub.textContent = `OFP plan ${state.plannedFlightTime} \u2022 Awaiting OFF & ON`;
    } else {
      dom.calcFlightSub.textContent = 'Awaiting OFF & ON';
    }

    // 2. Chronological Warnings
    if (m.chronoWarnings.length > 0) {
      dom.chronoBanner.hidden = false;
      dom.chronoList.innerHTML = m.chronoWarnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('');
    } else {
      dom.chronoBanner.hidden = true;
      dom.chronoList.innerHTML = '';
    }

    // 3. Departure Schedule Variance & Dynamic Delay Card
    const depTransit = activeSectorTransit();
    const extraDepDelay = transitAddlMins(depTransit, m.depVariance, m.isDepDelayed);
    dom.tileDepVariance.classList.toggle('is-delayed', m.isDepDelayed);
    if (m.depVariance === null) {
      dom.calcDepVariance.textContent = '--';
      dom.calcDepSub.textContent = 'Compare OUT vs STD';
    } else if (m.depVariance > 0) {
      dom.calcDepVariance.textContent = `+${String(m.depVariance).padStart(2, '0')}m`;
      dom.calcDepSub.textContent = `Delayed vs STD ${state.std}Z`;
      if (extraDepDelay > 0) {
        dom.calcDepVariance.innerHTML += `<span class="delay-extra-badge">+${extraDepDelay}m addl</span>`;
        dom.calcDepSub.textContent = `+${extraDepDelay}m in transit (plan ${formatMinutesHHMM(depTransit.schedMins)}) \u2022 STD ${state.std}Z`;
      }
    } else if (m.depVariance === 0) {
      dom.calcDepVariance.textContent = 'ON TIME';
      dom.calcDepSub.textContent = `Exact STD ${state.std}Z`;
    } else {
      dom.calcDepVariance.textContent = `${m.depVariance}m`;
      dom.calcDepSub.textContent = `Early vs STD ${state.std}Z`;
    }

    if (isPlan('out') && m.depVariance !== null) dom.calcDepSub.textContent = 'OUT is planned (grey)';
    if (m.isDepDelayed) {
      dom.depDelayPill.innerHTML =
        escapeHtml(formatDelayDuration(m.depVariance)) +
        (extraDepDelay > 0 ? ` <span class="delay-addl-text">(+${extraDepDelay}m addl)</span>` : '');
    }
    renderDelayChip(dom.depDelayChip, dom.groupOut, m.isDepDelayed, m.depVariance, state.depDelayRemarks, extraDepDelay);
    const depOnTime = m.depVariance !== null && m.depVariance <= 0 && !isPlan('out');
    dom.groupOut.classList.toggle('is-ontime', depOnTime);
    dom.tileDepVariance.classList.toggle('is-ontime', depOnTime);

    // 4. Arrival Schedule Variance & Dynamic Delay Card
    const extraArrDelay =
      m.isArrDelayed && m.isDepDelayed && m.arrVariance > m.depVariance
        ? m.arrVariance - m.depVariance
        : 0;
    // Arrival delay no larger than the departure delay = consequential (no additional delay)
    const consArrDelay = m.isArrDelayed && m.isDepDelayed && m.arrVariance <= m.depVariance;

    dom.tileArrVariance.classList.toggle('is-delayed', m.isArrDelayed);
    if (m.arrVariance === null) {
      dom.calcArrVariance.textContent = '--';
      dom.calcArrSub.textContent = 'Compare IN vs STA';
    } else if (m.arrVariance > 0) {
      if (extraArrDelay > 0) {
        dom.calcArrVariance.innerHTML =
          `+${String(m.arrVariance).padStart(2, '0')}m` +
          `<span class="delay-extra-badge">+${extraArrDelay}m addl</span>`;
        dom.calcArrSub.textContent = `+${extraArrDelay}m extra vs +${m.depVariance}m dep \u2022 STA ${state.sta}Z`;
      } else if (consArrDelay) {
        dom.calcArrVariance.innerHTML =
          `+${String(m.arrVariance).padStart(2, '0')}m` + '<span class="delay-cons-badge">cons</span>';
        dom.calcArrSub.textContent = `Consequential: ${m.arrVariance - m.depVariance}m vs +${m.depVariance}m dep \u2022 STA ${state.sta}Z`;
      } else {
        dom.calcArrVariance.textContent = `+${String(m.arrVariance).padStart(2, '0')}m`;
        dom.calcArrSub.textContent = `Delayed vs STA ${state.sta}Z`;
      }
    } else if (m.arrVariance === 0) {
      dom.calcArrVariance.textContent = 'ON TIME';
      dom.calcArrSub.textContent = `Exact STA ${state.sta}Z`;
    } else {
      dom.calcArrVariance.textContent = `${m.arrVariance}m`;
      dom.calcArrSub.textContent = `Early vs STA ${state.sta}Z`;
    }

    if (isPlan('in') && m.arrVariance !== null) {
      dom.calcArrSub.textContent =
        extraArrDelay > 0
          ? `+${extraArrDelay}m extra vs +${m.depVariance}m dep (plan) \u2022 STA ${state.sta}Z`
          : `Predicted from plan vs STA ${state.sta}Z`;
    }
    if (m.isArrDelayed) {
      dom.arrDelayPill.innerHTML =
        extraArrDelay > 0
          ? `${escapeHtml(formatDelayDuration(m.arrVariance))} <span class="delay-addl-text">(+${extraArrDelay}m addl)</span>`
          : consArrDelay
          ? `${escapeHtml(formatDelayDuration(m.arrVariance))} <span class="delay-cons-text">(cons)</span>`
          : escapeHtml(formatDelayDuration(m.arrVariance));
    }
    renderDelayChip(dom.arrDelayChip, dom.groupIn, m.isArrDelayed, m.arrVariance, state.arrDelayRemarks, extraArrDelay, consArrDelay);
    const arrStar = document.getElementById('arr-delay-req-star');
    if (arrStar) arrStar.hidden = !!m.isArrConsequential;
    const arrOnTime = m.arrVariance !== null && m.arrVariance <= 0 && !isPlan('in');
    dom.groupIn.classList.toggle('is-ontime', arrOnTime);
    dom.tileArrVariance.classList.toggle('is-ontime', arrOnTime);

    renderReportFlags();

    // 5. Fuel Errors & Calculated Burns
    const hasFuelErr = m.fuelErrors.length > 0;
    dom.fuelErrorBanner.hidden = !hasFuelErr;
    dom.fuelErrorList.innerHTML = m.fuelErrors.map((e) => `<li>${escapeHtml(e)}</li>`).join('');

    dom.tileTaxiFuel.classList.toggle('is-error', m.taxiFuel !== null && m.taxiFuel < 0);
    dom.tileTripBurn.classList.toggle('is-error', m.tripBurn !== null && m.tripBurn < 0);
    dom.tileBlockUsed.classList.toggle('is-error', m.blockFuelUsed !== null && m.blockFuelUsed < 0);

    dom.calcTaxiFuel.textContent =
      m.taxiFuel !== null ? `${formatNumber(m.taxiFuel)} ${unitUpper}` : '--';
    const stdTaxiFuel = stdFuelIn('taxiOutFuel', state.fuelUnit);
    if (m.taxiFuel !== null && m.taxiFuel >= 0 && stdTaxiFuel !== null) {
      const d = m.taxiFuel - stdTaxiFuel;
      dom.calcTaxiSub.textContent = `Std ${formatNumber(stdTaxiFuel)} ${unitUpper} \u2022 ${d > 0 ? '+' : ''}${formatNumber(d)} vs std`;
    } else {
      dom.calcTaxiSub.textContent =
        m.taxiFuel !== null && m.taxiFuel >= 0 ? 'Ground taxi burn' : 'Off-Chocks minus Takeoff';
    }

    dom.tileTaxiInFuel.classList.toggle('is-error', m.taxiInFuel !== null && m.taxiInFuel < 0);
    dom.calcTaxiInFuel.textContent =
      m.taxiInFuel !== null ? `${formatNumber(m.taxiInFuel)} ${unitUpper}` : '--';
    const stdTaxiIn = stdFuelIn('taxiInFuel', state.fuelUnit);
    if (m.taxiInFuel !== null && m.taxiInFuel >= 0 && stdTaxiIn !== null) {
      const d = m.taxiInFuel - stdTaxiIn;
      dom.calcTaxiInSub.textContent = `Std ${formatNumber(stdTaxiIn)} ${unitUpper} \u2022 ${d > 0 ? '+' : ''}${formatNumber(d)} vs std`;
    } else {
      dom.calcTaxiInSub.textContent = 'Landing minus On-Chocks';
    }

    dom.calcTripBurn.textContent =
      m.tripBurn !== null ? `${formatNumber(m.tripBurn)} ${unitUpper}` : '--';
    if (m.tripBurn !== null && m.tripVsPlan !== null) {
      const sign = m.tripVsPlan > 0 ? '+' : '';
      dom.calcTripSub.textContent = `${sign}${formatNumber(m.tripVsPlan)} ${unitUpper} vs OFP Trip`;
    } else if (m.tripBurn !== null && m.flightMins && m.flightMins > 0) {
      const burnRate = Math.round((m.tripBurn / m.flightMins) * 60);
      dom.calcTripSub.textContent = `Avg ${formatNumber(burnRate)} ${unitUpper}/hr`;
    } else {
      dom.calcTripSub.textContent = 'Takeoff minus Landing';
    }

    dom.calcBlockUsed.textContent =
      m.blockFuelUsed !== null ? `${formatNumber(m.blockFuelUsed)} ${unitUpper}` : '--';
    if (m.blockFuelUsed !== null && state.fuelOnChocks !== '') {
      dom.calcBlockUsedSub.textContent = `Rem: ${formatNumber(Number(state.fuelOnChocks))} ${unitUpper} at chocks`;
    } else {
      dom.calcBlockUsedSub.textContent = 'Off-Chocks minus On-Chocks';
    }

    renderPob();
    renderPACard();
    renderSummary(m);
    // Print sheet is built on demand (beforeprint / print fallback), not on every keystroke
  }

  /* ========================================================================
     Full Pre-Close Validation
     ======================================================================== */
  function clearValidationHighlights() {
    document.querySelectorAll('.field-group.has-error').forEach((el) => el.classList.remove('has-error'));
    document.querySelectorAll('.input-control.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    dom.validationBanner.hidden = true;
    dom.validationList.innerHTML = '';
  }

  function flagInvalidField(inputEl, groupId, errors, message) {
    if (inputEl) inputEl.classList.add('is-invalid');
    const grp = groupId ? document.getElementById(groupId) : null;
    if (grp) grp.classList.add('has-error');
    errors.push({ el: inputEl, message });
  }

  function validateForClose({ highlight = true } = {}) {
    if (highlight) clearValidationHighlights();
    const errors = [];
    const flagInvalid = (inputEl, groupId, errs, message) => {
      if (highlight) flagInvalidField(inputEl, groupId, errs, message);
      else errs.push({ el: inputEl, message });
    };

    if (!/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
      flagInvalid(dom.fltDate, 'group-date', errors, 'Enter a valid UTC Flight Date (DD/MM/YYYY).');
    }

    if (!state.flightNumber.trim()) {
      flagInvalid(dom.fltNumber, 'group-flightNumber', errors, 'Flight Number is required (e.g., BAW117).');
    }

    if (!/^[A-Z]{4}$/.test(state.depIcao)) {
      flagInvalid(dom.fltDep, 'group-route', errors, 'Departure ICAO must be a 4-letter airport code (e.g., EGLL).');
    }

    if (!/^[A-Z]{4}$/.test(state.arrIcao)) {
      flagInvalid(dom.fltArr, 'group-route', errors, 'Arrival ICAO must be a 4-letter airport code (e.g., KJFK).');
    }

    if (!isValidHHMM(state.std)) {
      flagInvalid(dom.fltStd, 'group-std', errors, 'Scheduled Off-Chocks (STD) must be valid 24-hour UTC (HH:MM).');
    }

    if (!isValidHHMM(state.sta)) {
      flagInvalid(dom.fltSta, 'group-sta', errors, 'Scheduled On-Chocks (STA) must be valid 24-hour UTC (HH:MM).');
    }

    if (!isValidHHMM(state.out)) {
      flagInvalid(dom.oooiOut, 'group-out', errors, 'Off-Chocks (OUT) time is required in 24-hour UTC (HH:MM).');
    }
    if (!isValidHHMM(state.off)) {
      flagInvalid(dom.oooiOff, 'group-off', errors, 'Airborne (OFF) time is required in 24-hour UTC (HH:MM).');
    }
    if (!isValidHHMM(state.on)) {
      flagInvalid(dom.oooiOn, 'group-on', errors, 'Landed (ON) time is required in 24-hour UTC (HH:MM).');
    }
    if (!isValidHHMM(state.in)) {
      flagInvalid(dom.oooiIn, 'group-in', errors, 'On-Chocks (IN) time is required in 24-hour UTC (HH:MM).');
    }

    const m = computeDerivedMetrics(state);

    // Dynamic Delay Reason Validation
    if (m.isDepDelayed && !String(state.depDelayRemarks || '').trim()) {
      const depEl = (dom.depDelayList && dom.depDelayList.querySelector('.delay-entry-reason')) || dom.depDelayList || dom.depDelayRemarks;
      flagInvalid(
        depEl,
        'group-dep-delay-reason',
        errors,
        `Departure Delay Reason is required because Off-Chocks exceeds STD by +${m.depVariance} mins.`
      );
    }
    if (m.isArrDelayed && !m.isArrConsequential && !String(state.arrDelayRemarks || '').trim()) {
      const arrEl = (dom.arrDelayList && dom.arrDelayList.querySelector('.delay-entry-reason')) || dom.arrDelayList || dom.arrDelayRemarks;
      flagInvalid(
        arrEl,
        'group-arr-delay-reason',
        errors,
        `Arrival Delay Reason is required because On-Chocks exceeds STA by +${m.arrVariance} mins.`
      );
    }

    // Fuel Validation
    const fOff = parseFuelValue(state.fuelOffChocks);
    const fTo = parseFuelValue(state.fuelTakeoff);
    const fIn = parseFuelValue(state.fuelOnChocks);

    if (fOff === null || fOff < 0) {
      flagInvalid(dom.fuelOffChocks, 'group-fuel-off-chocks', errors, 'Enter a valid Block Fuel quantity.');
    }
    if (fTo === null || fTo < 0) {
      flagInvalid(dom.fuelTakeoff, 'group-fuel-takeoff', errors, 'Enter a valid Takeoff Fuel quantity.');
    }
    // Landing Fuel is optional (not required to close the flight); a greyed PLAN value is not validated
    const fLdg = isPlan('fuelLanding') ? null : parseFuelValue(state.fuelLanding);
    if (fLdg !== null && fLdg < 0) {
      flagInvalid(dom.fuelLanding, 'group-fuel-landing', errors, 'Landing Fuel cannot be negative.');
    }
    if (fIn === null || fIn < 0) {
      flagInvalid(dom.fuelOnChocks, 'group-fuel-on-chocks', errors, 'Enter a valid On-Chock Fuel quantity.');
    }

    if (fOff !== null && fTo !== null && fTo > fOff) {
      flagInvalid(dom.fuelTakeoff, 'group-fuel-takeoff', errors, 'Takeoff Fuel cannot exceed Off-Chocks Block Fuel.');
    }
    if (fTo !== null && fLdg !== null && fLdg > fTo) {
      flagInvalid(dom.fuelLanding, 'group-fuel-landing', errors, 'Landing Fuel cannot exceed Takeoff Fuel.');
    }
    if (fLdg !== null && fIn !== null && fIn > fLdg) {
      flagInvalid(dom.fuelOnChocks, 'group-fuel-on-chocks', errors, 'On-Chocks Shutdown Fuel cannot exceed Landing Fuel.');
    }
    if (fLdg === null && fTo !== null && fIn !== null && fIn > fTo) {
      flagInvalid(dom.fuelOnChocks, 'group-fuel-on-chocks', errors, 'On-Chocks Shutdown Fuel cannot exceed Takeoff Fuel.');
    }

    return { errors, metrics: m };
  }

  /* ========================================================================
     Close, Unlock, History Management & JSON Backup
     ======================================================================== */
  function handleCloseFlight() {
    const { errors, metrics } = validateForClose();

    if (errors.length > 0) {
      dom.validationBanner.hidden = false;
      dom.validationList.innerHTML = outstandingListHtml(errors, 'is-error').replace(/^<ul class="outstanding-list">|<\/ul>$/g, '');
      jumpToField(errors[0].el);
      return;
    }

    // Optional Landing Fuel left as a PLAN (grey) value is cleared, not recorded as flown
    if (isPlan('fuelLanding')) {
      state.fuelLanding = '';
      state.planFilled.fuelLanding = false;
      if (dom.fuelLanding) dom.fuelLanding.value = '';
    }
    const stillPlan = PLAN_KEYS.filter((k) => isPlan(k));
    if (stillPlan.length > 0) {
      const ok = window.confirm(
        `These values are still PLANNED (grey), not actual:\n\n\u2022 ${stillPlan.map((k) => PLAN_LABELS[k]).join('\n\u2022 ')}\n\nClosing will record them as flown. Close anyway?`
      );
      if (!ok) return;
      stillPlan.forEach((k) => {
        state.planFilled[k] = false;
      });
    }
    // Remembered so Unlock can put these back into PLAN mode
    state.planAcceptedAtClose = stillPlan;

    if (metrics.chronoWarnings.length > 0) {
      const proceed = window.confirm(
        `OOOI Chronological Warning:\n\n• ${metrics.chronoWarnings.join('\n• ')}\n\nConfirm these UTC times are intentional and close flight?`
      );
      if (!proceed) return;
    }

    state.isClosed = true;
    state.closedAt = new Date().toISOString();

    if (dutyDay && Array.isArray(dutyDay.days) && dutyDay.days[dutyDay.activeDayIndex]) {
      const activeDay = dutyDay.days[dutyDay.activeDayIndex];
      if (!activeDay.dutyGroupId) {
        activeDay.dutyGroupId = `duty_cr_${Date.now()}_d${dutyDay.activeDayIndex + 1}`;
      }
      if (!activeDay.dutyLabel) {
        activeDay.dutyLabel = `Day ${dutyDay.activeDayIndex + 1}${activeDay.date ? ` \u2022 ${fmtDate(activeDay.date)}` : ''}`;
      }
      state.dutyGroupId = activeDay.dutyGroupId;
      state.dutyLabel = activeDay.dutyLabel;
      state.dutySource = 'crew_report';
      // Duty context so History can rebuild Duty Time / Max FDP / Latest On-Chock
      state.dutyReportLocal = isValidHHMM(activeDay.reportLocal) ? activeDay.reportLocal : '';
      state.dutyDebriefLocal = activeDay.debriefLocal || '';
      state.dutyHours = activeDay.dutyHours || '';
      state.dutyFleet = dutyDay.fleet || '';
      state.dutyBase = dutyDay.base || '';
      state.dutyPairing = dutyDay.pairing || '';
      state.dutyDate = activeDay.date || '';
    }

    // Save snapshot into Flight History (update existing recordId if edited, else unshift)
    const snapshot = slimHistoryRecord(JSON.parse(JSON.stringify(state)));
    snapshot.summary = {
      blockTime: formatMinutesHHMM(metrics.blockMins),
      flightTime: formatMinutesHHMM(metrics.flightMins),
      depDelayMins: metrics.isDepDelayed ? metrics.depVariance : 0,
      arrDelayMins: metrics.isArrDelayed ? metrics.arrVariance : 0,
      taxiFuel: metrics.taxiFuel,
      taxiInFuel: metrics.taxiInFuel,
      tripBurn: metrics.tripBurn,
      blockFuelUsed: metrics.blockFuelUsed
    };

    const existingIdx = historyRecords.findIndex((r) => r.recordId === snapshot.recordId);
    if (existingIdx >= 0) {
      historyRecords[existingIdx] = snapshot;
    } else {
      historyRecords.unshift(snapshot);
    }

    const histOk = saveHistory();
    saveActiveFlight({ immediate: true });
    updateLockUI();
    recalculateAndRender();
    if (histOk) showToast(`Flight ${state.flightNumber} closed & saved to Flight History.`);
    promptAfterClose();
  }

  function handleUnlockFlight() {
    state.isClosed = false;
    // Values that were still planned when the flight was closed go back to PLAN mode
    (state.planAcceptedAtClose || []).forEach((k) => {
      if (PLAN_KEYS.includes(k)) state.planFilled[k] = true;
    });
    state.planAcceptedAtClose = [];
    saveActiveFlight();
    updateLockUI();
    recalculateAndRender();
    showToast('Flight unlocked for editing. Re-close when amendments are complete.');
  }

  /** Show the New Sector dialog; resolves 'keep' | 'clear' | 'cancel'. */
  function askNewSectorChoice(message) {
    return new Promise((resolve) => {
      dom.newSectorMsg.textContent = message;
      dom.newSectorModal.hidden = false;
      const done = (choice) => {
        dom.newSectorModal.hidden = true;
        dom.newSectorModal.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey, true);
        resolve(choice);
      };
      const onClick = (e) => {
        const btn = e.target.closest('[data-choice]');
        if (btn) done(btn.getAttribute('data-choice'));
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          done('cancel');
        }
      };
      dom.newSectorModal.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
      setTimeout(() => document.getElementById('btn-new-keep-crew').focus(), 0);
    });
  }

  function startNewSector(keepCrew) {
    const kept = {};
    if (keepCrew) CREW_KEEP_KEYS.forEach((k) => (kept[k] = state[k] || ''));
    clearValidationHighlights();
    dom.ofpFeedback.hidden = true;
    state = Object.assign(createBlankFlightState(), kept);
    saveActiveFlight();
    syncInputsFromState();
    switchTab('ofp');
    showToast(keepCrew ? 'New sector initialized \u2014 crew kept.' : 'New sector initialized.');
  }

  async function handleNewSector() {
    const hasData =
      state.flightNumber ||
      state.depIcao ||
      state.arrIcao ||
      state.out ||
      state.fuelOffChocks;
    const unclosedWarning = hasData && !state.isClosed;

    if (!hasCrewNames(state)) {
      if (unclosedWarning && !window.confirm('Clear current unclosed flight inputs and start a new blank sector?')) return;
      startNewSector(false);
      return;
    }

    const msg =
      (unclosedWarning ? 'This sector is NOT closed \u2014 its flight inputs will be cleared.\n\n' : '') +
      'Keep the same crew for the next sector?\n' +
      `PIC: ${crewLine(state.picName, state.picStaffNo, state.picLicence) || '--'}\n` +
      `${state.foRole || 'FO'}: ${crewLine(state.foName, state.foStaffNo, '') || '--'}\n` +
      (hasThirdCrew(state) ? `Other: ${thirdCrewLabel(state)}\n` : '') +
      `ICC: ${crewLine(state.iccName, state.iccStaffNo, '') || '--'}`;
    const choice = await askNewSectorChoice(msg);
    if (choice === 'cancel') return;
    startNewSector(choice === 'keep');
  }

  let historyEditMode = false;
  const HISTORY_PAGE_SIZE = 40;
  let historyShownCount = HISTORY_PAGE_SIZE;
  const selectedHistoryIds = new Set();
  const expandedHistoryDutyIds = new Set();

  function parseHHMMToMinsSafe(hhmm) {
    return isValidHHMM(hhmm) ? hhmmToMinutes(hhmm) : 0;
  }

  function buildHistoryEntries() {
    const entries = [];
    const dutyBuckets = new Map();

    historyRecords.forEach((rec) => {
      const gid = rec && rec.dutyGroupId ? String(rec.dutyGroupId) : '';
      if (gid) {
        if (!dutyBuckets.has(gid)) {
          const bucket = {
            type: 'duty',
            dutyGroupId: gid,
            dutyLabel: rec.dutyLabel || '',
            dutySource: rec.dutySource || 'manual',
            records: []
          };
          dutyBuckets.set(gid, bucket);
          entries.push(bucket);
        }
        dutyBuckets.get(gid).records.push(rec);
      } else {
        entries.push({ type: 'single', record: rec });
      }
    });

    // Order sectors chronologically inside each Duty group (earliest STD/OUT/closedAt first)
    dutyBuckets.forEach((bucket) => {
      bucket.records.sort((a, b) => {
        const ka = `${a.date || ''}_${a.std || a.out || ''}_${a.closedAt || ''}`;
        const kb = `${b.date || ''}_${b.std || b.out || ''}_${b.closedAt || ''}`;
        return ka.localeCompare(kb);
      });
    });

    return entries;
  }

  /**
   * Join the days of one trip: same pairing number, or a day that ends away from where the trip
   * started followed by one that starts there. Returns the entries in list order, with each trip's
   * days together (Day 1, 2, 3) at the place of its newest day.
   */
  function groupHistoryTrips(entries) {
    const pairingOf = (b) => {
      const p = String((b.records.find((r) => r.dutyPairing) || {}).dutyPairing || '').replace(/[^A-Za-z0-9_-]/g, '');
      if (p) return p;
      const m = String(b.dutyGroupId).match(/^duty_cr_(.+)_d\d+_[\d-]*$/);
      return m && m[1] !== 'x' && !/^\d{13}$/.test(m[1]) ? m[1] : '';
    };
    const st = (r, end) => String((end ? r.arrIcao : r.depIcao) || '').toUpperCase();
    const days = entries
      .filter((e) => e.type === 'duty' && e.records.length)
      .map((e) => ({ e, pair: pairingOf(e), from: e.records[0], to: e.records[e.records.length - 1] }))
      .sort((a, b) => `${a.from.date}_${a.from.std || a.from.out}`.localeCompare(`${b.from.date}_${b.from.std || b.from.out}`));
    const tripOf = new Map();
    let trip = null;
    days.forEach((d) => {
      const prev = trip && trip[trip.length - 1];
      let same = false;
      if (prev) {
        const gap = (Date.parse(d.from.date) - Date.parse(prev.to.date)) / 86400000;
        const away = st(prev.to, true) && st(prev.to, true) !== st(trip[0].from);
        same = gap >= 0 && gap <= 4 && (prev.pair && d.pair ? prev.pair === d.pair : away && st(prev.to, true) === st(d.from));
      }
      if (same) trip.push(d);
      else trip = [d];
      tripOf.set(d.e, trip);
    });
    const out = [];
    const used = new Set();
    entries.forEach((e) => {
      const t = tripOf.get(e);
      if (!t || t.length < 2) out.push([e]);
      else if (!used.has(t)) {
        used.add(t);
        out.push(t.map((d) => d.e));
      }
    });
    return out;
  }

  function updateHistoryEditUI() {
    if (!dom.historyEditBar || !dom.btnHistoryCombine || !dom.btnHistoryEditMode) return;
    dom.historyEditBar.hidden = !historyEditMode;
    dom.btnHistoryEditMode.textContent = historyEditMode ? 'Editing...' : 'Edit';
    dom.btnHistoryEditMode.classList.toggle('btn-primary', historyEditMode);

    // Prune any stale IDs no longer in historyRecords
    const validIds = new Set(historyRecords.map((r) => r.recordId));
    Array.from(selectedHistoryIds).forEach((id) => {
      if (!validIds.has(id)) selectedHistoryIds.delete(id);
    });

    const count = selectedHistoryIds.size;
    dom.btnHistoryCombine.textContent = `Combine Selected (${count})`;
    dom.btnHistoryCombine.disabled = count < 2;
  }

  function setHistoryEditMode(enabled) {
    historyEditMode = Boolean(enabled);
    if (!historyEditMode) {
      selectedHistoryIds.clear();
      if (dom.historyDutyName) dom.historyDutyName.value = '';
    }
    updateHistoryEditUI();
    renderHistoryDrawer();
  }

  function combineSelectedHistoryFlights() {
    const ids = Array.from(selectedHistoryIds);
    if (ids.length < 2) {
      showToast('Select at least 2 flights to combine into 1 duty.');
      return;
    }
    const chosen = historyRecords.filter((r) => selectedHistoryIds.has(r.recordId));
    if (chosen.length < 2) return;

    // Sort chronologically to generate a clean default route label
    const ordered = chosen.slice().sort((a, b) => {
      const ka = `${a.date || ''}_${a.std || a.out || ''}_${a.closedAt || ''}`;
      const kb = `${b.date || ''}_${b.std || b.out || ''}_${b.closedAt || ''}`;
      return ka.localeCompare(kb);
    });

    const existingGid = ordered.find((r) => r.dutyGroupId)?.dutyGroupId;
    const newGid = existingGid || `duty_usr_${Date.now()}`;
    const customName = dom.historyDutyName ? dom.historyDutyName.value.trim() : '';
    const defaultDate = fmtDate(ordered[0].date) || '';
    const routeChain = ordered.map((r) => r.depIcao || '----').concat(ordered[ordered.length - 1].arrIcao || '----');
    const uniqueChain = routeChain.filter((c, i) => i === 0 || c !== routeChain[i - 1]);
    const label =
      customName ||
      ordered.find((r) => r.dutyLabel)?.dutyLabel ||
      `Duty${defaultDate ? ` \u2022 ${defaultDate}` : ''} \u2022 ${uniqueChain.join('-')}`;

    historyRecords.forEach((rec) => {
      if (selectedHistoryIds.has(rec.recordId)) {
        rec.dutyGroupId = newGid;
        rec.dutyLabel = label;
        if (!rec.dutySource) rec.dutySource = 'manual';
      }
    });

    selectedHistoryIds.clear();
    if (dom.historyDutyName) dom.historyDutyName.value = '';
    historyEditMode = false;
    saveHistory();
    updateHistoryEditUI();
    showToast(`Combined ${chosen.length} flights into 1 duty.`);
  }

  function renameHistoryDuty(gid) {
    const members = historyRecords.filter((r) => r.dutyGroupId === gid);
    if (!members.length) return;
    const currentLabel = members[0].dutyLabel || '';
    const next = window.prompt('Edit Duty name / label:', currentLabel);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed) return;
    members.forEach((r) => {
      r.dutyLabel = trimmed;
    });
    saveHistory();
    showToast('Duty label updated.');
  }

  function ungroupHistoryFlight(recId) {
    const rec = historyRecords.find((r) => r.recordId === recId);
    if (!rec || !rec.dutyGroupId) return;
    const gid = rec.dutyGroupId;
    delete rec.dutyGroupId;
    delete rec.dutyLabel;
    delete rec.dutySource;

    // If only 1 flight remains in a manual duty group, dissolve it cleanly
    const remaining = historyRecords.filter((r) => r.dutyGroupId === gid);
    if (remaining.length === 1 && remaining[0].dutySource !== 'crew_report') {
      delete remaining[0].dutyGroupId;
      delete remaining[0].dutyLabel;
      delete remaining[0].dutySource;
    }

    saveHistory();
    showToast(`Removed ${rec.flightNumber || 'flight'} from duty.`);
  }

  function ungroupHistoryDuty(gid) {
    const members = historyRecords.filter((r) => r.dutyGroupId === gid);
    if (!members.length) return;
    members.forEach((r) => {
      delete r.dutyGroupId;
      delete r.dutyLabel;
      delete r.dutySource;
    });
    saveHistory();
    showToast(`Split duty into ${members.length} individual flights.`);
  }


  /* ========================================================================
     Duty safety net: every action that replaces the open Duty Day / sector
     first saves it here (last 5). History › Restore puts it back.
     ======================================================================== */
  const DUTY_BACKUP_KEY = 'fltsumm_duty_backups_v1';
  const DUTY_BACKUP_MAX = 5;
  const deepClone = (o) => (o === undefined || o === null ? o : JSON.parse(JSON.stringify(o)));
  const hasEntries = (sec) => Boolean(sec && (sec.isClosed || sec.out || sec.off || sec.on || sec.in || sec.fuelOffChocks || sec.fuelOnChocks || sec.ofpAttached));

  function readDutyBackupsSync() {
    try {
      const a = JSON.parse(localStorage.getItem(DUTY_BACKUP_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (err) {
      return [];
    }
  }

  async function readDutyBackups() {
    const local = readDutyBackupsSync();
    if (local.length) return local;
    try {
      const raw = await idbGet(DUTY_BACKUP_KEY);
      const a = raw ? JSON.parse(raw) : [];
      return Array.isArray(a) ? a : [];
    } catch (err) {
      return [];
    }
  }

  function writeDutyBackups(list) {
    const serialized = JSON.stringify(list);
    idbPut(DUTY_BACKUP_KEY, serialized);
    try {
      localStorage.setItem(DUTY_BACKUP_KEY, serialized);
    } catch (err) {
      console.warn('Duty backup kept in IndexedDB only:', err);
    }
  }

  function openSectorsWithEntries(dd) {
    if (!dd || !Array.isArray(dd.days)) return [];
    return dd.days.reduce((a, d) => a.concat((d.sectors || []).filter((x) => hasEntries(x) && !x.isClosed)), []);
  }

  function dutyHasOpenSectors(dd) {
    return !!(dd && Array.isArray(dd.days) && dd.days.some((d) => (d.sectors || []).some((x) => !x.isClosed)));
  }

  /** Snapshot the open duty (and active sector) before it is replaced. Returns true when saved. */
  function backupDuty(reason) {
    syncStateIntoDutyDay();
    const hasDuty = !!(dutyDay && Array.isArray(dutyDay.days) && dutyDay.days.length);
    const stateWorth = !!(state && !state.isClosed && (hasEntries(state) || state.flightNumber));
    if (!hasDuty && !stateWorth) return false;
    const slim = (sec) => {
      const c = deepClone(sec);
      if (c) delete c.ofpRawText;
      return c;
    };
    const dd = hasDuty ? deepClone(dutyDay) : null;
    if (dd) dd.days.forEach((d) => (d.sectors = (d.sectors || []).map(slim)));
    const snap = { at: new Date().toISOString(), reason: reason || 'Replaced', dutyDay: dd, state: slim(state) };
    let list = readDutyBackupsSync();
    const key = (b) => JSON.stringify([b.dutyDay, b.state]);
    if (list.length && key(list[0]) === key(snap)) {
      list[0].at = snap.at;
      list[0].reason = snap.reason;
    } else {
      list.unshift(snap);
    }
    list = list.slice(0, DUTY_BACKUP_MAX);
    writeDutyBackups(list);
    return true;
  }

  /** Sectors already closed in History show as closed (match recordId, else duty group + flight, else date + flight). */
  function markClosedFromHistory(dd) {
    if (!dd || !Array.isArray(dd.days)) return 0;
    let n = 0;
    dd.days.forEach((d) => {
      d.sectors = (d.sectors || []).map((sec) => {
        if (sec.isClosed) return sec;
        const fl = canonFltNo(sec.flightNumber);
        const dep = String(sec.depIata || sec.depIcao || '').toUpperCase();
        const rec =
          (sec.recordId && historyRecords.find((r) => r.recordId === sec.recordId)) ||
          (d.dutyGroupId && historyRecords.find((r) => r.dutyGroupId === d.dutyGroupId && canonFltNo(r.flightNumber) === fl)) ||
          historyRecords.find(
            (r) => r.date && r.date === sec.date && canonFltNo(r.flightNumber) === fl && (!dep || [r.depIata, r.depIcao].some((c) => String(c || '').toUpperCase() === dep))
          );
        if (!rec || !fl) return sec;
        n++;
        return Object.assign(createBlankFlightState(), deepClone(rec));
      });
    });
    return n;
  }

  function dutyBackupLabel(b) {
    const dd = b.dutyDay;
    if (dd && dd.days && dd.days.length) {
      const all = dd.days.reduce((a, d) => a.concat(d.sectors || []), []);
      const closed = all.filter((x) => x.isClosed).length;
      const open = all.filter((x) => hasEntries(x) && !x.isClosed).length;
      const first = dd.days[0].date;
      const last = dd.days[dd.days.length - 1].date;
      const flts = all.map((x) => x.flightNumber).filter(Boolean);
      return {
        title: `${dd.days.length > 1 ? `${dd.days.length}-day duty` : 'Duty'} ${fmtDate(first)}${last && last !== first ? `–${fmtDate(last)}` : ''}${dd.pairing ? ` • ${dd.pairing}` : ''}`,
        sub: `${flts.slice(0, 6).join(' ')}${flts.length > 6 ? ' …' : ''}`,
        meta: `${all.length} sector${all.length === 1 ? '' : 's'} • ${closed} closed • ${open} open with entries`
      };
    }
    const s = b.state || {};
    return { title: `Sector ${s.flightNumber || '----'} ${fmtDate(s.date)}`, sub: `${s.depIata || s.depIcao || ''}→${s.arrIata || s.arrIcao || ''}`, meta: 'single sector' };
  }

  async function openDutyRestore() {
    const modal = document.getElementById('duty-restore-modal');
    const listEl = document.getElementById('duty-restore-list');
    if (!modal || !listEl) return;
    const list = await readDutyBackups();
    listEl.innerHTML = list.length
      ? list
          .map((b, i) => {
            const L = dutyBackupLabel(b);
            const when = new Date(b.at);
            const z = isNaN(when) ? '' : `${fmtDate(b.at.slice(0, 10))} ${b.at.slice(11, 16)}Z`;
            return `<div class="restore-item">
              <div class="restore-text">
                <div class="restore-title">${escapeHtml(L.title)}</div>
                <div class="restore-sub mono">${escapeHtml(L.sub)}</div>
                <div class="restore-meta">${escapeHtml(L.meta)} • saved ${escapeHtml(z)} • ${escapeHtml(b.reason || '')}</div>
              </div>
              <button type="button" class="btn btn-sm btn-primary" data-restore-idx="${i}">Restore</button>
            </div>`;
          })
          .join('')
      : '<p class="field-hint">No saved duties yet. A copy is saved automatically whenever an open duty is replaced.</p>';
    modal.hidden = false;
  }

  async function restoreDutyBackup(idx) {
    const list = await readDutyBackups();
    const b = list[idx];
    if (!b) return;
    const L = dutyBackupLabel(b);
    const choice = await askChoice({
      title: 'Restore Duty?',
      message: `Restore ${L.title}?\n\nThe duty open now is saved first, so you can switch back from this list. Closed flights in History are not changed.`,
      buttons: [
        { label: 'Restore', value: 'go', primary: true },
        { label: 'Cancel', value: 'cancel' }
      ]
    });
    if (choice !== 'go') return;
    backupDuty('Before restore');
    dutyDay = deepClone(b.dutyDay) || null;
    if (dutyDay) {
      markClosedFromHistory(dutyDay);
      const day = dutyDay.days[dutyDay.activeDayIndex] || dutyDay.days[0];
      if (!dutyDay.days[dutyDay.activeDayIndex]) dutyDay.activeDayIndex = 0;
      const idxSec = Math.min(Math.max(0, dutyDay.activeSectorIndex || 0), day.sectors.length - 1);
      dutyDay.activeSectorIndex = idxSec;
      state = Object.assign(createBlankFlightState(), deepClone(day.sectors[idxSec]));
    } else {
      state = Object.assign(createBlankFlightState(), deepClone(b.state));
    }
    const modal = document.getElementById('duty-restore-modal');
    if (modal) modal.hidden = true;
    clearValidationHighlights();
    saveDutyDay();
    saveActiveFlight({ immediate: true });
    syncInputsFromState();
    renderDutyDayStrip();
    renderCabinPositions();
    updateSummaryModeUI();
    closeHistoryDrawer();
    switchTab('flight');
    showToast(`Restored ${L.title}.`);
  }

  function bindDutyRestore() {
    const btn = document.getElementById('btn-history-restore');
    const modal = document.getElementById('duty-restore-modal');
    if (btn) btn.addEventListener('click', openDutyRestore);
    if (!modal) return;
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-restore-close]')) {
        modal.hidden = true;
        return;
      }
      const r = e.target.closest('[data-restore-idx]');
      if (r) restoreDutyBackup(parseInt(r.getAttribute('data-restore-idx'), 10));
    });
  }

  /** Ask before an action replaces an open duty; saves a backup when the user goes ahead. */
  async function confirmReplaceDuty(actionLabel, reason) {
    syncStateIntoDutyDay();
    const open = dutyDay ? openSectorsWithEntries(dutyDay) : [];
    const needsAsk = dutyDay ? dutyHasOpenSectors(dutyDay) : !!(state && !state.isClosed && hasEntries(state));
    if (needsAsk) {
      const days = dutyDay ? dutyDay.days.length : 0;
      const what = dutyDay
        ? `the open Duty Day (${days > 1 ? `${days} days, ` : ''}${fmtDate(dutyDay.days[0] && dutyDay.days[0].date)})`
        : `the open sector ${state.flightNumber || ''}`;
      const choice = await askChoice({
        title: 'Replace open duty?',
        message:
          `${actionLabel} replaces ${what}.` +
          (open.length ? `\n\n${open.length} open sector${open.length > 1 ? 's have' : ' has'} entries not yet closed.` : '') +
          '\n\nA copy is saved: History › Restore brings it back. Closed flights stay in History.',
        buttons: [
          { label: 'Replace', value: 'go', primary: true, danger: open.length > 0 },
          { label: 'Cancel', value: 'cancel' }
        ]
      });
      if (choice !== 'go') return false;
    }
    backupDuty(reason);
    return true;
  }

  function buildDutyDayFromHistory(gid, groupedMembers) {
    const members = (groupedMembers ? groupedMembers.slice() : historyRecords.filter((r) => r.dutyGroupId === gid))
      .sort((a, b) => {
        const ka = `${a.date || ''}_${a.std || a.out || ''}_${a.closedAt || ''}`;
        const kb = `${b.date || ''}_${b.std || b.out || ''}_${b.closedAt || ''}`;
        return ka.localeCompare(kb);
      });
    if (!members.length) return null;
    const sectors = members.map((r) => Object.assign(createBlankFlightState(), deepClone(r)));
    const first = sectors[0];
    const ctxOf = (k) => (members.find((r) => r[k]) || {})[k] || '';
    const savedReport = ctxOf('dutyReportLocal');
    return {
      pairing: ctxOf('dutyPairing'),
      pilotName: first.picName || '',
      pilotStaffNo: first.picStaffNo || '',
      pilotRank: 'CAPT',
      fleet: ctxOf('dutyFleet'),
      base: ctxOf('dutyBase'),
      activeDayIndex: 0,
      activeSectorIndex: 0,
      days: [
        {
          date: first.date || getTodayUTC(),
          dutyGroupId: gid,
          dutyLabel: first.dutyLabel || '',
          reportLocal: savedReport,
          reportEstimated: !savedReport,
          debriefLocal: ctxOf('dutyDebriefLocal'),
          dutyHours: ctxOf('dutyHours'),
          hotel: '',
          sectors
        }
      ]
    };
  }

  /** Duty PDF from History without touching the open duty. */
  async function exportHistoryDutyPdf(gid) {
    if (!(window.jspdf && window.jspdf.jsPDF) && window.OFPParser && window.OFPParser.loadLib) {
      try {
        await window.OFPParser.loadLib('jspdf');
      } catch (err) {
        /* handled below */
      }
    }
    if (!(window.jspdf && window.jspdf.jsPDF)) {
      showToast('PDF library unavailable offline — use Load Duty › Show ICC.');
      return;
    }
    const built = buildDutyDayFromHistory(gid);
    if (!built) return;
    syncStateIntoDutyDay();
    const keepDuty = dutyDay;
    const keepState = state;
    const keepMode = summaryMode;
    try {
      dutyDay = built;
      state = Object.assign(createBlankFlightState(), deepClone(built.days[0].sectors[0]));
      summaryMode = 'day';
      exportIccDayReportPDF(true);
    } finally {
      dutyDay = keepDuty;
      state = keepState;
      summaryMode = keepMode;
    }
  }

  async function loadHistoryDuty(gid, { exportPdf = false } = {}) {
    if (exportPdf) {
      await exportHistoryDutyPdf(gid);
      return;
    }
    const built = buildDutyDayFromHistory(gid);
    if (!built) return;
    if (!(await confirmReplaceDuty('Loading this History duty', `Replaced by History duty ${fmtDate(built.days[0].date)}`))) return;
    dutyDay = built;
    const sectors = built.days[0].sectors;

    clearValidationHighlights();
    state = Object.assign(createBlankFlightState(), deepClone(sectors[0]));
    saveDutyDay();
    saveActiveFlight({ immediate: true });
    syncInputsFromState();
    renderDutyDayStrip();
    renderHistoryDrawer();
    closeHistoryDrawer();
    switchTab('summary');
    summaryMode = 'day';
    renderDaySummary();
    showToast(`Loaded duty (${sectors.length} sector${sectors.length === 1 ? '' : 's'}) into Summary.`);
  }

  function deleteHistoryDuty(gid) {
    const members = historyRecords.filter((r) => r.dutyGroupId === gid);
    if (!members.length) return;
    const ok = window.confirm(
      `Delete this entire duty (${members.length} flight${members.length === 1 ? '' : 's'}) from History?`
    );
    if (!ok) return;
    historyRecords = historyRecords.filter((r) => r.dutyGroupId !== gid);
    saveHistory();
    showToast(`Deleted duty (${members.length} flights).`);
  }

  /** The drawer list is only built while the drawer is open; otherwise just the count badge updates. */
  function renderHistoryDrawer() {
    if (!dom.historyDrawer || !dom.historyDrawer.classList.contains('is-open')) {
      dom.historyCountBadge.textContent = String(buildHistoryEntries().length);
      return;
    }
    renderHistoryDrawerList();
  }

  function renderHistoryDrawerList() {
    const entries = buildHistoryEntries();
    dom.historyCountBadge.textContent = String(entries.length);
    updateHistoryEditUI();

    if (historyRecords.length === 0) {
      dom.historyList.innerHTML = `
        <div class="empty-history">
          <p style="margin:0 0 0.35rem; font-weight:600; color:var(--color-text-primary);">No Closed Flights Yet</p>
          <p style="margin:0;">Closed flights are automatically archived here on your device for instant recall, PDF export, or combining into 1 duty.</p>
        </div>
      `;
      return;
    }

    const renderSingleCard = (rec) => {
      const isCurrent = rec.recordId === state.recordId;
      const isChecked = selectedHistoryIds.has(rec.recordId);
      const blockStr = rec.summary ? rec.summary.blockTime : '--:--';
      const fltStr = rec.summary ? rec.summary.flightTime : '--:--';
      const regTag =
        (rec.registration ? ` &bull; ${escapeHtml(rec.registration)}` : '') +
        (rec.asrRaised ? ' &bull; ASR' : '') +
        (rec.ftlDiscretion ? ' &bull; CD' : '');

      const checkboxHtml = historyEditMode
        ? `<input type="checkbox" class="history-select-check" data-history-select-id="${escapeHtml(rec.recordId)}" ${isChecked ? 'checked' : ''} aria-label="Select ${escapeHtml(rec.flightNumber || 'flight')}">`
        : '';

      return `
        <article class="history-item ${isCurrent ? 'is-active' : ''}" data-record-id="${escapeHtml(rec.recordId)}">
          <div class="history-item-top">
            <label class="history-select-label">
              ${checkboxHtml}
              <span class="history-flt-title mono">${escapeHtml(rec.flightNumber || 'FLT')} &bull; ${escapeHtml(rec.depIcao || '----')}&rarr;${escapeHtml(rec.arrIcao || '----')}</span>
            </label>
            <span class="history-date mono">${escapeHtml(fmtDate(rec.date))}</span>
          </div>
          <div class="history-meta-row mono">
            <span>BLK ${escapeHtml(blockStr)}</span>
            <span>FLT ${escapeHtml(fltStr)}${regTag}</span>
          </div>
          <div class="history-actions">
            <button type="button" class="btn btn-sm" data-history-action="load" data-id="${escapeHtml(rec.recordId)}">Load</button>
            <button type="button" class="btn btn-sm btn-primary" data-history-action="pdf" data-id="${escapeHtml(rec.recordId)}">Export PDF</button>
            <button type="button" class="btn btn-sm btn-danger-ghost" data-history-action="delete" data-id="${escapeHtml(rec.recordId)}" style="margin-left:auto;">Delete</button>
          </div>
        </article>
      `;
    };

    const renderDutyCard = (bucket) => {
      const recs = bucket.records;
      const gid = bucket.dutyGroupId;
      const totalBlockMins = recs.reduce((acc, r) => acc + parseHHMMToMinsSafe(r.summary && r.summary.blockTime), 0);
      // Total duty: report -> last on-chocks + post-flight (estimated report for flights closed before v69)
      let dutyStr = '--:--';
      let dutyEst = false;
      try {
        const dd = buildDutyDayFromHistory(gid, recs);
        const du = dd ? computeDutyTime(dd.days[0], 'FC') : null;
        if (du && du.duration) {
          dutyStr = du.duration;
          dutyEst = /^est/.test(du.reportNote || '');
        }
      } catch (err) {
        /* duty time unavailable */
      }
      const toIata = (iata, icao) => {
        if (iata && /^[A-Z]{3}$/i.test(String(iata).trim())) return String(iata).trim().toUpperCase();
        const info = airportInfo(icao);
        if (info && info.iata) return info.iata.toUpperCase();
        return icao ? String(icao).toUpperCase() : '---';
      };
      const chain = recs.map((r) => toIata(r.depIata, r.depIcao)).concat(toIata(recs[recs.length - 1].arrIata, recs[recs.length - 1].arrIcao));
      const compactChain = chain.filter((c, i) => i === 0 || c !== chain[i - 1]).join('-');
      const rawDutyTitle = bucket.dutyLabel || `Duty \u2022 ${fmtDate(recs[0].date)}`;
      const dutyTitle = rawDutyTitle.replace(/\s*\u2022\s*[A-Z0-9]+[-\u2013]\d+\/\d+\/[A-Z0-9]+\s*$/i, '').trim();
      const allChecked = recs.every((r) => selectedHistoryIds.has(r.recordId));
      const isExpanded = historyEditMode || expandedHistoryDutyIds.has(gid);

      const dutyCheckboxHtml = historyEditMode
        ? `<input type="checkbox" class="history-select-check" data-history-select-duty="${escapeHtml(gid)}" ${allChecked ? 'checked' : ''} aria-label="Select entire duty">`
        : '';

      const sectorRowsHtml = recs
        .map((r, idx) => {
          const isCur = r.recordId === state.recordId;
          const bStr = r.summary ? r.summary.blockTime : '--:--';
          const fStr = r.summary ? r.summary.flightTime : '--:--';
          const depLbl = toIata(r.depIata, r.depIcao);
          const arrLbl = toIata(r.arrIata, r.arrIcao);
          const secCheck = historyEditMode
            ? `<input type="checkbox" class="history-select-check" data-history-select-id="${escapeHtml(r.recordId)}" ${selectedHistoryIds.has(r.recordId) ? 'checked' : ''}>`
            : '';
          const ungroupBtn = historyEditMode
            ? `<button type="button" class="btn btn-sm" data-history-action="ungroup-one" data-id="${escapeHtml(r.recordId)}">Remove from Duty</button>`
            : '';
          return `
            <div class="history-duty-sector-row ${isCur ? 'is-active' : ''}">
              <div class="history-duty-sector-top mono">
                <label class="history-select-label">
                  ${secCheck}
                  <span>S${idx + 1}: ${escapeHtml(r.flightNumber || 'FLT')} &bull; ${escapeHtml(depLbl)}&rarr;${escapeHtml(arrLbl)}</span>
                </label>
                <span class="history-date">BLK ${escapeHtml(bStr)} &bull; FLT ${escapeHtml(fStr)}</span>
              </div>
              <div class="history-duty-sector-btns">
                <button type="button" class="btn btn-sm" style="margin-left:auto;" data-history-action="load" data-id="${escapeHtml(r.recordId)}">Load</button>
                <button type="button" class="btn btn-sm" data-history-action="pdf" data-id="${escapeHtml(r.recordId)}">PDF</button>
                ${ungroupBtn}
              </div>
            </div>
          `;
        })
        .join('');

      const editDutyBtns = historyEditMode
        ? `<button type="button" class="btn btn-sm" data-history-action="rename-duty" data-duty-id="${escapeHtml(gid)}">Rename</button>
           <button type="button" class="btn btn-sm" data-history-action="ungroup-duty" data-duty-id="${escapeHtml(gid)}">Split Duty</button>`
        : '';

      return `
        <article class="history-item history-duty-card${isExpanded ? '' : ' is-collapsed'}" data-duty-id="${escapeHtml(gid)}">
          <div class="history-duty-head" data-history-duty-head="${escapeHtml(gid)}">
            <div class="history-item-top">
              <label class="history-select-label">
                ${dutyCheckboxHtml}
                <span>
                  <span class="history-duty-badge mono">1 Duty &bull; ${recs.length} Sec</span>
                  <span class="history-flt-title mono">${escapeHtml(dutyTitle)}</span>
                </span>
              </label>
              <button type="button" class="history-duty-toggle" data-history-action="toggle-duty" data-duty-id="${escapeHtml(gid)}" aria-expanded="${isExpanded}" aria-label="${isExpanded ? 'Collapse' : 'Expand'} ${escapeHtml(dutyTitle)}" title="${isExpanded ? 'Collapse' : 'Expand'}">&#9662;</button>
            </div>
            <div class="history-meta-row mono">
              <span>${escapeHtml(compactChain)}</span>
              <span class="history-tot-blk">TOT BLK ${formatMinutesHHMM(totalBlockMins)}</span>
              <span class="history-duty-total" title="Report to last on-chocks + post-flight${dutyEst ? ' (report time estimated from first STD)' : ''}">TOT DUTY ${escapeHtml(dutyStr)}${dutyEst ? ' est' : ''}</span>
            </div>
          </div>
          <div class="history-duty-body">
            <div class="history-duty-sectors">${sectorRowsHtml}</div>
            <div class="history-actions">
              <button type="button" class="btn btn-sm" data-history-action="load-duty" data-duty-id="${escapeHtml(gid)}">Load Duty</button>
              <button type="button" class="btn btn-sm btn-primary" data-history-action="pdf-duty" data-duty-id="${escapeHtml(gid)}">Duty PDF</button>
              ${editDutyBtns}
              <button type="button" class="btn btn-sm btn-danger-ghost" data-history-action="delete-duty" data-duty-id="${escapeHtml(gid)}" style="margin-left:auto;">Delete</button>
            </div>
          </div>
        </article>
      `;
    };

    // Build only the newest cards; a year of History laid out at once costs ~150 ms on iPad.
    const shown = [];
    let shownCards = 0;
    for (const group of groupHistoryTrips(entries)) {
      if (shownCards >= historyShownCount) break; // a trip is never split over two pages
      shown.push(group);
      shownCards += group.length;
    }
    const remaining = entries.length - shownCards;
    const renderEntry = (entry) => (entry.type === 'duty' ? renderDutyCard(entry) : renderSingleCard(entry.record));
    dom.historyList.innerHTML =
      shown.map((g) => (g.length > 1 ? `<div class="history-trip" role="group" aria-label="${g.length}-day trip">${g.map(renderEntry).join('')}</div>` : renderEntry(g[0]))).join('') +
      (remaining > 0
        ? `<button type="button" class="btn history-show-more" data-history-action="show-more">Show older (${remaining} more)</button>`
        : '');
  }

  function openHistoryDrawer() {
    historyShownCount = HISTORY_PAGE_SIZE;
    renderHistoryDrawerList();
    dom.drawerBackdrop.classList.add('is-open');
    dom.historyDrawer.classList.add('is-open');
    dom.historyDrawer.setAttribute('aria-hidden', 'false');
    dom.btnOpenHistory.setAttribute('aria-expanded', 'true');
  }

  function closeHistoryDrawer() {
    dom.drawerBackdrop.classList.remove('is-open');
    dom.historyDrawer.classList.remove('is-open');
    dom.historyDrawer.setAttribute('aria-hidden', 'true');
    dom.btnOpenHistory.setAttribute('aria-expanded', 'false');
  }

  /** Start fresh: clear the OFP parser, current flight and loaded duty day. Keeps History, settings, PIC licences and custom PA. */
  async function eraseAllData() {
    const choice = await askChoice({
      title: 'Start Fresh?',
      message:
        'This clears:\n' +
        '\u2022 The OFP / Crew Report parser text\n' +
        '\u2022 The sector you are working on (times, fuel, crew)\n' +
        '\u2022 The loaded Crew Trip Report / duty day\n\n' +
        'Kept: Flight History, custom announcements, settings and saved PIC licences.\n\n' +
        'A copy of the open duty is saved first: History › Restore brings it back.',
      buttons: [
        { label: 'Clear & Start Fresh', value: 'erase', primary: true, danger: true },
        { label: 'Cancel', value: 'cancel' }
      ]
    });
    if (choice !== 'erase') return;
    backupDuty('Start Fresh');
    suspendPersist();
    try {
      [STORAGE_KEYS.ACTIVE_FLIGHT, STORAGE_KEYS.DUTY_DAY, STORAGE_KEYS.TAB].forEach((k) => localStorage.removeItem(k));
      await Promise.all([idbDelete(STORAGE_KEYS.ACTIVE_FLIGHT), idbDelete(STORAGE_KEYS.DUTY_DAY)]);
    } catch (e) {
      showToast('Could not clear stored data on this device.');
      return;
    }
    window.location.reload();
  }

  async function clearHistory() {
    if (!historyRecords.length) {
      showToast('Flight History is already empty.');
      return;
    }
    const n = historyRecords.length;
    const choice = await askChoice({
      title: 'Clear Flight History?',
      message: `Delete all ${n} closed flight${n === 1 ? '' : 's'} from History on this device?\n\nThe sector you are working on and the loaded duty day are not affected.\n\nThis cannot be undone.`,
      buttons: [
        { label: `Delete ${n} Record${n === 1 ? '' : 's'}`, value: 'clear', primary: true, danger: true },
        { label: 'Cancel', value: 'cancel' }
      ]
    });
    if (choice !== 'clear') return;
    historyRecords = [];
    saveHistory();
    renderHistoryDrawer();
    renderDaySummary();
    showToast('Flight History cleared.');
  }

  function exportHistoryJSON() {
    if (historyRecords.length === 0) {
      showToast('No closed flights in history to export.');
      return;
    }
    const payload = {
      app: 'FltSumm',
      version: 1,
      exportedAt: new Date().toISOString(),
      flights: historyRecords
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FltSumm_History_${getTodayUTC()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${historyRecords.length} flight(s) to JSON.`);
  }

  async function importHistoryJSON(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const incoming = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.flights)
        ? parsed.flights
        : null;

      if (!incoming) {
        throw new Error('Invalid FltSumm backup format.');
      }

      const existingIds = new Set(historyRecords.map((r) => r.recordId));
      let added = 0;
      let updated = 0;

      incoming.forEach((item) => {
        if (!item || typeof item !== 'object' || !item.flightNumber || !item.date) return;
        if (!item.recordId) {
          item.recordId = `flt_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        }
        if (existingIds.has(item.recordId)) {
          const idx = historyRecords.findIndex((r) => r.recordId === item.recordId);
          if (idx >= 0) {
            historyRecords[idx] = item;
            updated++;
          }
        } else {
          historyRecords.push(item);
          existingIds.add(item.recordId);
          added++;
        }
      });

      historyRecords.sort((a, b) => String(b.closedAt || b.date).localeCompare(String(a.closedAt || a.date)));
      saveHistory();
      showToast(`Imported backup: ${added} added, ${updated} updated.`);
    } catch (err) {
      showToast(`JSON Import failed: ${err.message}`);
    } finally {
      dom.importJsonInput.value = '';
    }
  }

  /* ========================================================================
     OFP Parsing Integration (parser.js)
     ======================================================================== */
  const FIELD_LABELS = {
    date: 'Date (UTC)',
    flightNumber: 'Flight No',
    depIcao: 'Departure ICAO',
    arrIcao: 'Arrival ICAO',
    registration: 'Aircraft Reg',
    std: 'STD',
    sta: 'STA',
    plannedFlightTime: 'Flight Time (OFP)',
    plannedBlockTime: 'Block Time (OFP)',
    plannedTaxiFuel: 'Taxi Fuel (OFP)',
    picName: 'PIC Name',
    plannedBlockFuel: 'Planned Block Fuel',
    plannedSectorFuel: 'Sector Fuel',
    plannedTripFuel: 'Planned Trip Fuel'
  };

  /** @param {{text:string, briefing:string, pageCount:number, imagePages:number[]}} [pack] the uploaded PDF, all pages */
  function runOFPParse(pack) {
    const raw = dom.ofpRawText.value;

    if (!raw.trim()) {
      dom.ofpFeedback.hidden = false;
      dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
      dom.ofpFeedback.textContent = 'Paste OFP or Crew Trip Report text, or upload a PDF first.';
      return;
    }

    // 0. Monthly roster PDF / text -> ROST tab (allowed even if the current sector is closed)
    if (window.RosterEngine && window.RosterEngine.isRosterText(raw) && !(window.CrewReportParser && window.CrewReportParser.isCrewTripReport(raw))) {
      const parsedRoster = window.RosterApp.importText(raw);
      dom.ofpFeedback.hidden = false;
      dom.ofpFeedback.className = `ofp-parse-feedback ${parsedRoster ? 'is-ok' : 'is-partial'}`;
      dom.ofpFeedback.textContent = parsedRoster
        ? `Monthly roster detected (${parsedRoster.period.from} to ${parsedRoster.period.to}, ${parsedRoster.duties.length} duties) and loaded into ROST 0A.`
        : 'Detected a monthly roster, but no duties could be read.';
      if (parsedRoster) {
        dom.ofpRawText.value = '';
        switchTab('roster');
      }
      return;
    }

    // 1. Auto-detect iFlightNEO Crew Trip Report (allowed even if previous sector is closed)
    if (window.CrewReportParser && window.CrewReportParser.isCrewTripReport(raw)) {
      handleCrewTripReportParsed(raw);
      return;
    }

    if (state.isClosed) return;
    state.ofpRawText = raw;

    const result = window.OFPParser.parseOFPText(raw);
    const ext = result.extracted;

    // 2. If a Duty Day is active, auto-match OFP to the sector with the same Flight Number
    let matchedSectorNote = '';
    if (dutyDay && ext.flightNumber) {
      const day = dutyDay.days[dutyDay.activeDayIndex];
      if (day && Array.isArray(day.sectors)) {
        const canonFlt = (f) => String(f || '').replace(/\s+/g, '').toUpperCase().replace(/^MAS(?=\d)/, 'MH');
        const targetFlt = ext.flightNumber.replace(/\s+/g, '').toUpperCase();
        const targetCanon = canonFlt(targetFlt);
        const matchIdx = day.sectors.findIndex((s) => canonFlt(s.flightNumber) === targetCanon);
        if (matchIdx >= 0 && matchIdx !== dutyDay.activeSectorIndex) {
          if (!day.sectors[matchIdx].isClosed) {
            switchDutySector(matchIdx, { silent: true });
            state.ofpRawText = raw;
            matchedSectorNote = `Matched to Sector ${matchIdx + 1} (${targetFlt})`;
          }
        } else if (matchIdx === dutyDay.activeSectorIndex) {
          matchedSectorNote = `Matched to Sector ${matchIdx + 1} (${targetFlt})`;
        }
      }
    }

    const newSources = {};
    const applyField = (stateKey, val) => {
      if (val) {
        state[stateKey] = val;
        newSources[stateKey] = 'auto';
      } else {
        newSources[stateKey] = state[stateKey] ? 'edited' : 'manual';
      }
    };

    applyField('date', ext.date);
    applyField('flightNumber', ext.flightNumber);
    applyField('depIcao', ext.depIcao);
    applyField('arrIcao', ext.arrIcao);
    applyField('registration', ext.registration);
    applyField('std', ext.std);
    applyField('sta', ext.sta);
    applyField('plannedFlightTime', ext.plannedFlightTime);
    applyField('plannedBlockTime', ext.plannedBlockTime);
    applyField('plannedBlockFuel', ext.plannedBlockFuel);
    applyField('plannedSectorFuel', ext.plannedSectorFuel);
    applyField('plannedTripFuel', ext.plannedTripFuel);
    applyField('plannedTaxiFuel', ext.plannedTaxiFuel);
    if (ext.plannedDistanceNm) {
      applyField('plannedDistanceNm', ext.plannedDistanceNm);
    } else {
      state.plannedDistanceNm = '';
      newSources.plannedDistanceNm = 'manual';
    }
    const prevPic = String(state.picName || '').trim().toUpperCase();
    applyField('picName', ext.picName);
    const picChanged = Boolean(ext.picName && prevPic && prevPic !== String(ext.picName).toUpperCase());

    // App records all fuel in KG: an OFP printed in LBS has its planned fuel converted
    if (ext.fuelUnit === 'lbs') {
      ['plannedBlockFuel', 'plannedTripFuel', 'plannedTaxiFuel'].forEach((k) => {
        if (ext[k]) {
          const v = parseFuelValue(state[k]);
          if (v !== null) state[k] = String(Math.round(v * KG_PER_LB));
        }
      });
    }
    state.fuelUnit = 'kg';

    if (result.autoFilledFields.length > 0) {
      state.ofpAttached = true;
    }

    // 3. Auto-derive exact Dep/Arr Local Time offsets from Crew Report (LT) vs OFP (UTC)
    let tzNote = '';
    if (window.CrewReportParser) {
      if (state.stdLocal && state.std) {
        const depOff = resolveAirportUtcOffsetMins(state.depIcao, window.CrewReportParser.deriveOffsetMinutes(state.stdLocal, state.std), state.date);
        if (depOff !== null) state.depTzOffsetMins = depOff;
      }
      if (state.staLocal && state.sta) {
        const arrOff = resolveAirportUtcOffsetMins(state.arrIcao, window.CrewReportParser.deriveOffsetMinutes(state.staLocal, state.sta), state.date);
        if (arrOff !== null) state.arrTzOffsetMins = arrOff;
      }
      if (state.depTzOffsetMins !== null || state.arrTzOffsetMins !== null) {
        const depTag = state.depTzOffsetMins !== null ? `${state.depIata || state.depIcao || 'DEP'} ${window.CrewReportParser.formatOffsetLabel(state.depTzOffsetMins)}` : '';
        const arrTag = state.arrTzOffsetMins !== null ? `${state.arrIata || state.arrIcao || 'ARR'} ${window.CrewReportParser.formatOffsetLabel(state.arrTzOffsetMins)}` : '';
        tzNote = [depTag, arrTag].filter(Boolean).join(' / ');
      }
    }

    // Full flight package: weather, NOTAM and fuel analysis for 1A-1F. Pasted text gets the same check.
    const fromPdf = Boolean(pack && pack.briefing);
    const brief = window.BriefingApp
      ? window.BriefingApp.attach(fromPdf ? pack.briefing : raw, { date: ext.date || '', pageCount: fromPdf ? pack.pageCount : 0, imagePages: fromPdf ? pack.imagePages : [] })
      : null;
    state.briefingKey = brief ? brief.key : '';

    state.fieldSources = newSources;
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight();

    // Show detailed extraction report
    const filledNames = result.autoFilledFields.map((k) => FIELD_LABELS[k]);
    const missingNames = result.missingFields.map((k) => FIELD_LABELS[k]);

    dom.ofpFeedback.hidden = false;
    if (filledNames.length > 0 && missingNames.length === 0) {
      dom.ofpFeedback.className = 'ofp-parse-feedback is-ok';
      dom.ofpFeedback.innerHTML = `<strong>OFP Parsed (${filledNames.length}/${filledNames.length + missingNames.length} fields auto-filled):</strong> ${escapeHtml(filledNames.join(', '))}. Review &amp; edit any field freely.`;
    } else if (filledNames.length > 0) {
      dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
      dom.ofpFeedback.innerHTML = `<strong>Auto-filled (${filledNames.length}):</strong> ${escapeHtml(filledNames.join(', '))}.<br><strong>Manual entry needed:</strong> ${escapeHtml(missingNames.join(', '))}.`;
    } else {
      dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
      dom.ofpFeedback.innerHTML = `No standard OFP patterns matched. Please enter Flight Identification fields manually in Section 2 below.`;
    }

    if (matchedSectorNote || tzNote) {
      const parts = [matchedSectorNote, tzNote ? `Local Time synced (${tzNote})` : ''].filter(Boolean);
      dom.ofpFeedback.innerHTML += `<br><strong>Duty Day:</strong> ${escapeHtml(parts.join(' \u2022 '))}.`;
    }
    if (picChanged) {
      dom.ofpFeedback.innerHTML += `<br><strong>PIC name changed to the OFP's (${escapeHtml(ext.picName)})</strong> \u2014 check PIC S/N and licence on the Flight tab.`;
    }
    const keptEntered = PLAN_KEYS.filter((k) => !isPlan(k) && state[k] !== '' && state[k] !== null && state[k] !== undefined);
    if (keptEntered.length) {
      dom.ofpFeedback.innerHTML += `<br><strong>Kept your entered values:</strong> ${escapeHtml(keptEntered.map((k) => PLAN_LABELS[k]).join(', '))} \u2014 use \u21BA Reset to plan on OOOI &amp; Fuel to replace them with the new plan.`;
    }

    if (filledNames.length > 0) {
      const identPanel = document.getElementById(brief ? 'panel-brief' : 'panel-ident');
      if (identPanel) identPanel.scrollIntoView({ behavior: 'smooth', block: brief ? 'start' : 'nearest' });
      showToast(matchedSectorNote ? `${matchedSectorNote} \u2014 OFP parsed` : `OFP parsed: ${filledNames.length}/${filledNames.length + missingNames.length} fields auto-filled below`);
    }
  }

  async function handleOFPFileUpload(file) {
    if (!file) return;
    const lowerName = (file.name || '').toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImage =
      (file.type && file.type.startsWith('image/')) ||
      /\.(png|jpe?g|webp|bmp|gif|heic|heif)$/i.test(lowerName);

    if (isImage) {
      dom.uploadOfpImgLabel.textContent = 'Scanning screenshot...';
    } else {
      dom.uploadOfpLabel.textContent = 'Reading PDF...';
    }
    dom.btnUploadOfp.disabled = true;
    dom.btnUploadOfpImg.disabled = true;

    try {
      let extractedText = '';
      let pack = null;
      if (isPdf) {
        pack = await window.OFPParser.extractPackageFromPDF(file, (done, total) => {
          dom.uploadOfpLabel.textContent = `Reading page ${done} of ${total}...`;
        });
        extractedText = pack.text;
      } else if (isImage) {
        extractedText = await window.OFPParser.extractTextFromImage(file, (pct, status) => {
          if (status && status.includes('recognizing')) {
            dom.uploadOfpImgLabel.textContent = `Scanning (${pct}%)...`;
          } else {
            dom.uploadOfpImgLabel.textContent = `Loading OCR (${pct}%)...`;
          }
        });
      } else {
        extractedText = await file.text();
      }

      dom.ofpRawText.value = extractedText;
      runOFPParse(pack);
    } catch (err) {
      dom.ofpFeedback.hidden = false;
      dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
      dom.ofpFeedback.textContent = err.message || 'Unable to read uploaded file.';
    } finally {
      dom.uploadOfpLabel.textContent = 'Select OFP / Crew Report PDF';
      dom.uploadOfpImgLabel.textContent = 'Select Image / Screenshot';
      dom.btnUploadOfp.disabled = state.isClosed;
      dom.btnUploadOfpImg.disabled = state.isClosed;
      dom.ofpFileInput.value = '';
      dom.ofpImageInput.value = '';
    }
  }

  /* ========================================================================
     PDF Generation (jsPDF) & Offline @media print Fallback
     ======================================================================== */
  function buildPdfFilename(rec) {
    const dt = (rec.date || getTodayUTC()).replace(/[^0-9-]/g, '');
    const flt = (rec.flightNumber || 'FLIGHT').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const dep = (rec.depIcao || 'XXXX').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const arr = (rec.arrIcao || 'XXXX').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return `${dt}_${flt}_${dep}-${arr}.pdf`;
  }

  function renderPrintSheet(metricsOverride, recordOverride) {
    const rec = recordOverride || state;
    const m = metricsOverride || computeDerivedMetrics(rec);
    const unit = (rec.fuelUnit || 'kg').toUpperCase();

    const depDelayDesc = m.isDepDelayed
      ? `+${m.depVariance} mins — ${rec.depDelayRemarks || 'Reason not entered'}${rec.depDelayAddl ? ` (${rec.depDelayAddl})` : ''}`
      : m.depVariance !== null
      ? `On Time / Early (${m.depVariance <= 0 ? `${m.depVariance} mins` : '0 mins'})`
      : '--';

    const arrDelayDesc = m.isArrDelayed
      ? `+${m.arrVariance} mins — ${rec.arrDelayRemarks || (m.isArrConsequential ? CONS_DELAY_TEXT : 'Reason not entered')}${rec.arrDelayAddl ? ` (${rec.arrDelayAddl})` : ''}`
      : m.arrVariance !== null
      ? `On Time / Early (${m.arrVariance <= 0 ? `${m.arrVariance} mins` : '0 mins'})`
      : '--';

    dom.printSheet.innerHTML = `
      <div class="print-header">
        <div>
          <h1>POST-FLIGHT OOOI &amp; FUEL LOG</h1>
          <div style="font-size:10pt; color:#334155; margin-top:2px;">
            <strong>${escapeHtml(rec.flightNumber || '--')}</strong> &bull;
            ${escapeHtml(rec.depIcao || '----')} &rarr; ${escapeHtml(rec.arrIcao || '----')} &bull;
            Date: ${escapeHtml(fmtDate(rec.date) || '--')} UTC
          </div>
        </div>
        <div style="text-align:right; font-size:9pt; color:#475569;">
          <div><strong>A/C Reg:</strong> ${escapeHtml(rec.registration || 'N/A')}</div>
          <div><strong>Status:</strong> ${rec.isClosed ? 'CLOSED & VERIFIED' : 'DRAFT'}</div>
        </div>
      </div>

      <div class="print-section">
        <div class="print-section-title">1. Flight Identification &amp; Schedule (UTC)</div>
        <table class="print-table">
          <tr>
            <th>Flight Date (UTC)</th><td>${escapeHtml(fmtDate(rec.date) || '--')}</td>
            <th>Flight Number</th><td><strong>${escapeHtml(rec.flightNumber || '--')}</strong></td>
          </tr>
          <tr>
            <th>Departure / Arrival ICAO</th><td><strong>${escapeHtml(rec.depIcao || '----')} &rarr; ${escapeHtml(rec.arrIcao || '----')}</strong></td>
            <th>Aircraft Registration</th><td>${escapeHtml(rec.registration || 'N/A')}</td>
          </tr>
          <tr>
            <th>Scheduled Off-Chocks (STD)</th><td>${escapeHtml(rec.std || '--:--')} Z</td>
            <th>Scheduled On-Chocks (STA)</th><td>${escapeHtml(rec.sta || '--:--')} Z</td>
          </tr>
          <tr>
            <th>Pilot in Command</th><td>${escapeHtml(crewLine(rec.picName, rec.picStaffNo, rec.picLicence) || '--')}</td>
            <th>${escapeHtml(rec.foRole || 'FO')}</th><td>${escapeHtml(crewLine(rec.foName, rec.foStaffNo, '') || '--')}</td>
          </tr>
          ${hasThirdCrew(rec) ? `<tr><th>Other Crew</th><td colspan="3">${escapeHtml(thirdCrewLabel(rec))}</td></tr>` : ''}
          <tr>
            <th>ICC</th><td>${escapeHtml(crewLine(rec.iccName, rec.iccStaffNo, '') || '--')}</td>
            <th>POB (Crew + Pax)</th><td>${pobInfo(rec).pob !== null ? `<strong>${pobInfo(rec).pob}</strong> (${pobInfo(rec).crew} + ${pobInfo(rec).pax})` : '--'}</td>
          </tr>
        </table>
      </div>

      <div class="print-section">
        <div class="print-section-title">2. OOOI Actuals &amp; Sector Durations (UTC)</div>
        <table class="print-table">
          <tr>
            <th>Off-Chocks (OUT)</th><td><strong>${escapeHtml(rec.out || '--:--')} Z</strong></td>
            <th>Airborne (OFF)</th><td><strong>${escapeHtml(rec.off || '--:--')} Z</strong></td>
          </tr>
          <tr>
            <th>Landed (ON)</th><td><strong>${escapeHtml(rec.on || '--:--')} Z</strong></td>
            <th>On-Chocks (IN)</th><td><strong>${escapeHtml(rec.in || '--:--')} Z</strong></td>
          </tr>
          <tr>
            <th>Total Block Time</th><td><strong>${formatMinutesHHMM(m.blockMins)}</strong> (${m.blockMins ?? '--'} mins)${m.blockRollover ? ' [+1d 00:00Z]' : ''}${rec.plannedBlockTime ? ` &bull; OFP ${escapeHtml(rec.plannedBlockTime)}` : ''}</td>
            <th>Total Flight Time</th><td><strong>${formatMinutesHHMM(m.flightMins)}</strong> (${m.flightMins ?? '--'} mins)${m.flightRollover ? ' [+1d 00:00Z]' : ''}${rec.plannedFlightTime ? ` &bull; OFP ${escapeHtml(rec.plannedFlightTime)}` : ''}</td>
          </tr>
          <tr>
            <th>Taxi-Out Time</th><td>${m.taxiOutMins !== null ? `${m.taxiOutMins} mins` : '--'}</td>
            <th>Taxi-In Time</th><td>${m.taxiInMins !== null ? `${m.taxiInMins} mins` : '--'}</td>
          </tr>
        </table>
      </div>

      <div class="print-section">
        <div class="print-section-title">3. Schedule Punctuality &amp; Delay Record</div>
        <table class="print-table">
          <tr>
            <th>Departure Punctuality</th><td colspan="3">${escapeHtml(depDelayDesc)}</td>
          </tr>
          <tr>
            <th>Arrival Punctuality</th><td colspan="3">${escapeHtml(arrDelayDesc)}</td>
          </tr>
        </table>
      </div>

      <div class="print-section">
        <div class="print-section-title">4. Fuel Summary &amp; Burn Reconciliation (${escapeHtml(unit)})</div>
        <table class="print-table">
          <tr>
            <th>Off-Chocks (Block Fuel)</th><td><strong>${formatNumber(parseFuelValue(rec.fuelOffChocks))} ${escapeHtml(unit)}</strong></td>
            <th>OFP Planned Block Fuel</th><td>${rec.plannedBlockFuel ? `${formatNumber(parseFuelValue(rec.plannedBlockFuel))} ${escapeHtml(unit)}` : 'N/A'}</td>
          </tr>
          <tr>
            <th>Takeoff Fuel</th><td><strong>${formatNumber(parseFuelValue(rec.fuelTakeoff))} ${escapeHtml(unit)}</strong></td>
            <th>Calculated Taxi Fuel</th><td>${formatNumber(m.taxiFuel)} ${escapeHtml(unit)}</td>
          </tr>
          <tr>
            <th>Landing Fuel</th><td><strong>${formatNumber(parseFuelValue(rec.fuelLanding))} ${escapeHtml(unit)}</strong></td>
            <th>Calculated Taxi-In Fuel</th><td>${formatNumber(m.taxiInFuel)} ${escapeHtml(unit)}</td>
          </tr>
          <tr>
            <th>On-Chocks (Shutdown Fuel)</th><td><strong>${formatNumber(parseFuelValue(rec.fuelOnChocks))} ${escapeHtml(unit)}</strong></td>
            <th>OFP Planned Trip Fuel</th><td>${rec.plannedTripFuel ? `${formatNumber(parseFuelValue(rec.plannedTripFuel))} ${escapeHtml(unit)}` : 'N/A'}</td>
          </tr>
          <tr>
            <th>Flight Burn (Trip)</th><td><strong>${formatNumber(m.tripBurn)} ${escapeHtml(unit)}</strong>${m.tripVsPlan !== null ? ` (${m.tripVsPlan > 0 ? '+' : ''}${formatNumber(m.tripVsPlan)} vs OFP)` : ''}</td>
            <th>Total Block Fuel Used</th><td><strong>${formatNumber(m.blockFuelUsed)} ${escapeHtml(unit)}</strong></td>
          </tr>
        </table>
      </div>

      <div class="print-section">
        <div class="print-section-title">5. Reports &amp; Operational Remarks</div>
        ${reportFlagLines(rec).length ? `<table class="print-table">${reportFlagLines(rec)
          .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td><strong>${escapeHtml(v)}</strong></td></tr>`)
          .join('')}</table>` : ''}
        <div style="padding:8px 10px; font-size:9.5pt;">
          ${escapeHtml(rec.remarks || 'Nil operational remarks recorded.')}
        </div>
      </div>

      <div class="print-footer">
        <span>Flight Closed Timestamp: <strong>${escapeHtml(formatClosedTimestamp(rec.closedAt) || 'Not Closed')}</strong></span>
        <span>Generated Locally via FltSumm EFB</span>
      </div>
    `;
  }

  function triggerPrintFallback(rec) {
    const m = computeDerivedMetrics(rec);
    renderPrintSheet(m, rec);
    const originalTitle = document.title;
    document.title = buildPdfFilename(rec).replace(/\.pdf$/i, '');
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
      renderPrintSheet();
    }, 600);
  }

  function generateFlightLogPDF(recordToExport, _loaded) {
    if (_loaded !== true && !(window.jspdf && window.jspdf.jsPDF) && window.OFPParser && window.OFPParser.loadLib) {
      window.OFPParser.loadLib('jspdf').then(() => generateFlightLogPDF(recordToExport, true));
      return;
    }
    const rec = recordToExport || state;
    if (!rec.isClosed) {
      showToast('Close the flight first before exporting the official PDF log.');
      return;
    }

    const jspdfNS = window.jspdf;
    if (!jspdfNS || !jspdfNS.jsPDF) {
      showToast('jsPDF unavailable offline — opening Print / Save as PDF view.');
      triggerPrintFallback(rec);
      return;
    }

    const { jsPDF } = jspdfNS;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const m = computeDerivedMetrics(rec);
    const unit = (rec.fuelUnit || 'kg').toUpperCase();
    const filename = buildPdfFilename(rec);

    const pageW = 210;
    const margin = 14;
    const contentW = pageW - margin * 2;
    let y = 14;

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(margin, y, contentW, 24, 2, 2, 'F');

    doc.setTextColor(248, 250, 252);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('POST-FLIGHT OOOI & FUEL LOG', margin + 6, y + 9.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(186, 230, 253);
    doc.text(
      `FLIGHT: ${rec.flightNumber || '--'}   |   ROUTE: ${rec.depIcao || '----'} - ${rec.arrIcao || '----'}   |   DATE: ${fmtDate(rec.date) || '--'} UTC`,
      margin + 6,
      y + 17.5
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(248, 250, 252);
    doc.text(`REG: ${rec.registration || 'N/A'}`, pageW - margin - 6, y + 10, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(134, 239, 172);
    doc.text('STATUS: CLOSED', pageW - margin - 6, y + 17.5, { align: 'right' });

    y += 30;

    // Helper: Section Title Bar
    const drawSectionHeader = (title) => {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, contentW, 7, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(title.toUpperCase(), margin + 3.5, y + 4.8);
      y += 7;
    };

    // Helper: Two-Column Key-Value Row
    const drawDualRow = (k1, v1, k2, v2, boldValues = false) => {
      const rowH = 7.5;
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, rowH);
      doc.line(margin + contentW / 2, y, margin + contentW / 2, y + rowH);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(k1, margin + 3.5, y + 5);
      doc.text(k2, margin + contentW / 2 + 3.5, y + 5);

      doc.setFont('helvetica', boldValues ? 'bold' : 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(15, 23, 42);
      doc.text(String(v1), margin + contentW / 2 - 3.5, y + 5, { align: 'right' });
      doc.text(String(v2), margin + contentW - 3.5, y + 5, { align: 'right' });
      y += rowH;
    };

    // Helper: Full-Width Row
    const drawFullRow = (label, val, isAlert = false) => {
      const wrapped = doc.splitTextToSize(String(val), contentW - 52);
      const rowH = Math.max(7.5, wrapped.length * 4.6 + 3.2);
      if (isAlert) {
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(252, 211, 77);
        doc.rect(margin, y, contentW, rowH, 'FD');
      } else {
        doc.setDrawColor(226, 232, 240);
        doc.rect(margin, y, contentW, rowH);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(label, margin + 3.5, y + 5);

      doc.setFont('helvetica', isAlert ? 'bold' : 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(isAlert ? 146 : 15, isAlert ? 64 : 23, isAlert ? 14 : 42);
      doc.text(wrapped, margin + 48, y + 5);
      y += rowH;
    };

    // 1. Flight Identification
    drawSectionHeader('1. Flight Identification & Scheduled Times (UTC)');
    drawDualRow('Date (UTC)', fmtDate(rec.date) || '--', 'Flight Number', rec.flightNumber || '--', true);
    drawDualRow(
      'Route (DEP -> ARR)',
      `${rec.depIcao || '----'} -> ${rec.arrIcao || '----'}`,
      'Aircraft Registration',
      rec.registration || 'N/A',
      true
    );
    drawDualRow(
      'Scheduled Off-Chocks (STD)',
      `${rec.std || '--:--'} UTC`,
      'Scheduled On-Chocks (STA)',
      `${rec.sta || '--:--'} UTC`,
      false
    );
    const pobP = pobInfo(rec);
    drawFullRow(
      'Flight Crew',
      `PIC: ${crewLine(rec.picName, rec.picStaffNo, rec.picLicence) || '--'}   |   ${rec.foRole || 'FO'}: ${crewLine(rec.foName, rec.foStaffNo, '') || '--'}${hasThirdCrew(rec) ? `   |   Other: ${thirdCrewLabel(rec)}` : ''}`,
      false
    );
    drawFullRow(
      'Cabin / POB',
      `ICC: ${crewLine(rec.iccName, rec.iccStaffNo, '') || '--'}   |   POB: ${pobP.pob !== null ? `${pobP.pob} (Crew ${pobP.crew} + Pax ${pobP.pax})` : '--'}`,
      false
    );

    y += 5;

    // 2. OOOI Times & Sector Durations
    drawSectionHeader('2. OOOI Actuals & Calculated Durations (24H UTC)');
    drawDualRow('1. Off-Chocks (OUT)', `${rec.out || '--:--'} UTC`, '2. Airborne (OFF)', `${rec.off || '--:--'} UTC`, true);
    drawDualRow('3. Landed (ON)', `${rec.on || '--:--'} UTC`, '4. On-Chocks (IN)', `${rec.in || '--:--'} UTC`, true);
    drawDualRow(
      'Block Time (IN - OUT)',
      `${formatMinutesHHMM(m.blockMins)} (${m.blockMins ?? '--'}m)${m.blockRollover ? ' +1d' : ''}${rec.plannedBlockTime ? ` / OFP ${rec.plannedBlockTime}` : ''}`,
      'Flight Time (ON - OFF)',
      `${formatMinutesHHMM(m.flightMins)} (${m.flightMins ?? '--'}m)${m.flightRollover ? ' +1d' : ''}${rec.plannedFlightTime ? ` / OFP ${rec.plannedFlightTime}` : ''}`,
      true
    );
    drawDualRow(
      'Taxi-Out Duration',
      m.taxiOutMins !== null ? `${m.taxiOutMins} mins` : '--',
      'Taxi-In Duration',
      m.taxiInMins !== null ? `${m.taxiInMins} mins` : '--',
      false
    );

    y += 5;

    // 3. Delays
    drawSectionHeader('3. Schedule Variance & Delay Reporting');
    const depText = m.isDepDelayed
      ? `DELAYED +${m.depVariance} mins | Reason: ${rec.depDelayRemarks || '--'}${rec.depDelayAddl ? ` | Remarks: ${rec.depDelayAddl}` : ''}`
      : `ON TIME / EARLY (${m.depVariance !== null ? `${m.depVariance} mins vs STD` : '--'})`;
    const arrText = m.isArrDelayed
      ? `DELAYED +${m.arrVariance} mins | Reason: ${rec.arrDelayRemarks || (m.isArrConsequential ? CONS_DELAY_TEXT : '--')}${rec.arrDelayAddl ? ` | Remarks: ${rec.arrDelayAddl}` : ''}`
      : `ON TIME / EARLY (${m.arrVariance !== null ? `${m.arrVariance} mins vs STA` : '--'})`;

    drawFullRow('Departure vs STD', depText, m.isDepDelayed);
    drawFullRow('Arrival vs STA', arrText, m.isArrDelayed);

    y += 5;

    // 4. Fuel Figures & Calculated Burns
    drawSectionHeader(`4. Fuel Recording & Burn Reconciliation (${unit})`);
    drawDualRow(
      'Off-Chocks (Block Fuel)',
      `${formatNumber(parseFuelValue(rec.fuelOffChocks))} ${unit}`,
      'OFP Planned Block Fuel',
      rec.plannedBlockFuel ? `${formatNumber(parseFuelValue(rec.plannedBlockFuel))} ${unit}` : 'N/A',
      true
    );
    drawDualRow(
      'Takeoff Fuel',
      `${formatNumber(parseFuelValue(rec.fuelTakeoff))} ${unit}`,
      'Taxi Fuel (Off-Chocks - T/O)',
      `${formatNumber(m.taxiFuel)} ${unit}`,
      true
    );
    drawDualRow(
      'Landing Fuel',
      `${formatNumber(parseFuelValue(rec.fuelLanding))} ${unit}`,
      'Taxi-In Fuel (Landing - IN)',
      `${formatNumber(m.taxiInFuel)} ${unit}`,
      true
    );
    drawDualRow(
      'On-Chocks (Shutdown Fuel)',
      `${formatNumber(parseFuelValue(rec.fuelOnChocks))} ${unit}`,
      'OFP Planned Trip Fuel',
      rec.plannedTripFuel ? `${formatNumber(parseFuelValue(rec.plannedTripFuel))} ${unit}` : 'N/A',
      true
    );
    const tripDeltaNote =
      m.tripVsPlan !== null ? ` (${m.tripVsPlan > 0 ? '+' : ''}${formatNumber(m.tripVsPlan)} vs Plan)` : '';
    drawDualRow(
      'Flight Burn / Trip (T/O - LDG)',
      `${formatNumber(m.tripBurn)} ${unit}${tripDeltaNote}`,
      'Total Block Fuel Used',
      `${formatNumber(m.blockFuelUsed)} ${unit}`,
      true
    );

    y += 5;

    // 5. Remarks & Sign-off Box
    drawSectionHeader('5. Reports, Remarks & Closure Certification');
    reportFlagLines(rec).forEach(([label, text]) => drawFullRow(label, text, true));
    drawFullRow('PIC / Ops Remarks', rec.remarks ? rec.remarks : 'Nil remarks.', false);
    drawFullRow('Flight Closed (UTC)', formatClosedTimestamp(rec.closedAt), false);

    // Signature Line at bottom of single page
    const sigY = Math.max(y + 14, 268);
    doc.setDrawColor(148, 163, 184);
    doc.line(margin, sigY, margin + 78, sigY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Commander / PIC Verification Signature', margin, sigY + 4.5);
    doc.text(
      `Generated offline-ready via FltSumm EFB  |  File: ${filename}`,
      pageW - margin,
      sigY + 4.5,
      { align: 'right' }
    );

    doc.save(filename);
    showToast(`Saved ${filename}`);
  }

  /* ========================================================================
     Theme, Clock, Network Status & Service Worker
     ======================================================================== */
  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    if (dom.btnThemeToggle) {
      const next = `Switch to ${resolved === 'dark' ? 'day' : 'night'} mode`;
      dom.btnThemeToggle.setAttribute('aria-label', next);
      dom.btnThemeToggle.title = next;
    }
    if (dom.metaThemeColor) {
      dom.metaThemeColor.setAttribute('content', resolved === 'dark' ? '#0d131c' : '#eef2f6');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, resolved);
    } catch (_) {}
  }

  function initTheme() {
    let saved = 'dark';
    try {
      saved = localStorage.getItem(STORAGE_KEYS.THEME) || 'dark';
    } catch (_) {}
    applyTheme(saved);
  }

  const flipClockPrevDigits = ['', '', '', '', '', ''];
  const flipClockTimers = [null, null, null, null, null, null];

  function updateFlipClock(dateObj) {
    if (!dom.liveTime) return;
    const hh = String(dateObj.getUTCHours()).padStart(2, '0');
    const mm = String(dateObj.getUTCMinutes()).padStart(2, '0');
    const ss = String(dateObj.getUTCSeconds()).padStart(2, '0');
    const digits = `${hh}${mm}${ss}`.split('');

    const els = dom.liveTime.querySelectorAll('.flip-digit');
    if (els.length !== 6) {
      dom.liveTime.textContent = `${hh}:${mm}:${ss} Z`;
      return;
    }

    // Instant update (no flip animation / seam): steadier on iPad Safari
    digits.forEach((nextVal, idx) => {
      if (flipClockPrevDigits[idx] === nextVal) return;
      const tile = els[idx];
      tile.querySelectorAll('span > span').forEach((sp) => {
        sp.textContent = nextVal;
      });
      flipClockPrevDigits[idx] = nextVal;
    });
  }

  function updateClockAndNetwork() {
    const now = new Date();
    updateFlipClock(now);
    if (dom.liveDate) dom.liveDate.textContent = formatUTCDateReadable(now);
    updatePATMinus(now);
    updateMilestoneTimers(now);

    const online = navigator.onLine;
    if (dom.netBadge && dom.netText) {
      dom.netBadge.classList.toggle('is-offline', !online);
      dom.netText.textContent = online ? 'Online / Cached' : 'Offline Ready';
    }
  }

  /** App shell files re-downloaded (bypassing the HTTP cache) when the cache is cleared. */
  const APP_SHELL_FILES = ['./', './index.html', './styles.css', './airports.js', './parser.js', './crew_report.js', './announcements.js', './ftl.js', './roster.js', './sync.js', './app.js', './manifest.json', './icon.svg', './sw.js'];

  /** Caches owned by this app (the origin can be shared with other GitHub Pages projects). */
  const isAppCacheName = (k) => k.startsWith('fltsumm');
  /** Tesseract.js stores its OCR language file in this IndexedDB database. */
  const OCR_DB_NAME = 'keyval-store';
  /** Extended offline storage limit (20 MB via IndexedDB + localStorage mirror). */
  const LOCAL_STORAGE_LIMIT_BYTES = STORAGE_LIMIT_BYTES;
  const CACHE_CLEARED_KEY = 'fltsumm_cache_cleared_bytes';

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /** Bytes of flight data in localStorage (UTF-16: 2 bytes per character). */
  function measureLocalData() {
    let chars = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('fltsumm')) continue;
        chars += k.length + (localStorage.getItem(k) || '').length;
      }
    } catch (err) {
      return null;
    }
    return chars * 2;
  }

  async function measureAppCache() {
    if (!('caches' in window)) return null;
    let total = 0;
    const keys = (await caches.keys()).filter(isAppCacheName);
    for (const key of keys) {
      const cache = await caches.open(key);
      const reqs = await cache.keys();
      for (const req of reqs) {
        const res = await cache.match(req);
        if (!res) continue;
        const len = Number(res.headers.get('content-length'));
        total += len > 0 ? len : (await res.clone().blob()).size;
      }
    }
    return total;
  }

  function ocrDbExists() {
    if (!('indexedDB' in window)) return Promise.resolve(false);
    if (typeof indexedDB.databases !== 'function') return Promise.resolve(true);
    return indexedDB.databases().then((list) => list.some((d) => d.name === OCR_DB_NAME)).catch(() => false);
  }

  /** Size of the OCR language data; opens the database only if it already exists (never creates it). */
  async function measureOcrData() {
    if (!(await ocrDbExists())) return 0;
    return new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.open(OCR_DB_NAME);
      } catch (err) {
        resolve(0);
        return;
      }
      let created = false;
      req.onupgradeneeded = () => { created = true; };
      req.onerror = () => resolve(0);
      req.onsuccess = () => {
        const db = req.result;
        const done = (n) => {
          db.close();
          if (created) indexedDB.deleteDatabase(OCR_DB_NAME);
          resolve(n);
        };
        if (!db.objectStoreNames.length) return done(0);
        let bytes = 0;
        try {
          const tx = db.transaction(Array.from(db.objectStoreNames), 'readonly');
          Array.from(db.objectStoreNames).forEach((name) => {
            const cur = tx.objectStore(name).openCursor();
            cur.onsuccess = () => {
              const c = cur.result;
              if (!c) return;
              const v = c.value;
              if (v && typeof v.byteLength === 'number') bytes += v.byteLength;
              else if (v && typeof v.size === 'number') bytes += v.size;
              else if (typeof v === 'string') bytes += v.length * 2;
              c.continue();
            };
          });
          tx.oncomplete = () => done(bytes);
          tx.onerror = () => done(bytes);
        } catch (err) {
          done(0);
        }
      };
    });
  }

  let storageRenderSeq = 0;
  async function renderStorageUsage() {
    if (!dom.storageTotal) return;
    const seq = ++storageRenderSeq;
    const localLs = measureLocalData();
    let idbBytes = 0;
    try {
      idbBytes = await idbEstimateBytes();
    } catch (_) {
      idbBytes = 0;
    }
    const local = localLs === null && idbBytes === 0 ? null : Math.max(localLs || 0, idbBytes);
    let app = null;
    let ocr = 0;
    try {
      app = await measureAppCache();
    } catch (err) {
      app = null;
    }
    try {
      ocr = await measureOcrData();
    } catch (err) {
      ocr = 0;
    }
    if (seq !== storageRenderSeq) return;
    dom.storageApp.textContent = app === null ? 'Not available here' : `${formatBytes(app)} / 20 MB`;
    dom.storageOcrRow.hidden = !ocr;
    dom.storageOcr.textContent = formatBytes(ocr);
    dom.storageData.textContent = local === null ? 'Unavailable' : `${formatBytes(local)} / 20 MB`;
    const pct = local === null ? 0 : Math.min(100, (local / LOCAL_STORAGE_LIMIT_BYTES) * 100);
    storagePct = local === null ? null : pct;
    refreshAlerts();
    dom.storageDataMeter.style.width = `${pct.toFixed(1)}%`;
    dom.storageDataMeter.classList.toggle('is-caution', pct >= 60 && pct < 85);
    dom.storageDataMeter.classList.toggle('is-warning', pct >= 85);
    dom.storageDataHint.textContent =
      pct >= 85
        ? `Flight data is ${Math.round(pct)}% of the 20 MB limit. Delete old History entries soon to free space.`
        : `Flight data is ${pct < 1 ? '<1' : Math.round(pct)}% of the 20 MB limit (extended offline storage).`;
    dom.storageTotal.textContent = formatBytes((app || 0) + ocr + (local || 0));
  }

  async function renderCacheInfo() {
    renderStorageUsage();
    if (!dom.cacheVersion) return;
    if (!('caches' in window) || !('serviceWorker' in navigator) || window.location.protocol === 'file:') {
      dom.cacheVersion.textContent = 'Offline cache not available here (open the app from its web address)';
      dom.btnClearCache.disabled = true;
      return;
    }
    try {
      const keys = (await caches.keys()).filter(isAppCacheName);
      const reg = await navigator.serviceWorker.getRegistration();
      const sw = reg && reg.active ? 'offline mode active' : 'offline mode not installed yet';
      dom.cacheVersion.textContent = `${keys.length ? keys.join(', ') : 'No cached copy'} \u2022 ${sw}`;
    } catch (err) {
      dom.cacheVersion.textContent = 'Cache status unavailable';
    }
  }

  /** After a cache clear + reload: report what was freed once the fresh offline copy is in. */
  function reportCacheClearResult() {
    let before = null;
    try {
      before = sessionStorage.getItem(CACHE_CLEARED_KEY);
      if (before !== null) sessionStorage.removeItem(CACHE_CLEARED_KEY);
    } catch (err) {
      before = null;
    }
    if (before === null) return;
    showToast(`Cache cleared (${formatBytes(Number(before))}). Latest version loaded; a fresh offline copy is being saved.`);
    if (activeTab === 'settings') setTimeout(renderStorageUsage, 2500);
  }

  const CLEAR_CACHE_HOLD_MS = 2000;
  const CLEAR_CACHE_DEFAULT_LABEL = 'Hold 2s to clear cache & reload';

  async function clearAppCache() {
    const offline = !navigator.onLine;
    if (offline) {
      const choice = await askChoice({
        title: 'You Are Currently OFFLINE',
        message:
          'Clearing the app cache while offline will delete the stored copy of FltSumm.\n\n' +
          'The app will NOT be able to reload until you are back online.\n\n' +
          'Are you sure you want to clear the cache?',
        buttons: [
          { label: 'Cancel (Keep Offline Copy)', value: 'cancel', primary: true },
          { label: 'Clear Anyway (Offline)', value: 'clear', danger: true }
        ]
      });
      if (choice !== 'clear') return;
    }
    saveActiveFlight({ immediate: true });
    dom.btnClearCache.disabled = true;
    if (dom.clearCacheLabel) dom.clearCacheLabel.textContent = 'Clearing\u2026';
    else dom.btnClearCache.textContent = 'Clearing\u2026';
    let freed = 0;
    try {
      freed += (await measureAppCache()) || 0;
      freed += (await measureOcrData()) || 0;
    } catch (err) {
      /* size is informational only */
    }
    try {
      const keys = (await caches.keys()).filter(isAppCacheName);
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (err) {
      console.warn('Cache clear failed:', err);
    }
    try {
      if ('indexedDB' in window) {
        await new Promise((resolve) => {
          const del = indexedDB.deleteDatabase(OCR_DB_NAME);
          del.onsuccess = del.onerror = del.onblocked = () => resolve();
        });
      }
    } catch (err) {
      console.warn('OCR data clear failed:', err);
    }
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    } catch (err) {
      console.warn('Service worker unregister failed:', err);
    }
    try {
      sessionStorage.setItem(CACHE_CLEARED_KEY, String(freed));
    } catch (err) {
      /* toast only */
    }
    if (!offline) {
      // Refresh the browser's own HTTP cache too, so the reload gets the newest files
      await Promise.allSettled(APP_SHELL_FILES.map((u) => fetch(u, { cache: 'reload' })));
    }
    window.location.reload();
  }

  function bindClearCacheHold() {
    const btn = dom.btnClearCache;
    if (!btn) return;
    let holdStart = 0;
    let rafId = null;
    let completed = false;
    let activePointerId = null;

    const resetHold = ({ showHint = false } = {}) => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      const wasHolding = holdStart > 0 && !completed;
      holdStart = 0;
      activePointerId = null;
      btn.classList.remove('is-holding');
      if (dom.clearCacheFill) dom.clearCacheFill.style.width = '0%';
      if (!btn.disabled && dom.clearCacheLabel) {
        dom.clearCacheLabel.textContent = CLEAR_CACHE_DEFAULT_LABEL;
      }
      if (showHint && wasHolding) {
        showToast('Press and hold for 2 seconds to clear cache & reload.');
      }
    };

    const tick = () => {
      if (!holdStart || completed) return;
      const elapsed = performance.now() - holdStart;
      const pct = Math.min(100, (elapsed / CLEAR_CACHE_HOLD_MS) * 100);
      if (dom.clearCacheFill) dom.clearCacheFill.style.width = `${pct.toFixed(1)}%`;
      const remSec = Math.max(0, (CLEAR_CACHE_HOLD_MS - elapsed) / 1000);
      if (dom.clearCacheLabel) {
        dom.clearCacheLabel.textContent = remSec > 0 ? `Keep holding\u2026 ${remSec.toFixed(1)}s` : 'Clearing\u2026';
      }
      if (elapsed >= CLEAR_CACHE_HOLD_MS) {
        completed = true;
        rafId = null;
        holdStart = 0;
        activePointerId = null;
        btn.classList.remove('is-holding');
        clearAppCache().finally(() => {
          completed = false;
          if (!btn.disabled) resetHold({ showHint: false });
        });
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const startHold = (e) => {
      if (btn.disabled || holdStart || completed) return;
      if (e.type === 'pointerdown' && e.button !== 0 && e.pointerType === 'mouse') return;
      holdStart = performance.now();
      btn.classList.add('is-holding');
      if (e.pointerId !== undefined) {
        activePointerId = e.pointerId;
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (_) {
          /* ignore */
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    btn.addEventListener('pointerdown', startHold);
    btn.addEventListener('pointerup', () => resetHold({ showHint: true }));
    btn.addEventListener('pointercancel', () => resetHold({ showHint: false }));
    btn.addEventListener('pointerleave', (e) => {
      if (activePointerId !== null && e.pointerType === 'mouse') resetHold({ showHint: false });
    });
    btn.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        startHold(e);
      }
    });
    btn.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') resetHold({ showHint: true });
    });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * iPad rotation: if Safari is left zoomed in (e.g. after focusing a field), snap back to
   * 1:1 by briefly pinning maximum-scale, then release it so pinch-zoom still works.
   */
  function bindRotationScaleReset() {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const base = meta.getAttribute('content');
    let timer = null;
    const reset = () => {
      if (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        document.activeElement.blur();
      }
      meta.setAttribute('content', `${base}, maximum-scale=1.0`);
      clearTimeout(timer);
      timer = setTimeout(() => meta.setAttribute('content', base), 400);
    };
    if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
      window.screen.orientation.addEventListener('change', reset);
    } else {
      window.addEventListener('orientationchange', reset);
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      // When an updated service worker takes over, reload once so HTML, CSS and JS
      // all come from the same version (inputs are already saved per keystroke).
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        saveActiveFlight({ immediate: true });
        window.location.reload();
      });
      window.addEventListener('load', () => {
        navigator.serviceWorker.ready.then(() => renderCacheInfo()).catch(() => {});
        navigator.serviceWorker.register('./sw.js').then((reg) => {
          // The app opens from its offline copy instantly; look for a newer release in the
          // background whenever it comes back to the foreground (iPad apps stay resident for days).
          let lastCheck = Date.now();
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !navigator.onLine) return;
            if (Date.now() - lastCheck < 60000) return;
            lastCheck = Date.now();
            reg.update().catch(() => {});
          });
        }).catch((err) => {
          console.warn('Service worker registration skipped:', err);
        });
      });
    }
  }

  function showToast(msg) {
    if (!dom.toast) return;
    dom.toast.textContent = msg;
    dom.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
    }, 3200);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ========================================================================
     Duty Day Multi-Sector Manager, B737 Cabin Crew Positions & ICC Day Report
     ======================================================================== */
  function buildFlightStateFromCrewSector(sec) {
    const base = createBlankFlightState();
    base.date = sec.date || getTodayUTC();
    base.flightNumber = sec.flightNumber || '';
    base.registration = sec.registration || '';
    base.depIata = sec.depIata || '';
    base.arrIata = sec.arrIata || '';
    base.depIcao = sec.depIcao || '';
    base.arrIcao = sec.arrIcao || '';
    base.stdLocal = sec.stdLocal || '';
    base.staLocal = sec.staLocal || '';
    base.picName = sec.picName || '';
    base.picStaffNo = sec.picStaffNo || '';
    base.foName = sec.foName || '';
    base.foStaffNo = sec.foStaffNo || '';
    base.iccName = sec.iccName || '';
    base.ownerDuty = sec.ownerDuty || '';
    base.stdNextDay = Boolean(sec.stdNextDay);
    base.staNextDay = Boolean(sec.staNextDay);
    if (sec.thirdCrewName) {
      base.thirdCrewName = sec.thirdCrewName;
      base.thirdCrewStaffNo = sec.thirdCrewStaffNo || '';
      base.thirdCrewRank = sec.thirdCrewRank || 'OBS';
      base.thirdCrewShown = true;
    }
    base.iccStaffNo = sec.iccStaffNo || '';
    base.crewCount = sec.crewCount || '';
    base.cabinCrew = Array.isArray(sec.cabinCrew) ? sec.cabinCrew.map((c) => Object.assign({}, c)) : [];
    base.cabinPositions = Object.assign(
      { P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' },
      sec.cabinPositions || {}
    );
    base.cabinPositionsReassign = [];
    base.deckCrew = Array.isArray(sec.deckCrew) ? sec.deckCrew.map((c) => Object.assign({}, c)) : [];
    base.ofpAttached = false;
    return base;
  }

  /* ---- Roster -> Duty Day (ROST 0A / 0D "Load") and Crew Trip Report confirmation ---- */
  const canonFltNo = (f) => String(f || '').replace(/\s+/g, '').toUpperCase().replace(/^MAS(?=\d)/, 'MH');
  const isoDayDiff = (a, b) => (/^\d{4}-\d{2}-\d{2}$/.test(a || '') && /^\d{4}-\d{2}-\d{2}$/.test(b || '') ? Math.abs(Date.parse(a) - Date.parse(b)) / 86400000 : 99);
  const sectorHasEntries = (sec) => Boolean(sec && (sec.isClosed || sec.out || sec.off || sec.on || sec.in || sec.fuelOffChocks || sec.fuelOnChocks || sec.ofpAttached));

  /** FO / ICC from crew already attached to the roster (an earlier Crew Trip Report). */
  function fillCrewRolesFromLists(st) {
    const fo = (st.deckCrew || []).find((c) => /^(FO|SFO)$/i.test(c.rank || ''));
    if (fo && !st.foName) {
      st.foName = fo.name || '';
      st.foStaffNo = fo.id || '';
    }
    const icc = (st.cabinCrew || []).find((c) => c.isIcc);
    if (icc && !st.iccName) {
      st.iccName = icc.name || '';
      st.iccStaffNo = icc.id || '';
    }
    if (!st.crewCount && (st.cabinCrew || []).length) st.crewCount = String(st.cabinCrew.length);
  }

  function rosterSectorState(s, day, idx) {
    const CR = window.CrewReportParser;
    const st = buildFlightStateFromCrewSector(
      Object.assign({}, s, {
        depIcao: CR ? CR.resolveIcaoFromIata(s.depIata) || '' : '',
        arrIcao: CR ? CR.resolveIcaoFromIata(s.arrIata) || '' : ''
      })
    );
    st.std = s.std || '';
    st.sta = s.sta || '';
    st.depTzOffsetMins = Number.isFinite(s.depTzOffsetMins) ? s.depTzOffsetMins : null;
    st.arrTzOffsetMins = Number.isFinite(s.arrTzOffsetMins) ? s.arrTzOffsetMins : null;
    st.rosterKey = s.rosterKey || '';
    st.dutyGroupId = day.dutyGroupId;
    st.dutyLabel = day.dutyLabel;
    st.dutySource = 'roster';
    fillCrewRolesFromLists(st);
    return st;
  }

  /** Load a rostered pairing (all its days) into the Duty Day strip. */
  async function loadRosterDuty(payload) {
    if (!payload || !Array.isArray(payload.days) || !payload.days.length) return;
    syncStateIntoDutyDay();
    const oldSecs = dutyDay ? dutyDay.days.reduce((a, d) => a.concat(d.sectors || []), []) : [];
    const sameDuty = dutyDay && dutyDay.days.some((d) => d.rosterDutyId && payload.days.some((p) => p.rosterDutyId === d.rosterDutyId));
    const started = oldSecs.filter((s) => sectorHasEntries(s) && !s.isClosed);
    if (dutyDay) {
      const msg = sameDuty
        ? 'This duty is already in the app. Reload it from the roster?\n\nSectors you have started (times, fuel, OFP) keep their entries.'
        : `Replace the current Duty Day (${fmtDate(dutyDay.days[0] && dutyDay.days[0].date) || 'open'}) with the rostered duty?` +
          (started.length ? `\n\n${started.length} open sector${started.length > 1 ? 's have' : ' has'} entries that are not closed: they will be removed from the Duty Day.` : '\n\nClosed flights stay in History.');
      const choice = await askChoice({
        title: sameDuty ? 'Reload Duty?' : 'Replace Duty Day?',
        message: msg,
        buttons: [
          { label: sameDuty ? 'Reload' : 'Replace', value: 'go', primary: true, danger: !sameDuty && started.length > 0 },
          { label: 'Cancel', value: 'cancel' }
        ]
      });
      if (choice !== 'go') return;
      backupDuty(sameDuty ? 'Roster duty reloaded' : 'Replaced by roster duty');
    }
    const n = payload.days.length;
    dutyDay = {
      pairing: '',
      pilotName: payload.pilotName || '',
      pilotStaffNo: payload.pilotStaffNo || '',
      pilotRank: payload.pilotRank || '',
      fleet: payload.fleet || 'B737',
      base: payload.base || '',
      activeDayIndex: payload.activeDayIndex || 0,
      activeSectorIndex: 0,
      dutySource: 'roster',
      rosterLoadedAt: new Date().toISOString(),
      days: payload.days.map((d, idx) => {
        const day = {
          date: d.date,
          reportLocal: d.reportLocal || '',
          debriefLocal: d.debriefLocal || '',
          dutyHours: d.dutyHours || '',
          hotel: '',
          rosterDutyId: d.rosterDutyId,
          dutyGroupId: `duty_rs_${(d.date || '').replace(/-/g, '')}_${canonFltNo(d.sectors[0] && d.sectors[0].flightNumber)}`,
          dutyLabel: `Day ${idx + 1}${d.date ? ` \u2022 ${fmtDate(d.date)}` : ''} \u2022 Roster`,
          dutySource: 'roster',
          sectors: []
        };
        day.sectors = d.sectors.map((s, si) => {
          // Reload of the same duty: a started sector keeps everything entered
          const old = sameDuty
            ? oldSecs.find((o) => sectorHasEntries(o) && canonFltNo(o.flightNumber) === canonFltNo(s.flightNumber) && (o.depIata || '') === s.depIata)
            : null;
          return old ? Object.assign({}, old) : rosterSectorState(s, day, si);
        });
        return day;
      })
    };
    const day = dutyDay.days[dutyDay.activeDayIndex] || dutyDay.days[0];
    const firstOpen = Math.max(0, day.sectors.findIndex((s) => !s.isClosed));
    dutyDay.activeSectorIndex = firstOpen;
    state = Object.assign(createBlankFlightState(), day.sectors[firstOpen]);
    summaryMode = 'sector';
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight({ immediate: true });
    renderCabinPositions();
    updateSummaryModeUI();
    const withCrew = dutyDay.days.reduce((k, d) => k + d.sectors.filter((s) => s.foName || (s.cabinCrew || []).length).length, 0);
    const allSecs = dutyDay.days.reduce((k, d) => k + d.sectors.length, 0);
    switchTab('ofp');
    dom.ofpFeedback.hidden = false;
    dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
    dom.ofpFeedback.innerHTML =
      `<strong>Duty loaded from the roster — ${n} day${n > 1 ? 's' : ''}, ${allSecs} sector${allSecs > 1 ? 's' : ''}:</strong> ` +
      escapeHtml(dutyDay.days.map((d, i) => `Day ${i + 1} ${fmtDate(d.date)}: ${d.sectors.map((s) => s.flightNumber).join(' ')}`).join(' \u2022 ')) +
      `.<br>STD/STA (UTC and LT) and report time from the roster${withCrew ? `; crew on ${withCrew} sector${withCrew > 1 ? 's' : ''} from a Crew Trip Report already uploaded` : ''}.` +
      '<br><strong>Not confirmed yet:</strong> upload the Crew Trip Report here — it confirms the duty and adds the crew. Then each OFP for fuel.';
    showToast(`Roster duty loaded: ${n} day${n > 1 ? 's' : ''}, ${allSecs} sectors`);
    if (window.RosterApp) window.RosterApp.refresh();
  }

  function crewReportOverlapsDuty(parsed) {
    if (!dutyDay) return false;
    return parsed.days.some((pd) =>
      (pd.sectors || []).some((ps) =>
        dutyDay.days.some((dd) => isoDayDiff(dd.date, ps.date || pd.date) <= 1 && dd.sectors.some((ds) => canonFltNo(ds.flightNumber) === canonFltNo(ps.flightNumber) && (ds.depIata || '') === ps.depIata))
      )
    );
  }

  /** Crew Trip Report onto a roster-loaded duty: crew added, report/STD changes listed, nothing entered is lost. */
  function mergeCrewReportIntoRosterDuty(parsed) {
    syncStateIntoDutyDay();
    const changes = [];
    let matched = 0;
    let crewSecs = 0;
    const CREW_FIELDS = ['picName', 'picStaffNo', 'foName', 'foStaffNo', 'iccName', 'iccStaffNo', 'thirdCrewName', 'thirdCrewStaffNo', 'thirdCrewRank', 'thirdCrewShown', 'crewCount', 'ownerDuty'];
    const usedDays = new Set();
    parsed.days.forEach((pd) => {
      const findSec = (dd, ps) => dd.sectors.findIndex((ds) => canonFltNo(ds.flightNumber) === canonFltNo(ps.flightNumber) && (ds.depIata || '') === ps.depIata);
      let dd = dutyDay.days.find((d) => !usedDays.has(d) && d.date === pd.date);
      if (!dd) dd = dutyDay.days.find((d) => !usedDays.has(d) && isoDayDiff(d.date, pd.date) <= 1 && (pd.sectors || []).some((ps) => findSec(d, ps) >= 0));
      if (!dd) {
        // Day on the crew report that the roster pairing did not have
        const idx = dutyDay.days.length;
        const gid = `duty_cr_${(parsed.pairing || '').replace(/[^A-Za-z0-9_-]/g, '') || 'x'}_d${idx + 1}_${pd.date || ''}`;
        const label = `Day ${idx + 1}${pd.date ? ` \u2022 ${fmtDate(pd.date)}` : ''}`;
        dutyDay.days.push({
          date: pd.date || '',
          reportLocal: pd.reportLocal || '',
          debriefLocal: pd.debriefLocal || '',
          dutyHours: pd.dutyHours || '',
          hotel: pd.hotel || '',
          dutyGroupId: gid,
          dutyLabel: label,
          dutySource: 'crew_report',
          sectors: pd.sectors.map((ps) => Object.assign(buildFlightStateFromCrewSector(ps), { dutyGroupId: gid, dutyLabel: label, dutySource: 'crew_report' }))
        });
        changes.push(`Day ${fmtDate(pd.date)} added (${pd.sectors.map((s) => s.flightNumber).join(' ')}) — not in the rostered pairing`);
        usedDays.add(dutyDay.days[dutyDay.days.length - 1]);
        return;
      }
      usedDays.add(dd);
      if (isValidHHMM(pd.reportLocal) && pd.reportLocal !== dd.reportLocal) {
        if (dd.reportLocal) changes.push(`${fmtDate(dd.date)} report ${dd.reportLocal} \u2192 ${pd.reportLocal} LT`);
        dd.reportLocal = pd.reportLocal;
      }
      if (pd.debriefLocal) dd.debriefLocal = pd.debriefLocal;
      if (pd.dutyHours) dd.dutyHours = pd.dutyHours;
      if (pd.hotel) dd.hotel = pd.hotel;
      dd.dutySource = 'crew_report';
      const seen = new Set();
      (pd.sectors || []).forEach((ps) => {
        const i = findSec(dd, ps);
        if (i < 0) {
          const ns = Object.assign(buildFlightStateFromCrewSector(ps), { dutyGroupId: dd.dutyGroupId, dutyLabel: dd.dutyLabel, dutySource: 'crew_report' });
          dd.sectors.push(ns);
          seen.add(ns);
          changes.push(`${ps.flightNumber} ${ps.depIata}\u2192${ps.arrIata} added — not on the roster`);
          return;
        }
        const ds = dd.sectors[i];
        seen.add(ds);
        matched++;
        if (ds.isClosed) return;
        const fromCr = buildFlightStateFromCrewSector(ps);
        CREW_FIELDS.forEach((k) => {
          if (fromCr[k] !== undefined && fromCr[k] !== '' && fromCr[k] !== false) ds[k] = fromCr[k];
        });
        if ((fromCr.cabinCrew || []).length) ds.cabinCrew = fromCr.cabinCrew;
        if ((fromCr.deckCrew || []).length) ds.deckCrew = fromCr.deckCrew;
        const posEmpty = !ds.cabinPositions || Object.values(ds.cabinPositions).every((v) => !v);
        if (posEmpty) ds.cabinPositions = fromCr.cabinPositions;
        if (fromCr.registration && !ds.registration) ds.registration = fromCr.registration;
        if (fromCr.foName || (fromCr.cabinCrew || []).length) crewSecs++;
        // STD / STA: crew report (LT) is newer than the roster; UTC follows unless an OFP already set it
        [['stdLocal', 'std', 'depTzOffsetMins', 'stdNextDay', 'STD'], ['staLocal', 'sta', 'arrTzOffsetMins', 'staNextDay', 'STA']].forEach(([lk, uk, ok, nk, lbl]) => {
          if (!isValidHHMM(fromCr[lk]) || fromCr[lk] === ds[lk]) return;
          if (ds[lk]) changes.push(`${ds.flightNumber} ${lbl} ${ds[lk]} \u2192 ${fromCr[lk]} LT`);
          ds[lk] = fromCr[lk];
          ds[nk] = fromCr[nk];
          if (!ds.ofpAttached && Number.isFinite(ds[ok])) ds[uk] = minutesToHHMMWrap(hhmmToMinutes(fromCr[lk]) - ds[ok]);
        });
        ds.dutySource = 'crew_report';
      });
      dd.sectors.forEach((ds) => {
        if (!seen.has(ds) && !ds.isClosed) changes.push(`${ds.flightNumber} ${ds.depIata || ''}\u2192${ds.arrIata || ''} is on the roster but not on the crew report — delete it with \u00D7 if it is cancelled`);
      });
    });
    dutyDay.pairing = parsed.pairing || dutyDay.pairing || '';
    dutyDay.pilotName = parsed.pilotName || dutyDay.pilotName;
    dutyDay.pilotStaffNo = parsed.pilotStaffNo || dutyDay.pilotStaffNo;
    dutyDay.pilotRank = parsed.pilotRank || dutyDay.pilotRank;
    if (parsed.fleet) dutyDay.fleet = parsed.fleet;
    if (parsed.base) dutyDay.base = parsed.base;
    dutyDay.dutySource = 'crew_report';
    dutyDay.confirmedAt = new Date().toISOString();
    const day = dutyDay.days[dutyDay.activeDayIndex] || dutyDay.days[0];
    if (dutyDay.activeSectorIndex >= day.sectors.length) dutyDay.activeSectorIndex = 0;
    state = Object.assign(createBlankFlightState(), day.sectors[dutyDay.activeSectorIndex]);
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight({ immediate: true });
    renderCabinPositions();
    dom.ofpFeedback.hidden = false;
    dom.ofpFeedback.className = `ofp-parse-feedback ${changes.length ? 'is-partial' : 'is-ok'}`;
    dom.ofpFeedback.innerHTML =
      `<strong>Crew Trip Report confirmed the roster duty:</strong> ${matched} sector${matched === 1 ? '' : 's'} matched, crew added on ${crewSecs}. Times, fuel and OFPs already entered are kept.` +
      (changes.length ? `<br><strong>Changes vs roster (${changes.length}):</strong><br>${changes.map((c) => escapeHtml(c)).join('<br>')}` : '<br>No changes vs the roster.');
    showToast(`Duty confirmed by Crew Trip Report${changes.length ? ` \u2022 ${changes.length} change${changes.length > 1 ? 's' : ''}` : ''}`);
    if (window.RosterApp) window.RosterApp.refresh();
    runCrewLoadPrompts();
  }

  function handleCrewTripReportParsed(rawText) {
    if (!window.CrewReportParser) return;
    const parsed = window.CrewReportParser.parseCrewTripReport(rawText);
    if (!parsed || !parsed.days || parsed.days.length === 0) {
      dom.ofpFeedback.hidden = false;
      dom.ofpFeedback.className = 'ofp-parse-feedback is-partial';
      dom.ofpFeedback.textContent = 'Detected a Crew Trip Report, but no flight sectors could be parsed. Check the text format.';
      return;
    }
    // Crew names onto the roster duties (ROST 0D / 0F); only parsed names / ranks / staff numbers are kept
    if (window.RosterEngine) {
      try {
        if (window.RosterEngine.attachCrewReport(parsed) && window.RosterApp) window.RosterApp.refresh();
      } catch (err) {
        console.warn('Roster crew attach failed:', err);
      }
    }

    // A duty loaded from the roster: the crew report confirms it (crew added, times checked, entries kept)
    if (dutyDay && dutyDay.dutySource === 'roster' && crewReportOverlapsDuty(parsed)) {
      mergeCrewReportIntoRosterDuty(parsed);
      return;
    }

    if (parsed.days.length > 1) {
      pendingCrewReport = parsed;
      openCrewDayPicker(parsed);
    } else {
      applyCrewReportToDutyDay(parsed, 0);
    }
  }

  function openCrewDayPicker(parsed) {
    if (!dom.crewDayModal || !dom.crewDayOptions) {
      applyCrewReportToDutyDay(parsed, 0);
      return;
    }
    const pilotStr = parsed.pilotName ? `${parsed.pilotName}` : 'Crew Trip Report';
    const pairingStr = parsed.pairing ? ` (${parsed.pairing})` : '';
    dom.crewDayMsg.textContent = `${pilotStr}${pairingStr} — ${parsed.days.length} duty days found. Choose which duty day to start with (you can switch days anytime from the top strip):`;

    dom.crewDayOptions.innerHTML = '';
    parsed.days.forEach((d, idx) => {
      const flts = d.sectors.map((s) => `${s.flightNumber} ${s.depIata}\u2192${s.arrIata}`).join(' \u2022 ');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-lg choice-day-option ${idx === 0 ? 'btn-primary' : ''}`;
      const doneN = d.sectors.filter((x) => historyRecords.some((r) => r.date === d.date && canonFltNo(r.flightNumber) === canonFltNo(x.flight || x.flightNumber))).length;
      const doneTag = doneN ? ` \u2022 ${doneN === d.sectors.length ? 'closed' : `${doneN}/${d.sectors.length} closed`} in History` : '';
      btn.innerHTML = `<strong class="choice-day-title">Day ${idx + 1}: ${escapeHtml(fmtDate(d.date) || 'Duty Day')} (${d.sectors.length} sectors${doneTag})</strong><small class="choice-day-route">${escapeHtml(flts)}</small>`;
      btn.addEventListener('click', () => {
        closeCrewDayPicker();
        applyCrewReportToDutyDay(parsed, idx);
      });
      dom.crewDayOptions.appendChild(btn);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-lg choice-day-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', closeCrewDayPicker);
    dom.crewDayOptions.appendChild(cancelBtn);

    dom.crewDayModal.hidden = false;
  }

  function closeCrewDayPicker() {
    if (dom.crewDayModal) dom.crewDayModal.hidden = true;
    pendingCrewReport = null;
  }

  async function applyCrewReportToDutyDay(parsed, dayIndex) {
    const safeDayIdx = Math.max(0, Math.min(dayIndex || 0, parsed.days.length - 1));
    // Protect the open duty: same trip re-uploaded keeps its entries; a different one asks first. Both are backed up.
    syncStateIntoDutyDay();
    const prevDuty = dutyDay;
    const sameTrip = !!(prevDuty && parsed.pairing && prevDuty.pairing === parsed.pairing);
    if (prevDuty) {
      if (sameTrip) backupDuty('Crew Trip Report re-loaded');
      else if (!(await confirmReplaceDuty('Loading this Crew Trip Report', 'Replaced by a new Crew Trip Report'))) return;
    } else if (state && !state.isClosed && hasEntries(state)) {
      backupDuty('Replaced by a new Crew Trip Report');
    }
    const prevSectors = prevDuty
      ? prevDuty.days.reduce((a, d) => a.concat((d.sectors || []).map((x) => ({ gid: d.dutyGroupId, sec: x }))), [])
      : [];
    dutyDay = {
      pairing: parsed.pairing || '',
      pilotName: parsed.pilotName || '',
      pilotStaffNo: parsed.pilotStaffNo || '',
      pilotRank: parsed.pilotRank || '',
      fleet: parsed.fleet || '',
      base: parsed.base || '',
      activeDayIndex: safeDayIdx,
      activeSectorIndex: 0,
      days: parsed.days.map((d, idx) => {
        const pairingTag = (parsed.pairing || '').replace(/[^A-Za-z0-9_-]/g, '') || String(Date.now());
        const dutyGroupId = `duty_cr_${pairingTag}_d${idx + 1}_${d.date || ''}`;
        const dutyLabel = `Day ${idx + 1}${d.date ? ` • ${fmtDate(d.date)}` : ''}`;
        return {
          date: d.date || '',
          reportLocal: d.reportLocal || '',
          debriefLocal: d.debriefLocal || '',
          dutyHours: d.dutyHours || '',
          hotel: d.hotel || '',
          dutyGroupId,
          dutyLabel,
          dutySource: 'crew_report',
          sectors: d.sectors.map((s) => {
            const fresh = Object.assign(buildFlightStateFromCrewSector(s), {
              dutyGroupId,
              dutyLabel,
              dutySource: 'crew_report'
            });
            // Same trip loaded again: keep what was already entered on that sector
            const kept = prevSectors.find(
              (p) => p.gid === dutyGroupId && hasEntries(p.sec) && canonFltNo(p.sec.flightNumber) === canonFltNo(fresh.flightNumber)
            );
            return kept ? Object.assign(createBlankFlightState(), deepClone(kept.sec)) : fresh;
          })
        };
      })
    };
    const fromHistory = markClosedFromHistory(dutyDay);

    const activeDay = dutyDay.days[dutyDay.activeDayIndex];
    if (activeDay && activeDay.sectors.length > 0) {
      const firstOpen = activeDay.sectors.findIndex((x) => !x.isClosed);
      dutyDay.activeSectorIndex = firstOpen >= 0 ? firstOpen : 0;
      state = Object.assign(createBlankFlightState(), activeDay.sectors[dutyDay.activeSectorIndex]);
    }
    if (fromHistory) setTimeout(() => showToast(`${fromHistory} sector${fromHistory > 1 ? 's' : ''} already closed — restored from History.`), 1800);

    summaryMode = 'sector';
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight();

    const fltList = activeDay.sectors.map((s) => `${s.flightNumber} (${s.depIata}\u2192${s.arrIata})`).join(', ');
    const cabinMax = activeDay.sectors.reduce((mx, s) => Math.max(mx, (s.cabinCrew || []).length), 0);
    const cabinMin = activeDay.sectors.reduce((mn, s) => Math.min(mn, (s.cabinCrew || []).length), cabinMax);
    const stepDownNote =
      cabinMax > cabinMin ? ` \u2022 Cabin crew steps down ${cabinMax} \u2192 ${cabinMin} mid-day` : '';

    dom.ofpFeedback.hidden = false;
    dom.ofpFeedback.className = 'ofp-parse-feedback is-ok';
    dom.ofpFeedback.innerHTML =
      `<strong>Crew Trip Report Loaded — Day ${safeDayIdx + 1} (${activeDay.sectors.length} sectors):</strong> ${escapeHtml(fltList)}.` +
      `<br>PIC, FO, ICC &amp; cabin crew auto-filled${escapeHtml(stepDownNote)}. Upload each sector's OFP PDF as fuel is finalized to sync UTC &amp; Local Time.`;
    showToast(`Duty Day loaded: ${activeDay.sectors.length} sectors ready`);
    runCrewLoadPrompts();
  }

  async function runCrewLoadPrompts() {
    await promptCrewRoles();
    await maybePromptIccChoice();
  }

  /** Every flight-deck crew member on this duty: report owner + deck crew from the roster. */
  function collectDutyDeckCrew() {
    const people = new Map();
    const add = (id, name, rank, flight) => {
      const key = id || name;
      if (!key) return;
      if (!people.has(key)) people.set(key, { id: id || '', name: name || '', rank: rank || '', flights: [] });
      if (flight && !people.get(key).flights.includes(flight)) people.get(key).flights.push(flight);
    };
    dutyDay.days.forEach((d) =>
      d.sectors.forEach((sec) => {
        add(dutyDay.pilotStaffNo || sec.picStaffNo, dutyDay.pilotName || sec.picName, dutyDay.pilotRank || 'CAPT', sec.flightNumber);
        (sec.deckCrew || []).forEach((c) => add(c.id, c.name, c.rank, sec.flightNumber));
      })
    );
    return [...people.values()];
  }

  /** Ask the pilot to confirm PIC / FO / Other Crew after a Crew Trip Report is loaded. */
  function promptCrewRoles() {
    return new Promise((resolve) => {
      const modal = document.getElementById('crew-role-modal');
      if (!modal || !dutyDay) {
        resolve();
        return;
      }
      const crew = collectDutyDeckCrew();
      const keyOf = (c) => c.id || c.name;
      const ownerKey = dutyDay.pilotStaffNo || dutyDay.pilotName;
      // Owner rostered OBS on every sector: operating captain is PIC, owner defaults to Other Crew (OBS)
      const allSecs = dutyDay.days.reduce((a, d) => a.concat(d.sectors), []);
      const ownerObs = allSecs.length > 0 && allSecs.every((sc) => sc.ownerDuty === 'OBS');
      const opCapt = ownerObs
        ? crew.find((c) => keyOf(c) !== ownerKey && ['CAPT', 'CPT', 'TRI', 'TRE', 'CMD'].includes(String(c.rank).toUpperCase()))
        : null;
      const picDefaultKey = opCapt ? keyOf(opCapt) : ownerKey;
      const taken = new Set([picDefaultKey]);
      const fo = crew.find((c) => !taken.has(keyOf(c)) && ['FO', 'SFO'].includes(String(c.rank).toUpperCase())) || crew.find((c) => !taken.has(keyOf(c)) && String(c.rank).toUpperCase() !== 'CDT');
      if (fo) taken.add(keyOf(fo));
      const other = opCapt ? crew.find((c) => keyOf(c) === ownerKey) : crew.find((c) => !taken.has(keyOf(c)));

      const optHtml = (selKey, allowNone) =>
        (allowNone ? '<option value="">\u2014 None \u2014</option>' : '') +
        crew
          .map((c) => {
            const k = keyOf(c);
            return `<option value="${escapeHtml(k)}"${k === selKey ? ' selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.rank || '--')}${c.id ? `, ${escapeHtml(c.id)}` : ''})</option>`;
          })
          .join('');

      const selPic = document.getElementById('crew-role-pic');
      const selFo = document.getElementById('crew-role-fo');
      const selOther = document.getElementById('crew-role-other');
      const selRole = document.getElementById('crew-role-other-role');
      const errEl = document.getElementById('crew-role-error');
      selPic.innerHTML = optHtml(picDefaultKey, false);
      selFo.innerHTML = optHtml(fo ? keyOf(fo) : '', true);
      selOther.innerHTML = optHtml(other ? keyOf(other) : '', true);
      selRole.value = opCapt ? 'OBS' : other ? otherCrewRole(other.rank) : 'SNY';
      const selFoRole = document.getElementById('crew-role-fo-role');
      const curFoRole = (allSecs.find((sc) => sc.foRole) || {}).foRole;
      if (selFoRole) selFoRole.value = curFoRole || (fo && String(fo.rank).toUpperCase() === 'SO' ? 'SO' : 'FO');
      errEl.hidden = true;
      document.getElementById('crew-role-msg').textContent =
        `${crew.length} flight-deck crew found in the Crew Trip Report. Select PIC, FO with role, and Other Crew with role, then Confirm. Each person is applied to the sectors they operate.`;

      const close = () => {
        modal.hidden = true;
        modal.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey, true);
        resolve();
      };
      const apply = () => {
        const picK = selPic.value;
        const foK = selFo.value;
        const othK = selOther.value;
        const picked = [picK, foK, othK].filter(Boolean);
        if (new Set(picked).size !== picked.length) {
          errEl.textContent = 'The same person is selected for more than one role.';
          errEl.hidden = false;
          return;
        }
        const byKey = (k) => crew.find((c) => keyOf(c) === k) || null;
        const pic = byKey(picK);
        const foM = byKey(foK);
        const othM = byKey(othK);
        const role = selRole.value;
        const foRole = (selFoRole && selFoRole.value) || 'FO';
        const activeOn = (m, sec) => {
          if (!m) return false;
          if (keyOf(m) === ownerKey) return true;
          return (sec.deckCrew || []).some((c) => keyOf(c) === keyOf(m));
        };
        let changed = 0;
        dutyDay.days.forEach((d) =>
          d.sectors.forEach((sec) => {
            sec.picName = activeOn(pic, sec) ? pic.name : '';
            sec.picStaffNo = activeOn(pic, sec) ? pic.id : '';
            sec.foName = activeOn(foM, sec) ? foM.name : '';
            sec.foStaffNo = activeOn(foM, sec) ? foM.id : '';
            sec.foRole = foRole;
            if (activeOn(othM, sec)) {
              sec.thirdCrewName = othM.name;
              sec.thirdCrewStaffNo = othM.id;
              sec.thirdCrewRank = role;
              sec.thirdCrewShown = true;
            } else {
              sec.thirdCrewName = '';
              sec.thirdCrewStaffNo = '';
              sec.thirdCrewRank = '';
              sec.thirdCrewShown = false;
            }
            changed++;
          })
        );
        const cur = dutyDay.days[dutyDay.activeDayIndex].sectors[dutyDay.activeSectorIndex];
        if (cur) {
          ['picName', 'picStaffNo', 'foName', 'foStaffNo', 'foRole', 'thirdCrewName', 'thirdCrewStaffNo', 'thirdCrewRank', 'thirdCrewShown'].forEach((k) => {
            state[k] = cur[k];
          });
        }
        syncInputsFromState();
        recalculateAndRender();
        saveActiveFlight();
        showToast(`Flight crew confirmed on ${changed} sector(s).`);
        close();
      };
      const onClick = (e) => {
        if (e.target.closest('#btn-crew-role-confirm')) apply();
        else if (e.target.closest('[data-crew-role-cancel]')) close();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      };
      modal.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
      modal.hidden = false;
      setTimeout(() => selPic.focus(), 0);
    });
  }

  /** LS / IFS on board are ICC candidates (other senior cabin ranks only if no LS / IFS). */
  function iccCandidates(sec) {
    const cabin = Array.isArray(sec.cabinCrew) ? sec.cabinCrew : [];
    const primary = cabin.filter((c) => ['LS', 'IFS'].includes(String(c.rank || '').toUpperCase()));
    return primary.length ? primary : cabin.filter((c) => c.isIcc);
  }

  function applyIccToSector(sec, member) {
    sec.iccName = member.name || '';
    sec.iccStaffNo = member.id || '';
    sec.cabinPositions = Object.assign({ P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' }, sec.cabinPositions || {});
    // The chosen ICC takes P1; if they were in another slot, clear it there
    Object.keys(sec.cabinPositions).forEach((k) => {
      if (k !== 'P1' && sec.cabinPositions[k] === member.id) sec.cabinPositions[k] = '';
    });
    sec.cabinPositions.P1 = member.id || '';
  }

  /**
   * One LS / IFS on a sector -> they are the ICC (already set by the parser).
   * Two or more -> ask the pilot which one is ICC, once per distinct group of candidates.
   */
  async function maybePromptIccChoice() {
    if (!dutyDay || !Array.isArray(dutyDay.days)) return;
    const groups = new Map();
    dutyDay.days.forEach((d) =>
      d.sectors.forEach((sec) => {
        const cands = iccCandidates(sec);
        if (cands.length === 1 && sec.iccStaffNo !== cands[0].id) applyIccToSector(sec, cands[0]);
        if (cands.length < 2) return;
        const key = cands.map((c) => c.id || c.name).sort().join('|');
        if (!groups.has(key)) groups.set(key, { cands, sectors: [] });
        groups.get(key).sectors.push(sec);
      })
    );

    for (const g of groups.values()) {
      const flights = g.sectors.map((sec) => sec.flightNumber || '?');
      const choice = await askChoice({
        title: 'Confirm ICC',
        message: `${g.cands.length} senior cabin crew (LS / IFS) are on ${flights.join(', ')}:\n\n${g.cands
          .map((c) => `\u2022 ${c.name} (${c.rank}${c.id ? `, S/N ${c.id}` : ''})`)
          .join('\n')}\n\nWho is the In-Charge Cabin Crew?`,
        buttons: g.cands.map((c, i) => ({ label: `${c.name} (${c.rank})`, value: String(i), primary: i === 0 }))
      });
      const idx = parseInt(choice, 10);
      if (!Number.isFinite(idx) || !g.cands[idx]) continue; // cancelled: keep the parser's default
      g.sectors.forEach((sec) => {
        const member = (sec.cabinCrew || []).find((c) => (c.id || c.name) === (g.cands[idx].id || g.cands[idx].name));
        if (member) applyIccToSector(sec, member);
      });
    }

    const cur = dutyDay.days[dutyDay.activeDayIndex].sectors[dutyDay.activeSectorIndex];
    if (cur) {
      state.iccName = cur.iccName || '';
      state.iccStaffNo = cur.iccStaffNo || '';
      state.cabinPositions = Object.assign({}, cur.cabinPositions || {});
    }
    syncInputsFromState();
    renderCabinPositions();
    saveActiveFlight();
  }

  function switchDutyDay(dayIndex) {
    if (!dutyDay || !dutyDay.days[dayIndex]) return;
    syncStateIntoDutyDay();
    dutyDay.activeDayIndex = dayIndex;
    dutyDay.activeSectorIndex = 0;
    const targetDay = dutyDay.days[dayIndex];
    if (targetDay.sectors.length > 0) {
      state = Object.assign(createBlankFlightState(), targetDay.sectors[0]);
    }
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight();
    showToast(`Switched to Day ${dayIndex + 1} (${fmtDate(targetDay.date) || `${targetDay.sectors.length} sectors`})`);
  }

  function switchDutySector(sectorIndex, opts) {
    if (!dutyDay) return;
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day || !day.sectors[sectorIndex]) return;
    syncStateIntoDutyDay();
    dutyDay.activeSectorIndex = sectorIndex;
    state = Object.assign(createBlankFlightState(), day.sectors[sectorIndex]);
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight();
    if (!opts || !opts.silent) {
      showToast(`Sector ${sectorIndex + 1}: ${state.flightNumber || 'New Sector'}`);
    }
  }

  function addSectorToDutyDay() {
    if (!dutyDay) return;
    syncStateIntoDutyDay();
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day) return;
    const prev = day.sectors[day.sectors.length - 1] || state;
    const next = createBlankFlightState();
    next.date = day.date || prev.date || getTodayUTC();
    next.depIcao = prev.arrIcao || '';
    next.depIata = prev.arrIata || '';
    next.registration = prev.registration || '';
    CREW_KEEP_KEYS.forEach((k) => {
      next[k] = prev[k] || '';
    });
    next.crewCount = prev.crewCount || '';
    next.cabinCrew = Array.isArray(prev.cabinCrew) ? prev.cabinCrew.map((c) => Object.assign({}, c, { stepsDownAfter: '' })) : [];
    next.cabinPositions = Object.assign({ P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' }, prev.cabinPositions || {});
    next.dutyGroupId = day.dutyGroupId || prev.dutyGroupId || '';
    next.dutyLabel = day.dutyLabel || prev.dutyLabel || '';
    next.dutySource = day.dutySource || prev.dutySource || '';
    day.sectors.push(next);
    switchDutySector(day.sectors.length - 1);
  }

  async function confirmAddSector() {
    if (!dutyDay) return;
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day) return;
    const last = day.sectors[day.sectors.length - 1];
    const from = last ? last.arrIata || last.arrIcao : '';
    const choice = await askChoice({
      title: 'Add Sector?',
      message: `Add sector ${day.sectors.length + 1} to Day ${dutyDay.activeDayIndex + 1}${from ? ` (departing ${from})` : ''}?\n\nUse for a diversion, extra or re-numbered sector. You can delete it again with \u00D7 on the sector tab.`,
      buttons: [
        { label: 'Add Sector', value: 'add', primary: true },
        { label: 'Cancel', value: 'cancel' }
      ]
    });
    if (choice === 'add') addSectorToDutyDay();
  }

  async function confirmDeleteSector(idx) {
    if (!dutyDay) return;
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day || !day.sectors[idx]) return;
    if (day.sectors.length <= 1) {
      showToast('A duty day needs at least one sector \u2014 use Exit Day instead.');
      return;
    }
    syncStateIntoDutyDay();
    const sec = day.sectors[idx];
    const label = `${idx + 1}. ${sec.flightNumber || 'Sector'} ${sectorRouteLabel(sec)}`;
    const hasData = Boolean(sec.out || sec.off || sec.on || sec.in || sec.fuelOffChocks || sec.ofpAttached);
    const choice = await askChoice({
      title: 'Delete Sector?',
      message:
        `Remove ${label} from Day ${dutyDay.activeDayIndex + 1}?` +
        (hasData ? '\n\nTimes / fuel entered for this sector will be removed from the duty day.' : '') +
        (sec.isClosed ? '\nIts closed record stays in Flight History.' : '') +
        '\n\nThis cannot be undone.',
      buttons: [
        { label: 'Delete Sector', value: 'delete', primary: true, danger: true },
        { label: 'Keep Sector', value: 'keep' }
      ]
    });
    if (choice !== 'delete') return;

    day.sectors.splice(idx, 1);
    let nextIdx = dutyDay.activeSectorIndex;
    if (idx < nextIdx || nextIdx >= day.sectors.length) nextIdx = Math.max(0, nextIdx - 1);
    if (idx === dutyDay.activeSectorIndex) nextIdx = Math.min(idx, day.sectors.length - 1);
    dutyDay.activeSectorIndex = nextIdx;
    state = Object.assign(createBlankFlightState(), day.sectors[nextIdx]);
    clearValidationHighlights();
    syncInputsFromState();
    saveActiveFlight();
    showToast(`Deleted sector ${label}`);
  }

  function clearDutyDay() {
    if (!dutyDay) return;
    if (!window.confirm('Exit Duty Day mode? Closed flights remain in History, and a copy of this duty is saved (History › Restore).')) {
      return;
    }
    backupDuty('Exit Day');
    dutyDay = null;
    summaryMode = 'sector';
    saveDutyDay();
    renderDutyDayStrip();
    renderCabinPositions();
    updateSummaryModeUI();
    showToast('Exited Duty Day mode.');
  }

  function dutyStripSubHtml(day) {
    const duty = computeDutyTime(day, 'FC');
    if (!duty || !duty.reportLocal) return '';
    const est = day.reportEstimated && !isValidHHMM(day.reportLocal) ? ' (est.)' : '';
    let html = dutyDay && dutyDay.dutySource === 'roster' ? '<span class="duty-strip-chip is-roster" title="Loaded from the roster. Upload the Crew Trip Report to confirm the duty and add the crew.">ROSTER \u2022 unconfirmed</span>' : '';
    html += `<span class="duty-strip-chip is-rpt" title="Reporting time (local)">RPT ${escapeHtml(duty.reportLocal)} LT${est}</span>`;
    const f = duty.ftl && duty.ftl.ok ? duty.ftl : null;
    if (f && window.FTL) {
      const over = f.fdpMarginMins < 0 ? ' is-over' : '';
      html += `<span class="duty-strip-chip is-fdp is-max${over}" title="Max FDP (OM-A 7.5.8 Table ${escapeHtml(f.table.table)})">FDP ${escapeHtml(window.FTL.fmt(f.allowableFdpMins))}</span>`;
      html += `<span class="duty-strip-chip is-fdp${over}" title="Latest on-chocks (IN) = report + max FDP${duty.latestOnLocal ? ` \u2022 ${duty.latestOnLocal} LT` : ''}">Latest IN ${escapeHtml(duty.latestOnUtc || '--:--')}Z</span>`;
    }
    return html;
  }

  /** Scheduled STD-STA in UTC for the sector pill (local crew-report times converted when no UTC is held). */
  function sectorPillTimes(sec) {
    const off = sectorTzOffsets(sec);
    const toZ = (utc, local, o) =>
      isValidHHMM(utc) ? utc : isValidHHMM(local) && o !== null ? minutesToHHMMWrap(hhmmToMinutes(local) - o) : '';
    const dep = toZ(sec.std, sec.stdLocal, off.depOff);
    const arr = toZ(sec.sta, sec.staLocal, off.arrOff);
    if (!dep && !arr) return '';
    const c = (t) => (t ? t.replace(':', '') : '----');
    return `<span class="sector-pill-times mono" title="STD ${dep || '--:--'}Z \u2013 STA ${arr || '--:--'}Z">${c(dep)}-${c(arr)}Z</span>`;
  }

  /** Compute turnaround transit time from prev sector IN -> next sector OUT (with 00:00Z rollover). */
  function computeSectorTransit(prevSec, nextSec) {
    if (!prevSec || !nextSec) return { label: '--:--', isActual: false, tooltip: 'Transit time' };
    const prevPf = prevSec.planFilled || {};
    const nextPf = nextSec.planFilled || {};
    const hasActualIn = isValidHHMM(prevSec.in) && !prevPf.in;
    const hasActualOut = isValidHHMM(nextSec.out) && !nextPf.out;
    const actualMins =
      hasActualIn && hasActualOut ? forwardDuration(hhmmToMinutes(prevSec.in), hhmmToMinutes(nextSec.out)) : null;

    // Resolve scheduled STA (prev) and STD (next) in UTC, falling back to Crew Report / Roster local times
    const prevOff = typeof sectorTzOffsets === 'function' ? sectorTzOffsets(prevSec) : { arrOff: null };
    const nextOff = typeof sectorTzOffsets === 'function' ? sectorTzOffsets(nextSec) : { depOff: null };
    const toZ = (utc, local, o) =>
      isValidHHMM(utc) ? utc : isValidHHMM(local) && o !== null ? minutesToHHMMWrap(hhmmToMinutes(local) - o) : '';
    const prevStaZ = toZ(prevSec.sta, prevSec.staLocal, prevOff.arrOff);
    const nextStdZ = toZ(nextSec.std, nextSec.stdLocal, nextOff.depOff);

    let schedMins = null;
    let schedRange = '';
    if (isValidHHMM(prevStaZ) && isValidHHMM(nextStdZ)) {
      schedMins = forwardDuration(hhmmToMinutes(prevStaZ), hhmmToMinutes(nextStdZ));
      schedRange = `${prevStaZ}Z \u2192 ${nextStdZ}Z`;
    } else if (isValidHHMM(prevSec.staLocal) && isValidHHMM(nextSec.stdLocal)) {
      // Same transit station: local-to-local difference equals exact turnaround
      schedMins = forwardDuration(hhmmToMinutes(prevSec.staLocal), hhmmToMinutes(nextSec.stdLocal));
      schedRange = `${prevSec.staLocal} \u2192 ${nextSec.stdLocal} LT`;
    }

    const apt = prevSec.arrIata || prevSec.arrIcao || nextSec.depIata || nextSec.depIcao || '';
    const aptPrefix = apt ? `Transit at ${apt}` : 'Transit';

    if (actualMins !== null) {
      const actStr = formatMinutesHHMM(actualMins);
      let detail = `${prevSec.in}Z \u2192 ${nextSec.out}Z`;
      if (schedMins !== null) {
        const delta = actualMins - schedMins;
        const deltaTxt = delta === 0 ? '\u00B10m' : `${delta > 0 ? '+' : '-'}${Math.abs(delta)}m`;
        detail += ` \u2022 Sched ${formatMinutesHHMM(schedMins)} (${deltaTxt})`;
      }
      return {
        label: `\u23F1 ${actStr}`,
        isActual: true,
        schedMins,
        overMins: schedMins !== null ? actualMins - schedMins : null,
        tooltip: `${aptPrefix}: ${actStr} (${detail})`
      };
    }
    if (schedMins !== null) {
      const schStr = formatMinutesHHMM(schedMins);
      return {
        label: schStr,
        isActual: false,
        tooltip: `${aptPrefix} (scheduled): ${schStr} (${schedRange})`
      };
    }
    return {
      label: '--:--',
      isActual: false,
      tooltip: `${aptPrefix}: enter Sector IN & next Sector OUT`
    };
  }

  /**
   * Minutes of departure delay added by the transit itself: actual transit over planned transit,
   * capped at the delay vs STD. An early arrival with an on-time departure is a longer transit but
   * no delay, so it counts as 0.
   */
  function transitAddlMins(trn, depVariance, depDelayed) {
    if (!trn || !trn.isActual || trn.overMins === null || trn.overMins === undefined || !depDelayed) return 0;
    return trn.overMins > 0 && trn.overMins < 720 ? Math.min(trn.overMins, depVariance) : 0;
  }

  /** Transit from the previous sector of the open duty into the sector being edited (null for the first). */
  function activeSectorTransit() {
    const day = dutyDay && Array.isArray(dutyDay.days) ? dutyDay.days[dutyDay.activeDayIndex] : null;
    const idx = dutyDay ? dutyDay.activeSectorIndex : 0;
    return day && idx > 0 && day.sectors[idx - 1] ? computeSectorTransit(day.sectors[idx - 1], state) : null;
  }

  function renderDutyDayStrip() {
    if (!dom.dutyDayStrip) return;
    if (!dutyDay || !Array.isArray(dutyDay.days) || !dutyDay.days[dutyDay.activeDayIndex]) {
      dom.dutyDayStrip.hidden = true;
      if (dom.btnNewFlight) dom.btnNewFlight.hidden = false;
      return;
    }

    const day = dutyDay.days[dutyDay.activeDayIndex];
    dom.dutyDayStrip.hidden = false;
    if (dom.btnNewFlight) dom.btnNewFlight.hidden = true;
    if (dom.dutyStripPairing) dom.dutyStripPairing.hidden = true;
    dom.dutyStripTitle.textContent = `Day ${dutyDay.activeDayIndex + 1} \u2022 ${fmtDate(day.date) || 'Active Duty'}`;
    dom.dutyStripSub.innerHTML = dutyStripSubHtml(day);

    // Multi-day switcher (e.g. Day 1 | Day 2)
    if (dutyDay.days.length > 1) {
      dom.dutyDaySwitcher.hidden = false;
      dom.dutyDaySwitcher.innerHTML = dutyDay.days
        .map(
          (d, idx) =>
            `<button type="button" class="btn btn-sm ${idx === dutyDay.activeDayIndex ? 'btn-primary' : ''}" data-duty-day-idx="${idx}">Day ${idx + 1}</button>`
        )
        .join('');
    } else {
      dom.dutyDaySwitcher.hidden = true;
      dom.dutyDaySwitcher.innerHTML = '';
    }

    // Sector capsules (Option A: docked × inside active capsule + slim transit connector between sectors)
    const pillsHtml = day.sectors
      .map((sec, idx) => {
        const isActive = idx === dutyDay.activeSectorIndex;
        const m = computeDerivedMetrics(sec);
        const needsReassign = Array.isArray(sec.cabinPositionsReassign) && sec.cabinPositionsReassign.length > 0;
        const routeLbl = `${sec.depIata || sec.depIcao || '---'}\u2192${sec.arrIata || sec.arrIcao || '---'}`;
        const statusIcon = sec.isClosed ? '\u2713' : isActive ? '\u25CF' : '\u25CB';
        const badges = [];
        // Departure badge, then arrival badge: OTP (green) / DLY (red); both delayed -> single DLY
        const pf = sec.planFilled || {};
        const depKnown = m.depVariance !== null && m.depVariance !== undefined && !pf.out;
        const arrKnown = m.arrVariance !== null && m.arrVariance !== undefined && !pf.in;
        const otp = '<span class="sector-pill-badge is-otp" title="On time">OTP</span>';
        const dly = '<span class="sector-pill-badge is-delay" title="Delayed">DLY</span>';
        if (depKnown && arrKnown) {
          if (m.isDepDelayed && m.isArrDelayed) badges.push(dly);
          else if (!m.isDepDelayed && !m.isArrDelayed) badges.push(otp);
          else badges.push(m.isDepDelayed ? dly : otp, m.isArrDelayed ? dly : otp);
        } else if (depKnown) {
          badges.push(m.isDepDelayed ? dly : otp);
        } else if (sec.ofpAttached) {
          badges.push('<span class="sector-pill-badge is-ofp">OFP</span>');
        }
        if (needsReassign) badges.push('<span class="sector-pill-badge is-warn">CREW</span>');

        let connectorHtml = '';
        if (idx > 0) {
          const trn = computeSectorTransit(day.sectors[idx - 1], sec);
          const trnCls = !trn.isActual
            ? ''
            : trn.overMins === null
            ? ' is-actual'
            : transitAddlMins(trn, m.depVariance, m.isDepDelayed) > 0
            ? ' is-actual is-late'
            : ' is-actual is-within';
          connectorHtml = `<span class="sector-transit-conn mono${trnCls}" title="${escapeHtml(trn.tooltip)}" aria-label="${escapeHtml(trn.tooltip)}">
            <span class="sector-transit-line" aria-hidden="true"></span>
            <span class="sector-transit-chip">${escapeHtml(trn.label)}</span>
            <span class="sector-transit-line" aria-hidden="true"></span>
          </span>`;
        }

        const delBtn =
          isActive && day.sectors.length > 1
            ? `<button type="button" class="sector-pill-del" data-del-sector-idx="${idx}" title="Delete this sector" aria-label="Delete sector ${idx + 1} ${escapeHtml(sec.flightNumber || '')}">&times;</button>`
            : '';

        return `${connectorHtml}<div class="sector-unit${isActive ? ' is-active' : ''}${sec.isClosed ? ' is-closed' : ''}">
          <button type="button" role="tab" aria-selected="${isActive}" class="sector-pill${isActive ? ' is-active' : ''}${sec.isClosed ? ' is-closed' : ''}" data-sector-idx="${idx}">
            <span class="sector-pill-num mono">${idx + 1}</span>
            <span class="sector-pill-status mono">${statusIcon}</span>
            <span class="sector-pill-stack">
              <span class="sector-pill-flt mono">${escapeHtml(sec.flightNumber || 'SECTOR')}</span>
              ${sectorPillTimes(sec)}
            </span>
            <span class="sector-pill-route mono">${escapeHtml(routeLbl)}</span>
            ${badges.join('')}
          </button>${delBtn}
        </div>`;
      })
      .join('');

    dom.dutySectorTabs.innerHTML =
      pillsHtml +
      `<button type="button" class="sector-pill sector-pill-add" id="btn-duty-add-sector" title="Add extra sector / diversion">+ Sector</button>`;
  }

  /* ------------------------------------------------------------------------
     B737 Cabin Crew Working Positions (P1-P4, A1-A2) + 6->4 Step-Down Logic
     ------------------------------------------------------------------------ */
  function findCabinMemberById(cabinList, idOrName) {
    if (!idOrName) return null;
    const list = Array.isArray(cabinList) ? cabinList : [];
    return list.find((c) => c.id === idOrName || c.name === idOrName) || null;
  }

  function propagateCabinPositionsForward(fromSectorIndex) {
    if (!dutyDay) return;
    const day = dutyDay.days[dutyDay.activeDayIndex];
    if (!day || !Array.isArray(day.sectors)) return;
    const srcSec = day.sectors[fromSectorIndex];
    if (!srcSec || !srcSec.cabinPositions) return;

    for (let i = fromSectorIndex + 1; i < day.sectors.length; i++) {
      const dst = day.sectors[i];
      if (dst.isClosed) continue;
      const dstRoster = Array.isArray(dst.cabinCrew) ? dst.cabinCrew : [];
      const activeIds = new Set(dstRoster.map((c) => c.id));
      const newPos = { P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' };
      const reassignSlots = [];

      for (const slot of ['P1', 'P2', 'P3', 'P4', 'A1', 'A2']) {
        const assignedId = srcSec.cabinPositions[slot] || '';
        if (!assignedId) continue;

        if (activeIds.has(assignedId)) {
          newPos[slot] = assignedId;
        } else {
          // Crew member stepped down before this sector!
          // If they were A1/A2 -> cleanly omitted on 4-crew sector.
          // If they were P1-P4 -> clear slot and flag for 1-tap re-assignment!
          if (slot === 'P1' || slot === 'P2' || slot === 'P3' || slot === 'P4') {
            newPos[slot] = '';
            reassignSlots.push(slot);
          }
        }
      }

      // Ensure P1 defaults to ICC if vacated and ICC is present
      if (!newPos.P1) {
        const icc = dstRoster.find((c) => c.isIcc);
        if (icc) {
          newPos.P1 = icc.id;
          const idx = reassignSlots.indexOf('P1');
          if (idx >= 0) reassignSlots.splice(idx, 1);
        }
      }

      dst.cabinPositions = newPos;
      dst.cabinPositionsReassign = reassignSlots;
      const p1Member = findCabinMemberById(dstRoster, newPos.P1);
      if (p1Member) {
        dst.iccName = p1Member.name;
        dst.iccStaffNo = p1Member.id || '';
      }
    }
  }

  function handleCabinPositionChange(slotKey, selectedId) {
    if (state.isClosed) return;
    if (!state.cabinPositions) {
      state.cabinPositions = { P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' };
    }

    // Prevent the same crew member from being assigned to two doors at once
    if (selectedId) {
      for (const k of Object.keys(state.cabinPositions)) {
        if (k !== slotKey && state.cabinPositions[k] === selectedId) {
          state.cabinPositions[k] = '';
        }
      }
    }

    state.cabinPositions[slotKey] = selectedId;
    if (Array.isArray(state.cabinPositionsReassign)) {
      state.cabinPositionsReassign = state.cabinPositionsReassign.filter((k) => k !== slotKey);
    }

    // Keep ICC name field synced with P1 (ICC / D1L)
    if (slotKey === 'P1') {
      const m = findCabinMemberById(state.cabinCrew, selectedId);
      if (m) {
        state.iccName = m.name;
        state.iccStaffNo = m.id || '';
        if (dom.crewInputs.iccName) dom.crewInputs.iccName.value = m.name;
        if (dom.crewInputs.iccStaffNo) dom.crewInputs.iccStaffNo.value = state.iccStaffNo;
      }
    }

    syncStateIntoDutyDay();
    if (dutyDay) {
      propagateCabinPositionsForward(dutyDay.activeSectorIndex);
    }
    saveActiveFlight();
    renderCabinPositions();
  }

  function renderCabinPositions() {
    if (!dom.cabinPosSection || !dom.cabinPosGrid) return;
    const roster = Array.isArray(state.cabinCrew) ? state.cabinCrew : [];
    dom.cabinPosSection.hidden = false;
    if (roster.length === 0) {
      // No Crew Trip Report roster: P1 (ICC) is typed in by hand
      dom.cabinPosCount.textContent = '';
      dom.cabinPosCount.hidden = true;
      dom.cabinPosAlert.hidden = true;
      dom.cabinPosGrid.innerHTML = `<div class="cabin-pos-card is-icc">
          <div class="cabin-pos-card-top">
            <label class="cabin-pos-label" for="cabin-p1-manual"><span class="cabin-pos-code mono">P1 (ICC)</span></label>
          </div>
          <input type="text" id="cabin-p1-manual" class="input-control cabin-pos-select uppercase-input" placeholder="ICC name" maxlength="60" autocomplete="off" spellcheck="false" value="${escapeHtml(state.iccName || '')}"${state.isClosed ? ' disabled' : ''}>
        </div>`;
      return;
    }
    dom.cabinPosCount.hidden = false;
    dom.cabinPosCount.textContent = `${roster.length} Cabin Crew`;

    const positions = state.cabinPositions || { P1: '', P2: '', P3: '', P4: '', A1: '', A2: '' };
    const reassignList = Array.isArray(state.cabinPositionsReassign) ? state.cabinPositionsReassign : [];
    const showA1 = roster.length >= 5 || Boolean(positions.A1);
    const showA2 = roster.length >= 6 || Boolean(positions.A2);

    const steppingDown = roster.filter((c) => c.stepsDownAfter);
    if (reassignList.length > 0) {
      dom.cabinPosAlert.hidden = false;
      dom.cabinPosAlert.className = 'cabin-pos-alert is-warn';
      dom.cabinPosAlert.textContent = `Crew step-down detected — please re-assign: ${reassignList.join(', ')}.`;
    } else if (steppingDown.length > 0) {
      dom.cabinPosAlert.hidden = false;
      dom.cabinPosAlert.className = 'cabin-pos-alert is-info';
      const names = steppingDown.map((c) => `${c.name} (off after ${c.stepsDownAfter})`).join(', ');
      dom.cabinPosAlert.textContent = `Mid-day step-down: ${names}.`;
    } else {
      dom.cabinPosAlert.hidden = true;
    }

    const slotDefs = (window.CrewReportParser && window.CrewReportParser.B737_CABIN_POSITIONS) || [
      { key: 'P1', label: 'P1 (ICC)', door: 'D1L' },
      { key: 'P2', label: 'P2', door: 'D2L' },
      { key: 'P3', label: 'P3', door: 'D2R' },
      { key: 'P4', label: 'P4', door: 'D1R' },
      { key: 'A1', label: 'A1', door: 'Addl 1' },
      { key: 'A2', label: 'A2', door: 'Addl 2' }
    ];

    const visibleSlots = slotDefs.filter((s) => {
      if (s.key === 'A1') return showA1;
      if (s.key === 'A2') return showA2;
      return true;
    });

    const assignedSet = new Set(Object.values(positions).filter(Boolean));

    dom.cabinPosGrid.innerHTML = visibleSlots
      .map((slot) => {
        const curVal = positions[slot.key] || '';
        const needsReassign = reassignList.includes(slot.key);
        const curMember = findCabinMemberById(roster, curVal);
        const stepBadge =
          curMember && curMember.stepsDownAfter
            ? `<span class="cabin-step-badge mono">Off after ${escapeHtml(curMember.stepsDownAfter)}</span>`
            : '';

        const optionsHtml =
          `<option value="">— Select crew —</option>` +
          roster
            .map((c) => {
              const isSelected = c.id === curVal;
              const usedElsewhere = !isSelected && assignedSet.has(c.id);
              const suffix = c.stepsDownAfter ? ` [Off after ${c.stepsDownAfter}]` : '';
              const rankTag = c.rank ? ` (${c.rank})` : '';
              const takenTag = usedElsewhere ? ' • assigned' : '';
              return `<option value="${escapeHtml(c.id)}"${isSelected ? ' selected' : ''}>${escapeHtml(c.name)}${escapeHtml(rankTag)}${escapeHtml(suffix)}${escapeHtml(takenTag)}</option>`;
            })
            .join('');

        return `<div class="cabin-pos-card${needsReassign ? ' is-reassign' : ''}${slot.key === 'P1' ? ' is-icc' : ''}">
          <div class="cabin-pos-card-top">
            <label class="cabin-pos-label" for="cabin-pos-${slot.key}">
              <span class="cabin-pos-code mono">${escapeHtml(slot.label)}</span>
            </label>
            ${needsReassign ? '<span class="cabin-reassign-pill mono">Re-assign</span>' : stepBadge}
          </div>
          <select id="cabin-pos-${slot.key}" class="input-control cabin-pos-select" data-cabin-slot="${slot.key}"${state.isClosed ? ' disabled' : ''}>
            ${optionsHtml}
          </select>
        </div>`;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     End-of-Day ICC Delay Report (Local Time, Exact Columns, Show/Copy/PDF)
     ------------------------------------------------------------------------ */
  /** Single Duty Summary: always visible on the Summary tab (duty day or same-date sectors). */
  function updateSummaryModeUI() {
    if (dom.daySummaryView) dom.daySummaryView.hidden = false;
    if (dom.dayFlightSummaryView) dom.dayFlightSummaryView.hidden = false;
    renderDaySummary();
  }

  function setSummaryMode() {
    updateSummaryModeUI();
  }

  const PA_COLLAPSE_KEY = 'fltsumm_pa_collapsed_v1';

  function setPaCollapsed(collapsed, persist = true) {
    if (!dom.paAnnPanel) return;
    dom.paAnnPanel.classList.toggle('is-collapsed', collapsed);
    if (dom.btnPaCollapse) dom.btnPaCollapse.setAttribute('aria-expanded', String(!collapsed));
    if (dom.btnPaCollapseLabel) dom.btnPaCollapseLabel.textContent = collapsed ? '+' : '\u2212';
    if (dom.btnPaCollapse) dom.btnPaCollapse.setAttribute('aria-label', collapsed ? 'Expand announcements' : 'Minimise announcements');
    if (persist) {
      try {
        localStorage.setItem(PA_COLLAPSE_KEY, collapsed ? '1' : '0');
      } catch (e) {
        /* storage unavailable */
      }
    }
  }

  function restorePaCollapsed() {
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(PA_COLLAPSE_KEY) === '1';
    } catch (e) {
      collapsed = false;
    }
    setPaCollapsed(collapsed, false);
  }

  /**
   * Sectors that make up the Duty Summary.
   * Duty Day loaded -> that day's sectors. Otherwise -> every History sector with the same
   * UTC date as the active sector, plus the active sector itself, in schedule order.
   */
  function getSummaryDay() {
    if (dutyDay && dutyDay.days && dutyDay.days[dutyDay.activeDayIndex]) {
      syncStateIntoDutyDay();
      const day = dutyDay.days[dutyDay.activeDayIndex];
      return { day, sectors: day.sectors, dayNumber: dutyDay.activeDayIndex + 1, isDuty: true };
    }
    const date = state.date || getTodayUTC();
    const hasActive = Boolean(state.flightNumber || state.depIcao || state.out);
    const sectors = historyRecords.filter((r) => r.date === date && r.recordId !== state.recordId);
    if (hasActive || sectors.length === 0) sectors.push(state);
    const key = (r) => {
      const t = hhmmToMinutes(r.std) ?? hhmmToMinutes(r.out);
      return t === null ? 9999 : t;
    };
    sectors.sort((a, b) => key(a) - key(b));
    return { day: { date, sectors }, sectors, dayNumber: null, isDuty: false };
  }

  const CONS_DELAY_TEXT = 'Consequential (dep delay)';

  function formatDelayCell(variance, isDelayed, code, remarks, fallback) {
    const rem = String(remarks || '').trim();
    if (variance === null || variance === undefined) {
      return { short: rem ? `-- \u2014 Remarks: ${rem}` : '--', head: '--', reason: '', remarks: rem, isDelayed: false };
    }
    if (!isDelayed) {
      const head = variance === 0 ? 'On Time' : `${variance}m early`;
      return { short: rem ? `${head} \u2014 Remarks: ${rem}` : head, head, reason: '', remarks: rem, isDelayed: false };
    }
    const head = `+${variance}m`;
    // 'code' carries the free-text delay reason; 'remarks' the optional additional remarks
    const reason = String(code || '').trim() || fallback || 'Reason not entered';
    return {
      short: `${head} \u2014 ${reason}${rem ? ` \u2014 Remarks: ${rem}` : ''}`,
      head,
      reason,
      remarks: rem,
      isDelayed: true
    };
  }

  function delayCellHtml(d) {
    const parts = [`<strong>${escapeHtml(d.head)}</strong>`];
    if (d.reason) parts.push(`<span class="icc-delay-reason">${escapeHtml(d.reason)}</span>`);
    if (d.remarks) parts.push(`<span class="icc-delay-remarks">Remarks: ${escapeHtml(d.remarks)}</span>`);
    return parts.join('');
  }

  /* ========================================================================
     Duty Time = Reporting time (crew trip report, local at first departure)
                 -> last sector on-chocks (IN) + 30 min.
     Before the last IN is logged, the end is projected from the last STA and
     flagged as planned.
     ======================================================================== */
  const DUTY_POST_FLIGHT_MINS = 30;
  const SHOW_CC_DUTY_KEY = 'fltsumm_show_cc_duty_v1';

  function sectorTzOffsets(sec) {
    const CR = window.CrewReportParser;
    let depOff = Number.isFinite(sec.depTzOffsetMins) ? sec.depTzOffsetMins : null;
    let arrOff = Number.isFinite(sec.arrTzOffsetMins) ? sec.arrTzOffsetMins : null;
    if (CR) {
      if (depOff === null && sec.stdLocal && sec.std) depOff = CR.deriveOffsetMinutes(sec.stdLocal, sec.std);
      if (arrOff === null && sec.staLocal && sec.sta) arrOff = CR.deriveOffsetMinutes(sec.staLocal, sec.sta);
    }
    return {
      depOff: resolveAirportUtcOffsetMins(sec.depIcao, depOff, sec.date),
      arrOff: resolveAirportUtcOffsetMins(sec.arrIcao, arrOff, sec.date)
    };
  }

  // A day object may carry its own fleet/base (History range summary); else the active Duty Day's
  function dutyFleet(day) {
    return (day && day.fleet) || (dutyDay && dutyDay.fleet) || 'B737';
  }

  function dutyStartsAtBase(first, day) {
    const base = String((day && day.base !== undefined ? day.base : dutyDay && dutyDay.base) || '').toUpperCase();
    if (!base) return true;
    return [first.depIata, first.depIcao].some((c) => String(c || '').toUpperCase() === base);
  }

  function isShowCabinDuty() {
    try {
      return localStorage.getItem(SHOW_CC_DUTY_KEY) === '1';
    } catch (err) {
      return false;
    }
  }

  /**
   * Duty for one crew type (OM-A 7.5.8): report -> last on-chocks + post-flight.
   * Flight crew report = crew trip report time. Cabin crew report = first STD - Table 7.5.8(1).
   * Before the last IN is logged, the end is projected from the last STA and flagged as planned.
   */
  function computeDutyTime(day, crew = 'FC') {
    if (!day || !Array.isArray(day.sectors) || !day.sectors.length) return null;
    const FTLm = window.FTL;
    const fleet = dutyFleet(day);
    const first = day.sectors[0];
    const last = day.sectors[day.sectors.length - 1];
    const firstOff = sectorTzOffsets(first).depOff;
    const lastOff = sectorTzOffsets(last).arrOff;
    const post = FTLm ? FTLm.postFlightMins(crew, fleet) : DUTY_POST_FLIGHT_MINS;
    const base = {
      crew,
      reportLocal: '',
      reportUtc: '',
      reportNote: '',
      endLocal: '',
      endUtc: '',
      duration: '',
      durationMins: null,
      postMins: post,
      isPlanned: false,
      lastFlight: last.flightNumber || '',
      depStation: first.depIata || first.depIcao || '',
      arrStation: last.arrIata || last.arrIcao || '',
      ftl: null
    };
    let reportLocal = isValidHHMM(day.reportLocal) ? day.reportLocal : '';
    const firstStdLocal = isValidHHMM(first.stdLocal)
      ? first.stdLocal
      : isValidHHMM(first.std) && firstOff !== null
        ? minutesToHHMMWrap(hhmmToMinutes(first.std) + firstOff)
        : '';
    if (crew === 'FC' && !reportLocal && day.reportEstimated && FTLm && firstStdLocal) {
      const off = FTLm.reportOffsetMins('FC', fleet, dutyStartsAtBase(first, day));
      if (off !== null) {
        reportLocal = minutesToHHMMWrap(hhmmToMinutes(firstStdLocal) - off);
        base.reportNote = `est. STD − ${FTLm.fmt(off)}`;
      }
    }
    if (crew === 'CC') {
      const off = FTLm ? FTLm.reportOffsetMins('CC', fleet, dutyStartsAtBase(first, day)) : null;
      if (off !== null && firstStdLocal) {
        reportLocal = minutesToHHMMWrap(hhmmToMinutes(firstStdLocal) - off);
        base.reportNote = `STD − ${FTLm.fmt(off)}`;
      } else if (reportLocal) {
        base.reportNote = 'as flight crew';
      }
    }
    base.reportLocal = reportLocal;
    if (!reportLocal) return base;
    const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(day.date || '') ? day.date : first.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso || '') || firstOff === null) return base;
    const [y, mo, d] = dateIso.split('-').map(Number);
    const reportMs = Date.UTC(y, mo - 1, d) + (hhmmToMinutes(reportLocal) - firstOff) * 60000;
    const fmtZ = (ms) => formatMinutesHHMM(Math.floor((((ms / 60000) % 1440) + 1440) % 1440));
    base.reportUtc = fmtZ(reportMs);
    base.reportMs = reportMs;

    // Last on-chocks (UTC). Fallback: planned STA (UTC, or local converted with the arrival offset).
    let endHHMM = isValidHHMM(last.in) ? last.in : '';
    if (!endHHMM) {
      base.isPlanned = true;
      if (isValidHHMM(last.sta)) endHHMM = last.sta;
      else if (isValidHHMM(last.staLocal) && lastOff !== null) endHHMM = minutesToHHMMWrap(hhmmToMinutes(last.staLocal) - lastOff);
    }
    if (!endHHMM) return base;
    // First occurrence of that UTC clock time after reporting (duty is always < 24 h)
    const dayStart = Math.floor(reportMs / 86400000) * 86400000;
    let inMs = dayStart + hhmmToMinutes(endHHMM) * 60000;
    while (inMs <= reportMs) inMs += 86400000;
    const endMs = inMs + post * 60000;
    const durMins = Math.round((endMs - reportMs) / 60000);
    base.endUtc = fmtZ(endMs);
    base.endMs = endMs;
    base.endLocal = lastOff !== null ? fmtZ(endMs + lastOff * 60000) : '';
    base.durationMins = durMins;
    base.duration = formatMinutesHHMM(durMins);

    // FTL context (assumes acclimatized; on-chocks expressed in report-station local time)
    if (FTLm) {
      const repMins = hhmmToMinutes(reportLocal);
      const onChocksRepLocal = repMins + Math.round((inMs - reportMs) / 60000);
      base.ftl = FTLm.calculate({
        crew,
        fleet,
        atBase: dutyStartsAtBase(first, day),
        acclimatised: true,
        reportLocal: repMins,
        sectors: day.sectors.length,
        lastOnChocksLocal: onChocksRepLocal
      });
      // Latest on-chocks = report + allowable FDP (shown in UTC and final-arrival local time)
      if (base.ftl && base.ftl.ok) {
        const latestMs = reportMs + base.ftl.allowableFdpMins * 60000;
        base.latestOnUtc = fmtZ(latestMs);
        base.latestOnLocal = lastOff !== null ? fmtZ(latestMs + lastOff * 60000) : '';
      }
    }
    return base;
  }

  function minutesToHHMMWrap(mins) {
    return formatMinutesHHMM((((mins % 1440) + 1440) % 1440));
  }

  function computeDutyTimes(day) {
    const list = [computeDutyTime(day, 'FC')];
    if (isShowCabinDuty()) list.push(computeDutyTime(day, 'CC'));
    return list.filter(Boolean);
  }

  function dutyRowHtml(duty, mode, showCrewLabel) {
    const z = (t) => (t ? `${t}Z` : '--:--Z');
    const lt = (t) => (t ? `${t} LT` : '--:-- LT');
    const repMain = mode === 'utc' ? z(duty.reportUtc) : lt(duty.reportLocal);
    const repSub = mode === 'utc' ? lt(duty.reportLocal) : z(duty.reportUtc);
    const endMain = mode === 'utc' ? z(duty.endUtc) : lt(duty.endLocal);
    const endSub = mode === 'utc' ? lt(duty.endLocal) : z(duty.endUtc);
    // FDP boxes live in Duty Summary - All Sectors (utc) only; the Delay Reason panel stays ICC-only
    const f = mode === 'utc' && duty.ftl && duty.ftl.ok ? duty.ftl : null;
    const F = window.FTL;
    const crewName = duty.crew === 'CC' ? 'Cabin Crew' : 'Flight Crew';
    const showRest = mode === 'utc';
    const latestMain = mode === 'utc' ? z(duty.latestOnUtc) : lt(duty.latestOnLocal);
    const latestSub = mode === 'utc' ? lt(duty.latestOnLocal) : z(duty.latestOnUtc);
    const fdpItem = f
      ? `<div class="duty-time-item is-fdp${f.fdpMarginMins < 0 ? ' is-over' : ''}"><span class="icc-meta-label">Max FDP • Table ${escapeHtml(f.table.table)}</span><strong class="mono">${escapeHtml(F.fmt(f.allowableFdpMins))}</strong><span class="duty-time-sub">${escapeHtml(`${f.table.col} sector${f.table.col > 1 ? 's' : ''} • margin ${F.fmt(f.fdpMarginMins)}`)}</span></div>
         <div class="duty-time-item is-fdp${f.fdpMarginMins < 0 ? ' is-over' : ''}"><span class="icc-meta-label">Latest On-Chock${duty.arrStation ? ` • ${escapeHtml(duty.arrStation)}` : ''}</span><strong class="mono">${escapeHtml(latestMain)}</strong><span class="duty-time-sub mono">${escapeHtml(latestSub)}</span></div>
         ${showRest ? `<div class="duty-time-item"><span class="icc-meta-label">Min Rest</span><strong class="mono">${escapeHtml(F.fmt(f.minRestMins))}</strong><span class="duty-time-sub">${duty.crew === 'CC' ? 'duty − 1 h or 12 h' : 'duty or 12 h'}</span></div>` : ''}`
      : '';
    return `<div class="duty-time-row${duty.isPlanned ? ' is-planned' : ''}">
        ${showCrewLabel ? `<div class="duty-time-crew">${crewName}</div>` : ''}
        <div class="duty-time-banner${f ? ' has-ftl' : ''}${f && showRest ? ' has-rest' : ''}">
          <div class="duty-time-item is-key"><span class="icc-meta-label">Reporting${duty.depStation ? ` • ${escapeHtml(duty.depStation)}` : ''}</span><strong class="mono">${escapeHtml(repMain)}</strong><span class="duty-time-sub mono">${escapeHtml(repSub)}${duty.reportNote ? ` • ${escapeHtml(duty.reportNote)}` : ''}</span></div>
          <div class="duty-time-item is-key"><span class="icc-meta-label">End Duty${duty.isPlanned ? ' (planned)' : ''}${duty.arrStation ? ` • ${escapeHtml(duty.arrStation)}` : ''}</span><strong class="mono">${escapeHtml(endMain)}</strong><span class="duty-time-sub mono">${escapeHtml(endSub)}</span></div>
          <div class="duty-time-item is-duty"><span class="icc-meta-label">Duty Time</span><strong class="mono">${escapeHtml(duty.duration || '--:--')}</strong><span class="duty-time-sub">${duty.isPlanned ? 'Projected from last STA' : `Last IN ${escapeHtml(duty.lastFlight)} + ${duty.postMins} min`}</span></div>
          ${fdpItem}
        </div>
      </div>`;
  }

  function dutyTimeBannerHtml(duties, { mode, toggle }) {
    if (!duties || !duties.length) return '';
    const fc = duties[0];
    const toggleHtml = toggle
      ? `<label class="duty-cc-toggle"><input type="checkbox" data-duty-cc-toggle ${isShowCabinDuty() ? 'checked' : ''}> Show cabin crew duty</label>`
      : '';
    if (!fc.reportLocal) {
      return `<div class="duty-time-wrap"><div class="duty-time-banner is-missing"><span class="icc-meta-label">Duty Time</span><span class="field-hint">Reporting time comes from the Crew Trip Report — load one on the OFP tab.</span></div></div>`;
    }
    const multi = duties.length > 1;
    return `<div class="duty-time-wrap">
        ${toggleHtml ? `<div class="duty-time-head">${toggleHtml}<span class="field-hint">Max FDP assumes acclimatized • full check in SETT › 5A</span></div>` : ''}
        ${duties.map((d) => dutyRowHtml(d, mode, multi)).join('')}
      </div>`;
  }

  function dutyTimePlainLines(duties) {
    if (!duties || !duties.length || !duties[0].reportLocal) return [];
    const lines = [];
    const multi = duties.length > 1;
    duties.forEach((duty) => {
      const p = multi ? `${duty.crew === 'CC' ? 'CABIN CREW' : 'FLIGHT CREW'} ` : '';
      lines.push(`${p}REPORTING: ${duty.reportLocal} LT (${duty.reportUtc || '--:--'}Z)${duty.depStation ? ` ${duty.depStation}` : ''}`);
      lines.push(`${p}END DUTY${duty.isPlanned ? ' (PLANNED)' : ''}: ${duty.endLocal || '--:--'} LT (${duty.endUtc || '--:--'}Z)${duty.arrStation ? ` ${duty.arrStation}` : ''}`);
      lines.push(`${p}DUTY TIME: ${duty.duration || '--:--'} (report to last on-chocks + ${duty.postMins} min)`);
    });
    return lines;
  }

  function buildIccDayReportData() {
    const ctx = getSummaryDay();
    const day = ctx.day;
    if (!day || !day.sectors.length) return null;
    const CR = window.CrewReportParser;

    let delayedCount = 0;

    const rows = day.sectors.map((sec, idx) => {
      const m = computeDerivedMetrics(sec);
      if (m.isDepDelayed || m.isArrDelayed) delayedCount++;

      // Resolve Dep/Arr Local Time offsets (re-derive if std/sta entered manually)
      let depOff = sec.depTzOffsetMins;
      let arrOff = sec.arrTzOffsetMins;
      if (CR) {
        if (depOff === null && sec.stdLocal && sec.std) {
          depOff = CR.deriveOffsetMinutes(sec.stdLocal, sec.std);
        }
        if (arrOff === null && sec.staLocal && sec.sta) {
          arrOff = CR.deriveOffsetMinutes(sec.staLocal, sec.sta);
        }
      }
      depOff = resolveAirportUtcOffsetMins(sec.depIcao, depOff, sec.date);
      arrOff = resolveAirportUtcOffsetMins(sec.arrIcao, arrOff, sec.date);

      const stdLt = sec.stdLocal || (depOff !== null && sec.std ? CR.utcToLocalHHMM(sec.std, depOff) : sec.std ? `${sec.std}Z` : '--:--');
      const staLt = sec.staLocal || (arrOff !== null && sec.sta ? CR.utcToLocalHHMM(sec.sta, arrOff) : sec.sta ? `${sec.sta}Z` : '--:--');

      const atdLt = sec.out
        ? depOff !== null && CR
          ? CR.utcToLocalHHMM(sec.out, depOff)
          : `${sec.out}Z`
        : '--:--';
      const ataLt = sec.in
        ? arrOff !== null && CR
          ? CR.utcToLocalHHMM(sec.in, arrOff)
          : `${sec.in}Z`
        : '--:--';

      const depIata = sec.depIata || (CR ? CR.resolveIataFromIcao(sec.depIcao) : '') || sec.depIcao || '---';
      const arrIata = sec.arrIata || (CR ? CR.resolveIataFromIcao(sec.arrIcao) : '') || sec.arrIcao || '---';

      const depDly = formatDelayCell(m.depVariance, m.isDepDelayed, sec.depDelayRemarks, sec.depDelayAddl);
      const arrDly = formatDelayCell(m.arrVariance, m.isArrDelayed, sec.arrDelayRemarks, sec.arrDelayAddl, m.isArrConsequential ? CONS_DELAY_TEXT : '');

      return {
        index: idx + 1,
        flightNumber: sec.flightNumber || `SEC ${idx + 1}`,
        sector: `${depIata}-${arrIata}`,
        registration: sec.registration || '--',
        stdLt,
        atdLt,
        stdAtd: `${stdLt} / ${atdLt}`,
        depDelayText: depDly.short,
        depDelay: depDly,
        isDepDelayed: depDly.isDelayed,
        staLt,
        ataLt,
        staAta: `${staLt} / ${ataLt}`,
        arrDelayText: arrDly.short,
        arrDelay: arrDly,
        isArrDelayed: arrDly.isDelayed,
        remarks: String(sec.remarks || '').trim(),
        pax: sec.paxCount !== '' && sec.paxCount !== null && sec.paxCount !== undefined ? String(sec.paxCount) : '--',
        isClosed: Boolean(sec.isClosed)
      };
    });

    // Compile B737 Cabin Crew & Door Positions across the day (with step-down tags & mid-day changes)
    const firstSec = day.sectors[0] || {};
    const firstRoster = Array.isArray(firstSec.cabinCrew) ? firstSec.cabinCrew : [];
    const firstPos = firstSec.cabinPositions || {};
    const slotDefs = (CR && CR.B737_CABIN_POSITIONS) || [];

    const cabinPositionsSummary = slotDefs
      .map((slot) => {
        const id = firstPos[slot.key] || '';
        const member = findCabinMemberById(firstRoster, id);
        if (!member && (slot.key === 'A1' || slot.key === 'A2')) return null;
        return {
          key: slot.key,
          label: slot.label,
          door: slot.door,
          name: member ? member.name : 'Unassigned',
          id: member ? member.id : '',
          stepsDownAfter: member ? member.stepsDownAfter : ''
        };
      })
      .filter(Boolean);

    // Detect any P1-P4 door reassignments on later sectors
    const doorChanges = [];
    for (let i = 1; i < day.sectors.length; i++) {
      const sec = day.sectors[i];
      const prev = day.sectors[i - 1];
      const changes = [];
      for (const slot of ['P1', 'P2', 'P3', 'P4']) {
        const curId = (sec.cabinPositions && sec.cabinPositions[slot]) || '';
        const prevId = (prev.cabinPositions && prev.cabinPositions[slot]) || '';
        if (curId && curId !== prevId) {
          const m = findCabinMemberById(sec.cabinCrew, curId);
          changes.push(`${slot} \u2192 ${m ? m.name : curId}`);
        }
      }
      if (changes.length > 0) {
        doorChanges.push(`${sec.flightNumber || `Sector ${i + 1}`}: ${changes.join(', ')}`);
      }
    }

    const thirdSec = day.sectors.find((sec) => hasThirdCrew(sec));

    return {
      dayNumber: ctx.dayNumber,
      date: day.date || firstSec.date || getTodayUTC(),
      picName: firstSec.picName || (dutyDay && dutyDay.pilotName) || '',
      picStaffNo: firstSec.picStaffNo || (dutyDay && dutyDay.pilotStaffNo) || '',
      foName: firstSec.foName || '',
      foStaffNo: firstSec.foStaffNo || '',
      foRole: firstSec.foRole || 'FO',
      thirdCrew: thirdSec ? thirdCrewLabel(thirdSec) : '',
      iccName: firstSec.iccName || '',
      delayedCount,
      rows,
      cabinPositionsSummary,
      doorChanges,
      duty: ctx.isDuty ? computeDutyTimes(day) : null
    };
  }

  function buildIccDayReportHtml(data) {
    if (!data) {
      return '<p class="field-hint">Upload an iFlightNEO Crew Trip Report PDF on Tab 1 to generate the End-of-Day ICC Delay Report.</p>';
    }

    const metaItems = [
      `<div><span class="icc-meta-label">Date</span><strong class="mono">${escapeHtml(fmtDate(data.date))}</strong></div>`,
      `<div><span class="icc-meta-label">PIC</span><strong>${escapeHtml(data.picName || '--')}${data.picStaffNo ? ` (${escapeHtml(data.picStaffNo)})` : ''}</strong></div>`,
      `<div><span class="icc-meta-label">${escapeHtml(data.foRole || 'FO')}</span><strong>${escapeHtml(data.foName || '--')}${data.foStaffNo ? ` (${escapeHtml(data.foStaffNo)})` : ''}</strong></div>`,
      data.thirdCrew ? `<div><span class="icc-meta-label">Other Crew</span><strong>${escapeHtml(data.thirdCrew)}</strong></div>` : ''
    ].filter(Boolean);

    const cabinHtml = data.cabinPositionsSummary.length
      ? `<div class="icc-cabin-block">
          <div class="icc-sub-title">Cabin Crew</div>
          <div class="icc-cabin-chips">
            ${data.cabinPositionsSummary
              .map(
                (p) => `<div class="icc-cabin-chip">
                  <span class="icc-cabin-pos mono">${escapeHtml(p.label)}</span>
                  <span class="icc-cabin-name">${escapeHtml(p.name)}</span>
                  ${p.stepsDownAfter ? `<span class="cabin-step-badge mono">Off after ${escapeHtml(p.stepsDownAfter)}</span>` : ''}
                </div>`
              )
              .join('')}
          </div>
          ${data.doorChanges.length ? `<div class="icc-door-changes"><strong>Mid-day position updates:</strong> ${escapeHtml(data.doorChanges.join(' | '))}</div>` : ''}
        </div>`
      : '';

    const tableRowsHtml = data.rows
      .map(
        (r) => `<tr>
          <td class="mono"><strong>${escapeHtml(r.flightNumber)}</strong></td>
          <td class="mono">${escapeHtml(r.sector)}</td>
          <td class="mono">${escapeHtml(r.stdAtd)}</td>
          <td class="${r.isDepDelayed ? 'is-delay-cell' : 'is-ontime-cell'}">${delayCellHtml(r.depDelay)}</td>
          <td class="mono">${escapeHtml(r.staAta)}</td>
          <td class="${r.isArrDelayed ? 'is-delay-cell' : 'is-ontime-cell'}">${delayCellHtml(r.arrDelay)}</td>
          <td class="mono" style="text-align:right;">${escapeHtml(r.pax)}</td>
        </tr>`
      )
      .join('');

    return `
      <div class="icc-meta-grid">${metaItems.join('')}</div>
      ${dutyTimeBannerHtml(data.duty, { mode: 'local' })}
      ${cabinHtml}
      <div class="icc-table-wrap">
        <table class="icc-table">
          <thead>
            <tr>
              <th>Flight</th>
              <th>Sector</th>
              <th>STD / ATD (LT)</th>
              <th>Dep Delay &amp; Reason</th>
              <th>STA / ATA (LT)</th>
              <th>Arr Delay &amp; Reason</th>
              <th style="text-align:right;">PAX</th>
            </tr>
          </thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  /** ASR / Commander's Discretion / sector remarks for one sector (shown under its row). */
  function sectorNotes(sec) {
    const notes = [];
    if (sec.asrRaised) notes.push({ label: 'ASR raised', text: String(sec.asrRef || '').trim() || 'Yes' });
    if (sec.ftlDiscretion) notes.push({ label: "Commander's Discretion", text: String(sec.ftlRef || '').trim() || 'Exercised' });
    if (String(sec.remarks || '').trim()) notes.push({ label: 'Remarks', text: String(sec.remarks).trim() });
    return notes;
  }

  /** Per-sector OOOI / block / fuel for every sector of the active duty day, with day totals. */
  function buildDayFlightSummaryData() {
    const day = getSummaryDay().day;
    if (!day || !day.sectors.length) return null;
    const units = new Set();
    const tot = { block: 0, flight: 0, tripKg: 0, blockFuelKg: 0, savedKg: 0, taxiOut: 0, taxiIn: 0, nTaxiOut: 0, nTaxiIn: 0, pax: 0, nBlock: 0, nFlight: 0, nTrip: 0, nBlockFuel: 0, nSaved: 0, nPax: 0, closed: 0, delayed: 0 };
    const toKg = (v, unit) => (unit === 'lbs' ? v * KG_PER_LB : v);

    const rows = day.sectors.map((sec, idx) => {
      const m = computeDerivedMetrics(sec);
      const unit = sec.fuelUnit === 'lbs' ? 'lbs' : 'kg';
      if (m.blockMins !== null) {
        tot.block += m.blockMins;
        tot.nBlock++;
      }
      if (m.flightMins !== null) {
        tot.flight += m.flightMins;
        tot.nFlight++;
      }
      if (m.tripBurn !== null) {
        tot.tripKg += toKg(m.tripBurn, unit);
        tot.nTrip++;
        units.add(unit);
      }
      if (m.blockFuelUsed !== null) {
        tot.blockFuelKg += toKg(m.blockFuelUsed, unit);
        tot.nBlockFuel++;
        units.add(unit);
      }
      // Fuel saved = OFP planned trip fuel - actual trip burn (positive = saved, negative = over plan)
      const saved = m.tripVsPlan !== null && m.tripVsPlan !== undefined ? -m.tripVsPlan : null;
      if (saved !== null) {
        tot.savedKg += toKg(saved, unit);
        tot.nSaved++;
        units.add(unit);
      }
      const pax = intOrNull(String(sec.paxCount));
      if (pax !== null) {
        tot.pax += pax;
        tot.nPax++;
      }
      if (sec.isClosed) tot.closed++;
      if (m.isDepDelayed || m.isArrDelayed) tot.delayed++;
      if (m.taxiOutMins !== null) {
        tot.taxiOut += m.taxiOutMins;
        tot.nTaxiOut++;
      }
      if (m.taxiInMins !== null) {
        tot.taxiIn += m.taxiInMins;
        tot.nTaxiIn++;
      }
      const fuelTxt = (v) => (v !== null && v !== undefined ? `${formatNumber(v)} ${unit.toUpperCase()}` : '--');
      return {
        index: idx + 1,
        flightNumber: sec.flightNumber || `SEC ${idx + 1}`,
        sector: sectorRouteLabel(sec).replace('\u2192', '-'),
        registration: sec.registration || '--',
        out: sec.out || '--:--',
        off: sec.off || '--:--',
        on: sec.on || '--:--',
        in: sec.in || '--:--',
        block: m.blockMins !== null ? formatMinutesHHMM(m.blockMins) : '--:--',
        flight: m.flightMins !== null ? formatMinutesHHMM(m.flightMins) : '--:--',
        taxiOut: m.taxiOutMins !== null ? `${m.taxiOutMins}m` : '--',
        taxiIn: m.taxiInMins !== null ? `${m.taxiInMins}m` : '--',
        notes: sectorNotes(sec),
        saved: saved !== null ? `${saved > 0 ? '+' : ''}${formatNumber(saved)} ${unit.toUpperCase()}` : '--',
        savedSign: saved === null ? 0 : Math.sign(saved),
        pax: pax !== null ? String(pax) : '--',
        status: sec.isClosed ? 'CLOSED' : sec.out ? 'OPEN' : 'PENDING',
        isClosed: Boolean(sec.isClosed)
      };
    });

    // Totals in the common fuel unit; KG if sectors were logged in mixed units
    const totUnit = units.size === 1 ? [...units][0] : 'kg';
    const fromKg = (kg) => (totUnit === 'lbs' ? kg / KG_PER_LB : kg);
    const fuelTot = (kg, n) => (n > 0 ? `${formatNumber(Math.round(fromKg(kg)))} ${totUnit.toUpperCase()}` : '--');

    const ctxDay = getSummaryDay();
    return {
      rows,
      duty: ctxDay.isDuty ? computeDutyTimes(day) : null,
      totals: {
        block: tot.nBlock ? formatMinutesHHMM(tot.block) : '--:--',
        flight: tot.nFlight ? formatMinutesHHMM(tot.flight) : '--:--',
        taxiOut: tot.nTaxiOut ? formatMinutesHHMM(tot.taxiOut) : '--',
        taxiIn: tot.nTaxiIn ? formatMinutesHHMM(tot.taxiIn) : '--',
        saved: tot.nSaved ? `${tot.savedKg > 0 ? '+' : ''}${formatNumber(Math.round(fromKg(tot.savedKg)))} ${totUnit.toUpperCase()}` : '--',
        savedSign: tot.nSaved ? Math.sign(Math.round(tot.savedKg)) : 0,
        nSaved: tot.nSaved,
        pax: tot.nPax ? String(tot.pax) : '--',
        closed: tot.closed,
        delayed: tot.delayed,
        count: rows.length,
        mixedUnits: units.size > 1,
        partial: tot.nBlock < rows.length
      }
    };
  }

  function buildDayFlightSummaryHtml(data) {
    if (!data) return '';
    const t = data.totals;
    const body = data.rows
      .map(
        (r) => `<tr>
          <td class="mono"><strong>${escapeHtml(r.flightNumber)}</strong></td>
          <td class="mono">${escapeHtml(r.sector)}</td>
          <td class="mono">${escapeHtml(r.registration)}</td>
          <td class="mono">${escapeHtml(r.out)} / ${escapeHtml(r.off)}</td>
          <td class="mono">${escapeHtml(r.on)} / ${escapeHtml(r.in)}</td>
          <td class="mono num">${escapeHtml(r.taxiOut)}</td>
          <td class="mono num">${escapeHtml(r.taxiIn)}</td>
          <td class="mono num is-block-inv">${escapeHtml(r.block)}</td>
          <td class="mono num">${escapeHtml(r.flight)}</td>
          <td class="mono num ${r.savedSign > 0 ? 'is-saved' : r.savedSign < 0 ? 'is-over' : ''}">${escapeHtml(r.saved)}</td>
          <td class="mono num">${escapeHtml(r.pax)}</td>
          <td><span class="icc-status${r.isClosed ? ' is-closed' : ''}">${escapeHtml(r.status)}</span></td>
        </tr>${r.notes.length ? `<tr class="icc-remarks-row"><td></td><td colspan="11">${r.notes.map((n) => `<span class="icc-note"><strong>${escapeHtml(n.label)}:</strong> ${escapeHtml(n.text)}</span>`).join('')}</td></tr>` : ''}`
      )
      .join('');
    return `
      ${dutyTimeBannerHtml(data.duty, { mode: 'utc', toggle: true })}
      <div class="icc-table-wrap">
        <table class="icc-table">
          <thead>
            <tr>
              <th>Flight</th><th>Sector</th><th>Reg</th><th>OUT / OFF (Z)</th><th>ON / IN (Z)</th>
              <th class="num">Taxi Out</th><th class="num">Taxi In</th><th class="num is-block-inv">Block</th><th class="num">Flight</th><th class="num">Fuel Saved</th><th class="num">PAX</th><th>Status</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
          <tfoot>
            <tr>
              <td colspan="5">Day total &bull; ${t.closed}/${t.count} closed &bull; ${t.delayed} delayed</td>
              <td class="mono num">${escapeHtml(t.taxiOut)}</td>
              <td class="mono num">${escapeHtml(t.taxiIn)}</td>
              <td class="mono num is-block-inv">${escapeHtml(t.block)}</td>
              <td class="mono num">${escapeHtml(t.flight)}</td>
              <td class="mono num ${t.savedSign > 0 ? 'is-saved' : t.savedSign < 0 ? 'is-over' : ''}">${escapeHtml(t.saved)}</td>
              <td class="mono num">${escapeHtml(t.pax)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="icc-fuel-saved-banner ${t.savedSign > 0 ? 'is-saved' : t.savedSign < 0 ? 'is-over' : ''}">
        <span class="icc-meta-label">Fuel Saved</span>
        <strong class="mono">${escapeHtml(t.saved)}</strong>
      </div>
    `;
  }

  function drawDayFlightSummaryPdf(doc, y, margin, pageW, pageH) {
    const data = buildDayFlightSummaryData();
    if (!data || !data.rows.length) return y;
    const cols = [
      { label: 'Flight', w: 22, k: 'flightNumber' },
      { label: 'Sector', w: 22, k: 'sector' },
      { label: 'Reg', w: 18, k: 'registration' },
      { label: 'OUT / OFF (Z)', w: 28, k: 'outOff' },
      { label: 'ON / IN (Z)', w: 28, k: 'onIn' },
      { label: 'Taxi Out', w: 20, k: 'taxiOut' },
      { label: 'Taxi In', w: 20, k: 'taxiIn' },
      { label: 'Block', w: 20, k: 'block' },
      { label: 'Flight', w: 20, k: 'flight' },
      { label: 'Fuel Saved', w: 30, k: 'saved' },
      { label: 'PAX', w: 18, k: 'pax' },
      { label: 'Status', w: 27, k: 'status' }
    ];
    const rowH = 7;
    const notesRows = data.rows.reduce((n, r) => n + (r.notes.length ? 1 : 0), 0);
    const need = 14 + rowH * (data.rows.length + 2 + notesRows);
    if (y + need > pageH - 12) {
      doc.addPage();
      y = 14;
    } else {
      y += 9;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('ALL SECTORS FLIGHT SUMMARY (UTC)', margin, y);
    y += 3;

    const drawRow = (vals, opts) => {
      if (opts.fill) {
        doc.setFillColor(...opts.fill);
        doc.rect(margin, y, pageW - margin * 2, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, pageW - margin * 2, rowH);
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
      doc.setTextColor(...(opts.color || [15, 23, 42]));
      let x = margin;
      cols.forEach((c, i) => {
        // Block column inverted (dark cell, white bold text) so it stands out
        const inv = c.k === 'block' && !opts.header;
        if (inv) {
          doc.setFillColor(15, 23, 42);
          doc.rect(x, y, c.w, rowH, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(255, 255, 255);
        }
        if (vals[i] !== undefined && vals[i] !== null) doc.text(String(vals[i]), x + 2, y + 4.8);
        if (inv) {
          doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
          doc.setTextColor(...(opts.color || [15, 23, 42]));
        }
        x += c.w;
      });
      y += rowH;
    };

    doc.setFontSize(8.4);
    drawRow(cols.map((c) => c.label), { fill: [15, 23, 42], bold: true, color: [255, 255, 255], header: true });
    data.rows.forEach((r, idx) => {
      const fill = idx % 2 === 1 ? [241, 245, 249] : null;
      if (y + rowH * 2 > pageH - 12) {
        doc.addPage();
        y = 14;
      }
      drawRow(
        [r.flightNumber, r.sector, r.registration, `${r.out} / ${r.off}`, `${r.on} / ${r.in}`, r.taxiOut, r.taxiIn, r.block, r.flight, r.saved, r.pax, r.status],
        { fill }
      );
      if (r.notes.length) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        const txt = r.notes.map((n) => `${n.label}: ${n.text}`).join('   |   ');
        const lines = doc.splitTextToSize(txt, pageW - margin * 2 - cols[0].w - 4);
        const h = Math.max(rowH, lines.length * 3.8 + 3);
        if (fill) {
          doc.setFillColor(...fill);
          doc.rect(margin, y, pageW - margin * 2, h, 'F');
        }
        doc.setDrawColor(203, 213, 225);
        doc.rect(margin, y, pageW - margin * 2, h);
        doc.setTextColor(71, 85, 105);
        doc.text(lines, margin + cols[0].w + 2, y + 4.6);
        y += h;
        doc.setFontSize(8.4);
      }
    });
    const t = data.totals;
    drawRow(['DAY TOTAL', '', '', `${t.closed}/${t.count} closed`, `${t.delayed} delayed`, t.taxiOut, t.taxiIn, t.block, t.flight, t.saved, t.pax, ''], {
      fill: [226, 232, 240],
      bold: true
    });
    return y;
  }

  function renderDaySummary() {
    if (!dom.iccDayBody) return;
    const data = buildIccDayReportData();
    const html = buildIccDayReportHtml(data);
    dom.iccDayBody.innerHTML = html;
    if (dom.dayFlightSummaryBody) dom.dayFlightSummaryBody.innerHTML = buildDayFlightSummaryHtml(buildDayFlightSummaryData());
    if (dom.iccShowModal && !dom.iccShowModal.hidden && dom.iccShowBody) {
      dom.iccShowBody.innerHTML = html;
      dom.iccShowSub.textContent = data ? `${fmtDate(data.date)} \u2022 ${data.rows.length} Sectors` : '';
    }
  }

  function openIccShowModal() {
    if (!dom.iccShowModal || !dom.iccShowBody) return;
    const data = buildIccDayReportData();
    if (!data) {
      showToast('Load a Crew Trip Report first.');
      return;
    }
    dom.iccShowSub.textContent = `${fmtDate(data.date)} \u2022 ${data.rows.length} Sectors (Local Time)`;
    dom.iccShowBody.innerHTML = buildIccDayReportHtml(data);
    dom.iccShowModal.hidden = false;
  }

  function closeIccShowModal() {
    if (dom.iccShowModal) dom.iccShowModal.hidden = true;
  }

  function buildIccPlainText(data) {
    const lines = [];
    lines.push(`DUTY SUMMARY REPORT — ${fmtDate(data.date)}`);
    lines.push(`PIC: ${data.picName || '--'}${data.picStaffNo ? ` (${data.picStaffNo})` : ''} | FO: ${data.foName || '--'}${data.thirdCrew ? ` | Other: ${data.thirdCrew}` : ''}`);
    const dutyLines = dutyTimePlainLines(data.duty);
    if (dutyLines.length) {
      lines.push('');
      dutyLines.forEach((l) => lines.push(l));
    }
    if (data.cabinPositionsSummary.length) {
      lines.push('');
      lines.push('CABIN CREW:');
      data.cabinPositionsSummary.forEach((p) => {
        const off = p.stepsDownAfter ? ` [Off after ${p.stepsDownAfter}]` : '';
        lines.push(`  ${p.label}: ${p.name}${off}`);
      });
      if (data.doorChanges.length) {
        lines.push(`  Mid-day updates: ${data.doorChanges.join(' | ')}`);
      }
    }
    lines.push('');
    lines.push('SECTORS (LOCAL TIME):');
    data.rows.forEach((r) => {
      lines.push(`${r.index}. ${r.flightNumber} (${r.sector}) | PAX: ${r.pax}`);
      lines.push(`   STD/ATD: ${r.stdAtd} | Dep: ${r.depDelayText}`);
      lines.push(`   STA/ATA: ${r.staAta} | Arr: ${r.arrDelayText}`);
      sectorNotes(getSummaryDay().sectors[r.index - 1] || {}).forEach((n) => lines.push(`   ${n.label}: ${n.text}`));
    });
    return lines.join('\n');
  }

  /* ========================================================================
     History Range Summary: summarise closed duties between two UTC dates
     (duty totals, block / flight, delays, duty time, rolling FTL duty hours).
     ======================================================================== */
  function historyDutyDays() {
    const days = [];
    buildHistoryEntries().forEach((entry) => {
      const recs = entry.type === 'duty' ? entry.records : [entry.record];
      if (!recs || !recs.length) return;
      const sectors = recs.map((r) => Object.assign(createBlankFlightState(), JSON.parse(JSON.stringify(r))));
      const ctxOf = (k) => (recs.find((r) => r[k]) || {})[k] || '';
      const report = ctxOf('dutyReportLocal');
      days.push({
        date: sectors[0].date || '',
        label: entry.type === 'duty' ? entry.dutyLabel || '' : '',
        reportLocal: report,
        reportEstimated: !report,
        fleet: ctxOf('dutyFleet') || 'B737',
        base: ctxOf('dutyBase'),
        sectors
      });
    });
    return days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  }

  function isoAddDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }

  function summariseDutyDay(day) {
    const duty = computeDutyTime(day, 'FC');
    let block = 0;
    let flight = 0;
    let delayed = 0;
    let timed = 0;
    const flights = day.sectors.map((sec) => {
      const m = computeDerivedMetrics(sec);
      if (Number.isFinite(m.blockMins) && isValidHHMM(sec.out) && isValidHHMM(sec.in)) {
        block += m.blockMins;
        timed++;
      }
      if (Number.isFinite(m.flightMins) && isValidHHMM(sec.off) && isValidHHMM(sec.on)) flight += m.flightMins;
      if (m.isDepDelayed || m.isArrDelayed) delayed++;
      return `${sec.flightNumber || '----'} ${(sec.depIata || sec.depIcao || '---')}-${(sec.arrIata || sec.arrIcao || '---')}`;
    });
    const f = duty && duty.ftl && duty.ftl.ok ? duty.ftl : null;
    return {
      date: day.date,
      label: day.label,
      flights,
      sectors: day.sectors.length,
      timedSectors: timed,
      blockMins: block,
      flightMins: flight,
      delayed,
      reportLocal: duty ? duty.reportLocal : '',
      reportEst: !!(duty && duty.reportNote && /^est/.test(duty.reportNote)),
      endLocal: duty ? duty.endLocal : '',
      dutyMins: duty && Number.isFinite(duty.durationMins) ? duty.durationMins : null,
      maxFdpMins: f ? f.allowableFdpMins : null,
      fdpMarginMins: f ? f.fdpMarginMins : null
    };
  }

  function buildRangeSummary(fromIso, toIso) {
    const all = historyDutyDays().map(summariseDutyDay);
    const rows = all.filter((r) => r.date >= fromIso && r.date <= toIso);
    const tot = { duties: rows.length, sectors: 0, block: 0, flight: 0, duty: 0, delayed: 0, est: 0, noDuty: 0, overFdp: 0 };
    rows.forEach((r) => {
      tot.sectors += r.sectors;
      tot.block += r.blockMins;
      tot.flight += r.flightMins;
      tot.delayed += r.delayed;
      if (r.dutyMins !== null) tot.duty += r.dutyMins;
      else tot.noDuty++;
      if (r.reportEst) tot.est++;
      if (r.fdpMarginMins !== null && r.fdpMarginMins < 0) tot.overFdp++;
    });
    // Peak rolling duty hours for windows ending inside the range (uses all History, OM-A 7.5 cumulative limits)
    const dutyByDate = new Map();
    all.forEach((r) => {
      if (r.dutyMins !== null) dutyByDate.set(r.date, (dutyByDate.get(r.date) || 0) + r.dutyMins);
    });
    // Ground duties (training, standby, office) from loaded rosters: not in History, but count as duty
    const rosterGround = rosterGroundByDate();
    rosterGround.forEach((mins, date) => dutyByDate.set(date, (dutyByDate.get(date) || 0) + mins));
    const windowSum = (endIso, n) => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += dutyByDate.get(isoAddDays(endIso, -i)) || 0;
      return sum;
    };
    const peaks = { d7: { mins: 0, end: '' }, d14: { mins: 0, end: '' }, d28: { mins: 0, end: '' } };
    for (let d = fromIso, guard = 0; d <= toIso && guard < 800; d = isoAddDays(d, 1), guard++) {
      [['d7', 7], ['d14', 14], ['d28', 28]].forEach(([k, n]) => {
        const v = windowSum(d, n);
        if (v > peaks[k].mins) peaks[k] = { mins: v, end: d };
      });
    }
    const lim = window.FTL ? window.FTL.LIMITS.cumulative.FC : null;
    const rosterCovers = !!(window.RosterEngine && window.RosterEngine.coversDates(isoAddDays(fromIso, -27), toIso));
    return { fromIso, toIso, rows, tot, peaks, lim, rosterCovers, rosterGroundMins: [...rosterGround.values()].reduce((n, v) => n + v, 0), otp: tot.sectors ? Math.round(((tot.sectors - tot.delayed) / tot.sectors) * 100) : null };
  }

  const fmtHM = (mins) => (Number.isFinite(mins) ? formatMinutesHHMM(Math.max(0, Math.round(mins))) : '--:--');

  function rangeSummaryHtml(S) {
    if (!S.rows.length) {
      return `<p class="field-hint">No closed duties in History between ${escapeHtml(fmtDate(S.fromIso))} and ${escapeHtml(fmtDate(S.toIso))}.</p>`;
    }
    const t = S.tot;
    const peak = (k, label, limit) => {
      const p = S.peaks[k];
      const over = limit && p.mins > limit;
      return `<div class="rs-tile${over ? ' is-over' : ''}"><span class="icc-meta-label">${label}</span><strong class="mono">${fmtHM(p.mins)}</strong><span class="duty-time-sub">${limit ? `limit ${fmtHM(limit)}` : ''}${p.end ? ` • to ${escapeHtml(fmtDate(p.end))}` : ''}${over ? `<br>Over: OM-A ${LIMIT_RULES[k][0]}` : ''}</span></div>`;
    };
    const rowsHtml = S.rows
      .map(
        (r) => `<tr${r.fdpMarginMins !== null && r.fdpMarginMins < 0 ? ' class="is-over"' : ''}>
          <td class="mono">${escapeHtml(fmtDate(r.date))}</td>
          <td>${r.flights.map((x) => `<span class="rs-flt mono">${escapeHtml(x)}</span>`).join('')}</td>
          <td class="mono">${escapeHtml(r.reportLocal || '--:--')}${r.reportEst ? '<span class="rs-est">est</span>' : ''}</td>
          <td class="mono">${escapeHtml(r.endLocal || '--:--')}</td>
          <td class="mono num rs-duty">${fmtHM(r.dutyMins)}</td>
          <td class="mono num">${r.maxFdpMins !== null ? fmtHM(r.maxFdpMins) : '--:--'}</td>
          <td class="mono num is-block-inv">${fmtHM(r.blockMins)}</td>
          <td class="mono num">${fmtHM(r.flightMins)}</td>
          <td class="mono num">${r.delayed}/${r.sectors}</td>
        </tr>`
      )
      .join('');
    return `
      <div class="rs-tiles">
        <div class="rs-tile"><span class="icc-meta-label">Duties</span><strong class="mono">${t.duties}</strong><span class="duty-time-sub">${t.sectors} sector${t.sectors === 1 ? '' : 's'}</span></div>
        <div class="rs-tile is-duty"><span class="icc-meta-label">Duty Time</span><strong class="mono">${fmtHM(t.duty)}</strong><span class="duty-time-sub">${t.est ? `${t.est} est. report` : 'report → IN + post-flight'}</span></div>
        <div class="rs-tile is-block"><span class="icc-meta-label">Block</span><strong class="mono">${fmtHM(t.block)}</strong><span class="duty-time-sub">Flight ${fmtHM(t.flight)}</span></div>
        <div class="rs-tile"><span class="icc-meta-label">On-Time</span><strong class="mono">${S.otp === null ? '--' : `${S.otp}%`}</strong><span class="duty-time-sub">${t.delayed} delayed sector${t.delayed === 1 ? '' : 's'}</span></div>
      </div>
      <div class="rs-sub-head">Peak rolling duty (flight crew limits, OM-A 7.5)</div>
      <div class="rs-tiles">
        ${peak('d7', 'Any 7 days', S.lim && S.lim.d7)}
        ${peak('d14', 'Any 14 days', S.lim && S.lim.d14)}
        ${peak('d28', 'Any 28 days', S.lim && S.lim.d28)}
      </div>
      <div class="icc-table-wrap">
        <table class="icc-table rs-table">
          <thead><tr><th>Date (UTC)</th><th>Flights</th><th>Report LT</th><th>End LT</th><th class="num">Duty</th><th class="num">Max FDP</th><th class="num is-block-inv">Block</th><th class="num">Flight</th><th class="num">Delay</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot><tr><td colspan="4">Total • ${t.duties} dut${t.duties === 1 ? 'y' : 'ies'}</td><td class="mono num">${fmtHM(t.duty)}</td><td></td><td class="mono num is-block-inv">${fmtHM(t.block)}</td><td class="mono num">${fmtHM(t.flight)}</td><td class="mono num">${t.delayed}/${t.sectors}</td></tr></tfoot>
        </table>
      </div>
      <div class="icc-footnote">${S.rosterCovers ? 'Rolling duty includes ground duties from the loaded roster (ROST). Flights not closed in History are not in the duty rows above.' : 'Counts only flights closed in FltSumm History — standby, positioning, training or duties not logged here are excluded, so rolling totals can be understated. Load the monthly roster (ROST) to include ground duties.'}${t.est ? ' "est" = report time estimated from first STD (flight closed before v69).' : ''}${t.overFdp ? ` ${t.overFdp} dut${t.overFdp === 1 ? 'y' : 'ies'} exceeded Max FDP (red).` : ''}</div>`;
  }

  function rangeSummaryText(S) {
    const t = S.tot;
    const L = [`DUTY RANGE SUMMARY — ${fmtDate(S.fromIso)} to ${fmtDate(S.toIso)}`];
    if (!S.rows.length) {
      L.push('No closed duties in this range.');
      return L.join('\n');
    }
    L.push(`DUTIES: ${t.duties} | SECTORS: ${t.sectors} | DUTY: ${fmtHM(t.duty)} | BLOCK: ${fmtHM(t.block)} | FLIGHT: ${fmtHM(t.flight)}`);
    L.push(`ON-TIME: ${S.otp === null ? '--' : `${S.otp}%`} (${t.delayed} delayed)`);
    L.push(`PEAK DUTY 7D ${fmtHM(S.peaks.d7.mins)} | 14D ${fmtHM(S.peaks.d14.mins)} | 28D ${fmtHM(S.peaks.d28.mins)}`);
    L.push('');
    S.rows.forEach((r) => {
      L.push(`${fmtDate(r.date)}  ${r.flights.join(' / ')}`);
      L.push(`  RPT ${r.reportLocal || '--:--'}${r.reportEst ? ' (est)' : ''} LT  END ${r.endLocal || '--:--'} LT  DUTY ${fmtHM(r.dutyMins)}  BLOCK ${fmtHM(r.blockMins)}  FLT ${fmtHM(r.flightMins)}  DLY ${r.delayed}/${r.sectors}`);
    });
    L.push('');
    L.push('History-only: excludes duties not logged in FltSumm.');
    return L.join('\n');
  }

  let rangeSummaryCurrent = null;

  function rangePreset(kind) {
    const today = getTodayUTC();
    const [y, m] = today.split('-').map(Number);
    if (kind === '7') return [isoAddDays(today, -6), today];
    if (kind === '28') return [isoAddDays(today, -27), today];
    if (kind === 'month') return [`${today.slice(0, 7)}-01`, today];
    if (kind === 'lastmonth') {
      const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return [first, last];
    }
    const dates = historyDutyDays().map((d) => d.date);
    return [dates[0] || today, dates[dates.length - 1] || today];
  }

  function renderRangeSummary() {
    const from = document.getElementById('rs-from');
    const to = document.getElementById('rs-to');
    const out = document.getElementById('rs-result');
    if (!from || !to || !out) return;
    let a = from.value;
    let b = to.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) {
      out.innerHTML = '<p class="field-hint">Pick a From and To date.</p>';
      rangeSummaryCurrent = null;
      return;
    }
    if (a > b) [a, b] = [b, a];
    rangeSummaryCurrent = buildRangeSummary(a, b);
    out.innerHTML = rangeSummaryHtml(rangeSummaryCurrent);
    const ftlBtn = document.getElementById('btn-rs-ftl');
    if (ftlBtn) ftlBtn.textContent = `Load into SETT 5A (to ${fmtDate(b)})`;
  }

  function openRangeSummary() {
    const modal = document.getElementById('range-summary-modal');
    if (!modal) return;
    const from = document.getElementById('rs-from');
    const to = document.getElementById('rs-to');
    if (!from.value || !to.value) {
      const [a, b] = rangePreset('28');
      from.value = a;
      to.value = b;
    }
    modal.hidden = false;
    renderRangeSummary();
  }

  async function copyRangeSummary() {
    if (!rangeSummaryCurrent) return;
    const text = rangeSummaryText(rangeSummaryCurrent);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Duty range summary copied.');
    } catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Duty range summary copied.');
    }
  }

  function exportRangeSummaryPDF(_loaded) {
    if (!rangeSummaryCurrent) return;
    if (_loaded !== true && !(window.jspdf && window.jspdf.jsPDF) && window.OFPParser && window.OFPParser.loadLib) {
      window.OFPParser.loadLib('jspdf').then(() => exportRangeSummaryPDF(true));
      return;
    }
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast('jsPDF unavailable offline — use Copy Text.');
      return;
    }
    const S = rangeSummaryCurrent;
    const t = S.tot;
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    let y = 14;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text('DUTY RANGE SUMMARY', margin, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`${fmtDate(S.fromIso)} to ${fmtDate(S.toIso)} (UTC dates)`, margin, y);
    y += 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`DUTIES ${t.duties}   SECTORS ${t.sectors}   DUTY ${fmtHM(t.duty)}   BLOCK ${fmtHM(t.block)}   FLIGHT ${fmtHM(t.flight)}   ON-TIME ${S.otp === null ? '--' : `${S.otp}%`}`, margin, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lim = S.lim || {};
    doc.text(`Peak rolling duty: 7D ${fmtHM(S.peaks.d7.mins)}${lim.d7 ? ` / ${fmtHM(lim.d7)}` : ''}   14D ${fmtHM(S.peaks.d14.mins)}${lim.d14 ? ` / ${fmtHM(lim.d14)}` : ''}   28D ${fmtHM(S.peaks.d28.mins)}${lim.d28 ? ` / ${fmtHM(lim.d28)}` : ''}`, margin, y);
    y += 6;
    const cols = [
      { l: 'Date', w: 22 }, { l: 'Flights', w: 100 }, { l: 'Report LT', w: 22 }, { l: 'End LT', w: 20 },
      { l: 'Duty', w: 20 }, { l: 'Max FDP', w: 22 }, { l: 'Block', w: 22, inv: true }, { l: 'Flight', w: 22 }, { l: 'Delay', w: 23 }
    ];
    const rowH = 7;
    const draw = (vals, opt = {}) => {
      if (y + rowH > pageH - 12) {
        doc.addPage();
        y = 14;
      }
      if (opt.fill) {
        doc.setFillColor(...opt.fill);
        doc.rect(margin, y, pageW - margin * 2, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, pageW - margin * 2, rowH);
      let x = margin;
      cols.forEach((c, i) => {
        const inv = c.inv && !opt.header;
        if (inv) {
          doc.setFillColor(15, 23, 42);
          doc.rect(x, y, c.w, rowH, 'F');
        }
        doc.setFont('helvetica', opt.bold || inv ? 'bold' : 'normal');
        doc.setTextColor(...(inv ? [255, 255, 255] : opt.color || [15, 23, 42]));
        const v = String(vals[i] === undefined || vals[i] === null ? '' : vals[i]);
        doc.text(doc.splitTextToSize(v, c.w - 3)[0] || '', x + 2, y + 4.8);
        x += c.w;
      });
      y += rowH;
    };
    doc.setFontSize(8.2);
    draw(cols.map((c) => c.l), { fill: [15, 23, 42], color: [255, 255, 255], bold: true, header: true });
    S.rows.forEach((r, i) => {
      const over = r.fdpMarginMins !== null && r.fdpMarginMins < 0;
      draw(
        [fmtDate(r.date), r.flights.join(' / '), `${r.reportLocal || '--:--'}${r.reportEst ? ' est' : ''}`, r.endLocal || '--:--', fmtHM(r.dutyMins), r.maxFdpMins !== null ? fmtHM(r.maxFdpMins) : '--:--', fmtHM(r.blockMins), fmtHM(r.flightMins), `${r.delayed}/${r.sectors}`],
        { fill: i % 2 ? [241, 245, 249] : null, color: over ? [185, 28, 28] : null }
      );
    });
    draw(['TOTAL', `${t.duties} duties`, '', '', fmtHM(t.duty), '', fmtHM(t.block), fmtHM(t.flight), `${t.delayed}/${t.sectors}`], { fill: [226, 232, 240], bold: true });
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('History-only: excludes standby, positioning, training and any duty not logged in FltSumm. Max FDP assumes acclimatised.', margin, y);
    doc.save(`${S.fromIso.replace(/-/g, '')}-${S.toIso.replace(/-/g, '')}_Duty_Range_Summary.pdf`);
  }

  /* ---- Range summary -> SETT 5A cumulative fields ---- */
  /**
   * Prior duty / flying totals for a duty AFTER the range's To date.
   * Windows end on the To date (inclusive): N whole days, one day more than strictly
   * needed for a duty on To+1, so the figure errs high (conservative).
   * Flying hours = block time; 12 months = the 12 calendar months before To's month.
   */
  function rangeFtlTotals(toIso) {
    const all = historyDutyDays().map(summariseDutyDay);
    rosterGroundByDate().forEach((mins, date) => all.push({ date, dutyMins: mins, blockMins: 0 }));
    const sumBetween = (fromIso, endIso, key) =>
      all.filter((r) => r.date >= fromIso && r.date <= endIso).reduce((n, r) => n + (Number.isFinite(r[key]) ? r[key] : 0), 0);
    const [y, m] = toIso.split('-').map(Number);
    const m12From = new Date(Date.UTC(y - 1, m - 1, 1)).toISOString().slice(0, 10);
    const m12To = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
    return {
      d7: sumBetween(isoAddDays(toIso, -6), toIso, 'dutyMins'),
      d14: sumBetween(isoAddDays(toIso, -13), toIso, 'dutyMins'),
      d28: sumBetween(isoAddDays(toIso, -27), toIso, 'dutyMins'),
      fh28: sumBetween(isoAddDays(toIso, -27), toIso, 'blockMins'),
      fh12: sumBetween(m12From, m12To, 'blockMins'),
      m12From,
      m12To
    };
  }

  function rangeLoadIntoFtl() {
    if (!rangeSummaryCurrent || !dom.ftlForm) return;
    const toIso = rangeSummaryCurrent.toIso;
    const T = rangeFtlTotals(toIso);
    ftlSetField('d7', fmtHM(T.d7));
    ftlSetField('d14', fmtHM(T.d14));
    ftlSetField('d28', fmtHM(T.d28));
    ftlSetField('fh28', fmtHM(T.fh28));
    ftlSetField('fh12', fmtHM(T.fh12));
    ftlSave();
    renderFtl();
    if (dom.ftlLoadStatus) {
      dom.ftlLoadStatus.textContent = `Cumulative from History up to ${fmtDate(toIso)} (12 months: ${fmtDate(T.m12From)}–${fmtDate(T.m12To)}). History-only — add any duty not logged in FltSumm.`;
    }
    const modal = document.getElementById('range-summary-modal');
    if (modal) modal.hidden = true;
    closeHistoryDrawer();
    switchTab('settings');
    const panel = document.getElementById('panel-settings-ftl');
    if (panel) {
      if (panel.classList.contains('is-collapsed')) {
        const btn = panel.querySelector('.panel-collapse-btn');
        if (btn) btn.click();
      }
      setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
    showToast(`SETT 5A: 7d ${fmtHM(T.d7)} • 14d ${fmtHM(T.d14)} • 28d ${fmtHM(T.d28)} loaded.`);
  }

  /* ---- Share History to another device (iOS share sheet: AirDrop, Messages, Mail, Files) ---- */
  const HISTORY_SHARE_TYPE = 'fltsumm-history';

  /* ---- Roster (roster.js) bridge helpers ---- */
  function rosterGroundByDate() {
    try {
      return window.RosterEngine ? window.RosterEngine.groundDutyByUtcDate() : new Map();
    } catch (err) {
      return new Map();
    }
  }

  function rosterShareCrewNames() {
    try {
      return !!(window.RosterEngine && window.RosterEngine.rules().shareCrewNames);
    } catch (err) {
      return false;
    }
  }

  /** Colleagues' names / staff numbers out of a History record (PIC kept: usually the device owner). */
  function stripCrewNames(rec) {
    const out = Object.assign({}, rec);
    ['foName', 'foStaffNo', 'iccName', 'iccStaffNo', 'thirdCrewName', 'thirdCrewStaffNo'].forEach((k) => {
      if (k in out) out[k] = '';
    });
    out.cabinCrew = [];
    if (out.cabinPositions && typeof out.cabinPositions === 'object') out.cabinPositions = Object.fromEntries(Object.keys(out.cabinPositions).map((k) => [k, '']));
    out.cabinPositionsReassign = [];
    return out;
  }

  /* ---- Bridge for sync.js (device sync through the user's private GitHub repository) ---- */
  const SYNC_CREW_FIELDS = ['picName', 'picStaffNo', 'picLicence', 'foName', 'foStaffNo', 'iccName', 'iccStaffNo', 'thirdCrewName', 'thirdCrewStaffNo'];

  /** Copy without other people's names. The PIC is the device owner except when the owner rode as OBS. */
  function syncStrip(rec) {
    const out = stripCrewNames(rec);
    if ('picLicence' in out) out.picLicence = '';
    if (out.ownerDuty === 'OBS') {
      ['picName', 'picStaffNo'].forEach((k) => {
        if (k in out) out[k] = '';
      });
    }
    return out;
  }

  /** Synced version of a flight, keeping crew names this device already has where the synced one has none. */
  function syncKeepNames(rec, cur) {
    if (!cur) return rec;
    const out = Object.assign({}, rec);
    SYNC_CREW_FIELDS.forEach((k) => {
      if (k in out && !out[k] && cur[k]) out[k] = cur[k];
    });
    ['cabinCrew', 'cabinPositionsReassign'].forEach((k) => {
      if (Array.isArray(out[k]) && !out[k].length && Array.isArray(cur[k]) && cur[k].length) out[k] = cur[k];
    });
    if (out.cabinPositions && cur.cabinPositions) {
      out.cabinPositions = Object.fromEntries(Object.keys(out.cabinPositions).map((k) => [k, out.cabinPositions[k] || cur.cabinPositions[k] || '']));
    }
    return out;
  }

  function initDeviceSync() {
    if (!window.FltSync) return;
    window.FltSync.init({
      history: () => historyRecords,
      setHistory: (list) => {
        const before = historyRecords;
        historyRecords = list.map(slimHistoryRecord).sort((a, b) => String(b.closedAt || '').localeCompare(String(a.closedAt || '')));
        if (saveHistory()) return true;
        historyRecords = before;
        return false;
      },
      slim: slimHistoryRecord,
      strip: syncStrip,
      keepNames: syncKeepNames,
      reload: () => {
        loadSettings();
        syncSettingsUI();
        loadPAPrefs();
        loadAirportNames();
        loadLogbookPrefs();
        loadMsSettings();
        renderSopSettings();
        if (!isEditingPA) renderPACard();
        if (window.RosterEngine) window.RosterEngine.loadStore();
        if (window.RosterApp) window.RosterApp.refresh();
        renderLimitChip();
      },
      idbGet,
      idbPut,
      idbDelete,
      toast: showToast,
      onStatus: () => refreshAlerts(),
      openPanel: () => {
        switchTab('settings', { scroll: false });
        const panel = document.getElementById('panel-settings-sync');
        if (!panel) return;
        const body = panel.querySelector('.panel-body');
        const toggle = panel.querySelector('.panel-header button[aria-expanded="false"]');
        if (body && toggle) toggle.click();
        panel.scrollIntoView({ block: 'start' });
      }
    }).catch((err) => console.warn('Sync init failed:', err));
  }

  function utcMsNear(dateIso, hhmm, refMs) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso || '') || !isValidHHMM(hhmm)) return null;
    const [y, m, d] = dateIso.split('-').map(Number);
    let ms = Date.UTC(y, m - 1, d) + hhmmToMinutes(hhmm) * 60000;
    if (Number.isFinite(refMs)) {
      while (ms < refMs - 12 * 3600000) ms += 86400000;
      while (ms > refMs + 24 * 3600000) ms -= 86400000;
    }
    return ms;
  }

  function sectorCrewList(sec) {
    const list = [];
    const add = (id, name, rank, role, icc) => {
      const sid = String(id || '').trim();
      if (!sid && !String(name || '').trim()) return;
      if (sid && list.some((p) => p.id === sid)) return;
      list.push({ id: sid, name: String(name || '').trim(), rank: rank || '', role, icc: !!icc });
    };
    add(sec.picStaffNo, sec.picName, 'CAPT', 'deck');
    add(sec.foStaffNo, sec.foName, sec.foRole || 'FO', 'deck');
    if (sec.thirdCrewShown || sec.thirdCrewStaffNo) add(sec.thirdCrewStaffNo, sec.thirdCrewName, sec.thirdCrewRank || '', 'deck');
    add(sec.iccStaffNo, sec.iccName, 'ICC', 'cabin', true);
    (Array.isArray(sec.cabinCrew) ? sec.cabinCrew : []).forEach((c) => add(c.id, c.name, c.rank, 'cabin', c.isIcc));
    return list.filter((p) => p.id);
  }

  /** History in the shape roster.js matches against: UTC instants for STD / OUT / IN, duty report / end. */
  function rosterHistoryDuties() {
    return historyDutyDays().map((day) => {
      const duty = computeDutyTime(day, 'FC');
      const sectors = day.sectors.map((sec) => {
        const dateIso = sec.date || day.date;
        const stdMs = utcMsNear(dateIso, sec.std, null);
        const outMs = utcMsNear(dateIso, sec.out, stdMs);
        let inMs = utcMsNear(dateIso, sec.in, Number.isFinite(outMs) ? outMs : stdMs);
        if (Number.isFinite(inMs) && Number.isFinite(outMs)) while (inMs <= outMs) inMs += 86400000;
        let staMs = utcMsNear(dateIso, sec.sta, stdMs);
        if (Number.isFinite(staMs) && Number.isFinite(stdMs)) while (staMs <= stdMs) staMs += 86400000;
        const m = computeDerivedMetrics(sec);
        return {
          flt: sec.flightNumber,
          ref: sec.recordId,
          wt: sec.ownerDuty || '',
          dep: sec.depIata || sec.depIcao,
          arr: sec.arrIata || sec.arrIcao,
          stdMs,
          staMs,
          outMs,
          inMs,
          blockMins: Number.isFinite(outMs) && Number.isFinite(inMs) ? Math.round((inMs - outMs) / 60000) : Number.isFinite(m.blockMins) ? m.blockMins : null,
          crew: sectorCrewList(sec)
        };
      });
      return {
        date: day.date,
        reportMs: duty && Number.isFinite(duty.reportMs) ? duty.reportMs : null,
        reportEst: !!(duty && duty.reportNote && /^est/.test(duty.reportNote)),
        endMs: duty && Number.isFinite(duty.endMs) && !duty.isPlanned ? duty.endMs : null,
        sectors
      };
    });
  }

  /** Staff numbers that belong to the device owner (most frequent PIC in History, Duty Day pilot). */
  function rosterOwnerStaffNos() {
    const ids = [];
    if (dutyDay && dutyDay.pilotStaffNo) ids.push(String(dutyDay.pilotStaffNo));
    const count = new Map();
    historyRecords.forEach((r) => r && r.picStaffNo && count.set(String(r.picStaffNo), (count.get(String(r.picStaffNo)) || 0) + 1));
    let best = '';
    count.forEach((n, id) => {
      if (!best || n > count.get(best)) best = id;
    });
    if (best && count.get(best) >= Math.max(2, historyRecords.length * 0.5)) ids.push(best);
    return ids;
  }

  /** SETT 5A: cumulative hours before the duty in the calculator (or the next rostered duty). */
  function ftlLoadRosterCumulative({ quiet = false } = {}) {
    if (!window.RosterEngine || !dom.ftlForm) return false;
    const E = window.RosterEngine;
    const store = E.loadStore();
    const hasRoster = Object.keys(store.rosters || {}).length > 0;
    let refMs = null;
    let label = '';
    const ctx = getSummaryDay();
    if (ctx && ctx.isDuty && ctx.day && ctx.day.sectors.length) {
      const duty = computeDutyTime(ctx.day, 'FC');
      if (duty && Number.isFinite(duty.reportMs)) {
        refMs = duty.reportMs;
        label = `duty ${fmtDate(ctx.day.date)}`;
      }
    }
    if (refMs === null && hasRoster) {
      const next = E.nextDuty(Date.now());
      if (next) {
        refMs = next.reportMs;
        label = `next rostered duty ${fmtDate(next.date)}`;
      }
    }
    if (refMs === null) {
      if (!quiet && dom.ftlLoadStatus) dom.ftlLoadStatus.textContent = 'No duty to measure from — load a Crew Trip Report or a roster (ROST) first.';
      return false;
    }
    const T = E.cumulativeBefore(refMs);
    const fmtHM = (mins) => formatMinutesHHMM(Math.max(0, Math.round(Number(mins) || 0)));
    ftlSetField('d7', fmtHM(T.d7));
    ftlSetField('d14', fmtHM(T.d14));
    ftlSetField('d28', fmtHM(T.d28));
    ftlSetField('fh28', fmtHM(T.fh28));
    ftlSetField('fh12', fmtHM(T.fh12));
    ftlSave();
    renderFtl();
    if (dom.ftlLoadStatus) {
      const gaps = ['d7', 'd14', 'd28'].filter((k) => !T.complete[k]).map((k) => k.slice(1) + 'D');
      dom.ftlLoadStatus.textContent = `Cumulative before ${label}: ${hasRoster ? 'Roster + History' : 'History only'}${gaps.length ? ` • ${gaps.join(' / ')} window reaches before the first loaded roster — may be understated` : ''}. 12-month flying counts only what is logged or rostered here.`;
    }
    return true;
  }

  function historyRecordsInRange(fromIso, toIso) {
    if (!fromIso) return historyRecords.slice();
    // Keep whole duties together: a duty is in range when its first sector's date is
    const firstDate = new Map();
    historyRecords.forEach((r) => {
      const gid = r.dutyGroupId || `single_${r.recordId}`;
      const d = r.date || '';
      if (!firstDate.has(gid) || d < firstDate.get(gid)) firstDate.set(gid, d);
    });
    return historyRecords.filter((r) => {
      const d = firstDate.get(r.dutyGroupId || `single_${r.recordId}`) || '';
      return d >= fromIso && d <= toIso;
    });
  }

  async function shareHistory(fromIso, toIso) {
    const recs = historyRecordsInRange(fromIso, toIso);
    if (!recs.length) {
      showToast('Nothing to share — no closed flights in History for this selection.');
      return;
    }
    const payload = {
      type: HISTORY_SHARE_TYPE,
      version: 1,
      exportedAt: new Date().toISOString(),
      range: fromIso ? { from: fromIso, to: toIso } : null,
      records: recs.map((r) => (rosterShareCrewNames() ? slimHistoryRecord(r) : stripCrewNames(slimHistoryRecord(r))))
    };
    const tag = fromIso ? `${fromIso.replace(/-/g, '')}-${toIso.replace(/-/g, '')}` : getTodayUTC().replace(/-/g, '');
    const name = `FltSumm_History_${tag}.json`;
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const label = `${recs.length} flight${recs.length === 1 ? '' : 's'}${rosterShareCrewNames() ? '' : ', crew names left out (SETT 5E)'}`;
    let file = null;
    try {
      file = new File([blob], name, { type: 'application/json' });
    } catch (err) {
      file = null;
    }
    if (file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({ files: [file], title: 'FltSumm History', text: `FltSumm History (${label}) — open FltSumm on the other device: History › Import.` });
        showToast(`Shared ${label}.`);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    // Fallback: save the file (then AirDrop / Files it manually)
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Share sheet unavailable — saved ${name} (${label}). Send it from Files.`);
  }

  function importHistoryFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data = null;
      try {
        data = JSON.parse(String(reader.result || ''));
      } catch (err) {
        data = null;
      }
      const recs = data && data.type === HISTORY_SHARE_TYPE && Array.isArray(data.records) ? data.records : null;
      if (!recs) {
        showToast('Not a FltSumm History file.');
        return;
      }
      const valid = recs.filter((r) => r && typeof r === 'object' && r.recordId && r.isClosed);
      const byId = new Map(historyRecords.map((r, i) => [r.recordId, i]));
      let added = 0;
      let updated = 0;
      let same = 0;
      const incoming = [];
      valid.forEach((r) => {
        if (!byId.has(r.recordId)) {
          incoming.push(r);
          added++;
          return;
        }
        const cur = historyRecords[byId.get(r.recordId)];
        if (String(r.closedAt || '') > String(cur.closedAt || '')) updated++;
        else same++;
      });
      if (!added && !updated) {
        showToast(`Nothing new — all ${valid.length} flight${valid.length === 1 ? '' : 's'} already in History.`);
        return;
      }
      const from = data.exportedAt ? ` (sent ${fmtDate(data.exportedAt.slice(0, 10))})` : '';
      const ok = window.confirm(
        `Import FltSumm History${from}?\n\n• ${added} new flight${added === 1 ? '' : 's'}\n• ${updated} newer version${updated === 1 ? '' : 's'} of flights you have\n• ${same} already up to date (skipped)\n\nNothing in your History is deleted.`
      );
      if (!ok) return;
      valid.forEach((r) => {
        if (byId.has(r.recordId)) {
          const i = byId.get(r.recordId);
          if (String(r.closedAt || '') > String(historyRecords[i].closedAt || '')) historyRecords[i] = slimHistoryRecord(r);
        }
      });
      incoming.forEach((r) => {
        convertRecordToKg(r);
        historyRecords.push(slimHistoryRecord(r));
      });
      historyRecords.sort((a, b) => String(b.closedAt || '').localeCompare(String(a.closedAt || '')));
      if (saveHistory()) showToast(`Imported ${added} new, ${updated} updated.`);
    };
    reader.onerror = () => showToast('Could not read that file.');
    reader.readAsText(file);
  }

  function bindHistoryShare() {
    const shareBtn = document.getElementById('btn-history-share');
    const importBtn = document.getElementById('btn-history-import');
    const input = document.getElementById('history-import-input');
    const syncModal = document.getElementById('sync-modal');
    const syncBtn = document.getElementById('btn-history-sync');
    const closeSync = () => {
      if (syncModal) syncModal.hidden = true;
    };
    if (syncBtn && syncModal) syncBtn.addEventListener('click', () => (syncModal.hidden = false));
    if (syncModal) {
      syncModal.addEventListener('click', (e) => {
        if (e.target.closest('[data-sync-close]')) closeSync();
      });
    }
    if (shareBtn) shareBtn.addEventListener('click', () => {
      closeSync();
      shareHistory();
    });
    if (importBtn && input) importBtn.addEventListener('click', () => {
      closeSync();
      input.click();
    });
    if (input) {
      input.addEventListener('change', () => {
        importHistoryFile(input.files && input.files[0]);
        input.value = '';
      });
    }
    const rsShare = document.getElementById('btn-rs-share');
    if (rsShare) rsShare.addEventListener('click', () => rangeSummaryCurrent && shareHistory(rangeSummaryCurrent.fromIso, rangeSummaryCurrent.toIso));
    const rsFtl = document.getElementById('btn-rs-ftl');
    if (rsFtl) rsFtl.addEventListener('click', rangeLoadIntoFtl);
  }

  /* ========================================================================
     Pilot logbook export (month): PDF + CSV. A personal copy to check the company eLOGBOOK against.
     Hours logged = block time. Capacity is never guessed for LT (line training) sectors: the user
     says once what LT means for them, and can change any sector.
     ======================================================================== */
  const LOGBOOK_KEY = 'fltsumm_logbook_v1';
  const LB_CAPS = ['P1', 'P1US', 'P2', 'OBS'];
  let lbPrefs = { basis: 'local', lt: '', crew: true, roster: false, caps: {} };
  let lbCurrent = null;

  function loadLogbookPrefs() {
    const p = readJsonKey(LOGBOOK_KEY);
    if (!p || typeof p !== 'object') return;
    lbPrefs = {
      basis: p.basis === 'utc' ? 'utc' : 'local',
      lt: LB_CAPS.includes(p.lt) ? p.lt : '',
      crew: p.crew !== false,
      roster: !!p.roster,
      caps: p.caps && typeof p.caps === 'object' ? p.caps : {}
    };
  }

  function saveLogbookPrefs() {
    try {
      localStorage.setItem(LOGBOOK_KEY, JSON.stringify(lbPrefs));
    } catch (err) {
      showToast('Could not save logbook choices (storage full?).');
    }
  }

  function lbAircraftType(code) {
    const c = String(code || '').toUpperCase().replace(/T$/, '');
    if (/^(738|73H|B738|B737|737)$/.test(c)) return 'B738';
    if (/^(7M8|B38M|38M)$/.test(c)) return 'B38M';
    const wide = c.match(/^A?(332|333|339|359)$/);
    return wide ? `A${wide[1]}` : c;
  }

  /** Every sector up to now: closed flights from History, plus rostered ones not closed here. */
  function logbookSectors() {
    const E = window.RosterEngine;
    const now = Date.now();
    let timeline = [];
    let owner = null;
    try {
      const store = E.loadStore();
      timeline = E.buildTimeline(now);
      const months = Object.keys(store.rosters || {}).sort();
      owner = months.length ? store.rosters[months[months.length - 1]].owner : null;
    } catch (err) {
      console.warn('Logbook: roster unavailable', err);
    }
    const ownIds = new Set(rosterOwnerStaffNos());
    if (owner && owner.staffNo) ownIds.add(String(owner.staffNo));
    const byRef = new Map();
    timeline.forEach((d) => d.sectors.forEach((s) => s.mine && s.mine.ref && byRef.set(s.mine.ref, { d, s })));
    const icaoOf = (iata) => (window.CrewReportParser ? window.CrewReportParser.resolveIcaoFromIata(iata) : '') || '';
    const iataOf = (icao) => (airportInfo(icao) || {}).iata || icao || '';
    const localDate = (ms, icao) => {
      const off = resolveAirportUtcOffsetMins(icao, null, new Date(ms).toISOString().slice(0, 10));
      return new Date(ms + (Number.isFinite(off) ? off : 0) * 60000).toISOString().slice(0, 10);
    };
    const rows = [];
    const cap = (row) => {
      const set = lbPrefs.caps[row.key];
      if (LB_CAPS.includes(set)) return set;
      if (row.wt === 'OBS') return 'OBS';
      if (row.wt === 'LT') return lbPrefs.lt;
      if (row.own === 'other') return 'OBS';
      if (row.own === 'fo') return 'P2';
      if (row.own === 'pic') return 'P1';
      if (row.wt === 'OP' && owner && /^(CAPT|CPT)$/.test(owner.rank || '')) return 'P1';
      if (row.wt === 'OP' && owner && /^(FO|SFO|SO)$/.test(owner.rank || '')) return 'P2';
      return '';
    };
    const finish = (row) => {
      row.dateUtc = new Date(row.depMs).toISOString().slice(0, 10);
      row.dateLocal = localDate(row.depMs, row.depIcao);
      row.cap = cap(row);
      rows.push(row);
    };
    historyRecords.forEach((r) => {
      if (!r) return;
      const depMs = utcMsNear(r.date, r.out || r.std, null);
      if (!Number.isFinite(depMs)) return;
      const hit = byRef.get(r.recordId);
      const m = computeDerivedMetrics(r);
      const mine = (id) => id && ownIds.has(String(id));
      const own = mine(r.picStaffNo) ? 'pic' : mine(r.foStaffNo) ? 'fo' : mine(r.thirdCrewStaffNo) ? 'other' : '';
      const crew = [[r.picStaffNo, r.picName], [r.foStaffNo, r.foName], [r.thirdCrewStaffNo, r.thirdCrewName]].filter(([id, n]) => n && !mine(id)).map(([, n]) => n);
      const issues = [];
      if (!r.registration) issues.push('no registration');
      if (!isValidHHMM(r.out) || !isValidHHMM(r.in)) issues.push('OUT / IN missing');
      if (!isValidHHMM(r.off) || !isValidHHMM(r.on)) issues.push('OFF / ON missing');
      if (hit) hit.s.flags.filter((f) => /vs company|diverted/.test(f.text)).forEach((f) => issues.push(f.text));
      finish({
        key: r.recordId, src: 'closed', depMs, flt: r.flightNumber || '', reg: r.registration || '',
        type: lbAircraftType((hit && hit.s.ac) || r.dutyFleet), depIcao: r.depIcao || '', dep: r.depIata || iataOf(r.depIcao), arr: r.arrIata || iataOf(r.arrIcao),
        out: r.out || '', off: r.off || '', on: r.on || '', in: r.in || '',
        block: isValidHHMM(r.out) && isValidHHMM(r.in) ? m.blockMins : null, flight: isValidHHMM(r.off) && isValidHHMM(r.on) ? m.flightMins : null,
        wt: (hit && hit.s.wt) || r.ownerDuty || '', own, crew, issues
      });
    });
    timeline.forEach((d) => {
      if (d.kind !== 'flight' || d.historyOnly) return;
      d.sectors.forEach((s) => {
        if (s.mine || s.status === 'cancelled') return;
        const t = s.companyTimes || { depMs: s.rosterDepMs, arrMs: s.rosterArrMs };
        if (!Number.isFinite(t.depMs) || !Number.isFinite(t.arrMs) || t.arrMs > now) return;
        const hh = (ms) => new Date(ms).toISOString().slice(11, 16);
        const depIcao = icaoOf(s.dep);
        finish({
          key: s.key, src: s.companyTimes ? 'roster actual' : 'roster plan', depMs: t.depMs, flt: s.flt, reg: '', type: lbAircraftType(s.ac),
          depIcao, dep: s.dep, arr: s.arr, out: hh(t.depMs), off: '', on: '', in: hh(t.arrMs), block: Math.round((t.arrMs - t.depMs) / 60000), flight: null,
          wt: s.wt || '', own: '', crew: [], issues: ['not closed in the app']
        });
      });
    });
    rows.sort((a, b) => a.depMs - b.depMs);
    return { rows, owner };
  }

  function buildLogbook(month) {
    const { rows, owner } = logbookSectors();
    const dateOf = (r) => (lbPrefs.basis === 'utc' ? r.dateUtc : r.dateLocal);
    rows.forEach((r) => (r.date = dateOf(r)));
    const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort().reverse();
    const mk = months.includes(month) ? month : months[0] || '';
    const inMonth = rows.filter((r) => r.date.slice(0, 7) === mk);
    const open = inMonth.filter((r) => r.src !== 'closed');
    const list = inMonth.filter((r) => lbPrefs.roster || r.src === 'closed');
    const seen = new Map();
    list.forEach((r) => {
      const k = `${r.flt}|${r.dep}|${r.dateUtc}`;
      if (seen.has(k)) r.issues.push('duplicate');
      seen.set(k, true);
    });
    const tot = { sectors: list.length, block: 0, flight: 0, P1: 0, P1US: 0, P2: 0, unset: 0, unsetMins: 0, obs: 0 };
    list.forEach((r) => {
      if (r.cap === 'OBS') {
        tot.obs++;
        return;
      }
      const b = Number.isFinite(r.block) ? r.block : 0;
      tot.block += b;
      tot.flight += Number.isFinite(r.flight) ? r.flight : 0;
      if (r.cap) tot[r.cap] += b;
      else {
        tot.unset++;
        tot.unsetMins += b;
      }
    });
    const holder = owner && owner.name ? owner : { name: '', staffNo: '' };
    return { month: mk, months, list, open, tot, holder, issues: list.filter((r) => r.issues.some((x) => x !== 'not closed in the app')) };
  }

  const lbMonthLabel = (mk) => (mk ? `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+mk.slice(5) - 1]} ${mk.slice(0, 4)}` : '');
  /** Short list of the rostered flights still to close, by date. */
  const lbOpenList = (open) => {
    const names = open.slice(0, 6).map((r) => `${r.flt} (${+r.date.slice(8)}/${+r.date.slice(5, 7)})`);
    return names.join(', ') + (open.length > 6 ? ` and ${open.length - 6} more` : '');
  };
  const lbHM = (m) => (Number.isFinite(m) ? formatMinutesHHMM(m) : '');

  function renderLogbook() {
    const box = document.getElementById('lb-body');
    const sel = document.getElementById('lb-month');
    if (!box || !sel) return;
    const L = buildLogbook(sel.value);
    lbCurrent = L;
    sel.innerHTML = L.months.map((m) => `<option value="${m}"${m === L.month ? ' selected' : ''}>${lbMonthLabel(m)}</option>`).join('') || '<option value="">No flights yet</option>';
    document.getElementById('lb-basis').value = lbPrefs.basis;
    document.getElementById('lb-lt').value = lbPrefs.lt;
    document.getElementById('lb-crew').checked = lbPrefs.crew;
    document.getElementById('lb-roster').checked = lbPrefs.roster;
    ['btn-lb-pdf', 'btn-lb-csv'].forEach((id) => (document.getElementById(id).disabled = !L.list.length));
    const t = L.tot;
    const warn = [];
    if (t.unset) warn.push(`${t.unset} sector${t.unset === 1 ? ' has' : 's have'} no capacity (${lbHM(t.unsetMins)}). ${L.list.some((r) => !r.cap && r.wt === 'LT') ? 'Choose what LT means for you above, or set each sector.' : 'Set each one below.'}`);
    if (L.open.length) warn.push(`${L.open.length} rostered sector${L.open.length === 1 ? ' is' : 's are'} not closed in the app: ${lbOpenList(L.open)}. ${lbPrefs.roster ? 'Included below with roster times; the flight-time total covers closed flights only.' : 'Left out of the export.'}`);
    if (L.issues.length) warn.push(`${L.issues.length} sector${L.issues.length === 1 ? ' needs' : 's need'} checking (marked below).`);
    const tile = (l, v, c) => `<div class="rs-tile ${c || ''}"><span class="icc-meta-label">${l}</span><strong class="mono">${v}</strong></div>`;
    box.innerHTML = `${warn.length ? `<ul class="lb-warn">${warn.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : L.list.length ? '<p class="lb-ok">Nothing missing for this month.</p>' : ''}
      <div class="rs-tiles">${tile('Sectors', `${t.sectors}${t.obs ? ` (${t.obs} OBS)` : ''}`)}${tile('Block', lbHM(t.block), 'is-block')}${tile('P1', lbHM(t.P1))}${tile('P1US', lbHM(t.P1US))}${tile('P2', lbHM(t.P2))}${tile('Flight', lbHM(t.flight))}</div>
      ${
        L.list.length
          ? `<div class="icc-table-wrap"><table class="icc-table lb-table"><thead><tr><th>Date</th><th>Flight</th><th>Route</th><th>Aircraft</th><th>OUT–IN (UTC)</th><th class="num">Block</th><th>Capacity</th></tr></thead><tbody>${L.list
              .map(
                (r) => `<tr><td class="mono">${fmtDate(r.date)}</td><td class="mono">${escapeHtml(r.flt)}${r.wt ? `<span class="lb-sub">${escapeHtml(r.wt)}</span>` : ''}</td><td class="mono">${escapeHtml(r.dep)}-${escapeHtml(r.arr)}</td><td class="mono">${escapeHtml(r.reg || '--')}<span class="lb-sub">${escapeHtml(r.type)}</span></td><td class="mono">${r.out || '--:--'}–${r.in || '--:--'}${r.issues.length ? `<span class="lb-sub is-warn">${escapeHtml(r.issues.join(' • '))}</span>` : ''}</td><td class="mono num">${lbHM(r.block) || '--'}</td><td><select class="input-control lb-cap${r.cap ? '' : ' is-unset'}" data-lb-cap="${escapeHtml(r.key)}" aria-label="Capacity ${escapeHtml(r.flt)} ${fmtDate(r.date)}"><option value=""${r.cap ? '' : ' selected'}>?</option>${LB_CAPS.map((c) => `<option${c === r.cap ? ' selected' : ''}>${c}</option>`).join('')}</select></td></tr>`
              )
              .join('')}</tbody></table></div>`
          : '<p class="field-hint">No closed flights in this month. Close flights in the app, or tick the box above to use roster times.</p>'
      }`;
  }

  function logbookCells(r) {
    const c = (k) => (r.cap === k ? lbHM(r.block) : '');
    const remarks = [r.src === 'closed' ? '' : r.src === 'roster actual' ? 'ROSTER ACT' : 'ROSTER PLAN', r.cap === 'OBS' ? 'OBS' : r.wt === 'LT' ? 'LT' : '', r.cap ? '' : 'CAPACITY?'].filter(Boolean).join(' ');
    return [r.flt, r.type, r.reg, r.dep, r.arr, r.out, r.off, r.on, r.in, r.cap === 'OBS' ? '' : lbHM(r.block), r.cap === 'OBS' ? '' : lbHM(r.flight), c('P1'), c('P1US'), c('P2'), lbPrefs.crew ? r.crew.join(' / ') : '', remarks];
  }

  const lbDateHead = () => (lbPrefs.basis === 'utc' ? 'Date (UTC)' : 'Date (local dep)');
  const lbFileName = (ext) => `FltSumm_Logbook_${lbCurrent.month}.${ext}`;

  function logbookCsv() {
    const L = lbCurrent;
    const q = (v) => {
      let s = String(v === null || v === undefined ? '' : v);
      if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = [lbDateHead(), 'Flight', 'Type', 'Registration', 'From', 'To', 'OUT UTC', 'OFF UTC', 'ON UTC', 'IN UTC', 'Block', 'Flight time', 'P1', 'P1US', 'P2', 'Crew', 'Remarks'];
    const t = L.tot;
    const rows = L.list.map((r) => [r.date, ...logbookCells(r)]);
    rows.push(['TOTAL', `${t.sectors} sectors`, '', '', '', '', '', '', '', '', lbHM(t.block), lbHM(t.flight), lbHM(t.P1), lbHM(t.P1US), lbHM(t.P2), '', t.unset ? `${lbHM(t.unsetMins)} without capacity` : '']);
    return `\ufeff${[head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')}\r\n`;
  }

  async function exportLogbookCsv() {
    if (!lbCurrent || !lbCurrent.list.length) return;
    const name = lbFileName('csv');
    const blob = new Blob([logbookCsv()], { type: 'text/csv' });
    let file = null;
    try {
      file = new File([blob], name, { type: 'text/csv' });
    } catch (err) {
      file = null;
    }
    if (file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Saved ${name}.`);
  }

  function exportLogbookPdf(_loaded) {
    if (!lbCurrent || !lbCurrent.list.length) return;
    if (_loaded !== true && !(window.jspdf && window.jspdf.jsPDF) && window.OFPParser && window.OFPParser.loadLib) {
      window.OFPParser.loadLib('jspdf').then(() => exportLogbookPdf(true), () => showToast('PDF library unavailable offline. Use the spreadsheet.'));
      return;
    }
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast('PDF library unavailable offline. Use the spreadsheet.');
      return;
    }
    const L = lbCurrent;
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const X = 12;
    const widths = [21, 16, 12, 18, 11, 11, 13, 13, 13, 13, 14, 14, 14, 14, 14, 40, 22];
    const heads = ['Date', 'Flight', 'Type', 'Reg', 'From', 'To', 'OUT', 'OFF', 'ON', 'IN', 'Block', 'Flight', 'P1', 'P1US', 'P2', 'Crew', 'Remarks'];
    const rowH = 6;
    let y = 0;
    const draw = (vals, o = {}) => {
      if (o.fill) {
        doc.setFillColor(...o.fill);
        doc.rect(X, y, W - X * 2, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(X, y, W - X * 2, rowH);
      doc.setFont('helvetica', o.bold ? 'bold' : 'normal');
      doc.setTextColor(...(o.color || [15, 23, 42]));
      let x = X;
      widths.forEach((w, i) => {
        const v = String(vals[i] || '');
        let size = 7.8;
        doc.setFontSize(size);
        if (heads[i] === 'Crew' && v.includes(' / ')) {
          doc.setFontSize(5.6);
          v.split(' / ').slice(0, 2).forEach((n, k) => doc.text(doc.splitTextToSize(n, w - 2)[0], x + 1.2, y + 2.5 + k * 2.4));
          x += w;
          return;
        }
        while (size > 5 && doc.getTextWidth(v) > w - 2) doc.setFontSize((size -= 0.4));
        doc.text(doc.getTextWidth(v) > w - 2 ? doc.splitTextToSize(v, w - 2)[0] : v, x + 1.2, y + 4.1);
        x += w;
      });
      y += rowH;
    };
    const header = () => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(15, 23, 42);
      doc.text(`PILOT FLYING RECORD - ${lbMonthLabel(L.month).toUpperCase()}`, X, 14);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(`${[L.holder.name, L.holder.staffNo].filter(Boolean).join('  |  ')}${L.holder.name ? '  |  ' : ''}${lbDateHead()}, times UTC, hours logged = block time`, X, 19.5);
      y = 23;
      draw(heads, { fill: [15, 23, 42], color: [255, 255, 255], bold: true });
    };
    const totals = (label, rows) => {
      const s = { n: rows.length, block: 0, flight: 0, P1: 0, P1US: 0, P2: 0 };
      rows.forEach((r) => {
        if (r.cap === 'OBS') return;
        s.block += r.block || 0;
        s.flight += r.flight || 0;
        if (r.cap) s[r.cap] += r.block || 0;
      });
      draw([label, `${s.n} sect`, '', '', '', '', '', '', '', '', lbHM(s.block), lbHM(s.flight), lbHM(s.P1), lbHM(s.P1US), lbHM(s.P2)], { fill: [226, 232, 240], bold: true });
    };
    const perPage = Math.floor((H - 29 - 20 - rowH * 2) / rowH);
    const pages = [];
    for (let i = 0; i < L.list.length; i += perPage) pages.push(L.list.slice(i, i + perPage));
    pages.forEach((rows, pi) => {
      if (pi) doc.addPage();
      header();
      rows.forEach((r, i) => draw([fmtDate(r.date), ...logbookCells(r)], { fill: i % 2 ? [241, 245, 249] : null, color: r.cap ? null : [185, 28, 28] }));
      if (pages.length > 1) totals(`PAGE ${pi + 1}`, rows);
      if (pi === pages.length - 1) totals('MONTH', L.list);
      const notes = [];
      if (L.tot.unset) notes.push(`${L.tot.unset} sectors (${lbHM(L.tot.unsetMins)}) have no capacity set.`);
      if (L.open.length) notes.push(lbPrefs.roster ? `${L.open.length} sectors use roster times (see Remarks); the flight-time total covers closed flights only.` : `${L.open.length} rostered sectors not closed in the app are left out: ${lbOpenList(L.open)}.`);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(185, 28, 28);
      if (notes.length) doc.text(doc.splitTextToSize(notes.join(' '), W - X * 2).slice(0, 2), X, H - 14);
      doc.setTextColor(71, 85, 105);
      doc.text(`Personal copy. Not the certified logbook (OM-A 5.1.7: company Pilot eLOGBOOK).     Page ${pi + 1} of ${pages.length}`, X, H - 6);
    });
    doc.save(lbFileName('pdf'));
    showToast(`Logbook PDF exported (${L.list.length} sectors).`);
  }

  function bindLogbook() {
    const modal = document.getElementById('logbook-modal');
    const btn = document.getElementById('btn-history-logbook');
    if (!modal || !btn) return;
    btn.addEventListener('click', () => {
      renderLogbook();
      modal.hidden = false;
    });
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-lb-close]')) modal.hidden = true;
    });
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        modal.hidden = true;
      }
    });
    modal.addEventListener('change', (e) => {
      const el = e.target;
      const key = el.getAttribute('data-lb-cap');
      if (key) {
        if (el.value) lbPrefs.caps[key] = el.value;
        else delete lbPrefs.caps[key];
      } else if (el.id === 'lb-basis') lbPrefs.basis = el.value;
      else if (el.id === 'lb-lt') lbPrefs.lt = el.value;
      else if (el.id === 'lb-crew') lbPrefs.crew = el.checked;
      else if (el.id === 'lb-roster') lbPrefs.roster = el.checked;
      saveLogbookPrefs();
      const top = modal.querySelector('.rs-panel').scrollTop;
      renderLogbook();
      modal.querySelector('.rs-panel').scrollTop = top;
    });
    document.getElementById('btn-lb-pdf').addEventListener('click', () => exportLogbookPdf());
    document.getElementById('btn-lb-csv').addEventListener('click', exportLogbookCsv);
  }

  function bindRangeSummary() {
    const modal = document.getElementById('range-summary-modal');
    if (!modal) return;
    const btn = document.getElementById('btn-history-summary');
    if (btn) btn.addEventListener('click', openRangeSummary);
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-rs-close]')) {
        modal.hidden = true;
        return;
      }
      const pre = e.target.closest('[data-rs-preset]');
      if (pre) {
        const [a, b] = rangePreset(pre.getAttribute('data-rs-preset'));
        document.getElementById('rs-from').value = a;
        document.getElementById('rs-to').value = b;
        renderRangeSummary();
      }
    });
    ['rs-from', 'rs-to'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', renderRangeSummary);
    });
    document.getElementById('btn-rs-copy').addEventListener('click', copyRangeSummary);
    document.getElementById('btn-rs-pdf').addEventListener('click', () => exportRangeSummaryPDF());
  }

  async function copyIccDayReportText() {
    const data = buildIccDayReportData();
    if (!data) {
      showToast('No Duty Day loaded.');
      return;
    }
    const text = buildIccPlainText(data);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('ICC Delay Report copied — ready to paste into WhatsApp / Notes.');
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast('ICC Delay Report copied.');
      }
    } catch (err) {
      showToast('Unable to copy automatically — open Show ICC to share.');
    }
  }

  function exportIccDayReportPDF(_loaded) {
    if (_loaded !== true && !(window.jspdf && window.jspdf.jsPDF) && window.OFPParser && window.OFPParser.loadLib) {
      window.OFPParser.loadLib('jspdf').then(() => exportIccDayReportPDF(true));
      return;
    }
    const data = buildIccDayReportData();
    if (!data) {
      showToast('No Duty Day loaded.');
      return;
    }

    const jspdfNS = window.jspdf;
    if (!jspdfNS || !jspdfNS.jsPDF) {
      showToast('jsPDF unavailable offline — opening Show ICC view.');
      openIccShowModal();
      return;
    }

    const { jsPDF } = jspdfNS;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth(); // 297mm
    const margin = 12;
    let y = 14;

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text('DUTY SUMMARY REPORT', margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    y += 5.5;
    doc.text(`Date: ${fmtDate(data.date)}`, margin, y);

    y += 5;
    doc.text(
      `PIC: ${data.picName || '--'}${data.picStaffNo ? ` (${data.picStaffNo})` : ''}     FO: ${data.foName || '--'}${data.foStaffNo ? ` (${data.foStaffNo})` : ''}${data.thirdCrew ? `     Other: ${data.thirdCrew}` : ''}`,
      margin,
      y
    );

    // Duty Time: Reporting & End Duty highlighted (flight crew, plus cabin crew when shown)
    if (data.duty && data.duty.length && data.duty[0].reportLocal) {
      const multiDuty = data.duty.length > 1;
      data.duty.forEach((du) => {
        y += 4;
        const boxH = 9;
        const boxW = pageW - margin * 2;
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(217, 119, 6);
        doc.rect(margin, y, boxW, boxH, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.6);
        doc.setTextColor(120, 53, 15);
        const lead = multiDuty ? (du.crew === 'CC' ? 'CC ' : 'FC ') : '';
        const seg = boxW / 4;
        doc.text(`${lead}REPORTING: ${du.reportLocal} LT (${du.reportUtc || '--:--'}Z)`, margin + 3, y + 6);
        doc.text(`END DUTY${du.isPlanned ? ' (PLANNED)' : ''}: ${du.endLocal || '--:--'} LT (${du.endUtc || '--:--'}Z)`, margin + seg + 3, y + 6);
        doc.setTextColor(15, 23, 42);
        doc.text(`DUTY TIME: ${du.duration || '--:--'}`, margin + seg * 2 + 3, y + 6);
        if (du.ftl && du.ftl.ok && window.FTL) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(157, 23, 77);
          doc.setFontSize(8.6);
          doc.text(`MAX FDP ${window.FTL.fmt(du.ftl.allowableFdpMins)}  LATEST ON-CHOCK ${du.latestOnLocal || '--:--'} LT`, margin + seg * 3 + 3, y + 6);
        }
        y += boxH;
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(71, 85, 105);
    }

    // Reports raised across the duty (ASR / Commander's Discretion)
    {
      const secs = getSummaryDay().sectors;
      const asr = secs.filter((sc) => sc.asrRaised).map((sc) => `${sc.flightNumber || '?'}${sc.asrRef ? ` (${sc.asrRef})` : ''}`);
      const cd = secs.filter((sc) => sc.ftlDiscretion).map((sc) => `${sc.flightNumber || '?'}${sc.ftlRef ? ` (${sc.ftlRef})` : ''}`);
      y += 5;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(asr.length || cd.length ? 190 : 71, asr.length || cd.length ? 24 : 85, asr.length || cd.length ? 93 : 105);
      doc.text(`ASR raised: ${asr.length ? asr.join(', ') : 'Nil'}     Commander's Discretion: ${cd.length ? cd.join(', ') : 'Nil'}`, margin, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
    }

    // Cabin Crew Working Positions
    if (data.cabinPositionsSummary.length) {
      y += 7;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text('Cabin Crew', margin, y);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(30, 41, 59);
      const colW = (pageW - margin * 2) / 3;
      data.cabinPositionsSummary.forEach((p, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = margin + col * colW;
        const cy = y + row * 5.2;
        const off = p.stepsDownAfter ? ` [Off after ${p.stepsDownAfter}]` : '';
        doc.text(`${p.label}: ${p.name}${off}`, cx, cy);
      });
      y += Math.ceil(data.cabinPositionsSummary.length / 3) * 5.2 + 2;
      if (data.doorChanges.length) {
        doc.setFontSize(8.2);
        doc.setTextColor(146, 64, 14);
        doc.text(`Mid-day position updates: ${data.doorChanges.join(' | ')}`, margin, y);
        y += 5;
      }
    }

    // Table Header (Exact Requested Columns)
    y += 4;
    const cols = [
      { label: 'Flight', w: 22 },
      { label: 'Sector', w: 24 },
      { label: 'STD / ATD (LT)', w: 32 },
      { label: 'Dep Delay & Reason', w: 69 },
      { label: 'STA / ATA (LT)', w: 32 },
      { label: 'Arr Delay & Reason', w: 69 },
      { label: 'PAX', w: 25 }
    ];

    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, pageW - margin * 2, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(255, 255, 255);
    let x = margin;
    cols.forEach((c) => {
      doc.text(c.label, x + 2, y + 5.1);
      x += c.w;
    });
    y += 7.5;

    // Table Rows
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    const pageH = doc.internal.pageSize.getHeight();
    data.rows.forEach((r, idx) => {
      const depLines = doc.splitTextToSize(r.depDelayText, cols[3].w - 4);
      const arrLines = doc.splitTextToSize(r.arrDelayText, cols[5].w - 4);
      const remLines = [];
      const lineCount = Math.max(1, depLines.length, arrLines.length);
      const rowH = Math.max(8.5, lineCount * 4.5 + 3.5) + remLines.length * 4.2;
      if (y + rowH > pageH - 14) {
        doc.addPage();
        y = 14;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(241, 245, 249);
        doc.rect(margin, y, pageW - margin * 2, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, pageW - margin * 2, rowH);

      let cx = margin;
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.text(r.flightNumber, cx + 2, y + 5.2);
      cx += cols[0].w;

      doc.setFont('helvetica', 'normal');
      doc.text(r.sector, cx + 2, y + 5.2);
      cx += cols[1].w;

      doc.text(r.stdAtd, cx + 2, y + 5.2);
      cx += cols[2].w;

      doc.setTextColor(r.isDepDelayed ? 190 : 21, r.isDepDelayed ? 24 : 128, r.isDepDelayed ? 93 : 61);
      doc.text(depLines, cx + 2, y + 5.2);
      cx += cols[3].w;

      doc.setTextColor(15, 23, 42);
      doc.text(r.staAta, cx + 2, y + 5.2);
      cx += cols[4].w;

      doc.setTextColor(r.isArrDelayed ? 190 : 21, r.isArrDelayed ? 24 : 128, r.isArrDelayed ? 93 : 61);
      doc.text(arrLines, cx + 2, y + 5.2);
      cx += cols[5].w;

      doc.setTextColor(15, 23, 42);
      doc.text(r.pax, cx + 2, y + 5.2);

      if (remLines.length) {
        doc.setTextColor(71, 85, 105);
        doc.text(remLines, margin + cols[0].w + 2, y + Math.max(8.5, lineCount * 4.5 + 3.5) - 0.5);
        doc.setTextColor(15, 23, 42);
      }

      y += rowH;
    });

    y = drawDayFlightSummaryPdf(doc, y, margin, pageW, pageH);

    // Footer
    y += 7;
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated by FltSumm EFB (${getCurrentUTCHHMM()}Z) — ICC table in Local Time (LT); flight summary in UTC.`,
      margin,
      y
    );

    const filename = `${(data.date || getTodayUTC()).replace(/[^0-9-]/g, '')}_Duty_Summary_Report.pdf`;
    doc.save(filename);
    showToast(`Exported ${filename}`);
  }

  /* ========================================================================
     Event Listeners
     ======================================================================== */
  function markFieldEdited(fieldKey) {
    if (state.fieldSources && state.fieldSources[fieldKey]) {
      state.fieldSources[fieldKey] = 'edited';
      updateFieldSourceBadges();
    }
  }

  function bindEvents() {
    // Theme toggle
    dom.btnThemeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // New Sector
    dom.btnNewFlight.addEventListener('click', handleNewSector);

    // History Drawer controls
    dom.btnOpenHistory.addEventListener('click', openHistoryDrawer);
    dom.btnCloseHistory.addEventListener('click', closeHistoryDrawer);
    dom.drawerBackdrop.addEventListener('click', closeHistoryDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dom.historyDrawer.classList.contains('is-open')) {
        closeHistoryDrawer();
      }
    });

    if (dom.btnClearHistory) dom.btnClearHistory.addEventListener('click', clearHistory);
    if (dom.btnEraseAll) dom.btnEraseAll.addEventListener('click', eraseAllData);

    if (dom.btnHistoryEditMode) {
      dom.btnHistoryEditMode.addEventListener('click', () => {
        setHistoryEditMode(!historyEditMode);
      });
    }
    if (dom.btnHistoryEditDone) {
      dom.btnHistoryEditDone.addEventListener('click', () => {
        setHistoryEditMode(false);
      });
    }
    if (dom.btnHistoryCombine) {
      dom.btnHistoryCombine.addEventListener('click', combineSelectedHistoryFlights);
    }

    dom.historyList.addEventListener('change', (e) => {
      const cb = e.target;
      if (!cb || cb.type !== 'checkbox') return;
      const recId = cb.getAttribute('data-history-select-id');
      const dutyId = cb.getAttribute('data-history-select-duty');
      if (recId) {
        if (cb.checked) selectedHistoryIds.add(recId);
        else selectedHistoryIds.delete(recId);
        updateHistoryEditUI();
      } else if (dutyId) {
        const recs = historyRecords.filter((r) => r.dutyGroupId === dutyId);
        recs.forEach((r) => {
          if (cb.checked) selectedHistoryIds.add(r.recordId);
          else selectedHistoryIds.delete(r.recordId);
        });
        updateHistoryEditUI();
      }
    });

    dom.historyList.addEventListener('click', async (e) => {
      if (e.target.closest('input[type="checkbox"]')) return;
      const toggleDutyCard = (gid) => {
        if (!gid) return;
        const card = dom.historyList.querySelector(`.history-duty-card[data-duty-id="${CSS.escape(gid)}"]`);
        if (expandedHistoryDutyIds.has(gid)) expandedHistoryDutyIds.delete(gid);
        else expandedHistoryDutyIds.add(gid);
        const isOpen = expandedHistoryDutyIds.has(gid);
        if (card) {
          card.classList.toggle('is-collapsed', !isOpen);
          const tBtn = card.querySelector('.history-duty-toggle');
          if (tBtn) tBtn.setAttribute('aria-expanded', String(isOpen));
        }
      };

      const btn = e.target.closest('[data-history-action]');
      if (!btn) {
        const head = e.target.closest('[data-history-duty-head]');
        if (head && !historyEditMode) {
          toggleDutyCard(head.getAttribute('data-history-duty-head'));
        }
        return;
      }
      if (btn.getAttribute('data-history-action') === 'show-more') {
        historyShownCount += HISTORY_PAGE_SIZE;
        renderHistoryDrawerList();
        return;
      }
      const action = btn.getAttribute('data-history-action');
      const dutyId = btn.getAttribute('data-duty-id');
      const recId = btn.getAttribute('data-id');

      if (action === 'toggle-duty' && dutyId) {
        toggleDutyCard(dutyId);
        return;
      }

      if (action === 'load-duty' && dutyId) {
        loadHistoryDuty(dutyId, { exportPdf: false });
        return;
      }
      if (action === 'pdf-duty' && dutyId) {
        loadHistoryDuty(dutyId, { exportPdf: true });
        return;
      }
      if (action === 'rename-duty' && dutyId) {
        renameHistoryDuty(dutyId);
        return;
      }
      if (action === 'ungroup-duty' && dutyId) {
        ungroupHistoryDuty(dutyId);
        return;
      }
      if (action === 'delete-duty' && dutyId) {
        deleteHistoryDuty(dutyId);
        return;
      }
      if (action === 'ungroup-one' && recId) {
        ungroupHistoryFlight(recId);
        return;
      }

      const targetRec = historyRecords.find((r) => r.recordId === recId);
      if (!targetRec) return;

      if (action === 'load') {
        if (!(await confirmReplaceDuty(`Loading ${targetRec.flightNumber || 'this flight'}`, `Replaced by History flight ${targetRec.flightNumber || ''}`))) return;
        // A single closed flight is viewed on its own: leave Duty Day mode so it cannot overwrite a duty sector
        if (dutyDay) {
          dutyDay = null;
          saveDutyDay();
          renderDutyDayStrip();
        }
        clearValidationHighlights();
        state = Object.assign(createBlankFlightState(), JSON.parse(JSON.stringify(targetRec)));
        saveActiveFlight();
        syncInputsFromState();
        renderHistoryDrawer();
        closeHistoryDrawer();
        switchTab('summary');
        showToast(`Loaded ${state.flightNumber} (${fmtDate(state.date)}).`);
      } else if (action === 'pdf') {
        generateFlightLogPDF(targetRec);
      } else if (action === 'delete') {
        const ok = window.confirm(`Delete closed flight ${targetRec.flightNumber} (${fmtDate(targetRec.date)}) from history?`);
        if (!ok) return;
        historyRecords = historyRecords.filter((r) => r.recordId !== recId);
        selectedHistoryIds.delete(recId);
        saveHistory();
        showToast('Flight removed from history.');
      }
    });

    // OFP Parser events
    dom.ofpRawText.addEventListener('input', () => {
      state.ofpRawText = dom.ofpRawText.value;
      saveActiveFlight();
    });

    dom.btnParseOfp.addEventListener('click', () => runOFPParse());
    dom.btnClearOfp.addEventListener('click', () => {
      if (state.isClosed) return;
      dom.ofpRawText.value = '';
      state.ofpRawText = '';
      state.briefingKey = '';
      dom.ofpFeedback.hidden = true;
      refreshBriefing();
      saveActiveFlight();
    });

    document.querySelectorAll('[data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-sample');
        if (key === 'crewreport' && window.CrewReportParser) {
          dom.ofpRawText.value = window.CrewReportParser.SAMPLE_CREW_REPORT;
          runOFPParse();
          return;
        }
        if (state.isClosed) return;
        const sampleText = window.OFPParser.SAMPLE_OFPS[key];
        if (sampleText) {
          dom.ofpRawText.value = sampleText;
          state.ofpRawText = sampleText;
          runOFPParse();
        }
      });
    });

    dom.btnUploadOfp.addEventListener('click', () => dom.ofpFileInput.click());
    dom.ofpFileInput.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleOFPFileUpload(f);
    });

    dom.btnUploadOfpImg.addEventListener('click', () => dom.ofpImageInput.click());
    dom.ofpImageInput.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleOFPFileUpload(f);
    });

    // Support pasting a screenshot directly on the OFP tab (Cmd+V / Ctrl+V)
    document.addEventListener('paste', (e) => {
      if (state.isClosed || activeTab !== 'ofp') return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleOFPFileUpload(file);
            break;
          }
        }
      }
    });

    // Drag & drop OFP PDF/TXT
    ['dragenter', 'dragover'].forEach((evt) => {
      dom.ofpDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        if (!state.isClosed) dom.ofpDropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dom.ofpDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dom.ofpDropzone.classList.remove('is-dragover');
      });
    });
    dom.ofpDropzone.addEventListener('drop', (e) => {
      if (state.isClosed) return;
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleOFPFileUpload(f);
    });

    // Flight ID inputs (auto-save on every keystroke)
    dom.fltDate.addEventListener('blur', () => {
      if (state.date) dom.fltDate.value = fmtDate(state.date);
    });
    dom.fltDate.addEventListener('input', (e) => {
      // DD/MM/YYYY entry: digits only, slashes inserted automatically
      const raw = dom.fltDate.value;
      if (!e.inputType || !e.inputType.startsWith('delete')) {
        const digits = raw.replace(/\D/g, '').slice(0, 8);
        let v = digits.slice(0, 2);
        if (digits.length > 2) v += `/${digits.slice(2, 4)}`;
        if (digits.length > 4) v += `/${digits.slice(4)}`;
        if (digits.length === 2 || digits.length === 4) v += '/';
        if (/^[\d/]*$/.test(raw) || raw.replace(/\D/g, '') !== digits) dom.fltDate.value = v;
      }
      state.date = parseDmyToIso(dom.fltDate.value) || '';
      markFieldEdited('date');
      dom.fltDate.classList.remove('is-invalid');
      recalculateAndRender();
      saveActiveFlight();
    });

    dom.fltNumber.addEventListener('input', () => {
      const pos = dom.fltNumber.selectionStart;
      dom.fltNumber.value = dom.fltNumber.value.toUpperCase().replace(/\s+/g, '');
      if (pos !== null) dom.fltNumber.setSelectionRange(pos, pos);
      state.flightNumber = dom.fltNumber.value;
      markFieldEdited('flightNumber');
      dom.fltNumber.classList.remove('is-invalid');
      recalculateAndRender();
      saveActiveFlight();
    });

    const formatRegInput = (raw) => {
      const cleaned = String(raw || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (window.OFPParser && typeof window.OFPParser.normalizeRegistration === 'function') {
        return window.OFPParser.normalizeRegistration(cleaned);
      }
      return cleaned;
    };

    dom.fltReg.addEventListener('input', () => {
      const prevLen = dom.fltReg.value.length;
      const pos = dom.fltReg.selectionStart;
      const formatted = formatRegInput(dom.fltReg.value);
      dom.fltReg.value = formatted;
      if (pos !== null) {
        const nextPos = Math.max(0, pos + (formatted.length - prevLen));
        dom.fltReg.setSelectionRange(nextPos, nextPos);
      }
      state.registration = formatted;
      markFieldEdited('registration');
      recalculateAndRender();
      saveActiveFlight();
    });

    dom.fltReg.addEventListener('blur', () => {
      const formatted = formatRegInput(dom.fltReg.value);
      if (dom.fltReg.value !== formatted) {
        dom.fltReg.value = formatted;
        state.registration = formatted;
        recalculateAndRender();
        saveActiveFlight();
      }
    });

    Object.entries(dom.crewInputs).forEach(([key, el]) => {
      if (!el) return;
      el.addEventListener('input', () => {
        const pos = el.selectionStart;
        el.value = el.value.toUpperCase();
        if (pos !== null) el.setSelectionRange(pos, pos);
        state[key] = el.value;
        if (key === 'picName') markFieldEdited('picName');
        if (key === 'picLicence') rememberPicLicence(state);
        if ((key === 'picStaffNo' || key === 'picName') && !String(state.picLicence || '').trim()) {
          fillPicLicence(state);
          if (state.picLicence && dom.crewInputs.picLicence) dom.crewInputs.picLicence.value = state.picLicence;
        }
        recalculateAndRender();
        saveActiveFlight();
      });
    });
    if (dom.btnAddThirdCrew) dom.btnAddThirdCrew.addEventListener('click', addThirdCrew);
    if (dom.btnRemoveThirdCrew) dom.btnRemoveThirdCrew.addEventListener('click', removeThirdCrew);
    if (dom.crewFoRole) {
      dom.crewFoRole.addEventListener('change', () => {
        state.foRole = dom.crewFoRole.value || 'FO';
        recalculateAndRender();
        saveActiveFlight();
      });
    }
    if (dom.crewThirdRank) {
      dom.crewThirdRank.addEventListener('change', () => {
        state.thirdCrewRank = dom.crewThirdRank.value;
        recalculateAndRender();
        saveActiveFlight();
      });
    }
    [
      [dom.crewCount, 'crewCount'],
      [dom.paxCount, 'paxCount']
    ].forEach(([el, key]) => {
      el.addEventListener('input', () => {
        const n = intOrNull(el.value.trim());
        state[key] = n === null ? '' : n;
        recalculateAndRender();
        saveActiveFlight();
      });
    });

    const bindIcaoInput = (inputEl, stateKey) => {
      inputEl.addEventListener('input', () => {
        const pos = inputEl.selectionStart;
        inputEl.value = inputEl.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
        if (pos !== null) inputEl.setSelectionRange(pos, pos);
        state[stateKey] = inputEl.value;
        markFieldEdited(stateKey);
        inputEl.classList.remove('is-invalid');
        recalculateAndRender();
        saveActiveFlight();
      });
    };
    bindIcaoInput(dom.fltDep, 'depIcao');
    bindIcaoInput(dom.fltArr, 'arrIcao');

    const syncBlockTimeFromSchedule = () => {
      if (isValidHHMM(state.std) && isValidHHMM(state.sta)) {
        const mins = forwardDuration(hhmmToMinutes(state.std), hhmmToMinutes(state.sta));
        const formatted = formatMinutesHHMM(mins);
        state.plannedBlockTime = formatted;
        if (dom.fltPlannedBlockTime) {
          dom.fltPlannedBlockTime.value = formatted;
          dom.fltPlannedBlockTime.classList.remove('is-invalid');
        }
        markFieldEdited('plannedBlockTime');
      }
    };

    // Strict 24-hour UTC HH:MM inputs (STD, STA, OUT, OFF, ON, IN)
    const bindTimeInput = (inputEl, stateKey, sourceKey) => {
      inputEl.addEventListener('input', () => {
        let val = inputEl.value.replace(/[^0-9:]/g, '');
        // Auto-convert 4 consecutive digits like 1425 -> 14:25 immediately
        if (/^\d{4}$/.test(val)) {
          const hh = val.slice(0, 2);
          const mm = val.slice(2, 4);
          if (Number(hh) < 24 && Number(mm) < 60) {
            val = `${hh}:${mm}`;
          }
        }
        inputEl.value = val;
        state[stateKey] = val;
        if (stateKey === 'std' || stateKey === 'sta') {
          syncBlockTimeFromSchedule();
        }
        markActual(stateKey);
        if (sourceKey) markFieldEdited(sourceKey);
        inputEl.classList.remove('is-invalid');
        recalculateAndRender();
        saveActiveFlight();
      });

      inputEl.addEventListener('blur', () => {
        const normalized = normalizeHHMMInput(inputEl.value);
        inputEl.value = normalized;
        state[stateKey] = normalized;
        if (stateKey === 'std' || stateKey === 'sta') {
          syncBlockTimeFromSchedule();
        }
        if (normalized && !isValidHHMM(normalized)) {
          inputEl.classList.add('is-invalid');
        } else {
          inputEl.classList.remove('is-invalid');
        }
        recalculateAndRender();
        saveActiveFlight();
      });
    };

    bindTimeInput(dom.fltStd, 'std', 'std');
    bindTimeInput(dom.fltSta, 'sta', 'sta');
    bindTimeInput(dom.fltPlannedFlightTime, 'plannedFlightTime', 'plannedFlightTime');
    bindTimeInput(dom.fltPlannedBlockTime, 'plannedBlockTime', 'plannedBlockTime');
    bindTimeInput(dom.oooiOut, 'out', null);
    bindTimeInput(dom.oooiOff, 'off', null);
    bindTimeInput(dom.oooiOn, 'on', null);
    bindTimeInput(dom.oooiIn, 'in', null);

    // NOW (UTC) Quick-Fill Buttons
    const nowKeyMap = {
      'oooi-out': 'out',
      'oooi-off': 'off',
      'oooi-on': 'on',
      'oooi-in': 'in'
    };
    document.querySelectorAll('[data-now-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.isClosed) return;
        const targetId = btn.getAttribute('data-now-target');
        const inputEl = document.getElementById(targetId);
        const sKey = nowKeyMap[targetId];
        if (!inputEl || !sKey) return;

        const nowHHMM = getCurrentUTCHHMM();
        inputEl.value = nowHHMM;
        inputEl.classList.remove('is-invalid');
        state[sKey] = nowHHMM;
        markActual(sKey);
        recalculateAndRender();
        saveActiveFlight();
      });
    });

    // Delay reason (required when delayed) + optional additional remarks
    const bindDelayText = (el, key) => {
      if (!el) return;
      el.addEventListener('input', () => {
        const pos = el.selectionStart;
        const upper = el.value.toUpperCase();
        if (el.value !== upper) {
          el.value = upper;
          if (pos !== null) {
            try { el.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
          }
        }
        state[key] = upper;
        el.classList.remove('is-invalid');
        recalculateAndRender();
        saveActiveFlight();
      });
    };
    bindDelayText(dom.depDelayRemarks, 'depDelayRemarks');
    bindDelayText(dom.depDelayAddl, 'depDelayAddl');
    bindDelayText(dom.arrDelayRemarks, 'arrDelayRemarks');
    bindDelayText(dom.arrDelayAddl, 'arrDelayAddl');
    bindDelayEntriesList('dep');
    bindDelayEntriesList('arr');

    // Fuel Unit Toggle (KG / LBS)
    [dom.btnUnitKg, dom.btnUnitLbs].forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.isClosed) return;
        state.fuelUnit = btn.getAttribute('data-unit') === 'lbs' ? 'lbs' : 'kg';
        updateFuelUnitUI();
        recalculateAndRender();
        saveActiveFlight();
      });
    });

    // Fuel Numeric Inputs
    const bindFuelInput = (inputEl, stateKey, sourceKey) => {
      inputEl.addEventListener('input', () => {
        state[stateKey] = inputEl.value;
        markActual(stateKey);
        if (sourceKey) markFieldEdited(sourceKey);
        inputEl.classList.remove('is-invalid');
        recalculateAndRender();
        saveActiveFlight();
      });
    };
    bindFuelInput(dom.fuelOffChocks, 'fuelOffChocks', null);
    bindFuelInput(dom.fuelTakeoff, 'fuelTakeoff', null);
    bindFuelInput(dom.fuelLanding, 'fuelLanding', null);
    bindFuelInput(dom.fuelOnChocks, 'fuelOnChocks', null);
    bindFuelInput(dom.fuelPlannedTaxi, 'plannedTaxiFuel', 'plannedTaxiFuel');
    bindFuelInput(dom.fuelPlannedBlock, 'plannedBlockFuel', 'plannedBlockFuel');
    if (dom.fuelPlannedSector) bindFuelInput(dom.fuelPlannedSector, 'plannedSectorFuel', 'plannedSectorFuel');
    bindFuelInput(dom.fuelPlannedTrip, 'plannedTripFuel', 'plannedTripFuel');

    // PLAN boxes: tap the badge to confirm the planned figure; focusing a planned box selects it for overtyping
    document.querySelectorAll('[data-plan-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => confirmPlan(btn.getAttribute('data-plan-confirm')));
    });
    [
      [dom.oooiOut, 'out'],
      [dom.oooiOff, 'off'],
      [dom.oooiOn, 'on'],
      [dom.oooiIn, 'in'],
      [dom.fuelOffChocks, 'fuelOffChocks'],
      [dom.fuelTakeoff, 'fuelTakeoff'],
      [dom.fuelLanding, 'fuelLanding'],
      [dom.fuelOnChocks, 'fuelOnChocks']
    ].forEach(([el, key]) => {
      el.addEventListener('focus', () => {
        if (isPlan(key)) setTimeout(() => el.select(), 0);
      });
    });

    // Delay reason dialog: open from the pink chip, the pink OUT / IN box, or the delay tile
    document.querySelectorAll('[data-delay-open]').forEach((chip) => {
      chip.addEventListener('click', () => openDelayModal(chip.getAttribute('data-delay-open')));
    });
    [
      [dom.groupOut, 'dep'],
      [dom.groupIn, 'arr'],
      [dom.tileDepVariance, 'dep'],
      [dom.tileArrVariance, 'arr']
    ].forEach(([el, kind]) => {
      el.addEventListener('click', (e) => {
        if (!el.classList.contains('is-delayed')) return;
        if (e.target.closest('input, button')) return;
        openDelayModal(kind);
      });
    });
    dom.delayModal.addEventListener('click', (e) => {
      if (e.target.closest('[data-delay-close]')) closeDelayModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDelayModal();
    });

    document.querySelectorAll('[data-plan-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.getAttribute('data-plan-reset') === 'fuel') resetToPlan(FUEL_PLAN_KEYS, 'Fuel');
        else resetToPlan(TIME_PLAN_KEYS, 'OOOI times');
      });
    });

    // Tabs
    dom.tabList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (btn) switchTab(btn.getAttribute('data-tab'));
    });
    dom.tabList.addEventListener('keydown', (e) => {
      const idx = TAB_ORDER.indexOf(activeTab);
      let next = null;
      if (e.key === 'ArrowRight') next = TAB_ORDER[(idx + 1) % TAB_ORDER.length];
      else if (e.key === 'ArrowLeft') next = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length];
      else if (e.key === 'Home') next = TAB_ORDER[0];
      else if (e.key === 'End') next = TAB_ORDER[TAB_ORDER.length - 1];
      if (next) {
        e.preventDefault();
        switchTab(next, { focusTab: true });
      }
    });
    [dom.summaryReadiness, dom.validationList].forEach((container) => {
      container.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-jump-id]');
        if (btn) jumpToField(document.getElementById(btn.getAttribute('data-jump-id')));
      });
    });
    const jumpFromPill = () => {
      const id = dom.summaryReadinessPill.getAttribute('data-jump-id');
      if (id) jumpToField(document.getElementById(id));
    };
    dom.summaryReadinessPill.addEventListener('click', jumpFromPill);
    dom.summaryReadinessPill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        jumpFromPill();
      }
    });

    // Settings
    const bindMinutesSetting = (inputEl, key) => {
      inputEl.addEventListener('input', () => {
        const raw = inputEl.value.trim();
        const n = Number(raw);
        settings[key] = raw === '' || !Number.isFinite(n) || n < 0 ? '' : Math.round(n);
        const before = snapshot(TIME_PLAN_KEYS);
        saveSettings();
        recalculateAndRender();
        saveActiveFlight();
        reportPlanRecalc(TIME_PLAN_KEYS, before);
      });
    };
    bindMinutesSetting(dom.setTaxiOut, 'taxiOutMins');
    bindMinutesSetting(dom.setTaxiIn, 'taxiInMins');
    const snapshot = (keys) => keys.reduce((o, k) => ((o[k] = state[k]), o), {});
    const bindFuelSetting = (inputEl, key) => {
      inputEl.addEventListener('input', () => {
        const raw = inputEl.value.trim();
        const n = Number(raw);
        settings[key] = raw === '' || !Number.isFinite(n) || n < 0 ? '' : Math.round(n);
        const before = snapshot(FUEL_PLAN_KEYS);
        saveSettings();
        recalculateAndRender();
        saveActiveFlight();
        reportPlanRecalc(FUEL_PLAN_KEYS, before);
      });
    };
    bindFuelSetting(dom.setTaxiOutFuel, 'taxiOutFuel');
    bindFuelSetting(dom.setTaxiInFuel, 'taxiInFuel');
    [dom.setTaxiFuelKg, dom.setTaxiFuelLbs].forEach((btn) => {
      btn.addEventListener('click', () => {
        const unit = btn.getAttribute('data-unit') === 'lbs' ? 'lbs' : 'kg';
        if (unit === settings.taxiFuelUnit) return;
        // Convert the stored quantities so the physical amounts are unchanged
        ['taxiOutFuel', 'taxiInFuel'].forEach((k) => {
          const v = parseFuelValue(settings[k]);
          if (v !== null) settings[k] = unit === 'lbs' ? Math.round(v / KG_PER_LB) : Math.round(v * KG_PER_LB);
        });
        settings.taxiFuelUnit = unit;
        saveSettings();
        syncSettingsUI();
        recalculateAndRender();
      });
    });
    bindClearCacheHold();
    dom.tabList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab="settings"]');
      if (btn) renderCacheInfo();
    });

    dom.btnResetSettings.addEventListener('click', () => {
      settings = Object.assign({}, DEFAULT_SETTINGS);
      saveSettings();
      syncSettingsUI();
      recalculateAndRender();
      showToast('Settings reset to defaults.');
    });

    const bindFlag = (box, ref, flagKey, refKey) => {
      box.addEventListener('change', () => {
        state[flagKey] = box.checked;
        recalculateAndRender();
        saveActiveFlight();
        if (box.checked) ref.focus();
      });
      ref.addEventListener('input', () => {
        state[refKey] = ref.value;
        recalculateAndRender();
        saveActiveFlight();
      });
    };
    bindFlag(dom.flagAsr, dom.flagAsrRef, 'asrRaised', 'asrRef');
    bindFlag(dom.flagFtl, dom.flagFtlRef, 'ftlDiscretion', 'ftlRef');

    dom.fltRemarks.addEventListener('input', () => {
      state.remarks = dom.fltRemarks.value;
      recalculateAndRender();
      saveActiveFlight();
    });

    // Section 2C: Flight Crew Announcements Controls
    const selectPAAnnouncement = (id) => {
      paPrefs.selectedId = id;
      savePAPrefs();
      if (isEditingPA) syncPAEditorFields();
      renderPAAnnouncements();
    };

    dom.paAnnSelect.addEventListener('change', () => {
      selectPAAnnouncement(dom.paAnnSelect.value);
    });

    dom.paQuickChips.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pa-id]');
      if (!chip) return;
      selectPAAnnouncement(chip.getAttribute('data-pa-id'));
    });

    [dom.btnPaLangEn, dom.btnPaLangBm, dom.btnPaLangBoth].forEach((btn) => {
      btn.addEventListener('click', () => {
        paPrefs.lang = btn.getAttribute('data-pa-lang') || 'en';
        savePAPrefs();
        if (isEditingPA) syncPAEditorFields();
        renderPAAnnouncements();
      });
    });

    const setPAEditMode = (open) => {
      isEditingPA = Boolean(open);
      dom.paAnnEditor.hidden = !isEditingPA;
      dom.btnPaCustomize.setAttribute('aria-expanded', String(isEditingPA));
      dom.btnPaCustomize.textContent = isEditingPA ? 'Close Editor' : 'Customize Words';
      if (isEditingPA) {
        syncPAEditorFields();
        const targetTa = paPrefs.lang === 'bm' ? dom.paEditBm : dom.paEditEn;
        lastFocusedPaTextarea = targetTa;
        targetTa.focus();
      }
    };

    dom.btnPaCustomize.addEventListener('click', () => setPAEditMode(!isEditingPA));
    dom.btnPaDone.addEventListener('click', () => setPAEditMode(false));

    const savePACustomField = (langKey, value) => {
      const id = paPrefs.selectedId;
      const base = window.FlightAnnouncements.getAnnouncementById(id);
      if (!paPrefs.custom[id]) paPrefs.custom[id] = {};
      if (value === base[langKey]) {
        delete paPrefs.custom[id][langKey];
        if (Object.keys(paPrefs.custom[id]).length === 0) {
          delete paPrefs.custom[id];
        }
      } else {
        paPrefs.custom[id][langKey] = value;
      }
      savePAPrefs();
      renderPAAnnouncements();
    };

    dom.paEditEn.addEventListener('focus', () => {
      lastFocusedPaTextarea = dom.paEditEn;
    });
    dom.paEditBm.addEventListener('focus', () => {
      lastFocusedPaTextarea = dom.paEditBm;
    });

    dom.paEditEn.addEventListener('input', () => savePACustomField('en', dom.paEditEn.value));
    dom.paEditBm.addEventListener('input', () => savePACustomField('bm', dom.paEditBm.value));

    dom.paTokenBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pa-token]');
      if (!btn) return;
      const token = btn.getAttribute('data-pa-token');
      const ta =
        lastFocusedPaTextarea && !lastFocusedPaTextarea.closest('[hidden]')
          ? lastFocusedPaTextarea
          : paPrefs.lang === 'bm'
          ? dom.paEditBm
          : dom.paEditEn;
      if (!ta) return;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.value = ta.value.slice(0, start) + token + ta.value.slice(end);
      const nextPos = start + token.length;
      ta.focus();
      ta.setSelectionRange(nextPos, nextPos);
      savePACustomField(ta === dom.paEditBm ? 'bm' : 'en', ta.value);
    });

    dom.btnPaReset.addEventListener('click', () => {
      const id = paPrefs.selectedId;
      if (!hasCustomPA(id)) return;
      delete paPrefs.custom[id];
      savePAPrefs();
      syncPAEditorFields();
      renderPAAnnouncements();
      showToast('Announcement restored to MH CAM default wording.');
    });

    // Close, Unlock, Export PDF & Print
    dom.btnCloseFlight.addEventListener('click', handleCloseFlight);
    dom.btnUnlockFlight.addEventListener('click', handleUnlockFlight);
    dom.btnFooterUnlock.addEventListener('click', handleUnlockFlight);
    dom.btnExportPdf.addEventListener('click', exportIccDayReportPDF);

    // Duty Day Multi-Sector Strip controls
    if (dom.dutyDaySwitcher) {
      dom.dutyDaySwitcher.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-duty-day-idx]');
        if (!btn) return;
        const idx = parseInt(btn.getAttribute('data-duty-day-idx'), 10);
        if (Number.isFinite(idx)) switchDutyDay(idx);
      });
    }
    if (dom.dutySectorTabs) {
      dom.dutySectorTabs.addEventListener('click', (e) => {
        if (e.target.closest('#btn-duty-add-sector')) {
          confirmAddSector();
          return;
        }
        const del = e.target.closest('[data-del-sector-idx]');
        if (del) {
          confirmDeleteSector(parseInt(del.getAttribute('data-del-sector-idx'), 10));
          return;
        }
        const pill = e.target.closest('[data-sector-idx]');
        if (!pill) return;
        const idx = parseInt(pill.getAttribute('data-sector-idx'), 10);
        if (Number.isFinite(idx)) {
          switchDutySector(idx);
          switchTab('oooi');
        }
      });
    }
    if (dom.btnDutyIccJump) {
      dom.btnDutyIccJump.addEventListener('click', () => {
        switchTab('summary');
        setSummaryMode('day');
      });
    }
    if (dom.btnClearDutyDay) {
      dom.btnClearDutyDay.addEventListener('click', clearDutyDay);
    }

    // B737 Cabin Crew Working Positions dropdowns
    if (dom.cabinPosGrid) {
      dom.cabinPosGrid.addEventListener('change', (e) => {
        const sel = e.target.closest('[data-cabin-slot]');
        if (!sel) return;
        handleCabinPositionChange(sel.getAttribute('data-cabin-slot'), sel.value);
      });
      // Manual P1 (ICC) name when no crew roster is loaded
      dom.cabinPosGrid.addEventListener('input', (e) => {
        if (e.target.id !== 'cabin-p1-manual') return;
        const el = e.target;
        const pos = el.selectionStart;
        el.value = el.value.toUpperCase();
        if (pos !== null) el.setSelectionRange(pos, pos);
        state.iccName = el.value;
        state.iccStaffNo = '';
        recalculateAndRender();
        saveActiveFlight();
      });
    }

    // Summary Mode Switcher & End-of-Day ICC Delay Report Actions
    if (dom.btnPaCollapse) {
      dom.btnPaCollapse.addEventListener('click', () => setPaCollapsed(!(dom.paAnnPanel && dom.paAnnPanel.classList.contains('is-collapsed'))));
    }
    if (dom.btnIccShowScreen) {
      dom.btnIccShowScreen.addEventListener('click', openIccShowModal);
    }
    if (dom.btnIccCopyText) {
      dom.btnIccCopyText.addEventListener('click', copyIccDayReportText);
    }
    if (dom.btnIccExportPdf) {
      dom.btnIccExportPdf.addEventListener('click', exportIccDayReportPDF);
    }
    if (dom.btnIccModalCopy) {
      dom.btnIccModalCopy.addEventListener('click', copyIccDayReportText);
    }
    if (dom.btnIccModalPdf) {
      dom.btnIccModalPdf.addEventListener('click', exportIccDayReportPDF);
    }

    // Modals close handlers (Crew Day Picker & Show ICC)
    if (dom.crewDayModal) {
      dom.crewDayModal.addEventListener('click', (e) => {
        if (e.target.closest('[data-crew-day-close]')) closeCrewDayPicker();
      });
    }
    if (dom.iccShowModal) {
      dom.iccShowModal.addEventListener('click', (e) => {
        if (e.target.closest('[data-icc-show-close]')) closeIccShowModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (dom.iccShowModal && !dom.iccShowModal.hidden) closeIccShowModal();
        if (dom.crewDayModal && !dom.crewDayModal.hidden) closeCrewDayPicker();
      }
    });

    window.addEventListener('online', updateClockAndNetwork);
    window.addEventListener('offline', updateClockAndNetwork);
  }

  /* ========================================================================
     Universal Panel Minimise / Maximise (all tabs, matching 2C PA)
     ======================================================================== */
  const PANEL_COLLAPSE_KEY = 'fltsumm_panel_collapsed_v1';

  function loadPanelCollapsedMap() {
    try {
      const raw = localStorage.getItem(PANEL_COLLAPSE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function savePanelCollapsedMap(map) {
    try {
      localStorage.setItem(PANEL_COLLAPSE_KEY, JSON.stringify(map));
    } catch (_) {
      /* optional persistence */
    }
  }

  function initCollapsiblePanels() {
    const saved = loadPanelCollapsedMap();
    document.querySelectorAll('section.panel').forEach((panel, idx) => {
      const header = panel.querySelector(':scope > .panel-header');
      const body = panel.querySelector(':scope > .panel-body');
      if (!header || !body) return;
      // 2C Flight Crew Announcements already has its own dedicated #btn-pa-collapse
      if (header.querySelector('#btn-pa-collapse') || header.querySelector('.panel-collapse-btn')) return;

      const key = panel.id || panel.getAttribute('aria-labelledby') || `panel-${idx}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm panel-collapse-btn';
      btn.setAttribute('aria-expanded', 'true');
      btn.setAttribute('title', 'Minimise / expand section');
      btn.innerHTML = '<span class="pa-collapse-sign mono" aria-hidden="true">&minus;</span>';
      header.appendChild(btn);
      header.classList.add('has-collapse');

      const signEl = btn.querySelector('.pa-collapse-sign');
      const titleEl = header.querySelector('.panel-title');
      const sectionLabel = titleEl ? titleEl.textContent.trim() : 'section';

      const applyState = (collapsed, { persist = true } = {}) => {
        panel.classList.toggle('is-collapsed', collapsed);
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Minimise'} ${sectionLabel}`);
        if (signEl) signEl.textContent = collapsed ? '+' : '\u2212';
        if (persist) {
          saved[key] = Boolean(collapsed);
          savePanelCollapsedMap(saved);
        }
      };

      // The long package panels (OFP 1B-1F) start closed: 1A lists what matters and opens them
      applyState(key in saved ? Boolean(saved[key]) : /^panel-brief-/.test(key), { persist: false });
      btn.addEventListener('click', () => {
        applyState(!panel.classList.contains('is-collapsed'), { persist: true });
      });
    });
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */
  function init() {
    cacheDom();
    initTheme();
    populateDelaySelects();
    loadPAPrefs();
    loadAirportNames();
    loadLogbookPrefs();
    populatePAAnnouncementControls();
    loadSettings();
    syncSettingsUI();
    loadHistory();
    loadDutyDay();
    loadActiveFlight();
    if (window.BriefingApp) window.BriefingApp.init({ idbGet, idbPut, showToast, rerender: refreshBriefing });
    if (String(state.picLicence || '').trim()) rememberPicLicence(state);
    syncInputsFromState();
    restoreActiveTab();
    renderCacheInfo();
    reportCacheClearResult();
    bindRotationScaleReset();
    renderHistoryDrawer();
    requestPersistentStorage();
    hydrateFromIndexedDB();
    bindEvents();
    bindMilestones();
    bindSopSettings();
    renderSopSettings();
    bindFtl();
    bindRangeSummary();
    bindLogbook();
    bindHistoryShare();
    bindDutyRestore();
    bindAirportEdit();
    if (window.RosterApp) {
      try {
        window.RosterApp.init({
          historyDuties: rosterHistoryDuties,
          ownerStaffNos: rosterOwnerStaffNos,
          showToast,
          switchTab,
          loadDuty: loadRosterDuty,
          onRender: () => refreshAlerts(true),
          activeDutyIds: () => (dutyDay && Array.isArray(dutyDay.days) ? dutyDay.days.map((d) => d.rosterDutyId).filter(Boolean) : [])
        });
      } catch (err) {
        console.warn('Roster init failed:', err);
      }
    }
    initDeviceSync();
    renderLimitChip();
    const alertBtn = document.getElementById('btn-alerts');
    if (alertBtn) alertBtn.addEventListener('click', openAlerts);
    setInterval(() => refreshAlerts(true), 300000); // report times pass while the app is open
    const limitChip = document.getElementById('limit-chip');
    if (limitChip) limitChip.addEventListener('click', openLimits);
    // Write any pending (debounced) changes before the app is hidden, closed or reloaded
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushPersist();
      else renderLimitChip(); // totals move on as days pass
    });
    window.addEventListener('pagehide', flushPersist);
    window.addEventListener('beforeprint', () => renderPrintSheet());
    restorePaCollapsed();
    initCollapsiblePanels();
    updateSummaryModeUI();
    updateClockAndNetwork();
    setInterval(updateClockAndNetwork, 1000);
    // Warm jsPDF in the background once the app is up (keeps it off the startup path, but ready
    // before Export so iPad Safari still treats the download as a direct tap)
    setTimeout(() => {
      if (window.OFPParser && window.OFPParser.loadLib) window.OFPParser.loadLib('jspdf');
    }, 2500);
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
