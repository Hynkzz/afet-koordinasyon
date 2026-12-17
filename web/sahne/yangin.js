// Yanan bina: pencere ve catidan alev, ustunde ruzgarla egilen koyu duman. Direk kameralari bunu
// panoramada gorur; yangin tespiti ayni goruntude calisir, sahne yalnizca canlandirir.
import * as THREE from "three";

const ALEV_SAYISI = 70;
const DUMAN_SAYISI = 90;
const DUMAN_OMRU_SN = 14;
const RUZGAR = new THREE.Vector3(2.2, 0, 1.0);

function dokuUret(ciz) {
  const tuval = document.createElement("canvas");
  tuval.width = tuval.height = 128;
  ciz(tuval.getContext("2d"));
  const doku = new THREE.CanvasTexture(tuval);
  doku.colorSpace = THREE.SRGBColorSpace;
  return doku;
}

const alevDokusu = () => dokuUret((c) => {
  const g = c.createRadialGradient(64, 76, 4, 64, 70, 60);
  g.addColorStop(0, "rgba(255,250,215,1)");
  g.addColorStop(0.25, "rgba(255,200,70,0.95)");
  g.addColorStop(0.55, "rgba(245,105,20,0.7)");
  g.addColorStop(1, "rgba(180,40,0,0)");
  c.fillStyle = g;
  // Alev dili: alti genis, ustu sivri.
  c.beginPath();
  c.moveTo(64, 4);
  c.bezierCurveTo(98, 50, 118, 92, 64, 124);
  c.bezierCurveTo(10, 92, 30, 50, 64, 4);
  c.fill();
});

const dumanDokusu = () => dokuUret((c) => {
  // Puruzlu kenar icin ust uste yumusak lekeler.
  for (let i = 0; i < 26; i++) {
    const x = 30 + Math.random() * 68, y = 30 + Math.random() * 68, r = 18 + Math.random() * 26;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const ton = 40 + Math.floor(Math.random() * 30);
    g.addColorStop(0, `rgba(${ton},${ton},${ton + 4},0.55)`);
    g.addColorStop(1, `rgba(${ton},${ton},${ton + 4},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }
});

// Bina cevresinde, verilen yukseklik araliginda rastgele bir cephe noktasi (biraz disari tasirilmis).
function cepheNoktasi(bina, altY, ustY) {
  const h = bina.halka;
  const i = Math.floor(Math.random() * h.length);
  const a = h[i], b = h[(i + 1) % h.length];
  const t = Math.random();
  const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
  const dx = x - bina.merkez.x, dz = z - bina.merkez.z, uz = Math.hypot(dx, dz) || 1;
  return new THREE.Vector3(x + (dx / uz) * 0.6, altY + Math.random() * (ustY - altY), z + (dz / uz) * 0.6);
}

function yanginKur(bina, alevMalz, dumanMalz) {
  const grup = new THREE.Group();
  const yuk = bina.yukseklik || 12;
  const alevler = [];
  for (let i = 0; i < ALEV_SAYISI; i++) {
    const s = new THREE.Sprite(alevMalz);
    // Ucte biri catida, gerisi ust katlarin pencerelerinden tasar.
    const p = i < ALEV_SAYISI / 3
      ? new THREE.Vector3(bina.merkez.x + (Math.random() - 0.5) * 8, yuk + 0.5, bina.merkez.z + (Math.random() - 0.5) * 8)
      : cepheNoktasi(bina, yuk * 0.35, yuk);
    s.position.copy(p);
    s.userData = { taban: p.clone(), boy: 3 + Math.random() * 4, faz: Math.random() * 10 };
    grup.add(s);
    alevler.push(s);
  }
  const dumanlar = [];
  for (let i = 0; i < DUMAN_SAYISI; i++) {
    const s = new THREE.Sprite(dumanMalz.clone());
    s.userData = { yas: (i / DUMAN_SAYISI) * DUMAN_OMRU_SN, donus: (Math.random() - 0.5) * 0.3 };
    grup.add(s);
    dumanlar.push(s);
  }
  // Isik yalnizca yanan binanin kendisini aydinlatir: menzil uzarsa komsu cepheler turuncuya boyanir
  // ve direk o binalari yikik sanir (ilk denemede 70 m menzil 8 yanlis alarm uretti).
  const isik = new THREE.PointLight(0xff7a2a, 0, 18, 2);
  isik.position.set(bina.merkez.x, yuk * 0.6, bina.merkez.z);
  grup.add(isik);
  return { grup, alevler, dumanlar, isik, bina, yuk, baslangic: null };
}

export function kur(ortak) {
  const alevMalz = new THREE.SpriteMaterial({ map: alevDokusu(), blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const dumanMalz = new THREE.SpriteMaterial({ map: dumanDokusu(), depthWrite: false, transparent: true });
  const yanginlar = new Map();

  ortak.olay.addEventListener("yangin", (e) => {
    for (const id of e.detail) {
      const nesne = ortak.binaNesne.get(id);
      if (!nesne || yanginlar.has(id)) continue;
      const y = yanginKur(nesne.bina, alevMalz, dumanMalz);
      ortak.sahne.add(y.grup);
      yanginlar.set(id, y);
    }
  });
  ortak.olay.addEventListener("sondu", (e) => {
    for (const id of e.detail) {
      const y = yanginlar.get(id);
      if (!y) continue;
      ortak.sahne.remove(y.grup);
      y.dumanlar.forEach((s) => s.material.dispose());
      yanginlar.delete(id);
    }
  });

  ortak.herKare.push((dt, zaman) => {
    for (const y of yanginlar.values()) {
      if (y.baslangic === null) y.baslangic = zaman;
      // Yangin birkac saniyede buyur; ilk karede tam boy cikmasin.
      const buyume = Math.min(1, (zaman - y.baslangic) / 6);
      for (const s of y.alevler) {
        const u = s.userData;
        const titreme = 0.75 + 0.25 * Math.sin(zaman * 11 + u.faz) * Math.sin(zaman * 7.3 + u.faz * 2);
        const boy = u.boy * titreme * buyume;
        s.scale.set(boy * 0.7, boy, 1);
        s.position.set(u.taban.x, u.taban.y + boy * 0.4, u.taban.z);
      }
      y.isik.intensity = 2500 * buyume * (0.8 + 0.2 * Math.sin(zaman * 13));
      for (const s of y.dumanlar) {
        const u = s.userData;
        u.yas = (u.yas + dt) % DUMAN_OMRU_SN;
        const t = u.yas / DUMAN_OMRU_SN;
        const yukseklik = t * 70;
        s.position.set(
          y.bina.merkez.x + RUZGAR.x * u.yas * (0.5 + t) + Math.sin(u.yas + u.donus * 20) * 1.5,
          y.yuk + 2 + yukseklik,
          y.bina.merkez.z + RUZGAR.z * u.yas * (0.5 + t));
        const boy = (6 + t * 34) * buyume;
        s.scale.set(boy, boy, 1);
        s.material.rotation += u.donus * dt;
        // Kaynakta yogun, yukarida seyrelir.
        s.material.opacity = Math.min(1, t * 6) * (1 - t) * 0.95 * buyume;
      }
    }
  });
}
