/* eslint-disable @typescript-eslint/explicit-function-return-type */
'use strict'
/*
 * Handy-Seite des Spieltag-Studios. Öffnet das Set aus der PC-App (lib/handy.ts), als Datei oder
 * über die Kopplung, setzt Foto und Ergebnis in das fertige Markup ein und zeichnet daraus ein PNG.
 */
const $ = (id) => document.getElementById(id)
const STAENDE = ['tH', 'tG', 'hH', 'hG']
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** paket: Datei vom PC. e: Eingaben am Handy (Ergebnis, Fotos als data:-Adresse, Foto je Grafik). */
let paket = null
let e = null
let offen = 0
let fmt = 'a'
// Beitrag 4:5, Beitrag 3:4, Story 9:16
const HOEHE = { a: 1350, c: 1440, b: 1920 }
const DATEI = { a: '4x5', c: '3x4', b: '9x16' }
let png = null
const ZOOM_MAX = 4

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

/** Kurze blob:-Adresse zu einer data:-Adresse, damit die Vorschau beim Ziehen flüssig bleibt. */
const adressen = new Map()
function blobAdresse(data) {
  if (!data) return ''
  if (!adressen.has(data)) {
    const komma = data.indexOf(',')
    const roh = atob(data.slice(komma + 1))
    const typ = data.slice(5, data.indexOf(';'))
    const b = new Blob([Uint8Array.from(roh, (c) => c.charCodeAt(0))], { type: typ })
    adressen.set(data, URL.createObjectURL(b))
  }
  return adressen.get(data)
}
const mitBildern = (s, live) =>
  s.replace(/@@(b\d+)@@/g, (_, k) => (live ? blobAdresse(paket.bilder[k]) : paket.bilder[k] || ''))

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

/** Markup mit Ergebnis. bild liefert zur Nummer die Adresse, bei live steht der Ausschnitt in CSS-Variablen. */
function markup(g, f, live) {
  const foto = f.mit ? fotoVon(g) : null
  const wert = paket.ergebnis ? e.ergebnis : {}
  let s = foto ? f.mit : f.ohne
  for (const k of STAENDE) {
    const w = esc(wert[k] || '')
    // Halbzeit steht in Klammern, die ohne Wert entfallen
    s = s.replaceAll(`(@@${k}@@)`, w ? `(${w})` : '').replaceAll(`@@${k}@@`, w)
  }
  // Freigestellte Porträts kommen als PNG vom PC, Fotos vom Handy haben immer einen Hintergrund
  s = s.replaceAll('@@frei@@', !foto || foto.url.startsWith('data:image/png') ? 'frei' : '')
  if (!foto) return mitBildern(s, live)
  if (live)
    s = s
      .replaceAll('@@px@@%', 'calc(var(--px) * 1%)')
      .replaceAll('@@py@@%', 'calc(var(--py) * 1%)')
      .replaceAll('@@zoom@@', 'var(--zoom)')
  s = s
    .replaceAll('@@px@@', String(+foto.px))
    .replaceAll('@@py@@', String(+foto.py))
    .replaceAll('@@zoom@@', String(+foto.zoom))
    .replaceAll('@@foto@@', () => (live ? blobAdresse(foto.url) : foto.url))
  return mitBildern(s, live)
}

async function zeichne(g) {
  const b = 1080
  const h = HOEHE[fmt]
  // DOMParser führt nichts aus, danach ist das Markup sauberes XML für das SVG
  const doc = new DOMParser().parseFromString(markup(g, g.formate[fmt]), 'text/html')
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

// ---- Vorschau: dasselbe Markup direkt in der Seite, das PNG zum Teilen entsteht danach
let gestaltung = ''
function ladeGestaltung() {
  const FONT = /@font-face\s*{[^}]*}/g
  // Schriften gelten nur im Dokument, der Rest bleibt je Vorschau abgeschottet
  let st = $('schriften')
  if (!st) {
    st = document.createElement('style')
    st.id = 'schriften'
    document.head.append(st)
  }
  st.textContent = mitBildern((paket.css.match(FONT) || []).join('\n'))
  gestaltung = mitBildern(paket.css.replace(FONT, ''), true).replaceAll(':root', ':host')
}

