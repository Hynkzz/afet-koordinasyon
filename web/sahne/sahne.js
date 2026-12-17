// Ortak sahne: renderer, isik, zemin, kamera ve sunucu durumu. Diger moduller kur(ortak) ile buna eklenir.
// Koordinat: x = dogu, y = yukari, z = guney (metre, direk dibi orijin). Kuzey -z yonundedir.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DUNYA_YARICAP_M = 6371000;
// direk/__main__.py varsayilanlari ile ayni olmali: panorama hizalamasi buna dayanir.
export const DIREK = { lat: 39.8216, lon: 34.8075, yukseklik: 25.0 };
export const MENZIL_M = 400;

export function yerel(lon, lat) {
  const x = THREE.MathUtils.degToRad(lon - DIREK.lon) * DUNYA_YARICAP_M * Math.cos(THREE.MathUtils.degToRad(DIREK.lat));
  const kuzey = THREE.MathUtils.degToRad(lat - DIREK.lat) * DUNYA_YARICAP_M;
  return { x, z: -kuzey };
}

export function enlemBoylam(x, z) {
  const lat = DIREK.lat + THREE.MathUtils.radToDeg(-z / DUNYA_YARICAP_M);
  const lon = DIREK.lon + THREE.MathUtils.radToDeg(x / (DUNYA_YARICAP_M * Math.cos(THREE.MathUtils.degToRad(DIREK.lat))));
  return { lat, lon };
}

export async function olustur(tuval) {
  const renderer = new THREE.WebGLRenderer({ canvas: tuval, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const sahne = new THREE.Scene();
  sahne.background = new THREE.Color(0xb9c6d2);
  sahne.fog = new THREE.Fog(0xb9c6d2, 300, 900);
  sahne.add(new THREE.HemisphereLight(0xdde6f0, 0x6b6355, 1.1));
  const gunes = new THREE.DirectionalLight(0xfff2e0, 2.4);
  gunes.position.set(150, 250, 80);
  gunes.castShadow = true;
  Object.assign(gunes.shadow.camera, { left: -MENZIL_M, right: MENZIL_M, top: MENZIL_M, bottom: -MENZIL_M, far: 800 });
  gunes.shadow.mapSize.set(4096, 4096);
  sahne.add(gunes);

  const kamera = new THREE.PerspectiveCamera(55, 1, 0.5, 3000);
  kamera.position.set(-180, 160, 220);
  const kontrol = new OrbitControls(kamera, tuval);
  kontrol.target.set(0, 0, 0);
  kontrol.maxPolarAngle = Math.PI * 0.48;

  const yanit = await fetch("/api/binalar");
  const tumu = (await yanit.json()).features;
  // Menzil disi binalar cizilmez; merkez noktasi menzilde olan bina alinir.
  const binalar = [];
  for (const f of tumu) {
    const halka = f.geometry.coordinates[0].map(([lon, lat]) => yerel(lon, lat));
    const mx = halka.reduce((t, p) => t + p.x, 0) / halka.length;
    const mz = halka.reduce((t, p) => t + p.z, 0) / halka.length;
    if (Math.hypot(mx, mz) > MENZIL_M) continue;
    binalar.push({ id: f.properties.id, halka, yukseklik: f.properties.yukseklik_m, kat: f.properties.kat, merkez: { x: mx, z: mz } });
  }

  const ortak = {
    THREE, renderer, sahne, kamera, kontrol, gunes, binalar,
    yikik: new Set(),
    sarsinti: 0,       // 0..1; yikim modulu ayarlar, kameralar ve direk okur
    herKare: [],       // (dt, zaman) => void
    olay: new EventTarget(),
  };

  function boyutla() {
    renderer.setSize(tuval.clientWidth, tuval.clientHeight, false);
    kamera.aspect = tuval.clientWidth / tuval.clientHeight;
    kamera.updateProjectionMatrix();
  }
  addEventListener("resize", boyutla);
  boyutla();

  // Hangi binanin yikildigina sunucudaki senaryo karar verir; sahne yalnizca canlandirir.
  async function yoklaSunucu() {
    try {
      const { yikik } = await (await fetch("/api/sim/binalar")).json();
      const simdi = new Set(yikik);
      const yeni = [...simdi].filter((id) => !ortak.yikik.has(id));
      const geri = [...ortak.yikik].filter((id) => !simdi.has(id));
      ortak.yikik = simdi;
      if (yeni.length) ortak.olay.dispatchEvent(new CustomEvent("yikildi", { detail: yeni }));
      if (geri.length) ortak.olay.dispatchEvent(new CustomEvent("onarildi", { detail: geri }));
    } catch { /* sunucu yeniden baslarken bir tur atlanir */ }
  }
  setInterval(yoklaSunucu, 500);

  const saat = new THREE.Timer();
  renderer.setAnimationLoop(() => {
    saat.update();
    const dt = Math.min(saat.getDelta(), 0.1);
    const t = saat.getElapsed();
    for (const f of ortak.herKare) f(dt, t);
    kontrol.update();
    renderer.render(sahne, kamera);
  });
  return ortak;
}
