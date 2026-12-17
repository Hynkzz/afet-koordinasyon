import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

const MODEL_YOLLARI = [
  "/sahne/varlik/model/Michelle.glb",
  "/sahne/varlik/model/Soldier.glb",
  "/sahne/varlik/model/Xbot.glb",
];

const HEDEF_BOY_M = 1.7;
const ACIK_ALAN_MESAFE_M = 8;
const TOPLANMA_YARICAP_M = 250;
const TOPLANMA_GRUP_HEDEF = 5;

function tohumUret(deger) {
  const metin = String(deger);
  let h = 2166136261;
  for (let i = 0; i < metin.length; i++) {
    h ^= metin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let durum = h >>> 0;
  return () => {
    durum = (durum + 0x6d2b79f5) >>> 0;
    let t = Math.imul(durum ^ (durum >>> 15), 1 | durum);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poligonIcindeMi(px, pz, halka) {
  let icinde = false;
  for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) {
    const xi = halka[i].x;
    const zi = halka[i].z;
    const xj = halka[j].x;
    const zj = halka[j].z;
    const kesis = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi;
    if (kesis) icinde = !icinde;
  }
  return icinde;
}

function noktaParcaMesafeKare(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const uzunlukKare = dx * dx + dz * dz;
  let t = uzunlukKare > 0 ? ((px - ax) * dx + (pz - az) * dz) / uzunlukKare : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

function binaKutulariniHazirla(binalar) {
  const kutular = [];
  for (const b of binalar) {
    if (!b.halka || b.halka.length < 3) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of b.halka) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    kutular.push({ id: b.id, halka: b.halka, minX, maxX, minZ, maxZ });
  }
  return kutular;
}

function binaMesafeKontrol(px, pz, binaKutulari, minMesafe, haricId = null) {
  const minKare = minMesafe * minMesafe;
  for (const b of binaKutulari) {
    if (haricId !== null && b.id === haricId) continue;
    if (px < b.minX - minMesafe || px > b.maxX + minMesafe || pz < b.minZ - minMesafe || pz > b.maxZ + minMesafe) {
      continue;
    }
    if (poligonIcindeMi(px, pz, b.halka)) return false;
    const halka = b.halka;
    for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) {
      if (noktaParcaMesafeKare(px, pz, halka[j].x, halka[j].z, halka[i].x, halka[i].z) < minKare) {
        return false;
      }
    }
  }
  return true;
}

async function sablonlariYukle() {
  const yukleyici = new GLTFLoader();
  const sonuclar = await Promise.allSettled(MODEL_YOLLARI.map((yol) => yukleyici.loadAsync(yol)));
  const sablonlar = [];
  for (let i = 0; i < sonuclar.length; i++) {
    const sonuc = sonuclar[i];
    if (sonuc.status !== "fulfilled") {
      console.warn("Insan modeli yuklenemedi:", MODEL_YOLLARI[i], sonuc.reason);
      continue;
    }
    const gltf = sonuc.value;
    gltf.scene.updateMatrixWorld(true);
    const kutu = new THREE.Box3().setFromObject(gltf.scene);
    const hamBoy = kutu.max.y - kutu.min.y;
    const olcek = hamBoy > 0.05 && Number.isFinite(hamBoy) ? HEDEF_BOY_M / hamBoy : 1;
    const tabanOfset = Number.isFinite(kutu.min.y) ? -kutu.min.y * olcek : 0;
    const klipler = gltf.animations || [];
    const klip = klipler.find((k) => /idle/i.test(k.name)) || klipler[0] || null;
    sablonlar.push({ sahne: gltf.scene, olcek, tabanOfset, klip });
  }
  return sablonlar;
}

export async function kur(ortak) {
  ortak.insanlar = [];
  const sablonlar = await sablonlariYukle();
  if (!sablonlar.length) {
    console.warn("Hicbir insan modeli yuklenemedi");
    return;
  }

  const binaKutulari = binaKutulariniHazirla(ortak.binalar || []);
  const karistiricilar = [];
  const enkazKayitlari = new Map();

  function kisiOlustur({ x, y, z, yon, yatiyor, rnd }) {
    const sablon = sablonlar[Math.floor(rnd() * sablonlar.length)];
    const klon = SkeletonUtils.clone(sablon.sahne);
    klon.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        // Yatay cevirilen Mixamo karakterlerinin drone kamerasinda erken elenmesini onler.
        c.frustumCulled = false;
      }
    });

    const boyCarpani = 0.96 + rnd() * 0.08;
    const sonOlcek = sablon.olcek * boyCarpani;
    const boy = HEDEF_BOY_M * boyCarpani;

    const olcekGrubu = new THREE.Group();
    olcekGrubu.scale.setScalar(sonOlcek);
    olcekGrubu.position.y = sablon.tabanOfset * boyCarpani;
    olcekGrubu.add(klon);

    const pozGrubu = new THREE.Group();
    pozGrubu.add(olcekGrubu);
    if (yatiyor) {
      // Govde merkezini (x, z) noktasina hizalar ve enkaz yuzeyine gomulmemesi icin hafif kaldirir.
      pozGrubu.rotation.x = -Math.PI / 2;
      pozGrubu.position.set(0, 0.14, boy * 0.5);
    }

    const kisiGrubu = new THREE.Group();
    kisiGrubu.position.set(x, y, z);
    kisiGrubu.rotation.y = yon;
    kisiGrubu.add(pozGrubu);
    ortak.sahne.add(kisiGrubu);

    let karistirici = null;
    if (sablon.klip) {
      karistirici = new THREE.AnimationMixer(klon);
      const eylem = karistirici.clipAction(sablon.klip);
      eylem.play();
      eylem.time = rnd() * sablon.klip.duration;
      eylem.timeScale = yatiyor ? 0.12 : 0.85 + rnd() * 0.3;
      karistiricilar.push(karistirici);
    }

    const kayit = { nesne: kisiGrubu, x, z, yatiyor };
    ortak.insanlar.push(kayit);
    return { kayit, karistirici };
  }

  function toplanmaGruplariniYerlestir() {
    const rnd = tohumUret("toplanma-alanlari-yozgat");
    const merkezler = [];

    function merkezAra(binaMesafe, grupAraligi, denemeSayisi) {
      for (let i = 0; i < denemeSayisi && merkezler.length < TOPLANMA_GRUP_HEDEF; i++) {
        const aci = rnd() * Math.PI * 2;
        const r = 20 + Math.sqrt(rnd()) * (TOPLANMA_YARICAP_M - 24);
        const mx = Math.cos(aci) * r;
        const mz = Math.sin(aci) * r;
        if (Math.hypot(mx - 20, mz) < 12) continue;
        if (merkezler.some((m) => Math.hypot(m.x - mx, m.z - mz) < grupAraligi)) continue;
        if (!binaMesafeKontrol(mx, mz, binaKutulari, binaMesafe)) continue;
        merkezler.push({ x: mx, z: mz });
      }
    }

    merkezAra(ACIK_ALAN_MESAFE_M + 2.5, 45, 500);
    if (merkezler.length < 3) {
      merkezAra(ACIK_ALAN_MESAFE_M, 25, 600);
    }

    for (const m of merkezler) {
      const adet = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < adet; k++) {
        const temelAci = (k / adet) * Math.PI * 2 + rnd() * 0.5;
        let yerlesti = false;
        for (let deneme = 0; deneme < 8 && !yerlesti; deneme++) {
          const aci = temelAci + deneme * 0.6;
          const yaricap = 1.0 + rnd() * 1.8;
          const px = m.x + Math.cos(aci) * yaricap;
          const pz = m.z + Math.sin(aci) * yaricap;
          if (Math.hypot(px, pz) > TOPLANMA_YARICAP_M) continue;
          if (!binaMesafeKontrol(px, pz, binaKutulari, ACIK_ALAN_MESAFE_M)) continue;
          const iceriYon = Math.atan2(m.x - px, m.z - pz) + (rnd() - 0.5) * 0.7;
          kisiOlustur({ x: px, y: 0, z: pz, yon: iceriYon, yatiyor: false, rnd });
          yerlesti = true;
        }
      }
    }
  }

  function enkazBilgisiBul(id) {
    if (ortak.enkaz && ortak.enkaz.has(id)) return ortak.enkaz.get(id);
    const bina = (ortak.binalar || []).find((b) => b.id === id);
    if (!bina) return null;
    return {
      merkez: bina.merkez,
      yaricap: 8,
      yukseklik: Math.max(1.5, (bina.yukseklik || 9) * 0.25),
    };
  }

  function enkazInsanEkle(id) {
    if (enkazKayitlari.has(id)) return;
    const enkaz = enkazBilgisiBul(id);
    if (!enkaz || !enkaz.merkez) return;

    const rnd = tohumUret(id);
    const toplam = 2 + Math.floor(rnd() * 3);
    const yatanSayisi = Math.ceil(toplam / 2);
    const eklenenler = [];

    for (let i = 0; i < toplam; i++) {
      const yatiyor = i < yatanSayisi;
      if (yatiyor) {
        const aci = (i / Math.max(1, yatanSayisi)) * Math.PI * 2 + rnd() * 1.1;
        const r = enkaz.yaricap * (0.15 + rnd() * 0.4);
        const px = enkaz.merkez.x + Math.cos(aci) * r;
        const pz = enkaz.merkez.z + Math.sin(aci) * r;
        eklenenler.push(kisiOlustur({
          x: px,
          y: enkaz.yukseklik,
          z: pz,
          yon: rnd() * Math.PI * 2,
          yatiyor: true,
          rnd,
        }));
      } else {
        let px = enkaz.merkez.x + enkaz.yaricap + 2;
        let pz = enkaz.merkez.z;
        let secilenAci = rnd() * Math.PI * 2;
        for (let deneme = 0; deneme < 12; deneme++) {
          const aci = secilenAci + (deneme * Math.PI * 2) / 12;
          const r = enkaz.yaricap + 1.8 + rnd() * 2.2;
          const ax = enkaz.merkez.x + Math.cos(aci) * r;
          const az = enkaz.merkez.z + Math.sin(aci) * r;
          if (binaMesafeKontrol(ax, az, binaKutulari, 1.0, id)) {
            px = ax;
            pz = az;
            secilenAci = aci;
            break;
          }
        }
        eklenenler.push(kisiOlustur({
          x: px,
          y: 0,
          z: pz,
          yon: Math.atan2(enkaz.merkez.x - px, enkaz.merkez.z - pz) + Math.PI,
          yatiyor: false,
          rnd,
        }));
      }
    }

    enkazKayitlari.set(id, eklenenler);
  }

  function enkazInsanKaldir(id) {
    const liste = enkazKayitlari.get(id);
    if (!liste) return;
    for (const oge of liste) {
      ortak.sahne.remove(oge.kayit.nesne);
      const idx = ortak.insanlar.indexOf(oge.kayit);
      if (idx >= 0) ortak.insanlar.splice(idx, 1);
      if (oge.karistirici) {
        oge.karistirici.stopAllAction();
        const kIdx = karistiricilar.indexOf(oge.karistirici);
        if (kIdx >= 0) karistiricilar.splice(kIdx, 1);
      }
    }
    enkazKayitlari.delete(id);
  }

  toplanmaGruplariniYerlestir();

  if (ortak.enkaz) {
    for (const id of ortak.enkaz.keys()) enkazInsanEkle(id);
  }

  ortak.olay.addEventListener("enkaz", (e) => {
    if (e.detail != null) enkazInsanEkle(e.detail);
  });

  ortak.olay.addEventListener("onarildi", (e) => {
    if (e.detail == null) return;
    const idler = Array.isArray(e.detail) ? e.detail : [e.detail];
    for (const id of idler) enkazInsanKaldir(id);
  });

  ortak.herKare.push((dt) => {
    for (const k of karistiricilar) k.update(dt);
  });
}
