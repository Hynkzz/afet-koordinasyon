import * as THREE from "three";
import { DIREKLER } from "./sahne.js";

const DOKU_YOLU = "/sahne/varlik/doku";

const ZEMIN_BOYUT_M = 2000;
const ZEMIN_DOKU_M = 5.0;
const CEPHE_GENISLIK_M = 6.0;
const CEPHE_KAT_M = 3.0;
const CEPHE_DOKU_PX = 512;
const CATI_DOKU_M = 4.0;
const CATI_KALINLIK_M = 0.2;
const DIREK_BOY_M = 25.0;
const KOSE_ESIK = Math.cos(Math.PI / 5);

// Gercek Turk apartman cepheleri: acik siva tonlari (sRGB ~196-235), 6x3 m karoda iki pencere bolmesi.
const STILLER = [
  {
    siva: [235, 233, 226],
    silme: [220, 217, 209],
    balkon: "yok",
    kanat: 3,
    perdeler: [1, 2],
    tabela: ["#243a52", "#34414e"],
  },
  {
    siva: [233, 224, 205],
    silme: [216, 206, 186],
    balkon: "demir",
    kanat: 2,
    perdeler: [2, 1],
    tabela: ["#5b2c2f", "#2c3e50"],
  },
  {
    siva: [232, 219, 178],
    silme: [242, 236, 216],
    balkon: "yok",
    kanat: 2,
    perdeler: [0, 3],
    tabela: ["#24484a", "#3a3632"],
  },
  {
    siva: [229, 196, 181],
    silme: [238, 214, 202],
    balkon: "parapet",
    kanat: 3,
    perdeler: [1, 0],
    tabela: ["#333e48", "#563238"],
  },
  {
    siva: [212, 217, 222],
    silme: [232, 236, 240],
    balkon: "fransiz",
    kanat: 2,
    perdeler: [2, 0],
    tabela: ["#2d343c", "#233c54"],
  },
];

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

function noktaHalkaIcinde(halka, px, pz) {
  let ic = false;
  for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) {
    const xi = halka[i].x, zi = halka[i].z;
    const xj = halka[j].x, zj = halka[j].z;
    if ((zi > pz) !== (zj > pz) && px < xi + ((pz - zi) * (xj - xi)) / (zj - zi)) {
      ic = !ic;
    }
  }
  return ic;
}

// GeoJSON halkasindaki kapanis tekrarini ve sifir uzunluklu kenarlari ayiklar; ExtrudeGeometry bozuk yuzey uretmesin diye.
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

