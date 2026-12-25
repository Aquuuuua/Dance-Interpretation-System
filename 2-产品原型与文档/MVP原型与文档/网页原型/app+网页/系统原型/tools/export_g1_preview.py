"""Export the local MuJoCo visual mesh hierarchy as a self-contained glTF preview asset."""
import argparse
import json
import struct
from pathlib import Path

import mujoco
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('model')
parser.add_argument('output')
args = parser.parse_args()
model = mujoco.MjModel.from_xml_path(args.model)
document = {'asset': {'version': '2.0', 'generator': 'G1 local preview exporter'},
            'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [], 'meshes': [],
            'materials': [], 'buffers': [], 'bufferViews': [], 'accessors': []}
binary = bytearray()


def buffer(array, component, kind, target):
    while len(binary) % 4:
        binary.append(0)
    start = len(binary)
    binary.extend(array.tobytes())
    view = len(document['bufferViews'])
    document['bufferViews'].append({'buffer': 0, 'byteOffset': start, 'byteLength': array.nbytes, 'target': target})
    accessor = {'bufferView': view, 'componentType': component, 'count': len(array), 'type': kind}
    if kind == 'VEC3':
        accessor.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
    document['accessors'].append(accessor)
    return len(document['accessors']) - 1


for body in range(model.nbody):
    w, x, y, z = model.body_quat[body]
    document['nodes'].append({'name': mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, body) or 'world',
                              'translation': model.body_pos[body].tolist(), 'rotation': [x, y, z, w], 'children': []})
for body in range(1, model.nbody):
    document['nodes'][int(model.body_parentid[body])]['children'].append(body)
materials = {}
for geom in range(model.ngeom):
    if model.geom_group[geom] != 2 or model.geom_type[geom] != mujoco.mjtGeom.mjGEOM_MESH:
        continue
    mesh = int(model.geom_dataid[geom])
    vstart, count = int(model.mesh_vertadr[mesh]), int(model.mesh_vertnum[mesh])
    fstart, faces_count = int(model.mesh_faceadr[mesh]), int(model.mesh_facenum[mesh])
    vertices = np.asarray(model.mesh_vert[vstart:vstart+count], dtype='<f4')
    faces = np.asarray(model.mesh_face[fstart:fstart+faces_count], dtype='<u4')
    normals = np.zeros(vertices.shape, dtype=np.float32)
    face_normals = np.cross(vertices[faces[:, 1]]-vertices[faces[:, 0]], vertices[faces[:, 2]]-vertices[faces[:, 0]])
    for corner in range(3):
        np.add.at(normals, faces[:, corner], face_normals)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
    material_id = int(model.geom_matid[geom])
    rgba = tuple(float(c) for c in (model.mat_rgba[material_id] if material_id >= 0 else model.geom_rgba[geom]))
    if rgba not in materials:
        materials[rgba] = len(document['materials'])
        document['materials'].append({'pbrMetallicRoughness': {'baseColorFactor': list(rgba), 'metallicFactor': .12, 'roughnessFactor': .65}})
    primitive = {'attributes': {'POSITION': buffer(vertices, 5126, 'VEC3', 34962),
                                 'NORMAL': buffer(normals.astype('<f4'), 5126, 'VEC3', 34962)},
                 'indices': buffer(faces.reshape(-1), 5125, 'SCALAR', 34963), 'material': materials[rgba]}
    mesh_index = len(document['meshes'])
    document['meshes'].append({'primitives': [primitive]})
    w, x, y, z = model.geom_quat[geom]
    node = {'name': mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, geom) or 'visual-'+str(geom),
            'mesh': mesh_index, 'translation': model.geom_pos[geom].tolist(), 'rotation': [x, y, z, w]}
    document['nodes'][int(model.geom_bodyid[geom])]['children'].append(len(document['nodes']))
    document['nodes'].append(node)
document['buffers'] = [{'byteLength': len(binary)}]
encoded = json.dumps(document, separators=(',', ':')).encode()
encoded += b' ' * ((-len(encoded)) % 4)
binary += b'\0' * ((-len(binary)) % 4)
result = struct.pack('<III', 0x46546C67, 2, 12+8+len(encoded)+8+len(binary))
result += struct.pack('<II', len(encoded), 0x4E4F534A)+encoded
result += struct.pack('<II', len(binary), 0x004E4942)+binary
output = Path(args.output)
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(result)
print(f'{len(document["meshes"])} visual meshes, {len(result):,} bytes: {output}')
