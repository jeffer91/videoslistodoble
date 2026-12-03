'use strict';
const fs = require('node:fs');
function nextVersion(declared, published) {
  const parse = value => {
    if (!/^v?\d+\.\d+\.\d+$/.test(value)) throw Error('Versión inválida: ' + value);
    return value.replace(/^v/, '').split('.').map(Number);
  };
  const a = parse(declared), b = parse(published);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return a.join('.');
    if (a[i] < b[i]) break;
  }
  b[2]++;
  return b.join('.');
}
if (require.main === module) {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
  const version = nextVersion(pkg.version, process.argv[2] || '');
  pkg.version = version;
  lock.version = version;
  lock.packages[''].version = version;
  fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
  fs.writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
  console.log(version);
}
module.exports = { nextVersion };
