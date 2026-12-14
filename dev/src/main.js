// Edinburgh Old Town — a walkable web build of w1379/Edinburgh-Through-the-Lens
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { N8AOPass } from 'n8ao';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
const ui = {
  loading: $('loading'), bar: $('bar'), status: $('status'), start: $('start'),
  pause: $('pause'), caption: $('caption'), capTitle: $('capTitle'), capStory: $('capStory'),
  toast: $('toast'), hud: $('hud'), mode: $('mode'), compass: $('compass'), pad: $('pad'),
};

// ---------- Renderer & scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
const QUALITY = { low: 0.75, mid: 1.0, high: Math.min(window.devicePixelRatio, 1.6) };
let quality = localStorage.getItem('edi-quality') || 'mid';
renderer.setPixelRatio(QUALITY[quality] || 1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color(0xaeb4b8);
scene.fog = new THREE.FogExp2(FOG, 0.0009);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.25, 3000);
camera.rotation.order = 'YXZ';

const hemi = new THREE.HemisphereLight(0xd6dde3, 0x3a342e, 0.12);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2e4, 0.55);
sun.position.set(-120, 260, 90);
scene.add(sun);

const beauty = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: false });
beauty.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
beauty.depthTexture.format = THREE.DepthFormat;
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
const ao = new N8AOPass(scene, camera, innerWidth, innerHeight);
ao.configuration.autoRenderBeauty = false;   // we hand it the antialiased frame instead
ao.configuration.aoRadius = 2.2;
ao.configuration.distanceFalloff = 1.0;
ao.configuration.intensity = 3.0;
ao.configuration.aoSamples = 16;
ao.configuration.denoiseSamples = 8;
ao.configuration.denoiseRadius = 12;
ao.configuration.halfRes = true;
ao.configuration.depthAwareUpsampling = true;
ao.configuration.gammaCorrection = false;
ao.beautyRenderTarget = beauty;
composer.addPass(ao);
composer.addPass(new OutputPass());
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  const pr = renderer.getPixelRatio();
  beauty.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr));
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
  ao.setSize(innerWidth * pr, innerHeight * pr);
  ao.beautyRenderTarget = beauty;
}
addEventListener('resize', resize);
resize();

// ---------- Triplanar stone/sett/slate detail from the Poly Haven scans
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function loadTex(url, srgb) {
  if (!texCache.has(url)) {
    const t = texLoader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    texCache.set(url, t);
  }
  return texCache.get(url);
}

const TP_VERT_HEAD = 'varying vec3 vTpWorld;\nvarying vec3 vTpNormal;\n';
const TP_VERT = `
  vec4 tpPos = vec4(transformed, 1.0);
  vec3 tpN = objectNormal;
  #ifdef USE_INSTANCING
    tpPos = instanceMatrix * tpPos; tpN = mat3(instanceMatrix) * tpN;
  #endif
  vTpWorld = (modelMatrix * tpPos).xyz;
  vTpNormal = normalize(mat3(modelMatrix) * tpN);
`;
const TP_FRAG_HEAD = `
varying vec3 vTpWorld; varying vec3 vTpNormal;
uniform sampler2D tpDiff; uniform sampler2D tpNor; uniform vec3 tpMean; uniform float tpScale; uniform float tpNorStrength;
vec3 tpWeights(vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z + 1e-5); }
`;
const FAR_COLOR = `
  float tpDist = length(vViewPosition);
  float tpFar = smoothstep(30.0, 140.0, tpDist);
  #if defined( USE_COLOR_ALPHA )
    diffuseColor *= vec4(mix(vColor.rgb, vec3(0.93), tpFar), vColor.a);
  #elif defined( USE_COLOR )
    diffuseColor.rgb *= mix(vColor.rgb, vec3(0.93), tpFar);
  #endif
`;
const TP_FRAG_COLOR = `
  vec3 tpNw = normalize(vTpNormal);
  vec3 tpW = tpWeights(tpNw);
  vec3 tpP = vTpWorld / tpScale;
  vec3 tpC = texture2D(tpDiff, tpP.zy).rgb * tpW.x + texture2D(tpDiff, tpP.xz).rgb * tpW.y + texture2D(tpDiff, tpP.xy).rgb * tpW.z;
  diffuseColor.rgb *= mix(clamp(tpC / tpMean, 0.0, 2.6), vec3(1.0), 0.6 * tpFar);
`;
const TP_FRAG_ROUGH = `
  roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.6), smoothstep(40.0, 180.0, tpDist));
`;
const TP_FRAG_NORMAL = `
  #ifdef TP_NORMAL
  {
    vec3 n = tpNw;
    vec3 tx = texture2D(tpNor, tpP.zy).xyz * 2.0 - 1.0;
    vec3 ty = texture2D(tpNor, tpP.xz).xyz * 2.0 - 1.0;
    vec3 tz = texture2D(tpNor, tpP.xy).xyz * 2.0 - 1.0;
    tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
    ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
    tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
    vec3 wn = normalize(tx.zyx * tpW.x + ty.xzy * tpW.y + tz.xyz * tpW.z);
    wn = normalize(mix(n, wn, tpNorStrength * (1.0 - smoothstep(18.0, 80.0, tpDist))));
    vec3 vn = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    normal = faceDirection * vn;
  }
  #endif
`;

