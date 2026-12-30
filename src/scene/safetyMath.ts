import type { CircuitData, TrackSample } from './apexTrackMath';

export interface KerbSpan {
  startIndex: number;
  endIndex: number;
  side: -1 | 1; // -1 left (-right), +1 right (+right)
  kind: 'apex' | 'exit';
}

export interface GravelTrapSpan {
  id: string;
  startIndex: number;
  endIndex: number;
  side: -1 | 1;
  depthMeters: number;
  innerOffsetFromEdge: number;
}

export interface BrakingBoardSpec {
  sampleIndex: number;
  side: -1 | 1;
  distanceLabel: '200' | '150' | '100' | '50';
  lateralOffset: number;
  cornerName: string;
}

export interface MarshalPostSpec {
  id: string;
  sampleIndex: number;
  side: -1 | 1;
  lateralOffset: number;
}

export interface BarrierSpan {
  startIndex: number;
  endIndex: number;
  side: -1 | 1;
  offsetFromEdge: number;
  hasCatchFence: boolean;
}

export interface SafetyLayout {
  kerbs: KerbSpan[];
  gravelTraps: GravelTrapSpan[];
  brakingBoards: BrakingBoardSpec[];
  marshalPosts: MarshalPostSpec[];
  barrierSpans: BarrierSpan[];
  pitWallRange: { startX: number; endX: number; z: number };
}

/**
 * Checks if a track sample index sits along the pit lane entry/exit corridor on the left (-1) side
 * so barriers never slice across the pit lane!
 */
export function isPitCorridorSideLeft(sample: TrackSample): boolean {
  // Main straight runs East (+X) along z ≈ 92; pit entry splits off at x≈-142, rejoins at x≈152
  return sample.position.z > 74 && sample.position.x > -168 && sample.position.x < 176;
}

/**
 * Returns the maximum outward lateral clearance from the track asphalt edge
 * required to stay clear of any gravel trap at a given sample & side.
 */
export function getBarrierOffsetAt(
  sampleIdx: number,
  side: -1 | 1,
  n: number,
  gravelTraps: GravelTrapSpan[]
): number {
  const baseOffset = 3.8; // Outside white edge + crushed-stone shoulder
  let maxOffset = baseOffset;
  for (const gt of gravelTraps) {
    if (gt.side !== side) continue;
    if (isIndexInCircularSpan(sampleIdx, gt.startIndex, gt.endIndex, n)) {
      // Smooth bell envelope so barrier curves cleanly behind gravel trap back edge
      const len = circularSpanLength(gt.startIndex, gt.endIndex, n);
      const pos = circularSpanLength(gt.startIndex, sampleIdx, n);
      const u = len > 0 ? pos / len : 0.5;
      const taper = Math.sin(u * Math.PI);
      const trapBack = gt.innerOffsetFromEdge + gt.depthMeters * (0.45 + 0.55 * taper) + 1.25;
      maxOffset = Math.max(maxOffset, trapBack);
    }
  }
  return maxOffset;
}

export function circularSpanLength(start: number, end: number, n: number): number {
  return (end - start + n) % n;
}

export function isIndexInCircularSpan(idx: number, start: number, end: number, n: number): boolean {
  const len = circularSpanLength(start, end, n);
  const offset = circularSpanLength(start, idx, n);
  return offset <= len;
}

/**
 * Returns the vertical offset (m) of the gravel trap mesh relative to terrain height
 * at normalized trap depth fraction [0 = track edge, 1 = behind tire wall].
 */
export function getGravelMoundOffset(frac: number): number {
  const f = Math.max(0, Math.min(1, frac));
  return f > 0.88 ? -0.14 : 0.11 + Math.sin(f * Math.PI * 6) * 0.03 + f * 0.14;
}

/**
 * Linearly interpolated mound offset matching the 6-column gravel strip geometry
 * so vehicle tires stay flush with rendered gravel triangles across the full trap width.
 */
export function getGravelMeshSurfaceOffset(frac: number): number {
  const f = Math.max(0, Math.min(1, frac));
  const seg = Math.min(4, Math.floor(f * 5));
  const f0 = seg / 5;
  const f1 = (seg + 1) / 5;
  const u = (f - f0) / (f1 - f0);
  const h0 = getGravelMoundOffset(f0);
  const h1 = getGravelMoundOffset(f1);
  return h0 + (h1 - h0) * u;
}

/**
 * Checks whether a point outside the track asphalt edge lies on a gravel trap surface
 * and returns its exact height offset above getTerrainHeight.
 */
