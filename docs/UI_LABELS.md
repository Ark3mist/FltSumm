# FltSumm label map

Codes used when asking for a change, e.g. "0G.14d: make it bold". Box = `panel.number`, table column = box code + letter.
Made from app v121 by labelling the screens. Numbers stay with the box: when a box is added, give it the next free number, do not renumber.
Repeated rows carry one code. In code, find a box from the panel selector and its visible name.

## H Header (top bar)

Where: every page. Selector: `header.efb-header`. The + button hides while a duty day is loaded.

- H.1 App name and online status
- H.2 UTC clock
- H.3 Warnings and cautions
- H.4 New sector (+)
- H.5 Flight history
- H.6 Start fresh (clear)
- H.7 Sync devices
- H.8 Day / night

## D Duty strip (flight cards)

Where: every page. Selector: `#duty-day-strip`

- D.1 Day and date
- D.2 Report time (RPT)
- D.3 Max FDP
- D.4 Latest on-chocks (Latest IN)
- D.5 Cumulative limit figure
- D.6 ICC Report button
- D.7 Exit Day button
- D.8 Flight card, selected sector
- D.9 Transit time
- D.10 Flight card, other sector
- D.11 Add sector (+ Sector)

## N Tab bar (bottom)

Where: every page. Selector: `[role=tablist]:has(#tabbtn-roster)`

- N.1 Rost tab
- N.2 OFP tab
- N.3 FLT tab
- N.4 Oooi tab
- N.5 Summ tab
- N.6 Sett tab

## 0A to 0H Minimised panels: key figures

Where: ROST. Selector: `#tab-roster`

- 0A.0 0A key figures (shown only when minimised)
- 0B.0 0B key figures (shown only when minimised)
- 0C.0 0C key figures (shown only when minimised)
- 0D.0 0D key figures (shown only when minimised)
- 0E.0 0E key figures (shown only when minimised)
- 0F.0 0F key figures (shown only when minimised)
- 0G.0 0G key figures (shown only when minimised)
- 0H.0 0H key figures (shown only when minimised)

## 0A Roster Import & Audit

Where: ROST. Selector: `#panel-roster-import`

- 0A.1 Upload roster PDF button
- 0A.2 Next duty card
- 0A.3 Load duty into app button
- 0A.4 Roster details chips (fleet, rank, base, issue date)
- 0A.5 Month switch
- 0A.6 Duties
- 0A.7 Sectors
- 0A.8 Block (from times)
- 0A.9 Duty (from times)
- 0A.10 Cross-check list
- 0A.11 Remove roster button

## 0B Rest & Days Off

Where: ROST. Selector: `#panel-roster-legal`

- 0B.1 Day-off warning box
- 0B.2 Days off, these 4 weeks
- 0B.3 Days since last day off
- 0B.4 Last 2 days off together
- 0B.5 Days calendar
- 0B.6 Calendar colour key
- 0B.7 Rest between duties
- 0B.8 8 days off in 4 weeks
- 0B.9 7 days between days off
- 0B.10 2 days off together
- 0B.11 Footnote

## 0C Standby & Call-Up

Where: ROST. Selector: `#panel-roster-callup`

- 0C.1 What
- 0C.2 Report date / standby date
- 0C.3 Standby start (if any)
- 0C.4 Standby at
- 0C.5 Report
- 0C.6 Last on-chocks
- 0C.7 Sectors
- 0C.8 Block hours (H:MM)
- 0C.9 Check Limits button
- 0C.10 Save to Limits button
- 0C.11 Check result
- 0C.12 Saved list

## 0D Duties: Planned & Flown

Where: ROST. Selector: `#panel-roster-duties`

- 0D.1 Progress chip (sectors flown)
- 0D.2 LIST / TIMELINE switch
- 0D.3 Duty day row (date, report, duty, FDP)
- 0D.4 Duties table
  - 0D.4a Flight
  - 0D.4b Route
  - 0D.4c Plan
  - 0D.4d Company actual
  - 0D.4e Your log
  - 0D.4f Block
  - 0D.4g Status
