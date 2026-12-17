import * as THREE from "three";

const DOKU_YOLU = "/sahne/varlik/doku";
const DUVAR_DOKULARI = ["concrete_wall_008", "painted_plaster_wall", "beige_wall_001"];
const DUVAR_TONLARI = [0xe8e4dc, 0xdad7d0, 0xede5d6, 0xd2d5d8, 0xe2d6c6];
const CATI_TONLARI = [0x9c9890, 0x8c8984, 0xa8a29a];

const ZEMIN_BOYUT_M = 2000;
const ZEMIN_DOKU_M = 5.0;
const DUVAR_DOKU_M = 3.0;
const CATI_KALINLIK_M = 0.2;
const DIREK_BOY_M = 25.0;

function metinOzeti(metin) {
  let h = 2166136261;
  for (let i = 0; i < metin.length; i++) {
    h ^= metin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

// Rastgele acili cephelerde dokunun sunmemesi icin duvar tegetine ve dunya metresine gore UV hesaplanir.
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
  grup.name = "direk";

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
  const anizotropi = Math.min(ortak.renderer.capabilities.getMaxAnisotropy(), 8);
  const zeminTekrar = Math.round(ZEMIN_BOYUT_M / ZEMIN_DOKU_M);

  const [asfalt, cakil, ...duvarSetleri] = await Promise.all([
    dokuSetiYukle(yukleyici, "asphalt_02", anizotropi, zeminTekrar),
    dokuSetiYukle(yukleyici, "gravel_concrete", anizotropi),
    ...DUVAR_DOKULARI.map((ad) => dokuSetiYukle(yukleyici, ad, anizotropi)),
  ]);

  const zeminGeo = new THREE.PlaneGeometry(ZEMIN_BOYUT_M, ZEMIN_BOYUT_M);
  zeminGeo.rotateX(-Math.PI / 2);
  const zeminMalz = new THREE.MeshStandardMaterial({
    map: asfalt.renk,
    normalMap: asfalt.normal,
    roughnessMap: asfalt.puruz,
    color: 0xd0d3d6,
    roughness: 0.95,
    metalness: 0.0,
  });
  const zemin = new THREE.Mesh(zeminGeo, zeminMalz);
  zemin.name = "zemin";
  zemin.receiveShadow = true;
  ortak.sahne.add(zemin);

  const duvarMalzemeleri = [];
  for (const set of duvarSetleri) {
    for (const ton of DUVAR_TONLARI) {
      duvarMalzemeleri.push(
        new THREE.MeshStandardMaterial({
          map: set.renk,
          normalMap: set.normal,
          roughnessMap: set.puruz,
          color: ton,
          roughness: 0.88,
          metalness: 0.0,
        })
      );
    }
  }

  const catiMalzemeleri = CATI_TONLARI.map(
    (ton) =>
      new THREE.MeshStandardMaterial({
        map: cakil.renk,
        normalMap: cakil.normal,
        roughnessMap: cakil.puruz,
        color: ton,
        roughness: 0.94,
        metalness: 0.0,
      })
  );

  ortak.sahne.add(direkOlustur());

  const binaNesne = new Map();
  for (const bina of ortak.binalar) {
    if (!bina.halka || bina.halka.length < 3) continue;
    if (noktaHalkaIcinde(bina.halka, 0, 0)) continue;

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

    const ozet = metinOzeti(String(bina.id));
    const dokuSecim = ozet % duvarSetleri.length;
    const tonSecim = (ozet >>> 4) % DUVAR_TONLARI.length;
    const duvarMalz = duvarMalzemeleri[dokuSecim * DUVAR_TONLARI.length + tonSecim];
    const catiMalz = catiMalzemeleri[(ozet >>> 9) % catiMalzemeleri.length];

    const kalipGeo = new THREE.ExtrudeGeometry(sekil, { depth: katBoy, bevelEnabled: false });
    kalipGeo.rotateX(-Math.PI / 2);
    kalipGeo.computeBoundingBox();
    kalipGeo.computeBoundingSphere();
    const kalipPos = kalipGeo.getAttribute("position");
    const kalipNorm = kalipGeo.getAttribute("normal");

    // Grup merkezi bina tabaninda tutulur ki deprem saliniminda bina kendi temelinden egilsin.
    const grup = new THREE.Group();
    grup.name = String(bina.id);
    grup.position.set(mx, 0, mz);

    const katlar = [];
    for (let k = 0; k < katSayisi; k++) {
      const tabanY = k * katBoy;
      const katGeo = new THREE.BufferGeometry();
      katGeo.setAttribute("position", kalipPos);
      katGeo.setAttribute("normal", kalipNorm);
      katGeo.setAttribute("uv", dunyaUvHesapla(kalipPos, kalipNorm, mx, tabanY, mz, DUVAR_DOKU_M));
      katGeo.boundingBox = kalipGeo.boundingBox;
      katGeo.boundingSphere = kalipGeo.boundingSphere;

      const katMesh = new THREE.Mesh(katGeo, duvarMalz);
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
      dunyaUvHesapla(catiGeo.getAttribute("position"), catiGeo.getAttribute("normal"), mx, catiY, mz, DUVAR_DOKU_M)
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
