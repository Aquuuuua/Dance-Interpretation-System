// Compare timed route centre lines, independently of the optional safety circles.
// The small tolerance only absorbs coordinate rounding; it is not a body-size or safety buffer.
export function findRouteCollisions(routes, toleranceM = .01) {
  const prepared = routes.map(route => ({
    ...route,
    points: route.points.filter(p => [p.time, p.x, p.y].every(Number.isFinite)).slice().sort((a, b) => a.time - b.time),
  })).filter(route => route.points.length)
  const at = (route, time) => {
    const pts = route.points
    if (time <= pts[0].time) return pts[0]
    for (let k = 1; k < pts.length; k++) {
      if (time > pts[k].time) continue
      const a = pts[k - 1], b = pts[k], f = (time - a.time) / (b.time - a.time || 1)
      return { x:a.x + (b.x - a.x) * f, y:a.y + (b.y - a.y) * f }
    }
    return pts.at(-1) // A robot that finishes early remains at its destination.
  }
  const hits = []
  for (let a = 0; a < prepared.length; a++) {
    for (let b = a + 1; b < prepared.length; b++) {
      const ra = prepared[a], rb = prepared[b]
      if (!ra.moving && !rb.moving) continue
      const times = [...new Set([0, ...ra.points.map(p => p.time), ...rb.points.map(p => p.time)])].sort((x, y) => x - y)
      if (times.length === 1) times.push(times[0])
      let best = null
      for (let k = 1; k < times.length; k++) {
        const t0 = times[k - 1], t1 = times[k]
        const a0 = at(ra, t0), a1 = at(ra, t1), b0 = at(rb, t0), b1 = at(rb, t1)
        const dx = a0.x - b0.x, dy = a0.y - b0.y
        const vx = a1.x - a0.x - b1.x + b0.x, vy = a1.y - a0.y - b1.y + b0.y
        const speed2 = vx * vx + vy * vy
        const f = speed2 ? Math.max(0, Math.min(1, -(dx * vx + dy * vy) / speed2)) : 0
        const distance = Math.hypot(dx + vx * f, dy + vy * f)
        if (distance > toleranceM || (best && distance >= best.distance - 1e-10)) continue
        best = { a:ra.id, b:rb.id, time:t0 + (t1 - t0) * f, distance,
          x:(a0.x + (a1.x - a0.x) * f + b0.x + (b1.x - b0.x) * f) / 2,
          y:(a0.y + (a1.y - a0.y) * f + b0.y + (b1.y - b0.y) * f) / 2 }
      }
      if (best) hits.push(best)
    }
  }
  return hits.sort((a, b) => a.time - b.time)
}
