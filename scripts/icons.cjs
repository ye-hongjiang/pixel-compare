// Regenerate the application icons with Node.js and sharp after changing the design.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const brand = path.join(__dirname, '../src/brand')

async function render() {
  const {drawCube, colors} = await import('../src/brand/cube.mjs')
  function cube(size) {
    const paths = colors.map(() => '')
    drawCube(size, (k, x, y, w, h) => { paths[k] += `M${x} ${y}h${w}v${h}H${x}Z` })
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges">`,
      ...paths.map((d, i) => `  <path fill="${colors[i]}" d="${d}"/>`),
      '</svg>\n'
    ].join('\n')
  }
  const palette = colors.map(c => parseInt(c.slice(1) + 'ff', 16))
  const mirror = new Map([0, 2, 1, 3].map((n, i) => [palette[i], palette[n]]))
  fs.writeFileSync(path.join(brand, 'mark.svg'), cube(32))
  fs.writeFileSync(path.join(brand, 'favicon.svg'), cube(16))
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const png = await sharp(Buffer.from(cube(size))).png().toBuffer()
    const pixels = await sharp(png).ensureAlpha().raw().toBuffer()
    const at = (x, y) => pixels.readUInt32BE((y * size + x) * 4)
    const row = Array.from({length: size}, (_, x) => at(x, Math.floor(size * 0.625)))
    const left = row.indexOf(palette[3])
    const right = row.lastIndexOf(palette[3])
    assert.ok(left >= 0 && Math.abs(left - (size - 1 - right)) <= 1)
    const edges = row.map(p => p === palette[3] ? '#' : ' ').join('').match(/#+/g)
    assert.equal(edges.length, 3)
    assert.ok(edges.every(edge => edge === edges[0]), `Unequal ${size}px edges`)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = at(x, y)
        if (p === 0) continue
        assert.ok(x >= left && x <= right)
        assert.equal(mirror.get(p), at(left + right - x, y), `Asymmetric ${size}px icon at (${x}, ${y})`)
      }
    }
    fs.writeFileSync(path.join(brand, `mark-${size}.png`), png)
  }
}
render().catch(error => { console.error(error); process.exitCode = 1 })
