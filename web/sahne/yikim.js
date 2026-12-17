import * as THREE from "three";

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

function sarsintiZarfi(oran) {
  if (oran <= 0 || oran >= 1) return 0;
  if (oran < 0.22) return 0.5 - 0.5 * Math.cos(Math.PI * (oran / 0.22));
  if (oran < 0.42) return 1;
  return 0.5 + 0.5 * Math.cos(Math.PI * ((oran - 0.42) / 0.58));
}

function sarsintiBildir(aktif) {
  fetch("/api/sahne/durum", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sarsinti: aktif }),
  }).catch(() => {
    // Sahne sunucudan bagimsiz aciksa ag hatasi yoksayilir.
  });
}

function molozDokusuYukle(yukleyici, ad, anizotropi) {
  const renk = yukleyici.load(`${DOKU_YOLU}/${ad}/renk.jpg`);
  const normal = yukleyici.load(`${DOKU_YOLU}/${ad}/normal.jpg`);
  const puruz = yukleyici.load(`${DOKU_YOLU}/${ad}/puruz.jpg`);
  renk.colorSpace = THREE.SRGBColorSpace;
  for (const doku of [renk, normal, puruz]) {
    doku.wrapS = THREE.RepeatWrapping;
    doku.wrapT = THREE.RepeatWrapping;
    doku.repeat.set(1.5, 1.5);
    doku.anisotropy = anizotropi;
  }
  return { renk, normal, puruz };
}

