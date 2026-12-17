import { olustur } from "./sahne.js";
import { kur as kurSehir } from "./sehir.js";
import { kur as kurYikim } from "./yikim.js";
import { kur as kurInsanlar } from "./insanlar.js";
import { kur as kurDrone } from "./drone.js";
import { kur as kurPanorama } from "./panorama.js";
import { kur as kurYangin } from "./yangin.js";

const ortak = await olustur(document.getElementById("tuval"));
await kurSehir(ortak);
kurYikim(ortak);
kurYangin(ortak);
await kurInsanlar(ortak);
await kurDrone(ortak);
kurPanorama(ortak);
document.getElementById("bilgi").textContent = `${ortak.binalar.length} bina`;
window.ortak = ortak;
