// Yanan bina: pencerelerden ve catidan tasan alev dilleri, icten turuncu yanan katlar, cephede is
// lekesi ve ruzgarla dagilan yogun duman. Direk kameralari bunu panoramada gorur; yangin tespiti
// ayni goruntude calisir, sahne yalnizca canlandirir.
import * as THREE from "three";

const ALEV_VARYANT = 4;
const DUMAN_SAYISI = 120;
const DUMAN_OMRU_SN = 16;
const RUZGAR = new THREE.Vector3(2.2, 0, 1.0);
const CEPHE_MODUL_GEN = 6.0;

function metinOzeti(metin) {
  let h = 2166136261;
  for (let i = 0; i < metin.length; i++) {
    h ^= metin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rastgeleUret(tohum) {
  let s = tohum >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dokuUretTur(en, boy, ciz) {
  const tuval = document.createElement("canvas");
  tuval.width = en;
  tuval.height = boy;
  ciz(tuval.getContext("2d"));
  const doku = new THREE.CanvasTexture(tuval);
  doku.colorSpace = THREE.SRGBColorSpace;
  return doku;
}

// Sari-beyaz cekirdekten turuncu ve koyu kirmiziya giden renk skalasi.
const ALEV_DURAKLARI = [
  [0, [120, 20, 3]],
  [0.24, [210, 60, 8]],
  [0.44, [250, 130, 20]],
  [0.64, [255, 188, 58]],
  [0.82, [255, 232, 140]],
  [1, [255, 252, 228]],
];

function alevDokusuUret(tohum) {
  const en = 128, boy = 256;
  const rng = rastgeleUret(tohum);
  const faz1 = rng() * Math.PI * 2;
  const faz2 = rng() * Math.PI * 2;
  const sapma = rng() * 0.14;

  // Sivri uclu, kenarlari turbulansli damla sekli: satir bazinda genislik ve eksen salinimi.
  const satirGurultu = new Float32Array(boy);
  let g = 0;
  for (let y = 0; y < boy; y++) {
    g = g * 0.68 + (rng() - 0.5) * 0.8;
    satirGurultu[y] = g;
  }

  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < ALEV_DURAKLARI.length - 2 && t > ALEV_DURAKLARI[k + 1][0]) k++;
    const a = ALEV_DURAKLARI[k], b = ALEV_DURAKLARI[k + 1];
    const u = (t - a[0]) / (b[0] - a[0]);
    lut[i * 3] = Math.round(a[1][0] + (b[1][0] - a[1][0]) * u);
    lut[i * 3 + 1] = Math.round(a[1][1] + (b[1][1] - a[1][1]) * u);
    lut[i * 3 + 2] = Math.round(a[1][2] + (b[1][2] - a[1][2]) * u);
  }

  return dokuUretTur(en, boy, (ctx) => {
    const resim = ctx.createImageData(en, boy);
    const veri = resim.data;
    for (let y = 0; y < boy; y++) {
      const v = 1 - (y + 0.5) / boy;
      const daralma = Math.pow(1 - v, 0.62);
      const altPay = 0.42 + 0.58 * Math.min(1, v * 5 + 0.15);
      const genislik = 0.88 * daralma * altPay *
        (1 + 0.16 * Math.sin(v * 19 + faz1) + 0.26 * satirGurultu[y]);
      const eksen = sapma * Math.sin(v * 7 + faz2) + 0.06 * Math.sin(v * 14 + faz1) *
        (0.3 + v) + 0.16 * satirGurultu[Math.min(boy - 1, y + 6)] * v;
      const tepeSonu = v > 0.985 ? 0 : 1;
      for (let x = 0; x < en; x++) {
        const u = ((x + 0.5) / en) * 2 - 1;
        const d = Math.abs(u - eksen) / Math.max(genislik, 0.015);
        const i = (y * en + x) * 4;
        if (d >= 1 || tepeSonu === 0) {
          veri[i + 3] = 0;
          continue;
        }
        const ic = Math.pow(1 - d, 1.55);
        const sicak = Math.min(1, ic * (1 - 0.42 * v) + 0.08 * (1 - v));
        const li = Math.max(0, Math.min(255, Math.round(sicak * 255)));
        veri[i] = lut[li * 3];
        veri[i + 1] = lut[li * 3 + 1];
        veri[i + 2] = lut[li * 3 + 2];
        const kenar = Math.min(1, Math.pow(1 - d, 0.35));
        veri[i + 3] = Math.round(255 * kenar * (0.86 + 0.14 * Math.min(1, v * 10)));
      }
    }
    ctx.putImageData(resim, 0, 0);
  });
}

// Acik gri tonlu, duzensiz kabar mis duman lekesi; koyuluk sprite rengiyle verilir.
function dumanDokusuUret() {
  return dokuUretTur(256, 256, (ctx) => {
    const rng = rastgeleUret(0x7d3a91c5);
    for (let i = 0; i < 44; i++) {
      const aci = rng() * Math.PI * 2;
      const uzak = Math.pow(rng(), 0.7) * 74;
      const x = 128 + Math.cos(aci) * uzak;
      const y = 128 + Math.sin(aci) * uzak;
      const r = 26 + rng() * 46;
      const ton = 205 + Math.floor(rng() * 50);
      const alfa = 0.34 + rng() * 0.34;
      const grad = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
      grad.addColorStop(0, `rgba(${ton},${ton},${ton},${alfa})`);
      grad.addColorStop(0.55, `rgba(${ton},${ton},${ton},${alfa * 0.55})`);
      grad.addColorStop(1, `rgba(${ton},${ton},${ton},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
    }
  });
}

// Ust kat cephelerindeki iki pencereyi (6 m x 3 m karoda) icten yanan turuncu cam olarak cizer.
function pencereDokusuUret() {
  return dokuUretTur(512, 512, (ctx) => {
    const xPiksel = (m) => (m / CEPHE_MODUL_GEN) * 512;
    const yPiksel = (m) => ((3 - m) / 3) * 512;
    for (const merkezX of [1.5, 4.5]) {
      const cx = xPiksel(merkezX);
      const cy = yPiksel(1.55);
      const isik = ctx.createRadialGradient(cx, cy, 6, cx, cy, 128);
      isik.addColorStop(0, "rgba(255,170,60,0.55)");
      isik.addColorStop(0.45, "rgba(255,110,25,0.28)");
      isik.addColorStop(1, "rgba(255,80,10,0)");
      ctx.fillStyle = isik;
      ctx.fillRect(0, 0, 512, 512);

      const gen = 1.36;
      const sol = xPiksel(merkezX - gen * 0.5);
      const ust = yPiksel(2.42);
      const yuk = yPiksel(0.72) - ust;
      const en = xPiksel(gen);
      const cam = ctx.createLinearGradient(0, ust, 0, ust + yuk);
      cam.addColorStop(0, "rgba(255,120,22,0.86)");
      cam.addColorStop(0.45, "rgba(255,168,52,0.94)");
      cam.addColorStop(0.8, "rgba(255,224,128,0.98)");
      cam.addColorStop(1, "rgba(255,246,196,1)");
      ctx.fillStyle = cam;
      ctx.fillRect(sol, ust, en, yuk);

      // Koyu dograma cizgileri cami pencereden ayirir; kenarlarda perde golgesi.
      ctx.fillStyle = "rgba(110,36,6,0.55)";
      ctx.fillRect(sol + en * 0.48, ust, en * 0.04, yuk);
      for (const oran of [0.33, 0.66]) {
        ctx.fillRect(sol, ust + yuk * oran, en, yuk * 0.03);
      }
      ctx.fillStyle = "rgba(80,24,4,0.4)";
      ctx.fillRect(sol, ust, en * 0.1, yuk);
      ctx.fillRect(sol + en * 0.9, ust, en * 0.1, yuk);
    }
  });
}

// Cephede yukari dogru incelen dikey is akintilari; alt kenarda yogun, ustte kaybolur.
function isDokusuUret() {
  const boyut = 256;
  const rng = rastgeleUret(0x51a7c0de);
  const sutun = new Float32Array(boyut);
  let birikim = 0;
  for (let x = 0; x < boyut; x++) {
    birikim = birikim * 0.72 + rng() * 0.34;
    sutun[x] = Math.min(1, 0.18 + birikim * 1.45);
  }
  return dokuUretTur(boyut, boyut, (ctx) => {
    const resim = ctx.createImageData(boyut, boyut);
    const veri = resim.data;
    for (let y = 0; y < boyut; y++) {
      const v = (boyut - 1 - y) / boyut;
      const dusus = Math.pow(1 - v, 1.3);
      for (let x = 0; x < boyut; x++) {
        const i = (y * boyut + x) * 4;
        const dalga = 0.78 + 0.22 * Math.sin(x * 0.19 + y * 0.035) * Math.sin(x * 0.07 - y * 0.06);
        const alfa = Math.max(0, Math.min(0.92, dusus * sutun[x] * dalga));
        veri[i] = 26;
        veri[i + 1] = 20;
        veri[i + 2] = 16;
        veri[i + 3] = Math.round(alfa * 255);
      }
    }
    ctx.putImageData(resim, 0, 0);
  });
}

// Binanin temizlenmis cevre kenarlari, disa bakan normali ve orta noktasiyla birlikte.
function cevreKenarlari(bina) {
  const ham = [];
  for (const p of bina.halka || []) {
    const son = ham[ham.length - 1];
    if (!son || Math.hypot(p.x - son.x, p.z - son.z) > 0.01) ham.push(p);
  }
  if (ham.length > 1) {
    const ilk = ham[0], son = ham[ham.length - 1];
    if (Math.hypot(ilk.x - son.x, ilk.z - son.z) <= 0.01) ham.pop();
  }
  let merkezX = bina.merkez?.x;
  let merkezZ = bina.merkez?.z;
  if (merkezX === undefined || merkezZ === undefined) {
    merkezX = 0;
    merkezZ = 0;
    for (const p of ham) {
      merkezX += p.x;
      merkezZ += p.z;
    }
    merkezX /= Math.max(1, ham.length);
    merkezZ /= Math.max(1, ham.length);
  }
  const kenarlar = [];
  for (let i = 0; i < ham.length; i++) {
    const a = ham[i], b = ham[(i + 1) % ham.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    const uzunluk = Math.hypot(dx, dz);
    if (uzunluk < 0.05) continue;
    const ux = dx / uzunluk, uz = dz / uzunluk;
    let nx = uz, nz = -ux;
    const mx = (a.x + b.x) * 0.5, mz = (a.z + b.z) * 0.5;
    if (nx * (mx - merkezX) + nz * (mz - merkezZ) < 0) {
      nx = -nx;
      nz = -nz;
    }
    kenarlar.push({ ax: a.x, az: a.z, ux, uz, uzunluk, nx, nz, mx, mz });
  }
  return kenarlar;
}

function duzlemEkle(grup, geometriler, malz, en, boy, x, y, z, nx, nz, uzunluk, derinlik) {
  const geo = new THREE.PlaneGeometry(en, boy);
  const uv = geo.getAttribute("uv");
  const tekrar = Math.max(0.5, uzunluk / CEPHE_MODUL_GEN);
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * tekrar);
  uv.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, malz);
  mesh.position.set(x + nx * derinlik, y, z + nz * derinlik);
  mesh.rotation.y = Math.atan2(nx, nz);
  grup.add(mesh);
  geometriler.push(geo);
  return mesh;
}

function yanginKur(nesne, varlik) {
  const { bina } = nesne;
  const grup = new THREE.Group();
  const yuk = bina.yukseklik || 12;
  const kenarlar = cevreKenarlari(bina);
  const katlar = Array.isArray(nesne.katlar) ? nesne.katlar : [];
  const katSayisi = Math.max(1, katlar.length || bina.kat || Math.round(yuk / 3));
  const ilkKat = katlar[0];
  const katYuk = ilkKat?.userData?.yukseklik || Math.max(2, Math.min(4, yuk / katSayisi));
  const rng = rastgeleUret(metinOzeti(String(bina.id ?? "yangin")));

  const tabanYBul = (k) => {
    const mesh = katlar[k];
    return mesh ? (mesh.userData?.ilkY ?? mesh.position.y) : k * katYuk;
  };
  const katYukBul = (k) => katlar[k]?.userData?.yukseklik || katYuk;

  const basKat = Math.max(0, Math.min(katSayisi - 1, Math.floor(katSayisi * 0.5)));
  const yananKatlar = [];
  for (let k = basKat; k < Math.min(katSayisi, basKat + 2); k++) yananKatlar.push(k);

  const geometriler = [];
  const dumanMalzemeleri = [];
  const alevler = [];
  const pencereMalz = varlik.pencereMalz.clone();
  const isMalz = varlik.isMalz.clone();
  const dumanKaynaklari = [];

  for (const kat of yananKatlar) {
    const tabanY = tabanYBul(kat);
    const katBoy = katYukBul(kat);
    for (const e of kenarlar) {
      if (e.uzunluk < 1.2) continue;
      // Icten yanan kat: cephenin hemen onunde pencere desenli isikli duzlem.
      duzlemEkle(grup, geometriler, pencereMalz, e.uzunluk, katBoy, e.mx, tabanY + katBoy * 0.5, e.mz,
        e.nx, e.nz, e.uzunluk, 0.06);
      // Is lekesi: yanan kat pencerelerinin ustunden yukari dogru.
      const isAlt = tabanY + katBoy * 0.78;
      const isUst = Math.min(yuk - 0.15, tabanY + katBoy * 2.35);
      if (isUst - isAlt > 0.4) {
        duzlemEkle(grup, geometriler, isMalz, e.uzunluk, isUst - isAlt, e.mx, (isAlt + isUst) * 0.5, e.mz,
          e.nx, e.nz, e.uzunluk, 0.09);
      }

      // Pencere merkezleri 6 m'lik cephe karosunda 1.5 m ve 4.5 m'de; 3 m arayla devam eder.
      for (let s = 1.5; s < e.uzunluk - 0.35; s += 3) {
        if (rng() > 0.74) continue;
        const wx = e.ax + e.ux * s;
        const wz = e.az + e.uz * s;
        dumanKaynaklari.push({
          x: wx + e.nx * 0.7,
          y: tabanY + katBoy * 0.55,
          z: wz + e.nz * 0.7,
          kat: true,
        });
        const dilSayisi = 2 + Math.floor(rng() * 2);
        for (let d = 0; d < dilSayisi; d++) {
          const yan = (rng() - 0.5) * 1.1;
          const boy = (d === 0 ? 5.2 + rng() * 2.8 : 2.9 + rng() * 2.4) * Math.min(1.15, katBoy / 3);
          const en = boy * (0.5 + rng() * 0.12);
          const sprite = new THREE.Sprite(varlik.alevMalzemeler[Math.floor(rng() * ALEV_VARYANT)]);
          sprite.position.set(0, 0, 0);
          sprite.userData = {
            x: wx + e.ux * yan + e.nx * (0.45 + rng() * 0.35),
            y: tabanY + katBoy * 0.3 + rng() * 0.25,
            z: wz + e.uz * yan + e.nz * (0.45 + rng() * 0.35),
            boy,
            en,
            faz: rng() * 10,
            hiz: 8 + rng() * 4.5,
            salinim: 0.12 + rng() * 0.18,
          };
          grup.add(sprite);
          alevler.push(sprite);
        }
      }
    }
  }

  // Cati kenari boyunca surekli alev sirasi; kosede tasan diller ust katlarla birlesir.
  for (const e of kenarlar) {
    if (e.uzunluk < 0.8) continue;
    for (let s = rng() * 1.2; s < e.uzunluk; s += 1.5) {
      const rx = e.ax + e.ux * s;
      const rz = e.az + e.uz * s;
      dumanKaynaklari.push({ x: rx, y: yuk + 0.2, z: rz, kat: false });
      const dilSayisi = 1 + (rng() < 0.55 ? 1 : 0);
      for (let d = 0; d < dilSayisi; d++) {
        const boy = 3.2 + rng() * 3.6;
        const sprite = new THREE.Sprite(varlik.alevMalzemeler[Math.floor(rng() * ALEV_VARYANT)]);
        sprite.position.set(0, 0, 0);
        sprite.userData = {
          x: rx + (rng() - 0.5) * 0.6 - e.nx * rng() * 0.5,
          y: yuk - 0.4 + rng() * 0.3,
          z: rz + (rng() - 0.5) * 0.6 - e.nz * rng() * 0.5,
          boy,
          en: boy * (0.48 + rng() * 0.12),
          faz: rng() * 10,
          hiz: 8 + rng() * 4.5,
          salinim: 0.1 + rng() * 0.15,
        };
        grup.add(sprite);
        alevler.push(sprite);
      }
    }
  }

  if (!dumanKaynaklari.length) {
    dumanKaynaklari.push({
      x: bina.merkez?.x ?? 0,
      y: yuk * 0.7,
      z: bina.merkez?.z ?? 0,
      kat: false,
    });
  }

  // Duman pencerelerden ve catidan cikar; kaynakta koyu ve kucuk, yukarida gri ve genis.
  const dumanlar = [];
  for (let i = 0; i < DUMAN_SAYISI; i++) {
    const malz = varlik.dumanMalz.clone();
    dumanMalzemeleri.push(malz);
    const sprite = new THREE.Sprite(malz);
    const kaynak = dumanKaynaklari[Math.floor(rng() * dumanKaynaklari.length)];
    const omur = DUMAN_OMRU_SN * (0.78 + rng() * 0.44);
    sprite.userData = {
      kx: kaynak.x,
      ky: kaynak.y,
      kz: kaynak.z,
      yas: (i / DUMAN_SAYISI) * omur,
      omur,
      donus: (rng() - 0.5) * 0.55,
      aci: rng() * Math.PI * 2,
      boy0: 1.4 + rng() * 1.5,
      boy1: 13 + rng() * 17,
      yukselis: 22 + rng() * 16,
      salinim: 0.8 + rng() * 1.8,
      sapma: rng() * Math.PI * 2,
    };
    grup.add(sprite);
    dumanlar.push(sprite);
  }

  // Isik yalnizca yanan binanin kendisini aydinlatir: menzil uzarsa komsu cepheler turuncuya boyanir
  // ve direk o binalari yikik sanir (ilk denemede 70 m menzil 8 yanlis alarm uretti).
  const isik = new THREE.PointLight(0xff7a2a, 0, 18, 2);
  isik.position.set(bina.merkez?.x ?? 0, yuk * 0.6, bina.merkez?.z ?? 0);
  grup.add(isik);

  return {
    grup,
    alevler,
    dumanlar,
    isik,
    bina,
    yuk,
    baslangic: null,
    geometriler,
    dumanMalzemeleri,
    pencereMalz,
    isMalz,
  };
}

export function kur(ortak) {
  const alevDokulari = [];
  const alevMalzemeler = [];
  for (let i = 0; i < ALEV_VARYANT; i++) {
    const doku = alevDokusuUret(0x1f3a7c00 + i * 7919);
    alevDokulari.push(doku);
    alevMalzemeler.push(new THREE.SpriteMaterial({
      map: doku,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }));
  }
  const pencereDoku = pencereDokusuUret();
  const isDoku = isDokusuUret();
  for (const doku of [pencereDoku, isDoku]) {
    doku.wrapS = THREE.RepeatWrapping;
    doku.wrapT = THREE.ClampToEdgeWrapping;
  }
  const varlik = {
    alevMalzemeler,
    dumanMalz: new THREE.SpriteMaterial({
      map: dumanDokusuUret(),
      depthWrite: false,
      transparent: true,
    }),
    pencereMalz: new THREE.MeshBasicMaterial({
      map: pencereDoku,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    isMalz: new THREE.MeshBasicMaterial({
      map: isDoku,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  };
  const yanginlar = new Map();

  ortak.olay.addEventListener("yangin", (e) => {
    for (const id of e.detail) {
      const nesne = ortak.binaNesne?.get(id);
      if (!nesne || yanginlar.has(id)) continue;
      const y = yanginKur(nesne, varlik);
      ortak.sahne.add(y.grup);
      yanginlar.set(id, y);
    }
  });
  ortak.olay.addEventListener("sondu", (e) => {
    for (const id of e.detail) {
      const y = yanginlar.get(id);
      if (!y) continue;
      ortak.sahne.remove(y.grup);
      y.geometriler.forEach((g) => g.dispose());
      y.dumanMalzemeleri.forEach((m) => m.dispose());
      y.pencereMalz.dispose();
      y.isMalz.dispose();
      yanginlar.delete(id);
    }
  });

  ortak.herKare.push((dt, zaman) => {
    for (const y of yanginlar.values()) {
      if (y.baslangic === null) y.baslangic = zaman;
      // Yangin birkac saniyede buyur; ilk karede tam boy cikmasin.
      const buyume = Math.min(1, (zaman - y.baslangic) / 6);
      y.pencereMalz.opacity = 0.92 * buyume;
      y.isMalz.opacity = 0.78 * buyume;

      for (const s of y.alevler) {
        const u = s.userData;
        const titreme = 0.78 + 0.22 * Math.sin(zaman * u.hiz + u.faz) * Math.sin(zaman * u.hiz * 0.63 + u.faz * 1.7) +
          0.07 * Math.sin(zaman * 17 + u.faz * 3);
        const boy = u.boy * titreme * buyume;
        const en = u.en * (0.88 + 0.12 * Math.sin(zaman * u.hiz * 1.4 + u.faz * 2));
        s.scale.set(en, boy, 1);
        s.position.set(
          u.x + Math.sin(zaman * 2.4 + u.faz) * u.salinim * boy,
          u.y + boy * 0.46,
          u.z + Math.cos(zaman * 2.1 + u.faz * 0.7) * u.salinim * 0.5 * boy
        );
      }

      y.isik.intensity = 2500 * buyume * (0.8 + 0.2 * Math.sin(zaman * 13));

      for (const s of y.dumanlar) {
        const u = s.userData;
        u.yas += dt;
        if (u.yas >= u.omur) u.yas -= u.omur;
        const t = u.yas / u.omur;
        const yukselis = t * u.yukselis + t * t * 40;
        const ruzgarPay = t * 6 + t * t * 30;
        const genlesme = 0.4 + t * 2.6;
        s.position.set(
          u.kx + RUZGAR.x * ruzgarPay + Math.sin(zaman * 0.55 + u.sapma) * u.salinim * genlesme,
          u.ky + yukselis,
          u.kz + RUZGAR.z * ruzgarPay + Math.cos(zaman * 0.48 + u.sapma) * u.salinim * 0.7 * genlesme
        );
        const boy = (u.boy0 + (u.boy1 - u.boy0) * Math.pow(t, 0.8)) * buyume;
        s.scale.set(boy, boy, 1);
        s.material.rotation = u.aci + u.donus * u.yas;
        // Kaynakta neredeyse siyah, yukarida acik gri.
        const ton = 0.055 + Math.pow(t, 0.8) * 0.5;
        s.material.color.setRGB(ton, ton * 0.99, ton * 0.97);
        s.material.opacity = Math.min(1, t * 9) * Math.pow(1 - t, 0.85) * 0.94 * buyume;
      }
    }
  });
}
