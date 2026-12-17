import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { enlemBoylam, GONDERIM_BASLIGI, reddedildi } from "./sahne.js";

const DRONE_MODEL_YOLU = "/sahne/varlik/model/drone.glb";
const DRONE_HEDEF_GENISLIK_M = 0.7;
const BASLANGIC_POZ = { x: 20, y: 0, z: 0 };

const NORMAL_HIZ = 7;
const HIZLI_HIZ = 12;
const NORMAL_DIKEY_HIZ = 4;
const HIZLI_DIKEY_HIZ = 7;
const DONUS_HIZI = 1.4;
const HIZLI_DONUS_HIZI = 2.2;
const IVME = 5.5;
const MIN_IRTIFA = 2;
const MAKS_IRTIFA = 120;
const KALKIS_IRTIFA = 3;

const GIMBAL_MIN = -90;
const GIMBAL_MAKS = -30;
const GIMBAL_HIZ = 45;

const KARE_G = 1280;
const KARE_Y = 720;
const KARE_ARALIK_SN = 0.5;
const KUTU_SURE_MS = 1500;
const PIP_KENAR = 12;
const PIP_MAKS_G = 400;

function ilkelDroneOlustur() {
  const govde = new THREE.Group();
  const pervaneler = [];

  const anaMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.6, metalness: 0.3 });
  const kolMat = new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.5, metalness: 0.4 });
  const pervaneMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.7, metalness: 0.1 });
  const diskMat = new THREE.MeshBasicMaterial({
    color: 0x3a4047,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const onIsikMat = new THREE.MeshBasicMaterial({ color: 0x3fa35b });
  const arkaIsikMat = new THREE.MeshBasicMaterial({ color: 0xc94141 });

  // Inis kizaklari y = 0 duzlemine oturur; govde merkez yuksekligi 0.12 m.
  const kasa = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.22), anaMat);
  kasa.position.y = 0.12;
  govde.add(kasa);

  const pil = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.15), kolMat);
  pil.position.set(0, 0.16, 0.01);
  govde.add(pil);

  for (const taraf of [-1, 1]) {
    const kizak = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.24), kolMat);
    kizak.position.set(taraf * 0.1, 0.006, 0);
    govde.add(kizak);
    for (const zOfset of [-0.06, 0.06]) {
      const ayak = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.11, 0.012), kolMat);
      ayak.position.set(taraf * 0.085, 0.06, zOfset);
      ayak.rotation.z = taraf * 0.22;
      govde.add(ayak);
    }
  }

  const kolAcilari = [Math.PI * 0.25, -Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75];
  const motorYaricap = 0.21;

  for (let i = 0; i < kolAcilari.length; i++) {
    const aci = kolAcilari[i];
    const mx = Math.sin(aci) * motorYaricap;
    const mz = -Math.cos(aci) * motorYaricap;

    const kol = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, motorYaricap * 1.15), kolMat);
    kol.position.set(mx * 0.5, 0.125, mz * 0.5);
    kol.rotation.y = -aci;
    govde.add(kol);

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.03, 10), anaMat);
    motor.position.set(mx, 0.14, mz);
    govde.add(motor);

    const isik = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.008, 0.012),
      mz < 0 ? onIsikMat : arkaIsikMat,
    );
    isik.position.set(mx * 0.92, 0.118, mz * 0.92);
    govde.add(isik);

    const pervane = new THREE.Group();
    pervane.position.set(mx, 0.16, mz);
    const kanat = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.004, 0.018), pervaneMat);
    const gobek = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 8), anaMat);
    const disk = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), diskMat);
    disk.rotation.x = -Math.PI / 2;
    pervane.add(kanat, gobek, disk);
    govde.add(pervane);
    pervaneler.push({ nesne: pervane, yon: i % 2 === 0 ? 1 : -1 });
  }

  govde.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });

  return { govde, pervaneler, karistirici: null, ilkel: true };
}

