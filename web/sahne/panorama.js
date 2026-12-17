// Direk kamerasinin 360 derece goruntusu: direk/geometri.py ile ayni esdikdortgen izdusum.
// Sutun = kuzeyden saat yonunde aci, satir = +8 dereceden -60 dereceye egim. Tespit programi
// piksel -> bina haritasini bu izdusumle kurulumda cikarir; kare ona birebir oturmazsa her bina "degisti" gorunur.
import * as THREE from "three";
import { DIREKLER, DIREK_YUKSEKLIK, GONDERIM_BASLIGI, reddedildi } from "./sahne.js";

const GENISLIK = 2048, YUKSEKLIK = 512;
const UST_DERECE = 8, ALT_DERECE = -60;
const MENZIL_M = 250;  // geometri.py Direk.menzil_m
// Her turda tek direk cizilir; 9 direkle her direk ~2,3 sn'de bir kare gonderir.
const TUR_MS = 250;

const golgeleyici = {
  uniforms: { kup: { value: null }, ust: { value: THREE.MathUtils.degToRad(UST_DERECE) },
              alt: { value: THREE.MathUtils.degToRad(ALT_DERECE) } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform samplerCube kup; uniform float ust; uniform float alt; varying vec2 vUv;
    void main() {
      float yon = vUv.x * 6.283185307179586;
      // vUv.y = 1 ust satir; satir arttikca egim asagi iner.
      float egim = ust + (1.0 - vUv.y) * (alt - ust);
      vec3 d = vec3(sin(yon) * cos(egim), sin(egim), -cos(yon) * cos(egim));
      gl_FragColor = textureCube(kup, d);
      #include <colorspace_fragment>
    }`,
};

export function kur(ortak) {
  const { renderer, sahne } = ortak;
  // 2048 piksel genislik 360 derece: yuz basina 90 derece icin 512 yeterdi, kenar yumusasin diye iki kati.
  const kupHedef = new THREE.WebGLCubeRenderTarget(1024);
  const kupKamera = new THREE.CubeCamera(0.5, 2000, kupHedef);

  const malzeme = new THREE.ShaderMaterial({ ...golgeleyici, uniforms: THREE.UniformsUtils.clone(golgeleyici.uniforms) });
  malzeme.uniforms.kup.value = kupHedef.texture;
  const duzSahne = new THREE.Scene();
  duzSahne.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), malzeme));
  const duzKamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // Normal kare sRGB'ye cevrilir (fotograf gibi); etiket karesi donusumsuz kalmali ki renk = sira olsun.
  const hedefRenk = new THREE.WebGLRenderTarget(GENISLIK, YUKSEKLIK);
  hedefRenk.texture.colorSpace = THREE.SRGBColorSpace;
  const hedefEtiket = new THREE.WebGLRenderTarget(GENISLIK, YUKSEKLIK);
  const piksel = new Uint8Array(GENISLIK * YUKSEKLIK * 4);
  const tuval = Object.assign(document.createElement("canvas"), { width: GENISLIK, height: YUKSEKLIK });
  const baglam = tuval.getContext("2d");

  function ciz(direk, hedef = hedefRenk) {
    kupKamera.position.set(direk.x, DIREK_YUKSEKLIK, direk.z);
    // Gunes golgesi kameradan bagimsiz; ana cizimdeki golge haritasi kullanilir, 6 yuz icin yeniden cizilmez.
    renderer.shadowMap.autoUpdate = false;
    kupKamera.update(renderer, sahne);
    renderer.shadowMap.autoUpdate = true;
    const onceki = renderer.getRenderTarget();
    renderer.setRenderTarget(hedef);
    renderer.render(duzSahne, duzKamera);
    renderer.readRenderTargetPixels(hedef, 0, 0, GENISLIK, YUKSEKLIK, piksel);
    renderer.setRenderTarget(onceki);
    // WebGL alt satirdan baslar; goruntu ust satirdan baslamali.
    const resim = baglam.createImageData(GENISLIK, YUKSEKLIK);
    const satir = GENISLIK * 4;
    for (let y = 0; y < YUKSEKLIK; y++) resim.data.set(piksel.subarray((YUKSEKLIK - 1 - y) * satir, (YUKSEKLIK - y) * satir), y * satir);
    baglam.putImageData(resim, 0, 0);
  }

  // Direk kendi direğini ve kamera kutusunu gormemeli; obur direkler gercekte de gorunur.
  async function gonder(direk) {
    const kendi = sahne.getObjectByName("direk:" + direk.ad);
    if (kendi) kendi.visible = false;
    ciz(direk);
    if (kendi) kendi.visible = true;
    const jpeg = tuval.toDataURL("image/jpeg", 0.92).split(",")[1];
    reddedildi(await fetch("/api/sahne/kare/" + direk.ad, {
      method: "POST", headers: GONDERIM_BASLIGI,
      body: JSON.stringify({ jpeg, poz: { lat: direk.lat, lon: direk.lon, yukseklik_m: DIREK_YUKSEKLIK } }),
    }));
  }

  let mesgul = false, sira = 0;
  setInterval(async () => {
    if (mesgul) return;
    mesgul = true;
    const direk = DIREKLER[sira++ % DIREKLER.length];
    try { await gonder(direk); } catch { /* sunucu yoksa bir sonraki turda denenir */ }
    mesgul = false;
  }, TUR_MS);

  // Hizalama olcumu icin: binalar sira numarasiyla boyanir, geri kalan her sey gizlenir.
  // Renk = sira + 1 (R + 256 G); zemin ve gok 0.
  ortak.panoramaEtiket = (ad = "direk5") => {
    const direk = DIREKLER.find((d) => d.ad === ad);
    const ids = [];
    const eskiMalzeme = new Map();
    const gorunur = new Map();
    sahne.traverse((n) => gorunur.set(n, n.visible));
    for (const n of sahne.children) n.visible = false;
    for (const [id, { grup, bina }] of ortak.binaNesne) {
      if (Math.hypot(bina.merkez.x - direk.x, bina.merkez.z - direk.z) > MENZIL_M) continue;
      ids.push(id);
      const renk = new THREE.Color().setRGB((ids.length % 256) / 255, Math.floor(ids.length / 256) / 255, 0,
                                             THREE.LinearSRGBColorSpace);
      const m = new THREE.MeshBasicMaterial({ color: renk, fog: false });
      grup.visible = true;
      grup.traverse((n) => { n.visible = true; if (n.isMesh) { eskiMalzeme.set(n, n.material); n.material = m; } });
    }
    const eskiArka = sahne.background, eskiSis = sahne.fog;
    sahne.background = new THREE.Color(0, 0, 0);
    sahne.fog = null;
    ciz(direk, hedefEtiket);
    sahne.background = eskiArka;
    sahne.fog = eskiSis;
    for (const [n, m] of eskiMalzeme) n.material = m;
    for (const [n, v] of gorunur) n.visible = v;
    const resim = baglam.getImageData(0, 0, GENISLIK, YUKSEKLIK).data;
    const etiket = new Int32Array(GENISLIK * YUKSEKLIK);
    for (let i = 0; i < etiket.length; i++) etiket[i] = resim[i * 4] + 256 * resim[i * 4 + 1] - 1;
    return { ids, genislik: GENISLIK, yukseklik: YUKSEKLIK, etiket: Array.from(etiket) };
  };
}
