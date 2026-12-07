// Porzioni: tasto a ciclo, cena ×3,5 che copre il pranzo, pranzo con porzione 0
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prossimaPorzione, pranzoCoperto, IMPOSTAZIONI_PREDEFINITE, impostaGiornoInizio } from "../js/calendario.js";
import { generaPiano } from "../js/pianificatore.js";
import { calcolaSpesa } from "../js/spesa.js";
import { promemoriaDomani } from "../js/promemoria.js";

const ricette = JSON.parse(readFileSync(new URL("../data/ricette.json", import.meta.url)));
const alimenti = JSON.parse(readFileSync(new URL("../data/alimenti.json", import.meta.url)));
const ricettePerId = new Map(ricette.map((r) => [r.id, r]));
const alimentiPerId = new Map(alimenti.map((a) => [a.id, a]));

test("tasto porzioni: 0,5 → 1 → 1,5 → 2,5 → 3,5 → 0,5", () => {
  const giro = [];
  let v = 0.5;
  for (let i = 0; i < 6; i++) { giro.push(v); v = prossimaPorzione(v, 2.5); }
  assert.deepEqual(giro, [0.5, 1, 1.5, 2.5, 3.5, 0.5]);
  // con il pranzo a 0 nelle impostazioni si può sempre tornare a 0
  assert.equal(prossimaPorzione(0, 0), 0.5);
  assert.equal(prossimaPorzione(3.5, 0), 0);
  // valore fuori elenco: si va al successivo
  assert.equal(prossimaPorzione(2, 2), 2.5);
});

test("cena ×3,5 copre il pranzo feriale del giorno dopo", () => {
  // mar 8 dic 2026 è festa (Immacolata): non coperto
  assert.equal(pranzoCoperto("2026-12-08", 3.5), false);
  assert.equal(pranzoCoperto("2026-12-09", 3.5), true); // mercoledì
  assert.equal(pranzoCoperto("2026-12-09", 2.5), false);
  assert.equal(pranzoCoperto("2026-12-12", 3.5), false); // sabato
  assert.equal(pranzoCoperto("2026-12-14", 3.5), true); // lunedì dopo la cena di domenica
  assert.equal(pranzoCoperto("2026-12-10", 3.5, { "2026-12-10": { tipo: "ferie" } }), false);
});

test("spesa: un pasto con porzione 0 non compra niente", () => {
  const r = ricette[0];
  const base = { piano: { "2026-12-09_pranzo": r.id }, sabato: "2026-12-07", ricettePerId, alimentiPerId };
  assert.ok(calcolaSpesa(base).length > 0);
  assert.equal(calcolaSpesa({ ...base, imp: { ...IMPOSTAZIONI_PREDEFINITE, moltPranzoFeriale: 0 } }).length, 0);
  assert.equal(calcolaSpesa({ ...base, porzioni: { "2026-12-09_pranzo": 0 } }).length, 0);
});

test("menù generato: con pranzo feriale a 0 niente piatti nei pranzi feriali", () => {
  impostaGiornoInizio(6);
  const imp = { ...IMPOSTAZIONI_PREDEFINITE, moltPranzoFeriale: 0 };
  const { piano } = generaPiano({ ricette, alimenti, inizio: "2026-12-14", settimane: 1, imp, tentativi: 3 });
  for (const d of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]) {
    assert.equal(piano[`${d}_pranzo`], undefined, d);
    assert.ok(piano[`${d}_cena`], d);
  }
  assert.ok(piano["2026-12-19_pranzo"]); // sabato: pranzo in famiglia
});

test("promemoria: cena ×3,5 e pranzo coperto non 'da scegliere'", () => {
  impostaGiornoInizio(6);
  const r = ricette[0];
  const piano = { "2026-12-09_cena": r.id, "2026-12-10_cena": r.id };
  const l = promemoriaDomani({
    oggi: "2026-12-09", piano, pasti: {}, ricettePerId, alimentiPerId,
    molt: () => 3.5, saltato: (k) => k === "2026-12-10_pranzo", cenaCopre: (k) => k === "2026-12-09_cena",
  });
  assert.ok(l.some((x) => /×3,5: metti da parte il pranzo di domani/.test(x.testo)), JSON.stringify(l));
  assert.ok(!l.some((x) => /da scegliere/.test(x.testo)), JSON.stringify(l));
});

test("cene feriali e cene del weekend con porzioni diverse", async () => {
  const { infoGiorno } = await import("../js/calendario.js");
  const imp = { ...IMPOSTAZIONI_PREDEFINITE, moltCenaFeriale: 2, moltFamiglia: 3 };
  assert.equal(infoGiorno("2026-12-09", {}, imp).moltiplicatori.cena, 2); // mercoledì
  assert.equal(infoGiorno("2026-12-12", {}, imp).moltiplicatori.cena, 3); // sabato
  assert.equal(infoGiorno("2026-12-13", {}, imp).moltiplicatori.cena, 3); // domenica
  assert.equal(infoGiorno("2026-12-08", {}, imp).moltiplicatori.cena, 3); // Immacolata
  assert.equal(infoGiorno("2026-12-12", {}, imp).moltiplicatori.pranzo, 3);
  // impostazioni vecchie, senza il nuovo campo: cene feriali come famiglia
  assert.equal(infoGiorno("2026-12-09", {}, { ...IMPOSTAZIONI_PREDEFINITE, moltFamiglia: 3 }).moltiplicatori.cena, 3);
});

test("ferie e mensa chiusa: anche la cena come nel weekend", async () => {
  const { infoGiorno } = await import("../js/calendario.js");
  const imp = { ...IMPOSTAZIONI_PREDEFINITE, moltCenaFeriale: 2, moltFamiglia: 3 };
  assert.equal(infoGiorno("2026-12-10", { "2026-12-10": { tipo: "ferie" } }, imp).moltiplicatori.cena, 3);
  assert.equal(infoGiorno("2026-12-10", { "2026-12-10": { tipo: "mensa" } }, imp).moltiplicatori.cena, 3);
});
