import * as THREE from 'three'
import { limitJoint, REFINEMENT_JOINTS } from './retargetRefinement'
import { createSelfCollisionDetector } from './robotSelfCollision'

const axes = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }
const radians = THREE.MathUtils.degToRad
const degrees = THREE.MathUtils.radToDeg

export function bindRobotPoseEditor({ canvas, scene, camera, controls, robot, isEditing, isEndEffectorLinked = () => true, isMirrored = () => false, getPose, getSelected, select, start, change, end, onCollision }) {
  const joints = new Map(), jointNodes = new Map(), meshJoints = new Map(), hitMeshes = []
  for (const joint of Object.values(REFINEMENT_JOINTS)) {
    const node = robot.getObjectByName(joint.node)
    if (!node) continue
    const item = { joint, node, rest: node.quaternion.clone(), meshes: [] }
    joints.set(joint.id, item)
    jointNodes.set(node, item)
  }
  const originalMaterials = new Map()
  robot.traverse(mesh => {
    if (!mesh.isMesh) return
    hitMeshes.push(mesh)
    originalMaterials.set(mesh, mesh.material)
    let node = mesh
    while (node && !jointNodes.has(node)) node = node.parent
    const item = jointNodes.get(node)
    if (item) {
      meshJoints.set(mesh, item)
      item.meshes.push(mesh)
    }
  })
  const highlightColor = new THREE.Color('#5e85ff')
  const highlightTint = new THREE.Color('#2244cb')
  const collisionColor = new THREE.Color('#ef623a')
  const collisionTint = new THREE.Color('#b7371d')
  const highlightMaterials = new Map(), collisionMaterials = new Map()
  const noContacts = []
  const detectContacts = createSelfCollisionDetector(robot)
  let contacts = noContacts, collidingMeshes = new Set(), wasEditing = false
  const bandGeometry = new THREE.CylinderGeometry(.081, .081, .012, 64, 1, true).rotateX(Math.PI / 2)
  const ring = new THREE.Mesh(bandGeometry,
    new THREE.MeshBasicMaterial({ color: 0x3f63dc, transparent: true, opacity: .66, side: THREE.DoubleSide, depthWrite: false }))
  ring.renderOrder = 10
  const mirrorRing = ring.clone()
  const bands = [ring, mirrorRing]
  scene.add(...bands)

  const ray = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const axis = new THREE.Vector3()
  const rotation = new THREE.Quaternion()
  let drag = null, hovered = null, active = null, mirrored = null, hoverPoint = null, previousPose = null
  let cameraMoved = false

  function tintedMaterial(material, collision) {
    const cache = collision ? collisionMaterials : highlightMaterials
    if (cache.has(material)) return cache.get(material)
    const tinted = material.clone()
    tinted.color?.lerp(collision ? collisionColor : highlightColor, .82)
    if (tinted.emissive) {
      tinted.emissive.copy(collision ? collisionTint : highlightTint)
      tinted.emissiveIntensity = .32
    }
    cache.set(material, tinted)
    return tinted
  }

  function setHighlight(nextHovered, nextActive = active, nextMirrored = mirrored, nextColliding = collidingMeshes) {
    if (nextHovered === hovered && nextActive === active && nextMirrored === mirrored && nextColliding === collidingMeshes) return
    const affectedMeshes = new Set([...collidingMeshes, ...nextColliding])
    for (const item of [hovered, active, mirrored, nextHovered, nextActive, nextMirrored]) {
      for (const mesh of item?.meshes || []) affectedMeshes.add(mesh)
    }
    for (const mesh of affectedMeshes) {
      const material = originalMaterials.get(mesh)
      const collision = nextColliding.has(mesh)
      const highlighted = collision || nextHovered?.meshes.includes(mesh) || nextActive?.meshes.includes(mesh) || nextMirrored?.meshes.includes(mesh)
      mesh.material = !highlighted ? material : Array.isArray(material)
        ? material.map(entry => tintedMaterial(entry, collision))
        : tintedMaterial(material, collision)
    }
    hovered = nextHovered
    active = nextActive
    mirrored = nextMirrored
    collidingMeshes = nextColliding
  }

  function updateContacts(next, selected, counterpart) {
    if (next.length === contacts.length && next.every((pair, index) => pair === contacts[index])) {
      setHighlight(hovered, selected, counterpart)
      return
    }
    contacts = next
    const meshes = new Set()
    for (const pair of contacts) {
      for (const part of pair) {
        for (const mesh of part.meshes) meshes.add(mesh)
      }
    }
    setHighlight(hovered, selected, counterpart, meshes)
    onCollision?.(contacts.map(([a, b]) => a.label + ' · ' + b.label))
  }

  function orient({ joint, node, rest }, angle) {
    node.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axes[joint.axis], radians(angle || 0)))
  }

  function worldAxis(item, target) {
    return target.copy(axes[item.joint.axis]).applyQuaternion(item.node.getWorldQuaternion(rotation))
  }

  function placeBand(band, item) {
    band.visible = !!item
    if (!item) return
    band.userData.joint = item.joint.id
    item.node.getWorldPosition(band.position)
    band.quaternion.setFromUnitVectors(axes.z, worldAxis(item, axis))
  }

  function applyPose(pose) {
    for (const item of joints.values()) orient(item, pose[item.joint.id])
  }

  function firstCollision(samples) {
    try {
      for (const sample of samples) {
        applyPose(sample.pose)
        if (detectContacts().length) return sample.frame
      }
      return null
    } finally {
      applyPose(getPose())
    }
  }

  function draw(pose) {
    applyPose(pose)
    const editing = isEditing()
    const selected = editing ? joints.get(getSelected()) || null : null
    const counterpart = selected && isMirrored() ? joints.get(selected.joint.mirror) || null : null
    placeBand(ring, selected)
    placeBand(mirrorRing, counterpart)
    if (!editing) clearHover()
    else if (!drag && hoverPoint && (pose !== previousPose || cameraMoved)) updateHover(hoverPoint)
    if (editing && (!wasEditing || pose !== previousPose)) updateContacts(detectContacts(), selected, counterpart)
    else if (!editing && wasEditing) updateContacts(noContacts, null, null)
    else setHighlight(hovered, selected, counterpart)
    wasEditing = editing
    previousPose = pose
    cameraMoved = false
  }

  function setRay(event) {
    const box = canvas.getBoundingClientRect()
    pointer.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2)
    ray.setFromCamera(pointer, camera)
  }

  function pick() {
    robot.updateWorldMatrix(true, true)
    const hit = ray.intersectObjects(hitMeshes, false)[0]
    const visibleBands = bands.filter(band => band.visible)
    for (const band of visibleBands) band.updateMatrixWorld()
    const bandHit = ray.intersectObjects(visibleBands, false)[0]
    if (bandHit && (!hit || bandHit.distance <= hit.distance)) {
      return { item: joints.get(bandHit.object.userData.joint), point: bandHit.point, onBand: true }
    }
    const item = meshJoints.get(hit?.object)
    return item ? { item, point: hit.point } : null
  }

  function updateHover(event) {
    hoverPoint = { clientX: event.clientX, clientY: event.clientY }
    setRay(event)
    const item = pick()?.item || null
    setHighlight(item)
    canvas.style.cursor = item ? 'grab' : ''
  }

  function clearHover() {
    hoverPoint = null
    setHighlight(null)
    if (!drag && canvas.style.cursor) canvas.style.cursor = ''
  }

  function planePoint(plane) {
    return ray.ray.intersectPlane(plane, new THREE.Vector3())
  }

  function down(event) {
    if (!isEditing() || event.button !== 0 || drag) return
    setRay(event)
    const hit = pick()
    if (!hit?.item) return
    const { item, point } = hit
    const { id } = item.joint
    const side = id.startsWith('left_') ? 'left' : id.startsWith('right_') ? 'right' : ''
    const arm = id.includes('_wrist_'), leg = id.includes('_ankle_')
    const chain = !hit.onBand && isEndEffectorLinked() && side && (arm || leg)
      ? (arm ? ['elbow', 'shoulder_yaw', 'shoulder_roll', 'shoulder_pitch'] : ['knee', 'hip_yaw', 'hip_roll', 'hip_pitch'])
          .map(name => joints.get(side + '_' + name)).filter(Boolean)
      : []
    const grabOffset = chain.length ? item.node.worldToLocal(point.clone()) : null
    const center = item.node.getWorldPosition(new THREE.Vector3())
    const normal = grabOffset ? camera.getWorldDirection(new THREE.Vector3()) : worldAxis(item, new THREE.Vector3())
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point)
    drag = { id: event.pointerId, item, chain, grabOffset, center, normal, plane,
      point, tangent: grabOffset ? null : screenTangent(point, center, normal),
      values: { ...getPose() }, x: event.clientX, y: event.clientY }
    controls.enabled = false
    setHighlight(item)
    canvas.style.cursor = 'grabbing'
    event.preventDefault()
    event.stopImmediatePropagation()
    canvas.setPointerCapture(event.pointerId)
    select(item.joint)
    start()
  }

  function screenTangent(point, center, normal) {
    const box = canvas.getBoundingClientRect()
    const start = point.clone().project(camera)
    const rotated = point.clone().sub(center).applyAxisAngle(normal, radians(1)).add(center).project(camera)
    return new THREE.Vector2((rotated.x - start.x) * box.width / 2, (start.y - rotated.y) * box.height / 2)
  }

  function rotationDelta(state, event, hit) {
    const { point, center, normal, tangent, x, y } = state
    if (hit && Math.abs(ray.ray.direction.dot(normal)) >= .15) {
      const from = point.clone().sub(center).projectOnPlane(normal)
      const to = hit.sub(center).projectOnPlane(normal)
      if (from.lengthSq() > .000001 && to.lengthSq() > .000001) {
        return degrees(Math.atan2(normal.dot(new THREE.Vector3().crossVectors(from, to)), from.dot(to)))
      }
    }
    // Near an edge-on view, use the on-screen direction of a positive joint turn.
    const distance = tangent.lengthSq()
    return distance > .001 ? tangent.dot(new THREE.Vector2(event.clientX - x, event.clientY - y)) / distance : 0
  }

  function solve(state, target) {
    const { chain, item: { node }, grabOffset, values } = state
    const result = {}
    const grabbedPoint = new THREE.Vector3()
    for (let attempt = 0; attempt < 8; attempt++) {
      if (node.localToWorld(grabbedPoint.copy(grabOffset)).distanceToSquared(target) < .000001) break
      for (const item of chain) {
        const { id } = item.joint
        const pivot = item.node.getWorldPosition(new THREE.Vector3())
        const normal = worldAxis(item, new THREE.Vector3())
        const from = node.localToWorld(grabbedPoint.copy(grabOffset)).sub(pivot).projectOnPlane(normal)
        const to = target.clone().sub(pivot).projectOnPlane(normal)
        if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) continue
        const turn = degrees(Math.atan2(normal.dot(new THREE.Vector3().crossVectors(from, to)), from.dot(to)))
        const current = result[id] ?? (values[id] || 0)
        result[id] = limitJoint(id, current + THREE.MathUtils.clamp(turn, -16, 16))
        orient(item, result[id])
        item.node.updateWorldMatrix(false, true)
      }
    }
    return result
  }

  function move(event) {
    if (!isEditing()) return
    if (!drag) {
      updateHover(event)
      return
    }
    if (event.pointerId !== drag.id) return
    setRay(event)
    const { item, plane, grabOffset, chain } = drag
    const hit = planePoint(plane)
    if (grabOffset) {
      if (!hit) return
      for (const current of chain) orient(current, drag.values[current.joint.id])
      robot.updateWorldMatrix(true, true)
      change(solve(drag, hit))
      return
    }
    change({ [item.joint.id]: (drag.values[item.joint.id] || 0) + rotationDelta(drag, event, hit) })
  }

  function finish(event, cancel = false) {
    if (!drag || event.pointerId !== drag.id) return
    drag = null
    controls.enabled = true
    clearHover()
    end(cancel)
    if (!cancel && isEditing() && document.elementFromPoint(event.clientX, event.clientY) === canvas) updateHover(event)
  }
  const up = event => finish(event)
  const cancel = event => finish(event, true)
  const cameraChange = () => { cameraMoved = true }
  controls.addEventListener('change', cameraChange)
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', clearHover)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('lostpointercapture', up)

  return {
    draw,
    firstCollision,
    dispose() {
      controls.removeEventListener('change', cameraChange)
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', clearHover)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('lostpointercapture', up)
      if (drag) finish({ pointerId: drag.id }, true)
      clearHover()
      setHighlight(null, null, null, new Set())
      highlightMaterials.forEach(material => material.dispose())
      collisionMaterials.forEach(material => material.dispose())
      scene.remove(...bands)
      ring.geometry.dispose()
      ring.material.dispose()
    },
  }
}