- 0D.5 Footnote

## 0E Cumulative Limits

Where: ROST. Selector: `#panel-roster-limits`

- 0E.1 Duty 7D
- 0E.2 Duty 14D
- 0E.3 Duty 28D
- 0E.4 Flying 28D
- 0E.5 Tightest point box
- 0E.6 Footnote

## 0F Crew Log

Where: ROST. Selector: `#panel-roster-crew`

- 0F.1 Log totals chips
- 0F.2 Crew search box
- 0F.3 Person row (name, rank, sectors, last flown)
- 0F.4 Footnote

## 0G Month Summary

Where: ROST. Selector: `#panel-roster-summary`

- 0G.1 Month switch
- 0G.2 Status chips (provisional, logged, not logged)
- 0G.3 Month total: Duty
- 0G.4 Month total: Block
- 0G.5 Month total: Sectors
- 0G.6 Month total: Flight duties
- 0G.7 Plan vs log table
  - 0G.7a Row name
  - 0G.7b Plan
  - 0G.7c Log
  - 0G.7d Diff
- 0G.8 Duty by duty table
  - 0G.8a Date
  - 0G.8b Flights
  - 0G.8c Duty: Plan
  - 0G.8d Duty: Log
  - 0G.8e Duty: Diff
  - 0G.8f Block: Plan
  - 0G.8g Block: Log
  - 0G.8h Block: Diff
- 0G.9 Month facts chips (night, early, late, days off, FDP, rest)
- 0G.10 Peak: Duty 7D
- 0G.11 Peak: Duty 14D
- 0G.12 Peak: Duty 28D
- 0G.13 Peak: Flying 28D
- 0G.14 Month duty table
  - 0G.14a Date
  - 0G.14b Flights / item
  - 0G.14c Rpt LT
  - 0G.14d Duty time
  - 0G.14e Block
  - 0G.14f FDP margin
  - 0G.14g Source
- 0G.15 Crew flown with this month
- 0G.16 Copy text button
- 0G.17 Export PDF button

## 0H Allowances

Where: ROST. Selector: `#panel-roster-allowances`

- 0H.1 Month switch
- 0H.2 Grade and status chips
- 0H.3 Productivity (PA)
- 0H.4 Block over 80 h
- 0H.5 Meals (layovers)
- 0H.6 Total
- 0H.7 Plan vs log table
  - 0H.7a RM
  - 0H.7b Plan
  - 0H.7c Log
  - 0H.7d Diff
- 0H.8 Duty by duty table
  - 0H.8a Date
  - 0H.8b Flights
  - 0H.8c PA (RM): Plan
  - 0H.8d PA (RM): Log
  - 0H.8e PA (RM): Diff
  - 0H.8f Meals (rm): Plan
  - 0H.8g Meals (rm): Log
  - 0H.8h Meals (rm): Diff
- 0H.9 PA table
  - 0H.9a Date
  - 0H.9b Flights
  - 0H.9c Duty
  - 0H.9d PA
  - 0H.9e Source
- 0H.10 Block over 80 h bar
- 0H.11 Meals table
  - 0H.11a Layover
  - 0H.11b Duty end → next report
  - 0H.11c B
  - 0H.11d L
  - 0H.11e D
  - 0H.11f Meals
- 0H.12 Rates footnote

## 1 Parse OFP or Crew Trip Report

Where: OFP. Selector: `section[aria-labelledby=heading-ofp]`

- 1.1 Paste box
- 1.2 Upload area
- 1.3 Select PDF button
- 1.4 Select image button
- 1.5 Test format buttons
- 1.6 Clear Parser button
- 1.7 Parse & Auto-Fill button
- 1.8 Parse result message

## 1A Flight Brief: Threats

Where: OFP. Selector: `#panel-brief`

- 1A.1 Flight facts chips
- 1A.2 Copy brief button
- 1A.3 Threat row (phase, title, action)
- 1A.4 Show button
- 1A.5 Before you rely on this box
- 1A.6 What was read footnote

