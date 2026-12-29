const fs = require('fs');
const read = (f) => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
let html = read('index.html');
html = html.replace('/*CORE*/', () => read('core.js')).replace('/*STORE*/', () => read('store.js')).replace('/*SIM*/', () => read('sim.js'));

fs.writeFileSync(__dirname + '/index.html', html);
console.log('index.html', html.length, 'bytes');
