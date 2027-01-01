# FltSumm UI audit and navigation options

Baseline: commit `ec2f5b8`, cache label `fltsumm-efb-v116`. No application file was changed.

**Recommendation: Option B, built in two steps.** Step 1 moves one block, the 4C Close Out panel, from SUMM to OOOI. That fixes the worst problem. Step 2 merges OFP and FLT.

How to read the evidence:

- **Measured**: the unmodified app was run locally in a browser that was already on the machine, with its built-in samples. Nothing was installed.
- **Tested**: the HTML was rearranged in memory and run with the real, unedited JavaScript.
- **Judgement**: my opinion, not tested.

## 1. What is wrong, in order of cost

The number of tabs is not the main problem. Six is workable. What costs time is that one job is split across tabs, and the most important button is buried.

| # | Finding | Evidence |
|---|---|---|
| 1 | **Close Flight is at the bottom of SUMM**, below two report panels. On an iPad in landscape it is 1,691 px down a screen 820 px high. In portrait it is 2,037 px down a 1,180 px screen. | Measured, 3-sector duty, all values filled |
| 2 | **A rejected close throws you to another tab.** `handleCloseFlight` calls `jumpToField`, which opens OOOI or OFP. You then go back to SUMM and scroll down again. | `app.js:4547`, tested |
| 3 | **"READY TO CLOSE" goes green when every value is still PLAN.** After loading an OFP, with no actual times entered, the pill and the SUMM dot are both green. The only barrier is a system confirm box. | `app.js:3540-3551`, tested |
| 4 | **SETT mixes tools with set-once settings.** 70 controls, 2,852 px tall in landscape. The FTL calculator (5A) sits with cache, sync and taxi defaults. | Measured |
| 5 | **Test sample buttons and the paste box take prime space on OFP.** Uploading a file is the main action, but it is styled as secondary. | `index.html:312-383` |
| 6 | **Start Fresh is a header icon between History and Sync.** It clears the current flight, and it is next to icons you use often. | `index.html:94` |

## 2. Inventory

There are no URL routes. `switchTab()` shows one of six panes and hides the rest. The last tab is remembered on the device.

### Tabs and panels

Heights are iPad landscape. Viewport height is 820 px.

| Tab | Panels | Height | Visible controls |
|---|---|---|---|
| ROST | 0A Import, 0B Rest & Days Off, 0C Standby & Call-Up, 0D Duties, 0E Cumulative Limits, 0F Crew Log, 0G Month Summary, 0H Allowances | 1,633 (no roster loaded) | 21 |
| OFP | 1 Parse, 2 Flight Identification | 731 | 22 |
| FLT | Flight card, 2A Crew & POB, 2B Pre-Departure, 2C Announcements | 1,630 | 49 |
| OOOI | 3A Times, 3B Fuel | 600 | 20 |
| SUMM | 4A Delay Reason (ICC), 4B Duty Summary, 4C Close Out, action bar | 2,085 (items outstanding) | 21 |
| SETT | 5A FTL, 5B Taxi, 5C Tasks, 5E Roster Rules, 5D Storage, 5F Sync | 2,852 | 70 |

### Always on screen or conditional

| Element | When it shows |
|---|---|
| Header: clock, alerts, New Sector, History, Start Fresh, Sync, day/night | Always. New Sector hides when a duty is loaded |
| Duty strip: day, RPT, FDP, Latest IN, limit chip, sector pills, ICC Report, Exit Day | Duty loaded |
| Closed strip with Unlock | Sector closed |
| Validation banner | Close rejected |

### Overlays (12)

| Overlay | Opened from |
|---|---|
| History drawer | Header |
| Range summary, Logbook export, Restore duty, Share / Import | History drawer |
| Delay reason | Delay chips in 3A, or a jump from the close-out list |
| Crew role confirm, Select duty day | Crew report load |
| New sector | Header |
| Airport name edit | Flight card |
| Show ICC (full screen) | 4A |
| General question box: alerts, cumulative limits, after-close prompt | Several places |

### Hidden by default

| Element | Status |
|---|---|
| KG/LBS toggle in 3B (`btn-unit-kg`, `btn-unit-lbs`) | Hidden. App is KG only. JS still uses both |
| Print button (`btn-print-log`) | Hidden and disabled. The closed-sector text still says "Export PDF or Print below" |
| Block Time and Flight Time tiles in 3A | Hidden. Values are still calculated |
| Third crew row, cabin positions, ASR and FTL reference boxes, announcement editor, sync live view, history edit bar | Shown on demand |