function vorschau(el, g, format, breite) {
  const k = breite / 1080
  const wurzel = el.shadowRoot || el.attachShadow({ mode: 'open' })
  wurzel.innerHTML = `<style>${gestaltung}</style>${markup(g, g.formate[format], true)}`
  wurzel.lastElementChild.style.setProperty('--k', k)
  el.style.width = breite + 'px'
  el.style.height = k * HOEHE[format] + 'px'
  ausschnittZeigen(el, fotoVon(g))
}
function ausschnittZeigen(el, f) {
  if (f) for (const k of ['px', 'py', 'zoom']) el.style.setProperty('--' + k, +f[k])
}

const kachel = (i) => $('wahl').children[i]?.firstElementChild
function kachelZeigen(i) {
  const g = paket.grafiken[i]
  vorschau(kachel(i), g, g.formate.a ? 'a' : 'b', g.formate.a ? 56 : 40)
}
function grosseVorschau() {
  const h = HOEHE[fmt] / 1080
  const breite = Math.min(innerWidth - 28, 420, Math.max(310, innerHeight * 0.42) / h)
  vorschau($('grafik'), paket.grafiken[offen], fmt, Math.round(breite))
}

// ---- PNG im Hintergrund, damit „Teilen“ direkt im Klick laufen kann
let lauf = 0
let uhr = 0
function pngVeraltet() {
  lauf++
  png = null
  $('teilen').disabled = true
  $('teilen-text').textContent = 'Moment …'
  clearTimeout(uhr)
  uhr = setTimeout(() => void neuesPng(), 350)
}
async function neuesPng() {
  const meins = lauf
  try {
    const p = await zeichne(paket.grafiken[offen])
    if (meins !== lauf) return
    png = p
    $('teilen').disabled = false
  } catch (f) {
    if (meins === lauf) toast('Das hat nicht geklappt: ' + f.message)
  }
  if (meins === lauf) $('teilen-text').textContent = 'Teilen'
}
let merkUhr = 0
function geaendert() {
  e.offen = true
  clearTimeout(merkUhr)
  merkUhr = setTimeout(() => void merke('eingaben', e), 250)
  pngVeraltet()
}

let toastUhr = 0
function toast(t) {
  $('toast').textContent = t
  $('toast').classList.add('an')
  clearTimeout(toastUhr)
  toastUhr = setTimeout(() => $('toast').classList.remove('an'), 3500)
}

// ---- Oberfläche
function zeigeGrafik() {
  const g = paket.grafiken[offen]
  if (!g.formate[fmt]) fmt = g.formate.a ? 'a' : 'b'
  const f = g.formate[fmt]
  $('formate').hidden = Object.keys(g.formate).length < 2
  for (const r of document.querySelectorAll('[name=fmt]')) {
    r.checked = r.value === fmt
    r.parentElement.hidden = !g.formate[r.value]
  }
  ;[...$('wahl').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === offen)))
  // Nur die Felder zeigen, die in dieser Grafik vorkommen
  const hat = (k) => !!paket.ergebnis && f.ohne.includes(`@@${k}@@`)
  $('feld-ende').hidden = !hat('tH') && !hat('tG')
  $('feld-halb').hidden = !hat('hH') && !hat('hG')
  $('ergebnis').hidden = $('feld-ende').hidden && $('feld-halb').hidden
  $('fotofeld').hidden = !f.mit
  $('ohne-eingabe').hidden = !$('ergebnis').hidden || !$('fotofeld').hidden
  const foto = f.mit ? fotoVon(g) : null
  $('foto-text').textContent = foto ? 'Anderes Foto' : 'Foto wählen'
  for (const x of document.querySelectorAll('.zuschnitt')) x.hidden = !foto
  $('grafik').classList.toggle('pan', !!foto)
  $('grafik').setAttribute(
    'aria-label',
    `Vorschau ${g.name}` + (foto ? ', Pfeiltasten verschieben das Foto' : '')
  )
  mass = null
  if (foto)
    void ladeBild(blobAdresse(foto.url)).then(
      (i) => {
        if (paket.grafiken[offen] === g) mass = { b: i.naturalWidth, h: i.naturalHeight }
      },
      () => undefined
    )
  grosseVorschau()
  pngVeraltet()
}

