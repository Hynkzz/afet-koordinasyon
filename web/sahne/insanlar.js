import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

const RP_ISKELET_MODELLER = [
  {
    ad: "carla_rigged_001",
    fbx: "/sahne/varlik/model/rp/carla_rigged_001/rp_carla_rigged_001_yup_a.fbx",
    dif: "/sahne/varlik/model/rp/carla_rigged_001/tex/rp_carla_rigged_001_dif.jpg",
    norm: "/sahne/varlik/model/rp/carla_rigged_001/tex/rp_carla_rigged_001_norm.jpg",
  },
  {
    ad: "claudia_rigged_002",
    fbx: "/sahne/varlik/model/rp/claudia_rigged_002/rp_claudia_rigged_002_yup_a.fbx",
    dif: "/sahne/varlik/model/rp/claudia_rigged_002/tex/rp_claudia_rigged_002_dif.jpg",
    norm: "/sahne/varlik/model/rp/claudia_rigged_002/tex/rp_claudia_rigged_002_norm.jpg",
  },
  {
    ad: "eric_rigged_001",
    fbx: "/sahne/varlik/model/rp/eric_rigged_001/rp_eric_rigged_001_yup_a.fbx",
    dif: "/sahne/varlik/model/rp/eric_rigged_001/tex/rp_eric_rigged_001_dif.jpg",
    norm: "/sahne/varlik/model/rp/eric_rigged_001/tex/rp_eric_rigged_001_norm.jpg",
  },
];

const RP_STATIK_YOL = "/sahne/varlik/model/rp/posed_00068.glb";

const YEDEK_MODEL_YOLLARI = [
  "/sahne/varlik/model/Michelle.glb",
  "/sahne/varlik/model/Soldier.glb",
  "/sahne/varlik/model/Xbot.glb",
];

// FBX icindeki kirik doku yollarindan gelen 404 isteklerini bastirir; gercek dokular sonradan atanir.
const BOS_GORSEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const HEDEF_BOY_M = 1.7;
const ACIK_ALAN_MESAFE_M = 8;
const TOPLANMA_YARICAP_M = 250;
const TOPLANMA_GRUP_HEDEF = 5;
const TOPLANMA_MAKS_INSAN = 20;
const MAKS_INSAN = 40;

const KEMIK_DESENLERI = {
  hip: /^(hips?|pelvis)$/i,
  spine1: /^(spine(_?0?1)?|abdomen)$/i,
  spine2: /^(spine_?0?2|chest|torso)$/i,
  spine3: /^(spine_?0?3|upperchest)$/i,
  neck: /^neck(_?0?1)?$/i,
  head: /^head$/i,
  shoulderL: /^(shoulder|clavicle|collar)[_.-]?l$|^l[_.-]?(shoulder|clavicle|collar)$|^left(shoulder|clavicle)$/i,
  shoulderR: /^(shoulder|clavicle|collar)[_.-]?r$|^r[_.-]?(shoulder|clavicle|collar)$|^right(shoulder|clavicle)$/i,
  upperArmL: /^(upper_?arm|arm|u_?arm)[_.-]?l$|^l[_.-]?(upper_?arm|arm)$|^left(upper_?arm|arm)$/i,
  upperArmR: /^(upper_?arm|arm|u_?arm)[_.-]?r$|^r[_.-]?(upper_?arm|arm)$|^right(upper_?arm|arm)$/i,
  lowerArmL: /^(lower_?arm|fore_?arm|elbow)[_.-]?l$|^l[_.-]?(lower_?arm|fore_?arm)$|^left(lower_?arm|fore_?arm)$/i,
  lowerArmR: /^(lower_?arm|fore_?arm|elbow)[_.-]?r$|^r[_.-]?(lower_?arm|fore_?arm)$|^right(lower_?arm|fore_?arm)$/i,
  upperLegL: /^(upper_?leg|up_?leg|thigh)[_.-]?l$|^l[_.-]?(upper_?leg|up_?leg|thigh)$|^left(upper_?leg|up_?leg|thigh)$/i,
  upperLegR: /^(upper_?leg|up_?leg|thigh)[_.-]?r$|^r[_.-]?(upper_?leg|up_?leg|thigh)$|^right(upper_?leg|up_?leg|thigh)$/i,
  lowerLegL: /^(lower_?leg|leg|calf|shin|knee)[_.-]?l$|^l[_.-]?(lower_?leg|leg|calf|shin)$|^left(lower_?leg|leg|calf|shin)$/i,
  lowerLegR: /^(lower_?leg|leg|calf|shin|knee)[_.-]?r$|^r[_.-]?(lower_?leg|leg|calf|shin)$|^right(lower_?leg|leg|calf|shin)$/i,
  footL: /^foot[_.-]?l$|^l[_.-]?foot$|^leftfoot$/i,
  footR: /^foot[_.-]?r$|^r[_.-]?foot$|^rightfoot$/i,
  toeL: /^(toe|ball)[_.-]?l$|^l[_.-]?(toe|ball)$|^left(toe|toebase|ball)$/i,
  toeR: /^(toe|ball)[_.-]?r$|^r[_.-]?(toe|ball)$|^right(toe|toebase|ball)$/i,
};