function patchMaterial(mat, info, scale) {
  const tex = !!info, hasNor = tex && !!info.n;
  const uniforms = tex ? {
    tpDiff: { value: loadTex(info.d, true) },
    tpNor: { value: hasNor ? loadTex(info.n, false) : null },
    tpMean: { value: new THREE.Vector3(...info.mean.map((v) => Math.max(v, 0.02))) },
    tpScale: { value: Math.max(0.25, scale || 2) },
    tpNorStrength: { value: 0.85 },
  } : {};
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let fs = shader.fragmentShader.replace('#include <color_fragment>', FAR_COLOR);
    if (tex) {
      shader.vertexShader = TP_VERT_HEAD + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + TP_VERT);
      fs = (hasNor ? '#define TP_NORMAL\n' : '') + TP_FRAG_HEAD + fs
        .replace(FAR_COLOR, FAR_COLOR + TP_FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + TP_FRAG_ROUGH)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + TP_FRAG_NORMAL);
    }
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => (tex ? 'tp' + (hasNor ? 'n' : '') : 'far');
  mat.needsUpdate = true;
}

// ---------- Loading
const LITE = new URLSearchParams(location.search).has('lite');
const manifest = await (await fetch(LITE ? 'assets/manifest.json' : 'assets-hd/manifest.json')).json();
const textures = await (await fetch(manifest.textures || 'tex/textures.json')).json();
const spots = await (await fetch('spots.json')).json();

const gltf = new GLTFLoader();
gltf.setMeshoptDecoder(MeshoptDecoder);
const progress = new Map();
const totalBytes = manifest.chunks.reduce((s, c) => s + c.bytes, 0) + manifest.collision.bytes;
function report() {
  const got = [...progress.values()].reduce((a, b) => a + b, 0);
  const pct = Math.min(100, (got / totalBytes) * 100);
  ui.bar.style.width = pct.toFixed(1) + '%';
  ui.status.textContent = `正在搭建老城… ${(got / 1e6).toFixed(0)} / ${(totalBytes / 1e6).toFixed(0)} MB`;
}
function load(url, bytes) {
  return new Promise((res, rej) => gltf.load(url, (g) => { progress.set(url, bytes); report(); res(g); },
    (e) => { progress.set(url, Math.min(e.loaded, bytes)); report(); }, rej));
}

