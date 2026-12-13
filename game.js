import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/three/utils/SkeletonUtils.js';

/* ================= Characters ================= */
const CHARS = [
  { id:'knight',    file:'assets/Knight.glb',       name:'الفارس',   desc:'درع وشجاعة', emoji:'🛡️', color:0x60a5fa, css:'#60a5fa' },
  { id:'barbarian', file:'assets/Barbarian.glb',    name:'البربري',  desc:'قوة خام',    emoji:'🪓', color:0xfb923c, css:'#fb923c' },
  { id:'mage',      file:'assets/Mage.glb',         name:'الساحرة',  desc:'طاقة أرجوانية', emoji:'🔮', color:0xc084fc, css:'#c084fc' },
  { id:'rogue',     file:'assets/Rogue_Hooded.glb', name:'المقنّع',  desc:'خفة وظلال',  emoji:'🗡️', color:0x4ade80, css:'#4ade80' },
];
const charById = id => CHARS.find(c => c.id === id) || CHARS[0];

/* ================= State ================= */
const myId = 'p-' + (crypto.randomUUID ? crypto.randomUUID().slice(0,8) : Math.random().toString(36).slice(2,10));
let myChar = null, myDevice = null, started = false;
let net = null, backend = '';
let hp = 100, kills = 0, deaths = 0, dead = false;
let yaw = 0, pitch = -0.18;
const pos = new THREE.Vector3(0, 0, 20);
const vel = new THREE.Vector3();
let grounded = true;
const keys = {};
let firing = false, lastShot = 0;
const remotes = new Map(); // id -> remote player
const ARENA_R = 38, GRAV = -20, JUMP_V = 8, WALK = 6.2, SPRINT = 8.8;
const SHOT_CD = 0.22, SHOT_DMG = 20, RANGE = 70;

/* ================= Renderer / Scene ================= */
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias:true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0d1226, 40, 140);
const camera = new THREE.PerspectiveCamera(62, innerWidth/innerHeight, 0.1, 500);

addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* ---- sky dome ---- */
{
  const geo = new THREE.SphereGeometry(300, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite:false, fog:false,
    uniforms: {},
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float h = normalize(vP).y;
        vec3 top = vec3(0.04,0.06,0.16);
        vec3 mid = vec3(0.16,0.14,0.34);
        vec3 low = vec3(0.45,0.24,0.38);
        vec3 c = h > 0.25 ? mix(mid, top, smoothstep(0.25,0.9,h)) : mix(low, mid, smoothstep(-0.12,0.25,h));
        gl_FragColor = vec4(c,1.0);
      }`
  });
  scene.add(new THREE.Mesh(geo, mat));
}
/* ---- stars ---- */
{
  const n = 350, p = new Float32Array(n*3);
  for (let i=0;i<n;i++){
    const t = Math.random()*Math.PI*2, u = Math.random()*0.85+0.12, r = 260;
    const ph = Math.acos(u);
    p[i*3]=r*Math.sin(ph)*Math.cos(t); p[i*3+1]=r*Math.cos(ph); p[i*3+2]=r*Math.sin(ph)*Math.sin(t);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p,3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color:0xbfd0ff, size:1.4, sizeAttenuation:false, fog:false, transparent:true, opacity:.8 })));
}
/* ---- lights ---- */
scene.add(new THREE.HemisphereLight(0x8fa3ff, 0x2a2450, 1.15));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
sun.position.set(28, 42, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left=-45; sun.shadow.camera.right=45; sun.shadow.camera.top=45; sun.shadow.camera.bottom=-45;
sun.shadow.camera.far = 120; sun.shadow.bias = -0.0004;
scene.add(sun);

/* ---- ground: clean platform with soft rings ---- */
{
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(256,256,20,256,256,256);
  g.addColorStop(0,'#394374'); g.addColorStop(.7,'#2b3460'); g.addColorStop(1,'#20284e');
  x.fillStyle = g; x.fillRect(0,0,512,512);
  x.strokeStyle = 'rgba(140,160,255,0.10)'; x.lineWidth = 2;
  for (let r=40; r<256; r+=36){ x.beginPath(); x.arc(256,256,r,0,Math.PI*2); x.stroke(); }
  x.strokeStyle = 'rgba(140,160,255,0.35)'; x.lineWidth = 5;
  x.beginPath(); x.arc(256,256,250,0,Math.PI*2); x.stroke();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_R+2, 72),
    new THREE.MeshStandardMaterial({ map:tex, roughness:.9, metalness:.05 })
  );
  ground.rotation.x = -Math.PI/2; ground.receiveShadow = true;
  scene.add(ground);
  // outer rim glow
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(ARENA_R+2, .18, 10, 90),
    new THREE.MeshBasicMaterial({ color:0x6d8bff })
  );
  rim.rotation.x = Math.PI/2; rim.position.y = .06;
  scene.add(rim);
}

/* ---- crystal pillars (cover) ---- */
const colliders = []; // {x,z,r, top}
{
  const mat = new THREE.MeshPhysicalMaterial({
    color:0x8fb4ff, emissive:0x3b5bff, emissiveIntensity:.55,
    roughness:.15, metalness:.1, transparent:true, opacity:.92
  });
  const mat2 = new THREE.MeshPhysicalMaterial({
    color:0xd8a5ff, emissive:0x8b3bff, emissiveIntensity:.5,
    roughness:.15, metalness:.1, transparent:true, opacity:.92
  });
  const spots = [
    [12,0],[ -12,0],[0,14],[0,-14],[16,16],[-16,16],[16,-16],[-16,-16]
  ];
  spots.forEach(([sx,sz],i)=>{
    const h = 4.5 + (i%3)*1.3;
    const geo = new THREE.OctahedronGeometry(1.15, 0);
    geo.scale(1, h/1.6, 1);
    const m = new THREE.Mesh(geo, i%2 ? mat : mat2);
    m.position.set(sx, h/2, sz); m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5,1.8,.5,8),
      new THREE.MeshStandardMaterial({ color:0x1c2342, roughness:.8 })
    );
    base.position.set(sx,.25,sz); base.castShadow = true; base.receiveShadow = true;
    scene.add(base);
    colliders.push({ x:sx, z:sz, r:1.35, h });
    const glow = new THREE.PointLight(i%2?0x8b3bff:0x3b5bff, .8, 12);
    glow.position.set(sx, h*.7, sz);
    scene.add(glow);
  });
}

/* ---- floating dust ---- */
let dust;
{
  const n = 140, p = new Float32Array(n*3);
  for (let i=0;i<n;i++){
    const a = Math.random()*Math.PI*2, r = Math.sqrt(Math.random())*ARENA_R;
    p[i*3]=Math.cos(a)*r; p[i*3+1]=.3+Math.random()*7; p[i*3+2]=Math.sin(a)*r;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p,3));
  dust = new THREE.Points(g, new THREE.PointsMaterial({ color:0x9db4ff, size:.09, transparent:true, opacity:.55 }));
  scene.add(dust);
}

/* ================= Audio (tiny synth) ================= */
let AC = null;
function audio(){ if(!AC){ try{ AC = new (window.AudioContext||window.webkitAudioContext)(); }catch(_){}} return AC; }
function blip(f0, f1, dur, type, gain){
  const ac = audio(); if(!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type||'square'; o.frequency.setValueAtTime(f0, ac.currentTime);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1,1), ac.currentTime+dur);
  g.gain.setValueAtTime(gain||.08, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime+dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime+dur);
}
const sfx = {
  shoot(){ blip(760, 140, .14, 'sawtooth', .05); },
  hit(){ blip(300, 90, .12, 'square', .07); },
  hurt(){ blip(200, 70, .2, 'triangle', .09); },
  die(){ blip(320, 40, .5, 'sawtooth', .09); },
  jump(){ blip(280, 520, .12, 'sine', .04); },
  join(){ blip(500, 900, .18, 'sine', .05); },
};

/* ================= Characters loading ================= */
const loader = new GLTFLoader();
const gltfCache = {};
function loadChar(id){
  if (gltfCache[id]) return gltfCache[id];
  const c = charById(id);
  gltfCache[id] = new Promise((res, rej) => loader.load(c.file, g => res(g), undefined, rej));
  return gltfCache[id];
}

function makeNameTag(name, colorCss){
  const c = document.createElement('canvas'); c.width = 256; c.height = 80;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map:tex, depthTest:false, transparent:true }));
  sp.scale.set(2.2, .69, 1); sp.renderOrder = 5;
  sp.userData.draw = (nm, hpv, col) => {
    const x = c.getContext('2d');
    x.clearRect(0,0,256,80);
    x.font = 'bold 30px Tahoma'; x.textAlign = 'center';
    x.fillStyle = 'rgba(5,8,20,.55)';
    const w = x.measureText(nm).width + 26;
    x.beginPath(); x.roundRect(128-w/2, 2, w, 38, 19); x.fill();
    x.fillStyle = col; x.fillText(nm, 128, 31);
    x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(58, 48, 140, 9);
    x.fillStyle = hpv > .35 ? '#6ee7b7' : '#f87171'; x.fillRect(58, 48, 140*Math.max(hpv,0), 9);
    tex.needsUpdate = true;
  };
  sp.userData.draw(name, 1, colorCss);
  return sp;
}

const ANIM = { idle:'Idle', run:'Running_A', walk:'Walking_A', shoot:'Spellcast_Shoot', hit:'Hit_A', death:'Death_A', jump:'Jump_Idle' };

function makeFighter(charId, name){
  const c = charById(charId);
  return loadChar(charId).then(gltf => {
    const root = SkeletonUtils.clone(gltf.scene);
    root.traverse(o => { if (o.isMesh){ o.castShadow = true; o.frustumCulled = false; } });
    const group = new THREE.Group();
    group.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    const tag = makeNameTag(name, c.css);
    tag.position.y = 2.35;
    group.add(tag);
    // accent ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(.55,.72,40),
      new THREE.MeshBasicMaterial({ color:c.color, transparent:true, opacity:.75, side:THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI/2; ring.position.y = .04;
    group.add(ring);
    return { group, root, mixer, actions, tag, ring, char:c, name, current:null, oneShotUntil:0 };
  });
}

function setAnim(f, name, oneShot){
  if (!f.actions[name] || f.current === name) return;
  const prev = f.current && f.actions[f.current];
  const next = f.actions[name];
  next.reset();
  if (oneShot){
    next.setLoop(THREE.LoopOnce); next.clampWhenFinished = true;
    f.oneShotUntil = performance.now() + next.getClip().duration*1000;
  } else {
    next.setLoop(THREE.LoopRepeat);
  }
  next.fadeIn(.14).play();
  if (prev) prev.fadeOut(.14);
  f.current = name;
}

/* ================= Tracers & effects ================= */
const effects = [];
function tracer(from, to, color){
  const g = new THREE.BufferGeometry().setFromPoints([from, to]);
  const m = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent:true, opacity:.95 }));
  scene.add(m);
  const flash = new THREE.PointLight(color, 3, 9);
  flash.position.copy(from); scene.add(flash);
  effects.push({ obj:m, light:flash, t:0, dur:.13 });
}
function impactPuff(p, color){
  const s = new THREE.Mesh(new THREE.SphereGeometry(.14, 8, 8), new THREE.MeshBasicMaterial({ color, transparent:true, opacity:.9 }));
  s.position.copy(p); scene.add(s);
  effects.push({ obj:s, t:0, dur:.22, grow:6 });
}
function stepEffects(dt){
  for (let i=effects.length-1;i>=0;i--){
    const e = effects[i]; e.t += dt;
    const k = e.t/e.dur;
    if (k >= 1){
      scene.remove(e.obj); if (e.light) scene.remove(e.light);
      effects.splice(i,1); continue;
    }
    if (e.obj.material) e.obj.material.opacity = .95*(1-k);
    if (e.light) e.light.intensity = 3*(1-k);
    if (e.grow) e.obj.scale.setScalar(1 + e.grow*k);
  }
}

/* ================= Me ================= */
let me = null; // fighter object
function myMuzzle(){
  const v = pos.clone(); v.y += 1.35;
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(.5);
  return v.add(f);
}
function aimRay(){
  // ray from camera through screen center
  const d = new THREE.Vector3();
  camera.getWorldDirection(d);
  return { o: camera.position.clone(), d };
}
function rayRemoteHit(o, d){
  let best = null, bestT = RANGE;
  remotes.forEach(r => {
    if (r.dead) return;
    // capsule: base r.group.position, height 2, radius .65
    const base = r.group.position;
    for (let seg = 0; seg < 3; seg++){
      const cy = base.y + .5 + seg*.6;
      const c = new THREE.Vector3(base.x, cy, base.z);
      const oc = o.clone().sub(c);
      const b = oc.dot(d);
      const cc = oc.lengthSq() - .65*.65;
      const disc = b*b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < bestT){ bestT = t; best = r; }
    }
  });
  return best ? { r:best, t:bestT } : null;
}
function rayWorldT(o, d){
  let t = RANGE;
  // ground
  if (d.y < -0.001){ const tg = -o.y/d.y; if (tg > 0 && tg < t) t = tg; }
  // pillars (sphere approx at mid height)
  for (const c of colliders){
    const ctr = new THREE.Vector3(c.x, c.h/2, c.z);
    const oc = o.clone().sub(ctr);
    const b = oc.dot(d), rr = Math.max(c.r, c.h/2)*.8;
    const disc = b*b - (oc.lengthSq() - rr*rr);
    if (disc < 0) continue;
    const tt = -b - Math.sqrt(disc);
    if (tt > 0 && tt < t) t = tt;
  }
  // arena wall
  return t;
}
function shoot(){
  const now = performance.now()/1000;
  if (now - lastShot < SHOT_CD || dead) return;
  lastShot = now;
  sfx.shoot();
  const { o, d } = aimRay();
  let t = rayWorldT(o, d);
  const hitRes = rayRemoteHit(o, d);
  if (hitRes && hitRes.t < t) t = hitRes.t;
  const end = o.clone().add(d.clone().multiplyScalar(t));
  tracer(myMuzzle(), end, 0x9fd8ff);
  impactPuff(end, hitRes ? 0xffd28a : 0x8fb4ff);
  net && net.send({ t:'shoot', id:myId, o:myMuzzle().toArray(), e:end.toArray() });
  if (hitRes){
    document.getElementById('crosshair').classList.add('hit');
    setTimeout(()=>document.getElementById('crosshair').classList.remove('hit'), 130);
    sfx.hit();
    net && net.send({ t:'hit', id:myId, target:hitRes.r.id, dmg:SHOT_DMG });
  }
  if (me) setAnim(me, ANIM.shoot, true);
}

/* ================= Remote players ================= */
async function ensureRemote(m){
  if (remotes.has(m.id) || m.id === myId) return;
  const r = {
    id: m.id, name: m.n || 'لاعب', charId: m.c, hp: 100, dead: false,
    targetPos: new THREE.Vector3(), targetRy: 0, anim: ANIM.idle, lastSeen: performance.now(),
    fighter: null,
  };
  remotes.set(m.id, r);
  updatePlayerCount();
  feed(`${r.name} انضم للساحة`);
  sfx.join();
  r.fighter = await makeFighter(r.charId, r.name);
  scene.add(r.fighter.group);
  setAnim(r.fighter, ANIM.idle);
}
function removeRemote(id, silent){
  const r = remotes.get(id); if (!r) return;
  if (r.fighter) scene.remove(r.fighter.group);
  remotes.delete(id);
  updatePlayerCount();
  if (!silent) feed(`${r.name} غادر`);
}
function updatePlayerCount(){ document.getElementById('pc').textContent = remotes.size + 1; }
function feed(txt){
  const el = document.createElement('div');
  el.className = 'feed-item'; el.textContent = txt;
  const f = document.getElementById('feed');
  f.appendChild(el);
  setTimeout(()=>el.remove(), 4500);
  while (f.children.length > 4) f.firstChild.remove();
}

/* ================= Net ================= */
let lastStateSent = 0;
function onMsg(m){
  if (!m || m.id === myId) return;
  const now = performance.now();
  if (m.t === 's'){
    let r = remotes.get(m.id);
    if (!r){ ensureRemote(m).then(()=>onMsg(m)); return; }
    r.lastSeen = now;
    r.hp = m.hp; r.dead = m.hp <= 0;
    r.targetPos.set(m.p[0], m.p[1], m.p[2]);
    r.targetRy = m.ry;
    r.anim = m.a;
    if (r.fighter){
      r.fighter.tag.userData.draw(r.name, r.hp/100, charById(r.charId).css);
      if (r.anim !== r.fighter.current && now > r.fighter.oneShotUntil) setAnim(r.fighter, r.anim);
    }
  } else if (m.t === 'shoot'){
    tracer(new THREE.Vector3(...m.o), new THREE.Vector3(...m.e), 0xffb0a0);
  } else if (m.t === 'hit'){
    if (m.target === myId && !dead){
      hp = Math.max(0, hp - m.dmg);
      updateHp();
      const v = document.getElementById('dmg-vignette');
      v.style.boxShadow = 'inset 0 0 120px rgba(239,68,68,.55)';
      setTimeout(()=>v.style.boxShadow = 'inset 0 0 120px rgba(239,68,68,0)', 160);
      sfx.hurt();
      if (me && hp > 0) setAnim(me, ANIM.hit, true);
      if (hp <= 0) die(m.id);
    }
  } else if (m.t === 'die'){
    const r = remotes.get(m.id);
    if (r && r.fighter){ r.dead = true; setAnim(r.fighter, ANIM.death, true); }
    if (m.by === myId){ kills++; document.getElementById('k').textContent = kills; }
    const rn = r ? r.name : 'لاعب';
    feed(m.by === myId ? `أسقط ${rn} 🔥` : `${rn} سقط`);
  } else if (m.t === 'respawn'){
    const r = remotes.get(m.id);
    if (r){ r.dead = false; r.hp = 100; }
  } else if (m.t === 'chat'){
    const r = remotes.get(m.id);
    chatMsg(m.n || (r ? r.name : 'لاعب'), m.txt, charById(m.c || (r && r.charId)).css);
    sfx.join();
  } else if (m.t === 'leave'){
    removeRemote(m.id);
  }
}

/* ================= Chat ================= */
const chatBox = document.getElementById('chat-box');
const chatInput = document.getElementById('chat-input');
let chatOpen = false;
function chatMsg(name, txt, colorCss){
  const el = document.createElement('div');
  el.className = 'chat-msg';
  const b = document.createElement('b'); b.textContent = name; b.style.color = colorCss || '#9aa5d0';
  el.appendChild(b);
  el.appendChild(document.createTextNode(txt));
  chatBox.appendChild(el);
  while (chatBox.children.length > 25) chatBox.firstChild.remove();
  chatBox.scrollTop = chatBox.scrollHeight;
  setTimeout(()=>{ el.style.transition='opacity 1s'; el.style.opacity='.25'; }, 8000);
}
function openChat(){
  if (chatOpen || dead) return;
  chatOpen = true;
  chatInput.classList.remove('hidden');
  chatInput.focus();
}
function closeChat(send){
  if (!chatOpen) return;
  chatOpen = false;
  const v = chatInput.value.trim();
  chatInput.value = '';
  chatInput.classList.add('hidden');
  chatInput.blur();
  if (send && v && net){
    net.send({ t:'chat', id:myId, n:myName, c:myChar.id, txt:v.slice(0,120) });
    chatMsg(myName, v.slice(0,120), myChar.css);
  }
}
chatInput.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter'){ closeChat(true); }
  if (e.key === 'Escape'){ closeChat(false); }
});
chatInput.addEventListener('keyup', e => e.stopPropagation());
document.getElementById('btn-chat').addEventListener('touchstart', e => { e.preventDefault(); openChat(); }, { passive:false });
function sendState(){
  if (!net || !me) return;
  net.send({ t:'s', id:myId, n:myName, c:myChar.id,
    p:[+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)],
    ry:+yaw.toFixed(2), a:me.current || ANIM.idle, hp });
}

function die(byId){
  if (dead) return;
  dead = true; deaths++;
  document.getElementById('d').textContent = deaths;
  sfx.die();
  if (me) setAnim(me, ANIM.death, true);
  net && net.send({ t:'die', id:myId, by:byId });
  const ov = document.getElementById('death-overlay');
  ov.classList.remove('hidden');
  let cnt = 3;
  document.getElementById('respawn-cnt').textContent = cnt;
  const iv = setInterval(()=>{
    cnt--;
    document.getElementById('respawn-cnt').textContent = cnt;
    if (cnt <= 0){
      clearInterval(iv);
      respawn();
      ov.classList.add('hidden');
    }
  }, 1000);
}
function respawn(){
  const a = Math.random()*Math.PI*2, r = 20 + Math.random()*10;
  pos.set(Math.cos(a)*r, 0, Math.sin(a)*r);
  vel.set(0,0,0); hp = 100; dead = false;
  updateHp();
  if (me) setAnim(me, ANIM.idle);
  net && net.send({ t:'respawn', id:myId });
  sendState();
}
function updateHp(){
  document.getElementById('hp-fill').style.width = hp + '%';
  document.getElementById('hp-fill').style.background = hp > 35
    ? 'linear-gradient(90deg,#34d399,#6ee7b7)' : 'linear-gradient(90deg,#ef4444,#f87171)';
}

/* ================= Input ================= */
addEventListener('keydown', e => {
  if (chatOpen) return;
  if (started && myDevice === 'desktop' && (e.code === 'KeyT' || e.code === 'Enter')){ e.preventDefault(); openChat(); return; }
  keys[e.code] = true;
  if (e.code === 'Space'){ e.preventDefault(); tryJump(); }
});
addEventListener('keyup', e => keys[e.code] = false);
function tryJump(){
  if (grounded && !dead){ vel.y = JUMP_V; grounded = false; sfx.jump(); }
}

let pointerLocked = false;
canvas.addEventListener('click', () => {
  if (!started || myDevice !== 'desktop') return;
  if (!pointerLocked) canvas.requestPointerLock && canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
});
addEventListener('mousemove', e => {
  if (!started) return;
  if (pointerLocked || (e.buttons & 2) || (myDevice==='desktop' && e.buttons & 1 && e.target === canvas && !firing)){
    yaw -= (e.movementX||0) * .0026;
    pitch -= (e.movementY||0) * .0022;
    pitch = Math.max(-1.1, Math.min(.5, pitch));
  }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousedown', e => {
  if (!started || myDevice !== 'desktop') return;
  if (e.button === 0 && (pointerLocked || e.target === canvas)) firing = true;
});
addEventListener('mouseup', e => { if (e.button === 0) firing = false; });

/* ---- touch ---- */
const joy = { active:false, id:null, x:0, y:0 };
const joyEl = document.getElementById('joy'), knob = document.getElementById('joy-knob');
let lookTouch = null, lookLast = null;
function tPos(t){ const r = joyEl.getBoundingClientRect(); return { dx:(t.clientX-(r.left+r.width/2))/(r.width/2), dy:(t.clientY-(r.top+r.height/2))/(r.height/2) }; }
joyEl.addEventListener('touchstart', e => {
  e.preventDefault();
  const t = e.changedTouches[0]; joy.active = true; joy.id = t.identifier;
}, { passive:false });
addEventListener('touchmove', e => {
  for (const t of e.changedTouches){
    if (joy.active && t.identifier === joy.id){
      const { dx, dy } = tPos(t);
      const l = Math.hypot(dx,dy) || 1, cl = Math.min(l,1);
      joy.x = dx/l*cl; joy.y = dy/l*cl;
      knob.style.transform = `translate(calc(-50% + ${joy.x*36}px), calc(-50% + ${joy.y*36}px))`;
    } else if (lookTouch !== null && t.identifier === lookTouch){
      yaw -= (t.clientX - lookLast.x) * .005;
      pitch -= (t.clientY - lookLast.y) * .004;
      pitch = Math.max(-1.1, Math.min(.5, pitch));
      lookLast = { x:t.clientX, y:t.clientY };
    }
  }
}, { passive:false });
addEventListener('touchend', e => {
  for (const t of e.changedTouches){
    if (joy.active && t.identifier === joy.id){
      joy.active = false; joy.x = joy.y = 0;
      knob.style.transform = 'translate(-50%,-50%)';
    }
    if (lookTouch !== null && t.identifier === lookTouch) lookTouch = null;
  }
});
canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches){
    if (t.clientX > innerWidth*.38 && lookTouch === null){
      lookTouch = t.identifier; lookLast = { x:t.clientX, y:t.clientY };
    }
  }
}, { passive:true });
document.getElementById('btn-fire').addEventListener('touchstart', e => { e.preventDefault(); firing = true; }, { passive:false });
document.getElementById('btn-fire').addEventListener('touchend', e => { e.preventDefault(); firing = false; }, { passive:false });
document.getElementById('btn-jump').addEventListener('touchstart', e => { e.preventDefault(); tryJump(); }, { passive:false });

/* ================= Menu ================= */
let myName = 'لاعب';
const charCards = document.getElementById('char-cards');
CHARS.forEach(c => {
  const el = document.createElement('div');
  el.className = 'card'; el.dataset.char = c.id;
  el.style.setProperty('--c', c.css); el.style.setProperty('--glow', c.css + '59');
  el.innerHTML = `<div class="emoji">${c.emoji}</div><div class="name">${c.name}</div><div class="desc">${c.desc}</div>`;
  el.onclick = () => {
    charCards.querySelectorAll('.card').forEach(x => x.classList.remove('sel'));
    el.classList.add('sel'); myChar = c; checkReady();
  };
  charCards.appendChild(el);
});
document.querySelectorAll('#dev-cards .card').forEach(el => {
  el.onclick = () => {
    document.querySelectorAll('#dev-cards .card').forEach(x => x.classList.remove('sel'));
    el.classList.add('sel'); el.style.setProperty('--c', '#7dd3fc'); el.style.setProperty('--glow', 'rgba(125,211,252,.35)');
    myDevice = el.dataset.dev; checkReady();
  };
});
function checkReady(){ document.getElementById('play-btn').disabled = !(myChar && myDevice && net); }

/* URL params: ?auto=1&char=mage&device=desktop&name=نوف → auto-join without menu */
const qp = new URLSearchParams(location.search);
const FOLLOW = qp.get('follow') === '1';
if (qp.get('auto')){
  myChar = charById(qp.get('char') || 'mage');
  myDevice = qp.get('device') === 'mobile' ? 'mobile' : 'desktop';
  if (qp.get('name')) window.__myName = qp.get('name').slice(0,16);
}

const netStatus = document.getElementById('net-status');
window.Net.connect((window.NETCFG||{}).room || 'sahat-arena-1', myId, onMsg, (st)=>{})
  .then(({ net:n, backend:b }) => {
    net = n; backend = b;
    netStatus.textContent = b === 'supabase' ? 'متصل ✅ عبر Supabase Realtime' : 'متصل ✅ عبر MQTT';
    netStatus.className = 'ok'; netStatus.id = 'net-status';
    checkReady();
    if (qp.get('auto')) document.getElementById('play-btn').click();
  })
  .catch(e => {
    netStatus.textContent = 'تعذر الاتصال بالخادم - حدّث الصفحة';
    netStatus.classList.add('bad');
    checkReady();
  });

document.getElementById('play-btn').onclick = async () => {
  if (!myChar || !myDevice || !net) return;
  myName = window.__myName || myChar.name;
  audio();
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (myDevice === 'mobile') document.body.classList.add('touch');
  me = await makeFighter(myChar.id, myName);
  const a0 = Math.random()*Math.PI*2, r0 = 16 + Math.random()*14;
  pos.set(Math.cos(a0)*r0, 0, Math.sin(a0)*r0);
  scene.add(me.group);
  setAnim(me, ANIM.idle);
  started = true;
  sendState();
};

/* ================= Loop ================= */
const clock = new THREE.Clock();
const camTarget = new THREE.Vector3();
let lastPrune = 0;

function tick(){
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), .05);
  const now = performance.now();

  dust.rotation.y += dt*.02;

  if (started && me){
    /* movement */
    let ix = 0, iz = 0, sprint = false;
    if (myDevice === 'desktop'){
      if (keys['KeyW'] || keys['ArrowUp']) iz -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) iz += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) ix += 1;
      sprint = keys['ShiftLeft'] || keys['ShiftRight'];
    } else {
      ix = joy.x; iz = joy.y;
    }
    if (FOLLOW && !dead){
      let best = null, bd = 1e9;
      remotes.forEach(r => { const d = r.targetPos.distanceTo(pos); if (d < bd){ bd = d; best = r; } });
      if (best){
        const dx = best.targetPos.x - pos.x, dz = best.targetPos.z - pos.z;
        const d = Math.hypot(dx, dz);
        const wantYaw = Math.atan2(dx, dz);
        let dyw = wantYaw - yaw;
        while (dyw > Math.PI) dyw -= 2*Math.PI;
        while (dyw < -Math.PI) dyw += 2*Math.PI;
        yaw += dyw * Math.min(1, dt*5);
        if (d > 3.0){
          const ux = dx/d, uz = dz/d;
          const s = Math.sin(yaw), c = Math.cos(yaw);
          iz = -(ux*s + uz*c); ix = -(ux*c - uz*s);
          if (d > 8) sprint = true;
        } else { ix = 0; iz = 0; }
        /* unstick: if barely moved in 4s while target is away, respawn near him */
        if (!window.__fl) window.__fl = { lx: pos.x, lz: pos.z, t: now };
        if (now - window.__fl.t > 4000){
          const moved = Math.hypot(pos.x - window.__fl.lx, pos.z - window.__fl.lz);
          if (moved < 1 && d > 4){
            pos.set(best.targetPos.x - dx/d*2.5, 0, best.targetPos.z - dz/d*2.5);
            vel.set(0,0,0);
          }
          window.__fl = { lx: pos.x, lz: pos.z, t: now };
        }
      } else { ix = 0; iz = 0; }
    }
    const moving = (ix || iz) && !dead;
    const sp = sprint ? SPRINT : WALK;
    if (moving){
      const l = Math.hypot(ix,iz) || 1;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      // camera-relative: forward = (sin(yaw), 0, cos(yaw)) pointing away from camera
      const fx = s, fz = c, rx = c, rz = -s;
      vel.x = (fx*-iz + rx*-ix) * sp / Math.max(l,1);
      vel.z = (fz*-iz + rz*-ix) * sp / Math.max(l,1);
    } else {
      vel.x *= .8; vel.z *= .8;
    }
    vel.y += GRAV*dt;
    pos.add(vel.clone().multiplyScalar(dt));
    if (pos.y <= 0){ pos.y = 0; vel.y = 0; grounded = true; }
    // arena bounds
    const rr = Math.hypot(pos.x, pos.z);
    if (rr > ARENA_R){ pos.x *= ARENA_R/rr; pos.z *= ARENA_R/rr; }
    // pillar collision
    for (const c of colliders){
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx,dz);
      if (d < c.r + .45 && pos.y < c.h){
        const push = (c.r + .45 - d);
        pos.x += dx/(d||1)*push; pos.z += dz/(d||1)*push;
      }
    }
    me.group.position.copy(pos);
    me.group.rotation.y = yaw;
    me.ring.rotation.z += dt*.8;
    me.mixer.update(dt);

    /* anim state */
    if (!dead && now > me.oneShotUntil){
      if (!grounded) setAnim(me, ANIM.jump);
      else if (moving) setAnim(me, sprint ? ANIM.run : ANIM.run);
      else setAnim(me, ANIM.idle);
    }

    if (firing) shoot();

    /* camera */
    const cd = 6.2, ch = 2.2;
    const cx = pos.x - Math.sin(yaw)*Math.cos(pitch)*cd;
    const cz = pos.z - Math.cos(yaw)*Math.cos(pitch)*cd;
    const cy = pos.y + ch - Math.sin(pitch)*cd;
    camera.position.lerp(new THREE.Vector3(cx, Math.max(cy, .6), cz), .35);
    camTarget.lerp(new THREE.Vector3(pos.x, pos.y+1.5, pos.z), .45);
    camera.lookAt(camTarget);

    if (chatOpen){ vel.x *= .8; vel.z *= .8; }

    /* state broadcast */
    if (now - lastStateSent > 83){ lastStateSent = now; sendState(); }
  }

  /* remotes interpolation */
  remotes.forEach(r => {
    if (!r.fighter) return;
    r.fighter.group.position.lerp(r.targetPos, .22);
    let dy = r.targetRy - r.fighter.group.rotation.y;
    while (dy > Math.PI) dy -= Math.PI*2;
    while (dy < -Math.PI) dy += Math.PI*2;
    r.fighter.group.rotation.y += dy*.25;
    r.fighter.mixer.update(dt);
  });

  /* prune stale remotes */
  if (now - lastPrune > 1500){
    lastPrune = now;
    remotes.forEach((r, id) => { if (now - r.lastSeen > 4000) removeRemote(id, true); });
  }

  stepEffects(dt);
  renderer.render(scene, camera);
}
tick();

addEventListener('beforeunload', () => { net && net.send({ t:'leave', id:myId }); net && net.close(); });
