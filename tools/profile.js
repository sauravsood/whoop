// Reads the details saved in the app for tools/screens.js and tools/check-night.js: the value of row
// set:strap.profile.v1 ({ v, at }), the whole row ({ k, v }), or the plain details. Drops the name.
const fs = require('fs');
module.exports = (file) => {
  let p = JSON.parse(fs.readFileSync(require('path').resolve(file), 'utf8')); if (Array.isArray(p)) p = p[0];
  for (let i = 0; i < 4 && p && p.v != null; i++) p = typeof p.v === 'string' ? JSON.parse(p.v) : p.v;
  if (!p || typeof p !== 'object' || !p.age) throw new Error('no saved details with an age in this file');
  const o = Object.assign({}, p); delete o.name; return o;
};