const city = new THREE.Group();
scene.add(city);
let matCount = 0;
const groundMats = [];
function dress(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.matrixAutoUpdate = false; o.updateMatrix();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.userData._dressed) continue;
      m.userData._dressed = true; matCount++;
      const key = m.userData.tex;
      patchMaterial(m, key && textures[key] ? textures[key] : null, m.userData.texScale);
      if (m.emissiveIntensity > 0 && m.emissive && m.emissive.getHex() !== 0) m.emissiveIntensity *= 1.4;
      if (m.transparent) m.depthWrite = false;
      const n = m.name || '';
      if (/Roadpaint|Doubleyellow|Linestone|lettering/.test(n)) {
        // road paint sits millimetres above the asphalt: pull it forward in depth so it never sinks
        m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
      }
      if (/Water|puddle|Puddle/.test(n) && m.metalness > 0.5) {
        // rain water: a dark dielectric mirror, not a chrome sheet
        m.metalness = 0; m.roughness = 0.03; m.color.setRGB(0.015, 0.016, 0.018); m.envMapIntensity = 1.1;
      } else if (/After rain|Wet street|Sett|Tar|Flags|Kerb|Pav|Road/i.test(n)) {
        // wet ground: darker albedo, glossier, its own (dimmer) sky reflection
        m.color.multiplyScalar(0.6); m.roughness = Math.min(m.roughness, 0.3); m.envMapIntensity = 0.45;
        groundMats.push(m);
      }
    }
  });
}

let collider = null;
function buildCollider(g) {
  const geos = [];
  g.scene.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const base = o.geometry;
    const pos = base.attributes.position;
    const plain = new THREE.BufferGeometry();
    // Quantised (KHR_mesh_quantization) positions: expand to float.
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { arr[i * 3] = pos.getX(i); arr[i * 3 + 1] = pos.getY(i); arr[i * 3 + 2] = pos.getZ(i); }
    plain.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    if (base.index) plain.setIndex(base.index.clone());
    const push = (mat) => { const c = plain.clone(); c.applyMatrix4(mat); geos.push(c); };
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); push(new THREE.Matrix4().multiplyMatrices(o.matrixWorld, m)); }
    } else push(o.matrixWorld);
  });
  const merged = mergeGeometries(geos.map((x) => (x.index ? x : x.setIndex([...Array(x.attributes.position.count).keys()]))), false);
  merged.boundsTree = new MeshBVH(merged, { maxLeafSize: 12, maxDepth: 64 });
  collider = new THREE.Mesh(merged);
  collider.visible = false;
  collider.updateMatrixWorld();
}

ui.status.textContent = '正在加载天空…';
const skyReady = new Promise((res) => new HDRLoader().load('sky.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = 0.9;
  scene.background = hdr;
  scene.backgroundIntensity = 0.95;
  res();
}));

const colliderPromise = load(manifest.collision.file, manifest.collision.bytes).then(buildCollider);
const chunkPromises = manifest.chunks.map((c) => load(c.file, c.bytes).then((g) => { dress(g.scene); city.add(g.scene); }));
await Promise.all([colliderPromise, skyReady, ...chunkPromises]);
for (const m of groundMats) { m.envMap = scene.environment; m.needsUpdate = true; }
ui.status.textContent = '编译着色器…';
await renderer.compileAsync(scene, camera);
ui.loading.classList.add('ready');
ui.status.textContent = '准备好了';

