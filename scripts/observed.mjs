#!/usr/bin/env node
// Save the observed CDEC readings at the archived forecast points, so they stay available after
// they drop out of a short live window (the Tide Cycle Explorer's published site has 45 days).
//
// Event data (every 15 minutes), one file per series and UTC month:
//   data/observed/<STA>_<sensor>/<YYYY>/<STA>_<sensor>_<YYYY-MM>.csv   columns: time_utc,value
// CDEC serves these in Pacific Standard Time all year (UTC−8, no daylight time); they are
// converted to UTC here. Re-running merges with what is saved (CDEC's values win), so revised
// readings replace the old ones and a run can overlap the last.
//
// Usage:
//   node scripts/observed.mjs                   last 10 days (the daily run)
//   node scripts/observed.mjs --from 2015-01-01 [--to 2016-12-31]   backfill, a month at a time

import fs from 'node:fs';
import path from 'node:path';

// [CDEC station, sensor, units, forecast point, name]
export const SERIES = [
  ['MAL', 1, 'ft', 'MLIC1', 'Sacramento River at Mallard Island, stage'],
  ['ANH', 1, 'ft', 'ATIC1', 'San Joaquin River at Antioch, stage'],
  ['RVB', 1, 'ft', 'RVBC1', 'Sacramento River at Rio Vista Bridge, stage'],
  ['FPT', 1, 'ft', 'FPOC1', 'Sacramento River at Freeport, stage'],
  ['FPT', 20, 'cfs', 'FPOC1', 'Sacramento River at Freeport, flow'],
  ['VNS', 1, 'ft', 'VNSC1', 'San Joaquin River at Vernalis, stage'],
  ['VNS', 20, 'cfs', 'VNSC1', 'San Joaquin River at Vernalis, flow'],
  ['LIS', 1, 'ft', 'LSBC1', 'Yolo Bypass at Lisbon, stage'],
  ['LIS', 20, 'cfs', 'LSBC1', 'Yolo Bypass at Lisbon, flow'],
];

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'data', 'observed');
const DAY = 86400e3;
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};
const ymd = (t) => new Date(t).toISOString().slice(0, 10);

async function fetchText(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'tides-forecast-archive (daily, github.com/rlanzafame/tides-forecast-archive)' } });
      if (r.ok) return await r.text();
      console.log(`  HTTP ${r.status}`);
    } catch (e) {
      console.log(`  ${e.cause?.code || e.message}`);
    }
    await new Promise((s) => setTimeout(s, 5000 * attempt));
  }
  return null;
}

/** CDEC rows for [day0, day1] (Pacific dates, inclusive) → Map(time_utc ISO → value). */
async function cdec(sta, sensor, day0, day1) {
  const url = `https://cdec.water.ca.gov/dynamicapp/req/CSVDataServlet?Stations=${sta}&SensorNums=${sensor}&dur_code=E&Start=${day0}&End=${day1}`;
  const text = await fetchText(url);
  if (text == null) return null;
  const out = new Map();
  for (const line of text.split(/\r?\n/).slice(1)) {
    const c = line.split(',');
    const m = (c[4] || '').match(/^(\d{4})(\d{2})(\d{2}) (\d{2})(\d{2})$/);
    const v = Number(c[6]);
    if (!m || c[6] === undefined || c[6].trim() === '' || c[6].trim() === '---' || !Number.isFinite(v)) continue;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 8, +m[5]); // PST → UTC
    out.set(new Date(t).toISOString().slice(0, 16) + 'Z', v);
  }
  return out;
}

function fileFor(sta, sensor, month) {
  const key = `${sta}_${sensor}`;
  return path.join(ROOT, key, month.slice(0, 4), `${key}_${month}.csv`);
}

/** Merge readings into the monthly files; returns the number of readings added or changed. */
function merge(sta, sensor, readings) {
  const byMonth = new Map();
  for (const [t, v] of readings) {
    const m = t.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, new Map());
    byMonth.get(m).set(t, v);
  }
  let changed = 0;
  for (const [month, rows] of byMonth) {
    const file = fileFor(sta, sensor, month);
    const all = new Map();
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n').slice(1)) {
        const [t, v] = line.split(',');
        if (t) all.set(t, Number(v));
      }
    }
    for (const [t, v] of rows) {
      if (all.get(t) !== v) changed++;
      all.set(t, v);
    }
    const keys = [...all.keys()].sort();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'time_utc,value\n' + keys.map((t) => `${t},${all.get(t)}`).join('\n') + '\n');
  }
  return changed;
}

function writeStations() {
  fs.mkdirSync(ROOT, { recursive: true });
  const lines = ['cdec_station,sensor,units,forecast_point,name,folder'];
  for (const [sta, sensor, units, point, name] of SERIES) lines.push([sta, sensor, units, point, `"${name}"`, `${sta}_${sensor}`].join(','));
  fs.writeFileSync(path.join(ROOT, 'stations.csv'), lines.join('\n') + '\n');
}

async function main() {
  writeStations();
  const now = Date.now();
  const from = arg('--from');
  const to = arg('--to') || ymd(now);
  // Periods: one for the daily run, whole months for a backfill (CDEC is slow on long spans).
  const periods = [];
  if (!from) periods.push([ymd(now - 10 * DAY), ymd(now + DAY)]);
  else {
    let [y, m] = from.split('-').map(Number);
    while (true) {
      const a = `${y}-${String(m).padStart(2, '0')}-01`;
      if (a > to) break;
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      periods.push([a, last < to ? last : to]);
      m++;
      if (m > 12) (m = 1), y++;
    }
  }
  let failed = 0, total = 0;
  for (const [sta, sensor] of SERIES) {
    let n = 0;
    for (const [a, b] of periods) {
      const r = await cdec(sta, sensor, a, b);
      if (!r) {
        console.log(`${sta} ${sensor} ${a}…${b}: no response`);
        failed++;
        continue;
      }
      n += merge(sta, sensor, r);
      await new Promise((s) => setTimeout(s, 500));
    }
    console.log(`${sta} sensor ${sensor}: ${n} readings added or changed`);
    total += n;
  }
  console.log(`done: ${total} readings, ${failed} failed requests`);
  if (failed && failed === SERIES.length * periods.length) process.exit(1);
}

main();
