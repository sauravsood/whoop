# Strap: live heart rate for WHOOP bands, in a web page

Open **https://whoop.sauravsood.com** in the free [Bluefy](https://apps.apple.com/app/id1492822055) browser on iPhone (Safari has no Web Bluetooth), tap **Connect band**, and pick your band.

What it does:
- Live heart rate and beat-to-beat (R-R) intervals, with HRV (RMSSD) over the last 2 minutes.
- Reads firmware, battery and serial from the band itself.
- Records a session while connected and keeps it on the phone (localStorage). Export as CSV.
- "Check stored history" asks the band for its stored data, counts what arrives, then cancels **without acknowledging**, so nothing is deleted from the band.
- "Try demo" runs against a simulated band.

If the band connects but won't talk, another app (for example Edge) still owns it: close that app, then iPhone Settings > Bluetooth > (i) next to WHOOP > Forget This Device, and connect again.

## Files
- `index.html`: the built single-file app (what GitHub Pages serves).
- `src/core.js`: wire format, decoders and connection logic. `src/sim.js`: simulated band. `src/index.html`: the UI.
- `node build.js` rebuilds `index.html`. `node test/test.js` runs the protocol tests; `test/ui.js` drives the page in headless Chrome with a fake Bluetooth stack.

Written from scratch. Protocol knowledge comes from the open-source [OpenStrap](https://github.com/OpenStrap) project. Not affiliated with WHOOP.
