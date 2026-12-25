import { OBB } from 'three/examples/jsm/math/OBB.js'

const limbParts = [
  ['upperArm', '上臂', ['shoulder_pitch', 'shoulder_roll', 'shoulder_yaw']],
  ['forearm', '前臂', ['elbow', 'wrist_roll']],
  ['hand', '手', ['wrist_pitch', 'wrist_yaw']],
  ['thigh', '大腿', ['hip_pitch', 'hip_roll', 'hip_yaw']],
  ['shin', '小腿', ['knee', 'ankle_pitch']],
  ['foot', '脚', ['ankle_roll']],
]

const attachedParts = new Set([
  'pelvis:torso', 'torso:upperArm', 'pelvis:thigh',
  'forearm:upperArm', 'forearm:hand', 'shin:thigh', 'foot:shin',
])

function canCollide(a, b) {
  if (a.side && b.side && a.side !== b.side) return true
  return !attachedParts.has([a.type, b.type].sort().join(':'))
}

export function createSelfCollisionDetector(robot) {
  const partByLink = new Map()
  const parts = []
  function addPart(type, label, side, links) {
    const part = { type, label, side, meshes: [], boxes: [] }
    parts.push(part)
    for (const link of links) {
      const node = robot.getObjectByName(link)
      if (node) partByLink.set(node, part)
    }
  }

  addPart('torso', '躯干', '', ['torso_link'])
  addPart('pelvis', '骨盆', '', ['pelvis', 'waist_yaw_link', 'waist_roll_link'])
  for (const [side, name] of [['left', '左'], ['right', '右']]) {
    for (const [type, label, links] of limbParts) {
      addPart(type, name + label, side, links.map(link => side + '_' + link + '_link'))
    }
  }

  robot.traverse(mesh => {
    if (!mesh.isMesh) return
    let link = mesh.parent
    while (link && !partByLink.has(link)) link = link.parent
    const part = partByLink.get(link)
    if (!part) return

    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox
    if (bounds.isEmpty()) return
    const local = new OBB().fromBox3(bounds)
    // Leave a small margin at the skin surface to ignore grazing contact in the preview.
    local.halfSize.multiplyScalar(.92)
    part.meshes.push(mesh)
    part.boxes.push({ mesh, local, world: new OBB() })
  })

  const candidates = parts.flatMap((a, index) => !a.boxes.length ? [] : parts.slice(index + 1)
    .filter(b => b.boxes.length && canCollide(a, b)).map(b => [a, b]))
  const boxes = parts.flatMap(part => part.boxes)

  return () => {
    if (!candidates.length) return []
    robot.updateWorldMatrix(true, true)
    for (const { mesh, local, world } of boxes) {
      world.copy(local).applyMatrix4(mesh.matrixWorld)
      world.center.copy(local.center).applyMatrix4(mesh.matrixWorld)
    }
    return candidates.filter(([a, b]) => a.boxes.some(left => b.boxes.some(right => left.world.intersectsOBB(right.world))))
  }
}
