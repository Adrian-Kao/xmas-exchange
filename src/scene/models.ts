import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gameModes, type GameModeId } from '../data/gameModes';

const palette = { snow: '#f8f7f4', red: '#a83336', green: '#345a46', gold: '#d8b16b', wood: '#947055', ivory: '#f2e7d5', dark: '#293e35' };
const materials = new Map<string, THREE.MeshStandardMaterial>();
const ballGeometry = new THREE.SphereGeometry(1, 16, 12);
function material(color: string, metalness = 0) {
  const key = color + metalness;
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: metalness ? 0.3 : 0.73, metalness }));
  return materials.get(key)!;
}
function mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, color: string, at: number[], metalness = 0) {
  const m: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(geo, material(color, metalness));
  m.position.set(at[0], at[1], at[2]);
  m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function box(p: THREE.Object3D, size: number[], at: number[], color: string, radius = 0.06) {
  return mesh(p, new RoundedBoxGeometry(size[0], size[1], size[2], 2, radius), color, at);
}
function ball(p: THREE.Object3D, scale: number[], at: number[], color: string) {
  const m = mesh(p, ballGeometry, color, at); m.scale.set(scale[0], scale[1], scale[2]); return m;
}
function cylinder(p: THREE.Object3D, rt: number, rb: number, height: number, at: number[], color: string, metal = 0) {
  return mesh(p, new THREE.CylinderGeometry(rt, rb, height, 48), color, at, metal);
}
function torus(p: THREE.Object3D, r: number, tube: number, at: number[], color: string, horizontal = false) {
  const m = mesh(p, new THREE.TorusGeometry(r, tube, 8, 64), color, at, 0.5);
  if (horizontal) m.rotation.x = Math.PI / 2; return m;
}
function line(p: THREE.Object3D, points: THREE.Vector3[], radius: number, color: string) {
  return mesh(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), Math.max(points.length * 2, 12), radius, 6, false), color, [0, 0, 0]);
}
function ribbon(p: THREE.Object3D, at: number[], scale = 1, color = palette.ivory) {
  const g = new THREE.Group(); g.position.set(at[0], at[1], at[2]); g.scale.setScalar(scale); p.add(g);
  for (const side of [-1, 1]) {
    const loop = ball(g, [0.38, 0.19, 0.11], [side * 0.32, 0.04, 0], color); loop.rotation.z = side * 0.28;
    const tail = box(g, [0.2, 0.54, 0.08], [side * 0.22, -0.28, 0.01], color); tail.rotation.z = side * 0.6;
  }
  box(g, [0.2, 0.3, 0.2], [0, 0, 0.08], color);
}
export function gift(p: THREE.Object3D, at: number[], size: number, color = palette.red, ribbonColor = palette.ivory) {
  const g = new THREE.Group(); g.position.set(at[0], at[1], at[2]); p.add(g);
  box(g, [size, size, size], [0, size / 2, 0], color);
  box(g, [size * 1.07, size * 0.18, size * 1.07], [0, size * 0.94, 0], color);
  box(g, [size * 0.19, size * 1.06, size * 1.08], [0, size * 0.53, 0], ribbonColor, 0.02);
  box(g, [size * 1.08, size * 1.06, size * 0.17], [0, size * 0.53, 0], ribbonColor, 0.02);
  ribbon(g, [0, size * 1.14, 0], size * 0.6, ribbonColor); return g;
}
function texture(draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('無法建立場景材質'); draw(ctx);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return map;
}
function plaque(p: THREE.Object3D, size: number[], at: number[], draw: (c: CanvasRenderingContext2D) => void) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshStandardMaterial({ map: texture(draw), roughness: 0.9, side: THREE.DoubleSide }));
  m.position.set(at[0], at[1], at[2]); p.add(m); return m;
}
function star(parent: THREE.Object3D, at: number[], radius: number) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2; const r = i % 2 ? radius * 0.47 : radius; const x = Math.cos(a) * r; const y = Math.sin(a) * r; if (!i) shape.moveTo(x, y); else shape.lineTo(x, y); }
  shape.closePath();
  const m = mesh(parent, new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, steps: 1 }), palette.gold, at, 0.5);
  m.material = new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#e4aa46', emissiveIntensity: 0.6, roughness: 0.32, metalness: 0.4 });
}
export function createLobbyTree() {
  const root = new THREE.Group();
  pine(root, 0, 0, 1, true);
  return root;
}