function zeigePaket() {
  $('start').hidden = true
  $('arbeit').hidden = false
  $('wechseln').hidden = false
  $('titel').textContent = paket.kopf?.titel || paket.titel
  $('datum').textContent = paket.kopf?.sub || ''
  ladeGestaltung()
  $('wahl').replaceChildren(
    ...paket.grafiken.map((g, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      const s = document.createElement('span')
      s.textContent = g.name
      b.append(document.createElement('div'), s)
      b.addEventListener('click', () => {
        offen = i
        zeigeGrafik()
        b.scrollIntoView({ block: 'nearest', inline: 'center' })
      })
      return b
    })
  )
  paket.grafiken.forEach((_, i) => kachelZeigen(i))
  if (paket.ergebnis) for (const k of STAENDE) $(k).value = e.ergebnis[k] || ''
  offen = Math.min(offen, paket.grafiken.length - 1)
  zeigeGrafik()
}

async function oeffne(ev) {
  const d = ev.target.files[0]
  ev.target.value = ''
  if (d) await oeffneText(await d.text())
}

/** eingaben: behaltene Eingaben zum selben Set. Liefert, ob das Paket brauchbar war. */
async function oeffneText(text, eingaben) {
  let p
  try {
    p = JSON.parse(text)
  } catch {
    p = null
  }
  if (p?.art !== 'spieltag-handy' || !Array.isArray(p.grafiken) || !p.grafiken.length)
    return void hinweis('Das ist keine Handy-Datei aus dem Spieltag-Studio.')
  if (p.version !== 1)
    return void hinweis('Dieses Set braucht eine neuere Handy-Seite. Bitte mit Internet neu laden.')
  for (const u of adressen.values()) URL.revokeObjectURL(u)
  adressen.clear()
  const selbes = paket?.setId === p.setId
  const war = selbes && paket.grafiken[offen].id
  const alt = paket
  paket = p
  e = eingaben
    ? uebertrage(eingaben, alt)
    : { ergebnis: { ...p.ergebnis }, fotos: [], grafiken: {} }
  offen = Math.max(
    0,
    p.grafiken.findIndex((g) => g.id === war)
  )
  $('hinweis')?.remove()
  $('neu').hidden = true
  neu = null
  zeigePaket()
  if (!selbes) scrollTo(0, 0)
  await merke('paket', paket)
  await merke('eingaben', e)
  return true
}

/** Eingaben ins neue Paket mitnehmen, soweit es die Grafiken noch gibt */
function uebertrage(x, alt) {
  const da = (id) => paket.grafiken.find((g) => g.id === id)
  const grafiken = Object.fromEntries(
    Object.entries(x.grafiken).filter(([id, g]) => da(id) && (!g.von || da(g.von)?.foto))
  )
  // Am Handy nicht angefasste Zahlen gelten wie am PC
  const ergebnis = { ...paket.ergebnis }
  for (const k of STAENDE)
    if ((x.ergebnis[k] || '') !== (alt.ergebnis?.[k] || '')) ergebnis[k] = x.ergebnis[k]
  return { ...x, grafiken, ergebnis }
}
for (const x of document.querySelectorAll('.datei')) x.addEventListener('change', oeffne)

function hinweis(t) {
  if (paket) return toast(t)
  let p = $('hinweis')
  if (!p) {
    p = document.createElement('p')
    p.id = 'hinweis'
    p.className = 'warn'
    p.setAttribute('role', 'alert')
    $('datei').closest('.karte').append(p)
  }
  p.textContent = t
}

for (const r of document.querySelectorAll('[name=fmt]'))
  r.addEventListener('change', () => {
    fmt = r.value
    zeigeGrafik()
  })
for (const k of STAENDE)
  $(k).addEventListener('input', () => {
    $(k).value = $(k).value.replace(/\D/g, '')
    e.ergebnis[k] = $(k).value
    grosseVorschau()
    paket.grafiken.forEach(
      (g, i) => Object.values(g.formate)[0].ohne.includes(`@@${k}@@`) && kachelZeigen(i)
    )
    geaendert()
  })

/** Eintrag der Grafik, beim ersten Verschieben des PC-Fotos neu angelegt */
function eigenesFoto(g) {
  if (!e.grafiken[g.id]) {
    const { px, py, zoom } = g.foto
    e.grafiken[g.id] = { von: g.id, px, py, zoom }
  }
  return e.grafiken[g.id]
}