## 3. Where one job spans several tabs

| Job | You enter here | You need it there |
|---|---|---|
| **Close a sector** | OFP 2 (date, flight, route, STD, STA), OOOI 3A/3B, delay window | SUMM 4C |
| **Make an arrival announcement** | OOOI 3A times set the ETA | FLT 2C and flight card |
| **Check crew after an OFP load** | OFP 1 can change the PIC name | FLT 2A staff number and licence |
| **Correct a plan value** | SETT 5B taxi, OFP 2 schedule | OOOI grey PLAN boxes |
| **Check FDP** | OOOI times, crew report | Duty strip, SUMM 4A, SETT 5A |
| **Load a rostered duty** | ROST 0A or 0D | App then opens OFP for the crew report |
| **Change default tasks** | SETT 5C | FLT 2B |
| **Work out allowances** | SETT 5E grade and meal rule | ROST 0H |
| **Cumulative hours** | ROST, History | SETT 5A |

### Redundant controls

| Duplicate | Where |
|---|---|
| Same duty report PDF, same function | 4A, action bar, Show ICC window |
| Delay report | 4A panel and Show ICC window |
| Cumulative limits | ROST 0E, limit chip, SETT 5A, after-close box, History range summary |
| FDP check | SETT 5A, ROST 0C (different inputs: 0C is for a call-out) |
| Sync and share | Header icon, SETT 5F, Share window |
| Unlock | Closed strip and action bar |

Some duplicates are useful. The limit chip and 0E serve different moments. The three PDF buttons do not.

## 4. Options at a glance

Assumed sequence for one sector: load OFP, crew and tasks, OUT/OFF, cruise announcement, ON/IN and fuel, close.

| | Today | A: Single page | B: Four views | C: Split and steps |
|---|---|---|---|---|
| Bottom bar | 6 | 3 | 4 + narrow SETT | 4 steps + ROST + SETT |
| Tab changes, clean close | 5 | 0 | 3 | 4 |
| Tab changes, one missing OOOI item | 7 | 0 | 3 | 4 |
| Showing the ICC report as well | +0 | +1 | +1 | +1 |
| Close Flight position, landscape | 1,691 px | 3,554 px expanded | Pinned in OOOI | Always on screen |
| Page height while flying, landscape | 931 px | 3,722 px expanded | 963 px | Not measured |
| Works with today's JS unedited | Yes | Yes, with a stale-data hazard | **Yes** | **Yes** |

Heights are from the real app with its HTML rearranged, not from the mockups. The mockups hide more, so they look shorter.

## 5. Tab mapping matrix

"Same" means the panel keeps its current tab.

| Feature today | A: Single page | B: Four views | C: Split and steps |
|---|---|---|---|
| ROST 0A, 0B, 0D, 0E | ROST, two columns | ROST, two columns | ROST |
| ROST 0C, 0F, 0G, 0H | ROST, collapsed | ROST, collapsed | ROST, collapsed |
| OFP 1 upload | SECTOR, collapsed | PREP, upload is the main button | Step 1 |
| OFP 1 paste box, samples, clear | Under "Paste text" | Under "Paste text" | Under "Paste text" |
| OFP 2 identification | SECTOR, collapsed | PREP | Step 1 |
| FLT flight card | SECTOR, open | PREP, top of right column | Step 2 |
| FLT 2A crew | SECTOR, collapsed | PREP | Step 2 |
| FLT 2B pre-departure | SECTOR, collapsed | PREP | Step 2 |
| FLT 2C announcements | SECTOR, collapsed | PREP | Step 2 |
| OOOI 3A times | SECTOR, open | OOOI (same) | Step 3 |
| OOOI 3B fuel | SECTOR, open | OOOI (same) | Step 3 |
| 3B OFP fuel reference | Under a fold | Under a fold | Under a fold |
| SUMM 4C close out, action bar | SECTOR, below fuel | **OOOI**, right column or pinned | **Always visible pane** |
| SUMM 4A delay report | SECTOR, shown on request | SUMM (same) | Step 4 |
| SUMM 4B duty summary | SECTOR, shown on request | SUMM (same) | Step 4 |
| SETT 5A FTL calculator | SETT, first, open | SETT, first, open | SETT, first, open |
| SETT 5B, 5C, 5E, 5D, 5F | SETT, collapsed, grouped | SETT, collapsed, grouped | SETT, collapsed, grouped |
| Header: alerts, History, Sync, day/night, New Sector | Same | Same | Same |
| Header: Start Fresh | SETT | SETT | SETT |
| Duty strip, closed strip, validation banner | Same | Same | Same |
| All 12 overlays | Same | Same | Same |