export function queryGravelTrapAt(
  sampleIdx: number,
  side: -1 | 1,
  distFromEdge: number,
  n: number,
  gravelTraps: GravelTrapSpan[]
): { inGravel: boolean; moundOffset: number } {
  for (const gt of gravelTraps) {
    if (gt.side !== side) continue;
    if (!isIndexInCircularSpan(sampleIdx, gt.startIndex, gt.endIndex, n)) continue;
    const len = circularSpanLength(gt.startIndex, gt.endIndex, n);
    const pos = circularSpanLength(gt.startIndex, sampleIdx, n);
    const u = len > 0 ? pos / len : 0.5;
    const taper = Math.sin(u * Math.PI);
    const depth = gt.depthMeters * (0.45 + 0.55 * taper);
    const distOut = distFromEdge - gt.innerOffsetFromEdge;
    if (distOut >= -0.05 && distOut <= depth) {
      return {
        inGravel: true,
        moundOffset: getGravelMeshSurfaceOffset(distOut / Math.max(0.01, depth)),
      };
    }
  }
  return { inGravel: false, moundOffset: 0 };
}

export interface KerbCollisionResult {
  onKerb: boolean;
  liftY: number;
  isSausage: boolean;
  sausageLift: number;
  rumbleFactor: number;
}

/**
 * Queries whether a point near the track edge intersects a raised beveled kerb strip
 * or one of the yellow/black sausage curbs placed inside strong apexes.
 * Matches safetyProps.ts profW/profH and sausage placement exactly.
 */
export function queryKerbAt(
  sampleIdx: number,
  side: -1 | 1,
  distFromEdge: number,
  n: number,
  kerbs: KerbSpan[]
): KerbCollisionResult {
  for (const kSpan of kerbs) {
    if (kSpan.side !== side) continue;
    if (!isIndexInCircularSpan(sampleIdx, kSpan.startIndex, kSpan.endIndex, n)) continue;

    const segCount = circularSpanLength(kSpan.startIndex, kSpan.endIndex, n);
    if (segCount < 2) continue;
    const pos = circularSpanLength(kSpan.startIndex, sampleIdx, n);
    const uFade = pos / segCount;
    const endTaper = Math.min(1, Math.min(uFade * 6, (1 - uFade) * 6));
    const widthScale = 0.45 + 0.55 * endTaper;

    // Rendered kerb starts at halfWidth - 0.12 and spans profW = [0, 0.32, 1.15, 1.38] * widthScale
    const localW = distFromEdge + 0.12;
    const w1 = 0.32 * widthScale;
    const w2 = 1.15 * widthScale;
    const w3 = 1.38 * widthScale;

    if (localW < -0.05 || localW > w3 + 0.05) continue;

    let liftY = 0;
    if (localW <= w1) {
      const t = Math.max(0, localW / Math.max(0.01, w1));
      liftY = t * 0.07 * endTaper;
    } else if (localW <= w2) {
      const t = (localW - w1) / Math.max(0.01, w2 - w1);
      liftY = (0.07 + t * 0.065) * endTaper;
    } else {
      const t = Math.min(1, (localW - w2) / Math.max(0.01, w3 - w2));
      liftY = 0.135 * endTaper * (1 - t);
    }

    // Check raised yellow/black sausage curbs placed every 3 samples inside apex kerbs
    let isSausage = false;
    let sausageLift = 0;
    if (kSpan.kind === 'apex' && pos > 3 && pos < segCount - 3) {
      const mod = pos % 3;
      const alongProximity = mod === 0 ? 1 : 0;
      if (alongProximity > 0 && Math.abs(distFromEdge - 0.82) < 0.42) {
        const radial = 1 - Math.abs(distFromEdge - 0.82) / 0.42;
        isSausage = true;
        sausageLift = 0.16 * radial;
      }
    }

    return {
      onKerb: true,
      liftY,
      isSausage,
      sausageLift,
      rumbleFactor: endTaper,
    };
  }
  return { onKerb: false, liftY: 0, isSausage: false, sausageLift: 0, rumbleFactor: 0 };
}

/**
 * Finds contiguous spans along the closed loop matching a predicate.
 */