// Ayni kosedeki tepe noktalari koordinata bagli ayni oranda kaydirilir ki yuzeyler arasinda yirtik acilmasin.
function molozGeometrisiOlustur() {
  const geo = new THREE.DodecahedronGeometry(0.5, 0);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const kx = Math.round(x * 1000);
    const ky = Math.round(y * 1000);
    const kz = Math.round(z * 1000);
    const carpan = 1 + 0.22 * Math.sin(kx * 0.013 + ky * 0.029 + kz * 0.019);
    pos.setXYZ(i, x * carpan, y * (0.78 + 0.18 * Math.cos(kx * 0.017 - kz * 0.023)), z * carpan);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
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

function tabanUcgenleri(halka, mx, mz) {
  const noktalar = temizHalka(halka);
  const kontur = noktalar.map((p) => new THREE.Vector2(p.x - mx, p.z - mz));
  const ucgenler = [];
  let toplamAlan = 0;

  if (kontur.length >= 3) {
    const indisler = THREE.ShapeUtils.triangulateShape(kontur, []);
    for (const [a, b, c] of indisler) {
      const pa = kontur[a];
      const pb = kontur[b];
      const pc = kontur[c];
      const alan = Math.abs((pb.x - pa.x) * (pc.y - pa.y) - (pc.x - pa.x) * (pb.y - pa.y)) * 0.5;
      if (alan > 1e-3) {
        toplamAlan += alan;
        ucgenler.push({ pa, pb, pc, birikimli: toplamAlan });
      }
    }
  }

  if (!ucgenler.length && kontur.length >= 3) {
    const merkez = new THREE.Vector2(0, 0);
    for (let i = 0; i < kontur.length; i++) {
      const pb = kontur[i];
      const pc = kontur[(i + 1) % kontur.length];
      const alan = Math.abs(pb.x * pc.y - pc.x * pb.y) * 0.5;
      if (alan > 1e-3) {
        toplamAlan += alan;
        ucgenler.push({ pa: merkez, pb, pc, birikimli: toplamAlan });
      }
    }
  }

  return { noktalar, ucgenler, toplamAlan };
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

export function kur(ortak) {
  if (!ortak.enkaz) ortak.enkaz = new Map();

  const yukleyici = new THREE.TextureLoader();
  const anizotropi = Math.min(ortak.renderer.capabilities.getMaxAnisotropy(), 8);
  const catlakDoku = molozDokusuYukle(yukleyici, "cracked_concrete", anizotropi);
  const cakilDoku = molozDokusuYukle(yukleyici, "gravel_concrete", anizotropi);

  const molozMalzemeleri = [
    new THREE.MeshStandardMaterial({
      map: catlakDoku.renk,
      normalMap: catlakDoku.normal,
      roughnessMap: catlakDoku.puruz,
      color: 0xd0cac0,
      roughness: 0.93,
      metalness: 0.0,
    }),
    new THREE.MeshStandardMaterial({
      map: cakilDoku.renk,
      normalMap: cakilDoku.normal,
      roughnessMap: cakilDoku.puruz,
      color: 0xc4beb2,
      roughness: 0.95,
      metalness: 0.0,
    }),
  ];

  const molozGeo = molozGeometrisiOlustur();
  const tozDoku = tozDokusuOlustur();

  const aktifYikimlar = new Map();
  const yerlesmisMolozlar = new Map();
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

  function molozTemizle(id) {
    const yerlesmis = yerlesmisMolozlar.get(id);
    if (yerlesmis) {
      ortak.sahne.remove(yerlesmis);
      yerlesmis.dispose();
      yerlesmisMolozlar.delete(id);
    }
    const aktif = aktifYikimlar.get(id);
    if (aktif) {
      ortak.sahne.remove(aktif.molozMesh);
      aktif.molozMesh.dispose();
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

    const enkazOrani = 0.17 + rng() * 0.21;
    const enkazYukseklik = orijinalBoy * enkazOrani;
    const sure = 2.1 + rng() * 1.5;
    const gecikme = sarsintiAktif && sarsintiGecen < 1.2 ? 0.25 + rng() * 0.55 : rng() * 0.15;

    const { noktalar, ucgenler, toplamAlan } = tabanUcgenleri(bina.halka, mx, mz);
    let yaricap;
    if (toplamAlan > 1) {
      yaricap = Math.sqrt(toplamAlan / Math.PI) * 1.1;
    } else {
      const toplamMesafe = noktalar.reduce((t, p) => t + Math.hypot(p.x - mx, p.z - mz), 0);
      yaricap = toplamMesafe / Math.max(noktalar.length, 1);
    }
    yaricap = Math.max(2.5, yaricap);

    const parcaMeshler = cati ? [...katlar, cati] : [...katlar];
    const n = parcaMeshler.length;
    const egimAcisi = rng() * Math.PI * 2;
    const egimKayma = (0.35 + rng() * 0.85) * Math.min(1.4, yaricap * 0.18);
    const anaKaymaX = Math.cos(egimAcisi) * egimKayma;
    const anaKaymaZ = Math.sin(egimAcisi) * egimKayma;

    const hamKalinliklar = parcaMeshler.map((m, idx) => {
      const boy = m.userData.yukseklik || 1;
      return idx === katlar.length ? boy : boy * (0.7 + rng() * 0.6);
    });
    const hamToplam = hamKalinliklar.reduce((a, b) => a + b, 0) || 1;
    const yiginCarpan = (enkazYukseklik * 0.86) / hamToplam;

    let birikenY = 0;
    const dilimler = [];
    for (let i = 0; i < n; i++) {
      const mesh = parcaMeshler[i];
      const ilkY = mesh.userData.ilkY ?? 0;
      const ilkBoy = mesh.userData.yukseklik || 1;
      const yeniBoy = Math.min(ilkBoy, hamKalinliklar[i] * yiginCarpan);
      const hedefOlcekY = Math.max(0.08, yeniBoy / ilkBoy);
      const hedefY = birikenY;
      birikenY += yeniBoy * 0.94;

      const kademe = (i + 1) / n;
      const hedefX = anaKaymaX * kademe + (rng() - 0.5) * 0.65;
      const hedefZ = anaKaymaZ * kademe + (rng() - 0.5) * 0.65;
      const hedefOlcekXZ = 1.01 + rng() * 0.05;

      // Alt katlar egildiginde bir ucu zeminin altina gomulmesin diye egim siniri kat yuksekligine oranlanir.
      const izinliEgim = Math.min(0.12, (hedefY + yeniBoy * 0.45) / Math.max(yaricap, 4));
      const hedefRotX = (rng() - 0.5) * 2 * izinliEgim;
      const hedefRotZ = (rng() - 0.5) * 2 * izinliEgim;
      const hedefRotY = (rng() - 0.5) * 0.1;

      const baslaOran = (i / (n + 1)) * 0.34;
      const bitisOran = 0.54 + (i / Math.max(n - 1, 1)) * 0.46;

      dilimler.push({
        mesh,
        ilkY,
        hedefX,
        hedefY,
        hedefZ,
        hedefOlcekY,
        hedefOlcekXZ,
        hedefRotX,
        hedefRotY,
        hedefRotZ,
        baslaOran,
        bitisOran,
      });
    }

    const parcaSayisi = 44 + Math.floor(rng() * 37);
    const molozMalz = molozMalzemeleri[tohum % molozMalzemeleri.length];
    const molozMesh = new THREE.InstancedMesh(molozGeo, molozMalz, parcaSayisi);
    molozMesh.position.set(mx, 0, mz);
    molozMesh.castShadow = true;
    molozMesh.receiveShadow = true;
    molozMesh.frustumCulled = false;

    const boyutCarpan = THREE.MathUtils.clamp(yaricap / 6, 0.45, 1.25);
    const sifirOlcek = new THREE.Vector3(0, 0, 0);
    const parcalar = [];

    for (let k = 0; k < parcaSayisi; k++) {
      const icNokta = tabanNoktasiSec(ucgenler, toplamAlan, rng);
      const disYayilma = rng() < 0.32 ? 1.02 + rng() * 0.16 : 1.0;
      const hedefX = icNokta.x * disYayilma + (rng() - 0.5) * 0.85;
      const hedefZ = icNokta.z * disYayilma + (rng() - 0.5) * 0.85;

      const sx = (0.65 + rng() * 1.55) * boyutCarpan;
      const sz = (0.65 + rng() * 1.55) * boyutCarpan;
      const sy = Math.min(enkazYukseklik * 0.48, (0.3 + rng() * 0.75) * boyutCarpan);
      const hedefY = sy * 0.32 + rng() * Math.max(0.05, enkazYukseklik - sy * 0.78);

      const baslaX = icNokta.x * 0.82;
      const baslaZ = icNokta.z * 0.82;
      const baslaY = enkazYukseklik + rng() * Math.max(0.4, orijinalBoy * 0.75 - enkazYukseklik);

      const rx = rng() * Math.PI * 2;
      const ry = rng() * Math.PI * 2;
      const rz = rng() * Math.PI * 2;

      const parlaklik = 0.72 + rng() * 0.34;
      geciciRenk.setRGB(parlaklik, parlaklik * (0.97 + rng() * 0.04), parlaklik * (0.93 + rng() * 0.05));
      molozMesh.setColorAt(k, geciciRenk);

      geciciKonum.set(baslaX, baslaY, baslaZ);
      geciciKuat.identity();
      geciciMatris.compose(geciciKonum, geciciKuat, sifirOlcek);
      molozMesh.setMatrixAt(k, geciciMatris);

      parcalar.push({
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
        baslaOran: rng() * 0.36,
        bitisOran: 0.58 + rng() * 0.42,
      });
    }

    molozMesh.instanceMatrix.needsUpdate = true;
    if (molozMesh.instanceColor) molozMesh.instanceColor.needsUpdate = true;
    ortak.sahne.add(molozMesh);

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
      molozMesh,
      parcalar,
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
        katMesh.position.set(0, katMesh.userData.ilkY ?? 0, 0);
        katMesh.rotation.set(0, 0, 0);
        katMesh.scale.set(1, 1, 1);
      }
      if (kayit.cati) {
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

      for (const d of y.dilimler) {
        const u = THREE.MathUtils.clamp((oran - d.baslaOran) / (d.bitisOran - d.baslaOran), 0, 1);
        const dusus = u * u;
        const ezilme = dusus * u;
        const kayma = u * (2 - u);

        d.mesh.position.set(d.hedefX * kayma, THREE.MathUtils.lerp(d.ilkY, d.hedefY, dusus), d.hedefZ * kayma);
        const olcekXZ = THREE.MathUtils.lerp(1, d.hedefOlcekXZ, ezilme);
        d.mesh.scale.set(olcekXZ, THREE.MathUtils.lerp(1, d.hedefOlcekY, ezilme), olcekXZ);
        d.mesh.rotation.set(d.hedefRotX * kayma, d.hedefRotY * kayma, d.hedefRotZ * kayma);
      }

      for (let k = 0; k < y.parcalar.length; k++) {
        const p = y.parcalar[k];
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
        y.molozMesh.setMatrixAt(k, geciciMatris);
      }
      y.molozMesh.instanceMatrix.needsUpdate = true;

      if (oran >= 1) {
        y.kayit.grup.rotation.set(0, 0, 0);
        y.molozMesh.computeBoundingSphere();
        y.molozMesh.frustumCulled = true;
        aktifYikimlar.delete(id);
        yerlesmisMolozlar.set(id, y.molozMesh);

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