// ---------- Player
const player = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0,
  onGround: false, fly: false, radius: 0.32, eye: 1.62, fov: 62,
};
const seg = new THREE.Line3(new THREE.Vector3(0, -0.32, 0), new THREE.Vector3(0, -(player.eye - player.radius), 0));
let spotIndex = 0;
function teleport(i, announce = true) {
  spotIndex = (i + spots.length) % spots.length;
  const s = spots[spotIndex];
  player.pos.set(...s.p);
  const d = new THREE.Vector3(...s.q).sub(player.pos);
  player.yaw = Math.atan2(-d.x, -d.z);
  player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  player.vel.set(0, 0, 0);
  if (!s.fly && collider) unblock(d.clone().normalize());
  setFly(!!s.fly, false);
  if (announce) showCaption(s);
}
// A few original camera gates sit just behind a thin parapet that the photo looked past.
// If a wall closes the view within 4 m and open space follows it, step through to the open side.
const rc = new THREE.Raycaster();
function unblock(dir) {
  // ray against what is actually drawn, so the view (not just the collider) is clear
  city.updateMatrixWorld(true);
  const cast = (from, far) => { rc.set(from, dir); rc.far = far; return rc.intersectObject(city, true)[0]; };
  let hit = cast(player.pos, 4);
  if (!hit) return;
  let at = hit.point.clone(), travelled = hit.distance;
  for (let k = 0; k < 4; k++) {
    const next = cast(at.clone().addScaledVector(dir, 0.02), 8);
    if (!next || next.distance > 6) { player.pos.copy(at).addScaledVector(dir, 0.7); return; }
    at = next.point.clone(); travelled += next.distance;
    if (travelled > 5) return;
  }
}
let captionTimer = 0;
function showCaption(s) {
  ui.capTitle.textContent = `${s.id} · ${s.cn}　${s.title}`;
  ui.capStory.textContent = s.story;
  ui.caption.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => ui.caption.classList.remove('show'), 6500);
}
let toastTimer = 0;
function toast(msg) {
  ui.toast.textContent = msg; ui.toast.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2200);
}
function setFly(on, say = true) {
  player.fly = on; player.vel.set(0, 0, 0);
  ui.mode.textContent = on ? '飞行模式' : '步行';
  if (say) toast(on ? '✈️ 飞行模式：可以穿墙、上屋顶' : '🚶 步行模式');
}
teleport(0, false);

const tBox = new THREE.Box3(), tSeg = new THREE.Line3(), tv1 = new THREE.Vector3(), tv2 = new THREE.Vector3();
function collide(dt) {
  tSeg.copy(seg); tSeg.start.add(player.pos); tSeg.end.add(player.pos);
  tBox.makeEmpty(); tBox.expandByPoint(tSeg.start); tBox.expandByPoint(tSeg.end);
  tBox.min.addScalar(-player.radius); tBox.max.addScalar(-player.radius * -1);
  collider.geometry.boundsTree.shapecast({
    intersectsBounds: (box) => box.intersectsBox(tBox),
    intersectsTriangle: (tri) => {
      const d = tri.closestPointToSegment(tSeg, tv1, tv2);
      if (d < player.radius) {
        const depth = player.radius - d;
        const dir = tv2.sub(tv1).normalize();
        tSeg.start.addScaledVector(dir, depth); tSeg.end.addScaledVector(dir, depth);
      }
    },
  });
  const newPos = tv1.copy(tSeg.start).sub(seg.start);
  const delta = tv2.subVectors(newPos, player.pos);
  player.onGround = delta.y > Math.abs(dt * player.vel.y * 0.25);
  const off = Math.max(0, delta.length() - 1e-5);
  delta.normalize().multiplyScalar(off);
  player.pos.add(delta);
  if (!player.onGround) { delta.normalize(); player.vel.addScaledVector(delta, -delta.dot(player.vel)); }
  else player.vel.set(0, 0, 0);
}

// ---------- Input: keyboard + mouse + Xbox (standard gamepad mapping)
const keys = new Set();
let locked = false, started = false, paused = false, hudOn = true;
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!started) return;
  if (e.code === 'KeyF') setFly(!player.fly);
  if (e.code === 'KeyE' || e.code === 'BracketRight') teleport(spotIndex + 1);
  if (e.code === 'KeyQ' || e.code === 'BracketLeft') teleport(spotIndex - 1);
  if (e.code === 'KeyH') toggleHud();
  if (e.code === 'KeyM') toggleMusic();
  if (e.code === 'KeyR') teleport(spotIndex);
  if (e.code === 'Digit1') setQuality('low');
  if (e.code === 'Digit2') setQuality('mid');
  if (e.code === 'Digit3') setQuality('high');
});
addEventListener('keyup', (e) => keys.delete(e.code));
function setQuality(q) {
  quality = q; localStorage.setItem('edi-quality', q);
  renderer.setPixelRatio(QUALITY[q]); resize();
  toast({ low: '画质：流畅', mid: '画质：标准', high: '画质：高清' }[q]);
}
function toggleHud() { hudOn = !hudOn; ui.hud.style.opacity = hudOn ? 1 : 0; toast(hudOn ? '显示界面' : '拍照模式：界面已隐藏'); }
renderer.domElement.addEventListener('click', () => { if (started && !locked) renderer.domElement.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (started && !locked && !padActive) setPaused(true);
  if (locked) setPaused(false);
});
addEventListener('mousemove', (e) => {
  if (!locked) return;
  const k = 0.0022 * (camera.fov / 62);
  player.yaw -= e.movementX * k; player.pitch -= e.movementY * k;
});
addEventListener('wheel', (e) => { if (started) player.fov = THREE.MathUtils.clamp(player.fov + e.deltaY * 0.03, 20, 80); });

