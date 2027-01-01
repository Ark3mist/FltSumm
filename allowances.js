/**
 * FltSumm — Allowance rate tables (pure data + lookups, no UI).
 *
 * Productivity Allowance (PA), clause 3.1 / Table 3.1(1):
 *   paid per actual Duty Hour of an operating or positioning flight; not paid on an observation flight.
 * Daily Allowance, effective 26 February 2024: region daily rate = breakfast + lunch + dinner,
 *   each meal paid for its local-time window at the layover station.
 *
 * Amounts in RM (MYR). Edit the tables here when the agreement changes.
 */
(function (global) {
  'use strict';

  const PA_RATES = {
    'C2-P': { label: 'Captain', rate: 240 },
    'C1-P': { label: 'First Officer', rate: 130 },
    'D2-P': { label: 'D2-P', rate: 130 },
    'D1-P': { label: 'D1-P', rate: 105 }
  };
  const DEFAULT_GRADE = 'C2-P';

  /**
   * Table 3.1(2): additional PA for every actual block hour and minute above 80 block hours
   * in the month (flying block hours summed at month end).
   */
  const PA_EXCESS = {
    thresholdMins: 80 * 60,
    rates: { 'C2-P': 95, 'C1-P': 75, 'D2-P': 75, 'D1-P': 75 }
  };

  const DAILY_EFFECTIVE = '2024-02-26';

  /** Meal windows, station local time (inclusive minutes of the day). */
  const MEAL_WINDOWS = [
    { key: 'B', name: 'Breakfast', from: '07:01', to: '09:00' },
    { key: 'L', name: 'Lunch', from: '12:01', to: '14:00' },
    { key: 'D', name: 'Dinner', from: '19:01', to: '21:00' }
  ];

  /** Region: daily rate and meal rates (B / L / D), RM. */
  const REGIONS = {
    AUNZ: { name: 'Australia / New Zealand', daily: 600, B: 120, L: 180, D: 300 },
    NAM: { name: 'North America', daily: 440, B: 88, L: 132, D: 220 },
    WEU: { name: 'Western Europe', daily: 550, B: 110, L: 165, D: 275 },
    CEEU: { name: 'Central and Eastern Europe', daily: 430, B: 86, L: 129, D: 215 },
    SAM: { name: 'South America', daily: 470, B: 94, L: 141, D: 235 },
    EAS: { name: 'East Asia', daily: 430, B: 86, L: 129, D: 215 },
    SEA: { name: 'South East Asia', daily: 420, B: 84, L: 126, D: 210 },
    SAS: { name: 'South Asia', daily: 310, B: 62, L: 93, D: 155 },
    CAS: { name: 'Central Asia', daily: 470, B: 94, L: 141, D: 235 },
    MEA: { name: 'Middle East', daily: 550, B: 110, L: 165, D: 275 },
    PAC: { name: 'Pacific Islands', daily: 490, B: 98, L: 147, D: 245 },
    ZAF: { name: 'South Africa', daily: 400, B: 80, L: 120, D: 200 },
    MY: { name: 'Malaysia', daily: 130, B: 26, L: 39, D: 65 }
  };

  /**
   * ISO country -> region. Countries whose region the table does not settle (e.g. Turkey, Egypt,
   * Cyprus, the rest of Africa, the Caribbean) are left out on purpose: the app asks once per station.
   */
  const COUNTRY_REGION = {};
  const put = (region, list) => list.split(' ').forEach((cc) => (COUNTRY_REGION[cc] = region));
  put('AUNZ', 'AU NZ');
  put('NAM', 'US CA MX');
  put('WEU', 'GB IE FR DE NL BE LU CH AT LI MC ES PT AD IT SM VA MT DK NO SE FI IS GR');
  put('CEEU', 'PL CZ SK HU RO BG RU UA BY MD RS HR SI BA ME MK AL XK EE LV LT');
  put('SAM', 'BR AR CL PE CO VE EC BO PY UY GY SR');
  put('EAS', 'CN JP KR KP TW HK MO MN');
  put('SEA', 'SG TH ID PH VN KH LA MM BN TL');
  put('SAS', 'IN PK BD LK NP BT MV AF');
  put('CAS', 'KZ UZ TM KG TJ');
  put('MEA', 'AE SA QA KW BH OM YE IR IQ JO LB SY IL PS');
  put('PAC', 'FJ PG NC PF WS TO VU SB GU MP FM PW MH KI NR TV CK');
  put('ZAF', 'ZA');
  put('MY', 'MY');

  function regionForCountry(cc) {
    return COUNTRY_REGION[String(cc || '').toUpperCase()] || null;
  }

  function paExcessRate(grade) {
    return PA_EXCESS.rates[grade] || PA_EXCESS.rates[DEFAULT_GRADE];
  }

  function paRate(grade) {
    return (PA_RATES[grade] || PA_RATES[DEFAULT_GRADE]).rate;
  }

  const rm = (n) => `RM${(Math.round((n || 0) * 100) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  global.Allowances = {
    PA_RATES,
    DEFAULT_GRADE,
    PA_EXCESS,
    paExcessRate,
    DAILY_EFFECTIVE,
    MEAL_WINDOWS,
    REGIONS,
    COUNTRY_REGION,
    regionForCountry,
    paRate,
    rm
  };
})(window);
