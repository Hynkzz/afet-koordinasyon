import * as THREE from "three";
import { GONDERIM_BASLIGI } from "./sahne.js";

const DOKU_YOLU = "/sahne/varlik/doku";
const SARSINTI_SURE_SN = 8.0;
const SESSIZ_SURE_SN = 3.0;
const TOZ_SURE_SN = 12.0;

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

function temizHalka(halka) {
  const noktalar = [];
  if (!Array.isArray(halka)) return noktalar;
  for (const p of halka) {
    const son = noktalar[noktalar.length - 1];
    if (!son || Math.hypot(p.x - son.x, p.z - son.z) > 0.01) {
      noktalar.push(p);
    }
  }
  if (noktalar.length > 1) {
    const ilk = noktalar[0];
    const son = noktalar[noktalar.length - 1];
    if (Math.hypot(ilk.x - son.x, ilk.z - son.z) <= 0.01) {
      noktalar.pop();
    }
  }
  return noktalar;
}

function poligonIcinde(kontur, px, pz) {
  let ic = false;
  for (let i = 0, j = kontur.length - 1; i < kontur.length; j = i++) {
    const xi = kontur[i].x;
    const zi = kontur[i].y;
    const xj = kontur[j].x;
    const zj = kontur[j].y;
    if ((zi > pz) !== (zj > pz) && px < xi + ((pz - zi) * (xj - xi)) / (zj - zi)) {
      ic = !ic;
    }
  }
  return ic;
}

function poligonKenarMesafe(kontur, px, pz) {
  let enKucukKare = Infinity;
  for (let i = 0, j = kontur.length - 1; i < kontur.length; j = i++) {
    const ax = kontur[j].x;
    const az = kontur[j].y;
    const bx = kontur[i].x;
    const bz = kontur[i].y;
    const dx = bx - ax;
    const dz = bz - az;
    const boyKare = dx * dx + dz * dz;
    let t = boyKare > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / boyKare : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const fx = px - (ax + t * dx);
    const fz = pz - (az + t * dz);
    const mesafeKare = fx * fx + fz * fz;
    if (mesafeKare < enKucukKare) enKucukKare = mesafeKare;
  }
  return Math.sqrt(enKucukKare);
}

function sarsintiZarfi(oran) {
  if (oran <= 0 || oran >= 1) return 0;
  if (oran < 0.22) return 0.5 - 0.5 * Math.cos(Math.PI * (oran / 0.22));
  if (oran < 0.42) return 1;
  return 0.5 + 0.5 * Math.cos(Math.PI * ((oran - 0.42) / 0.58));
}

function sarsintiBildir(aktif) {
  fetch("/api/sahne/durum", {
    method: "POST",
    headers: GONDERIM_BASLIGI,
    body: JSON.stringify({ sarsinti: aktif }),
  }).catch(() => {
    // Sahne sunucudan bagimsiz aciksa ag hatasi yoksayilir.
  });
}

function molozDokusuYukle(yukleyici, ad, anizotropi, tekrar = 1) {
  const renk = yukleyici.load(`${DOKU_YOLU}/${ad}/renk.jpg`);
  const normal = yukleyici.load(`${DOKU_YOLU}/${ad}/normal.jpg`);
  const puruz = yukleyici.load(`${DOKU_YOLU}/${ad}/puruz.jpg`);
  renk.colorSpace = THREE.SRGBColorSpace;
  for (const doku of [renk, normal, puruz]) {
    doku.wrapS = THREE.RepeatWrapping;
    doku.wrapT = THREE.RepeatWrapping;
    doku.repeat.set(tekrar, tekrar);
    doku.anisotropy = anizotropi;
  }
  return { renk, normal, puruz };
}

function ucgenKutuUvAta(geo, olcek) {
  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2), cy = pos.getY(i + 2), cz = pos.getZ(i + 2);
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nx = Math.abs(e1y * e2z - e1z * e2y);
    const ny = Math.abs(e1z * e2x - e1x * e2z);
    const nz = Math.abs(e1x * e2y - e1y * e2x);

    for (let k = 0; k < 3; k++) {
      const vx = pos.getX(i + k);
      const vy = pos.getY(i + k);
      const vz = pos.getZ(i + k);
      if (ny >= nx && ny >= nz) {
        uv[(i + k) * 2] = vx * olcek;
        uv[(i + k) * 2 + 1] = vz * olcek;
      } else if (nx >= nz) {
        uv[(i + k) * 2] = vz * olcek;
        uv[(i + k) * 2 + 1] = vy * olcek;
      } else {
        uv[(i + k) * 2] = vx * olcek;
        uv[(i + k) * 2 + 1] = vy * olcek;
      }
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

// Ayni kosede bulusan ucgen tepeleri ortak tablodan kaydirilir ki yuzeyde yirtik acilmasin.
function kayaGeometrileriOlustur() {
  const oranlar = [
    { x: 1.0, y: 0.72, z: 0.88, keskinlik: 0.24 },
    { x: 0.94, y: 0.64, z: 1.06, keskinlik: 0.28 },
    { x: 1.18, y: 0.34, z: 0.92, keskinlik: 0.2 },
    { x: 1.26, y: 0.46, z: 0.54, keskinlik: 0.22 },
  ];

  return oranlar.map((oran, sira) => {
    const rng = rastgeleUret(0x51a7c301 + sira * 7919);
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const pos = geo.getAttribute("position");

    const duzlemler = [];
    for (let d = 0; d < 5; d++) {
      const teta = rng() * Math.PI * 2;
      const fi = Math.acos(2 * rng() - 1);
      duzlemler.push({
        dx: Math.sin(fi) * Math.cos(teta),
        dy: Math.cos(fi),
        dz: Math.sin(fi) * Math.sin(teta),
        esik: 0.42 + rng() * 0.3,
        basinc: 0.35 + rng() * 0.25,
      });
    }

    const koseTablosu = new Map();
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const anahtar = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
      let yeni = koseTablosu.get(anahtar);
      if (!yeni) {
        let r = 1 + (rng() - 0.5) * 2 * oran.keskinlik;
        for (const p of duzlemler) {
          const izdusum = x * p.dx + y * p.dy + z * p.dz;
          if (izdusum > p.esik) {
            r -= (izdusum - p.esik) * p.basinc;
          }
        }
        r = Math.max(0.48, r);
        yeni = [
          x * r * oran.x + (rng() - 0.5) * 0.08,
          y * r * oran.y + (rng() - 0.5) * 0.06,
          z * r * oran.z + (rng() - 0.5) * 0.08,
        ];
        koseTablosu.set(anahtar, yeni);
      }
      pos.setXYZ(i, yeni[0], yeni[1], yeni[2]);
      if (yeni[0] < minX) minX = yeni[0];
      if (yeni[0] > maxX) maxX = yeni[0];
      if (yeni[1] < minY) minY = yeni[1];
      if (yeni[1] > maxY) maxY = yeni[1];
      if (yeni[2] < minZ) minZ = yeni[2];
      if (yeni[2] > maxZ) maxZ = yeni[2];
    }

    // Birim geometri capi 1 m'ye olceklenir ki ornek olcegi dogrudan metre cinsinden boyutu versin.
    const mx = (minX + maxX) * 0.5;
    const my = (minY + maxY) * 0.5;
    const mz = (minZ + maxZ) * 0.5;
    const enBuyukBoy = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.01);
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(
        i,
        (pos.getX(i) - mx) / enBuyukBoy,
        (pos.getY(i) - my) / enBuyukBoy,
        (pos.getZ(i) - mz) / enBuyukBoy
      );
    }

    ucgenKutuUvAta(geo, 1.35);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  });
}