## 1B Weather

Where: OFP. Selector: `#panel-brief-wx`

- 1B.1 Departure weather card
- 1B.2 Destination weather card
- 1B.3 Alternate weather card
- 1B.4 Weather flags
- 1B.5 METAR / TAF text
- 1B.6 Footnote

## 1C En-route Weather

Where: OFP. Selector: `#panel-brief-route`

- 1C.1 Route map
- 1C.2 SIGMET table
  - 1C.2a Route
  - 1C.2b Hazard
  - 1C.2c Valid
- 1C.3 Airspace boundary times
- 1C.4 Airports along the route table
  - 1C.4a Airport
  - 1C.4b Abeam
  - 1C.4c Off track
  - 1C.4d Forecast at that time

## 1D NOTAM & INTAM

Where: OFP. Selector: `#panel-brief-notam`

- 1D.1 Key filter
- 1D.2 INTAM filter
- 1D.3 All filter
- 1D.4 NOTAM search box
- 1D.5 NOTAM row (tags and title)
- 1D.6 Footnote

## 1E Fuel Advice

Where: OFP. Selector: `#panel-brief-fuel`

- 1E.1 Fuel suggestion box
- 1E.2 Fuel build-up table
  - 1E.2a Build-up
  - 1E.2b Time
  - 1E.2c Fuel
- 1E.3 Allowance minutes box
- 1E.4 Try a block figure box
- 1E.5 Result for that figure
- 1E.6 Worth knowing list
- 1E.7 OFP arithmetic check

## 1F Diversion & Fuel Gates

Where: OFP. Selector: `#panel-brief-div`

- 1F.1 Alternates table
  - 1F.1a Alternate
  - 1F.1b Track
  - 1F.1c Time
  - 1F.1d Fuel
  - 1F.1e At that time
- 1F.2 Fuel gates table
  - 1F.2a Fix
  - 1F.2b ETO
  - 1F.2c Plan
  - 1F.2d Minimum
  - 1F.2e Mora
- 1F.3 Release facts

## 2 Flight Identification & Schedule

Where: OFP. Selector: `#panel-ident`

- 2.1 Date (UTC)
- 2.2 Flight No
- 2.3 Aircraft Reg
- 2.4 Route (ICAO)
- 2.5 STD (Off-Chocks)
- 2.6 STA (On-Chocks)
- 2.7 Flight Time (OFP)
- 2.8 Block Time (OFP)

## 2A Crew & Persons on Board

Where: FLT. Selector: `section.crew-panel`

- 2A.1 + Other Crew button
- 2A.2 PIC
- 2A.3 PIC S/N
- 2A.4 PIC Licence No
- 2A.5 FO
- 2A.6 FO S/N
- 2A.7 Role
- 2A.8 Crew
- 2A.9 Pax
- 2A.10 POB
- 2A.11 Cabin crew heading and count
- 2A.12 Cabin position: P1 (ICC)
- 2A.13 Cabin position: P2
- 2A.14 Cabin position: P3
- 2A.15 Cabin position: P4
- 2A.16 Cabin position: A1

## 2B Pre-Departure

Where: FLT. Selector: `#panel-milestones`

- 2B.1 Add Task button
- 2B.2 Task row
- 2B.3 Task name
- 2B.4 T-minus time
- 2B.5 Clock time (UTC)
- 2B.6 Countdown
- 2B.7 Done tick
- 2B.8 Delete task button

## 2C Flight Crew Announcements

Where: FLT. Selector: `#panel-pa-ann`

- 2C.1 Language switch (EN / BM / BM+EN)
- 2C.2 Customize Words button
- 2C.3 Quick announcement buttons
- 2C.4 Announcement type list
- 2C.5 Announcement text

## 3A OOOI Time

Where: OOOI. Selector: `#group-out`

