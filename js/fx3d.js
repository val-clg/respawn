// Three.js layers: the like / hype bursts over the app, and the small 3D logo in the sidebar.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ACCENT = 0x9146ff, LIKE = 0xff4d5e, HYPE = 0xffb020;
const lights = s => {
  s.add(new THREE.AmbientLight(0xffffff, 0.6));
  const k = new THREE.DirectionalLight(0xfff1dc, 2.2); k.position.set(-2, 3, 5); s.add(k);
  const r = new THREE.DirectionalLight(0x9cc2ff, 1.4); r.position.set(3, -1, -2); s.add(r);
};

/* ---- bursts ---- */
(function () {
  const canvas = document.getElementById("fx");
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); } catch (e) { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); lights(scene);
  const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
  // the canvas lives inside the phone frame: size it to itself, not to the window
  function resize() { const r = canvas.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); cam.right = r.width; cam.bottom = -r.height; cam.updateProjectionMatrix(); }
  resize(); addEventListener("resize", resize);

  const heart = new THREE.Shape();
  heart.moveTo(5, 5); heart.bezierCurveTo(5, 5, 4, 0, 0, 0); heart.bezierCurveTo(-6, 0, -6, 7, -6, 7); heart.bezierCurveTo(-6, 11, -3, 15.4, 5, 19);
  heart.bezierCurveTo(12, 15.4, 16, 11, 16, 7); heart.bezierCurveTo(16, 7, 16, 0, 10, 0); heart.bezierCurveTo(7, 0, 5, 5, 5, 5);
  const heartGeo = new THREE.ExtrudeGeometry(heart, { depth: 5, bevelEnabled: true, bevelThickness: 2, bevelSize: 1.5, bevelSegments: 4 });
  heartGeo.center(); heartGeo.rotateZ(Math.PI); heartGeo.scale(1 / 22, 1 / 22, 1 / 22);

  const bolt = new THREE.Shape();
  [[13, 2], [4, 14], [11, 14], [10, 22], [19, 10], [12, 10], [13, 2]].forEach(([x, y], i) => i ? bolt.lineTo(x, -y) : bolt.moveTo(x, -y));
  const boltGeo = new THREE.ExtrudeGeometry(bolt, { depth: 4, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 0.8, bevelSegments: 3 });
  boltGeo.center(); boltGeo.scale(1 / 20, 1 / 20, 1 / 20);

  const mat = (c, e = 0.15) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, emissive: c, emissiveIntensity: e });
  const cube = new RoundedBoxGeometry(0.8, 0.8, 0.8, 2, 0.18), octa = new THREE.OctahedronGeometry(0.55);
  const SETS = {
    like: [[heartGeo, mat(LIKE)], [heartGeo, mat(LIKE)], [heartGeo, mat(LIKE)], [cube, mat(ACCENT, .2)], [octa, mat(0xf1eff6, 0)]],
    hype: [[boltGeo, mat(HYPE, .3)], [boltGeo, mat(HYPE, .3)], [boltGeo, mat(HYPE, .3)], [cube, mat(ACCENT, .25)], [octa, mat(HYPE, .2)]],
  };
  let parts = [], running = false, last = 0;
  function burst(x, y, kind = "like") {
    if (reduce) return;
    const r = canvas.getBoundingClientRect(); x -= r.left; y -= r.top;
    const set = SETS[kind] || SETS.like, n = kind === "hype" ? 34 : 24;
    for (let i = 0; i < n; i++) {
      const [geo, m] = set[i % set.length], mesh = new THREE.Mesh(geo, m);
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * (kind === "hype" ? 1.8 : 1.3), sp = (kind === "hype" ? 360 : 280) + Math.random() * 420;
      parts.push({ m: mesh, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rx: Math.random() * 6, ry: Math.random() * 6,
        sx: (Math.random() - 0.5) * 14, sy: (Math.random() - 0.5) * 14, size: (i % set.length < 3 ? 28 : 14) + Math.random() * 12, age: 0, life: 0.9 + Math.random() * 0.6 });
      scene.add(mesh);
    }
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); }
  }
  function tick(now) {
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    parts = parts.filter(p => {
      p.age += dt; if (p.age >= p.life) { scene.remove(p.m); return false; }
      p.vy += 980 * dt; p.vx *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.rx += p.sx * dt; p.ry += p.sy * dt;
      const u = p.age / p.life, s = p.size * Math.min(1, p.age / 0.08) * (u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1);
      p.m.position.set(p.x, -p.y, 0); p.m.rotation.set(p.rx, p.ry, 0); p.m.scale.setScalar(Math.max(0.001, s));
      return true;
    });
    renderer.render(scene, cam);
    if (parts.length) requestAnimationFrame(tick); else running = false;
  }
  window.fx3d = { burst };
})();

/* ---- 3D logo that follows the pointer ---- */
(function () {
  const canvas = document.getElementById("logo3d");
  if (!canvas || !canvas.offsetParent) return;
  let r;
  try { r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); } catch (e) { return; }
  r.setPixelRatio(1); r.setSize(132, 132, false); r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); lights(scene);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(0, 0, 6.4);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new RoundedBoxGeometry(2.2, 2.2, 0.6, 6, 0.42), new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.38 })));
  const tri = new THREE.Shape(); tri.moveTo(-0.36, -0.48); tri.lineTo(0.52, 0); tri.lineTo(-0.36, 0.48); tri.closePath();
  const play = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3 }), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }));
  play.position.set(0.06, 0, 0.26); g.add(play); scene.add(g);
  let tx = 0.35, ty = -0.2, spin = 0, raf = 0;
  const draw = () => {
    g.rotation.y += (tx + spin - g.rotation.y) * 0.1; g.rotation.x += (ty - g.rotation.x) * 0.1;
    r.render(scene, cam);
    raf = (Math.abs(tx + spin - g.rotation.y) > 0.001 || Math.abs(ty - g.rotation.x) > 0.001) ? requestAnimationFrame(draw) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  if (!reduce) addEventListener("pointermove", e => {
    const b = canvas.getBoundingClientRect();
    tx = Math.max(-1.1, Math.min(1.1, (e.clientX - b.left - b.width / 2) / 300));
    ty = Math.max(-0.8, Math.min(0.8, (e.clientY - b.top - b.height / 2) / 300));
    kick();
  });
  document.getElementById("logo").addEventListener("click", () => { if (!reduce) { spin += Math.PI * 2; kick(); } });
  if (!reduce) setTimeout(() => { spin += Math.PI * 2; kick(); }, 600);
  draw();
})();
