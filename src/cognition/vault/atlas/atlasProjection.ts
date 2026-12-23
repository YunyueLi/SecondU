export type AtlasBox = { x: number; y: number; w: number; h: number };
export type AtlasPose = { morph: number; longitude: number; latitude: number; zoom: number };

export const ATLAS_WORLD_WIDTH = 2000;
export const ATLAS_WORLD_HEIGHT = 1100;
export const ATLAS_GLOBE_DISTANCE = 3.4;
export const ATLAS_GLOBE_RADIUS = 0.43;
export const ATLAS_MERCATOR_MAX_LATITUDE = 85.0511287798066;

const RADIANS = Math.PI / 180;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(start: number, end: number, value: number): number {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

export function nearLongitude(longitude: number, reference: number): number {
  return reference + ((((longitude - reference + 540) % 360) + 360) % 360) - 180;
}

/** Mercator coordinates aligned with the 4K global topographic textures. */
export function atlasXY(longitude: number, latitude: number): { x: number; y: number } {
  const lat = clamp(latitude, -ATLAS_MERCATOR_MAX_LATITUDE, ATLAS_MERCATOR_MAX_LATITUDE);
  return {
    x: ((longitude + 180) / 360) * ATLAS_WORLD_WIDTH,
    y:
      700 -
      (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * ATLAS_WORLD_WIDTH) / (2 * Math.PI),
  };
}

/** Choose the longitude copy on the mesh centered around the flat viewport. */
export function atlasWrappedX(worldX: number, box: AtlasBox): number {
  const center = box.x + box.w / 2;
  const offset = worldX - center;
  if (Math.abs(offset) <= ATLAS_WORLD_WIDTH / 2) return worldX;
  return (
    worldX - Math.floor((offset + ATLAS_WORLD_WIDTH / 2) / ATLAS_WORLD_WIDTH) * ATLAS_WORLD_WIDTH
  );
}

/** Unfold at a panoramic scale, then approach the saved flat camera. */
export function atlasTransitionBox(box: AtlasBox, morph: number): AtlasBox {
  const stage = smoothstep(0, 0.35, morph);
  if (stage === 0) return box;
  const panoramaScale = Math.max(
    1,
    (ATLAS_WORLD_HEIGHT * 1.08) / Math.max(1, box.h),
    (ATLAS_WORLD_WIDTH * 1.08) / Math.max(1, box.w),
  );
  const scale = Math.exp(Math.log(panoramaScale) * stage);
  const w = box.w * scale;
  const h = box.h * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Keep the camera rectangle inside the topographic map bounds. */
export function constrainAtlasBox(view: AtlasBox): AtlasBox {
  const ratio = view.w / Math.max(1, view.h);
  const w = Math.min(view.w, ATLAS_WORLD_WIDTH, ATLAS_WORLD_HEIGHT * ratio);
  const h = w / Math.max(0.01, ratio);
  const x = view.x + (view.w - w) / 2;
  const y = view.y + (view.h - h) / 2;
  return {
    x: clamp(x, 0, Math.max(0, ATLAS_WORLD_WIDTH - w)),
    y: clamp(y, 0, Math.max(0, ATLAS_WORLD_HEIGHT - h)),
    w,
    h,
  };
}

/** Project a geographic coordinate onto the shared 2D Mercator ↔ 3D Globe surface. */
export function projectAtlasPoint(
  longitude: number,
  latitude: number,
  box: AtlasBox,
  width: number,
  height: number,
  pose: AtlasPose,
): { x: number; y: number; visible: boolean; opacity: number; depth: number } {
  const world = atlasXY(longitude, latitude);
  const morph = clamp(pose.morph, 0, 1);
  const flatX = ((atlasWrappedX(world.x, box) - box.x) / Math.max(1, box.w)) * width;
  const flatY = ((world.y - box.y) / Math.max(1, box.h)) * height;

  const lat = latitude * RADIANS;
  const lng = (longitude - pose.longitude) * RADIANS;
  const centerLat = pose.latitude * RADIANS;
  const sx = Math.cos(lat) * Math.sin(lng);
  const sy =
    Math.sin(lat) * Math.cos(centerLat) - Math.cos(lat) * Math.cos(lng) * Math.sin(centerLat);
  const sz =
    Math.sin(lat) * Math.sin(centerLat) + Math.cos(lat) * Math.cos(lng) * Math.cos(centerLat);

  const distance = ATLAS_GLOBE_DISTANCE;
  const radius = Math.min(width, height) * ATLAS_GLOBE_RADIUS * pose.zoom;
  const factor = Math.sqrt(distance * distance - 1) / (distance - sz);
  const globeX = width / 2 + sx * radius * factor;
  const globeY = height / 2 - sy * radius * factor;

  const horizon = 1 / distance;
  const globeOpacity = smoothstep(horizon, horizon + 0.06, sz);
  const opacity = 1 - smoothstep(0.7, 1, morph) * (1 - globeOpacity);

  return {
    x: flatX + (globeX - flatX) * morph,
    y: flatY + (globeY - flatY) * morph,
    visible: opacity > 0.02,
    opacity,
    depth: sz,
  };
}
