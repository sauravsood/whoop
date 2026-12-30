// Runs in the page: a fake Web Bluetooth stack backed by the simulated band.
// window.simOpts (one object, or an array with one entry per connection) sets
// how the band behaves; see createSimTransport.
module.exports = () => {
  let links = 0;
  window.simFlash = {}; // the band's memory, shared by every link
  const listeners = {};
  let sim = null;
  const drop = () => { dev.gatt.connected = false; if (listeners.gattserverdisconnected) listeners.gattserverdisconnected(); };
  const dev = {
    name: 'WHOOP TEST', id: 'x',
    addEventListener: (k, f) => (listeners[k] = f), removeEventListener: (k) => { delete listeners[k]; },
    gatt: {
      connected: false,
      connect: async () => {
        if (window.refuse > 0) { window.refuse--; window.refused = (window.refused || 0) + 1; throw 2; } // what Bluefy does right after opening
        // Bluefy: a band not picked since opening is refused, unless its signal was heard ('hears').
        if (window.bluefy && !window.picks && !(window.bluefy === 'hears' && window.heard)) { window.refused = (window.refused || 0) + 1; throw 2; }
        const o = window.simOpts || {}, opts = Array.isArray(o) ? o[Math.min(links, o.length - 1)] : o;
        links++; window.simLinks = links;
        sim = window.WhoopSim.createSimTransport(Object.assign({ mtu: 20, flash: window.simFlash }, opts));
        sim.onDrop = drop; dev.gatt.connected = true;
        if (opts.dropAfterMs) setTimeout(() => sim && sim.drop(), opts.dropAfterMs);
        window.sim = sim;
        const s = sim;
        const service = { getCharacteristic: async (uuid) => {
          const fns = [];
          return {
            uuid,
            addEventListener(k, f) { fns.push(f); },
            removeEventListener(k, f) { const i = fns.indexOf(f); if (i >= 0) fns.splice(i, 1); },
            async startNotifications() {
              await s.subscribe(uuid === 'heart_rate_measurement' ? window.WhoopCore.HRS.meas : uuid, (bytes) => {
                const buf = new Uint8Array(bytes.length + 3); buf.set(bytes, 3);
                fns.slice().forEach((f) => f({ target: { value: new DataView(buf.buffer, 3, bytes.length) } }));
              });
            },
            writeValueWithResponse: (b) => s.write(b),
          };
        } };
        return { getPrimaryService: async (u) => {
          if (u === window.WhoopCore.GEN5.svc || (u === 'heart_rate' && opts.hrs !== false)) return service;
          throw new Error('No service');
        } };
      },
      disconnect: () => { if (sim) sim.disconnect(); if (dev.gatt.connected) drop(); },
    },
  };
  Object.defineProperty(dev, 'watchAdvertisements', { get: () => !window.bluefy ? undefined : async () => {
    if (window.bluefy !== 'hears') throw 2;
    setTimeout(() => { window.heard = true; if (listeners.advertisementreceived) listeners.advertisementreceived({ rssi: -60 }); }, window.hearAfter || 1200);
  } });
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => { window.picks = (window.picks || 0) + 1; return dev; },
    // window.late: how many times the list is not ready yet (first an error, then empty)
    getDevices: async () => { window.asks = (window.asks || 0) + 1; if (window.late > 0) { window.late--; if (window.asks === 1) throw 2; return []; } return window.known ? [dev] : []; } } });
};
