export const colors = ['#ffe59b', '#19bace', '#ff994b', '#dd2442']

// Use an odd number of cells so all three vertical edges occupy one cell.
// Each half spans whole 2:1 steps. Leave any spare pixel in the margin.
export function drawCube(size, paint) {
  const unit = Math.max(1, Math.round(size / 18))
  // Aim for 7/8 coverage. Four columns per step plus the centre line.
  const cells = size / unit
  const steps = Math.min(Math.floor((cells - 1) / 4), Math.round((cells * 7/8 - 1) / 4))
  const radius = steps * 2
  const grid = radius * 2 + 1
  const offset = Math.floor((size - grid * unit) / 2)

  function pixel(x, y) {
    const distance = Math.abs(x - radius)
    const top = Math.floor(distance / 2)
    const joint = radius - top
    const bottom = 2 * radius - top
    if (y < top || y > bottom) return -1
    if (y === top || y === joint || y === bottom || distance === radius ||
        (distance === 0 && y > joint)) return 3
    if (y < joint) return 0
    return x < radius ? 1 : 2
  }

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid;) {
      const k = pixel(x, y)
      const start = x++
      while (x < grid && pixel(x, y) === k) x++
      if (k >= 0) paint(k, offset + start * unit, offset + y * unit, (x - start) * unit, unit)
    }
  }
}