const YUKARI = new THREE.Vector3(0, 1, 0);
const ASAGI = new THREE.Vector3(0, -1, 0);
const GECICI_V1 = new THREE.Vector3();
const GECICI_V2 = new THREE.Vector3();
const GECICI_Q1 = new THREE.Quaternion();
const GECICI_Q2 = new THREE.Quaternion();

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

function kemikleriHaritala(kok) {
  const kemikler = {};
  const tumAdlar = [];
  kok.traverse((c) => {
    if (!c.isBone) return;
    tumAdlar.push(c.name);
    const temizAd = c.name.replace(/^.*:/, "").replace(/^mixamorig/i, "");
    for (const [anahtar, desen] of Object.entries(KEMIK_DESENLERI)) {
      if (!kemikler[anahtar] && desen.test(temizAd)) {
        kemikler[anahtar] = c;
      }
    }
  });
  return { kemikler, tumAdlar };
}

function karakterEksenleriBul(kok, kemikler) {
  kok.updateMatrixWorld(true);
  const sol = new THREE.Vector3(1, 0, 0);
  if (kemikler.upperArmL && kemikler.upperArmR) {
    kemikler.upperArmL.getWorldPosition(GECICI_V1);
    kemikler.upperArmR.getWorldPosition(GECICI_V2);
    sol.copy(GECICI_V1).sub(GECICI_V2);
    sol.y = 0;
    if (sol.lengthSq() > 1e-6) {
      sol.normalize();
    } else {
      sol.set(1, 0, 0);
    }
  }
  const ileri = new THREE.Vector3().crossVectors(sol, YUKARI).normalize();
  return { sol, ileri };
}

// Kemigi yerel eksenlerinden bagimsiz olarak karakter uzayindaki bir eksen etrafinda dondurur.
function kemikDondur(kok, kemik, karakterEkseni, aci) {
  if (!kemik || !kemik.parent || !aci) return;
  kok.updateMatrixWorld(true);
  kemik.parent.getWorldQuaternion(GECICI_Q1).invert();
  GECICI_V1.copy(karakterEkseni).applyQuaternion(GECICI_Q1).normalize();
  GECICI_Q2.setFromAxisAngle(GECICI_V1, aci);
  kemik.quaternion.premultiply(GECICI_Q2);
}

function kolDinlenmeAcisi(ustKol, altKol) {
  if (!ustKol || !altKol) return 0.78;
  ustKol.getWorldPosition(GECICI_V1);
  altKol.getWorldPosition(GECICI_V2);
  GECICI_V2.sub(GECICI_V1);
  if (GECICI_V2.lengthSq() < 1e-6) return 0.78;
  GECICI_V2.normalize();
  return Math.acos(THREE.MathUtils.clamp(-GECICI_V2.y, -1, 1));
}