async function droneModeliHazirla() {
  try {
    const gltf = await new GLTFLoader().loadAsync(DRONE_MODEL_YOLU);
    const sahneModel = gltf.scene;
    sahneModel.updateMatrixWorld(true);
    const kutu = new THREE.Box3().setFromObject(sahneModel);
    const boyut = kutu.getSize(new THREE.Vector3());
    const merkez = kutu.getCenter(new THREE.Vector3());
    const maksYatay = Math.max(boyut.x, boyut.z);
    const olcek = maksYatay > 1e-4 && Number.isFinite(maksYatay) ? DRONE_HEDEF_GENISLIK_M / maksYatay : 1;

    console.log("Drone modeli sinir kutusu:", {
      min: kutu.min.toArray().map((v) => Number(v.toFixed(3))),
      max: kutu.max.toArray().map((v) => Number(v.toFixed(3))),
      boyut: boyut.toArray().map((v) => Number(v.toFixed(3))),
      olcek: Number(olcek.toFixed(4)),
      animasyonlar: (gltf.animations || []).map((k) => k.name),
    });

    const modelKok = new THREE.Group();
    modelKok.position.set(
      Number.isFinite(merkez.x) ? -merkez.x : 0,
      Number.isFinite(kutu.min.y) ? -kutu.min.y : 0,
      Number.isFinite(merkez.z) ? -merkez.z : 0,
    );
    modelKok.add(sahneModel);

    const sarmal = new THREE.Group();
    sarmal.scale.setScalar(olcek);
    // glTF modelleri varsayilan olarak +Z yonune bakar; drone ucus yonu -Z oldugu icin 180 derece cevrilir.
    sarmal.rotation.y = Math.PI;
    sarmal.add(modelKok);

    const govde = new THREE.Group();
    govde.add(sarmal);

    sahneModel.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });

    let karistirici = null;
    if (gltf.animations && gltf.animations.length > 0) {
      karistirici = new THREE.AnimationMixer(sahneModel);
      for (const klip of gltf.animations) {
        karistirici.clipAction(klip).play();
      }
      karistirici.update(0);
    }

    return { govde, pervaneler: [], karistirici, ilkel: false };
  } catch (hata) {
    console.info("Drone modeli bulunamadi, ilkel quadcopter kullaniliyor:", hata?.message || hata);
    return ilkelDroneOlustur();
  }
}

function gimbalGorunumuOlustur() {
  const grup = new THREE.Group();
  const govdeMat = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.45, metalness: 0.5 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.15, metalness: 0.8 });

  const kutu = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.055), govdeMat);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.02, 12), lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.z = -0.032;
  grup.add(kutu, lens);
  return grup;
}

function hudOlustur() {
  const panel = document.createElement("div");
  Object.assign(panel.style, {
    position: "fixed",
    right: "12px",
    top: "12px",
    zIndex: "10",
    background: "#24282cdd",
    border: "1px solid #3a3f44",
    padding: "8px 10px",
    color: "#e4e6e8",
    font: "12px/1.45 system-ui, sans-serif",
    fontVariantNumeric: "tabular-nums",
    minWidth: "260px",
    userSelect: "none",
  });

  const tablo = document.createElement("div");
  Object.assign(tablo.style, {
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    columnGap: "12px",
    rowGap: "2px",
  });

  const alanlar = {};
  const satirlar = [
    ["mod", "Drone"],
    ["irtifa", "İrtifa"],
    ["hiz", "Hız"],
    ["yon", "Yön"],
    ["gimbal", "Gimbal"],
    ["konum", "Konum"],
    ["batarya", "Batarya"],
  ];

  for (const [anahtar, etiket] of satirlar) {
    const sol = document.createElement("span");
    sol.textContent = etiket;
    sol.style.color = "#9aa2aa";
    const sag = document.createElement("span");
    sag.style.textAlign = "right";
    tablo.append(sol, sag);
    alanlar[anahtar] = sag;
  }

  const yardim = document.createElement("div");
  yardim.textContent = "K: drone  W/A/S/D: hareket  Q/E: dön  R/F: irtifa  Oklar: kamera açısı";
  Object.assign(yardim.style, {
    marginTop: "6px",
    paddingTop: "6px",
    borderTop: "1px solid #3a3f44",
    fontSize: "11px",
    color: "#9aa2aa",
    whiteSpace: "pre",
  });

  panel.append(tablo, yardim);
  document.body.appendChild(panel);
  return alanlar;
}