// ---- Foto im Bild ziehen und zoomen, gerechnet wie in der PC-App (lib/ausschnitt.ts)
let mass = null
const begrenze = (v, von, bis) => Math.max(von, Math.min(bis, v))
function rahmen() {
  const vp = $('grafik').shadowRoot.querySelector('.vp')
  const r = (vp.querySelector('.ph') || vp).getBoundingClientRect()
  const k = vp.getBoundingClientRect().width / 1080
  return { x: r.left, y: r.top, b: r.width / k, h: r.height / k, k }
}
function aendereFoto(f) {
  if (!mass || !fotoVon(paket.grafiken[offen])) return
  const x = eigenesFoto(paket.grafiken[offen])
  f(x, rahmen())
  ausschnittZeigen($('grafik'), x)
  ausschnittZeigen(kachel(offen), x)
  geaendert()
}
const groesse = (r, zoom) => {
  const f = Math.max(r.b / mass.b, r.h / mass.h) * zoom
  return { b: mass.b * f, h: mass.h * f }
}
function schiebe(dx, dy) {
  aendereFoto((x, r) => {
    const m = groesse(r, x.zoom)
    const achse = (p, d, frei) => (frei < 1 ? p : begrenze(p - (d / frei) * 100, 0, 100))
    x.px = achse(x.px, dx / r.k, m.b - r.b)
    x.py = achse(x.py, dy / r.k, m.h - r.h)
  })
}
/** Der Punkt cx/cy (Bildschirm) bleibt unter dem Finger, ohne Angabe die Mitte. */
function zoome(faktor, cx, cy) {
  aendereFoto((x, r) => {
    const zoom = begrenze(x.zoom * faktor, 1, ZOOM_MAX)
    const alt = groesse(r, x.zoom)
    const neu = groesse(r, zoom)
    const achse = (p, c, breit, a, n) => {
      if (n - breit < 1) return p
      const links = c - (c - (p / 100) * (breit - a)) * (n / a)
      return begrenze((links / (breit - n)) * 100, 0, 100)
    }
    x.px = achse(x.px, cx === undefined ? r.b / 2 : (cx - r.x) / r.k, r.b, alt.b, neu.b)
    x.py = achse(x.py, cy === undefined ? r.h / 2 : (cy - r.y) / r.k, r.h, alt.h, neu.h)
    x.zoom = Math.round(zoom * 1000) / 1000
  })
}
const zuruecksetzen = () => aendereFoto((x) => Object.assign(x, { px: 50, py: 30, zoom: 1 }))

const finger = new Map()
let tipp = { zeit: 0, x: 0, y: 0 }
let bewegt = 0
const lage = () => {
  const [a, b = a] = [...finger.values()]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, weit: Math.hypot(a.x - b.x, a.y - b.y) }
}
$('grafik').addEventListener('pointerdown', (ev) => {
  if (!$('grafik').classList.contains('pan')) return
  if (!finger.size) bewegt = 0
  finger.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
  $('grafik').setPointerCapture(ev.pointerId)
})
$('grafik').addEventListener('pointermove', (ev) => {
  if (!finger.has(ev.pointerId)) return
  const vor = lage()
  finger.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
  const nach = lage()
  bewegt += Math.hypot(nach.x - vor.x, nach.y - vor.y) + Math.abs(nach.weit - vor.weit)
  // Ein Antippen soll das Foto nicht verrücken
  if (bewegt < 4) return
  schiebe(nach.x - vor.x, nach.y - vor.y)
  if (finger.size > 1 && vor.weit > 0) zoome(nach.weit / vor.weit, nach.x, nach.y)
})
const los = (ev) => {
  if (!finger.delete(ev.pointerId) || finger.size || bewegt >= 4 || ev.type !== 'pointerup') return
  const doppelt =
    ev.timeStamp - tipp.zeit < 350 && Math.hypot(ev.clientX - tipp.x, ev.clientY - tipp.y) < 30
  if (doppelt) zuruecksetzen()
  tipp = { zeit: doppelt ? 0 : ev.timeStamp, x: ev.clientX, y: ev.clientY }
}
$('grafik').addEventListener('pointerup', los)
$('grafik').addEventListener('pointercancel', los)
$('grafik').addEventListener('keydown', (ev) => {
  const weg = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[
    ev.key
  ]
  if (!weg || !$('grafik').classList.contains('pan')) return
  ev.preventDefault()
  schiebe(...weg)
})
$('groesser').addEventListener('click', () => zoome(1.15))
$('kleiner').addEventListener('click', () => zoome(1 / 1.15))
addEventListener('resize', () => paket && !$('arbeit').hidden && grosseVorschau())

