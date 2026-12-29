import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function normalizeGeometryForBatch(
  source: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4
): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const posCount = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  g.applyMatrix4(worldMatrix);
  return g;
}

/**
 * Extracts a single `geometry.groups` slice (e.g. one face of a multi-material
 * BoxGeometry) as a standalone non-indexed BufferGeometry in world space.
 */
function extractGroupGeometry(
  source: THREE.BufferGeometry,
  start: number,
  count: number,
  worldMatrix: THREE.Matrix4
): THREE.BufferGeometry | null {
  const srcPos = source.attributes.position as THREE.BufferAttribute | undefined;
  if (!srcPos || count <= 0) return null;

  const srcNormal = source.attributes.normal as THREE.BufferAttribute | undefined;
  const srcUv = source.attributes.uv as THREE.BufferAttribute | undefined;
  const index = source.index;

  const positions = new Float32Array(count * 3);
  const normals = srcNormal ? new Float32Array(count * 3) : null;
  const uvs = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const vi = index ? index.getX(start + i) : start + i;
    positions[i * 3] = srcPos.getX(vi);
    positions[i * 3 + 1] = srcPos.getY(vi);
    positions[i * 3 + 2] = srcPos.getZ(vi);

    if (normals && srcNormal) {
      normals[i * 3] = srcNormal.getX(vi);
      normals[i * 3 + 1] = srcNormal.getY(vi);
      normals[i * 3 + 2] = srcNormal.getZ(vi);
    }

    if (srcUv) {
      uvs[i * 2] = srcUv.getX(vi);
      uvs[i * 2 + 1] = srcUv.getY(vi);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) {
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  } else {
    g.computeVertexNormals();
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.applyMatrix4(worldMatrix);
  return g;
}

interface BatchBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  geometries: THREE.BufferGeometry[];
  sourceMeshes: Set<THREE.Mesh>;
}

/**
 * Merges static opaque meshes inside `root` into one mesh per
 * `(material, castShadow, receiveShadow)` bucket to sharply reduce draw calls
 * while preserving exact world transforms, materials, shadows, and UVs.
 *
 * Also splits multi-material opaque boxes/meshes by `geometry.groups` so Three.js
 * doesn't issue 6 separate draw calls per sponsor board, sign, banner, or header.
 *
 * Skips `InstancedMesh`, transparent materials, and negatively-scaled meshes
 * so transparency sorting and face winding remain exact.
 */
export function batchStaticMeshes(
  root: THREE.Group,
  geometriesOut: THREE.BufferGeometry[]
): { mergedCount: number; savedDrawCalls: number } {
  root.updateMatrixWorld(true);

  const buckets = new Map<string, BatchBucket>();
  const meshesToRemove = new Set<THREE.Mesh>();

  const getBucket = (
    material: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean
  ): BatchBucket => {
    const key = `${material.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        castShadow,
        receiveShadow,
        geometries: [],
        sourceMeshes: new Set(),
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh) return;
    if (!obj.geometry.attributes.position) return;
    if (obj.matrixWorld.determinant() <= 0) return;

    if (Array.isArray(obj.material)) {
      const groups = obj.geometry.groups;
      if (!groups || groups.length === 0) return;
      // Skip if any group uses a transparent material so sorting stays intact
      if (
        groups.some((grp: { start: number; count: number; materialIndex?: number }) => {
          const m = (obj.material as THREE.Material[])[grp.materialIndex ?? 0];
          return !m || m.transparent;
        })
      ) {
        return;
      }

      let extractedAny = false;
      for (const grp of groups) {
        const mat = obj.material[grp.materialIndex ?? 0];
        if (!mat) continue;
        const g = extractGroupGeometry(obj.geometry, grp.start, grp.count, obj.matrixWorld);
        if (!g) continue;
        const bucket = getBucket(mat, obj.castShadow, obj.receiveShadow);
        bucket.geometries.push(g);
        bucket.sourceMeshes.add(obj);
        extractedAny = true;
      }
      if (extractedAny) {
        meshesToRemove.add(obj);
      }
      return;
    }

    if (obj.material.transparent) return;
    const bucket = getBucket(obj.material, obj.castShadow, obj.receiveShadow);
    bucket.geometries.push(normalizeGeometryForBatch(obj.geometry, obj.matrixWorld));
    bucket.sourceMeshes.add(obj);
  });

  const batchGroup = new THREE.Group();
  batchGroup.name = `${root.name}_Batched`;

  let mergedCount = 0;
  let savedDrawCalls = 0;

  for (const bucket of buckets.values()) {
    const isMultiExtracted = Array.from(bucket.sourceMeshes).some((m) => meshesToRemove.has(m));
    // Skip single untouched meshes (nothing gained by cloning them)
    if (bucket.geometries.length < 2 && !isMultiExtracted) {
      bucket.geometries.forEach((g) => g.dispose());
      continue;
    }

    const mergedGeo =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);

    if (bucket.geometries.length > 1) {
      bucket.geometries.forEach((g) => g.dispose());
    }
    if (!mergedGeo) continue;

    mergedGeo.computeBoundingSphere();
    geometriesOut.push(mergedGeo);

    const batchedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    batchedMesh.castShadow = bucket.castShadow;
    batchedMesh.receiveShadow = bucket.receiveShadow;
    batchedMesh.name = `Batched_${bucket.material.type}`;
    batchGroup.add(batchedMesh);

    for (const mesh of bucket.sourceMeshes) {
      meshesToRemove.add(mesh);
    }

    mergedCount += 1;
    savedDrawCalls += Math.max(0, bucket.geometries.length - 1);
  }

  for (const mesh of meshesToRemove) {
    mesh.parent?.remove(mesh);
  }

  if (batchGroup.children.length > 0) {
    root.add(batchGroup);
  }

  return { mergedCount, savedDrawCalls };
}
