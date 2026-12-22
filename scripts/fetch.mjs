#!/usr/bin/env node
// Save each new CNRFC forecast issuance for a few forecast points.
//
// CNRFC publishes only the latest forecast per point
// (https://www.cnrfc.noaa.gov/graphicalRVF_csv.php?id=<ID>: 5 days observed + ~5 days
// forecast, hourly, issuance time on every row). Run this often (hourly); it stores a file
// only when the issuance time is new:
//   data/<ID>/<YYYY>/<ID>_<YYYY-MM-DDTHHMM>Z.csv   (issuance time in UTC)
// and adds a line to data/issuances.csv. The CSV is stored exactly as served.
//
// Usage: node scripts/fetch.mjs [ID ...]      (default: the points below)

import fs from 'node:fs';
import path from 'node:path';

const POINTS = ['MLIC1', 'ATIC1', 'RVBC1', 'FPOC1', 'VNSC1', 'LSBC1'];
const ids = process.argv.slice(2).length ? process.argv.slice(2) : POINTS;
const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'data');
const INDEX = path.join(DATA, 'issuances.csv');

// "12/22/2026 07:34 AM" in Pacific time -> Date (UTC), handling PST/PDT.
function pacificToUtc(s) {
  const m = s.trim().match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}) (AM|PM)$/);
  if (!m) return null;
  const h = (Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0);
  for (const off of [8, 7]) {
    const t = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], h + off, +m[5]));
    const local = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false, day: 'numeric',
    }).formatToParts(t);
    const lh = Number(local.find((p) => p.type === 'hour').value) % 24;
    const ld = Number(local.find((p) => p.type === 'day').value);
    if (lh === h && ld === +m[2]) return t;
  }
  return null;
}

async function fetchText(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'tides-forecast-archive (hourly, github.com/rlanzafame/tides-forecast-archive)' } });
      if (r.ok) return await r.text();
      console.log(`  HTTP ${r.status}`);
    } catch (e) {
      console.log(`  ${e.cause?.code || e.message}`);
    }
    await new Promise((s) => setTimeout(s, 5000 * attempt));
  }
  return null;
}

async function main() {
  fs.mkdirSync(DATA, { recursive: true });
  if (!fs.existsSync(INDEX)) fs.writeFileSync(INDEX, 'id,issued_utc,issued_pacific,file,rows,forecast_rows,saved_utc\n');
  let saved = 0, failed = 0;
  for (const id of ids) {
    const text = await fetchText(`https://www.cnrfc.noaa.gov/graphicalRVF_csv.php?id=${id}`);
    const lines = text ? text.split(/\r?\n/).filter((l) => l.trim()) : [];
    const issuedText = lines[1] ? lines[1].split(',')[0] : '';
    const issued = pacificToUtc(issuedText);
    if (!issued || !/^Issuance/.test(lines[0])) {
      console.log(`${id}: no usable forecast (${text ? 'unexpected content' : 'no response'})`);
      failed++;
      continue;
    }
    const stamp = issued.toISOString().slice(0, 16).replace(':', '');
    const rel = `${id}/${stamp.slice(0, 4)}/${id}_${stamp}Z.csv`;
    const file = path.join(DATA, rel);
    if (fs.existsSync(file)) {
      console.log(`${id}: ${stamp}Z already saved`);
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    const rows = lines.length - 1;
    const fcRows = lines.slice(1).filter((l) => /,Forecast\s*$/.test(l)).length;
    fs.appendFileSync(INDEX, [id, issued.toISOString().slice(0, 16) + 'Z', issuedText.trim(), rel, rows, fcRows,
      new Date().toISOString().slice(0, 16) + 'Z'].join(',') + '\n');
    console.log(`${id}: saved ${rel} (${rows} rows, ${fcRows} forecast)`);
    saved++;
    await new Promise((s) => setTimeout(s, 1000));
  }
  console.log(`saved ${saved}, failed ${failed}`);
  if (failed === ids.length) process.exit(1); // nothing reachable: make the run show red
}

main();