$('foto').addEventListener('change', async (ev) => {
  const d = ev.target.files[0]
  ev.target.value = ''
  if (!d) return
  toast('Foto wird geladen …')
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
    geaendert()
    kachelZeigen(offen)
    zeigeGrafik()
    $('toast').classList.remove('an')
  } catch {
    toast('Dieses Foto kann der Browser nicht öffnen.')
  } finally {
    URL.revokeObjectURL(url)
  }
})

$('fuer-alle').addEventListener('click', () => {
  const f = eigenesFoto(paket.grafiken[offen])
  for (const g of paket.grafiken)
    if (Object.values(g.formate).some((x) => x.mit)) e.grafiken[g.id] = { ...f }
  paket.grafiken.forEach((_, i) => kachelZeigen(i))
  geaendert()
  toast('Foto in allen Grafiken gesetzt')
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
  const name = sauber(`${paket.titel}-${g.name}-${DATEI[fmt]}`) + '.png'
  void gib(new File([png], name, { type: 'image/png' }))
})

/** Was am Handy geändert wurde, null ohne Änderung */
function rueckgabe() {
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
  return neu || r.grafiken.length ? r : null
}

$('zurueck').addEventListener('click', () => {
  const r = rueckgabe()
  if (!r) return toast('Noch nichts geändert, es gibt nichts zurückzugeben.')
  if (koppel && !koppelEnde) return void schickeAnPc()
  // Als .txt, weil Handys .json nicht über „Teilen“ weitergeben
  void gib(
    new File([JSON.stringify(r)], sauber(`${paket.titel}-vom-Handy`) + '.txt', {
      type: 'text/plain'
    })
  )
})

// ---- Kopplung: Set und Rückgabe verschlüsselt über den Zwischenspeicher (release/kopplung).
// Gegenstück am PC: src/main/kopplung.ts und kopplungKrypto.ts.
const SPEICHER = 'https://kopplung.christophpabel.de/v1'
/** k: Geheimnis aus dem QR-Code, pc: Fassung des geladenen Sets, rueck: Fassung der Rückgabe */
let koppel = null
/** Am PC getrennt: „An den PC“ gibt dann wieder eine Datei aus */
let koppelEnde = false
/** Anderer Spieltag vom PC, während hier noch Ungesendetes steht */
let neu = null
const bytes = (s) => new TextEncoder().encode(s)

let zugang = null
async function schluessel() {
  if (zugang?.k === koppel.k) return zugang
  const { k } = koppel
  const roh = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const s = crypto.subtle
  const basis = await s.importKey('raw', roh, 'HKDF', false, ['deriveBits', 'deriveKey'])
  const p = (zweck) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: new Uint8Array(),
    info: bytes('spieltag-' + zweck)
  })
  const raum = new Uint8Array(await s.deriveBits(p('raum'), basis, 128))
  const key = await s.deriveKey(p('schluessel'), basis, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt'
  ])
  zugang = { k, key, raum: [...raum].map((b) => b.toString(16).padStart(2, '0')).join('') }
  return zugang
}
const gcm = (iv, fach) => ({ name: 'AES-GCM', iv, additionalData: bytes(fach) })
const ruf = async (fach, init = {}) =>
  fetch(`${SPEICHER}/${(await schluessel()).raum}/${fach}`, init)

/** Ungesendetes oder am PC noch nicht Übernommenes darf ein neues Paket nicht überschreiben. */
async function nochGebraucht() {
  if (!paket || !rueckgabe()) return false
  if (e.offen || !koppel.rueck) return true
  const r = await ruf('handy', { headers: { 'if-none-match': koppel.rueck } })
  void r.body?.cancel()
  return r.status !== 404
}