- 3A.1 Reset times to plan button
- 3A.2 Off-Chocks (OUT)
- 3A.3 Airborne (OFF)
- 3A.4 Landed (ON)
- 3A.5 On-Chocks (IN)
- 3A.6 NOW button
- 3A.7 Departure delay reason bar
- 3A.8 Arrival delay reason bar
- 3A.9 Departure vs STD box
- 3A.10 Arrival vs STA box

## 3B Fuel Record

Where: OOOI. Selector: `#group-fuel-off-chocks`

- 3B.1 Reset fuel to plan button
- 3B.2 Block Fuel
- 3B.3 Takeoff Fuel
- 3B.4 Landing Fuel (optional)
- 3B.5 On-Chock Fuel
- 3B.6 OFP Block Fuel
- 3B.7 Sector Fuel
- 3B.8 OFP Trip Fuel
- 3B.9 OFP Taxi Fuel

## 4A Delay Reason (ICC report)

Where: SUMM. Selector: `#day-summary-view`

- 4A.1 Show ICC button
- 4A.2 Copy Text button
- 4A.3 Export ICC PDF button
- 4A.4 Date
- 4A.5 PIC
- 4A.6 FO
- 4A.7 Reporting • KUL
- 4A.8 End Duty (planned) • KUL
- 4A.9 Duty Time
- 4A.10 Cabin crew list
- 4A.11 Delay table
  - 4A.11a Flight
  - 4A.11b Sector
  - 4A.11c STD / ATD (LT)
  - 4A.11d Dep Delay & Reason
  - 4A.11e STA / ATA (LT)
  - 4A.11f Arr Delay & Reason
  - 4A.11g PAX

## 4B Duty Summary: All Sectors

Where: SUMM. Selector: `#day-flight-summary-view`

- 4B.1 Show cabin crew duty tick
- 4B.2 Reporting • KUL
- 4B.3 End Duty (planned) • KUL
- 4B.4 Duty Time
- 4B.5 Max FDP • Table A
- 4B.6 Latest On-Chock • KUL
- 4B.7 Min Rest
- 4B.8 Sector totals table
  - 4B.8a Flight
  - 4B.8b Sector
  - 4B.8c Reg
  - 4B.8d OUT / OFF (Z)
  - 4B.8e ON / IN (Z)
  - 4B.8f Taxi Out
  - 4B.8g Taxi In
  - 4B.8h Block
  - 4B.8i Flight
  - 4B.8j Fuel Saved
  - 4B.8k PAX
  - 4B.8l Status
- 4B.9 Day total row
- 4B.10 Fuel saved bar

## 4C Close Out

Where: SUMM. Selector: `#summary-readiness`

- 4C.1 Ready / closed status pill
- 4C.2 What is missing message
- 4C.3 ASR raised tick
- 4C.4 Commander's Discretion tick
- 4C.5 Remarks box

## C Close Flight buttons (bottom of SUMM)

Where: SUMM. Selector: `#btn-close-flight`

- C.1 Close Flight button
- C.2 Export Duty PDF button

## 5A FTL Calculator

Where: SETT. Selector: `#panel-settings-ftl`

- 5A.1 Load current duty button
- 5A.2 Load cumulative button
- 5A.3 Clear button
- 5A.4 Crew
- 5A.5 Aircraft
- 5A.6 Report at
- 5A.7 Sectors
- 5A.8 First STD (LT)
- 5A.9 Report (LT)
- 5A.10 Last on-chocks (LT)
- 5A.11 Acclimatized
- 5A.12 Extensions, long sectors & delays heading
- 5A.13 Flight crew complement
- 5A.14 Longest sector (H:MM)
- 5A.15 In-flight rest (H:MM)
- 5A.16 Rest taken in
- 5A.17 Split duty rest (H:MM)
- 5A.18 Original report (LT)
- 5A.19 Standby before (H:MM)
- 5A.20 Long-haul variation
- 5A.21 Cumulative hours heading
- 5A.22 Duty last 7 days
- 5A.23 Duty last 14 days
- 5A.24 Duty last 28 days
- 5A.25 Flying last 28 days
- 5A.26 Flying 12 months
- 5A.27 FTL result

