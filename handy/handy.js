/* eslint-disable @typescript-eslint/explicit-function-return-type */
'use strict'
/*
 * Handy-Seite des Spieltag-Studios. Öffnet die Datei aus der PC-App (lib/handy.ts), setzt Foto und
 * Ergebnis in das fertige Markup ein und zeichnet daraus ein PNG. Alles passiert im Browser.
 */
const $ = (id) => document.getElementById(id)
const STAENDE = ['tH', 'tG', 'hH', 'hG']
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** paket: Datei vom PC. e: Eingaben am Handy (Ergebnis, Fotos als data:-Adresse, Foto je Grafik). */
let paket = null
let e = null
let offen = 0
let fmt = 'a'
let png = null

// ---- Speicher: Paket und Eingaben überstehen ein Neuladen (iOS lädt die Seite nach der Kamera oft neu)
function db(modus, f) {
  return new Promise((ok, fehler) => {
    const o = indexedDB.open('spieltag-handy', 1)
    o.onupgradeneeded = () => o.result.createObjectStore('s')
    o.onerror = () => fehler(o.error)
    o.onsuccess = () => {
      const t = o.result.transaction('s', modus)
      const r = f(t.objectStore('s'))
      t.oncomplete = () => {
        o.result.close()
        ok(r.result)
      }
      t.onerror = () => fehler(t.error)
    }
  })
}
const merke = (k, v) => db('readwrite', (s) => s.put(v, k)).catch(() => undefined)
const hole = (k) => db('readonly', (s) => s.get(k)).catch(() => undefined)

// ---- Zeichnen
const ladeBild = (src) =>
  new Promise((ok, fehler) => {
    const i = new Image()
    i.onload = () => ok(i)
    i.onerror = () => fehler(new Error('Bild kann nicht geöffnet werden'))
    i.src = src
  })
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms))
const mitBildern = (s) => s.replace(/@@(b\d+)@@/g, (_, k) => paket.bilder[k] || '')

const pcFoto = (id) => paket.grafiken.find((g) => g.id === id).foto

/**
 * Foto der Grafik: am Handy geändert, sonst das vom PC. Geändert heißt neues Foto (foto = Nummer in
 * e.fotos) oder nur neuer Ausschnitt (von = Grafik, deren PC-Foto gilt, das Original bleibt am PC).
 */
function fotoVon(g) {
  const h = e.grafiken[g.id]
  if (h) return { ...h, url: h.von ? paket.bilder[pcFoto(h.von).bild] : e.fotos[h.foto] }
  return g.foto ? { ...g.foto, url: paket.bilder[g.foto.bild] } : null
}

function markup(g) {
  const f = g.formate[fmt]
  const foto = f.mit ? fotoVon(g) : null
  const wert = paket.ergebnis ? e.ergebnis : {}
  let s = foto ? f.mit : f.ohne
  for (const k of STAENDE) {
    const w = esc(wert[k] || '')
    // Halbzeit steht in Klammern, die ohne Wert entfallen
    s = s.replaceAll(`(@@${k}@@)`, w ? `(${w})` : '').replaceAll(`@@${k}@@`, w)
  }
  if (foto)
    s = s
      .replaceAll('@@px@@', String(+foto.px))
      .replaceAll('@@py@@', String(+foto.py))
      .replaceAll('@@zoom@@', String(+foto.zoom))
      .replaceAll('@@foto@@', () => foto.url)
  return mitBildern(s)
}