function pine(p: THREE.Object3D, x: number, z: number, scale: number, decorated = false) {
  const tree = new THREE.Group(); tree.position.set(x, 0.12, z); tree.scale.setScalar(scale); p.add(tree);
  cylinder(tree, 0.2, 0.26, 0.8, [0, 0.35, 0], palette.wood);
  [0, 1, 2, 3].forEach((i) => {
    const r = 1.85 - i * 0.4; const y = 0.65 + i * 0.91;
    const profile = [[0, 1.65], [r * 0.18, 1.38], [r * 0.5, 0.8], [r * 0.85, 0.25], [r, 0.05], [r * 0.97, -0.04], [r * 0.55, -0.09], [0, -0.1]];
    mesh(tree, new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), 40), i % 2 ? '#416d53' : '#365d47', [0, y, 0]);
    for (let j = 0; j < 7; j++) {
      const a = j / 7 * Math.PI * 2 + i * 0.3;
      ball(tree, [r * 0.34, 0.12, r * 0.29], [Math.sin(a) * r * 0.8, y + 0.27, Math.cos(a) * r * 0.8], palette.snow);
    }
  });
  if (decorated) {
    star(tree, [0, 5.1, 0], 0.44);
    const string = Array.from({ length: 160 }, (_, i) => { const t = i / 159; const a = t * Math.PI * 9; const r = 1.86 * (1 - t) + 0.1; return new THREE.Vector3(Math.sin(a) * r, 0.9 + t * 3.85, Math.cos(a) * r); });
    line(tree, string, 0.018, palette.gold);
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff4c6', emissive: '#ffcb6a', emissiveIntensity: 3, roughness: 0.4 });
    for (let i = 0; i < 48; i++) {
      const pt = string[Math.floor(i / 48 * 159)]; const b = new THREE.Mesh(ballGeometry, bulbMat); b.position.copy(pt); b.scale.setScalar(0.065); tree.add(b);
    }
    for (let i = 0; i < 20; i++) { const t = i / 20; const a = i * 2.4; const r = (1.76 * (1 - t) + 0.13); ball(tree, [0.105, 0.13, 0.105], [Math.sin(a) * r, 1.05 + t * 3.55, Math.cos(a) * r], i % 3 ? palette.red : palette.gold); }
  }
  return tree;
}
export function cottage(p: THREE.Object3D, x: number, z: number, rotation: number) {
  const g = new THREE.Group(); p.add(g); g.position.set(x, 0.1, z); g.rotation.y = rotation;
  g.scale.set(0.6, 0.95, 0.6);
  box(g, [1.52, 1.38, 1.4], [0, 0.7, 0], '#a48063');
  for (const side of [-1, 1]) { const roof = box(g, [1.05, 0.16, 1.75], [side * 0.39, 1.65, 0], '#f6f5f0'); roof.rotation.z = side * -0.68; }
  box(g, [0.35, 0.7, 0.37], [0.43, 1.87, -0.26], '#a86c59');
  box(g, [0.8, 0.77, 0.06], [0, 0.84, 0.735], '#5f4a3c');
  const window = box(g, [0.65, 0.62, 0.08], [0, 0.86, 0.78], '#ffd994');
  window.material = new THREE.MeshStandardMaterial({ color: '#ffdc97', emissive: '#ffc473', emissiveIntensity: 0.9 });
  box(g, [0.05, 0.68, 0.07], [0, 0.86, 0.84], palette.ivory); box(g, [0.7, 0.05, 0.07], [0, 0.86, 0.84], palette.ivory);
}
export function lantern(p: THREE.Object3D, x: number, z: number) {
  const g = new THREE.Group(); g.position.set(x, 0.15, z); p.add(g);
  cylinder(g, 0.06, 0.1, 0.75, [0, 0.375, 0], '#655240');
  box(g, [0.26, 0.4, 0.26], [0, 0.96, 0], palette.gold);
  const light = box(g, [0.18, 0.3, 0.29], [0, 0.96, 0], '#ffe0a0'); light.material = new THREE.MeshStandardMaterial({ color: '#ffe1a2', emissive: '#ffc573', emissiveIntensity: 1.2 });
  mesh(g, new THREE.ConeGeometry(0.25, 0.18, 4), '#66523d', [0, 1.24, 0]);
}
function station(id: GameModeId) {
  const g = new THREE.Group();
  if (id === 'heaven-hell') {
    const angel = gift(g, [-0.49, 0, 0], 0.78, palette.ivory, palette.gold);
    for (const side of [-1, 1]) { const wing = ball(angel, [0.36, 0.15, 0.08], [side * 0.46, 0.7, -0.05], palette.snow); wing.rotation.z = side * 0.6; }
    torus(g, 0.31, 0.04, [-0.49, 1.34, 0], palette.gold, true);
    gift(g, [0.49, 0, 0.04], 0.78, palette.red, '#e3b58e');
    for (const side of [-1, 1]) { const horn = mesh(g, new THREE.ConeGeometry(0.1, 0.35, 12), palette.red, [0.49 + side * 0.24, 1.18, 0.05]); horn.rotation.z = -side * 0.32; }
  } else if (id === 'zhuyin') {
    ['ㄅ', 'ㄨ', 'ㄅ'].forEach((letter, i) => {
      const block = new THREE.Group(); g.add(block); block.position.set((i - 1) * 0.56, 0.34 + (i === 1 ? 0.36 : 0), 0); block.rotation.z = (i - 1) * -0.08;
      box(block, [0.55, 0.62, 0.54], [0, 0, 0], i === 1 ? palette.green : '#c39b6c');
      plaque(block, [0.47, 0.53], [0, 0, 0.279], c => { c.fillStyle = '#f2e7d5'; c.fillRect(0, 0, 512, 512); c.fillStyle = i === 1 ? '#345a46' : '#a83336'; c.font = 'bold 330px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, 256, 265); });
    });
  } else if (id === 'emoji') {
    ball(g, [0.56, 0.59, 0.48], [-0.22, 0.56, 0], palette.snow); ball(g, [0.41, 0.41, 0.38], [-0.22, 1.33, 0], palette.snow);
    cylinder(g, 0.43, 0.43, 0.1, [-0.22, 1.65, 0], palette.green); cylinder(g, 0.29, 0.32, 0.38, [-0.22, 1.86, 0], palette.green);
    for (const side of [-1, 1]) ball(g, [0.045, 0.055, 0.035], [-0.22 + side * 0.14, 1.42, 0.35], palette.dark);
    const nose = mesh(g, new THREE.ConeGeometry(0.07, 0.3, 12), '#d78d47', [-0.22, 1.29, 0.45]); nose.rotation.x = Math.PI / 2;
    torus(g, 0.36, 0.08, [-0.22, 1.05, 0], palette.red, true);
    box(g, [0.1, 1, 0.12], [0.66, 0.5, 0], palette.wood);
    box(g, [0.7, 0.64, 0.15], [0.66, 1.12, 0], palette.ivory);
    plaque(g, [0.6, 0.5], [0.66, 1.12, 0.08], c => { c.fillStyle = '#f2e7d5'; c.fillRect(0, 0, 512, 512); c.fillStyle = '#d8b16b'; c.beginPath(); c.arc(256, 256, 200, 0, Math.PI * 2); c.fill(); c.fillStyle = '#684b32'; for (const x of [185, 327]) { c.beginPath(); c.arc(x, 211, 18, 0, Math.PI * 2); c.fill(); } c.strokeStyle = '#684b32'; c.lineWidth = 16; c.beginPath(); c.arc(256, 270, 100, 0.1, Math.PI - 0.1); c.stroke(); });
  } else if (id === 'keyword') {
    cylinder(g, 0.08, 0.1, 1.8, [0, 0.9, 0], palette.wood);
    ['溫暖', '隨身', '每天用'].forEach((t, i) => { box(g, [1.2, 0.36, 0.17], [i % 2 ? 0.1 : -0.1, 1.62 - i * 0.42, 0], i % 2 ? palette.green : '#a5805a'); plaque(g, [1.05, 0.29], [i % 2 ? 0.1 : -0.1, 1.62 - i * 0.42, 0.092], c => { c.fillStyle = i % 2 ? '#345a46' : '#a5805a'; c.fillRect(0, 0, 512, 512); c.fillStyle = '#fff6df'; c.font = 'bold 115px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 256, 263); }); });
    torus(g, 0.31, 0.065, [0.64, 0.43, 0.37], palette.gold); const handle = box(g, [0.13, 0.55, 0.13], [0.91, 0.08, 0.37], palette.red); handle.rotation.z = 0.65;
  } else if (id === 'secret-santa') {
    ball(g, [0.58, 0.62, 0.43], [0, 0.69, 0], palette.red);
    for (const side of [-1, 1]) ball(g, [0.22, 0.14, 0.33], [side * 0.3, 0.15, 0.15], palette.dark);
    ball(g, [0.4, 0.41, 0.37], [0, 1.45, 0.05], '#efc7a6');
    ball(g, [0.4, 0.3, 0.19], [0, 1.21, 0.33], palette.snow);
    for (const side of [-1, 1]) { ball(g, [0.035, 0.045, 0.03], [side * 0.14, 1.5, 0.39], palette.dark); ball(g, [0.13, 0.09, 0.04], [side * 0.24, 1.35, 0.38], '#df9b89'); }
    ball(g, [0.09, 0.08, 0.08], [0, 1.38, 0.46], '#efb99c');
    cylinder(g, 0.4, 0.42, 0.14, [0, 1.76, 0.05], palette.snow);
    mesh(g, new THREE.ConeGeometry(0.39, 0.66, 24), palette.red, [0, 2.06, 0.05]); ball(g, [0.13, 0.13, 0.13], [0, 2.4, 0.05], palette.snow);
    const envelope = box(g, [0.76, 0.47, 0.1], [0.2, 0.73, 0.48], palette.ivory); envelope.rotation.z = -0.2;
    ball(g, [0.085, 0.085, 0.03], [0.2, 0.73, 0.55], palette.red);
  } else if (id === 'anonymous-wishlist') {
    cylinder(g, 0.26, 0.33, 0.18, [0, 0.09, 0], palette.green);
    cylinder(g, 0.13, 0.16, 0.75, [0, 0.49, 0], palette.green);
    box(g, [1.05, 1.06, 0.73], [0, 1.27, 0], palette.red, 0.16);
    ball(g, [0.59, 0.13, 0.44], [0, 1.85, 0], palette.snow);
    box(g, [0.62, 0.12, 0.04], [0, 1.49, 0.38], '#542b2a', 0.02);
    box(g, [0.49, 0.33, 0.04], [0, 1.08, 0.39], palette.ivory, 0.02);
    line(g, [new THREE.Vector3(-0.23, 1.21, 0.42), new THREE.Vector3(0, 1.03, 0.42), new THREE.Vector3(0.23, 1.21, 0.42)], 0.013, palette.gold);
    const letter = box(g, [0.43, 0.3, 0.035], [0.18, 1.62, 0.41], palette.ivory, 0.01); letter.rotation.z = -0.25;
  } else {
    for (const side of [-1, 1]) { const leg = box(g, [0.11, 1.95, 0.12], [side * 0.39, 0.95, 0], palette.wood); leg.rotation.z = side * -0.14; }
    const back = box(g, [0.1, 1.55, 0.12], [0, 0.76, -0.4], palette.wood); back.rotation.x = -0.3;
    box(g, [1.25, 1.45, 0.14], [0, 1.32, 0.06], '#a5835b');
    plaque(g, [1.08, 1.28], [0, 1.32, 0.14], c => { c.fillStyle = '#fff5df'; c.fillRect(0, 0, 512, 512); c.strokeStyle = '#ac6356'; c.lineWidth = 13; c.lineJoin = 'round'; c.strokeRect(128, 230, 260, 185); c.strokeRect(112, 206, 290, 50); c.beginPath(); c.moveTo(256, 208); c.lineTo(256, 414); c.moveTo(256, 207); c.bezierCurveTo(100, 195, 166, 80, 256, 207); c.bezierCurveTo(410, 195, 340, 80, 256, 207); c.stroke(); c.fillStyle = '#345a46'; c.beginPath(); c.arc(86, 96, 13, 0, 7); c.fill(); });
    box(g, [1.42, 0.12, 0.3], [0, 0.64, 0.15], palette.wood);
    ball(g, [0.38, 0.07, 0.24], [0.65, 0.13, 0.4], palette.ivory);
    ['#a83336', '#345a46', '#d8b16b'].forEach((c, i) => ball(g, [0.065, 0.025, 0.065], [0.44 + i * 0.19, 0.2, 0.43], c));
  }
  return g;
}

export function createGlobeScene() {
  // Materials are scoped to this scene; cleanup may run twice under React StrictMode.
  materials.clear();
  const root = new THREE.Group(); const village = new THREE.Group(); root.add(village);
  const snow = cylinder(village, 4.63, 4.66, 0.28, [0, 0, 0], palette.snow);
  snow.receiveShadow = true;
  pine(village, 0, -0.05, 1, true);
  cottage(village, 2.45, 0.65, 0.36); cottage(village, -2.45, 0.65, -0.36);
  pine(village, -1.65, -1.6, 0.46); pine(village, 1.3, -1.9, 0.43);
  for (const [x, z] of [[-1.3, 2.25], [1.35, 2.3], [1.6, -2.1], [-1.7, -2.05]]) lantern(village, x, z);
  for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; const r = 4.0 + Math.sin(i * 12.9) * 0.12; ball(village, [0.11, 0.055, 0.16], [Math.sin(a) * r, 0.155, Math.cos(a) * r], '#e3ded2'); }
  gift(village, [-0.8, 0.16, 1.2], 0.42); gift(village, [0.7, 0.16, 1.1], 0.35, palette.ivory, palette.red);
  const stations = new Map<GameModeId, THREE.Group>(); const rings = new Map<GameModeId, THREE.Mesh>();
  for (const mode of gameModes) {
    const g = station(mode.id); g.position.set(3.25 * Math.sin(mode.angle), 0.16, 3.25 * Math.cos(mode.angle)); g.rotation.y = mode.angle;
    g.name = mode.id; g.traverse(o => { o.userData.modeId = mode.id; }); village.add(g); stations.set(mode.id, g);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.77, 0.83, 64), new THREE.MeshBasicMaterial({ color: '#e0b35b', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(g.position.x, 0.17, g.position.z); ring.visible = false; village.add(ring); rings.set(mode.id, ring);
  }
  // Batch opaque pieces per material and station. Real triangle picking and mode identity survive.
  const retiredGeometries = new Set<THREE.BufferGeometry>();
  function batch(group: THREE.Group, centralOnly = false) {
    root.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert();
    const batches = new Map<THREE.Material, THREE.Mesh[]>();
    group.traverse(o => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material) || o.material.transparent || (centralOnly && o.userData.modeId)) return;
      const parts = batches.get(o.material) || []; parts.push(o); batches.set(o.material, parts);
    });
    for (const [mat, parts] of batches) {
      if (parts.length < 2) continue;
      const pieces = parts.map(part => { const cloned = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone(); cloned.applyMatrix4(inverse.clone().multiply(part.matrixWorld)); return cloned; });
      const merged = mergeGeometries(pieces, false); pieces.forEach(g => g.dispose());
      if (!merged) continue;
      const combined = new THREE.Mesh(merged, mat); combined.castShadow = true; combined.receiveShadow = true;
      if (!centralOnly) combined.userData.modeId = group.name;
      group.add(combined); parts.forEach(part => { retiredGeometries.add(part.geometry); part.removeFromParent(); });
    }
  }
  stations.forEach(g => batch(g)); batch(village, true);
  const pickables: THREE.Object3D[] = [];
  village.traverse(o => { if (o instanceof THREE.Mesh && ![...rings.values()].includes(o)) pickables.push(o); });
  cylinder(root, 4.66, 4.98, 0.85, [0, -0.53, 0], palette.red);
  cylinder(root, 4.96, 4.96, 0.14, [0, -0.99, 0], '#772b30');
  cylinder(root, 4.66, 4.7, 0.12, [0, -0.06, 0], palette.gold, 0.65);
  torus(root, 4.73, 0.045, [0, -0.95, 0], palette.gold, true);
  ribbon(root, [0, -0.37, 4.85], 1.3);
  const glassMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    vertexShader: `varying vec3 vWorldPosition; varying vec3 vWorldNormal;
      void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorldPosition = world.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * world; }`,
    fragmentShader: `varying vec3 vWorldPosition; varying vec3 vWorldNormal;
      void main() { vec3 n = normalize(vWorldNormal); vec3 v = normalize(cameraPosition - vWorldPosition);
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        float reflection = pow(max(dot(n, normalize(vec3(-0.65, 0.5, 0.58))), 0.0), 65.0);
        vec3 tint = mix(vec3(0.57, 0.71, 0.8), vec3(1.0), reflection);
        gl_FragColor = vec4(tint, 0.008 + fresnel * 0.3 + reflection * 0.32);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const glass = new THREE.Mesh(new THREE.SphereGeometry(5.35, 80, 48, 0, Math.PI * 2, 0, Math.acos(-2.65 / 5.35)), glassMaterial);
  glass.position.y = 2.65; glass.renderOrder = 3; root.add(glass);
  // Curved highlights are on the physical spherical surface; depth remains enabled.
  for (const side of [-1, 1]) {
    const points = Array.from({ length: 44 }, (_, i) => { const t = 0.25 + i / 43 * 1.45; const az = side * 1.0; return new THREE.Vector3(Math.sin(t) * Math.sin(az) * 5.37, 2.65 + Math.cos(t) * 5.37, Math.sin(t) * Math.cos(az) * 5.37); });
    const highlight = line(root, points, side === -1 ? 0.045 : 0.025, '#ffffff');
    highlight.material = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: side === -1 ? 0.5 : 0.3, depthWrite: false }); highlight.renderOrder = 4;
  }
  const snowCount = window.innerWidth < 600 ? 110 : 210;
  const positions = new Float32Array(snowCount * 3); const speeds = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    let x, y, z; do { x = (Math.random() - 0.5) * 9.9; y = 0.4 + Math.random() * 7.1; z = (Math.random() - 0.5) * 9.9; } while (x * x + (y - 2.65) ** 2 + z * z > 25);
    positions.set([x, y, z], i * 3); speeds[i] = 0.13 + Math.random() * 0.2;
  }
  const snowGeometry = new THREE.BufferGeometry(); snowGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const flake = texture(c => { const gradient = c.createRadialGradient(256, 256, 0, 256, 256, 250); gradient.addColorStop(0, '#ffffffff'); gradient.addColorStop(0.35, '#ffffffdd'); gradient.addColorStop(1, '#ffffff00'); c.fillStyle = gradient; c.fillRect(0, 0, 512, 512); });
  const flakes = new THREE.Points(snowGeometry, new THREE.PointsMaterial({ color: '#ffffff', size: 0.07, transparent: true, opacity: 0.8, map: flake, depthWrite: false, sizeAttenuation: true })); root.add(flakes);
  function animateSnow(dt: number, time: number, velocity: number) {
    for (let i = 0; i < snowCount; i++) {
      const j = i * 3; positions[j + 1] -= dt * speeds[i];
      positions[j] += Math.sin(time * 0.4 + i) * dt * 0.035 + velocity * dt * positions[j + 2] * 0.05;
      positions[j + 2] -= velocity * dt * positions[j] * 0.05;
      const x = positions[j], y = positions[j + 1], z = positions[j + 2];
      if (y < 0.3 || x * x + (y - 2.65) ** 2 + z * z > 25.2) { const a = i * 2.399; const r = 1.8 + Math.sin(i * 9) * 1.5; positions[j] = Math.sin(a) * r; positions[j + 2] = Math.cos(a) * r; positions[j + 1] = 2.65 + Math.sqrt(24 - r * r); }
    }
    snowGeometry.attributes.position.needsUpdate = true;
  }
  function dispose() {
    const geometries = new Set<THREE.BufferGeometry>(); const mats = new Set<THREE.Material>(); const maps = new Set<THREE.Texture>();
    root.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { geometries.add(o.geometry); for (const m of Array.isArray(o.material) ? o.material : [o.material]) { mats.add(m); if ('map' in m && m.map instanceof THREE.Texture) maps.add(m.map); } } });
    geometries.forEach(g => g.dispose()); retiredGeometries.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); maps.forEach(t => t.dispose()); materials.clear();
  }
  return { root, village, stations, pickables, rings, flakes, animateSnow, dispose };
}
