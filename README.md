# Roadbook Commuter

A mobile-first FIA/DMD2-style digital rally roadbook PWA that translates Google Maps driving directions into interactive tulip navigation for year-round rally practice while commuting.

## Features
- **Zero-Key Live Routing (Free Default):** Built-in **OpenStreetMap / OSRM** turn-by-turn routing + **Photon / Nominatim** address autocomplete works out of the box with no API key or billing account. Optionally add a Google Maps API key for Google Places + live-traffic Google Routes API v2.
- **FIA / DMD2 3-Column Roadbook:**
  - **Col 1:** Total distance (`km`, 2 decimals) + Partial distance since previous tulip + Waypoint number.
  - **Col 2:** High-contrast black-on-white dynamic SVG Tulip diagram (entry dot, exit arrow, ghost rejected branches, turns, forks, ramps, merges, U-turns, roundabouts, start/finish) + outgoing exit **CAP heading (`000°–359°`)**.
  - **Col 3:** FIA rally shorthand (`T R`, `T L`, `KPL`, `KPR`, `HP R`, `EXIT R`, `MRG`, `RBT 2nd EXIT`), street name, speed limit circle, and hazard badges (`!`, `!!`, `DZ`, `SHORT`).
- **4-Note Viewport & Independent Controls:** Always displays 4 notes with the active upcoming waypoint anchored on the 2nd row. Up/Down buttons (and keyboard/Bluetooth media keys) scroll the paper only; dedicated **Previous Waypoint** and **Skip Waypoint** buttons change the active waypoint.
- **Live Rally Cockpit:** `navigator.geolocation.watchPosition` (plus built-in `1x/2x/5x` Drive Simulator), **ODO**, auto-resetting **Partial**, **Live CAP**, **Speed**, `+0.01 / -0.01 km` adjust, 40m waypoint auto-advance, and **Hide Map by default** with a **Show Map** safety fallback.

## Quick Start
1. Open the hosted HTTPS app on your phone (e.g., **GitHub Pages**), or run locally:
   ```bash
   npm run dev
   ```
2. Tap **ROUTE**, leave Origin on **Current GPS Location**, type any destination, and tap **Generate Rally Roadbook** (free OpenStreetMap routing works immediately — no API key needed).
3. Tap **GPS** when driving, or **SIM** to dry-run any route from your desk.

## Tests
```bash
npm test
```