## 5B Standard Taxi

Where: SETT. Selector: `#panel-settings-taxi`

- 5B.1 Taxi-Out (minutes)
- 5B.2 Taxi-In (minutes)
- 5B.3 Taxi-Out Fuel
- 5B.4 Taxi-In Fuel
- 5B.5 Reset to Defaults button

## 5C Pre-Departure Task

Where: SETT. Selector: `#panel-settings-sop`

- 5C.1 Reset Offsets button
- 5C.2 T-minus options
- 5C.3 New offset box
- 5C.4 Add offset button
- 5C.5 Default task row
- 5C.6 Add Default Task button
- 5C.7 Apply to Current Flight button

## 5E Roster Rules

Where: SETT. Selector: `#panel-settings-roster`

- 5E.1 Ground-duty item prefixes
- 5E.2 Flag your log vs company actual above
- 5E.3 Allowance grade (PA rate)
- 5E.4 Layover meal counts when the layover covers
- 5E.5 Keep rosters for
- 5E.6 Tick: Any duty without an airport pairing (same start and end station, no flight) is a ground duty
- 5E.7 Tick: Unlogged past sectors use the company actual from the roster in the limits
- 5E.8 Tick: Include crew names (FO, ICC, cabin crew) when sharing History to another device

## 5D Storage & App Cache

Where: SETT. Selector: `#panel-settings-cache`

- 5D.1 App files (offline copy)
- 5D.2 Flight data (sectors, history, settings)
- 5D.3 Total used
- 5D.4 App version
- 5D.5 Hold to clear cache button

## 5F Sync Devices

Where: SETT. Selector: `#panel-settings-sync`

- 5F.1 Sync status chip
- 5F.2 Set-up steps
- 5F.3 Repository (leave empty to find it)
- 5F.4 Access key (token)
- 5F.5 Passphrase (12 or more characters)
- 5F.6 Repeat passphrase (first device only)
- 5F.7 Also sync crew names tick
- 5F.8 Connect button

## HI Closed Flight History (drawer)

Where: HISTORY. Selector: `#history-drawer`. Opens from H (header), Flight history.

- HI.1 Clear History button
- HI.2 Close button
- HI.3 Share / import button
- HI.4 Summarise button
- HI.5 Logbook button
- HI.6 Restore button
- HI.7 Edit button
- HI.8 Duty card (open)
- HI.9 Duty and sector count
- HI.10 TOT DUTY
- HI.11 Open / close card button
- HI.12 Flight row
- HI.13 Load flight button
- HI.14 Flight PDF button
- HI.15 Load Duty button
- HI.16 Duty PDF button
- HI.17 Delete duty button
- HI.18 Duty card (closed)

## W1 Confirm Flight Crew

Where: DIALOGS. Selector: `.crew-role-panel`. Opens after a Crew Trip Report is read.

- W1.1 Title
- W1.2 Message
- W1.3 PIC list
- W1.4 FO list
- W1.5 FO role list
- W1.6 Other crew list
- W1.7 Other crew role list
- W1.8 Confirm button
- W1.9 Keep as parsed button

## W2 Duty Range Summary

Where: DIALOGS. Selector: `#range-summary-modal .choice-modal-panel`. Opens from History, Summarise.

- W2.1 Title
- W2.2 From (UTC)
- W2.3 To (UTC)
- W2.4 Close button
- W2.5 Last 7 days button
- W2.6 Last 28 days button
- W2.7 This month button
- W2.8 Last month button
- W2.9 All History button
- W2.10 Load into SETT 5A button
- W2.11 Share Range button
- W2.12 Copy Text button
- W2.13 Export PDF button
- W2.14 Total: Duties
- W2.15 Total: Duty Time
- W2.16 Total: Block
- W2.17 Total: On-Time
- W2.18 Total: Any 7 days
- W2.19 Total: Any 14 days
- W2.20 Total: Any 28 days
- W2.21 Summary table
  - W2.21a Date (UTC)
  - W2.21b Flights
  - W2.21c Report LT
  - W2.21d End LT
  - W2.21e Duty
  - W2.21f Max FDP
  - W2.21g Block
  - W2.21h Flight
  - W2.21i Delay