function rgbMetin(r, g, b) {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

// 512x512 tuval 6 m genislik x 3 m kat yuksekligini temsil ettiginden tum mimari elemanlar metre cinsinden cizilir.
function kutuCiz(ctx, solM, altM, genM, yukM, renk) {
  ctx.fillStyle = renk;
  ctx.fillRect(
    (solM / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX,
    ((CEPHE_KAT_M - altM - yukM) / CEPHE_KAT_M) * CEPHE_DOKU_PX,
    (genM / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX,
    (yukM / CEPHE_KAT_M) * CEPHE_DOKU_PX
  );
}

function camGradyaniOlustur(ctx, altM, yukM, koyuMu = false) {
  const ustY = ((CEPHE_KAT_M - altM - yukM) / CEPHE_KAT_M) * CEPHE_DOKU_PX;
  const altY = ((CEPHE_KAT_M - altM) / CEPHE_KAT_M) * CEPHE_DOKU_PX;
  const grad = ctx.createLinearGradient(0, ustY, 0, altY);
  if (koyuMu) {
    grad.addColorStop(0, "#2f4356");
    grad.addColorStop(0.45, "#213140");
    grad.addColorStop(1, "#182430");
  } else {
    grad.addColorStop(0, "#3a5066");
    grad.addColorStop(0.5, "#28394a");
    grad.addColorStop(1, "#1f2d3b");
  }
  return grad;
}

function sivaTabaniCiz(ctx, siva, tohum) {
  const rng = rastgeleUret(tohum);
  const resim = ctx.createImageData(CEPHE_DOKU_PX, CEPHE_DOKU_PX);
  const veri = resim.data;

  const satirSapma = new Float32Array(CEPHE_DOKU_PX);
  for (let y = 0; y < CEPHE_DOKU_PX; y++) {
    let golge = 0;
    if (y < 22) golge = -((22 - y) / 22) * 7;
    else if (y > CEPHE_DOKU_PX - 18) golge = -((y - (CEPHE_DOKU_PX - 18)) / 18) * 5;
    satirSapma[y] = golge + (rng() - 0.5) * 1.8;
  }

  for (let y = 0; y < CEPHE_DOKU_PX; y++) {
    const bazSapma = satirSapma[y];
    for (let x = 0; x < CEPHE_DOKU_PX; x++) {
      const i = (y * CEPHE_DOKU_PX + x) * 4;
      const tanecik = (rng() - 0.5) * 8 + bazSapma;
      veri[i] = THREE.MathUtils.clamp(Math.round(siva[0] + tanecik), 0, 255);
      veri[i + 1] = THREE.MathUtils.clamp(Math.round(siva[1] + tanecik), 0, 255);
      veri[i + 2] = THREE.MathUtils.clamp(Math.round(siva[2] + tanecik), 0, 255);
      veri[i + 3] = 255;
    }
  }
  ctx.putImageData(resim, 0, 0);
}

function perdeCiz(ctx, solM, altM, genM, yukM, tip) {
  if (tip === 1) {
    const en = genM * 0.31;
    kutuCiz(ctx, solM, altM, en, yukM, "rgba(228, 230, 232, 0.78)");
    kutuCiz(ctx, solM + genM - en, altM, en, yukM, "rgba(228, 230, 232, 0.78)");
    kutuCiz(ctx, solM + en * 0.48, altM, 0.02, yukM, "rgba(182, 188, 194, 0.5)");
    kutuCiz(ctx, solM + genM - en * 0.55, altM, 0.02, yukM, "rgba(182, 188, 194, 0.5)");
  } else if (tip === 2) {
    const en = genM * 0.58;
    kutuCiz(ctx, solM, altM, en, yukM, "rgba(224, 226, 229, 0.68)");
    for (let k = 1; k <= 3; k++) {
      kutuCiz(ctx, solM + (en * k) / 4, altM, 0.018, yukM, "rgba(178, 184, 190, 0.45)");
    }
  } else if (tip === 3) {
    const boy = yukM * 0.42;
    kutuCiz(ctx, solM, altM + yukM - boy, genM, boy, "rgba(224, 220, 210, 0.86)");
    kutuCiz(ctx, solM, altM + yukM - boy, genM, 0.025, "rgba(150, 146, 138, 0.7)");
  }
}

function camBolmesiCiz(ctx, solM, altM, genM, yukM, perdeTipi, koyuMu = false) {
  kutuCiz(ctx, solM, altM, genM, yukM, "#17212b");
  const conta = 0.014;
  const cSol = solM + conta;
  const cAlt = altM + conta;
  const cGen = Math.max(0.04, genM - conta * 2);
  const cYuk = Math.max(0.04, yukM - conta * 2);

  kutuCiz(ctx, cSol, cAlt, cGen, cYuk, camGradyaniOlustur(ctx, cAlt, cYuk, koyuMu));
  if (perdeTipi > 0) {
    perdeCiz(ctx, cSol, cAlt, cGen, cYuk, perdeTipi);
  }

  // Kosegen hafif yansima bandi cam yuzeyin duz boya gibi gorunmesini onler.
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    (cSol / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX,
    ((CEPHE_KAT_M - cAlt - cYuk) / CEPHE_KAT_M) * CEPHE_DOKU_PX,
    (cGen / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX,
    (cYuk / CEPHE_KAT_M) * CEPHE_DOKU_PX
  );
  ctx.clip();
  ctx.fillStyle = "rgba(220, 234, 246, 0.09)";
  ctx.beginPath();
  const x0 = (cSol / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX;
  const y0 = ((CEPHE_KAT_M - cAlt - cYuk) / CEPHE_KAT_M) * CEPHE_DOKU_PX;
  const w = (cGen / CEPHE_GENISLIK_M) * CEPHE_DOKU_PX;
  const h = (cYuk / CEPHE_KAT_M) * CEPHE_DOKU_PX;
  ctx.moveTo(x0 + w * 0.12, y0);
  ctx.lineTo(x0 + w * 0.42, y0);
  ctx.lineTo(x0 + w * 0.14, y0 + h);
  ctx.lineTo(x0 - w * 0.16, y0 + h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function pencereCiz(ctx, merkezX, altM, genM, yukM, kanatSayisi, perdeTipi, denizlikVar = true, altKayitM = 0) {
  const solM = merkezX - genM * 0.5;

  kutuCiz(ctx, solM - 0.02, altM - 0.01, genM + 0.04, yukM + 0.04, "rgba(38, 42, 48, 0.24)");

  if (denizlikVar) {
    kutuCiz(ctx, solM - 0.06, altM - 0.095, genM + 0.12, 0.035, "rgba(35, 40, 46, 0.26)");
    kutuCiz(ctx, solM - 0.06, altM - 0.065, genM + 0.12, 0.065, "#eceae3");
  }

  kutuCiz(ctx, solM, altM, genM, yukM, "#a9b1b8");
  const kasa = 0.062;
  kutuCiz(ctx, solM + 0.012, altM + 0.012, genM - 0.024, yukM - 0.024, "#f0f2f4");

  const icSol = solM + kasa;
  const icAlt = altM + kasa;
  const icGen = genM - kasa * 2;
  const icYuk = yukM - kasa * 2;
  const ortaKayit = 0.052;
  const kanatGen = (icGen - ortaKayit * (kanatSayisi - 1)) / kanatSayisi;

  for (let i = 0; i < kanatSayisi; i++) {
    const kSol = icSol + i * (kanatGen + ortaKayit);
    const kPerde = perdeTipi === 2 ? (i === 0 ? 2 : 0) : perdeTipi;

    if (altKayitM > icAlt + 0.12) {
      const altBoy = altKayitM - icAlt - ortaKayit * 0.5;
      const ustAlt = altKayitM + ortaKayit * 0.5;
      const ustBoy = icAlt + icYuk - ustAlt;
      camBolmesiCiz(ctx, kSol, icAlt, kanatGen, altBoy, kPerde);
      kutuCiz(ctx, kSol, altKayitM - ortaKayit * 0.5, kanatGen, ortaKayit, "#eef0f2");
      camBolmesiCiz(ctx, kSol, ustAlt, kanatGen, ustBoy, kPerde);
    } else {
      camBolmesiCiz(ctx, kSol, icAlt, kanatGen, icYuk, kPerde);
    }
  }
}

function balkonKapiPencereCiz(ctx, merkezX, perdeTipi) {
  const toplamGen = 1.48;
  const solM = merkezX - toplamGen * 0.5;
  const kapiGen = 0.66;
  const pencGen = toplamGen - kapiGen;
  const ustM = 2.32;
  const kapiAlt = 0.18;
  const pencAlt = 0.88;
  const kasa = 0.058;

  kutuCiz(ctx, solM - 0.02, kapiAlt, toplamGen + 0.04, ustM - kapiAlt + 0.03, "rgba(36, 40, 46, 0.22)");

  kutuCiz(ctx, solM, kapiAlt, kapiGen, ustM - kapiAlt, "#a7afb7");
  kutuCiz(ctx, solM + 0.012, kapiAlt + 0.012, kapiGen - 0.024, ustM - kapiAlt - 0.024, "#eff1f3");
  kutuCiz(ctx, solM + kasa, kapiAlt + kasa, kapiGen - kasa * 2, pencAlt - kapiAlt - kasa, "#dfe3e7");
  kutuCiz(ctx, solM + kasa + 0.02, kapiAlt + kasa + 0.02, kapiGen - kasa * 2 - 0.04, pencAlt - kapiAlt - kasa - 0.04, "#eaedf0");
  camBolmesiCiz(ctx, solM + kasa, pencAlt + 0.025, kapiGen - kasa * 2, ustM - pencAlt - kasa - 0.025, 0);

  const pSol = solM + kapiGen - 0.012;
  kutuCiz(ctx, pSol, pencAlt - 0.06, pencGen + 0.06, 0.06, "#eceae3");
  kutuCiz(ctx, pSol, pencAlt, pencGen + 0.012, ustM - pencAlt, "#a7afb7");
  kutuCiz(ctx, pSol + 0.012, pencAlt + 0.012, pencGen - 0.012, ustM - pencAlt - 0.024, "#eff1f3");
  camBolmesiCiz(ctx, pSol + kasa, pencAlt + kasa, pencGen - kasa * 2 + 0.012, ustM - pencAlt - kasa * 2, perdeTipi);
}

function balkonBandCiz(ctx, tur, stil) {
  if (tur === "demir") {
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.18, "#d7d3ca");
    kutuCiz(ctx, 0, 0.155, CEPHE_GENISLIK_M, 0.028, "#ece9e1");
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.03, "#969086");

    for (let x = 0.375; x < CEPHE_GENISLIK_M; x += 0.75) {
      kutuCiz(ctx, x - 0.02, 0.18, 0.04, 0.81, "#4c545c");
    }
    for (const y of [0.24, 0.48, 0.72]) {
      kutuCiz(ctx, 0, y, CEPHE_GENISLIK_M, 0.026, "#555e67");
    }
    kutuCiz(ctx, 0, 0.96, CEPHE_GENISLIK_M, 0.048, "#454d55");
    kutuCiz(ctx, 0, 0.995, CEPHE_GENISLIK_M, 0.015, "#8b949d");
  } else if (tur === "parapet") {
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.16, "#d5d1ca");
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.028, "#948e86");
    kutuCiz(ctx, 0, 0.16, CEPHE_GENISLIK_M, 0.56, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
    kutuCiz(ctx, 0, 0.68, CEPHE_GENISLIK_M, 0.03, "rgba(45, 42, 40, 0.2)");
    kutuCiz(ctx, 0, 0.71, CEPHE_GENISLIK_M, 0.05, "#eae7e0");

    for (let x = 0.5; x < CEPHE_GENISLIK_M; x += 1.0) {
      kutuCiz(ctx, x - 0.02, 0.76, 0.04, 0.23, "#5a626a");
    }
    kutuCiz(ctx, 0, 0.855, CEPHE_GENISLIK_M, 0.026, "#646d76");
    kutuCiz(ctx, 0, 0.965, CEPHE_GENISLIK_M, 0.04, "#525a62");
    kutuCiz(ctx, 0, 0.995, CEPHE_GENISLIK_M, 0.012, "#9ca4ac");
  } else if (tur === "fransiz") {
    for (const merkezX of [1.5, 4.5]) {
      const sol = merkezX - 0.7;
      const gen = 1.4;
      for (let x = sol + 0.14; x <= sol + gen - 0.13; x += 0.37) {
        kutuCiz(ctx, x - 0.016, 0.44, 0.032, 0.54, "#444c54");
      }
      for (const y of [0.52, 0.74, 0.95]) {
        kutuCiz(ctx, sol, y, gen, 0.03, "#3c434a");
      }
      kutuCiz(ctx, sol, 0.972, gen, 0.012, "#868f98");
    }
  }
}

function dokuAyarla(doku, anizotropi, dikeyTekrar = false) {
  doku.colorSpace = THREE.SRGBColorSpace;
  doku.wrapS = THREE.RepeatWrapping;
  doku.wrapT = dikeyTekrar ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  doku.anisotropy = anizotropi;
  return doku;
}

function cepheDokusuOlustur(stil, sira, anizotropi) {
  const tuval = document.createElement("canvas");
  tuval.width = CEPHE_DOKU_PX;
  tuval.height = CEPHE_DOKU_PX;
  const ctx = tuval.getContext("2d");

  sivaTabaniCiz(ctx, stil.siva, 0x31f0a1 + sira * 4099);

  if (stil.balkon === "demir" || stil.balkon === "parapet") {
    // Ust kat balkonunun altina dusen tavan golgesi derinlik hissi verir.
    kutuCiz(ctx, 0, 2.82, CEPHE_GENISLIK_M, 0.18, "rgba(32, 36, 42, 0.16)");
    kutuCiz(ctx, 0, 0.16, CEPHE_GENISLIK_M, 2.66, "rgba(36, 40, 46, 0.05)");
    balkonKapiPencereCiz(ctx, 1.5, stil.perdeler[0]);
    pencereCiz(ctx, 4.5, 0.88, stil.kanat === 3 ? 1.44 : 1.36, 1.44, stil.kanat, stil.perdeler[1], true);
    balkonBandCiz(ctx, stil.balkon, stil);
  } else if (stil.balkon === "fransiz") {
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.13, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.024, "rgba(40, 46, 52, 0.24)");
    pencereCiz(ctx, 1.5, 0.42, 1.36, 1.92, 2, stil.perdeler[0], true, 0.98);
    pencereCiz(ctx, 4.5, 0.42, 1.36, 1.92, 2, stil.perdeler[1], true, 0.98);
    balkonBandCiz(ctx, "fransiz", stil);
  } else {
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.14, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
    kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.025, "rgba(42, 40, 36, 0.24)");
    const gen = stil.kanat === 3 ? 1.44 : 1.36;
    if (sira === 2) {
      kutuCiz(ctx, 1.5 - gen * 0.5 - 0.05, 2.35, gen + 0.1, 0.07, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
      kutuCiz(ctx, 4.5 - gen * 0.5 - 0.05, 2.35, gen + 0.1, 0.07, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
    }
    pencereCiz(ctx, 1.5, 0.89, gen, 1.45, stil.kanat, stil.perdeler[0], true);
    pencereCiz(ctx, 4.5, 0.89, gen, 1.45, stil.kanat, stil.perdeler[1], true);
  }

  return dokuAyarla(new THREE.CanvasTexture(tuval), anizotropi, false);
}

function dukkanBolmesiCiz(ctx, merkezX, tabelaRenk, kapiSagda) {
  const gen = 1.88;
  const sol = merkezX - gen * 0.5;
  const vitrinAlt = 0.12;
  const vitrinYuk = 2.1;
  const cerceve = 0.058;

  kutuCiz(ctx, sol - 0.03, 0, gen + 0.06, vitrinAlt, "#959ba2");
  kutuCiz(ctx, sol, vitrinAlt, gen, vitrinYuk, "#3a4148");
  kutuCiz(ctx, sol + 0.015, vitrinAlt + 0.015, gen - 0.03, vitrinYuk - 0.03, "#5a636c");

  const icSol = sol + cerceve;
  const icAlt = vitrinAlt + cerceve;
  const icGen = gen - cerceve * 2;
  const icYuk = vitrinYuk - cerceve * 2;
  const kayit = 0.048;
  const kapiGen = 0.62;
  const camGen = icGen - kapiGen - kayit;

  const vitrinSol = kapiSagda ? icSol : icSol + kapiGen + kayit;
  const kapiSol = kapiSagda ? icSol + camGen + kayit : icSol;

  const vasistasAlt = icAlt + icYuk - 0.34;
  camBolmesiCiz(ctx, vitrinSol, icAlt, camGen, vasistasAlt - icAlt - 0.035, 0, true);
  kutuCiz(ctx, vitrinSol + 0.06, icAlt + 0.08, camGen - 0.12, 0.36, "rgba(180, 168, 146, 0.12)");
  kutuCiz(ctx, vitrinSol, vasistasAlt - 0.035, camGen, 0.035, "#59626b");
  camBolmesiCiz(ctx, vitrinSol, vasistasAlt, camGen, icAlt + icYuk - vasistasAlt, 0, true);

  kutuCiz(ctx, kapiSol, icAlt, kapiGen, 0.15, "#69727b");
  camBolmesiCiz(ctx, kapiSol, icAlt + 0.15, kapiGen, vasistasAlt - icAlt - 0.185, 0, true);
  kutuCiz(ctx, kapiSol, vasistasAlt - 0.035, kapiGen, 0.035, "#59626b");
  camBolmesiCiz(ctx, kapiSol, vasistasAlt, kapiGen, icAlt + icYuk - vasistasAlt, 0, true);

  const kolX = kapiSagda ? kapiSol + 0.07 : kapiSol + kapiGen - 0.1;
  kutuCiz(ctx, kolX, icAlt + 0.72, 0.03, 0.42, "#cfd6dc");

  const tabSol = sol - 0.02;
  const tabGen = gen + 0.04;
  kutuCiz(ctx, tabSol, 2.2, tabGen, 0.045, "rgba(24, 28, 34, 0.3)");
  kutuCiz(ctx, tabSol, 2.245, tabGen, 0.5, "#343a40");
  kutuCiz(ctx, tabSol + 0.035, 2.28, tabGen - 0.07, 0.43, tabelaRenk);
  kutuCiz(ctx, tabSol + 0.14, 2.39, 0.19, 0.21, "rgba(236, 240, 244, 0.85)");
  kutuCiz(ctx, tabSol + 0.41, 2.46, 0.84, 0.11, "rgba(238, 242, 245, 0.88)");
  kutuCiz(ctx, tabSol + 1.33, 2.46, 0.39, 0.11, "rgba(238, 242, 245, 0.82)");
}

function dukkanDokusuOlustur(stil, sira, anizotropi) {
  const tuval = document.createElement("canvas");
  tuval.width = CEPHE_DOKU_PX;
  tuval.height = CEPHE_DOKU_PX;
  const ctx = tuval.getContext("2d");

  sivaTabaniCiz(ctx, stil.siva, 0x77b219 + sira * 6151);

  kutuCiz(ctx, 0, 0, CEPHE_GENISLIK_M, 0.14, "#7e8389");
  kutuCiz(ctx, 0, 2.86, CEPHE_GENISLIK_M, 0.14, rgbMetin(stil.silme[0], stil.silme[1], stil.silme[2]));
  kutuCiz(ctx, 0, 2.835, CEPHE_GENISLIK_M, 0.025, "rgba(35, 38, 42, 0.24)");

  dukkanBolmesiCiz(ctx, 1.5, stil.tabela[0], true);
  dukkanBolmesiCiz(ctx, 4.5, stil.tabela[1], false);

  return dokuAyarla(new THREE.CanvasTexture(tuval), anizotropi, false);
}

// Sari gunes isigi altinda kahverengiye kaymayan acik beton grisi cati dokusu.
function betonDokusuOlustur(anizotropi) {
  const boyut = 256;
  const tuval = document.createElement("canvas");
  tuval.width = boyut;
  tuval.height = boyut;
  const ctx = tuval.getContext("2d");
  const rng = rastgeleUret(0x4c91e205);
  const resim = ctx.createImageData(boyut, boyut);
  const veri = resim.data;

  for (let i = 0; i < boyut * boyut; i++) {
    const sapma = (rng() - 0.5) * 16 + (rng() < 0.06 ? (rng() - 0.5) * 22 : 0);
    veri[i * 4] = THREE.MathUtils.clamp(Math.round(162 + sapma), 0, 255);
    veri[i * 4 + 1] = THREE.MathUtils.clamp(Math.round(167 + sapma), 0, 255);
    veri[i * 4 + 2] = THREE.MathUtils.clamp(Math.round(173 + sapma), 0, 255);
    veri[i * 4 + 3] = 255;
  }
  ctx.putImageData(resim, 0, 0);
  return dokuAyarla(new THREE.CanvasTexture(tuval), anizotropi, true);
}

// Yan duvarlarda her kat tam bir pencere sirasi gostersin diye v = y / katBoy, u = duvar boyunca mesafe / 6 m.
// Keskin koseler arasindaki duz veya yumusak kavisli cephelerde u surekli ilerler ve tam bolmeler ortalanir.
function cepheUvUygula(geo, katBoy) {
  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  const boyY = Math.max(katBoy, 0.1);

  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / CEPHE_GENISLIK_M;
    uv[i * 2 + 1] = pos.getZ(i) / CEPHE_GENISLIK_M;
  }

  const yanGrup = geo.groups.find((g) => g.materialIndex === 1);
  if (!yanGrup || yanGrup.count < 6) {
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return;
  }

  const kenarSayisi = Math.floor(yanGrup.count / 6);
  const kenarlar = [];
  for (let q = 0; q < kenarSayisi; q++) {
    const taban = yanGrup.start + q * 6;
    const ax = pos.getX(taban);
    const az = pos.getZ(taban);
    const bx = pos.getX(taban + 1);
    const bz = pos.getZ(taban + 1);
    const dx = bx - ax;
    const dz = bz - az;
    const boy = Math.hypot(dx, dz);
    kenarlar.push({
      taban,
      boy,
      tx: boy > 1e-6 ? dx / boy : 1,
      tz: boy > 1e-6 ? dz / boy : 0,
    });
  }

  let ilkKose = -1;
  for (let q = 0; q < kenarSayisi; q++) {
    const onceki = kenarlar[(q - 1 + kenarSayisi) % kenarSayisi];
    const simdiki = kenarlar[q];
    if (onceki.tx * simdiki.tx + onceki.tz * simdiki.tz < KOSE_ESIK) {
      ilkKose = q;
      break;
    }
  }

  const duvarlar = [];
  if (ilkKose === -1) {
    duvarlar.push({ parcalar: kenarlar, kapali: true });
  } else {
    let aktif = [];
    for (let s = 0; s < kenarSayisi; s++) {
      const idx = (ilkKose + s) % kenarSayisi;
      const kenar = kenarlar[idx];
      if (s > 0) {
        const onceki = kenarlar[(idx - 1 + kenarSayisi) % kenarSayisi];
        if (onceki.tx * kenar.tx + onceki.tz * kenar.tz < KOSE_ESIK) {
          duvarlar.push({ parcalar: aktif, kapali: false });
          aktif = [];
        }
      }
      aktif.push(kenar);
    }
    if (aktif.length) duvarlar.push({ parcalar: aktif, kapali: false });
  }

  for (const duvar of duvarlar) {
    let toplamBoy = 0;
    for (const parca of duvar.parcalar) toplamBoy += parca.boy;
    const bolme = toplamBoy < 1.65 ? 0 : Math.round(toplamBoy / 3);
    const ofset = duvar.kapali ? 0 : (bolme * 3 - toplamBoy) * 0.5;

    let birikimli = 0;
    for (const parca of duvar.parcalar) {
      const u0 = (birikimli + ofset) / CEPHE_GENISLIK_M;
      const u1 = (birikimli + parca.boy + ofset) / CEPHE_GENISLIK_M;
      birikimli += parca.boy;

      const t = parca.taban;
      const uDegerleri = [u0, u1, u0, u1, u1, u0];
      for (let k = 0; k < 6; k++) {
        const vi = t + k;
        uv[vi * 2] = uDegerleri[k];
        uv[vi * 2 + 1] = pos.getY(vi) / boyY;
      }
    }
  }

  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function dunyaUvHesapla(posAttr, normAttr, ox, oy, oz, olcek) {
  const sayi = posAttr.count;
  const dizi = new Float32Array(sayi * 2);
  for (let i = 0; i < sayi; i++) {
    const wx = ox + posAttr.getX(i);
    const wy = oy + posAttr.getY(i);
    const wz = oz + posAttr.getZ(i);
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);

    let u, v;
    if (Math.abs(ny) > 0.5) {
      u = wx / olcek;
      v = wz / olcek;
    } else {
      const boy = Math.hypot(nx, nz) || 1;
      const hnx = nx / boy;
      const hnz = nz / boy;
      u = (wx * hnz - wz * hnx) / olcek;
      v = wy / olcek;
    }
    dizi[i * 2] = u;
    dizi[i * 2 + 1] = v;
  }
  return new THREE.BufferAttribute(dizi, 2);
}

async function dokuSetiYukle(yukleyici, ad, anizotropi, tekrar = 1) {
  const [renk, normal, puruz] = await Promise.all([
    yukleyici.loadAsync(`${DOKU_YOLU}/${ad}/renk.jpg`),
    yukleyici.loadAsync(`${DOKU_YOLU}/${ad}/normal.jpg`),
    yukleyici.loadAsync(`${DOKU_YOLU}/${ad}/puruz.jpg`),
  ]);
  renk.colorSpace = THREE.SRGBColorSpace;
  for (const doku of [renk, normal, puruz]) {
    doku.wrapS = THREE.RepeatWrapping;
    doku.wrapT = THREE.RepeatWrapping;
    doku.anisotropy = anizotropi;
    if (tekrar !== 1) doku.repeat.set(tekrar, tekrar);
  }
  return { renk, normal, puruz };
}

function direkOlustur() {
  const grup = new THREE.Group();

  const celikMalz = new THREE.MeshStandardMaterial({ color: 0x7c8288, metalness: 0.65, roughness: 0.42 });
  const kutuMalz = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.3, roughness: 0.55 });
  const muhafazaMalz = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, metalness: 0.2, roughness: 0.38 });
  const kubbeMalz = new THREE.MeshStandardMaterial({ color: 0x22262a, metalness: 0.25, roughness: 0.16 });
  const panelMalz = new THREE.MeshStandardMaterial({ color: 0x1f2d3d, metalness: 0.35, roughness: 0.25 });

  const kaide = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.24, 12), kutuMalz);
  kaide.position.y = 0.12;

  const govde = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.24, DIREK_BOY_M, 16), celikMalz);
  govde.position.y = DIREK_BOY_M * 0.5;

  const kameraGovde = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.22, 16), muhafazaMalz);
  kameraGovde.position.y = DIREK_BOY_M - 0.05;

  const kubbe = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    kubbeMalz
  );
  kubbe.position.y = DIREK_BOY_M + 0.05;

  // Gunes +z (guney) tarafinda oldugu icin panel guneye bakacak sekilde egilir.
  const panelKol = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.42), celikMalz);
  panelKol.position.set(0, 4.5, 0.24);

  const panelCerceve = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.05, 0.78), celikMalz);
  panelCerceve.position.set(0, 4.56, 0.46);
  panelCerceve.rotation.x = Math.PI / 5;

  const panelYuzey = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.02, 0.7), panelMalz);
  panelYuzey.position.set(0, 4.58, 0.47);
  panelYuzey.rotation.x = Math.PI / 5;

  const akuKutusu = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.74, 0.36), kutuMalz);
  akuKutusu.position.set(0, 1.35, -0.32);

  grup.add(kaide, govde, kameraGovde, kubbe, panelKol, panelCerceve, panelYuzey, akuKutusu);
  for (const parca of grup.children) {
    parca.castShadow = true;
    parca.receiveShadow = true;
  }
  return grup;
}

