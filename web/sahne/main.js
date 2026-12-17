import { olustur } from "./sahne.js";

const ortak = await olustur(document.getElementById("tuval"));
document.getElementById("bilgi").textContent = `${ortak.binalar.length} bina`;
window.ortak = ortak;