function tozDokusuOlustur() {
  const tuval = document.createElement("canvas");
  tuval.width = 128;
  tuval.height = 128;
  const ctx = tuval.getContext("2d");

  const merkezler = [
    { x: 64, y: 64, r: 60, a: 0.55 },
    { x: 52, y: 60, r: 44, a: 0.3 },
    { x: 76, y: 68, r: 42, a: 0.28 },
  ];
  for (const m of merkezler) {
    const grad = ctx.createRadialGradient(m.x, m.y, 2, m.x, m.y, m.r);
    grad.addColorStop(0, `rgba(208, 200, 188, ${m.a})`);
    grad.addColorStop(0.45, `rgba(196, 188, 176, ${m.a * 0.55})`);
    grad.addColorStop(1, "rgba(186, 178, 166, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }

  const doku = new THREE.CanvasTexture(tuval);
  doku.colorSpace = THREE.SRGBColorSpace;
  return doku;
}

function tabanVerisiHazirla(halka, mx, mz) {
  const noktalar = temizHalka(halka);
  let kontur = noktalar.map((p) => new THREE.Vector2(p.x - mx, p.z - mz));
  if (kontur.length < 3) {
    kontur = [];
    for (let i = 0; i < 6; i++) {
      const aci = (i / 6) * Math.PI * 2;
      kontur.push(new THREE.Vector2(Math.cos(aci) * 3.5, Math.sin(aci) * 3.5));
    }
  }

  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const p of kontur) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minZ) minZ = p.y;
    if (p.y > maxZ) maxZ = p.y;
  }

  const ucgenler = [];
  let toplamAlan = 0;
  const indisler = THREE.ShapeUtils.triangulateShape(kontur, []);
  for (const [a, b, c] of indisler) {
    const pa = kontur[a];
    const pb = kontur[b];
    const pc = kontur[c];
    const alan = Math.abs((pb.x - pa.x) * (pc.y - pa.y) - (pc.x - pa.x) * (pb.y - pa.y)) * 0.5;
    if (alan <= 1e-3) continue;
    // Icbukey ayak izlerinde olasi dis kopru ucgenlerini elemek icin agirlik merkezi kontrol edilir.
    const cx = (pa.x + pb.x + pc.x) / 3;
    const cz = (pa.y + pb.y + pc.y) / 3;
    if (kontur.length > 3 && !poligonIcinde(kontur, cx, cz)) continue;
    toplamAlan += alan;
    ucgenler.push({ pa, pb, pc, alan, birikimli: toplamAlan });
  }

  if (!ucgenler.length) {
    const p0 = new THREE.Vector2(minX, minZ);
    const p1 = new THREE.Vector2(maxX, minZ);
    const p2 = new THREE.Vector2(maxX, maxZ);
    const p3 = new THREE.Vector2(minX, maxZ);
    const alan = Math.max(0.5, (maxX - minX) * (maxZ - minZ) * 0.5);
    ucgenler.push({ pa: p0, pb: p1, pc: p2, alan, birikimli: alan });
    ucgenler.push({ pa: p0, pb: p2, pc: p3, alan, birikimli: alan * 2 });
    toplamAlan = alan * 2;
  }

  const kenarlar = [];
  let toplamCevre = 0;
  for (let i = 0; i < kontur.length; i++) {
    const a = kontur[i];
    const b = kontur[(i + 1) % kontur.length];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const boy = Math.hypot(dx, dz);
    if (boy <= 1e-3) continue;
    let nx = -dz / boy;
    let nz = dx / boy;
    const ox = (a.x + b.x) * 0.5;
    const oz = (a.y + b.y) * 0.5;
    if (poligonIcinde(kontur, ox + nx * 0.06, oz + nz * 0.06)) {
      nx = -nx;
      nz = -nz;
    }
    toplamCevre += boy;
    kenarlar.push({ ax: a.x, az: a.y, bx: b.x, bz: b.y, nx, nz, boy, birikimli: toplamCevre });
  }

  const yaricap = Math.max(2.5, Math.sqrt(Math.max(toplamAlan, 4) / Math.PI) * 1.08);
  return {
    kontur,
    ucgenler,
    toplamAlan,
    kenarlar,
    toplamCevre,
    kutu: { minX, maxX, minZ, maxZ },
    yaricap,
  };
}

function ucgenleriBol(ucgenler, hedefKenar, maksAdet, rng) {
  const liste = ucgenler.map((u) => ({ pa: u.pa, pb: u.pb, pc: u.pc }));
  while (liste.length < maksAdet) {
    let secilenIdx = -1;
    let enUzun = hedefKenar;
    let enUzunKenar = 0;

    for (let i = 0; i < liste.length; i++) {
      const u = liste[i];
      const d0 = Math.hypot(u.pb.x - u.pa.x, u.pb.y - u.pa.y);
      const d1 = Math.hypot(u.pc.x - u.pb.x, u.pc.y - u.pb.y);
      const d2 = Math.hypot(u.pa.x - u.pc.x, u.pa.y - u.pc.y);
      const maks = Math.max(d0, d1, d2);
      if (maks > enUzun) {
        enUzun = maks;
        secilenIdx = i;
        enUzunKenar = d0 >= d1 && d0 >= d2 ? 0 : d1 >= d2 ? 1 : 2;
      }
    }

    if (secilenIdx < 0) break;
    const u = liste[secilenIdx];
    const t = 0.42 + rng() * 0.16;
    let a, b, c;
    if (enUzunKenar === 0) {
      a = u.pa; b = u.pb; c = u.pc;
    } else if (enUzunKenar === 1) {
      a = u.pb; b = u.pc; c = u.pa;
    } else {
      a = u.pc; b = u.pa; c = u.pb;
    }
    const orta = new THREE.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    liste.splice(secilenIdx, 1, { pa: a, pb: orta, pc: c }, { pa: orta, pb: b, pc: c });
  }
  return liste;
}

function tabanNoktasiSec(ucgenler, toplamAlan, rng) {
  if (!ucgenler.length || toplamAlan <= 0) {
    const aci = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 3;
    return { x: Math.cos(aci) * r, z: Math.sin(aci) * r };
  }
  const hedef = rng() * toplamAlan;
  let secilen = ucgenler[ucgenler.length - 1];
  for (let i = 0; i < ucgenler.length; i++) {
    if (hedef <= ucgenler[i].birikimli) {
      secilen = ucgenler[i];
      break;
    }
  }
  const r1 = Math.sqrt(rng());
  const r2 = rng();
  const w0 = 1 - r1;
  const w1 = r1 * (1 - r2);
  const w2 = r1 * r2;
  return {
    x: w0 * secilen.pa.x + w1 * secilen.pb.x + w2 * secilen.pc.x,
    z: w0 * secilen.pa.y + w1 * secilen.pb.y + w2 * secilen.pc.y,
  };
}

function kenarSec(kenarlar, toplamCevre, rng) {
  if (!kenarlar.length || toplamCevre <= 0) return null;
  const hedef = rng() * toplamCevre;
  for (let i = 0; i < kenarlar.length; i++) {
    if (hedef <= kenarlar[i].birikimli) return kenarlar[i];
  }
  return kenarlar[kenarlar.length - 1];
}

function puruzluGurultu(x, z, faz1, faz2, faz3) {
  const n1 = Math.sin(x * 0.21 + z * 0.14 + faz1) * Math.cos(z * 0.19 - x * 0.12 + faz2);
  const n2 = Math.sin(x * 0.47 - z * 0.39 + faz2) * 0.55;
  const n3 = Math.cos(x * 0.93 + z * 0.81 + faz3) * 0.3;
  return (n1 + n2 + n3) / 1.85;
}