export async function kur(ortak) {
  // 800 m genisligindeki golge haritasinda duvar kendi ustune cizgili golge dusurmesin diye ufak sapma verilir.
  if (ortak.gunes?.shadow) {
    ortak.gunes.shadow.bias = -0.0004;
    ortak.gunes.shadow.normalBias = 0.12;
  }

  const yukleyici = new THREE.TextureLoader();
  const anizotropi = ortak.renderer.capabilities.getMaxAnisotropy();
  const zeminTekrar = Math.round(ZEMIN_BOYUT_M / ZEMIN_DOKU_M);

  const [asfalt, cakilNormal, cakilPuruz] = await Promise.all([
    dokuSetiYukle(yukleyici, "asphalt_02", anizotropi, zeminTekrar),
    yukleyici.loadAsync(`${DOKU_YOLU}/gravel_concrete/normal.jpg`),
    yukleyici.loadAsync(`${DOKU_YOLU}/gravel_concrete/puruz.jpg`),
  ]);
  for (const doku of [cakilNormal, cakilPuruz]) {
    doku.wrapS = THREE.RepeatWrapping;
    doku.wrapT = THREE.RepeatWrapping;
    doku.anisotropy = anizotropi;
  }

  // Sari gunes isigini dengeleyerek asfalti hem cephelerden hem molozdan ayrilan notr gri (~sRGB 110-120) tonda tutar.
  const zeminRenk = new THREE.Color().setRGB(1.05, 1.15, 1.31, THREE.LinearSRGBColorSpace);
  const zeminGeo = new THREE.PlaneGeometry(ZEMIN_BOYUT_M, ZEMIN_BOYUT_M);
  zeminGeo.rotateX(-Math.PI / 2);
  const zeminMalz = new THREE.MeshStandardMaterial({
    map: asfalt.renk,
    normalMap: asfalt.normal,
    roughnessMap: asfalt.puruz,
    color: zeminRenk,
    roughness: 0.95,
    metalness: 0.0,
  });
  const zemin = new THREE.Mesh(zeminGeo, zeminMalz);
  zemin.name = "zemin";
  zemin.receiveShadow = true;
  ortak.sahne.add(zemin);

  const kapakMalz = new THREE.MeshStandardMaterial({
    color: 0xc4c9cf,
    roughness: 0.92,
    metalness: 0.0,
  });

  const ustKatMalzemeleri = STILLER.map((stil, sira) => [
    kapakMalz,
    new THREE.MeshStandardMaterial({
      map: cepheDokusuOlustur(stil, sira, anizotropi),
      roughness: 0.84,
      metalness: 0.0,
    }),
  ]);

  const zeminKatMalzemeleri = STILLER.map((stil, sira) => [
    kapakMalz,
    new THREE.MeshStandardMaterial({
      map: dukkanDokusuOlustur(stil, sira, anizotropi),
      roughness: 0.82,
      metalness: 0.0,
    }),
  ]);

  const catiMalz = new THREE.MeshStandardMaterial({
    map: betonDokusuOlustur(anizotropi),
    normalMap: cakilNormal,
    roughnessMap: cakilPuruz,
    roughness: 0.93,
    metalness: 0.0,
  });

  for (const d of DIREKLER) {
    const direk = direkOlustur();
    direk.name = "direk:" + d.ad;
    direk.position.set(d.x, 0, d.z);
    ortak.sahne.add(direk);
  }

  const binaNesne = new Map();
  for (const bina of ortak.binalar) {
    if (!bina.halka || bina.halka.length < 3) continue;
    if (DIREKLER.some((d) => noktaHalkaIcinde(bina.halka, d.x, d.z))) continue;

    const noktalar = temizHalka(bina.halka);
    if (noktalar.length < 3) continue;

    const mx = bina.merkez.x;
    const mz = bina.merkez.z;

    // Shape XY duzlemindedir; (x, -z) olarak kurup X etrafinda -PI/2 dondurunce dunya (x, y, z) elde edilir.
    const sekil = new THREE.Shape();
    sekil.moveTo(noktalar[0].x - mx, -(noktalar[0].z - mz));
    for (let i = 1; i < noktalar.length; i++) {
      sekil.lineTo(noktalar[i].x - mx, -(noktalar[i].z - mz));
    }
    sekil.closePath();

    const yukseklik = Math.max(Number(bina.yukseklik) || 3, 1.5);
    const katSayisi = Math.max(1, bina.kat > 0 ? Math.round(bina.kat) : Math.round(yukseklik / 3));
    const catiBoy = Math.min(CATI_KALINLIK_M, yukseklik * 0.12);
    const katBoy = (yukseklik - catiBoy) / katSayisi;

    const stilSecim = metinOzeti(String(bina.id)) % STILLER.length;
    const ustMalz = ustKatMalzemeleri[stilSecim];
    const altMalz = katSayisi >= 4 ? zeminKatMalzemeleri[stilSecim] : ustMalz;

    const kalipGeo = new THREE.ExtrudeGeometry(sekil, { depth: katBoy, bevelEnabled: false });
    kalipGeo.rotateX(-Math.PI / 2);
    cepheUvUygula(kalipGeo, katBoy);
    kalipGeo.computeBoundingBox();
    kalipGeo.computeBoundingSphere();

    // Grup merkezi bina tabaninda tutulur ki deprem saliniminda bina kendi temelinden egilsin.
    const grup = new THREE.Group();
    grup.name = String(bina.id);
    grup.position.set(mx, 0, mz);

    const katlar = [];
    for (let k = 0; k < katSayisi; k++) {
      const tabanY = k * katBoy;
      const katMesh = new THREE.Mesh(kalipGeo, k === 0 ? altMalz : ustMalz);
      katMesh.position.set(0, tabanY, 0);
      katMesh.castShadow = true;
      katMesh.receiveShadow = true;
      katMesh.userData = { ilkY: tabanY, yukseklik: katBoy };
      grup.add(katMesh);
      katlar.push(katMesh);
    }

    const catiY = katSayisi * katBoy;
    const catiGeo = new THREE.ExtrudeGeometry(sekil, { depth: catiBoy, bevelEnabled: false });
    catiGeo.rotateX(-Math.PI / 2);
    catiGeo.clearGroups();
    catiGeo.setAttribute(
      "uv",
      dunyaUvHesapla(catiGeo.getAttribute("position"), catiGeo.getAttribute("normal"), mx, catiY, mz, CATI_DOKU_M)
    );

    const catiMesh = new THREE.Mesh(catiGeo, catiMalz);
    catiMesh.position.set(0, catiY, 0);
    catiMesh.castShadow = true;
    catiMesh.receiveShadow = true;
    catiMesh.userData = { ilkY: catiY, yukseklik: catiBoy };
    grup.add(catiMesh);

    ortak.sahne.add(grup);
    binaNesne.set(bina.id, { grup, katlar, cati: catiMesh, bina });
  }

  ortak.binaNesne = binaNesne;
}