function findContiguousSpans(
  n: number,
  predicate: (idx: number) => boolean,
  minLen: number,
  maxGap = 4
): Array<[number, number]> {
  const flags = new Array<boolean>(n);
  for (let i = 0; i < n; i++) flags[i] = predicate(i);

  // Fill tiny gaps so kerbs stay clean continuous strips rather than choppy bits
  const filled = flags.slice();
  for (let i = 0; i < n; i++) {
    if (!flags[i]) {
      let leftTrue = false;
      let rightTrue = false;
      for (let k = 1; k <= maxGap; k++) {
        if (flags[(i - k + n) % n]) leftTrue = true;
        if (flags[(i + k) % n]) rightTrue = true;
      }
      if (leftTrue && rightTrue) filled[i] = true;
    }
  }

  const spans: Array<[number, number]> = [];
  let i = 0;
  while (i < n && filled[i]) i++;
  if (i === n) return []; // entire loop matched

  const startSearch = i;
  let inSpan = false;
  let spanStart = 0;
  for (let step = 0; step < n; step++) {
    const idx = (startSearch + step) % n;
    if (filled[idx] && !inSpan) {
      inSpan = true;
      spanStart = idx;
    } else if (!filled[idx] && inSpan) {
      inSpan = false;
      const spanEnd = (idx - 1 + n) % n;
      if (circularSpanLength(spanStart, spanEnd, n) >= minLen) {
        spans.push([spanStart, spanEnd]);
      }
    }
  }
  if (inSpan) {
    const spanEnd = (startSearch + n - 1) % n;
    if (circularSpanLength(spanStart, spanEnd, n) >= minLen) {
      spans.push([spanStart, spanEnd]);
    }
  }
  return spans;
}

/**
 * Computes the complete, deterministic FIA-grade safety infrastructure layout
 * from the master CircuitData spline.
 */
