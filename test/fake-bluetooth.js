// Runs in the page: a fake Web Bluetooth stack backed by the simulated band.
module.exports = () => {
    const UUIDS = { 'heart_rate': 1 };
    function fakeDevice() {
      const listeners = {};
      let sim = null;
      const dev = {
        name: 'WHOOP 4C1234', id: 'x',
        addEventListener: (k, f) => (listeners[k] = f),
        gatt: {
          connect: async () => {
            sim = window.WhoopSim.createSimTransport({ mtu: 20 });
            const subs = {};
            const service = {
              getCharacteristic: async (uuid) => ({
                uuid,
                _l: null,
                addEventListener(k, f) { this._l = f; },
                async startNotifications() {
                  const self = this;
                  await sim.subscribe(uuid, (bytes) => {
                    const buf = new Uint8Array(bytes.length + 3); buf.set(bytes, 3);
                    self._l({ target: { value: new DataView(buf.buffer, 3, bytes.length) } });
                  });
                },
                async writeValueWithResponse(b) { await sim.write(b); },
              }),
            };
            return { getPrimaryService: async (u) => { if (u === window.WhoopCore.GEN5.svc) return service; throw new Error('nope'); } };
          },
          disconnect: () => sim && sim.disconnect(),
        },
      };
      return dev;
    }
    navigator.bluetooth = { requestDevice: async () => fakeDevice(), getDevices: async () => [] };
  };
