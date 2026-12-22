# Tides forecast archive

An archive of every forecast issued by the NWS California Nevada River Forecast Center
(CNRFC) for a few points in and near the Sacramento–San Joaquin Delta, starting
22 December 2026.

CNRFC publishes only its latest forecast for each point, so past forecasts are lost unless
someone saves them. A GitHub Action here checks every hour and saves each new forecast.
That makes it possible to judge the forecasts later: for any moment, every forecast made
before it, how it changed, and how far off it was. Used by the
[Tide Cycle Explorer](https://rlanzafame.github.io/tides/).

## Points

| ID | Place | Value |
|---|---|---|
| MLIC1 | Sacramento River Delta, Mallard Island | stage (ft) |
| ATIC1 | San Joaquin River, Antioch | stage (ft) |
| RVBC1 | Sacramento River, Rio Vista | stage (ft) |
| FPOC1 | Sacramento River, Freeport | flow (cfs) |
| VNSC1 | San Joaquin River, Vernalis | stage (ft) and flow (cfs) |
| LSBC1 | Yolo Bypass, Lisbon | stage (ft) |

## Files

- `data/<ID>/<YYYY>/<ID>_<YYYY-MM-DDTHHMM>Z.csv`: one forecast, named by its issuance time
  in UTC. The CSV is stored exactly as CNRFC serves it from
  `https://www.cnrfc.noaa.gov/graphicalRVF_csv.php?id=<ID>`: about 5 days observed and 5
  days forecast, hourly. The columns are issuance time, valid time (both Pacific local
  time), value, trend, threshold status and Observed/Forecast.
- `data/issuances.csv`: one line per saved forecast (point, issuance time in UTC and
  Pacific, file, rows, forecast rows, time saved).

Files can be read directly, for example
`https://raw.githubusercontent.com/rlanzafame/tides-forecast-archive/main/data/issuances.csv`.

## Notes

- CNRFC usually issues forecasts two to four times a day. The check runs at about 17
  minutes past each hour. GitHub can delay scheduled runs, and a forecast replaced within
  the hour would be missed.
- The data is from NOAA/NWS (public domain). This archive is not affiliated with NOAA.
- To run the fetch by hand: `node scripts/fetch.mjs` (Node 22 or newer).