const music = new Audio('audio/flowers-of-edinburgh.mp3');
music.loop = true; music.volume = 0.45;
let musicOn = localStorage.getItem('edi-music') !== 'off';
function toggleMusic() {
  musicOn = !musicOn; localStorage.setItem('edi-music', musicOn ? 'on' : 'off');
  if (musicOn) music.play().catch(() => {}); else music.pause();
  toast(musicOn ? '🎵 配乐：The Flowers of Edinburgh' : '🔇 配乐已关闭');
}
function setPaused(p) { paused = p; ui.pause.classList.toggle('show', p); }
function begin() {
  if (started) return;
  started = true; ui.loading.classList.add('gone'); ui.hud.classList.add('show');
  showCaption(spots[0]);
  if (musicOn && !TEST) music.play().catch(() => {});
  if (!padActive) renderer.domElement.requestPointerLock();
}
ui.start.addEventListener('click', begin);
ui.pause.addEventListener('click', () => { renderer.domElement.requestPointerLock(); setPaused(false); });

let padActive = false;
let sprintLatch = false;  // L3 click starts a sprint that lasts until the left stick is let go
const prevButtons = [];
addEventListener('gamepadconnected', (e) => {
  padActive = true; ui.pad.classList.add('on');
  toast('🎮 手柄已连接：' + e.gamepad.id.replace(/\(.*?\)/g, '').trim().slice(0, 40));
});
addEventListener('gamepaddisconnected', () => { padActive = false; ui.pad.classList.remove('on'); toast('手柄已断开'); });
const dz = (x, y, d = 0.16) => {
  const m = Math.hypot(x, y);
  if (m < d) return [0, 0];
  const s = Math.min(1, (m - d) / (1 - d)) / m;
  return [x * s, y * s];
};
function readPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = [...pads].find((p) => p && p.connected);
  if (!gp) return null;
  padActive = true;
  const b = gp.buttons.map((x) => x.value);
  const prev = prevButtons.slice();
  b.forEach((v, i) => (prevButtons[i] = v));
  const pressed = (i) => (b[i] > 0.5) && !(prev[i] > 0.5);
  return { move: dz(gp.axes[0] || 0, gp.axes[1] || 0), look: dz(gp.axes[2] || 0, gp.axes[3] || 0), b, pressed };
}

