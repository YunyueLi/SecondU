import * as THREE from 'three';
import {
  ATLAS_GLOBE_DISTANCE,
  ATLAS_GLOBE_RADIUS,
  ATLAS_MERCATOR_MAX_LATITUDE,
  type AtlasBox,
  type AtlasPose,
} from './atlasProjection';

export interface AtlasPointCoord {
  lat: number;
  lon: number;
}

export interface AtlasSceneHandle {
  render: (
    box: AtlasBox,
    width: number,
    height: number,
    light?: { x: number; y: number },
    pose?: AtlasPose,
  ) => boolean;
  updateVisited: (points: readonly AtlasPointCoord[]) => void;
  dispose: () => void;
}

const ATLAS_TEXTURE_NAMES = ['elevation', 'global-land', 'global-lines'] as const;
type AtlasTextures = [THREE.Texture, THREE.Texture, THREE.Texture];

const CANDIDATE_COUNT = 78_000;
const GOLDEN_TURN = (Math.sqrt(5) - 1) / 2;

function seedAt(index: number): number {
  let value = Math.imul(index + 1, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x1_0000_0000;
}

function releaseAtlasTexture(texture: THREE.Texture) {
  texture.dispose();
  (texture.image as { close?: () => void } | undefined)?.close?.();
}

async function decodeAtlasBlob(blob: Blob): Promise<THREE.Texture> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      const texture = new THREE.Texture(bitmap);
      texture.colorSpace = THREE.NoColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.wrapS = THREE.RepeatWrapping;
      texture.needsUpdate = true;
      return texture;
    } catch {
      // Fallback to HTMLImageElement decoding below.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Atlas image decode failed'));
      el.src = url;
    });
    const texture = new THREE.Texture(img);
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    texture.flipY = true;
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadAtlasTextures(signal: AbortSignal, preview = false): Promise<AtlasTextures> {
  const base = `${import.meta.env.BASE_URL}atlas/${preview ? 'preview/' : ''}`;
  const results = await Promise.allSettled(
    ATLAS_TEXTURE_NAMES.map(async name => {
      const response = await fetch(`${base}${name}.webp`, { signal });
      if (!response.ok) throw new Error('Atlas geography unavailable');
      const blob = await response.blob();
      if (signal.aborted) throw new Error('Atlas detached');
      const texture = await decodeAtlasBlob(blob);
      if (signal.aborted) {
        releaseAtlasTexture(texture);
        throw new Error('Atlas detached');
      }
      return texture;
    }),
  );
  if (signal.aborted || results.some(result => result.status === 'rejected')) {
    results.forEach(result => {
      if (result.status === 'fulfilled') releaseAtlasTexture(result.value);
    });
    throw new Error(signal.aborted ? 'Atlas detached' : 'Atlas geography unavailable');
  }
  return results.map(
    result => (result as PromiseFulfilledResult<THREE.Texture>).value,
  ) as AtlasTextures;
}

function atlasIdle(signal: AbortSignal, delay = 0): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer = 0;
    let idle = 0;
    const clear = () => {
      clearTimeout(timer);
      if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      clear();
      reject(new Error('Atlas detached'));
    };
    const done = () => {
      clear();
      resolve();
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    timer = window.setTimeout(() => {
      if (typeof requestIdleCallback === 'function') {
        idle = requestIdleCallback(done, { timeout: 1200 });
      } else {
        timer = window.setTimeout(done, 16);
      }
    }, delay);
  });
}

function createAtlasSurfaceGeometry(): THREE.BufferGeometry {
  const columns = 360;
  const rows = 180;
  const stride = columns + 1;
  const uv = new Float32Array(stride * (rows + 1) * 2);
  for (let y = 0, offset = 0; y <= rows; y++) {
    for (let x = 0; x <= columns; x++) {
      uv[offset++] = x / columns;
      uv[offset++] = 1 - y / rows;
    }
  }
  const indices = new Uint16Array(columns * rows * 6);
  for (let y = 0, offset = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const top = y * stride + x;
      const bottom = top + stride;
      indices[offset++] = top;
      indices[offset++] = bottom;
      indices[offset++] = top + 1;
      indices[offset++] = bottom;
      indices[offset++] = bottom + 1;
      indices[offset++] = top + 1;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.SQRT2);
  return geometry;
}

