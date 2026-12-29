import * as THREE from 'three';

export interface AtlasUvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * Draws `tile` into `atlasCtx` at `(x, y)` and extrudes its outer 1px edge rows,
 * columns, and corners outward by `pad` pixels so linear mipmap filtering never
 * bleeds neighboring tiles into each other at shallow angles or long distances.
 */
export function drawTileWithBleed(
  atlasCtx: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
  x: number,
  y: number,
  pad: number,
  atlasW: number,
  atlasH: number
): AtlasUvRect {
  const tw = tile.width;
  const th = tile.height;

  // Main tile interior
  atlasCtx.drawImage(tile, x, y);

  if (pad > 0) {
    // Top & bottom edge extrusion
    atlasCtx.drawImage(tile, 0, 0, tw, 1, x, y - pad, tw, pad);
    atlasCtx.drawImage(tile, 0, th - 1, tw, 1, x, y + th, tw, pad);
    // Left & right edge extrusion
    atlasCtx.drawImage(tile, 0, 0, 1, th, x - pad, y, pad, th);
    atlasCtx.drawImage(tile, tw - 1, 0, 1, th, x + tw, y, pad, th);
    // 4 corner pixels extruded into pad×pad corners
    atlasCtx.drawImage(tile, 0, 0, 1, 1, x - pad, y - pad, pad, pad);
    atlasCtx.drawImage(tile, tw - 1, 0, 1, 1, x + tw, y - pad, pad, pad);
    atlasCtx.drawImage(tile, 0, th - 1, 1, 1, x - pad, y + th, pad, pad);
    atlasCtx.drawImage(tile, tw - 1, th - 1, 1, 1, x + tw, y + th, pad, pad);
  }

  // Half-texel inset keeps bilinear sampling cleanly inside the drawn tile
  return {
    u0: (x + 0.5) / atlasW,
    u1: (x + tw - 0.5) / atlasW,
    v1: 1 - (y + 0.5) / atlasH,
    v0: 1 - (y + th - 0.5) / atlasH,
  };
}

/**
 * Remaps all UVs in `geo` (or only vertices belonging to `materialIndices` groups
 * on multi-material BoxGeometry) from `[0, 1]` into the given atlas sub-rect.
 */
export function remapGeometryUvToRect(
  geo: THREE.BufferGeometry,
  rect: AtlasUvRect,
  materialIndices?: number[]
): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  const du = rect.u1 - rect.u0;
  const dv = rect.v1 - rect.v0;

  if (!materialIndices || !geo.groups || geo.groups.length === 0) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, rect.u0 + uv.getX(i) * du, rect.v0 + uv.getY(i) * dv);
    }
    uv.needsUpdate = true;
    return;
  }

  const index = geo.index;
  const visited = new Set<number>();
  for (const grp of geo.groups) {
    if (!materialIndices.includes(grp.materialIndex ?? 0)) continue;
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      const vi = index ? index.getX(i) : i;
      if (visited.has(vi)) continue;
      visited.add(vi);
      uv.setXY(vi, rect.u0 + uv.getX(vi) * du, rect.v0 + uv.getY(vi) * dv);
    }
  }
  uv.needsUpdate = true;
}