async function zeichne(g) {
  const b = 1080
  const h = fmt === 'a' ? 1350 : 1920
  // DOMParser führt nichts aus, danach ist das Markup sauberes XML für das SVG
  const doc = new DOMParser().parseFromString(markup(g), 'text/html')
  const xml = new XMLSerializer().serializeToString(doc.body.firstElementChild)
  const css = mitBildern(paket.css).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${h}" viewBox="0 0 ${b} ${h}"><foreignObject x="0" y="0" width="${b}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${xml}</div></foreignObject></svg>`
  const i = await ladeBild('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
  const c = document.createElement('canvas')
  c.width = b
  c.height = h
  const x = c.getContext('2d')
  // Safari lädt Schriften und Fotos im SVG erst nach dem ersten Zeichnen, deshalb mehrmals
  const webkit =
    /applewebkit/i.test(navigator.userAgent) && !/chrome|android/i.test(navigator.userAgent)
  for (let n = 0; n < (webkit ? 4 : 1); n++) {
    if (n) await warte(150)
    x.clearRect(0, 0, b, h)
    x.drawImage(i, 0, 0, b, h)
  }
  return new Promise((ok, fehler) =>
    c.toBlob((p) => (p ? ok(p) : fehler(new Error('Kein Bild erhalten'))), 'image/png')
  )
}

let lauf = 0
let adresse = ''
async function neuZeichnen() {
  const meins = ++lauf
  png = null
  $('teilen').disabled = true
  $('stand').textContent = 'Grafik wird erstellt …'
  try {
    const p = await zeichne(paket.grafiken[offen])
    if (meins !== lauf) return
    png = p
    if (adresse) URL.revokeObjectURL(adresse)
    adresse = URL.createObjectURL(p)
    $('grafik').src = adresse
    $('grafik').className = fmt
    $('stand').textContent = ''
    $('teilen').disabled = false
  } catch (f) {
    if (meins === lauf) $('stand').textContent = 'Das hat nicht geklappt: ' + f.message
  }
}
let uhr = 0
function bald() {
  // Bis das neue Bild fertig ist, soll niemand das alte teilen
  $('teilen').disabled = true
  clearTimeout(uhr)
  uhr = setTimeout(() => {
    void merke('eingaben', e)
    void neuZeichnen()
  }, 250)
}

// ---- Oberfläche
function zeigeGrafik() {
  const g = paket.grafiken[offen]
  if (!g.formate[fmt]) fmt = g.formate.a ? 'a' : 'b'
  $('formate').hidden = !(g.formate.a && g.formate.b)
  for (const r of document.querySelectorAll('[name=fmt]')) r.checked = r.value === fmt
  $('wahl').value = String(offen)
  $('fotofeld').hidden = !g.formate[fmt].mit
  const f = fotoVon(g)
  $('ausschnitt').hidden = !f
  if (f) for (const k of ['px', 'py', 'zoom']) $(k).value = f[k]
  void neuZeichnen()
}

function zeigePaket() {
  $('start').hidden = true
  $('arbeit').hidden = false
  $('titel').textContent = paket.titel
  $('wahl').replaceChildren(...paket.grafiken.map((g, i) => new Option(g.name, String(i))))
  $('ergebnis').hidden = !paket.ergebnis
  if (paket.ergebnis) for (const k of STAENDE) $(k).value = e.ergebnis[k] || ''
  offen = Math.min(offen, paket.grafiken.length - 1)
  zeigeGrafik()
}

$('datei').addEventListener('change', async (ev) => {
  const d = ev.target.files[0]
  ev.target.value = ''
  if (!d) return
  try {
    const p = JSON.parse(await d.text())
    if (p.art !== 'spieltag-handy' || !Array.isArray(p.grafiken) || !p.grafiken.length)
      throw new Error()
    if (p.version !== 1) {
      hinweis('Diese Datei braucht eine neuere Handy-Seite. Bitte mit Internet neu laden.')
      return
    }
    paket = p
    e = { ergebnis: { ...p.ergebnis }, fotos: [], grafiken: {} }
    offen = 0
    await merke('paket', paket)
    await merke('eingaben', e)
    zeigePaket()
  } catch {
    hinweis('Das ist keine Handy-Datei aus dem Spieltag-Studio.')
  }
})

function hinweis(t) {
  let p = $('hinweis')
  if (!p) {
    p = document.createElement('p')
    p.id = 'hinweis'
    p.setAttribute('role', 'alert')
    $('start').append(p)
  }
  p.textContent = t
}

$('wahl').addEventListener('change', () => {
  offen = +$('wahl').value
  zeigeGrafik()
})
for (const r of document.querySelectorAll('[name=fmt]'))
  r.addEventListener('change', () => {
    fmt = r.value
    zeigeGrafik()
  })
for (const k of STAENDE)
  $(k).addEventListener('input', () => {
    $(k).value = $(k).value.replace(/\D/g, '')
    e.ergebnis[k] = $(k).value
    bald()
  })

/** Eintrag der Grafik, beim ersten Verschieben des PC-Fotos neu angelegt */
function eigenesFoto(g) {
  if (!e.grafiken[g.id]) {
    const { px, py, zoom } = g.foto
    e.grafiken[g.id] = { von: g.id, px, py, zoom }
  }
  return e.grafiken[g.id]
}
for (const k of ['px', 'py', 'zoom'])
  $(k).addEventListener('input', () => {
    eigenesFoto(paket.grafiken[offen])[k] = +$(k).value
    bald()
  })

$('foto').addEventListener('change', async (ev) => {
  const d = ev.target.files[0]
  ev.target.value = ''
  if (!d) return
  $('stand').textContent = 'Foto wird geladen …'
  const url = URL.createObjectURL(d)
  try {
    const i = await ladeBild(url)
    const k = Math.min(1, 2200 / Math.max(i.naturalWidth, i.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(i.naturalWidth * k)
    c.height = Math.round(i.naturalHeight * k)
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height)
    e.fotos.push(c.toDataURL('image/jpeg', 0.9))
    e.grafiken[paket.grafiken[offen].id] = { foto: e.fotos.length - 1, px: 50, py: 30, zoom: 1 }
    void merke('eingaben', e)
    zeigeGrafik()
  } catch {
    $('stand').textContent = 'Dieses Foto kann der Browser nicht öffnen.'
  } finally {
    URL.revokeObjectURL(url)
  }
})

$('fuer-alle').addEventListener('click', () => {
  const f = eigenesFoto(paket.grafiken[offen])
  for (const g of paket.grafiken)
    if (Object.values(g.formate).some((x) => x.mit)) e.grafiken[g.id] = { ...f }
  void merke('eingaben', e)
  $('stand').textContent = 'Foto in alle Grafiken gesetzt'
})

/** Teilen-Menü des Handys, sonst Datei speichern. Muss direkt im Klick laufen. */
async function gib(datei) {
  if (navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei] })
      return
    } catch (f) {
      if (f.name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(datei)
  a.download = datei.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
const sauber = (s) => s.replace(/[^\wäöüÄÖÜß.-]+/g, '-')

$('teilen').addEventListener('click', () => {
  if (!png) return
  const g = paket.grafiken[offen]
  const name = sauber(`${paket.titel}-${g.name}-${fmt === 'a' ? '4x5' : '9x16'}`) + '.png'
  void gib(new File([png], name, { type: 'image/png' }))
})

$('zurueck').addEventListener('click', () => {
  // Nur Fotos mitgeben, die noch in einer Grafik stecken
  const nr = [...new Set(Object.values(e.grafiken).flatMap((g) => (g.von ? [] : [g.foto])))]
  const neu =
    paket.ergebnis && STAENDE.some((k) => (e.ergebnis[k] || '') !== (paket.ergebnis[k] || ''))
  const r = {
    art: 'spieltag-handy-zurueck',
    version: 1,
    setId: paket.setId,
    fotos: nr.map((n) => e.fotos[n].slice(e.fotos[n].indexOf(',') + 1)),
    grafiken: Object.entries(e.grafiken).map(([id, g]) =>
      g.von ? { ...g, id } : { ...g, id, foto: nr.indexOf(g.foto) }
    )
  }
  if (neu) r.ergebnis = Object.fromEntries(STAENDE.map((k) => [k, e.ergebnis[k] || '']))
  if (!neu && !r.grafiken.length) {
    $('stand').textContent = 'Noch nichts geändert, es gibt nichts zurückzugeben.'
    $('stand').scrollIntoView({ block: 'center' })
    return
  }
  // Als .txt, weil Handys .json nicht über „Teilen“ weitergeben
  void gib(
    new File([JSON.stringify(r)], sauber(`${paket.titel}-vom-Handy`) + '.txt', {
      type: 'text/plain'
    })
  )
})

$('neu').addEventListener('click', () => {
  $('arbeit').hidden = true
  $('start').hidden = false
  scrollTo(0, 0)
})

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => undefined)
void (async () => {
  const p = await hole('paket')
  const x = await hole('eingaben')
  if (!p || !x || paket) return
  paket = p
  e = x
  zeigePaket()
})()