const ATLAS_GLOBAL_SAMPLERS = `
  uniform sampler2D uElevation, uLand, uLines;
  uniform sampler2D uPreviewElevation, uPreviewLand, uPreviewLines;
  uniform float uGlobalBlend;
  float atlasElevation(vec2 uv) {
    float value = texture2D(uElevation, uv).r;
    if (uGlobalBlend >= 1.) return value;
    return mix(texture2D(uPreviewElevation, uv).r, value, uGlobalBlend);
  }
  float atlasLand(vec2 uv) {
    float value = texture2D(uLand, uv).r;
    if (uGlobalBlend >= 1.) return value;
    return mix(texture2D(uPreviewLand, uv).r, value, uGlobalBlend);
  }
  vec2 atlasLines(vec2 uv) {
    vec2 value = texture2D(uLines, uv).rg;
    if (uGlobalBlend >= 1.) return value;
    return mix(texture2D(uPreviewLines, uv).rg, value, uGlobalBlend);
  }
`;

function paintVisitedMask(canvas: HTMLCanvasElement, points: readonly AtlasPointCoord[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighten';
  for (const point of points) {
    const y = ((90 - point.lat) / 180) * canvas.height;
    const x = ((point.lon + 180) / 360) * canvas.width;
    for (const offset of [-canvas.width, 0, canvas.width]) {
      const glow = ctx.createRadialGradient(x + offset, y, 0, x + offset, y, 6);
      glow.addColorStop(0, '#d5d5d5');
      glow.addColorStop(0.18, '#919191');
      glow.addColorStop(0.55, '#2c2c2c');
      glow.addColorStop(1, '#000000');
      ctx.fillStyle = glow;
      ctx.fillRect(x + offset - 6, y - 6, 12, 12);
    }
  }
}

function createAtlasParticles(
  uniforms: Record<string, THREE.IUniform>,
  geographyGLSL: string,
  projectionGLSL: string,
): { object: THREE.Points; dispose: () => void } {
  const geography = new Float32Array(CANDIDATE_COUNT * 2);
  const seeds = new Float32Array(CANDIDATE_COUNT);
  for (let i = 0; i < CANDIDATE_COUNT; i++) {
    const seed = seedAt(i);
    const sineLatitude = 1 - (2 * (i + 0.25 + seed * 0.5)) / CANDIDATE_COUNT;
    const latitude = Math.asin(sineLatitude);
    const separation = Math.sqrt((4 * Math.PI) / CANDIDATE_COUNT);
    const longitudeJitter =
      ((seedAt(i + CANDIDATE_COUNT) - 0.5) * separation * 0.55) /
      (2 * Math.PI * Math.max(0.12, Math.cos(latitude)));
    const u = (((i * GOLDEN_TURN + 0.5 + longitudeJitter) % 1) + 1) % 1;
    const latitudeJitter = (seedAt(i + CANDIDATE_COUNT * 2) - 0.5) * separation * 0.35;
    const v = Math.max(0.00001, Math.min(0.99999, 0.5 + (latitude + latitudeJitter) / Math.PI));
    geography[i * 2] = u;
    geography[i * 2 + 1] = v;
    seeds[i] = seed;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0), Math.SQRT1_2);
  const coordinates = new THREE.BufferAttribute(geography, 2);
  geometry.setAttribute('position', coordinates);
  geometry.setAttribute('aGeo', coordinates);
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      uniform vec4 uBox;
      uniform vec2 uViewport, uResolution, uCenter;
      uniform float uMorph, uZoom, uDark, uDpr;
      uniform sampler2D uVisited;
      attribute vec2 aGeo;
      attribute float aSeed;
      varying float vOpacity, vWarm, vSeed, vSphereZ, vSpark;
      ${geographyGLSL}
      ${projectionGLSL}
      ${ATLAS_GLOBAL_SAMPLERS}
      float grainHash(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }
      float grainField(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(
          mix(mix(grainHash(i), grainHash(i + vec3(1., 0., 0.)), f.x),
              mix(grainHash(i + vec3(0., 1., 0.)), grainHash(i + vec3(1., 1., 0.)), f.x), f.y),
          mix(mix(grainHash(i + vec3(0., 0., 1.)), grainHash(i + vec3(1., 0., 1.)), f.x),
              mix(grainHash(i + vec3(0., 1., 1.)), grainHash(i + vec3(1.)), f.x), f.y), f.z);
      }
      void main() {
        float land = smoothstep(.46, .90, atlasLand(aGeo));
        if (land < .01) {
          gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = 1.;
          return;
        }
        vSeed = aSeed;
        vWarm = texture2D(uVisited, aGeo).r;
        vSpark = smoothstep(.969, .998, fract(aSeed * 41.318));
        float lat = (aGeo.y - .5) * PI, lng = (aGeo.x - .5) * 2. * PI;
        vec3 direction = vec3(cos(lat) * cos(lng), sin(lat), cos(lat) * sin(lng));
        float field = grainField(direction * 13. + vec3(4.7, 2.3, 1.9));
        float elevation = atlasElevation(aGeo);
        float highland = smoothstep(.035, .68, elevation);
        float density = .42 + field * .30 + highland * .12;
        float selection = fract(aSeed * 19.731);
        vOpacity = 0.;
        vSphereZ = -1.;
        if (selection > density && vSpark < .1) {
          gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = 1.;
          return;
        }
        vec2 geo = aGeo;
        float boxCenter = (uBox.x + uBox.z * .5) / 2000.;
        geo.x += floor(boxCenter - geo.x + .5);
        vec3 sphere;
        vec4 projected = projectAtlas(geo, sphere);
        vSphereZ = sphere.z;

        float horizon = 1. / ${ATLAS_GLOBE_DISTANCE.toFixed(1)};
        float front = smoothstep(horizon + .004, horizon + .07, sphere.z);
        float visibility = mix(1., front, smoothstep(.60, 1., uMorph));
        float mapY = mercator(geo).y;
        float mapDistance = min(mapY, 1100. - mapY);
        float flatPixel = uBox.z / max(uViewport.x, 1.);
        float globePixel = 2000. / (max(1., min(uViewport.x, uViewport.y)) * 2.7 * max(.01, uZoom));
        float mapFeather = max(2., mix(flatPixel, globePixel, uMorph) * 2.);
        float inMap = smoothstep(-mapFeather, mapFeather, mapDistance);
        visibility *= mix(inMap, 1., smoothstep(.72, .98, uMorph));
        float burst = sin(PI * clamp(uMorph, 0., 1.));
        burst *= burst;
        float phase = aSeed * PI * 2. + uMorph * PI * 1.8 + aGeo.y * 2.;
        vec2 drift = vec2(cos(phase), sin(phase * .83 + aGeo.x * 3.));
        vec2 tangent = vec2(-sphere.y, sphere.x);
        vec2 scatter = (drift * (.38 + aSeed * .62) + tangent * .65)
                     * (12. + aSeed * 16. + elevation * 9.) * burst;
        projected.xy += scatter * 2. / max(uViewport, vec2(1.));
        projected.z -= .002 + burst * (.004 + elevation * .008);
        gl_Position = projected;

        float flatScale = clamp(2000. / max(uBox.z, 1.), .8, 2.2);
        float globeScale = clamp(uZoom, .8, 2.2);
        float scale = sqrt(mix(flatScale, globeScale, uMorph));
        float size = (.80 + fract(aSeed * 7.19) * .64 + vSpark * .78) * scale;
        size *= 1. + burst * .12 + vWarm * .07;
        gl_PointSize = min(size, 3.) * uDpr;
        vOpacity = land * visibility * mix(.82, 1., uDark)
                 * (.30 + field * .40 + highland * .08 + vSpark * .24)
                 * (1. - burst * .12);
      }
    `,
    fragmentShader: `
      uniform float uMorph, uDark;
      uniform vec2 uResolution;
      uniform vec3 uGrainColor, uWarmColor, uLineColor, uHighlightColor;
      varying float vOpacity, vWarm, vSeed, vSphereZ, vSpark;
      void main() {
        if (vOpacity < .005 || (uMorph > .999 && vSphereZ <= 1. / ${ATLAS_GLOBE_DISTANCE.toFixed(1)})) discard;
        float radius = length(gl_PointCoord - .5) * 2.;
        if (radius > 1.) discard;
        float disc = 1. - smoothstep(mix(.30, .48, vSpark), 1., radius);
        vec2 screen = gl_FragCoord.xy / max(uResolution, vec2(1.));
        float edge = smoothstep(0., .018, screen.x) * smoothstep(0., .018, 1. - screen.x)
                   * smoothstep(0., .022, screen.y) * smoothstep(0., .022, 1. - screen.y);
        vec3 grain = mix(uGrainColor, uLineColor, .06 + vSeed * .10);
        grain = mix(grain, uHighlightColor, vSpark * .88);
        vec3 color = mix(grain, uWarmColor, min(.67, vWarm * .82));
        float alpha = disc * vOpacity * edge * .64;
        if (alpha < .005) discard;
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });

  const object = new THREE.Points(geometry, material);
  object.name = 'atlas-geographic-grain';
  object.frustumCulled = false;
  object.renderOrder = 2;
  return {
    object,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export async function createAtlasScene(
  host: HTMLElement,
  visitedPoints: readonly AtlasPointCoord[],
  signal: AbortSignal,
  invalidate: () => void,
): Promise<AtlasSceneHandle> {
  const textureController = new AbortController();
  const abortTextures = () => textureController.abort();
  signal.addEventListener('abort', abortTextures, { once: true });
  if (signal.aborted) textureController.abort();

  let initial: AtlasTextures;
  let initialPreview = true;
  try {
    initial = await loadAtlasTextures(textureController.signal, true).catch(error => {
      if (textureController.signal.aborted) throw error;
      initialPreview = false;
      return loadAtlasTextures(textureController.signal);
    });
  } catch (error) {
    signal.removeEventListener('abort', abortTextures);
    throw error;
  }

  const textures = new Set<THREE.Texture>(initial);
  const [elevation, land, lines] = initial;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
  } catch (error) {
    signal.removeEventListener('abort', abortTextures);
    textures.forEach(releaseAtlasTexture);
    throw error;
  }

  if (renderer.capabilities.maxTextures < 6 || renderer.capabilities.maxVertexTextures < 7) {
    signal.removeEventListener('abort', abortTextures);
    textures.forEach(releaseAtlasTexture);
    renderer.dispose();
    throw new Error('Atlas texture units unavailable');
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.debug.onShaderError = () => {
    throw new Error('Atlas shader unavailable');
  };
  renderer.setClearColor(0, 0);

  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  for (const texture of textures) texture.anisotropy = anisotropy;

  const canvas = renderer.domElement;
  canvas.className = 'vp-atlas-webgl';
  canvas.setAttribute('aria-hidden', 'true');
  const initialWidth = Math.max(1, host.clientWidth);
  const initialHeight = Math.max(1, host.clientHeight);
  renderer.setSize(initialWidth, initialHeight, false);
  host.prepend(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.Camera();

  const visitedCanvas = document.createElement('canvas');
  visitedCanvas.width = 1024;
  visitedCanvas.height = 512;
  paintVisitedMask(visitedCanvas, visitedPoints);
  const visited = new THREE.CanvasTexture(visitedCanvas);
  visited.colorSpace = THREE.NoColorSpace;
  visited.wrapS = THREE.RepeatWrapping;
  textures.add(visited);

  const uniforms: Record<string, THREE.IUniform> = {
    uBox: { value: new THREE.Vector4(0, 0, 2000, 1100) },
    uElevation: { value: elevation },
    uLand: { value: land },
    uLines: { value: lines },
    uPreviewElevation: { value: elevation },
    uPreviewLand: { value: land },
    uPreviewLines: { value: lines },
    uGlobalBlend: { value: 1 },
    uDark: { value: 0 },
    uPaper: { value: new THREE.Color('#ffffff') },
    uPixel: { value: 1 },
    uLight: { value: new THREE.Vector2() },
    uViewport: { value: new THREE.Vector2(initialWidth, initialHeight) },
    uResolution: { value: renderer.getDrawingBufferSize(new THREE.Vector2()) },
    uMorph: { value: 1 },
    uCenter: { value: new THREE.Vector2((106 * Math.PI) / 180, (26 * Math.PI) / 180) },
    uZoom: { value: 1 },
    uDpr: { value: renderer.getPixelRatio() },
    uVisited: { value: visited },
    uOceanColor: { value: new THREE.Color('#ffffff') },
    uSurfaceColor: { value: new THREE.Color('#eceef2') },
    uLineColor: { value: new THREE.Color('#9ea4ae') },
    uGrainColor: { value: new THREE.Color('#b0b5be') },
    uHighlightColor: { value: new THREE.Color('#70757f') },
    uWarmColor: { value: new THREE.Color('#a6825c') },
  };

  const geographicFunctions = `
    const float PI = 3.14159265359;
    const float MAX_LAT = ${(ATLAS_MERCATOR_MAX_LATITUDE * Math.PI) / 180};
    vec2 mercator(vec2 geo) {
      float lat = clamp((geo.y - .5) * PI, -MAX_LAT, MAX_LAT);
      return vec2(geo.x * 2000., 700. - log(tan(PI * .25 + lat * .5)) * 2000. / (2. * PI));
    }
    vec2 geoUV(vec2 p) {
      float a = (700. - p.y) * 2. * PI / 2000.;
      float lat = atan((exp(a) - exp(-a)) * .5);
      return vec2(p.x / 2000., .5 + lat / PI);
    }
    vec2 elevationWorld(vec2 geo) {
      float lat = clamp((geo.y - .5) * PI, -PI * .5 + .00001, PI * .5 - .00001);
      return vec2(geo.x * 2000., 700. - log(tan(PI * .25 + lat * .5)) * 2000. / (2. * PI));
    }
  `;

  const projectionFunctions = `
    vec4 projectAtlas(vec2 geo, out vec3 sphere) {
      float lat = (geo.y - .5) * PI;
      float lng = (geo.x - .5) * 2. * PI - uCenter.x;
      float c = cos(lat), s = sin(lat), cl = cos(lng);
      sphere = vec3(c * sin(lng), s * cos(uCenter.y) - c * cl * sin(uCenter.y),
                    s * sin(uCenter.y) + c * cl * cos(uCenter.y));
      vec2 p = mercator(geo);
      vec2 flatPosition = vec2((p.x - uBox.x) / uBox.z * 2. - 1., 1. - (p.y - uBox.y) / uBox.w * 2.);
      float distance = ${ATLAS_GLOBE_DISTANCE.toFixed(1)};
      float perspective = sqrt(distance * distance - 1.) / (distance - sphere.z);
      vec2 radius = min(uViewport.x, uViewport.y) * ${ATLAS_GLOBE_RADIUS} * uZoom * 2. / uViewport;
      vec2 globe = sphere.xy * radius * perspective;
      return vec4(mix(flatPosition, globe, uMorph), -sphere.z * .45 * uMorph, 1.);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform vec4 uBox;
      uniform vec2 uViewport, uCenter;
      uniform float uMorph, uZoom;
      varying vec2 vGeo;
      varying vec3 vSphere;
      ${geographicFunctions}
      ${projectionFunctions}
      void main() {
        vGeo = vec2(uv.x + (uBox.x + uBox.z * .5) / 2000. - .5, uv.y);
        gl_Position = projectAtlas(vGeo, vSphere);
      }
    `,
    fragmentShader: `
      uniform vec4 uBox;
      uniform float uDark, uPixel, uMorph;
      uniform vec3 uPaper, uOceanColor, uSurfaceColor, uLineColor;
      uniform vec2 uLight, uResolution;
      varying vec2 vGeo;
      varying vec3 vSphere;
      ${geographicFunctions}
      ${ATLAS_GLOBAL_SAMPLERS}
      float heightAt(vec2 p) {
        return atlasElevation(geoUV(p));
      }
      void main() {
        vec2 screenUV = gl_FragCoord.xy / max(uResolution, vec2(1.));
        vec2 flatP = uBox.xy + vec2(screenUV.x, 1. - screenUV.y) * uBox.zw;
        float curved = smoothstep(0., .1, uMorph);
        vec2 surfaceGeo = mix(geoUV(flatP), vGeo, curved);
        vec2 p = mix(flatP, elevationWorld(vGeo), curved);
        float land = atlasLand(surfaceGeo);
        float d = max(.22, uPixel * 2.4);
        float nw = heightAt(p + vec2(-d, -d)), ne = heightAt(p + vec2(d, -d));
        float sw = heightAt(p + vec2(-d, d)), se = heightAt(p + vec2(d, d));
        float west = heightAt(p - vec2(d, 0.)) * .5 + (nw + sw) * .25;
        float east = heightAt(p + vec2(d, 0.)) * .5 + (ne + se) * .25;
        float north = heightAt(p - vec2(0., d)) * .5 + (nw + ne) * .25;
        float south = heightAt(p + vec2(0., d)) * .5 + (sw + se) * .25;
        float h = (west + east + north + south) * .25;
        vec2 slope = vec2(west - east, south - north) / (2. * d);
        vec3 n = normalize(vec3(slope * mix(4., 2.5, uDark), 1.));
        vec3 lightDirection = normalize(vec3(-.4 + uLight.x * .28, .45 + uLight.y * .22, 1.5));
        float relief = clamp(dot(n, lightDirection) - lightDirection.z, -.10, .06);
        vec2 linework = atlasLines(surfaceGeo);

        vec3 sphereNormal = normalize(vSphere);
        float globeLight = dot(sphereNormal, normalize(vec3(-.45 + uLight.x * .12, .5 + uLight.y * .10, 1.4)));
        float facing = clamp((sphereNormal.z - 1. / ${ATLAS_GLOBE_DISTANCE.toFixed(1)}) / (1. - 1. / ${ATLAS_GLOBE_DISTANCE.toFixed(1)}), 0., 1.);
        float daylight = max(0., globeLight);
        float highland = smoothstep(.035, .68, h);

        vec3 globeOcean = uOceanColor * (.91 + daylight * .06 + facing * .03);
        vec3 globeLand = uSurfaceColor * mix(mix(.95, .88, highland), mix(.91, 1.16, highland), uDark)
                       * (.80 + daylight * .16 + facing * .06);
        globeLand += uLineColor * clamp(relief * .09, -.004, .005);

        vec3 flatOcean = uPaper;
        vec3 flatLand = uSurfaceColor;
        flatLand += uLineColor * (relief * .11 + highland * .008);

        vec3 ocean = mix(flatOcean, globeOcean, uMorph);
        vec3 landColor = mix(flatLand, globeLand, uMorph);
        vec3 color = mix(ocean, landColor, land);

        float outline = pow(clamp(linework.r, 0., 1.), .82);
        color = mix(color, uLineColor, outline * mix(.48, .58, uDark));
        color = mix(color, uLineColor, linework.g * .05);

        vec2 grid = vec2(vGeo.x * 12., (vGeo.y - .5) * 9.);
        vec2 gridDistance = abs(fract(grid + .5) - .5) / max(fwidth(grid), vec2(.00001));
        float graticule = 1. - min(min(gridDistance.x, gridDistance.y), 1.);
        color = mix(color, uLineColor, graticule * mix(.028, .022, uMorph));

        float rim = exp(-facing * 80.) * smoothstep(.60, .95, uMorph);
        color = mix(color, uLineColor, rim * mix(.07, .09, uDark));

        float fadeX = mix(.035, .012, uDark), fadeY = mix(.06, .025, uDark);
        float edge = smoothstep(0., fadeX, screenUV.x) * smoothstep(0., fadeX, 1. - screenUV.x)
                   * smoothstep(0., fadeY, screenUV.y) * smoothstep(0., fadeY, 1. - screenUV.y);
        float mapDistance = min(p.y, 1100. - p.y);
        float mapFeather = max(2., uPixel * 2.);
        float inMap = smoothstep(-mapFeather, mapFeather, mapDistance);
        float polarReveal = smoothstep(.72, .98, uMorph);
        float alpha = mix(edge, 1., uMorph) * mix(inMap, 1., polarReveal);
        if ((uMorph < .001 && mapDistance < 0.) || alpha < .001) discard;
        gl_FragColor = vec4(max(color, vec3(0.)), alpha);
        #include <colorspace_fragment>
      }
    `,
  });

  const geometry = createAtlasSurfaceGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const haloMaterial = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader:
      'varying vec2 vScreen;void main(){vScreen=position.xy;gl_Position=vec4(position.xy,.98,1.);}',
    fragmentShader: `
      uniform vec2 uViewport;
      uniform float uZoom, uMorph, uDark;
      uniform vec3 uLineColor;
      varying vec2 vScreen;
      void main() {
        vec2 radius = min(uViewport.x, uViewport.y) * ${ATLAS_GLOBE_RADIUS} * uZoom * 2. / max(uViewport, vec2(1.));
        float r = length(vScreen / radius);
        float edgePx = (r - 1.) * min(uViewport.x, uViewport.y) * ${ATLAS_GLOBE_RADIUS} * uZoom;
        float glow = exp(-max(0., edgePx) / 1.55) * smoothstep(-.4, .5, edgePx)
                   * (1. - smoothstep(4., 8., edgePx));
        vec2 side = normalize(vScreen / radius + vec2(.00001));
        float daylight = .48 + .52 * max(0., dot(side, normalize(vec2(-.5, .7))));
        gl_FragColor = vec4(uLineColor, glow * daylight * mix(.08, .11, uDark) * smoothstep(.60, .95, uMorph));
        #include <colorspace_fragment>
      }
    `,
  });
  const haloGeometry = new THREE.PlaneGeometry(2, 2);
  const halo = new THREE.Mesh(haloGeometry, haloMaterial);
  halo.frustumCulled = false;
  halo.renderOrder = -1;
  scene.add(halo);

  const particles = createAtlasParticles(uniforms, geographicFunctions, projectionFunctions);
  particles.object.renderOrder = 1;
  scene.add(particles.object);

  let size = `${initialWidth}:${initialHeight}`;
  let theme = '';
  let dead = false;
  let compiling = false;
  let resourcesDisposed = false;
  let upgradeStarted = !initialPreview;
  let upgradeAt = 0;
  let previewTextures: AtlasTextures | null = upgradeStarted ? null : initial;

  const releaseTexture = (texture: THREE.Texture) => {
    if (textures.delete(texture)) releaseAtlasTexture(texture);
  };

  async function upgradeTextures() {
    if (upgradeStarted || dead) return;
    upgradeStarted = true;
    try {
      await atlasIdle(textureController.signal);
      if (dead || document.hidden) {
        upgradeStarted = false;
        return;
      }
      const full = await loadAtlasTextures(textureController.signal, false);
      full.forEach(texture => {
        texture.anisotropy = anisotropy;
        textures.add(texture);
      });
      try {
        for (const texture of full) {
          await atlasIdle(textureController.signal);
          renderer.initTexture(texture);
        }
      } catch (error) {
        full.forEach(releaseTexture);
        throw error;
      }
      uniforms.uElevation.value = full[0];
      uniforms.uLand.value = full[1];
      uniforms.uLines.value = full[2];
      upgradeAt = performance.now();
      uniforms.uGlobalBlend.value = 0;
      invalidate();
    } catch {
      // Keep preview textures if full-res upgrade is aborted or fails.
    }
  }

  function disposeResources() {
    if (resourcesDisposed) return;
    resourcesDisposed = true;
    geometry.dispose();
    material.dispose();
    haloGeometry.dispose();
    haloMaterial.dispose();
    particles.dispose();
    textures.forEach(releaseAtlasTexture);
    textures.clear();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  canvas.addEventListener(
    'webglcontextlost',
    event => {
      event.preventDefault();
      canvas.hidden = true;
    },
    { signal },
  );

  const api: AtlasSceneHandle = {
    render(box, width, height, light, pose) {
      if (dead || !width || !height || renderer.getContext().isContextLost()) return false;
      if (upgradeAt) {
        const progress = Math.min(1, (performance.now() - upgradeAt) / 320);
        uniforms.uGlobalBlend.value = progress * progress * (3 - 2 * progress);
        if (progress === 1) {
          upgradeAt = 0;
          uniforms.uPreviewElevation.value = uniforms.uElevation.value;
          uniforms.uPreviewLand.value = uniforms.uLand.value;
          uniforms.uPreviewLines.value = uniforms.uLines.value;
          previewTextures?.forEach(releaseTexture);
          previewTextures = null;
        } else {
          invalidate();
        }
      }

      const nextSize = `${width}:${height}`;
      if (size !== nextSize) {
        renderer.setSize(width, height, false);
        (uniforms.uViewport.value as THREE.Vector2).set(width, height);
        renderer.getDrawingBufferSize(uniforms.uResolution.value as THREE.Vector2);
        size = nextSize;
      }

      const morph = THREE.MathUtils.clamp(pose?.morph ?? 1, 0, 1);
      uniforms.uMorph.value = morph;
      (uniforms.uCenter.value as THREE.Vector2).set(
        ((pose?.longitude ?? 106) * Math.PI) / 180,
        ((pose?.latitude ?? 26) * Math.PI) / 180,
      );
      uniforms.uZoom.value = pose?.zoom ?? 1;
      (uniforms.uBox.value as THREE.Vector4).set(box.x, box.y, box.w, box.h);
      uniforms.uPixel.value = THREE.MathUtils.lerp(
        box.w / Math.max(1, width),
        2000 / (Math.max(1, Math.min(width, height)) * 2.7 * (uniforms.uZoom.value as number)),
        morph,
      );
      if (light) (uniforms.uLight.value as THREE.Vector2).set(light.x, light.y);

      const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      if (theme !== nextTheme) {
        theme = nextTheme;
        const dark = theme === 'dark';
        uniforms.uDark.value = Number(dark);
        const styles = getComputedStyle(host);
        const canvasHex =
          styles.getPropertyValue('--hither-canvas-solid').trim() || (dark ? '#111214' : '#ffffff');
        const inkHex =
          styles.getPropertyValue('--hither-ink').trim() || (dark ? '#f4f4f6' : '#111214');
        const paper = new THREE.Color(canvasHex);
        const ink = new THREE.Color(inkHex);
        (uniforms.uPaper.value as THREE.Color).copy(paper);
        const tint = (amount: number) =>
          paper
            .clone()
            .convertLinearToSRGB()
            .lerp(ink.clone().convertLinearToSRGB(), amount)
            .convertSRGBToLinear();
        (uniforms.uOceanColor.value as THREE.Color).copy(
          dark
            ? tint(0.02)
            : paper
                .clone()
                .convertLinearToSRGB()
                .lerp(new THREE.Color('#eef1f6'), 0.48)
                .convertSRGBToLinear(),
        );
        (uniforms.uSurfaceColor.value as THREE.Color).copy(tint(dark ? 0.11 : 0.08));
        (uniforms.uLineColor.value as THREE.Color).copy(tint(dark ? 0.34 : 0.3));
        (uniforms.uGrainColor.value as THREE.Color).copy(tint(dark ? 0.3 : 0.25));
        (uniforms.uHighlightColor.value as THREE.Color).copy(tint(dark ? 0.5 : 0.42));
        (uniforms.uWarmColor.value as THREE.Color).set(dark ? '#c8a57e' : '#9c7853');
      }

      renderer.render(scene, camera);
      void upgradeTextures();
      return true;
    },
    updateVisited(points) {
      if (dead) return;
      paintVisitedMask(visitedCanvas, points);
      visited.needsUpdate = true;
      invalidate();
    },
    dispose() {
      if (dead) return;
      dead = true;
      textureController.abort();
      signal.removeEventListener('abort', abortTextures);
      canvas.remove();
      if (!compiling) disposeResources();
    },
  };

  signal.addEventListener('abort', () => api.dispose(), { once: true });

  try {
    signal.throwIfAborted();
    compiling = true;
    try {
      await renderer.compileAsync(scene, camera);
    } finally {
      compiling = false;
      if (dead) disposeResources();
    }
    signal.throwIfAborted();
    for (const texture of textures) {
      if (!initialPreview) await atlasIdle(textureController.signal);
      renderer.initTexture(texture);
    }
    signal.throwIfAborted();
    return api;
  } catch (error) {
    api.dispose();
    throw error;
  }
}
