const {version} = require('../desktop/package.json')
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error('Expected a numeric major.minor.patch version')
}
module.exports = `dist/PixelCompare-${version}.html`