function pozUygula(klon, poz, rnd) {
  const { kemikler } = kemikleriHaritala(klon);
  const { sol, ileri } = karakterEksenleriBul(klon, kemikler);
  const onYonSapma = -Math.atan2(ileri.x, ileri.z);

  const solKolAci = kolDinlenmeAcisi(kemikler.upperArmL, kemikler.lowerArmL);
  const sagKolAci = kolDinlenmeAcisi(kemikler.upperArmR, kemikler.lowerArmR);

  let sallanan = null;

  if (poz === "ayakta") {
    const hedefSol = 0.18 + rnd() * 0.08;
    const hedefSag = 0.18 + rnd() * 0.08;
    kemikDondur(klon, kemikler.upperArmL, ileri, -(solKolAci - hedefSol));
    kemikDondur(klon, kemikler.upperArmR, ileri, sagKolAci - hedefSag);
    kemikDondur(klon, kemikler.lowerArmL, sol, -(0.16 + rnd() * 0.14));
    kemikDondur(klon, kemikler.lowerArmR, sol, -(0.16 + rnd() * 0.14));
    kemikDondur(klon, kemikler.spine1, YUKARI, (rnd() - 0.5) * 0.16);
    kemikDondur(klon, kemikler.head, YUKARI, (rnd() - 0.5) * 0.24);
    kemikDondur(klon, kemikler.head, sol, (rnd() - 0.5) * 0.12);
  } else if (poz === "el_salliyor") {
    const sagTaraf = rnd() < 0.7;
    if (sagTaraf) {
      kemikDondur(klon, kemikler.upperArmL, ileri, -(solKolAci - 0.2));
      kemikDondur(klon, kemikler.lowerArmL, sol, -0.22);
      kemikDondur(klon, kemikler.shoulderR, ileri, -0.22);
      kemikDondur(klon, kemikler.upperArmR, ileri, -(2.45 - sagKolAci));
      kemikDondur(klon, kemikler.upperArmR, sol, 0.22);
      kemikDondur(klon, kemikler.lowerArmR, ileri, -0.32);
    } else {
      kemikDondur(klon, kemikler.upperArmR, ileri, sagKolAci - 0.2);
      kemikDondur(klon, kemikler.lowerArmR, sol, -0.22);
      kemikDondur(klon, kemikler.shoulderL, ileri, 0.22);
      kemikDondur(klon, kemikler.upperArmL, ileri, 2.45 - solKolAci);
      kemikDondur(klon, kemikler.upperArmL, sol, 0.22);
      kemikDondur(klon, kemikler.lowerArmL, ileri, 0.32);
    }
    kemikDondur(klon, kemikler.head, sol, -0.22);

    const sallananKemik = sagTaraf ? kemikler.lowerArmR || kemikler.upperArmR : kemikler.lowerArmL || kemikler.upperArmL;
    if (sallananKemik && sallananKemik.parent) {
      klon.updateMatrixWorld(true);
      const ebeveynTers = sallananKemik.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      const yerelEksen = ileri.clone().applyQuaternion(ebeveynTers).normalize();
      sallanan = {
        kemik: sallananKemik,
        tabanKuat: sallananKemik.quaternion.clone(),
        eksen: yerelEksen,
        faz: rnd() * Math.PI * 2,
        hiz: 3.8 + rnd() * 1.4,
      };
    }
  } else if (poz === "diz_cokmus") {
    const tekDiz = rnd() < 0.55;
    if (tekDiz) {
      kemikDondur(klon, kemikler.upperLegR, sol, 0.08);
      kemikDondur(klon, kemikler.lowerLegR, sol, 1.72);
      kemikDondur(klon, kemikler.footR, sol, 0.25);
      kemikDondur(klon, kemikler.upperLegL, sol, -1.35);
      kemikDondur(klon, kemikler.lowerLegL, sol, 1.4);
      kemikDondur(klon, kemikler.footL, sol, -0.05);
    } else {
      kemikDondur(klon, kemikler.upperLegL, sol, -0.1);
      kemikDondur(klon, kemikler.upperLegR, sol, -0.1);
      kemikDondur(klon, kemikler.lowerLegL, sol, 1.85);
      kemikDondur(klon, kemikler.lowerLegR, sol, 1.85);
      kemikDondur(klon, kemikler.footL, sol, 0.35);
      kemikDondur(klon, kemikler.footR, sol, 0.35);
    }
    kemikDondur(klon, kemikler.spine1, sol, 0.16);
    kemikDondur(klon, kemikler.spine2, sol, 0.1);
    kemikDondur(klon, kemikler.head, sol, -0.2);
    kemikDondur(klon, kemikler.upperArmL, ileri, -(solKolAci - 0.24));
    kemikDondur(klon, kemikler.upperArmR, ileri, sagKolAci - 0.24);
    kemikDondur(klon, kemikler.upperArmL, sol, -0.28);
    kemikDondur(klon, kemikler.upperArmR, sol, -0.28);
    kemikDondur(klon, kemikler.lowerArmL, sol, -0.5);
    kemikDondur(klon, kemikler.lowerArmR, sol, -0.5);
  } else if (poz === "yatiyor") {
    const hedefSol = 0.45 + rnd() * 0.28;
    const hedefSag = 0.45 + rnd() * 0.28;
    kemikDondur(klon, kemikler.upperArmL, ileri, -(solKolAci - hedefSol));
    kemikDondur(klon, kemikler.upperArmR, ileri, sagKolAci - hedefSag);
    kemikDondur(klon, kemikler.lowerArmL, sol, -(0.2 + rnd() * 0.25));
    kemikDondur(klon, kemikler.lowerArmR, sol, -(0.2 + rnd() * 0.25));

    const bukulenSol = rnd() < 0.5;
    kemikDondur(klon, bukulenSol ? kemikler.upperLegL : kemikler.upperLegR, sol, -(0.2 + rnd() * 0.18));
    kemikDondur(klon, bukulenSol ? kemikler.lowerLegL : kemikler.lowerLegR, sol, 0.28 + rnd() * 0.25);
    kemikDondur(klon, kemikler.upperLegL, ileri, -0.07);
    kemikDondur(klon, kemikler.upperLegR, ileri, 0.07);
    kemikDondur(klon, kemikler.head, YUKARI, (rnd() < 0.5 ? 1 : -1) * (0.2 + rnd() * 0.25));
  }

  let dizTabanHamY = null;
  if (poz === "diz_cokmus") {
    klon.updateMatrixWorld(true);
    const altKemikler = [
      kemikler.lowerLegL,
      kemikler.lowerLegR,
      kemikler.footL,
      kemikler.footR,
      kemikler.toeL,
      kemikler.toeR,
    ];
    let minY = Infinity;
    for (const k of altKemikler) {
      if (!k) continue;
      k.getWorldPosition(GECICI_V1);
      if (GECICI_V1.y < minY) minY = GECICI_V1.y;
    }
    if (Number.isFinite(minY)) dizTabanHamY = minY;
  }

  return { onYonSapma, dizTabanHamY, sallanan };
}