// ---------- Loop
const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), wish = new THREE.Vector3();
let bob = 0;
const compassDirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
// +Y (blender) = 165.35° true; in glTF -Z = blender +Y.
const NORTH_OFFSET = THREE.MathUtils.degToRad(165.35);
function update(dt) {
  const pad = readPad();
  let mx = 0, mz = 0, sprint = false, up = 0, zoom = 0;
  if (pad) {
    if (!started && (pad.pressed(0) || pad.pressed(9))) begin();
    if (started) {
      if (pad.pressed(9)) setPaused(!paused);
      if (!paused) {
        if (pad.pressed(3)) setFly(!player.fly);
        if (pad.pressed(5) || pad.pressed(15)) teleport(spotIndex + 1);
        if (pad.pressed(4) || pad.pressed(14)) teleport(spotIndex - 1);
        if (pad.pressed(8) || pad.pressed(2)) toggleHud();
        if (pad.pressed(11)) player.pitch = 0;
        if (!player.fly && pad.pressed(1)) toggleMusic();
        if (pad.pressed(12)) setQuality(quality === 'low' ? 'mid' : 'high');
        if (pad.pressed(13)) setQuality(quality === 'high' ? 'mid' : 'low');
      }
      mx += pad.move[0]; mz += pad.move[1];
      const [lx, ly] = pad.look;
      const k = 2.6 * (camera.fov / 62) * dt;
      player.yaw -= lx * Math.abs(lx) * k * 1.15;
      player.pitch -= ly * Math.abs(ly) * k * 0.8;
      if (pad.pressed(10)) sprintLatch = true;
      if (pad.move[0] === 0 && pad.move[1] === 0) sprintLatch = false;
      sprint = sprintLatch;
      zoom = pad.b[6] || 0;
      if (player.fly) up += (pad.b[0] || 0) - (pad.b[1] || 0);
      else if (pad.pressed(0) && player.onGround) player.vel.y = 4.2;
    }
  }
  if (started && !paused) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) sprint = true;
    if (player.fly) { if (keys.has('Space')) up += 1; if (keys.has('KeyC') || keys.has('ControlLeft')) up -= 1; }
    else if (keys.has('Space') && player.onGround) player.vel.y = 4.2;
    if (keys.has('KeyZ')) zoom = 1;
  }
  player.pitch = THREE.MathUtils.clamp(player.pitch, -1.45, 1.45);

  if (started && !paused && collider) {
    const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
    fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    if (player.fly) {
      const speed = sprint ? 28 : 7;
      const look = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
      wish.copy(look).multiplyScalar(-mz).addScaledVector(right, mx).multiplyScalar(speed);
      wish.y += up * speed * 0.7;
      player.vel.lerp(wish, 1 - Math.exp(-dt * 6));
      player.pos.addScaledVector(player.vel, dt);
    } else {
      const speed = sprint ? 6.3 : 2.4;
      wish.copy(fwd).multiplyScalar(-mz).addScaledVector(right, mx).multiplyScalar(speed);
      const steps = 4, h = dt / steps;
      for (let i = 0; i < steps; i++) {
        if (!player.onGround) player.vel.y -= 9.81 * h; else if (player.vel.y > 0) { /* jumping */ }
        player.pos.addScaledVector(wish, h);
        player.pos.y += player.vel.y * h;
        player.pos.x += player.vel.x * h; player.pos.z += player.vel.z * h;
        const jumping = player.vel.y > 0;
        collide(h);
        if (jumping && player.vel.y === 0 && !player.onGround) player.vel.y = 0;
      }
      if (player.pos.y < -30) { teleport(spotIndex); toast('掉出地图了，已送回景点'); }
      bob += (Math.hypot(mx, mz) > 0.05 && player.onGround) ? dt * (sprint ? 12.5 : 9) : 0;
    }
  }

  const targetFov = player.fov * (1 - 0.6 * zoom);
  camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 10));
  camera.updateProjectionMatrix();
  camera.position.copy(player.pos);
  if (!player.fly) camera.position.y += Math.sin(bob) * 0.025;
  camera.rotation.set(player.pitch, player.yaw, 0);

  // compass: heading in true degrees
  const heading = (THREE.MathUtils.radToDeg(-player.yaw + NORTH_OFFSET) % 360 + 360) % 360;
  ui.compass.textContent = `${compassDirs[Math.round(heading / 45) % 8]} ${heading.toFixed(0)}°`;

}
function draw() {
  renderer.setRenderTarget(beauty);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  ao.beautyRenderTarget = beauty;
  composer.render();
}
function frame() {
  update(Math.min(clock.getDelta(), 1 / 20));
  draw();
  requestAnimationFrame(frame);
}
if (!TEST) frame();
window.__edi = { keys, THREE, sun, hemi, step: (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) update(dt); }, draw, ao, scene, camera, player, teleport, spots, renderer, setFly, get matCount() { return matCount; }, begin };