## W3 Logbook Export

Where: DIALOGS. Selector: `#logbook-modal .choice-modal-panel`. Opens from History, Logbook.

- W3.1 Title
- W3.2 Month
- W3.3 Dates
- W3.4 LT sectors log as
- W3.5 Tick: Include flights not closed, using roster times
- W3.6 Tick: Include crew names
- W3.7 Items to check box
- W3.8 Total: Sectors
- W3.9 Total: Block
- W3.10 Total: P1
- W3.11 Total: P1US
- W3.12 Total: P2
- W3.13 Total: Flight
- W3.14 Logbook table
  - W3.14a Date
  - W3.14b Flight
  - W3.14c Route
  - W3.14d Aircraft
  - W3.14e OUT–IN (UTC)
  - W3.14f Block
  - W3.14g Capacity
- W3.15 Close button
- W3.16 Spreadsheet (CSV) button
- W3.17 Export PDF button

## W4 Restore Duty

Where: DIALOGS. Selector: `#duty-restore-modal .choice-modal-panel`. Opens from History, Restore.

- W4.1 Title
- W4.2 Message
- W4.3 Close button

## W5 Share / Import History

Where: DIALOGS. Selector: `#sync-modal .choice-modal-panel`. Opens from History, share symbol.

- W5.1 Title
- W5.2 Message
- W5.3 Share History button
- W5.4 Import History button
- W5.5 Cancel button

## W6 Edit Airport Name

Where: DIALOGS. Selector: `#airport-edit-form`. Opens from an airport name in 2C.

- W6.1 Title
- W6.2 Airport name
- W6.3 City (used in announcements)
- W6.4 Save button
- W6.5 Cancel button

## W7 Warnings and Cautions

Where: DIALOGS. Selector: `#ask-modal .choice-modal-panel`. Opens from H (header), Warnings.

- W7.1 Title
- W7.2 Count line
- W7.3 Warning or caution card
- W7.4 Show button
- W7.5 Close button

## W8 Cumulative Limits

Where: DIALOGS. Selector: `#ask-modal .choice-modal-panel`. Opens from D (duty strip), limit figure.

- W8.1 Title
- W8.2 Message
- W8.3 Limits table
  - W8.3a Limit (name, period, rule)
  - W8.3b Now
  - W8.3c Left
  - W8.3d Peak ahead
- W8.4 Close button

## W9 Delay Reason

Where: DIALOGS. Selector: `.delay-modal-panel`. Opens from 3A, delay reason bar.

- W9.1 Title
- W9.2 Departure Delay Reasons
- W9.3 Additional Remarks (optional)
- W9.4 Done button
- W9.5 NOW button
- W9.6 + Add Delay Reason button

## W10 Duty Summary Report (Show ICC)

Where: DIALOGS. Selector: `.icc-show-sheet`. Opens from 4A, Show ICC.

- W10.1 Title
- W10.2 Copy Text button
- W10.3 Export PDF button
- W10.4 Close button
- W10.5 Report body
- W10.6 Report table
  - W10.6a Flight
  - W10.6b Sector
  - W10.6c STD / ATD (LT)
  - W10.6d Dep Delay & Reason
  - W10.6e STA / ATA (LT)
  - W10.6f Arr Delay & Reason
  - W10.6g PAX

## W11 Start New Sector

Where: DIALOGS. Selector: `#new-sector-modal .choice-modal-panel`. Opens from H (header), +.

- W11.1 Title
- W11.2 Keep Crew button
- W11.3 Clear Crew button
- W11.4 Cancel button

## W12 Select Duty Day to Load

Where: DIALOGS. Selector: `#crew-day-modal .choice-modal-panel`. Opens when a Crew Trip Report has more than one day.

- W12.1 Title
- W12.2 Message
- W12.3 Duty day choice (one button per day)