function pipTuvaliOlustur() {
  const tuval = document.createElement("canvas");
  Object.assign(tuval.style, {
    position: "fixed",
    right: `${PIP_KENAR}px`,
    bottom: `${PIP_KENAR}px`,
    zIndex: "10",
    // Outline icerigi kaydirmadigi icin WebGL PiP goruntusu ile birebir hizalanir.
    outline: "1px solid #6b727a",
    pointerEvents: "none",
    display: "none",
  });
  document.body.appendChild(tuval);
  return tuval;
}

function tuvalJpegBase64(tuval) {
  return new Promise((coz, reddet) => {
    tuval.toBlob((blob) => {
      if (!blob) {
        reddet(new Error("JPEG olusturulamadi"));
        return;
      }
      const okuyucu = new FileReader();
      okuyucu.onload = () => {
        const metin = okuyucu.result;
        const virgul = metin.indexOf(",");
        coz(virgul >= 0 ? metin.slice(virgul + 1) : metin);
      };
      okuyucu.onerror = () => reddet(okuyucu.error || new Error("Blob okunamadi"));
      okuyucu.readAsDataURL(blob);
    }, "image/jpeg", 0.9);
  });
}

export async function kur(ortak) {
  const { renderer, sahne, kamera, kontrol } = ortak;
  const { govde, pervaneler, karistirici, ilkel } = await droneModeliHazirla();

  const droneGrubu = new THREE.Group();
  droneGrubu.position.set(BASLANGIC_POZ.x, BASLANGIC_POZ.y, BASLANGIC_POZ.z);
  droneGrubu.add(govde);
  // Olcum betikleri drone'u dogrudan bir noktaya koyabilsin diye disari acik.
  ortak.droneGrubu = droneGrubu;

  // Gimbal govde egiminden bagimsiz tutulur; kamera yalnizca yon ve gimbal acisiyla doner.
  const gimbalGrubu = new THREE.Group();
  gimbalGrubu.position.set(0, 0.075, -0.05);
  if (ilkel) gimbalGrubu.add(gimbalGorunumuOlustur());

  const droneKamera = new THREE.PerspectiveCamera(60, KARE_G / KARE_Y, 0.2, 2000);
  gimbalGrubu.add(droneKamera);
  droneGrubu.add(gimbalGrubu);
  sahne.add(droneGrubu);

  let droneModu = false;
  let kalkista = false;
  let yon = 0; // radyan; 0 = kuzey (-z), saat yonunde artar
  let egimDerece = -45;
  let batarya = 100;
  let kareSayaci = 0;
  let hudSayaci = 0;
  let gonderiliyor = false;
  let sonHataGosterildi = false;
  let icRender = false;

  const hiz = new THREE.Vector3();
  const hedefHiz = new THREE.Vector3();
  const kayitliKameraPoz = new THREE.Vector3();
  const kayitliHedef = new THREE.Vector3();
  const takipHedefPoz = new THREE.Vector3();
  const takipBakis = new THREE.Vector3();
  const kameraDunyaPoz = new THREE.Vector3();
  const tuvalBoyut = new THREE.Vector2();
  const basiliTuslar = new Set();

  const hud = hudOlustur();
  const pipTuval = pipTuvaliOlustur();
  const pipCtx = pipTuval.getContext("2d");
  let pipG = PIP_MAKS_G;
  let pipY = Math.round((PIP_MAKS_G * 9) / 16);
  let aktifKutular = [];
  let kutuBitisZamani = 0;

  const yakalamaHedef = new THREE.WebGLRenderTarget(KARE_G, KARE_Y, {
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
  });
  const pikselTampon = new Uint8Array(KARE_G * KARE_Y * 4);
  const yakalamaTuval = document.createElement("canvas");
  yakalamaTuval.width = KARE_G;
  yakalamaTuval.height = KARE_Y;
  const yakalamaCtx = yakalamaTuval.getContext("2d");
  const tersGoruntu = yakalamaCtx.createImageData(KARE_G, KARE_Y);

  function pipBoyutla() {
    renderer.getSize(tuvalBoyut);
    pipG = Math.max(160, Math.min(PIP_MAKS_G, Math.floor(tuvalBoyut.x - PIP_KENAR * 2)));
    pipY = Math.round((pipG * 9) / 16);
    const dpr = Math.min(devicePixelRatio, 2);
    pipTuval.style.width = `${pipG}px`;
    pipTuval.style.height = `${pipY}px`;
    pipTuval.width = Math.round(pipG * dpr);
    pipTuval.height = Math.round(pipY * dpr);
    pipCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    kutulariCiz();
  }

  function kutulariCiz() {
    pipCtx.clearRect(0, 0, pipG, pipY);
    if (!droneModu || !aktifKutular.length || performance.now() >= kutuBitisZamani) return;

    pipCtx.lineWidth = 2;
    pipCtx.font = "11px system-ui, sans-serif";
    for (const k of aktifKutular) {
      const x = k.x * pipG;
      const y = k.y * pipY;
      const w = k.w * pipG;
      const h = k.h * pipY;

      pipCtx.strokeStyle = "#d97706";
      pipCtx.strokeRect(x, y, w, h);

      if (typeof k.guven === "number") {
        const yuzde = k.guven <= 1 ? Math.round(k.guven * 100) : Math.round(k.guven);
        const etiket = `%${yuzde}`;
        const metinG = pipCtx.measureText(etiket).width + 8;
        const etiketY = Math.max(0, y - 16);
        pipCtx.fillStyle = "#1c1f22dd";
        pipCtx.fillRect(x, etiketY, metinG, 16);
        pipCtx.fillStyle = "#e4e6e8";
        pipCtx.fillText(etiket, x + 4, etiketY + 12);
      }
    }
  }

  ortak.droneKutular = (kutular) => {
    aktifKutular = Array.isArray(kutular) ? kutular : [];
    kutuBitisZamani = performance.now() + KUTU_SURE_MS;
    kutulariCiz();
  };

  function yonDereceGetir() {
    return ((THREE.MathUtils.radToDeg(yon) % 360) + 360) % 360;
  }

  function hudGuncelle() {
    hud.mod.textContent = droneModu ? "Aktif" : "Beklemede";
    hud.mod.style.color = droneModu ? "#3fa35b" : "#9aa2aa";
    hud.irtifa.textContent = `${droneGrubu.position.y.toFixed(1)} m`;
    hud.hiz.textContent = `${hiz.length().toFixed(1)} m/s`;
    hud.yon.textContent = `${Math.round(yonDereceGetir())}°`;
    hud.gimbal.textContent = `${Math.round(egimDerece)}°`;
    const { lat, lon } = enlemBoylam(droneGrubu.position.x, droneGrubu.position.z);
    hud.konum.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    hud.batarya.textContent = `%${Math.round(batarya)}`;
    hud.batarya.style.color = batarya <= 15 ? "#d64545" : batarya <= 30 ? "#d9822b" : "#e4e6e8";
  }

  function takipKamerasiniHizala(anlik, dt = 0) {
    const ileriX = Math.sin(yon);
    const ileriZ = -Math.cos(yon);
    takipHedefPoz.set(
      droneGrubu.position.x - ileriX * 5.0,
      Math.max(droneGrubu.position.y + 2.2, 1.2),
      droneGrubu.position.z - ileriZ * 5.0,
    );
    takipBakis.set(
      droneGrubu.position.x + ileriX * 1.5,
      droneGrubu.position.y,
      droneGrubu.position.z + ileriZ * 1.5,
    );

    if (anlik) {
      kamera.position.copy(takipHedefPoz);
    } else {
      kamera.position.lerp(takipHedefPoz, 1 - Math.exp(-8 * dt));
      // OrbitControls.update() maxPolarAngle sinirini asmamasi icin takip kamerasi hedefin ustunde tutulur.
      if (kamera.position.y < takipBakis.y + 1.0) {
        kamera.position.y = takipBakis.y + 1.0;
      }
    }
    // sahne.js dongusu her karede kontrol.update() cagirdigi icin hedef burada guncellenir.
    kontrol.target.copy(takipBakis);
  }

  function droneModuDegistir() {
    droneModu = !droneModu;
    basiliTuslar.clear();
    if (droneModu) {
      kayitliKameraPoz.copy(kamera.position);
      kayitliHedef.copy(kontrol.target);
      kontrol.enabled = false;
      kalkista = droneGrubu.position.y < MIN_IRTIFA;
      kareSayaci = 0;
      pipTuval.style.display = "block";
      pipBoyutla();
      takipKamerasiniHizala(true);
    } else {
      hiz.set(0, 0, 0);
      kalkista = false;
      pipTuval.style.display = "none";
      kamera.position.copy(kayitliKameraPoz);
      kontrol.target.copy(kayitliHedef);
      kontrol.enabled = true;
      kontrol.update();
    }
    hudGuncelle();
  }

  function metinAlaniMi(hedef) {
    return hedef instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(hedef.tagName);
  }

  addEventListener("keydown", (e) => {
    if (metinAlaniMi(e.target)) return;
    if (e.code === "KeyK") {
      if (!e.repeat) droneModuDegistir();
      return;
    }
    if (droneModu && (e.code === "ArrowUp" || e.code === "ArrowDown")) {
      e.preventDefault();
    }
    basiliTuslar.add(e.code);
  });

  addEventListener("keyup", (e) => {
    basiliTuslar.delete(e.code);
  });

  addEventListener("blur", () => {
    basiliTuslar.clear();
  });

  addEventListener("resize", pipBoyutla);

  // sahne.js ana cizimi herKare sonrasinda yaptigi icin PiP ana cizimin hemen ardindan cizilir.
  const asilRender = renderer.render.bind(renderer);

  function pipCiz() {
    renderer.getSize(tuvalBoyut);
    const vx = tuvalBoyut.x - PIP_KENAR - pipG;
    const vy = PIP_KENAR;
    droneKamera.aspect = pipG / pipY;
    droneKamera.updateProjectionMatrix();

    icRender = true;
    droneGrubu.visible = false;
    try {
      renderer.setScissorTest(true);
      renderer.setViewport(vx, vy, pipG, pipY);
      renderer.setScissor(vx, vy, pipG, pipY);
      asilRender(sahne, droneKamera);
    } finally {
      droneGrubu.visible = true;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, tuvalBoyut.x, tuvalBoyut.y);
      icRender = false;
    }
  }

  renderer.render = (s, k) => {
    asilRender(s, k);
    if (droneModu && !icRender && s === sahne && k === kamera && renderer.getRenderTarget() === null) {
      pipCiz();
    }
  };

  async function kareYakalaVeGonder() {
    gonderiliyor = true;
    try {
      droneGrubu.updateMatrixWorld(true);
      droneKamera.aspect = KARE_G / KARE_Y;
      droneKamera.updateProjectionMatrix();

      droneKamera.getWorldPosition(kameraDunyaPoz);
      const { lat, lon } = enlemBoylam(kameraDunyaPoz.x, kameraDunyaPoz.z);
      const poz = {
        lat,
        lon,
        yukseklik_m: kameraDunyaPoz.y,
        yon_derece: yonDereceGetir(),
        egim_derece: egimDerece,
        fov_derece: 60,
        genislik: KARE_G,
        yukseklik: KARE_Y,
      };

      const oncekiHedef = renderer.getRenderTarget();
      icRender = true;
      droneGrubu.visible = false;
      try {
        renderer.setScissorTest(false);
        renderer.setRenderTarget(yakalamaHedef);
        asilRender(sahne, droneKamera);
        renderer.readRenderTargetPixels(yakalamaHedef, 0, 0, KARE_G, KARE_Y, pikselTampon);
      } finally {
        droneGrubu.visible = true;
        renderer.setRenderTarget(oncekiHedef);
        icRender = false;
      }

      const satirBayt = KARE_G * 4;
      const hedefVeri = tersGoruntu.data;
      for (let y = 0; y < KARE_Y; y++) {
        const kaynakBas = (KARE_Y - 1 - y) * satirBayt;
        hedefVeri.set(pikselTampon.subarray(kaynakBas, kaynakBas + satirBayt), y * satirBayt);
      }
      yakalamaCtx.putImageData(tersGoruntu, 0, 0);

      const jpeg = await tuvalJpegBase64(yakalamaTuval);
      const yanit = await fetch("/api/sahne/kare/drone", {
        method: "POST",
        headers: GONDERIM_BASLIGI,
        body: JSON.stringify({ jpeg, poz }),
      });
      if (reddedildi(yanit)) {
        // Baska sekme sahibi; uyari sahnede gorunuyor, konsolu doldurmaya gerek yok.
      } else if (!yanit.ok && !sonHataGosterildi) {
        console.warn("Drone kare gonderimi basarisiz:", yanit.status);
        sonHataGosterildi = true;
      } else if (yanit.ok) {
        sonHataGosterildi = false;
      }
    } catch (hata) {
      if (!sonHataGosterildi) {
        console.warn("Drone kare gonderilemedi:", hata?.message || hata);
        sonHataGosterildi = true;
      }
    } finally {
      gonderiliyor = false;
    }
  }

  gimbalGrubu.rotation.x = THREE.MathUtils.degToRad(egimDerece);
  pipBoyutla();
  hudGuncelle();

  ortak.herKare.push((dt) => {
    if (droneModu) {
      const hizli = basiliTuslar.has("ShiftLeft") || basiliTuslar.has("ShiftRight");
      const yatayHiz = hizli ? HIZLI_HIZ : NORMAL_HIZ;
      const dikeyHiz = hizli ? HIZLI_DIKEY_HIZ : NORMAL_DIKEY_HIZ;
      const donusHizi = hizli ? HIZLI_DONUS_HIZI : DONUS_HIZI;

      const donusGirdi = (basiliTuslar.has("KeyE") ? 1 : 0) - (basiliTuslar.has("KeyQ") ? 1 : 0);
      yon += donusGirdi * donusHizi * dt;

      const gimbalGirdi = (basiliTuslar.has("ArrowUp") ? 1 : 0) - (basiliTuslar.has("ArrowDown") ? 1 : 0);
      if (gimbalGirdi !== 0) {
        egimDerece = THREE.MathUtils.clamp(egimDerece + gimbalGirdi * GIMBAL_HIZ * dt, GIMBAL_MIN, GIMBAL_MAKS);
      }

      const ileriGirdi = (basiliTuslar.has("KeyW") ? 1 : 0) - (basiliTuslar.has("KeyS") ? 1 : 0);
      const sagGirdi = (basiliTuslar.has("KeyD") ? 1 : 0) - (basiliTuslar.has("KeyA") ? 1 : 0);
      const dikeyGirdi = (basiliTuslar.has("KeyR") ? 1 : 0) - (basiliTuslar.has("KeyF") ? 1 : 0);

      const ileriX = Math.sin(yon);
      const ileriZ = -Math.cos(yon);
      const sagX = Math.cos(yon);
      const sagZ = Math.sin(yon);

      let gx = ileriX * ileriGirdi + sagX * sagGirdi;
      let gz = ileriZ * ileriGirdi + sagZ * sagGirdi;
      const yatayUzunluk = Math.hypot(gx, gz);
      if (yatayUzunluk > 1) {
        gx /= yatayUzunluk;
        gz /= yatayUzunluk;
      }

      let vy = dikeyGirdi * dikeyHiz;
      if (kalkista) {
        vy = dikeyGirdi > 0 ? dikeyHiz : NORMAL_DIKEY_HIZ;
        if (droneGrubu.position.y >= KALKIS_IRTIFA) {
          kalkista = false;
          vy = dikeyGirdi * dikeyHiz;
        }
      }

      hedefHiz.set(gx * yatayHiz, vy, gz * yatayHiz);
      hiz.lerp(hedefHiz, 1 - Math.exp(-IVME * dt));
      if (hiz.length() > HIZLI_HIZ) hiz.setLength(HIZLI_HIZ);

      droneGrubu.position.addScaledVector(hiz, dt);
      const altSinir = kalkista ? 0 : MIN_IRTIFA;
      if (droneGrubu.position.y < altSinir) {
        droneGrubu.position.y = altSinir;
        if (hiz.y < 0) hiz.y = 0;
      } else if (droneGrubu.position.y > MAKS_IRTIFA) {
        droneGrubu.position.y = MAKS_IRTIFA;
        if (hiz.y > 0) hiz.y = 0;
      }

      const yerelIleriHiz = hiz.x * ileriX + hiz.z * ileriZ;
      const yerelSagHiz = hiz.x * sagX + hiz.z * sagZ;
      const hedefPitch = THREE.MathUtils.clamp(-yerelIleriHiz * 0.018, -0.22, 0.22);
      const hedefRoll = THREE.MathUtils.clamp(-yerelSagHiz * 0.018, -0.22, 0.22);
      const egimYumusatma = 1 - Math.exp(-8 * dt);
      govde.rotation.x = THREE.MathUtils.lerp(govde.rotation.x, hedefPitch, egimYumusatma);
      govde.rotation.z = THREE.MathUtils.lerp(govde.rotation.z, hedefRoll, egimYumusatma);

      batarya = Math.max(0, batarya - dt / 20);

      droneGrubu.rotation.y = -yon;
      gimbalGrubu.rotation.x = THREE.MathUtils.degToRad(egimDerece);

      takipKamerasiniHizala(false, dt);

      if (aktifKutular.length && performance.now() >= kutuBitisZamani) {
        aktifKutular = [];
        pipCtx.clearRect(0, 0, pipG, pipY);
      }

      kareSayaci += dt;
      if (kareSayaci >= KARE_ARALIK_SN) {
        kareSayaci = 0;
        if (!gonderiliyor) kareYakalaVeGonder();
      }
    } else {
      const sifirla = 1 - Math.exp(-6 * dt);
      govde.rotation.x = THREE.MathUtils.lerp(govde.rotation.x, 0, sifirla);
      govde.rotation.z = THREE.MathUtils.lerp(govde.rotation.z, 0, sifirla);
    }

    if (droneModu || droneGrubu.position.y > 0.2) {
      if (karistirici) {
        karistirici.update(dt);
      }
      for (const p of pervaneler) {
        p.nesne.rotation.y += p.yon * 38 * dt;
      }
    }

    hudSayaci += dt;
    if (hudSayaci >= 0.1) {
      hudSayaci = 0;
      hudGuncelle();
    }
  });
}