function etekMesafesiAl(bazEtek, aci, faz1, faz2, faz3) {
  const dalga =
    0.52 * Math.sin(aci * 2 + faz1) +
    0.34 * Math.cos(aci * 3 - faz2) +
    0.22 * Math.sin(aci * 5 + faz3);
  return THREE.MathUtils.clamp(bazEtek + dalga * 0.85, 2.0, 6.0);
}

// Kat tabani tek bir duz ucgen olarak kalmasin diye alt bolgelere ayrilip koseleri kirpilmis beton plakalara bolunur.
function kirikKatGeoOlustur(
  parcaUcgenler,
  ilkBoy,
  hedefOlcekX,
  hedefOlcekY,
  hedefOlcekZ,
  hedefRotX,
  hedefRotZ,
  enkazYukseklik,
  mx,
  mz,
  rng
) {
  const konumlar = [];
  const uvler = [];
  const ustUcgenler = [];
  const dokuOlcek = 2.4;
  const egimSinir = Math.max(0.55, enkazYukseklik * 0.28);

  function koseEkle(x, y, z, u, v) {
    konumlar.push(x, y, z);
    uvler.push(u, v);
  }

  for (const parca of parcaUcgenler) {
    let a = parca.pa;
    let b = parca.pb;
    let c = parca.pc;
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) {
      const gecici = b;
      b = c;
      c = gecici;
    }

    const u0 = 0.12 + rng() * 0.13;
    const u1 = 0.12 + rng() * 0.13;
    const u2 = 0.12 + rng() * 0.13;
    const u3 = 0.12 + rng() * 0.13;
    const u4 = 0.12 + rng() * 0.13;
    const u5 = 0.12 + rng() * 0.13;

    const ham = [
      { x: a.x + (c.x - a.x) * u0, z: a.y + (c.y - a.y) * u0 },
      { x: a.x + (b.x - a.x) * u1, z: a.y + (b.y - a.y) * u1 },
      { x: b.x + (a.x - b.x) * u2, z: b.y + (a.y - b.y) * u2 },
      { x: b.x + (c.x - b.x) * u3, z: b.y + (c.y - b.y) * u3 },
      { x: c.x + (b.x - c.x) * u4, z: c.y + (b.y - c.y) * u4 },
      { x: c.x + (a.x - c.x) * u5, z: c.y + (a.y - c.y) * u5 },
    ];

    let cx = 0;
    let cz = 0;
    for (const p of ham) {
      cx += p.x;
      cz += p.z;
    }
    cx /= 6;
    cz /= 6;

    // Genis ayak izlerinde kuresel egimin tek ucu asiri yukseltmesi yerel basamaklama ile dengelenir.
    const kureselY = -cz * hedefOlcekZ * Math.sin(hedefRotX) + cx * hedefOlcekX * Math.sin(hedefRotZ);
    const dengeY = THREE.MathUtils.clamp(kureselY, -egimSinir, egimSinir) - kureselY;
    const basamakY = (rng() - 0.5) * Math.min(0.75, enkazYukseklik * 0.28);
    const yerelEgimX = (rng() - 0.5) * 0.34;
    const yerelEgimZ = (rng() - 0.5) * 0.34;
    const icCekme = 0.87 + rng() * 0.09;

    const ust = [];
    const alt = [];
    for (let k = 0; k < 6; k++) {
      const x = cx + (ham[k].x - cx) * icCekme;
      const z = cz + (ham[k].z - cz) * icCekme;
      const dunyaSapmaY =
        dengeY +
        basamakY +
        (x - cx) * yerelEgimX +
        (z - cz) * yerelEgimZ +
        (rng() - 0.5) * 0.05;
      const ekY = dunyaSapmaY / Math.max(hedefOlcekY, 0.1);
      ust.push({ x, y: ilkBoy + ekY, z });
      alt.push({ x, y: ekY, z });
    }

    for (let k = 1; k < 5; k++) {
      const p0 = ust[0];
      const p1 = ust[k];
      const p2 = ust[k + 1];
      koseEkle(p0.x, p0.y, p0.z, (mx + p0.x) / dokuOlcek, (mz + p0.z) / dokuOlcek);
      koseEkle(p1.x, p1.y, p1.z, (mx + p1.x) / dokuOlcek, (mz + p1.z) / dokuOlcek);
      koseEkle(p2.x, p2.y, p2.z, (mx + p2.x) / dokuOlcek, (mz + p2.z) / dokuOlcek);
      ustUcgenler.push([p0, p1, p2]);

      const b0 = alt[0];
      const b1 = alt[k + 1];
      const b2 = alt[k];
      koseEkle(b0.x, b0.y, b0.z, (mx + b0.x) / dokuOlcek, (mz + b0.z) / dokuOlcek);
      koseEkle(b1.x, b1.y, b1.z, (mx + b1.x) / dokuOlcek, (mz + b1.z) / dokuOlcek);
      koseEkle(b2.x, b2.y, b2.z, (mx + b2.x) / dokuOlcek, (mz + b2.z) / dokuOlcek);
    }

    for (let k = 0; k < 6; k++) {
      const s = (k + 1) % 6;
      const uA = ust[k];
      const uB = ust[s];
      const aA = alt[k];
      const aB = alt[s];
      const kenarBoy = Math.hypot(uB.x - uA.x, uB.z - uA.z) / dokuOlcek;
      const yukBoy = (ilkBoy * hedefOlcekY) / dokuOlcek;

      koseEkle(uA.x, uA.y, uA.z, 0, yukBoy);
      koseEkle(aA.x, aA.y, aA.z, 0, 0);
      koseEkle(aB.x, aB.y, aB.z, kenarBoy, 0);

      koseEkle(uA.x, uA.y, uA.z, 0, yukBoy);
      koseEkle(aB.x, aB.y, aB.z, kenarBoy, 0);
      koseEkle(uB.x, uB.y, uB.z, kenarBoy, yukBoy);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(konumlar, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvler, 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return { geo, ustUcgenler };
}

function tepeMeshOlustur(kontur, kutu, yaricap, enkazYukseklik, bazEtek, tepeMalz, mx, mz, rng) {
  const maksEtek = Math.min(6.0, bazEtek + 1.0);
  const pay = maksEtek + 0.9;
  const minX = kutu.minX - pay;
  const maxX = kutu.maxX + pay;
  const minZ = kutu.minZ - pay;
  const maxZ = kutu.maxZ + pay;
  const gen = Math.max(4, maxX - minX);
  const der = Math.max(4, maxZ - minZ);
  const ortaX = (minX + maxX) * 0.5;
  const ortaZ = (minZ + maxZ) * 0.5;

  const segX = THREE.MathUtils.clamp(Math.round(gen / 1.15), 20, 40);
  const segZ = THREE.MathUtils.clamp(Math.round(der / 1.15), 20, 40);

  const geo = new THREE.PlaneGeometry(gen, der, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  const renk = new Float32Array(pos.count * 3);
  const yukseklikDizi = new Float32Array(pos.count);

  const faz1 = rng() * Math.PI * 2;
  const faz2 = rng() * Math.PI * 2;
  const faz3 = rng() * Math.PI * 2;
  const zirveBoy = enkazYukseklik * 0.62;
  const sinirBoy = zirveBoy * 0.44;
  const icOlcek = Math.max(1.5, yaricap * 0.46);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + ortaX;
    const z = pos.getZ(i) + ortaZ;
    const icinde = poligonIcinde(kontur, x, z);
    const kenarMesafe = poligonKenarMesafe(kontur, x, z);
    const aci = Math.atan2(z, x);
    const yerelEtek = etekMesafesiAl(bazEtek, aci, faz1, faz2, faz3);
    const gurultu = puruzluGurultu(x, z, faz1, faz2, faz3);

    let y;
    let kirOrani;
    if (icinde) {
      const t = Math.min(1, kenarMesafe / icOlcek);
      const yumusak = t * t * (3 - 2 * t);
      const bazY = sinirBoy + (zirveBoy - sinirBoy) * yumusak;
      y = Math.max(0.08, bazY * (1 + 0.27 * gurultu));
      kirOrani = 0.25 + (1 - yumusak) * 0.35 - gurultu * 0.18;
    } else if (kenarMesafe < yerelEtek) {
      const t = kenarMesafe / yerelEtek;
      const profil = (1 - t) * (1 - t) * (1 + 0.55 * t);
      y = Math.max(0.012 * (1 - t), sinirBoy * profil * (1 + 0.28 * gurultu * (1 - t * 0.5)));
      kirOrani = 0.52 + t * 0.38 - gurultu * 0.12;
    } else {
      // Etek disindaki tepe koseleri opak asfalt zeminin altina gomulerek kare kenar gorunumu engellenir.
      const dis = Math.min(1, (kenarMesafe - yerelEtek) / 0.85);
      y = -0.02 - 0.08 * dis;
      kirOrani = 0.88;
    }

    pos.setXYZ(i, x, y, z);
    yukseklikDizi[i] = Math.max(0, y);

    uv[i * 2] = (mx + x) / 2.2;
    uv[i * 2 + 1] = (mz + z) / 2.2;

    const k = THREE.MathUtils.clamp(kirOrani, 0, 1);
    const bazGri = THREE.MathUtils.lerp(0.76, 0.22, k);
    renk[i * 3] = bazGri * THREE.MathUtils.lerp(0.98, 1.16, k);
    renk[i * 3 + 1] = bazGri * THREE.MathUtils.lerp(1.0, 1.0, k);
    renk[i * 3 + 2] = bazGri * THREE.MathUtils.lerp(1.02, 0.8, k);
  }

  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(renk, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, tepeMalz);
  mesh.position.set(mx, -0.1, mz);
  mesh.scale.set(1, 0.01, 1);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return {
    mesh,
    faz1,
    faz2,
    faz3,
    harita: { minX, minZ, gen, der, segX, segZ, dizi: yukseklikDizi },
  };
}

function haritaYukseklikOku(harita, x, z) {
  const fx = THREE.MathUtils.clamp(((x - harita.minX) / harita.gen) * harita.segX, 0, harita.segX);
  const fz = THREE.MathUtils.clamp(((z - harita.minZ) / harita.der) * harita.segZ, 0, harita.segZ);
  const ix0 = Math.floor(fx);
  const iz0 = Math.floor(fz);
  const ix1 = Math.min(harita.segX, ix0 + 1);
  const iz1 = Math.min(harita.segZ, iz0 + 1);
  const tx = fx - ix0;
  const tz = fz - iz0;
  const s = harita.segX + 1;
  const h00 = harita.dizi[iz0 * s + ix0];
  const h10 = harita.dizi[iz0 * s + ix1];
  const h01 = harita.dizi[iz1 * s + ix0];
  const h11 = harita.dizi[iz1 * s + ix1];
  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * tz;
}

function haritaUcgenYaz(harita, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const payda = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(payda) < 1e-6) return;

  const uMinX = Math.min(ax, bx, cx);
  const uMaxX = Math.max(ax, bx, cx);
  const uMinZ = Math.min(az, bz, cz);
  const uMaxZ = Math.max(az, bz, cz);

  const ix0 = Math.max(0, Math.floor(((uMinX - harita.minX) / harita.gen) * harita.segX));
  const ix1 = Math.min(harita.segX, Math.ceil(((uMaxX - harita.minX) / harita.gen) * harita.segX));
  const iz0 = Math.max(0, Math.floor(((uMinZ - harita.minZ) / harita.der) * harita.segZ));
  const iz1 = Math.min(harita.segZ, Math.ceil(((uMaxZ - harita.minZ) / harita.der) * harita.segZ));
  const satir = harita.segX + 1;

  for (let iz = iz0; iz <= iz1; iz++) {
    const gz = harita.minZ + (iz / harita.segZ) * harita.der;
    for (let ix = ix0; ix <= ix1; ix++) {
      const gx = harita.minX + (ix / harita.segX) * harita.gen;
      const w0 = ((bz - cz) * (gx - cx) + (cx - bx) * (gz - cz)) / payda;
      const w1 = ((cz - az) * (gx - cx) + (ax - cx) * (gz - cz)) / payda;
      const w2 = 1 - w0 - w1;
      if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
        const y = w0 * ay + w1 * by + w2 * cy;
        const idx = iz * satir + ix;
        if (y > harita.dizi[idx]) harita.dizi[idx] = y;
      }
    }
  }
}