The mockups do not draw New Sector because the app hides it when a duty is loaded. They also leave out the ICC Report shortcut and the sector delete button. Both stay in the app.

## 6. Option A: single-page sector

**Navigation:** `ROST | SECTOR | SETT`. All sector panels are on one page, with collapsible sections and a row of jump links.

```
+------------------------------------------+
| FltSumm            03:26:40Z  ! H S D    |
| Day 1  RPT  FDP  Latest IN               |
| [XX101 ok] [XX102 now] [XX103]           |
| Load Crew PA Times Fuel CLOSE Report     |  <- jump links, pinned
| 1  Load OFP                          [+] |
| 2  Flight identification             [+] |
| [ Flight card 00:40 ]                    |
| 2A Crew [+]   2B Tasks [+]   2C PA   [+] |
| 3A OUT OFF ON IN                     [-] |
| 3B Fuel                              [-] |
| 4C Close out   [ Close Flight ]      [-] |
| 4A Report                            [+] |
+------------------------------------------+
|    ROST    |    SECTOR    |     SETT     |
+------------------------------------------+
```

| Improves | Degrades |
|---|---|
| No tab changes in a sector | Longest scroll of the three. 3,722 px in landscape when expanded |
| Everything can be found by scrolling | You manage which sections are open |
| Missing items are on the same page | Tapping a sector pill goes to the top of the page, not to the times |

**Risk: high.** 4A and 4B only refresh while SUMM is the active tab (`app.js:3811`). With all panes showing, I changed OOOI times and the on-screen report did not update. It can show old times as if they were current. The CSS fix is to hide 4A and 4B until they are requested. A complete fix needs a JS edit, which your engine lock rules out.

## 7. Option B: four views (recommended)

**Navigation:** `ROST | PREP | OOOI | SUMM | sett`. PREP is OFP and FLT together. OOOI gains Close Out.

```
Landscape, OOOI
+----------------------------+-------------+
| Day 1  RPT  FDP  Latest IN               |
| [XX101 ok] [XX102 now] [XX103]           |
+----------------------------+-------------+
| 3A OUT  OFF  ON  IN        | 4C Close out|
|    02:57 03:09 plan plan   | 1 item left |
|    +12m DELAY, tap         | [ ] ASR     |
+----------------------------+ [ ] FTL     |
| 3B Block T/O Ldg On-chocks | Remarks     |
|    Taxi  Trip  Used        | [CLOSE FLT] |
+----------------------------+-------------+
|  ROST  |  PREP  |  OOOI  |  SUMM  | sett |
+------------------------------------------+

Portrait / phone: one column, Close Flight pinned above the bar.
```

| Improves | Degrades |
|---|---|
| Fix a missing time or fuel figure beside the Close button | PREP is long: 3,526 px in portrait before tidying |
| Times, fuel and close nearly fit one landscape screen | Cruise announcements are still one tap away in PREP |
| ROST, OOOI, SUMM and SETT keep their names and places | OFP and FLT muscle memory must be relearned |

**Risk: low.** The full run passed with unedited JS: load duty, enter times, reject a close, correct it, close, move to the next sector.

| Issue | Mitigation |
|---|---|
| A pinned Close button is easier to hit by accident | Keep it as an amber outline until every value is actual. CSS only, tested. Validation, the PLAN confirm and Unlock still apply |
| A pinned Close button sits under the pop-up messages | Move messages up on the OOOI view. CSS only, tested |
| `#tab-oooi` styling puts a heavy border on the Remarks box (`styles.css:2026`) | One override, tested |
| The green dot is attached to the SUMM button | Move `#tab-summary-dot` to the OOOI button, keep its ID |
| Pasting a screenshot only works when OFP is the active tab (`app.js:10269`) | The PREP button opens `ofp`. After a jump to a crew field, tap PREP once |
| Left and right arrow keys still step through the hidden FLT tab | Keyboard only. Accept it or edit one JS line |
| Two-column PREP needs its own layout CSS | My first attempt at this did not take effect. Allow time for it |

