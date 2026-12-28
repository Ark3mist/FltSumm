"""
Regenerate ../airports.js from OurAirports open data (public domain).

    curl -L -o airports.csv https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
    python3 tools/build_airports.py airports.csv airports.js
"""
import csv, json, re, sys
src, out = sys.argv[1], sys.argv[2]
keep = {}
counts = {}
with open(src, newline='', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        t = r['type']
        sched = r['scheduled_service'] == 'yes'
        if not (t in ('large_airport', 'medium_airport') or (t == 'small_airport' and sched)):
            continue
        code = (r.get('icao_code') or '').strip().upper()
        if not re.fullmatch(r'[A-Z]{4}', code):
            g = (r.get('gps_code') or '').strip().upper()
            i = (r.get('ident') or '').strip().upper()
            code = g if re.fullmatch(r'[A-Z]{4}', g) else (i if re.fullmatch(r'[A-Z]{4}', i) else '')
        if not code:
            continue
        rank = {'large_airport': 3, 'medium_airport': 2, 'small_airport': 1}[t] + (1 if sched else 0)
        name = re.sub(r'\s+', ' ', r['name']).strip()
        try:
            lat = round(float(r['latitude_deg']), 3)
            lon = round(float(r['longitude_deg']), 3)
        except (ValueError, TypeError):
            lat, lon = None, None
        entry = [name, r['municipality'].strip(), (r['iata_code'] or '').strip().upper(), r['iso_country'].strip()]
        if lat is not None and lon is not None:
            entry.extend([lat, lon])
        if code not in keep or rank > keep[code][0]:
            keep[code] = (rank, entry)
        counts[t] = counts.get(t, 0) + 1
data = {k: v[1] for k, v in sorted(keep.items())}
# City as announced to passengers, where OurAirports lists the local municipality instead
CITY_OVERRIDES = {
    'WMKK': 'Kuala Lumpur',
    'WADD': 'Denpasar, Bali',
    'WIMM': 'Medan',
    'VVNB': 'Hanoi',
    'VDPP': 'Phnom Penh',
    'VDTI': 'Phnom Penh',
    'RPLL': 'Manila',
    'ZGGG': 'Guangzhou',
    'ZSPD': 'Shanghai',
    'RCTP': 'Taipei',
    'RJAA': 'Tokyo',
    'YSSY': 'Sydney',
    'LFPG': 'Paris',
}
for code, city in CITY_OVERRIDES.items():
    if code in data:
        data[code][1] = city
js = ("/**\n * FltSumm — ICAO airport name & coordinate lookup (offline).\n"
      " * Source: OurAirports open data (https://ourairports.com/data/), public domain.\n"
      " * Scope: large & medium airports, plus small airports with scheduled service, that have a 4-letter ICAO code.\n"
      " * Format: ICAO -> [name, municipality, IATA, ISO country, lat, lon]. Regenerate with the build script noted in README.\n */\n"
      "window.AIRPORTS = " + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ";\n")
open(out, 'w', encoding='utf-8').write(js)
print(len(data), 'airports', counts, round(len(js.encode())/1024), 'KB')