export function kur(ortak) {
  if (!ortak.enkaz) ortak.enkaz = new Map();

  const yukleyici = new THREE.TextureLoader();
  const anizotropi = Math.min(ortak.renderer.capabilities.getMaxAnisotropy(), 8);
  const catlakDoku = molozDokusuYukle(yukleyici, "cracked_concrete", anizotropi, 1);
  const cakilDoku = molozDokusuYukle(yukleyici, "gravel_concrete", anizotropi, 1);

  // Dokularin sicak kahve tonunu sahnedeki sari gunes isigi altinda gercek beton grisine dengelemek icin soguk gri carpan kullanilir.
  const kayaMalzemeleri = [
    new THREE.MeshStandardMaterial({
      map: catlakDoku.renk,
      normalMap: catlakDoku.normal,
      roughnessMap: catlakDoku.puruz,
      color: 0xa8bed8,
      roughness: 0.93,
      metalness: 0.0,
    }),
    new THREE.MeshStandardMaterial({
      map: cakilDoku.renk,
      normalMap: cakilDoku.normal,
      roughnessMap: cakilDoku.puruz,
      color: 0x9eb3cc,
      roughness: 0.96,
      metalness: 0.0,
    }),
  ];

  const tabliyeMalzemeleri = [
    new THREE.MeshStandardMaterial({
      map: catlakDoku.renk,
      normalMap: catlakDoku.normal,
      roughnessMap: catlakDoku.puruz,
      color: 0x90a5be,
      roughness: 0.94,
      metalness: 0.0,
    }),
    new THREE.MeshStandardMaterial({
      map: catlakDoku.renk,
      normalMap: catlakDoku.normal,
      roughnessMap: catlakDoku.puruz,
      color: 0x78899c,
      roughness: 0.95,
      metalness: 0.0,
    }),
    new THREE.MeshStandardMaterial({
      map: cakilDoku.renk,
      normalMap: cakilDoku.normal,
      roughnessMap: cakilDoku.puruz,
      color: 0xa4bad4,
      roughness: 0.95,
      metalness: 0.0,
    }),
  ];

  const tepeMalzemesi = new THREE.MeshStandardMaterial({
    map: cakilDoku.renk,
    normalMap: cakilDoku.normal,
    roughnessMap: cakilDoku.puruz,
    color: 0x9ab0c9,
    vertexColors: true,
    roughness: 0.97,
    metalness: 0.0,
  });

  const kayaGeolar = kayaGeometrileriOlustur();
  const tozDoku = tozDokusuOlustur();

  const aktifYikimlar = new Map();
  const yerlesmisEnkazlar = new Map();
  const aktifTozlar = new Map();
  const salinimBilgisi = new Map();
  const bekleyenIdler = new Set();

  let sarsintiAktif = false;
  let sarsintiGecen = 0;
  let sessizGecen = Infinity;
  const oncekiKameraSapma = new THREE.Vector3();

  const geciciKonum = new THREE.Vector3();
  const geciciEuler = new THREE.Euler();
  const geciciKuat = new THREE.Quaternion();
  const geciciOlcek = new THREE.Vector3();
  const geciciMatris = new THREE.Matrix4();
  const geciciRenk = new THREE.Color();
  const geciciV0 = new THREE.Vector3();
  const geciciV1 = new THREE.Vector3();
  const geciciV2 = new THREE.Vector3();

  function salinimAl(id, bina) {
    let bilgi = salinimBilgisi.get(id);
    if (!bilgi) {
      const boy = Math.max(Number(bina.yukseklik) || 3, 1.5);
      const ozet = metinOzeti(String(id));
      bilgi = {
        faz: (ozet % 6283) / 1000,
        frekans: 16 / Math.sqrt(Math.max(boy, 4)),
        genlik: Math.min(boy * 0.0012, 0.032),
      };
      salinimBilgisi.set(id, bilgi);
    }
    return bilgi;
  }

  function tumSalinimlariSifirla() {
    if (!ortak.binaNesne) return;
    for (const kayit of ortak.binaNesne.values()) {
      kayit.grup.rotation.set(0, 0, 0);
    }
  }

  function tozTemizle(id) {
    const toz = aktifTozlar.get(id);
    if (!toz) return;
    ortak.sahne.remove(toz.grup);
    toz.malzeme.dispose();
    aktifTozlar.delete(id);
  }

  function enkazNesneleriniKaldir(paket) {
    if (!paket) return;
    if (paket.tepeMesh) {
      ortak.sahne.remove(paket.tepeMesh);
      paket.tepeMesh.geometry.dispose();
    }
    if (paket.kayaMeshler) {
      for (const m of paket.kayaMeshler) {
        ortak.sahne.remove(m);
        m.dispose();
      }
    }
    if (paket.dilimler) {
      for (const d of paket.dilimler) {
        if (d.ilkGeo) d.mesh.geometry = d.ilkGeo;
        if (d.ilkMalz) d.mesh.material = d.ilkMalz;
        if (d.kirikGeo) d.kirikGeo.dispose();
      }
    }
  }

  function molozTemizle(id) {
    const yerlesmis = yerlesmisEnkazlar.get(id);
    if (yerlesmis) {
      enkazNesneleriniKaldir(yerlesmis);
      yerlesmisEnkazlar.delete(id);
    }
    const aktif = aktifYikimlar.get(id);
    if (aktif) {
      enkazNesneleriniKaldir(aktif);
      aktifYikimlar.delete(id);
    }
  }

  function yikimPlanla(id, kayit) {
    if (aktifYikimlar.has(id) || ortak.enkaz.has(id)) return;

    const tohum = metinOzeti(String(id));
    const rng = rastgeleUret(tohum);
    const { bina, katlar, cati } = kayit;
    const mx = bina.merkez.x;
    const mz = bina.merkez.z;
    const orijinalBoy = Math.max(Number(bina.yukseklik) || 3, 1.5);

    const enkazOrani = 0.2 + rng() * 0.16;
    const enkazYukseklik = orijinalBoy * enkazOrani;
    const maksYiginY = Math.min(orijinalBoy * 0.39, enkazYukseklik * 1.1);
    const sure = 2.1 + rng() * 1.5;
    const gecikme = sarsintiAktif && sarsintiGecen < 1.2 ? 0.25 + rng() * 0.55 : rng() * 0.15;

    const taban = tabanVerisiHazirla(bina.halka, mx, mz);
    const { kontur, ucgenler, toplamAlan, kenarlar, toplamCevre, kutu, yaricap } = taban;
    const bazEtek = THREE.MathUtils.clamp(2.2 + orijinalBoy * 0.14 + rng() * 1.6, 2.3, 5.4);

    const tepe = tepeMeshOlustur(
      kontur,
      kutu,
      yaricap,
      enkazYukseklik,
      bazEtek,
      tepeMalzemesi,
      mx,
      mz,
      rng
    );
    ortak.sahne.add(tepe.mesh);

    const parcaMeshler = cati ? [...katlar, cati] : [...katlar];
    const n = parcaMeshler.length;
    const anaYon = rng() * Math.PI * 2;
    const maksKayma = THREE.MathUtils.clamp(yaricap * 0.22, 0.75, 2.6);
    let egimYonu = rng() * Math.PI * 2;

    const hedefParcaKenar = THREE.MathUtils.clamp(yaricap * 0.62, 3.6, 5.8);
    const maksAltUcgen = THREE.MathUtils.clamp(Math.round(toplamAlan / 14), 6, 16);

    const dilimler = [];
    for (let i = 0; i < n; i++) {
      const mesh = parcaMeshler[i];
      const catiMi = cati && mesh === cati;
      const ilkY = mesh.userData.ilkY ?? 0;
      const ilkBoy = Math.max(mesh.userData.yukseklik || 1, 0.15);
      const ilkGeo = mesh.userData.ilkGeo || mesh.geometry;
      const ilkMalz = mesh.userData.ilkMalz || mesh.material;
      mesh.userData.ilkGeo = ilkGeo;
      mesh.userData.ilkMalz = ilkMalz;

      const hedefOlcekY = catiMi ? 1.05 + rng() * 0.35 : 0.22 + rng() * 0.07;
      const hedefOlcekX = catiMi ? 0.66 + rng() * 0.16 : 0.76 + rng() * 0.15;
      const hedefOlcekZ = catiMi ? 0.66 + rng() * 0.16 : 0.76 + rng() * 0.15;
      const yeniBoy = ilkBoy * hedefOlcekY;

      const kademe = n > 1 ? i / (n - 1) : 0.5;
      const yiginTavan = Math.max(yeniBoy + 0.15, enkazYukseklik * (catiMi ? 0.76 : 0.86) - yeniBoy);
      let hedefY = enkazYukseklik * 0.08 + kademe * Math.max(0.05, yiginTavan - enkazYukseklik * 0.08);
      hedefY += (rng() - 0.5) * Math.min(0.28, enkazYukseklik * 0.1);

      const suruklenme = ((i + 1) / n) * maksKayma * (0.45 + rng() * 0.45);
      const hedefX = Math.cos(anaYon) * suruklenme + (rng() - 0.5) * maksKayma * 0.95;
      const hedefZ = Math.sin(anaYon) * suruklenme + (rng() - 0.5) * maksKayma * 0.95;

      egimYonu += 2.05 + rng() * 1.25;
      const egimDerece = 5 + rng() * 20;
      const egimRad = THREE.MathUtils.degToRad(egimDerece);
      const hedefRotX = Math.cos(egimYonu) * egimRad;
      const hedefRotZ = Math.sin(egimYonu) * egimRad;
      const hedefRotY = (rng() - 0.5) * 0.28;

      const bolunmus = ucgenleriBol(ucgenler, hedefParcaKenar, maksAltUcgen, rng);
      const { geo: kirikGeo, ustUcgenler } = kirikKatGeoOlustur(
        bolunmus,
        ilkBoy,
        hedefOlcekX,
        hedefOlcekY,
        hedefOlcekZ,
        hedefRotX,
        hedefRotZ,
        enkazYukseklik,
        mx,
        mz,
        rng
      );

      geciciKonum.set(hedefX, hedefY, hedefZ);
      geciciEuler.set(hedefRotX, hedefRotY, hedefRotZ);
      geciciKuat.setFromEuler(geciciEuler);
      geciciOlcek.set(hedefOlcekX, hedefOlcekY, hedefOlcekZ);
      geciciMatris.compose(geciciKonum, geciciKuat, geciciOlcek);

      const kirikPos = kirikGeo.getAttribute("position");
      let enYuksekY = -Infinity;
      for (let v = 0; v < kirikPos.count; v++) {
        geciciV0.set(kirikPos.getX(v), kirikPos.getY(v), kirikPos.getZ(v)).applyMatrix4(geciciMatris);
        if (geciciV0.y > enYuksekY) enYuksekY = geciciV0.y;
      }
      const katTavanSinir = maksYiginY * 0.94;
      if (enYuksekY > katTavanSinir) {
        hedefY -= enYuksekY - katTavanSinir;
        geciciKonum.set(hedefX, hedefY, hedefZ);
        geciciMatris.compose(geciciKonum, geciciKuat, geciciOlcek);
      }

      for (const [p0, p1, p2] of ustUcgenler) {
        geciciV0.set(p0.x, p0.y, p0.z).applyMatrix4(geciciMatris);
        geciciV1.set(p1.x, p1.y, p1.z).applyMatrix4(geciciMatris);
        geciciV2.set(p2.x, p2.y, p2.z).applyMatrix4(geciciMatris);
        haritaUcgenYaz(
          tepe.harita,
          geciciV0.x, geciciV0.y, geciciV0.z,
          geciciV1.x, geciciV1.y, geciciV1.z,
          geciciV2.x, geciciV2.y, geciciV2.z
        );
      }

      const enkazMalz = tabliyeMalzemeleri[(tohum + i) % tabliyeMalzemeleri.length];
      const baslaOran = (i / (n + 1)) * 0.34;
      const bitisOran = 0.54 + (i / Math.max(n - 1, 1)) * 0.46;

      dilimler.push({
        mesh,
        ilkY,
        ilkGeo,
        ilkMalz,
        kirikGeo,
        enkazMalz,
        malzDegisti: false,
        geoDegisti: false,
        hedefX,
        hedefY,
        hedefZ,
        hedefOlcekX,
        hedefOlcekY,
        hedefOlcekZ,
        hedefRotX,
        hedefRotY,
        hedefRotZ,
        baslaOran,
        bitisOran,
      });
    }

    const bazAdet = Math.round(THREE.MathUtils.clamp(165 + Math.sqrt(Math.max(toplamAlan, 20)) * 7, 165, 275));
    const parcaSayisi = THREE.MathUtils.clamp(bazAdet + Math.floor((rng() - 0.5) * 32), 155, 295);
    const maksParcaBoy = THREE.MathUtils.clamp(Math.min(2.5, yaricap * 0.55), 0.9, 2.5);
    const kovalar = kayaGeolar.map(() => []);

    for (let k = 0; k < parcaSayisi; k++) {
      const zar = rng();
      const tip = zar < 0.34 ? 0 : zar < 0.62 ? 1 : zar < 0.84 ? 2 : 3;

      let hedefX = 0;
      let hedefZ = 0;
      let etekteMi = false;
      let disOran = 0;

      if (rng() < 0.72 || !kenarlar.length) {
        const aday1 = tabanNoktasiSec(ucgenler, toplamAlan, rng);
        const aday2 = tabanNoktasiSec(ucgenler, toplamAlan, rng);
        const h1 = haritaYukseklikOku(tepe.harita, aday1.x, aday1.z);
        const h2 = haritaYukseklikOku(tepe.harita, aday2.x, aday2.z);
        const yuksek = h2 > h1 ? aday2 : aday1;
        const alcak = h2 > h1 ? aday1 : aday2;
        const secilen = rng() < 0.78 ? yuksek : alcak;
        hedefX = secilen.x + (rng() - 0.5) * 1.1;
        hedefZ = secilen.z + (rng() - 0.5) * 1.1;
      } else {
        etekteMi = true;
        const kenar = kenarSec(kenarlar, toplamCevre, rng);
        const tKenar = rng();
        const kx = kenar.ax + (kenar.bx - kenar.ax) * tKenar;
        const kz = kenar.az + (kenar.bz - kenar.az) * tKenar;
        const yerelEtek = etekMesafesiAl(bazEtek, Math.atan2(kz, kx), tepe.faz1, tepe.faz2, tepe.faz3);
        disOran = Math.pow(rng(), 1.35);
        const disMesafe = -0.35 + disOran * (yerelEtek + 0.15);
        const teget = (rng() - 0.5) * 1.5;
        hedefX = kx + kenar.nx * disMesafe - kenar.nz * teget;
        hedefZ = kz + kenar.nz * disMesafe + kenar.nx * teget;
      }

      const ustSinir = etekteMi
        ? THREE.MathUtils.lerp(maksParcaBoy * 0.9, Math.min(1.25, maksParcaBoy), disOran)
        : maksParcaBoy;
      const hamBoy = 0.3 + Math.pow(rng(), 1.65) * Math.max(0.15, ustSinir - 0.3);

      let sx, sy, sz;
      if (tip === 2) {
        // Kirik duvar ve doseme parcalari yassi ve genis secilir; bir kismi dik aciyla yigindan disari saplanir.
        sx = THREE.MathUtils.clamp(hamBoy * (1.05 + rng() * 0.35), 0.45, 2.5);
        sz = THREE.MathUtils.clamp(hamBoy * (0.85 + rng() * 0.35), 0.4, 2.4);
        sy = THREE.MathUtils.clamp(hamBoy * (0.3 + rng() * 0.22), 0.3, 1.1);
      } else if (tip === 3) {
        sx = THREE.MathUtils.clamp(hamBoy * (1.1 + rng() * 0.4), 0.5, 2.5);
        sy = THREE.MathUtils.clamp(hamBoy * (0.38 + rng() * 0.25), 0.3, 1.2);
        sz = THREE.MathUtils.clamp(hamBoy * (0.4 + rng() * 0.28), 0.3, 1.3);
      } else {
        sx = THREE.MathUtils.clamp(hamBoy * (0.8 + rng() * 0.38), 0.3, 2.5);
        sz = THREE.MathUtils.clamp(hamBoy * (0.8 + rng() * 0.38), 0.3, 2.5);
        sy = THREE.MathUtils.clamp(hamBoy * (0.55 + rng() * 0.4), 0.3, 2.1);
      }

      const dikSaplanan = !etekteMi && (tip >= 2 || rng() < 0.18) && rng() < 0.46;
      const egimSinirRad = dikSaplanan ? 1.15 : 0.52;
      const rx = (rng() - 0.5) * 2 * egimSinirRad;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 2 * egimSinirRad;

      const yuzeyY = haritaYukseklikOku(tepe.harita, hedefX, hedefZ);
      const yariDikey = dikSaplanan ? Math.max(sx, sy, sz) * 0.34 : sy * 0.36;
      const kalanTavan = Math.max(0.22, maksYiginY - yuzeyY);
      if (yariDikey * 1.5 > kalanTavan) {
        const kucult = Math.max(0.35, kalanTavan / (yariDikey * 1.5));
        sx = Math.max(0.3, sx * kucult);
        sy = Math.max(0.3, sy * kucult);
        sz = Math.max(0.3, sz * kucult);
      }
      const sonYari = dikSaplanan ? Math.max(sx, sy, sz) * 0.32 : sy * 0.34;
      const cikmaPayi = dikSaplanan ? 0.2 + rng() * 0.24 : -0.04 + rng() * 0.22;
      let hedefY = Math.max(sonYari * 0.35, yuzeyY + sonYari * cikmaPayi);
      hedefY = Math.min(hedefY, Math.max(0.15, maksYiginY - sonYari * 0.85));

      const baslaX = hedefX * 0.62;
      const baslaZ = hedefZ * 0.62;
      const baslaY = enkazYukseklik + rng() * Math.max(0.5, orijinalBoy * 0.78 - enkazYukseklik);

      const kirSecim = etekteMi ? rng() * 0.7 + 0.3 : rng();
      let r, g, b;
      if (kirSecim > 0.68) {
        // Koyu toprak ve nemli moloz tonlari
        const koyu = 0.18 + rng() * 0.17;
        r = koyu * 1.16;
        g = koyu * 1.0;
        b = koyu * 0.78;
      } else if (tip === 2 && rng() < 0.45) {
        // Tozlu acik gri siva-beton duvar kiriklari
        const acik = 0.78 + rng() * 0.26;
        r = acik * 0.99;
        g = acik * 1.0;
        b = acik * 0.98;
      } else {
        // Ham beton grisi
        const gri = 0.42 + rng() * 0.32;
        r = gri * 0.98;
        g = gri * 1.0;
        b = gri * 1.02;
      }

      kovalar[tip].push({
        baslaX,
        baslaY,
        baslaZ,
        hedefX,
        hedefY,
        hedefZ,
        sx,
        sy,
        sz,
        rx,
        ry,
        rz,
        r,
        g,
        b,
        baslaOran: rng() * 0.36,
        bitisOran: 0.56 + rng() * 0.44,
      });
    }

    const sifirOlcek = new THREE.Vector3(0, 0, 0);
    const kayaMeshler = [];
    const kayaGruplari = [];

    for (let tip = 0; tip < kayaGeolar.length; tip++) {
      const liste = kovalar[tip];
      if (!liste.length) continue;
      const malz = kayaMalzemeleri[tip % 2];
      const instMesh = new THREE.InstancedMesh(kayaGeolar[tip], malz, liste.length);
      instMesh.position.set(mx, 0, mz);
      instMesh.castShadow = true;
      instMesh.receiveShadow = true;
      instMesh.frustumCulled = false;

      for (let k = 0; k < liste.length; k++) {
        const p = liste[k];
        geciciRenk.setRGB(p.r, p.g, p.b);
        instMesh.setColorAt(k, geciciRenk);
        geciciKonum.set(p.baslaX, p.baslaY, p.baslaZ);
        geciciKuat.identity();
        geciciMatris.compose(geciciKonum, geciciKuat, sifirOlcek);
        instMesh.setMatrixAt(k, geciciMatris);
      }
      instMesh.instanceMatrix.needsUpdate = true;
      if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
      ortak.sahne.add(instMesh);
      kayaMeshler.push(instMesh);
      kayaGruplari.push({ mesh: instMesh, parcalar: liste });
    }

    tozTemizle(id);
    const tozGrup = new THREE.Group();
    tozGrup.position.set(mx, 0, mz);
    const tozMalz = new THREE.SpriteMaterial({
      map: tozDoku,
      color: 0xcbc2b4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const pufSayisi = 20 + Math.floor(rng() * 9);
    const puflar = [];
    for (let p = 0; p < pufSayisi; p++) {
      const nokta = tabanNoktasiSec(ucgenler, toplamAlan, rng);
      const kenarCarpan = 0.55 + rng() * 0.55;
      const x = nokta.x * kenarCarpan;
      const z = nokta.z * kenarCarpan;
      const y = 0.4 + rng() * Math.min(2.8, orijinalBoy * 0.3);

      const mesafe = Math.hypot(x, z) || 1;
      const disHiz = 1.1 + rng() * 2.1;
      const vx = (x / mesafe) * disHiz + (rng() - 0.5) * 0.7;
      const vz = (z / mesafe) * disHiz + (rng() - 0.5) * 0.7;
      const vy = 0.85 + rng() * 1.4;

      const ilkOlcek = THREE.MathUtils.clamp(yaricap * (0.55 + rng() * 0.55), 3.0, 11.0);
      const buyume = 1.75 + rng() * 0.85;

      const sprite = new THREE.Sprite(tozMalz);
      sprite.position.set(x, y, z);
      sprite.scale.set(ilkOlcek, ilkOlcek * 0.78, 1);
      tozGrup.add(sprite);
      puflar.push({ sprite, x, y, z, vx, vy, vz, ilkOlcek, buyume });
    }
    ortak.sahne.add(tozGrup);
    aktifTozlar.set(id, { grup: tozGrup, malzeme: tozMalz, puflar, gecen: 0, gecikme });

    aktifYikimlar.set(id, {
      kayit,
      mx,
      mz,
      yaricap,
      enkazYukseklik,
      sure,
      gecikme,
      gecen: 0,
      dilimler,
      tepeMesh: tepe.mesh,
      kayaMeshler,
      kayaGruplari,
    });
  }

  function yikimTetikle(idler) {
    if (!Array.isArray(idler) || !idler.length) return;

    if (!sarsintiAktif && sessizGecen >= SESSIZ_SURE_SN) {
      sarsintiAktif = true;
      sarsintiGecen = 0;
      sessizGecen = 0;
      sarsintiBildir(true);
    }

    for (const id of idler) {
      if (!ortak.binaNesne) {
        bekleyenIdler.add(id);
        continue;
      }
      const kayit = ortak.binaNesne.get(id);
      if (kayit) yikimPlanla(id, kayit);
    }
  }

  function onarimTetikle(idler) {
    if (!Array.isArray(idler) || !idler.length) return;

    for (const id of idler) {
      bekleyenIdler.delete(id);
      molozTemizle(id);
      tozTemizle(id);
      ortak.enkaz.delete(id);

      const kayit = ortak.binaNesne?.get(id);
      if (!kayit) continue;

      kayit.grup.rotation.set(0, 0, 0);
      kayit.grup.position.set(kayit.bina.merkez.x, 0, kayit.bina.merkez.z);

      for (const katMesh of kayit.katlar) {
        if (katMesh.userData.ilkGeo) katMesh.geometry = katMesh.userData.ilkGeo;
        if (katMesh.userData.ilkMalz) katMesh.material = katMesh.userData.ilkMalz;
        katMesh.position.set(0, katMesh.userData.ilkY ?? 0, 0);
        katMesh.rotation.set(0, 0, 0);
        katMesh.scale.set(1, 1, 1);
      }
      if (kayit.cati) {
        if (kayit.cati.userData.ilkGeo) kayit.cati.geometry = kayit.cati.userData.ilkGeo;
        if (kayit.cati.userData.ilkMalz) kayit.cati.material = kayit.cati.userData.ilkMalz;
        kayit.cati.position.set(0, kayit.cati.userData.ilkY ?? 0, 0);
        kayit.cati.rotation.set(0, 0, 0);
        kayit.cati.scale.set(1, 1, 1);
      }
    }

    sessizGecen = Infinity;
    if (aktifYikimlar.size === 0 && ortak.enkaz.size === 0 && (!ortak.yikik || ortak.yikik.size === 0) && sarsintiAktif) {
      sarsintiAktif = false;
      sarsintiGecen = 0;
      ortak.sarsinti = 0;
      tumSalinimlariSifirla();
      sarsintiBildir(false);
    }
  }

  ortak.olay.addEventListener("yikildi", (e) => yikimTetikle(e.detail));
  ortak.olay.addEventListener("onarildi", (e) => onarimTetikle(e.detail));

  if (ortak.yikik?.size) {
    yikimTetikle([...ortak.yikik]);
  }

  ortak.herKare.push((dt, zaman) => {
    if (bekleyenIdler.size && ortak.binaNesne) {
      for (const id of bekleyenIdler) {
        const kayit = ortak.binaNesne.get(id);
        if (kayit) yikimPlanla(id, kayit);
      }
      bekleyenIdler.clear();
    }

    // sahne.js herKare'yi kontrol.update()'ten once calistirir; kamera ve hedef birlikte kaydirilinca OrbitControls acisi bozulmaz.
    if (oncekiKameraSapma.x !== 0 || oncekiKameraSapma.y !== 0 || oncekiKameraSapma.z !== 0) {
      ortak.kamera.position.sub(oncekiKameraSapma);
      ortak.kontrol.target.sub(oncekiKameraSapma);
      oncekiKameraSapma.set(0, 0, 0);
    }

    if (sarsintiAktif) {
      sarsintiGecen += dt;
      if (sarsintiGecen >= SARSINTI_SURE_SN) {
        sarsintiAktif = false;
        sarsintiGecen = 0;
        sessizGecen = 0;
        ortak.sarsinti = 0;
        tumSalinimlariSifirla();
        sarsintiBildir(false);
      } else {
        ortak.sarsinti = sarsintiZarfi(sarsintiGecen / SARSINTI_SURE_SN);
      }
    } else {
      sessizGecen += dt;
    }

    if (ortak.sarsinti > 0.0001) {
      const mesafe = ortak.kamera.position.distanceTo(ortak.kontrol.target);
      const genlik = ortak.sarsinti * THREE.MathUtils.clamp(mesafe * 0.0045, 0.15, 1.8);
      oncekiKameraSapma.set(
        (Math.sin(zaman * 29.3) * 0.6 + Math.sin(zaman * 47.1) * 0.4) * genlik,
        (Math.sin(zaman * 37.7) * 0.5 + Math.cos(zaman * 59.3) * 0.35) * genlik,
        (Math.cos(zaman * 25.9) * 0.6 + Math.sin(zaman * 43.7) * 0.4) * genlik
      );
      ortak.kamera.position.add(oncekiKameraSapma);
      ortak.kontrol.target.add(oncekiKameraSapma);

      if (ortak.binaNesne) {
        for (const [id, kayit] of ortak.binaNesne) {
          if (ortak.enkaz.has(id)) {
            kayit.grup.rotation.set(0, 0, 0);
            continue;
          }
          const yikim = aktifYikimlar.get(id);
          const sonum = yikim && yikim.gecen > yikim.gecikme ? Math.max(0, 1 - (yikim.gecen - yikim.gecikme) / yikim.sure) : 1;
          const s = salinimAl(id, kayit.bina);
          const carpan = ortak.sarsinti * s.genlik * sonum;
          kayit.grup.rotation.x = Math.sin(zaman * s.frekans + s.faz) * carpan;
          kayit.grup.rotation.z = Math.cos(zaman * s.frekans * 0.87 + s.faz * 1.3) * carpan;
        }
      }
    }

    for (const [id, y] of aktifYikimlar) {
      y.gecen += dt;
      if (y.gecen < y.gecikme) continue;

      const oran = Math.min(1, (y.gecen - y.gecikme) / y.sure);
      const tepeU = THREE.MathUtils.clamp((oran - 0.08) / 0.82, 0, 1);
      const tepeYukselme = tepeU * (2 - tepeU);
      y.tepeMesh.position.y = THREE.MathUtils.lerp(-0.1, 0, tepeYukselme);
      y.tepeMesh.scale.y = THREE.MathUtils.lerp(0.01, 1, tepeYukselme);

      for (const d of y.dilimler) {
        const u = THREE.MathUtils.clamp((oran - d.baslaOran) / (d.bitisOran - d.baslaOran), 0, 1);
        if (!d.malzDegisti && u >= 0.45) {
          d.mesh.material = d.enkazMalz;
          d.malzDegisti = true;
        }
        if (!d.geoDegisti && u >= 0.68) {
          d.mesh.geometry = d.kirikGeo;
          d.geoDegisti = true;
        }
        const dusus = u * u;
        const ezilme = dusus;
        const kayma = u * (2 - u);

        d.mesh.position.set(d.hedefX * kayma, THREE.MathUtils.lerp(d.ilkY, d.hedefY, dusus), d.hedefZ * kayma);
        d.mesh.scale.set(
          THREE.MathUtils.lerp(1, d.hedefOlcekX, ezilme),
          THREE.MathUtils.lerp(1, d.hedefOlcekY, ezilme),
          THREE.MathUtils.lerp(1, d.hedefOlcekZ, ezilme)
        );
        d.mesh.rotation.set(d.hedefRotX * kayma, d.hedefRotY * kayma, d.hedefRotZ * kayma);
      }

      for (const grup of y.kayaGruplari) {
        const parcalar = grup.parcalar;
        for (let k = 0; k < parcalar.length; k++) {
          const p = parcalar[k];
          const u = THREE.MathUtils.clamp((oran - p.baslaOran) / (p.bitisOran - p.baslaOran), 0, 1);
          if (u <= 0) continue;

          const dusus = u * u;
          const yayilma = u * (2 - u);
          const gorunme = Math.min(1, u * 4.5);

          geciciKonum.set(
            THREE.MathUtils.lerp(p.baslaX, p.hedefX, yayilma),
            THREE.MathUtils.lerp(p.baslaY, p.hedefY, dusus),
            THREE.MathUtils.lerp(p.baslaZ, p.hedefZ, yayilma)
          );
          geciciEuler.set(p.rx * yayilma, p.ry, p.rz * yayilma);
          geciciKuat.setFromEuler(geciciEuler);
          geciciOlcek.set(p.sx * gorunme, p.sy * gorunme, p.sz * gorunme);
          geciciMatris.compose(geciciKonum, geciciKuat, geciciOlcek);
          grup.mesh.setMatrixAt(k, geciciMatris);
        }
        grup.mesh.instanceMatrix.needsUpdate = true;
      }

      if (oran >= 1) {
        y.kayit.grup.rotation.set(0, 0, 0);
        for (const m of y.kayaMeshler) {
          m.computeBoundingSphere();
          m.frustumCulled = true;
        }
        aktifYikimlar.delete(id);
        yerlesmisEnkazlar.set(id, {
          tepeMesh: y.tepeMesh,
          kayaMeshler: y.kayaMeshler,
          dilimler: y.dilimler,
        });

        ortak.enkaz.set(id, {
          merkez: { x: y.mx, z: y.mz },
          yaricap: y.yaricap,
          yukseklik: y.enkazYukseklik,
        });
        ortak.olay.dispatchEvent(new CustomEvent("enkaz", { detail: id }));
      }
    }

    for (const [id, toz] of aktifTozlar) {
      toz.gecen += dt;
      if (toz.gecen < toz.gecikme) continue;

      const tToz = toz.gecen - toz.gecikme;
      if (tToz >= TOZ_SURE_SN) {
        ortak.sahne.remove(toz.grup);
        toz.malzeme.dispose();
        aktifTozlar.delete(id);
        continue;
      }

      const oran = tToz / TOZ_SURE_SN;
      toz.malzeme.opacity =
        oran < 0.15 ? (oran / 0.15) * 0.46 : 0.46 * Math.pow(1 - (oran - 0.15) / 0.85, 1.65);

      const suruklenme = (1 - Math.exp(-tToz * 0.32)) / 0.32;
      const yukselme = (1 - Math.exp(-tToz * 0.16)) / 0.16;
      const buyumeOran = Math.sqrt(oran);

      for (const puf of toz.puflar) {
        puf.sprite.position.set(
          puf.x + puf.vx * suruklenme,
          puf.y + puf.vy * yukselme,
          puf.z + puf.vz * suruklenme
        );
        const olcek = puf.ilkOlcek * (1 + (puf.buyume - 1) * buyumeOran);
        puf.sprite.scale.set(olcek, olcek * 0.78, 1);
      }
    }
  });
}
