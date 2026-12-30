import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface StaticBatchOptions {
  /** Objects (and all their descendants) to exclude from merging — e.g. animated meshes. */
  exclude?: Iterable<THREE.Object3D>;
  /** Optional disposables list where merged geometries are pushed for cleanup. */
  disposables?: Array<{ dispose: () => void }>;
  /** Prefix for generated merged mesh names. */
  namePrefix?: string;
}

function getMaterialSignature(mat: THREE.Material): string | null {
  if (mat.type === 'ShaderMaterial' || mat.type === 'RawShaderMaterial') return null;
  // Never merge materials with custom onBeforeCompile shaders unless they share the exact UUID
  const custom = Boolean((mat as THREE.MeshStandardMaterial).customProgramCacheKey?.()) ||
    mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  if (custom) return `uuid:${mat.uuid}`;

  const std = mat as THREE.MeshStandardMaterial;
  const texKey = (t: THREE.Texture | null | undefined) =>
    t ? `${t.uuid}:${t.repeat.x},${t.repeat.y}:${t.offset.x},${t.offset.y}:${t.rotation}` : '-';

  if (mat.type === 'MeshStandardMaterial' || mat.type === 'MeshPhysicalMaterial') {
    return [
      mat.type,
      std.color.getHexString(),
      std.roughness.toFixed(3),
      std.metalness.toFixed(3),
      std.emissive.getHexString(),
      std.emissiveIntensity.toFixed(3),
      texKey(std.map),
      texKey(std.normalMap),
      std.normalScale.x.toFixed(2),
      std.normalScale.y.toFixed(2),
      texKey(std.roughnessMap),
      texKey(std.metalnessMap),
      texKey(std.bumpMap),
      std.bumpScale.toFixed(3),
      texKey(std.aoMap),
      texKey(std.alphaMap),
      texKey(std.emissiveMap),
      std.vertexColors ? 1 : 0,
      std.transparent ? 1 : 0,
      std.opacity.toFixed(3),
      std.alphaTest.toFixed(3),
      std.side,
      std.flatShading ? 1 : 0,
      std.depthWrite ? 1 : 0,
      std.envMapIntensity.toFixed(2),
      mat.polygonOffset ? `${mat.polygonOffsetFactor},${mat.polygonOffsetUnits}` : '0',
    ].join('|');
  }

  if (mat.type === 'MeshBasicMaterial' || mat.type === 'MeshLambertMaterial') {
    const m = mat as THREE.MeshBasicMaterial;
    return [
      mat.type,
      m.color.getHexString(),
      texKey(m.map),
      m.vertexColors ? 1 : 0,
      m.transparent ? 1 : 0,
      m.opacity.toFixed(3),
      m.alphaTest.toFixed(3),
      m.side,
      m.depthWrite ? 1 : 0,
      m.blending,
    ].join('|');
  }

  // Fallback: only merge meshes sharing the exact same material instance
  return `uuid:${mat.uuid}`;
}

/**
 * Merges static non-instanced meshes sharing identical material properties,
 * shadow flags, renderOrder, and attribute layout into single draw calls.
 * Preserves all animated meshes, instanced meshes, shaders, sprites, and points.
 */
export function batchStaticMeshes(root: THREE.Object3D, options: StaticBatchOptions = {}): number {
  const excluded = new Set<THREE.Object3D>();
  if (options.exclude) {
    for (const obj of options.exclude) {
      if (!obj) continue;
      obj.traverse((child) => excluded.add(child));
    }
  }

  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    renderOrder: number;
    hasUv: boolean;
    hasUv2: boolean;
    hasColor: boolean;
    meshes: THREE.Mesh[];
  }

  const buckets = new Map<string, Bucket>();

  root.traverse((obj) => {
    if (excluded.has(obj)) return;
    if (!(obj as THREE.Mesh).isMesh) return;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!obj.visible) return;

    const mesh = obj as THREE.Mesh;
    if (Array.isArray(mesh.material)) return;
    if (!mesh.geometry || !mesh.geometry.attributes.position) return;

    // Respect hidden ancestors
    let cur: THREE.Object3D | null = mesh.parent;
    while (cur && cur !== root) {
      if (!cur.visible || excluded.has(cur)) return;
      cur = cur.parent;
    }

    const matSig = getMaterialSignature(mesh.material);
    if (!matSig) return;

    // Skip transparent meshes to preserve exact back-to-front draw order
    if (mesh.material.transparent) return;

    const hasUv = Boolean(mesh.geometry.attributes.uv);
    const hasUv2 = Boolean(mesh.geometry.attributes.uv1);
    const hasColor = Boolean(mesh.geometry.attributes.color);
    const key = `${matSig}::cs=${mesh.castShadow ? 1 : 0}::rs=${mesh.receiveShadow ? 1 : 0}::ro=${mesh.renderOrder}::uv=${hasUv ? 1 : 0}::uv2=${hasUv2 ? 1 : 0}::c=${hasColor ? 1 : 0}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder,
        hasUv,
        hasUv2,
        hasColor,
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(mesh);
  });

  const prefix = options.namePrefix ?? 'BatchedStatic';
  const matWorld = new THREE.Matrix4();
  let mergedAway = 0;
  let batchIdx = 0;

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const geos: THREE.BufferGeometry[] = [];
    let valid = true;

    for (const mesh of bucket.meshes) {
      const src = mesh.geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      // Keep a strict, consistent attribute set across every geometry in the bucket
      for (const attrName of Object.keys(g.attributes)) {
        const keep =
          attrName === 'position' ||
          attrName === 'normal' ||
          (bucket.hasUv && attrName === 'uv') ||
          (bucket.hasUv2 && attrName === 'uv1') ||
          (bucket.hasColor && attrName === 'color');
        if (!keep) {
          g.deleteAttribute(attrName);
        }
      }
      // Reject if any expected attribute is missing or has mismatched itemSize
      if (
        !g.attributes.position ||
        !g.attributes.normal ||
        (bucket.hasUv && !g.attributes.uv) ||
        (bucket.hasUv2 && !g.attributes.uv1) ||
        (bucket.hasColor && !g.attributes.color)
      ) {
        g.dispose();
        valid = false;
        break;
      }

      // Apply transform into root's local space (handles nested groups cleanly)
      matWorld.multiplyMatrices(invRoot, mesh.matrixWorld);
      g.applyMatrix4(matWorld);
      geos.push(g);
    }

    if (!valid || geos.length < 2) {
      geos.forEach((g) => g.dispose());
      continue;
    }

    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;

    merged.computeBoundingSphere();

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.name = `${prefix}_${batchIdx++}`;
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    root.add(mergedMesh);
    options.disposables?.push(merged);

    for (const mesh of bucket.meshes) {
      mesh.parent?.remove(mesh);
      mergedAway += 1;
    }
    mergedAway -= 1; // subtract the single replacement merged mesh
  }

  return mergedAway;
}