function olcekBilgisiHesapla(nesne) {
  nesne.updateMatrixWorld(true);
  const kutu = new THREE.Box3().setFromObject(nesne);
  const hamBoy = kutu.max.y - kutu.min.y;
  const olcek = hamBoy > 0.05 && Number.isFinite(hamBoy) ? HEDEF_BOY_M / hamBoy : 1;
  const merkez = kutu.getCenter(new THREE.Vector3());
  return {
    olcek,
    tabanOfset: Number.isFinite(kutu.min.y) ? -kutu.min.y * olcek : 0,
    merkezX: Number.isFinite(merkez.x) ? -merkez.x * olcek : 0,
    merkezZ: Number.isFinite(merkez.z) ? -merkez.z * olcek : 0,
  };
}

async function rpIskeletYukle(tanim, fbxYukleyici, dokuYukleyici, anizotropi) {
  const [fbx, difSonuc, normSonuc] = await Promise.all([
    fbxYukleyici.loadAsync(tanim.fbx),
    dokuYukleyici.loadAsync(tanim.dif).catch((h) => {
      console.warn("Insan renk dokusu yuklenemedi:", tanim.dif, h);
      return null;
    }),
    dokuYukleyici.loadAsync(tanim.norm).catch((h) => {
      console.warn("Insan normal dokusu yuklenemedi:", tanim.norm, h);
      return null;
    }),
  ]);

  if (difSonuc) {
    difSonuc.colorSpace = THREE.SRGBColorSpace;
    difSonuc.anisotropy = anizotropi;
  }
  if (normSonuc) {
    normSonuc.anisotropy = anizotropi;
  }

  const malzeme = new THREE.MeshStandardMaterial({
    map: difSonuc || null,
    normalMap: normSonuc || null,
    roughness: 0.8,
  });

  const silinecekler = [];
  const eskiMalzemeler = new Set();
  fbx.traverse((c) => {
    if (c.isLight || c.isCamera) {
      silinecekler.push(c);
      return;
    }
    if (c.isMesh) {
      const eskiler = Array.isArray(c.material) ? c.material : [c.material];
      for (const m of eskiler) {
        if (m) eskiMalzemeler.add(m);
      }
      c.material = malzeme;
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  for (const c of silinecekler) c.removeFromParent();
  for (const m of eskiMalzemeler) m.dispose();

  const olcu = olcekBilgisiHesapla(fbx);
  const { tumAdlar } = kemikleriHaritala(fbx);
  return {
    tur: "rp_iskelet",
    ad: tanim.ad,
    sahne: fbx,
    ...olcu,
    klip: null,
    kemikAdlari: tumAdlar,
  };
}

async function statikRpYukle(gltfYukleyici) {
  const gltf = await gltfYukleyici.loadAsync(RP_STATIK_YOL);
  gltf.scene.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  const olcu = olcekBilgisiHesapla(gltf.scene);
  return {
    tur: "rp_statik",
    ad: "posed_00068",
    sahne: gltf.scene,
    ...olcu,
    klip: null,
  };
}

async function yedekSablonlariYukle(gltfYukleyici) {
  const sonuclar = await Promise.allSettled(YEDEK_MODEL_YOLLARI.map((yol) => gltfYukleyici.loadAsync(yol)));
  const sablonlar = [];
  for (let i = 0; i < sonuclar.length; i++) {
    const sonuc = sonuclar[i];
    if (sonuc.status !== "fulfilled") {
      console.warn("Yedek insan modeli yuklenemedi:", YEDEK_MODEL_YOLLARI[i], sonuc.reason);
      continue;
    }
    const gltf = sonuc.value;
    const olcu = olcekBilgisiHesapla(gltf.scene);
    const klipler = gltf.animations || [];
    const klip = klipler.find((k) => /idle/i.test(k.name)) || klipler[0] || null;
    sablonlar.push({ tur: "yedek", ad: YEDEK_MODEL_YOLLARI[i], sahne: gltf.scene, ...olcu, klip });
  }
  return sablonlar;
}

async function sablonlariYukle(anizotropi) {
  const fbxYoneticisi = new THREE.LoadingManager();
  fbxYoneticisi.setURLModifier((url) => (/\.fbx(\?.*)?$/i.test(url) ? url : BOS_GORSEL));
  const fbxYukleyici = new FBXLoader(fbxYoneticisi);
  const dokuYukleyici = new THREE.TextureLoader();
  const gltfYukleyici = new GLTFLoader();

  const [iskeletSonuclar, statikSonuc] = await Promise.all([
    Promise.allSettled(
      RP_ISKELET_MODELLER.map((t) => rpIskeletYukle(t, fbxYukleyici, dokuYukleyici, anizotropi)),
    ),
    statikRpYukle(gltfYukleyici).then(
      (deger) => ({ status: "fulfilled", value: deger }),
      (sebep) => ({ status: "rejected", reason: sebep }),
    ),
  ]);

  const iskeletSablonlar = [];
  let kemikLoglandi = false;
  for (let i = 0; i < iskeletSonuclar.length; i++) {
    const sonuc = iskeletSonuclar[i];
    if (sonuc.status !== "fulfilled") {
      console.warn("Renderpeople modeli yuklenemedi:", RP_ISKELET_MODELLER[i].fbx, sonuc.reason);
      continue;
    }
    if (!kemikLoglandi && sonuc.value.kemikAdlari.length) {
      console.log("Renderpeople kemik adlari:", sonuc.value.kemikAdlari);
      kemikLoglandi = true;
    }
    iskeletSablonlar.push(sonuc.value);
  }

  let statikSablon = null;
  if (statikSonuc.status === "fulfilled") {
    statikSablon = statikSonuc.value;
  } else {
    console.warn("Statik Renderpeople modeli yuklenemedi:", RP_STATIK_YOL, statikSonuc.reason);
  }

  if (!iskeletSablonlar.length) {
    console.warn("Renderpeople iskeletli modeller yuklenemedi, Mixamo yedekleri deneniyor");
    const yedekler = await yedekSablonlariYukle(gltfYukleyici);
    return { iskeletSablonlar: yedekler, statikSablon };
  }

  return { iskeletSablonlar, statikSablon };
}

export async function kur(ortak) {
  ortak.insanlar = [];
  const anizotropi = ortak.renderer ? Math.min(ortak.renderer.capabilities.getMaxAnisotropy(), 4) : 1;
  const { iskeletSablonlar, statikSablon } = await sablonlariYukle(anizotropi);

  if (!iskeletSablonlar.length && !statikSablon) {
    console.warn("Hicbir insan modeli yuklenemedi");
    return;
  }

  const toplanmaHavuzu = statikSablon ? [...iskeletSablonlar, statikSablon] : [...iskeletSablonlar];
  const enkazHavuzu = iskeletSablonlar.length ? iskeletSablonlar : [statikSablon];

  const binaKutulari = binaKutulariniHazirla(ortak.binalar || []);
  const karistiricilar = [];
  const sallananlar = [];
  const enkazKayitlari = new Map();
  const isin = new THREE.Raycaster();

  function enkazHedefleriniTopla(id, enkaz) {
    const hedefler = [];
    const binaKayit = ortak.binaNesne?.get(id);
    if (binaKayit?.grup) {
      binaKayit.grup.updateMatrixWorld(true);
      hedefler.push(binaKayit.grup);
    }
    if (enkaz?.merkez) {
      for (const c of ortak.sahne.children) {
        if (!c.isInstancedMesh) continue;
        if (Math.hypot(c.position.x - enkaz.merkez.x, c.position.z - enkaz.merkez.z) < 1.5) {
          c.updateMatrixWorld(true);
          hedefler.push(c);
        }
      }
    }
    return hedefler;
  }

  function enkazYuzeyY(enkaz, hedefler, px, pz, yedekYukseklik) {
    if (enkaz && typeof enkaz.yukseklikAl === "function") {
      const y = enkaz.yukseklikAl(px, pz);
      if (Number.isFinite(y)) return { y: Math.max(0, y), carpti: true };
    }
    if (enkaz && typeof enkaz.yuzeyY === "function") {
      const y = enkaz.yuzeyY(px, pz);
      if (Number.isFinite(y)) return { y: Math.max(0, y), carpti: true };
    }
    if (hedefler.length) {
      const baslaY = Math.max(10, (enkaz?.yukseklik || 4) + 6);
      isin.set(GECICI_V1.set(px, baslaY, pz), ASAGI);
      isin.far = baslaY + 2;
      const kesisimler = isin.intersectObjects(hedefler, true);
      if (kesisimler.length) {
        return { y: Math.max(0, kesisimler[0].point.y), carpti: true };
      }
      return { y: 0, carpti: false };
    }
    return { y: yedekYukseklik, carpti: false };
  }

  function kisiOlustur({ x, y, z, yon, poz, havuz, rnd }) {
    if (ortak.insanlar.length >= MAKS_INSAN) return null;
    const sablon = havuz[Math.floor(rnd() * havuz.length)];
    const statik = sablon.tur === "rp_statik";
    const klon = statik ? sablon.sahne.clone(true) : SkeletonUtils.clone(sablon.sahne);

    klon.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        if (!statik) {
          // Pozlanan veya yatirilan iskeletli karakterlerin drone kamerasinda erken elenmesini onler.
          c.frustumCulled = false;
        }
      }
    });

    const boyCarpani = 0.96 + rnd() * 0.08;
    const sonOlcek = sablon.olcek * boyCarpani;
    const boy = HEDEF_BOY_M * boyCarpani;
    const etkinPoz = statik ? "ayakta" : poz;
    const yatiyor = etkinPoz === "yatiyor";

    let pozSonuc = { onYonSapma: 0, dizTabanHamY: null, sallanan: null };
    if (sablon.tur === "rp_iskelet") {
      pozSonuc = pozUygula(klon, etkinPoz, rnd);
    }

    const olcekGrubu = new THREE.Group();
    olcekGrubu.scale.setScalar(sonOlcek);
    let olcekRotY = pozSonuc.onYonSapma;

    let tabanY = sablon.tabanOfset * boyCarpani;
    if (etkinPoz === "diz_cokmus" && pozSonuc.dizTabanHamY !== null) {
      // Diz veya ayak bilegi kemiginin yuzeyle temasi icin ~8 cm kalinlik payi birakilir.
      tabanY = -(pozSonuc.dizTabanHamY * sonOlcek - 0.08);
    }

    const pozGrubu = new THREE.Group();
    if (yatiyor) {
      const yanTaraf = sablon.tur === "rp_iskelet" && rnd() < 0.35;
      if (yanTaraf) {
        olcekRotY += rnd() < 0.5 ? 1.2 : -1.2;
      }
      // Govde merkezini (x, z) noktasina hizalar ve enkaz yuzeyine gomulmemesi icin govde kalinligi kadar kaldirir.
      pozGrubu.rotation.x = -Math.PI / 2;
      pozGrubu.position.set(0, yanTaraf ? 0.17 : 0.13, boy * 0.5);
    }

    const mx = sablon.merkezX * boyCarpani;
    const mz = sablon.merkezZ * boyCarpani;
    const cosY = Math.cos(olcekRotY);
    const sinY = Math.sin(olcekRotY);
    olcekGrubu.rotation.y = olcekRotY;
    olcekGrubu.position.set(mx * cosY + mz * sinY, tabanY, -mx * sinY + mz * cosY);
    olcekGrubu.add(klon);
    pozGrubu.add(olcekGrubu);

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

    if (pozSonuc.sallanan) {
      sallananlar.push(pozSonuc.sallanan);
    }

    const kayit = { nesne: kisiGrubu, x, z, yatiyor };
    ortak.insanlar.push(kayit);
    return { kayit, karistirici, sallanan: pozSonuc.sallanan };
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
      const adet = 3 + Math.floor(rnd() * 2);
      for (let k = 0; k < adet && ortak.insanlar.length < TOPLANMA_MAKS_INSAN; k++) {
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
          const poz = rnd() < 0.18 ? "el_salliyor" : "ayakta";
          const havuz = poz === "el_salliyor" && iskeletSablonlar.length ? iskeletSablonlar : toplanmaHavuzu;
          kisiOlustur({ x: px, y: 0, z: pz, yon: iceriYon, poz, havuz, rnd });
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
    const hedefler = enkazHedefleriniTopla(id, enkaz);
    const toplam = 2 + Math.floor(rnd() * 3);
    const ustSayisi = Math.ceil(toplam / 2);
    const eklenenler = [];

    for (let i = 0; i < toplam && ortak.insanlar.length < MAKS_INSAN; i++) {
      const enkazUstunde = i < ustSayisi;
      if (enkazUstunde) {
        const poz = rnd() < 0.65 ? "yatiyor" : "diz_cokmus";
        let px = enkaz.merkez.x;
        let pz = enkaz.merkez.z;
        let py = enkaz.yukseklik || 0;

        for (let deneme = 0; deneme < 6; deneme++) {
          const aci = (i / Math.max(1, ustSayisi)) * Math.PI * 2 + rnd() * 1.1 + deneme * 0.9;
          const r = enkaz.yaricap * (0.12 + rnd() * 0.42);
          const ax = enkaz.merkez.x + Math.cos(aci) * r;
          const az = enkaz.merkez.z + Math.sin(aci) * r;
          const sonuc = enkazYuzeyY(enkaz, hedefler, ax, az, enkaz.yukseklik || 0);
          px = ax;
          pz = az;
          py = sonuc.y;
          if (sonuc.carpti) break;
        }

        const oge = kisiOlustur({
          x: px,
          y: py,
          z: pz,
          yon: rnd() * Math.PI * 2,
          poz,
          havuz: enkazHavuzu,
          rnd,
        });
        if (oge) eklenenler.push(oge);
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
        const sonuc = enkazYuzeyY(enkaz, hedefler, px, pz, 0);
        const py = sonuc.y;
        const poz = rnd() < 0.55 ? "el_salliyor" : "ayakta";
        const oge = kisiOlustur({
          x: px,
          y: py,
          z: pz,
          yon: Math.atan2(enkaz.merkez.x - px, enkaz.merkez.z - pz) + Math.PI,
          poz,
          havuz: enkazHavuzu,
          rnd,
        });
        if (oge) eklenenler.push(oge);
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
      if (oge.sallanan) {
        const sIdx = sallananlar.indexOf(oge.sallanan);
        if (sIdx >= 0) sallananlar.splice(sIdx, 1);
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

  ortak.herKare.push((dt, zaman) => {
    for (const k of karistiricilar) k.update(dt);
    for (const s of sallananlar) {
      GECICI_Q1.setFromAxisAngle(s.eksen, Math.sin(zaman * s.hiz + s.faz) * 0.28);
      s.kemik.quaternion.copy(s.tabanKuat).premultiply(GECICI_Q1);
    }
  });
}