async function abgleichen() {
  if (!koppel || document.visibilityState === 'hidden') return
  const { k } = koppel
  try {
    if (e?.wartet) await schickeAnPc(true)
    const marke = neu?.marke || koppel.pc
    const r = await ruf('pc', { headers: marke ? { 'if-none-match': marke } : {} })
    koppelEnde = r.status === 404
    if (koppelEnde)
      return koppelText(
        'Am PC liegt noch kein Spieltag bereit. Die App muss dort offen und gekoppelt sein.'
      )
    if (r.status !== 200) return
    const daten = new Uint8Array(await r.arrayBuffer())
    const { key } = await schluessel()
    const klar = await crypto.subtle.decrypt(gcm(daten.slice(0, 12), 'pc'), key, daten.slice(12))
    const text = new TextDecoder().decode(klar)
    const p = JSON.parse(text)
    const gleich = paket?.setId === p.setId
    const halten = await nochGebraucht()
    // Inzwischen neu gekoppelt oder der Finger liegt gerade auf dem Foto: beim nächsten Mal
    if (koppel?.k !== k || finger.size) return
    const x = { text, marke: r.headers.get('etag') }
    if (halten && !gleich && (e.offen || !koppel.rueck)) {
      neu = x
      $('neu-text').textContent = `Neuer Spieltag vom PC: ${p.kopf?.titel || p.titel}`
      $('neu').hidden = false
    } else await nimm(x, halten && gleich)
  } catch {
    koppelText('Gerade keine Verbindung. Sobald Internet da ist, lädt der Spieltag von selbst.')
  }
}
async function nimm(x, behalten) {
  if (!(await oeffneText(x.text, behalten ? e : undefined))) return
  koppel.pc = x.marke
  if (!behalten) koppel.rueck = ''
  await merke('koppel', koppel)
}
$('neu-oeffnen').addEventListener('click', () => neu && void nimm(neu, false))

/** still: Wiederholung im Hintergrund, nachdem es vorher kein Internet gab */
async function schickeAnPc(still) {
  const r = rueckgabe()
  if (!r) return
  $('zurueck').disabled = true
  const gemeint = e
  gemeint.offen = false
  try {
    const da = await ruf('pc', { headers: koppel.pc ? { 'if-none-match': koppel.pc } : {} })
    void da.body?.cancel()
    if (da.status === 404) {
      koppelEnde = true
      gemeint.offen = true
      gemeint.wartet = false
      toast('Der PC ist nicht mehr gekoppelt. Tippe nochmal, dann geht es als Datei.')
      return
    }
    const { key } = await schluessel()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const c = await crypto.subtle.encrypt(gcm(iv, 'handy'), key, bytes(JSON.stringify(r)))
    const a = await ruf('handy', { method: 'PUT', body: new Blob([iv, c]) })
    if (a.status === 413) {
      gemeint.offen = true
      gemeint.wartet = false
      toast('Das sind zu viele Fotos auf einmal.')
      return
    }
    if (!a.ok) throw new Error(String(a.status))
    koppel.rueck = a.headers.get('etag')
    await merke('koppel', koppel)
    gemeint.wartet = false
    toast('An den PC geschickt. Dort erscheint es zum Übernehmen.')
  } catch {
    gemeint.offen = true
    gemeint.wartet = true
    if (!still) toast('Keine Verbindung. Es geht raus, sobald hier wieder Internet da ist.')
  } finally {
    $('zurueck').disabled = false
    if (e === gemeint) await merke('eingaben', e)
  }
}

function koppelText(t) {
  $('ungekoppelt').hidden = !!koppel
  $('gekoppelt').hidden = !koppel
  if (t) $('koppel-text').textContent = t
}

/** Geheimnis aus dem Link übernehmen. Liefert false, wenn keins drinsteht. */
async function kopple(link) {
  const k = /#k=([\w-]{43})$/.exec(link.trim())?.[1]
  if (!k) return false
  if (koppel?.k !== k) {
    koppel = { k, pc: '', rueck: '' }
    koppelEnde = false
    await merke('koppel', koppel)
    toast('Mit dem PC gekoppelt')
  }
  koppelText('Der Spieltag wird geladen …')
  return true
}
async function ausAdresse() {
  if (!location.hash) return
  const link = location.href
  // Das Geheimnis soll nicht in der Adresszeile stehen bleiben
  history.replaceState(null, '', location.pathname)
  await kopple(link)
}
$('link').addEventListener('input', async () => {
  if (!(await kopple($('link').value))) return
  $('link').value = ''
  await abgleichen()
})
addEventListener('hashchange', async () => {
  await ausAdresse()
  await abgleichen()
})
document.addEventListener('visibilitychange', () => void abgleichen())
addEventListener('online', () => void abgleichen())
setInterval(() => void abgleichen(), 60000)

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => undefined)
void (async () => {
  const p = await hole('paket')
  const x = await hole('eingaben')
  if (p && x && !paket) {
    paket = p
    e = x
    zeigePaket()
  }
  koppel = (await hole('koppel')) || null
  await ausAdresse()
  koppelText()
  await abgleichen()
})()
