const connections = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [28, 30], [30, 32],
]
const jointIds = [...new Set([0, 7, 8, ...connections.flat()])]
const midpoint = (a, b) => a && b ? a.map((value, i) => (value + b[i]) / 2) : null

export function keyframeSkeleton(pose) {
  if (!pose?.width || !pose.height || !pose.joints) return null
  const spatial = !!pose.worldJoints?.length
  const points = new Map()
  for (const id of jointIds) {
    const point = pose.joints[id]
    if (!(point?.visibility >= .4 && point.x >= -.12 && point.x <= 1.12 && point.y >= -.12 && point.y <= 1.12)) continue
    const world = pose.worldJoints?.[id]
    if (spatial && !world) continue
    points.set(id, spatial ? [world.x, world.y, world.z] : [point.x * pose.width, point.y * pose.height, 0])
  }
  const bones = connections.filter(([a, b]) => points.has(a) && points.has(b))
  if (!bones.length) return null

  const coordinates = [...points.values()]
  const xs = coordinates.map(([x]) => x)
  const ys = coordinates.map(([, y]) => y)
  const hipCenter = midpoint(points.get(23), points.get(24))
  const shoulders = midpoint(points.get(11), points.get(12))
  const pivot = hipCenter || shoulders
  const center = [pivot?.[0] ?? (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2, pivot?.[2] ?? 0]
  const verticalRadius = Math.max(...coordinates.map(point => Math.hypot(...point.map((value, i) => value - center[i]))))
  const horizontalRadius = Math.max(...coordinates.map(([x, , z]) => Math.hypot(x - center[0], z - center[2])))
  const leftEar = points.get(7), rightEar = points.get(8)
  const head = midpoint(leftEar, rightEar) || points.get(0)
  const earDistance = leftEar && rightEar ? Math.hypot(...leftEar.map((value, i) => value - rightEar[i])) : 0
  return { points, bones, spatial, center, horizontalRadius, verticalRadius, head, shoulders, earDistance }
}
