// Prezzi della spesa: si registra solo quanto si è pagato un prodotto e quanto
// se n'è comprato (niente negozio). Da qui: prezzo al kg / al litro / al pezzo,
// ultimo prezzo, media e andamento.

export const UNITA_PREZZO = { g: "kg", ml: "l", pz: "pz" };
const LIMITE_PREZZO = 10000; // €, oltre è sicuramente un errore di battitura
const LIMITE_QUANTITA = 1e6;

// Chiave di un prodotto nello storico: l'ID dell'alimento, oppure il testo
// delle voci aggiunte a mano (così "Detersivo" di settimane diverse si somma).
export function chiaveProdotto({ alimento, nome }) {
  if (alimento) return alimento;
  return "x:" + String(nome || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// "2,49" / "2.49" / "€ 2,49" -> 2.49 ; testo non valido -> null
export function leggiNumero(testo) {
  const t = String(testo ?? "").replace(/[€\s]/g, "").replace(",", ".");
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Prezzo per kg (g), per litro (ml) o per pezzo (pz)
export function prezzoUnitario(prezzo, quantita, unita) {
  if (!(prezzo > 0) || !(quantita > 0)) return null;
  const div = unita === "g" || unita === "ml" ? quantita / 1000 : quantita;
  return { valore: prezzo / div, unita: UNITA_PREZZO[unita] || "pz" };
}

// Un prezzo letto da Firestore: si tiene solo se ha la forma giusta.
export function pulisciPrezzo(p) {
  if (!p || typeof p !== "object") return null;
  const prezzo = Number(p.prezzo), quantita = Number(p.quantita);
  if (!(prezzo > 0 && prezzo <= LIMITE_PREZZO)) return null;
  if (!(quantita > 0 && quantita <= LIMITE_QUANTITA)) return null;
  if (!["g", "ml", "pz"].includes(p.unita)) return null;
  if (typeof p.data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.data)) return null;
  const prodotto = typeof p.prodotto === "string" ? p.prodotto.slice(0, 140) : "";
  if (!prodotto) return null;
  // quantità della lista (stessa unità): se si è comprato di più, nella
  // settimana conta solo il costo di questa
  const richiesta = Number(p.richiesta);
  return {
    prodotto, prezzo, quantita, unita: p.unita, data: p.data,
    ...(richiesta > 0 && richiesta <= LIMITE_QUANTITA ? { richiesta } : {}),
    nome: typeof p.nome === "string" ? p.nome.slice(0, 120) : "",
    quando: Number(p.quando) || 0,
  };
}

// Storico di un prodotto, dal più recente; i prezzi con unità diversa
// (es. una voce libera prima in pezzi poi in grammi) restano separati.
export function storico(prezzi, prodotto) {
  return Object.entries(prezzi)
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => p.prodotto === prodotto)
    .sort((a, b) => b.data.localeCompare(a.data) || b.quando - a.quando)
    .map((p) => ({ ...p, unitario: prezzoUnitario(p.prezzo, p.quantita, p.unita) }));
}

// Ultimo prezzo unitario, media di tutti e andamento rispetto alla media dei
// precedenti: "su" se l'ultimo costa più del 3% in più, "giu" se meno del 3%.
export function statistiche(lista) {
  if (!lista.length) return null;
  const ultimo = lista[0].unitario;
  const stessi = lista.filter((p) => p.unitario.unita === ultimo.unita);
  const media = stessi.reduce((s, p) => s + p.unitario.valore, 0) / stessi.length;
  let tendenza = null;
  if (stessi.length > 1) {
    const prec = stessi.slice(1);
    const mediaPrec = prec.reduce((s, p) => s + p.unitario.valore, 0) / prec.length;
    const diff = (ultimo.valore - mediaPrec) / mediaPrec;
    tendenza = diff > 0.03 ? "su" : diff < -0.03 ? "giu" : "uguale";
  }
  return { ultimo, media, tendenza, n: stessi.length, data: lista[0].data };
}

export function formattaEuro(v) {
  return v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
export function formattaUnitario(u) {
  return u ? `${formattaEuro(u.valore)}/${u.unita}` : "";
}

// Costo di una quantità dato un prezzo al kg / al litro / al pezzo
export function costoDaUnitario(unitario, quantita, unita) {
  if (!(unitario > 0) || !(quantita > 0)) return null;
  return unitario * (unita === "g" || unita === "ml" ? quantita / 1000 : quantita);
}

// Costo da contare nella settimana per un prezzo pagato: se si è comprato più
// della quantità della lista, solo la parte che serviva (prezzo unitario ×
// quantità della lista); altrimenti tutto il pagato.
export function costoConteggiato(p) {
  if (!p || !(p.prezzo > 0)) return 0;
  if (p.richiesta > 0 && p.quantita > p.richiesta) return p.prezzo * p.richiesta / p.quantita;
  return p.prezzo;
}

// Unità in cui scrivere la quantità comprata: kg / l da 1000 g / ml in su
// (come sull'etichetta), altrimenti g, ml, pz. fattore = da unità scritta a g/ml.
export function unitaInserimento(q, unita) {
  if (unita === "g" && q >= 1000) return { nome: "kg", fattore: 1000 };
  if (unita === "ml" && q >= 1000) return { nome: "l", fattore: 1000 };
  return { nome: unita || "pz", fattore: 1 };
}
// 1.4 -> "1,4" (al massimo 3 decimali) per i campi da compilare
export function numeroCampo(v) {
  return String(Math.round(v * 1000) / 1000).replace(".", ",");
}

// Costo previsto di una voce della spesa: il prezzo pagato questa settimana,
// altrimenti l'ultimo prezzo vero, altrimenti la stima iniziale dell'alimento.
// I prezzi veri, appena ci sono, prendono sempre il posto della stima.
export function costoVoce({ pagato, st, stima, quantita, unita }) {
  if (pagato) return { valore: costoConteggiato(pagato), fonte: "pagato" };
  if (st && st.ultimo.unita === (UNITA_PREZZO[unita] || "pz")) {
    const v = costoDaUnitario(st.ultimo.valore, quantita, unita);
    if (v) return { valore: v, fonte: "ultimo" };
  }
  const v = costoDaUnitario(stima, quantita, unita);
  return v ? { valore: v, fonte: "stima" } : null;
}

// Quanto si è speso davvero (solo prezzi scritti, niente stime; di ciò che si è
// comprato in più della lista conta solo la parte che serviva).
// Settimana = quella del menù (la chiave del prezzo inizia con il suo lunedì),
// altrimenti quella della data di acquisto; mese = mese della data di acquisto.
export function spesaReale(prezzi, lunediDi) {
  const settimane = new Map(), mesi = new Map();
  for (const [id, p] of Object.entries(prezzi || {})) {
    if (!(p?.prezzo > 0) || typeof p.data !== "string") continue;
    const sett = /^\d{4}-\d{2}-\d{2}_/.test(id) ? id.slice(0, 10) : lunediDi(p.data);
    const c = costoConteggiato(p);
    settimane.set(sett, (settimane.get(sett) || 0) + c);
    const mese = p.data.slice(0, 7);
    mesi.set(mese, (mesi.get(mese) || 0) + c);
  }
  return { settimane, mesi };
}
