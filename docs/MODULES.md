# What is in the app, and what is not

Fitrix is three plain screens since December 2026: **Today** (food), **Train** and **Me**. Each shows one
number or title and one button (`frontend/src/views/Today.jsx`, `Train.jsx`, `Me.jsx`, styles in
`calm.css`). Everything else is a tap behind them.

These parts of openGym are switched off for everybody, in code (`CUT` in `frontend/src/lib/modules.js`):
strength levels, form videos, watch links, gym check-in, streaks and challenges, integrations, seasonal
themes. Their screens are gone, and so are Programmes, Structural balance, the muscle page, the app tour
and the Modules screen that used to switch things on and off.

- **Nothing saved is deleted.** Photos, videos, programmes and settings stay in the profile, in the backup
  and in the export. `S.modules` still syncs.
- **One switch.** Every view asks `isOn(S, id)`. To bring a part back, take its id out of `CUT`.
- **The Coach is not told about them**: `programme` is not a change it can propose
  (`api/coach/core/validate.js`), and the month's challenges are not in its payload.
