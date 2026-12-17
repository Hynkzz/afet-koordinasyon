// Ortak sahne: renderer, isik, zemin, kamera ve sunucu durumu. Diger moduller kur(ortak) ile buna eklenir.
// Koordinat: x = dogu, y = yukari, z = guney (metre, orta direk dibi orijin). Kuzey -z yonundedir.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DUNYA_YARICAP_M = 6371000;
// Direk yerlesim analizinin (data/direk_yerlesim.geojson) 100 m'lik aday izgarasindan 200 m arali 3x3.
// Gercek 30 direklik yerlesimden sik: menziller ortusur, ayni bina birden fazla direkten gorulur.
// scripts/stant.py --sahne direk programlarini ayni dosyadan baslatir; panorama hizalamasi buna dayanir.
export const DIREKLER = await (await fetch(new URL("./direkler.json", import.meta.url))).json();
export const DIREK_YUKSEKLIK = 25.0;
const MERKEZ = DIREKLER[4];
// Direk menzili 250 m; kenardaki binalar da arka plan olarak gorunsun diye biraz fazlasi cizilir.
export const MENZIL_M = 300;

// Iki sekme ayni sunucuya kare gonderirse direkler iki farkli goruntuyu surekli sarsinti sanip
// hic tespit yapmiyor; sunucu yalnizca son 5 sn icinde kare gonderen sekmeyi kabul eder.
export const GONDERIM_BASLIGI = { "Content-Type": "application/json", "X-Sahne-Oturum": Math.random().toString(36).slice(2) };

const RET_YAZISI = "Sahne başka bir sekmede açık; bu sekme direklere görüntü göndermiyor";
let oncekiBilgi = null;

export function reddedildi(yanit) {
  const bilgi = document.getElementById("bilgi");
  if (yanit.status !== 409) {
    if (oncekiBilgi !== null && yanit.ok) { bilgi.textContent = oncekiBilgi; oncekiBilgi = null; }
    return false;
  }
  if (oncekiBilgi === null) oncekiBilgi = bilgi.textContent;
  bilgi.textContent = RET_YAZISI;
  return true;
}

export function yerel(lon, lat) {
  const x = THREE.MathUtils.degToRad(lon - MERKEZ.lon) * DUNYA_YARICAP_M * Math.cos(THREE.MathUtils.degToRad(MERKEZ.lat));
  const kuzey = THREE.MathUtils.degToRad(lat - MERKEZ.lat) * DUNYA_YARICAP_M;
  return { x, z: -kuzey };
}

export function enlemBoylam(x, z) {
  const lat = MERKEZ.lat + THREE.MathUtils.radToDeg(-z / DUNYA_YARICAP_M);
  const lon = MERKEZ.lon + THREE.MathUtils.radToDeg(x / (DUNYA_YARICAP_M * Math.cos(THREE.MathUtils.degToRad(MERKEZ.lat))));
  return { lat, lon };
}

export async function olustur(tuval) {
  const renderer = new THREE.WebGLRenderer({ canvas: tuval, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const sahne = new THREE.Scene();
  sahne.background = new THREE.Color(0xb9c6d2);
  sahne.fog = new THREE.Fog(0xb9c6d2, 450, 1200);
  sahne.add(new THREE.HemisphereLight(0xdde6f0, 0x6b6355, 1.1));
  const gunes = new THREE.DirectionalLight(0xfff2e0, 2.4);
  gunes.position.set(150, 250, 80);
  gunes.castShadow = true;
  Object.assign(gunes.shadow.camera, { left: -550, right: 550, top: 550, bottom: -550, far: 1000 });
  gunes.shadow.mapSize.set(4096, 4096);
  sahne.add(gunes);

  const kamera = new THREE.PerspectiveCamera(55, 1, 0.5, 3000);
  kamera.position.set(-380, 300, 420);
  const kontrol = new OrbitControls(kamera, tuval);
  kontrol.target.set(0, 0, 0);
  kontrol.maxPolarAngle = Math.PI * 0.48;

  const yanit = await fetch("/api/binalar");
  const tumu = (await yanit.json()).features;
  for (const d of DIREKLER) Object.assign(d, yerel(d.lon, d.lat));
  // Hicbir diregin menzilinde olmayan bina cizilmez; merkez noktasina bakilir.
  const binalar = [];
  for (const f of tumu) {
    const halka = f.geometry.coordinates[0].map(([lon, lat]) => yerel(lon, lat));
    const mx = halka.reduce((t, p) => t + p.x, 0) / halka.length;
    const mz = halka.reduce((t, p) => t + p.z, 0) / halka.length;
    if (!DIREKLER.some((d) => Math.hypot(mx - d.x, mz - d.z) <= MENZIL_M)) continue;
    binalar.push({ id: f.properties.id, halka, yukseklik: f.properties.yukseklik_m, kat: f.properties.kat, merkez: { x: mx, z: mz } });
  }

  const ortak = {
    THREE, renderer, sahne, kamera, kontrol, gunes, binalar,
    yikik: new Set(),
    yanan: new Set(),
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
      const { yikik, yangin = [] } = await (await fetch("/api/sim/binalar")).json();
      const yanan = new Set(yangin);
      const baslayan = [...yanan].filter((id) => !ortak.yanan.has(id));
      const sonen = [...ortak.yanan].filter((id) => !yanan.has(id));
      ortak.yanan = yanan;
      if (baslayan.length) ortak.olay.dispatchEvent(new CustomEvent("yangin", { detail: baslayan }));
      if (sonen.length) ortak.olay.dispatchEvent(new CustomEvent("sondu", { detail: sonen }));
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
