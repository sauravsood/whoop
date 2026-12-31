const fs = require('fs');
const read = (f) => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
// The screens' code is one function kept in parts (src/app/), joined in name order.
const app = () => fs.readdirSync(__dirname + '/src/app').filter((f) => f.endsWith('.js')).sort().map((f) => read('app/' + f)).join('');
let html = read('index.html');
html = html.replace('/*CORE*/', () => read('core.js')).replace('/*STORE*/', () => read('store.js')).replace('/*SIM*/', () => read('sim.js'));
for (const [slot, file] of [['APPCSS', 'app.css'], ['WHOOP', 'whoop.js'], ['STAGES', 'stages.js'], ['SCORES', 'scores.js'], ['SAMPLE', 'sample.js'], ['BADGES', 'badges.js'], ['PROFILE', 'profile.js'], ['OUTSIDE', 'outside.js'], ['LOGGING', 'logging.js'], ['REPORT', 'report.js'], ['APP', null]]) {
  html = html.replace('/*' + slot + '*/', () => (file ? read(file) : app()));
}
for (const [slot, file] of [['F500', 'text-500'], ['F600', 'text-600'], ['F700', 'text-700'], ['FNUM', 'num-700']]) {
  html = html.replace('/*' + slot + '*/', () => 'data:font/woff2;base64,' + fs.readFileSync(__dirname + '/src/fonts/' + file + '.woff2').toString('base64'));
}
fs.writeFileSync(__dirname + '/index.html', html);
console.log('index.html', html.length, 'bytes');

// The oldest version that may still sync while a newer one waits for the next opening.
// Raise it when an older copy could lose or damage data.
const MIN = '12';
// The page compares itself with this file before it talks to the band.
const version = /VERSION = '([^']+)'/.exec(read('index.html'))[1];
fs.writeFileSync(__dirname + '/version.json', JSON.stringify({ version, min: MIN }) + '\n');