export function buildSafetyLayout(circuit: CircuitData): SafetyLayout {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  const metersToIdx = (m: number) => Math.round((m / totalLength) * n);

  // 1. Inside Apex Kerbs (curvature > 0 turns LEFT => inside = -1; < 0 turns RIGHT => inside = +1)
  const kerbs: KerbSpan[] = [];
  const apexThresh = 0.0085;
  for (const side of [-1, 1] as const) {
    const spans = findContiguousSpans(
      n,
      (i) => {
        if (side === -1 && isPitCorridorSideLeft(samples[i])) return false;
        const c = samples[i].curvature;
        return side === -1 ? c > apexThresh : c < -apexThresh;
      },
      6,
      5
    );
    for (const [sIdx, eIdx] of spans) {
      // Extend apex kerbs slightly forward/back for authentic lead-in
      const extStart = (sIdx - 2 + n) % n;
      const extEnd = (eIdx + 3) % n;
      kerbs.push({ startIndex: extStart, endIndex: extEnd, side, kind: 'apex' });
    }
  }

  // Exit Kerbs on the OUTSIDE of strong corners where cars drift wide
  const exitThresh = 0.011;
  for (const cornerSide of [-1, 1] as const) {
    // cornerSide === -1 means left turn (curv > 0) => outside is +1 (right)
    const outsideSide: -1 | 1 = cornerSide === -1 ? 1 : -1;
    const spans = findContiguousSpans(
      n,
      (i) => {
        const c = samples[i].curvature;
        return cornerSide === -1 ? c > exitThresh : c < -exitThresh;
      },
      6,
      4
    );
    for (const [, eIdx] of spans) {
      const exitStart = (eIdx - 3 + n) % n;
      const exitEnd = (eIdx + 10) % n;
      // Don't place exit kerb right across pit entry/exit opening
      if (outsideSide === -1 && isPitCorridorSideLeft(samples[exitStart])) continue;
      kerbs.push({ startIndex: exitStart, endIndex: exitEnd, side: outsideSide, kind: 'exit' });
    }
  }

  // 2. Gravel traps & tire walls removed for a clean woodland circuit silhouette.
  // Keeping gravelTraps empty ensures getBarrierOffsetAt pulls fences, posts, signage,
  // foliage, and car containment bounds cleanly back to the 3.8 m track shoulder.
  const gravelTraps: GravelTrapSpan[] = [];

  // 3. Braking Distance Boards (200 / 150 / 100 / 50m before major braking entries)
  const brakingBoards: BrakingBoardSpec[] = [];
  const boardDistances: Array<'200' | '150' | '100' | '50'> = ['200', '150', '100', '50'];

  // Pick Turn 1 (first heavy left turn after main straight) + Ridge Crest + Final hairpin
  const findFirstHeavyCornerAfter = (startIdx: number, minCurvAbs: number) => {
    for (let step = 8; step < n - 10; step++) {
      const idx = (startIdx + step) % n;
      if (Math.abs(samples[idx].curvature) >= minCurvAbs) {
        return idx;
      }
    }
    return -1;
  };

  // Turn 1 braking zone (right side of main straight so visible to drivers approaching left Turn 1!)
  const t1Idx = findFirstHeavyCornerAfter(0, 0.0115);
  if (t1Idx >= 0) {
    for (const label of boardDistances) {
      const backM = Number(label) * 0.78; // spaced cleanly along the main straight before Turn 1
      const bIdx = (t1Idx - metersToIdx(backM) + n) % n;
      const bs = samples[bIdx];
      const barOff = getBarrierOffsetAt(bIdx, 1, n, gravelTraps);
      const latOff = barOff > 4.2 ? barOff + 0.9 : 2.85;
      brakingBoards.push({
        sampleIndex: bIdx,
        side: 1,
        distanceLabel: label,
        lateralOffset: bs.halfWidth + latOff,
        cornerName: 'Turn 1',
      });
    }
  }

  // Mid-sector crest / downhill braking boards (50, 100, 150m on outside)
  const midTargets: Array<{ searchFrom: number; name: string }> = [
    { searchFrom: Math.floor(n * 0.56), name: 'Ridge Crest' },
    { searchFrom: Math.floor(n * 0.78), name: 'Final Corner' },
  ];
  for (const mt of midTargets) {
    const cornerIdx = findFirstHeavyCornerAfter(mt.searchFrom, 0.012);
    if (cornerIdx < 0) continue;
    const outsideSide: -1 | 1 = samples[cornerIdx].curvature > 0 ? -1 : 1;
    for (const label of ['150', '100', '50'] as const) {
      const backM = Number(label) * 0.90;
      const bIdx = (cornerIdx - metersToIdx(backM) + n) % n;
      if (outsideSide === -1 && isPitCorridorSideLeft(samples[bIdx])) continue;
      const bs = samples[bIdx];
      const barOff = getBarrierOffsetAt(bIdx, outsideSide, n, gravelTraps);
      const latOff = barOff > 4.2 ? barOff + 0.9 : 2.95;
      brakingBoards.push({
        sampleIndex: bIdx,
        side: outsideSide,
        distanceLabel: label,
        lateralOffset: bs.halfWidth + latOff,
        cornerName: mt.name,
      });
    }
  }

  // 4. Marshal Posts at 6 scenic sightline points around the circuit (skipping pit lane!)
  const marshalPosts: MarshalPostSpec[] = [];
  const postFractions: Array<{ frac: number; side: -1 | 1 }> = [
    { frac: 0.14, side: 1 },  // Outside Turn 1
    { frac: 0.28, side: 1 },  // Climbing Turn 2
    { frac: 0.44, side: -1 }, // Mid S-curves
    { frac: 0.58, side: 1 },  // Ridge crest apex view
    { frac: 0.74, side: -1 }, // Downhill sweeper
    { frac: 0.90, side: 1 },  // Final corner exit
  ];
  postFractions.forEach((pf, idx) => {
    const sIdx = Math.floor(pf.frac * n) % n;
    const extra = getBarrierOffsetAt(sIdx, pf.side, n, gravelTraps) + 2.8;
    marshalPosts.push({
      id: `marshal-${idx + 1}`,
      sampleIndex: sIdx,
      side: pf.side,
      lateralOffset: samples[sIdx].halfWidth + extra,
    });
  });

  // 5. Continuous Armco Guardrail Spans (split cleanly around pit corridor on left side!)
  const barrierSpans: BarrierSpan[] = [];
  // Right side: full continuous loop around outside of track
  barrierSpans.push({
    startIndex: 0,
    endIndex: n - 1,
    side: 1,
    offsetFromEdge: 3.8,
    hasCatchFence: true,
  });

  // Left side: skip pit-lane entry/straight/exit section so pit lane stays open!
  const leftNonPitSpans = findContiguousSpans(
    n,
    (i) => !isPitCorridorSideLeft(samples[i]),
    10,
    2
  );
  for (const [sIdx, eIdx] of leftNonPitSpans) {
    barrierSpans.push({
      startIndex: sIdx,
      endIndex: eIdx,
      side: -1,
      offsetFromEdge: 3.8,
      hasCatchFence: false,
    });
  }

  // 6. Concrete Pit Wall between Main Straight (z ≈ 92) and Pit Lane (z ≈ 68)
  const pitWallRange = {
    startX: -94,
    endX: 102,
    z: 77.6,
  };

  return {
    kerbs,
    gravelTraps,
    brakingBoards,
    marshalPosts,
    barrierSpans,
    pitWallRange,
  };
}