## 8. Option C: split pane and steps

**Navigation:** `ROST | 1 Load | 2 Crew | 3 Times | 4 Report | SETT`. Close Out stays visible through every step.

```
Landscape                                    Phone
+-----------+----------------------------+   +----------------+
| 4C Close  | 3A OUT  OFF  ON  IN        |   | 3A OUT   OFF   |
| 1 item    |                            |   |    ON    IN    |
| [ ] ASR   | 3B Fuel                    |   | 3B Fuel        |
| [ ] FTL   |                            |   | [Next: report] |
| Remarks   |                            |   +----------------+
| [CLOSE]   | [ Next: report > ]         |   | 4C 1 item    ^ |
+-----------+----------------------------+   | [   CLOSE    ] |
|ROST| 1 Load |2 Crew|3 Times|4 Rpt|SETT|   |R|(1)(2)(3)(4)|S|
+----------------------------------------+   +----------------+
```

| Improves | Degrades |
|---|---|
| What is missing is visible from every step | Same number of bar items as today |
| Best guide for a new user | Pane takes 330 px of landscape width during prep, when closing is not relevant |
| Portrait and phone show one step at a time | About 110 px of every phone screen is used by the pinned pane |

**Risk: medium.** The same full run passed with unedited JS. Extra `data-tab` buttons inside `#tab-list` work as "Next" buttons.

| Issue | Mitigation |
|---|---|
| "Next" buttons only work inside `#tab-list`, because that is where the click listener is | Place them in the bar area with CSS, not inside the page content |
| Jump labels say "Form" for items outside a tab pane (`app.js:1429`) | Cosmetic. No validated field moves out of a pane |
| Steps suggest a fixed order, but flights do not run in order | Every step stays tappable |
| Same accidental-tap and message-overlap issues as B, on every screen | Same mitigations |

## 9. DOM rules for any option

488 element IDs exist. At least 391 are named in `app.js`, `roster.js` or `sync.js`.

| Rule | What breaks otherwise |
|---|---|
| **Never delete an ID. Hide it or move it.** | I removed `#tabbtn-summary`, which contains `#tab-summary-dot`. The app stopped at start-up with no clock and no event handlers |
| Keep the six `#tab-*` panes and do not nest them | `switchTab` and `jumpToField` |
| Keep `panel-roster-*` in `#tab-roster` | Alert "Show" buttons open ROST, then scroll to the panel |
| Keep `panel-settings-ftl` and `panel-settings-sync` in `#tab-settings` | "Load into SETT 5A" and sync alerts would scroll to a hidden panel |
| Keep `panel-ident` in the same view as the OFP upload | The app scrolls to it after a parse and says "auto-filled below" |
| Keep `section.panel > .panel-header + .panel-body` as direct children | Collapse buttons are not added |
| Do not put required fields inside a closed `<details>` | `jumpToField` opens collapsed panels, but not `<details>` |
| Keep SETT opened by a button in `#tab-list` | The cache figures refresh from that click |
| Keep panel numbers (0A to 5F) and the names ROST and SETT | Messages in the JS refer to "ROST 0B", "SETT 5A" and others. Renaming leaves wrong directions |
| Keep `#delay-modal` working from OOOI | The close-out list opens it directly |

Text in the JS that mentions "OFP tab" or "Flight tab" will be slightly wrong under B and C. Fixing it needs a small JS text edit, which needs your approval.

## 10. What could go wrong after release

| Threat | Likely error | Defence |
|---|---|---|
| Layout changes mid-roster | You look for OFP or FLT under pressure | Release on a day off. Ship step 1 alone first |
| iPad has an older Safari | Merged views need CSS `:has()` with Safari 15.4 or later | Check the iPad version first. The app already uses `:has()` once |
| Offline cache holds the old version | Two devices show different layouts | New cache label, confirm it in SETT 5D on each device |
| Design follows my assumed sequence | You optimise a path you do not fly | Note your real tab changes for two sectors before choosing |

## 11. Not verified

- Nothing was tested on a real iPad or in Safari. Browser tests used Chromium.
- PDF and OCR paths were not tested. Those libraries load from a host this environment blocks.
- ROST was measured empty. A loaded roster will be taller.
- Tab-change counts come from the code and the assumed sequence, not from your actual use.
