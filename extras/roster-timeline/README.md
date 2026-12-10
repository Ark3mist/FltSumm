# RosterTimeline (standalone)

The month duty timeline from FltSumm's ROST 0B, with **Early start**, **Night duty** and **Late finish** highlighted. Two files, no dependencies, and it works offline. Time zones come from the browser's `Intl` API, DST included.

- `roster-timeline.js`: the component (global `RosterTimeline`)
- `roster-timeline.css`: styles; theme through `--rtl-*` variables, light theme with class `rtl-light`
- `demo.html`: working example with made-up data

## Highlights

| Mark | Rule (defaults, OM-A style) | Shown as |
|---|---|---|
| **E** Early start | report time 05:00–06:59 local | amber column + amber cap on the report time + E badge |
| **N** Night duty | any part of the duty in 02:00–04:59 local | pink column + pink outline on the duty bar + N badge |
| **L** Late finish | duty ends 01:00–01:59 local | purple column + purple cap on the end time + L badge |

Flags are computed on the **report station's** local clock, the way FTL schemes define them. The columns are drawn in **base** local time. An outstation duty (for example a report in HYD, UTC+5:30, with a KUL base) can therefore carry a mark outside the columns. That is correct, not a bug.

Change the windows with `windows`, for example `{ early: { from: 300, to: 420, label: 'EARLY', title: '...' } }` (minutes after local midnight, `to` exclusive).

## Use

```html
<link rel="stylesheet" href="roster-timeline.css">
<div id="tl"></div>
<script src="roster-timeline.js"></script>
<script>
  RosterTimeline.render(document.getElementById('tl'), {
    from: '2026-12-01',
    to: '2026-12-31',
    baseZone: 'Asia/Kuala_Lumpur',           // rows and columns use base local time
    duties: [
      {
        reportMs: Date.UTC(2026, 11, 24, 12, 10),  // UTC instants (ms)
        endMs: Date.UTC(2026, 11, 24, 18, 20),
        reportZone: 'Asia/Kuala_Lumpur',     // zone of the REPORT station (IANA name or fixed offset in minutes)
        kind: 'flight',                      // 'flight' | 'ground'
        label: 'MH198',
        done: false,                         // true = green bar
        blocks: [[Date.UTC(2026, 11, 24, 13, 25), Date.UTC(2026, 11, 24, 17, 50)]], // optional inner block bars
        note: '6:20',                        // optional right-column text (e.g. FDP margin)
        noteLevel: 'caution'                 // optional: 'caution' | 'warning'
        // flags: ['night']                  // optional: pass your own flags instead of computing them
      }
    ],
    dayCodes: { '2026-12-01': 'AD', '2026-12-20': 'D' }, // optional text for empty days
    clockLabel: 'home base KUL (UTC+8)',     // optional: names the axis clock in the legend
    bands: true                              // optional: false hides the shaded windows (use on a UTC axis)
  });
</script>
```

Rosters printed in station local time convert with `RosterTimeline.localToUtc('2026-12-24', '20:10', 'Asia/Kuala_Lumpur')`.

Other exports:
- `RosterTimeline.svg(opts)`: the SVG markup only
- `RosterTimeline.computeFlags(duty, baseZone, windows)`: returns `['early','night','late']` (subset)
- `RosterTimeline.localParts(ms, zone)`: `{ date, mins }` local wall clock
- `RosterTimeline.offsetMins(zone, ms)`: zone offset in minutes
- `RosterTimeline.DEFAULT_WINDOWS`

The same file runs in Roster-Convert as `timeline.js` (axis in home-base time, or UTC with `bands: false`).

A bar that crosses local midnight continues on the next day's row. Labels and badges sit on the report day's row.
