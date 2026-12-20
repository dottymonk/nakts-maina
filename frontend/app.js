/* =========================================================
   NAKTS MAIŅA — frontend
   API līgums (nemainīts):
     GET  /territories
     GET  /articles?q=&limit=        (1–500)
     GET  /articles/{id}
     GET  /quiz?category=&limit=     (1–100)
     GET  /notes?category=&limit=    (1–200)
     POST /notes  {title, comment_text, category, territory_id, article_id} -> 201 | 422
   Bez ārējām bibliotēkām. Dati tiek ielādēti tikai, kad skats tiek atvērts.
   ========================================================= */
(function () {
  "use strict";

  /* ---------- Konfigurācija ---------- */
  function resolveApiBase() {
    if (window.NAKTS_MAINA_API_BASE) return String(window.NAKTS_MAINA_API_BASE).replace(/\/+$/, "");
    var meta = document.querySelector('meta[name="api-base"]');
    var fromMeta = meta && meta.content.trim();
    if (fromMeta) return fromMeta.replace(/\/+$/, "");
    var host = location.hostname;
    if (location.protocol === "file:" || host === "localhost" || host === "127.0.0.1" || host === "") {
      return "http://localhost:8000";
    }
    return ""; // tā pati izcelsme
  }
  var API_BASE = resolveApiBase();

  // Atspoguļo backend/models.py AllowedCategory (jāsaskaņo, ja tur mainās).
  var NOTE_CATEGORIES = [
    "Nakts maiņa",
    "Ģeogrāfija",
    "Skaitļi un metodika",
    "Noziedzīgu nodarījumu smagums",
    "Likums",
    "Viktorīna",
    "Panākumi un progress",
    "Kļūdas un padomi",
    "Vēsture",
    "Cietušie"
  ];

  var METRICS = {
    crimes_per_1000: { label: "NN uz 1 000 iedzīvotājiem", short: "Uz 1000 iedz.", decimals: 2 },
    crimes_total: { label: "NN skaits kopā", short: "Kopā", decimals: 0 },
    severe_count: { label: "Smagi noziegumi", short: "Smagi", decimals: 0 },
    very_severe_count: { label: "Sevišķi smagi noziegumi", short: "Sevišķi smagi", decimals: 0 }
  };

  // 5 klases: gaišs papīrs -> zīmoga sarkans. [aizpildījums, teksts]
  var SCALE = [
    ["#EFE4CC", "#292721"],
    ["#DCC3A0", "#292721"],
    ["#C69878", "#292721"],
    ["#A83B35", "#F1E7D2"],
    ["#6F221E", "#F1E7D2"]
  ];

  /* Administratīvo teritoriju robežas (VARAM / data.gov.lv, CC0), vienkāršotas,
     koordinātas LKS-92 TM (EPSG:3059) metros. Glabājas lokāli — bez ārējiem pieprasījumiem. */
  var GEO_URL = "assets/latvia-municipalities.geojson";
  var GEO_UNIT = 100; // 1 SVG vienība = 100 m
  // Valstspilsētu saīsinājumi uzrakstiem kartē (novadu nosaukumi — paskaidrē, pārvietojot kursoru).
  // [teksts, nobīde x, nobīde y (SVG vienībās), text-anchor] — uzraksts blakus pilsētai, lai to neaizsegtu.
  var CITY_LABEL = {
    riga: ["RĪGA", 70, -70, "start"], jurmala: ["JŪR", -70, -70, "end"],
    liepaja: ["LIE", 70, 0, "start"], ventspils: ["VEN", 70, -30, "start"],
    jelgava: ["JEL", 70, 40, "start"], rezekne: ["RĒZ", 70, -40, "start"], daugavpils: ["DGP", 80, 50, "start"]
  };

  /* ---------- Palīgfunkcijas ---------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var nfCache = {};
  function fmt(n, decimals) {
    if (n == null || n === "" || isNaN(n)) return "—";
    var d = decimals || 0;
    if (!nfCache[d]) nfCache[d] = new Intl.NumberFormat("lv-LV", { minimumFractionDigits: d, maximumFractionDigits: d });
    return nfCache[d].format(Number(n));
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    return d.toLocaleDateString("lv-LV", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function pad3(n) { return String(n).padStart(3, "0"); }

  // Latviešu valodā (atšķirībā no toUpperCase dažās vidēs) saglabā diakritiskās zīmes.
  function upper(s) { return String(s || "").toLocaleUpperCase("lv-LV"); }

  // "101.1" -> "101.¹"; "175" -> "175."
  var SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  function articleNo(num) {
    var parts = String(num || "").split(".");
    if (parts.length > 1 && parts[1]) {
      return parts[0] + "." + parts[1].replace(/\d/g, function (c) { return SUP[c]; });
    }
    return parts[0] + ".";
  }
  function likumiUrl(num) {
    return "https://likumi.lv/ta/id/88966-kriminallikums#p" + encodeURIComponent(String(num || ""));
  }

  function clipSvg() {
    return '<svg class="clip" viewBox="0 0 14 36" aria-hidden="true" focusable="false">' +
      '<path d="M4 9V27a3 3 0 0 0 6 0V6a5 5 0 0 0-10 0v23a7 7 0 0 0 14 0V10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  /* ---------- API ---------- */
  function ApiError(status, detail, message) {
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.message = message || ("HTTP " + status);
  }
  ApiError.prototype = Object.create(Error.prototype);

  function setApiStatus(ok) {
    var node = $("#api-status");
    if (!node) return;
    node.textContent = ok ? "" : "API nav sasniedzams: " + (API_BASE || location.origin);
  }

  function api(path, options) {
    var opts = options || {};
    var init = { method: opts.method || "GET", headers: { Accept: "application/json" }, signal: opts.signal };
    if (opts.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    return fetch(API_BASE + path, init).then(
      function (res) {
        setApiStatus(true);
        return res.text().then(function (text) {
          var data = null;
          if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
          if (!res.ok) {
            var detail = data && typeof data === "object" ? data.detail : data;
            throw new ApiError(res.status, detail, typeof detail === "string" ? detail : null);
          }
          return data;
        });
      },
      function (err) {
        if (err && err.name === "AbortError") throw err;
        setApiStatus(false);
        throw new ApiError(0, null, "Nav savienojuma ar API");
      }
    );
  }

  function qs(params) {
    var parts = [];
    Object.keys(params).forEach(function (k) {
      var v = params[k];
      if (v !== undefined && v !== null && v !== "") parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    });
    return parts.length ? "?" + parts.join("&") : "";
  }

  function errorText(err) {
    if (!err) return "Nezināma kļūda.";
    if (err.status === 0) return "Nav savienojuma ar API (" + (API_BASE || location.origin) + "). Pārbaudi, vai serveris darbojas.";
    if (err.status === 404) return "Lieta nav atrasta (404).";
    if (err.status >= 500) return "Servera kļūda (" + err.status + "). Mēģini vēlreiz.";
    return err.message || "Kļūda (" + err.status + ").";
  }

  // Teritorijas tiek ielādētas vienreiz un koplietotas starp karti un formu.
  var territoriesPromise = null;
  function getTerritories() {
    if (!territoriesPromise) {
      territoriesPromise = api("/territories").catch(function (e) { territoriesPromise = null; throw e; });
    }
    return territoriesPromise;
  }

  /* ---------- Izmeklētāja piezīmes kā konteksts (karte, viktorīna) ----------
     Viena ielādes vieta: GET /notes?category=… caur api(), tātad tīkla kļūmes gadījumā
     tiek parādīta tā pati API statusa josla. Rezultāts tiek kešots pa kategorijām;
     pēc piezīmes saglabāšanas arhīvā kešs tiek iztukšots. Neveiksmīgs pieprasījums netiek kešots. */
  var notesCache = {};
  function getNotes(category) {
    var key = category || "*";
    if (!notesCache[key]) {
      notesCache[key] = api("/notes" + qs({ category: category, limit: category ? 50 : 200 }))
        .then(function (rows) { return Array.isArray(rows) ? rows : []; })
        .catch(function (e) { delete notesCache[key]; throw e; });
    }
    return notesCache[key];
  }
  function clearNotesCache() { notesCache = {}; }

  // Stabila izvēle: viena un tā pati teritorija / jautājums saņem to pašu piezīmi.
  function pickNote(list, seed) {
    return list && list.length ? list[Math.abs(Math.floor(Number(seed) || 0)) % list.length] : null;
  }

  function archiveNoteHtml(n, context) {
    return '<aside class="archive-note" aria-label="Piezīme no izmeklētāja arhīva">' +
      '<p class="archive-note__head"><span>NO ARHĪVA · PROTOKOLS #' + esc(pad3(n.id)) + '</span><span class="archive-note__cat">' + esc(n.category || "") + "</span></p>" +
      '<p class="archive-note__title">' + esc(n.title) + "</p>" +
      '<p class="archive-note__body">' + esc(n.comment_text) + "</p>" +
      (context ? '<p class="archive-note__foot">' + esc(context) + "</p>" : "") +
      "</aside>";
  }

  /* Aizpilda `slot` ar piezīmi. `lookup()` atgriež solījumu ar { note, context } vai null.
     `stillValid()` pasargā no novēlotām atbildēm (piem., lietotājs jau izvēlējies citu teritoriju).
     Kļūdas gadījumā bloks paliek tukšs — pārējā skata daļa turpina strādāt. */
  function fillArchiveNote(slot, lookup, stillValid) {
    if (!slot) return;
    slot.innerHTML = "";
    slot.setAttribute("aria-busy", "true");
    lookup().then(function (found) {
      if (!slot.isConnected || (stillValid && !stillValid())) return;
      slot.setAttribute("aria-busy", "false");
      slot.innerHTML = found && found.note ? archiveNoteHtml(found.note, found.context) : "";
    }).catch(function (err) {
      if (!slot.isConnected) return;
      slot.setAttribute("aria-busy", "false");
      slot.innerHTML = "";
      console.warn("[piezīmes] Kontekstu neizdevās ielādēt:", err && err.message);
    });
  }

  /* =========================================================
     MARŠRUTĒTĀJS
     ========================================================= */
  var VIEWS = {
    karte: { title: "Noziegumu karte", init: initMap },
    viktorina: { title: "Patiesība vai blēņas?", init: initQuiz },
    likums: { title: "Krimināllikuma arhīvs", init: initLaw },
    arhivs: { title: "Detektīva arhīvs", init: initArchive }
  };
  var started = {};
  var firstRoute = true;

  function route() {
    var name = (location.hash.replace(/^#\/?/, "").split("?")[0]) || "karte";
    if (!VIEWS[name]) name = "karte";

    $$(".view").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    $$(".site-nav a").forEach(function (a) {
      if (a.getAttribute("data-route") === name) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title = VIEWS[name].title + " — Nakts maiņa";

    if (!started[name]) {
      started[name] = true;
      VIEWS[name].init();
    }
    if (!firstRoute) {
      var h = $("#h-" + name);
      if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: false }); }
    }
    firstRoute = false;
  }

  /* =========================================================
     1. NOZIEGUMU KARTE
     ========================================================= */
  var mapState = {
    rows: [], byId: {}, metric: "crimes_per_1000", selectedId: null, breaks: [], avgPer1000: null, rank: {},
    shapes: {},   // territory id -> { d, cx, cy, isCity, feature }
    geoError: null
  };

  function initMap() {
    $$("#metric-pills .pill").forEach(function (btn) {
      btn.addEventListener("click", function () { setMetric(btn.getAttribute("data-metric")); });
    });
    radioKeys($("#metric-pills"));
    $("#territory-select").addEventListener("change", function (e) {
      if (e.target.value) selectTerritory(Number(e.target.value), false);
    });
    loadMap();
    loadOverview(); // neatkarīgs no kartes un API
  }

  // GeoJSON tiek ielādēts vienreiz (lokāls fails, nevis API).
  var geoPromise = null;
  function getGeo() {
    if (!geoPromise) {
      geoPromise = fetch(GEO_URL, { headers: { Accept: "application/geo+json, application/json" } })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .catch(function (e) { geoPromise = null; throw e; });
    }
    return geoPromise;
  }

  function loadMap() {
    var mapNode = $("#map");
    mapNode.setAttribute("aria-busy", "true");
    mapNode.innerHTML = '<p class="status status--dark">Ielādē teritorijas…</p>';
    // Ja robežas neizdodas ielādēt, dati un dosjē joprojām strādā.
    var geo = getGeo().catch(function (e) { return { error: e }; });
    Promise.all([getTerritories(), geo]).then(function (res) {
      var rows = res[0], fc = res[1];
      mapState.rows = rows || [];
      mapState.byId = {};
      mapState.rows.forEach(function (t) { mapState.byId[t.id] = t; });

      var withPop = mapState.rows.filter(function (t) { return Number(t.population) > 0; });
      var pop = withPop.reduce(function (s, t) { return s + Number(t.population); }, 0);
      var crimes = withPop.reduce(function (s, t) { return s + Number(t.crimes_total); }, 0);
      mapState.avgPer1000 = pop ? (crimes / pop) * 1000 : null;
      mapState.rank = {};
      withPop.slice().sort(function (a, b) { return b.crimes_per_1000 - a.crimes_per_1000; })
        .forEach(function (t, i) { mapState.rank[t.id] = i + 1; });
      mapState.rankTotal = withPop.length;

      if (fc && fc.error) {
        mapState.geoError = fc.error;
        mapState.shapes = {};
      } else {
        mapState.geoError = null;
        mapState.shapes = buildShapes(fc, mapState.rows);
      }

      fillTerritorySelect();
      renderMap();
      var riga = mapState.rows.filter(function (t) { return t.code === "riga"; })[0] || mapState.rows[0];
      if (riga) selectTerritory(riga.id, false);
    }).catch(function (err) {
      mapNode.setAttribute("aria-busy", "false");
      mapNode.innerHTML = '<p class="status status--dark status--error">' + esc(errorText(err)) +
        '</p><button type="button" class="btn btn--ghost" id="map-retry">Mēģināt vēlreiz</button>';
      $("#map-retry").addEventListener("click", loadMap);
      $("#dossier").innerHTML = "";
    });
  }

  /* ---------- Poligonu sasaiste ar /territories ---------- */
  // "Madonas Novads (Incl. Varakļānu)" / "Madonas nov." -> "madonas"
  function normName(s) {
    return String(s || "")
      .replace(/\(.*?\)/g, " ")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\bnov(ads|\.)?(?=\W|$)/g, " ")
      .replace(/[^a-z]+/g, "");
  }

  function buildShapes(fc, rows) {
    var feats = (fc && fc.features) || [];
    var byCode = {}, byName = {};
    rows.forEach(function (t) {
      byCode[t.code] = t;
      byName[normName(t.name_lv)] = t;
    });

    // Robežas visām teritorijām (y ass apgriezta: ziemeļi augšā)
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    feats.forEach(function (f) {
      eachRing(f.geometry, function (ring) {
        ring.forEach(function (p) {
          if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        });
      });
    });
    var pad = 20; // SVG vienības
    mapState.view = { w: Math.ceil((maxX - minX) / GEO_UNIT) + pad * 2, h: Math.ceil((maxY - minY) / GEO_UNIT) + pad * 2 };
    function px(x) { return +((x - minX) / GEO_UNIT + pad).toFixed(1); }
    function py(y) { return +((maxY - y) / GEO_UNIT + pad).toFixed(1); }

    var shapes = {}, viaName = [], unmatchedFeatures = [];
    feats.forEach(function (f) {
      var p = f.properties || {};
      var t = byCode[p.code], how = "code";
      if (!t) { t = byName[normName(p.nosaukums || p.name)]; how = "name"; }
      if (!t) { unmatchedFeatures.push((p.nosaukums || "?") + " [" + (p.code || "bez koda") + "]"); return; }
      if (how === "name") viaName.push(p.code + " → " + t.code);

      var d = "", best = null, bestA = 0;
      (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(function (poly) {
        poly.forEach(function (ring, ri) {
          var pts = ring.map(function (q) { return [px(q[0]), py(q[1])]; });
          d += "M" + pts.map(function (q) { return q[0] + " " + q[1]; }).join("L") + "Z";
          if (ri === 0) {
            var c = ringCentroid(pts);
            if (c.a > bestA) { bestA = c.a; best = c; }
          }
        });
      });
      var prev = shapes[t.id];
      shapes[t.id] = {
        d: (prev ? prev.d : "") + d,
        cx: prev && prev.area > bestA ? prev.cx : best.x,
        cy: prev && prev.area > bestA ? prev.cy : best.y,
        area: Math.max(bestA, prev ? prev.area : 0),
        isCity: !/_novads/.test(t.code),
        atvk: p.atvk || null
      };
    });

    // Pārklājuma pārbaude — redzama izstrādātāja konsolē
    var missing = rows.filter(function (t) { return !shapes[t.id]; });
    var matched = rows.length - missing.length;
    if (viaName.length) console.info("[karte] Sasaistīts pēc nosaukuma (kods atšķiras): " + viaName.join(", "));
    if (unmatchedFeatures.length) console.warn("[karte] Poligoni bez atbilstošas teritorijas: " + unmatchedFeatures.join(", "));
    if (missing.length) {
      console.warn("[karte] Teritorijas bez poligona (" + missing.length + "): " + missing.map(function (t) {
        return t.code + (Number(t.population) > 0 ? "" : " (nav ģeogrāfiskas vietas — gaidāms)");
      }).join(", "));
    }
    console.info("[karte] Pārklājums: " + matched + "/" + rows.length + " teritorijas kartē, " +
      (feats.length - unmatchedFeatures.length) + "/" + feats.length + " poligoni sasaistīti.");
    return shapes;
  }

  function eachRing(geom, fn) {
    if (!geom) return;
    var polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
    polys.forEach(function (poly) { poly.forEach(fn); });
  }

  // Laukuma centroīds (uzrakstam un bultiņu navigācijai)
  function ringCentroid(pts) {
    var a = 0, cx = 0, cy = 0;
    for (var i = 0, n = pts.length; i < n; i++) {
      var p = pts[i], q = pts[(i + 1) % n];
      var k = p[0] * q[1] - q[0] * p[1];
      a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k;
    }
    if (!a) return { x: pts[0][0], y: pts[0][1], a: 0 };
    return { x: cx / (3 * a), y: cy / (3 * a), a: Math.abs(a / 2) };
  }

  function fillTerritorySelect() {
    var sel = $("#territory-select");
    var sorted = mapState.rows.slice().sort(function (a, b) { return a.name_lv.localeCompare(b.name_lv, "lv"); });
    sel.innerHTML = sorted.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.name_lv) + "</option>";
    }).join("");
  }

  function computeBreaks(values) {
    var v = values.filter(function (x) { return x != null && !isNaN(x); }).map(Number).sort(function (a, b) { return a - b; });
    if (!v.length) return [];
    var br = [];
    for (var i = 1; i < SCALE.length; i++) br.push(v[Math.min(v.length - 1, Math.floor((i / SCALE.length) * v.length))]);
    return br; // 4 robežas -> 5 klases
  }
  function classOf(val) {
    if (val == null || isNaN(val)) return -1;
    var b = mapState.breaks, i = 0;
    while (i < b.length && val >= b[i]) i++;
    return i;
  }

  function tileLabel(t) {
    var m = METRICS[mapState.metric];
    return t.name_lv + ": " + fmt(t[mapState.metric], m.decimals) + " (" + m.short + ")";
  }

  function renderMap() {
    var metric = mapState.metric;
    var mapNode = $("#map");
    var onMap = mapState.rows.filter(function (t) { return mapState.shapes[t.id]; });
    // Krāsu skala tiek rēķināta tikai no teritorijām, kas ir kartē.
    mapState.breaks = computeBreaks((onMap.length ? onMap : mapState.rows.filter(function (t) { return Number(t.population) > 0; }))
      .map(function (t) { return t[metric]; }));

    if (mapState.geoError || !onMap.length) {
      var fileHint = location.protocol === "file:"
        ? " Lapa atvērta no diska (file://) — pārlūks bloķē lokālā faila ielādi. Palaid, piem., <code>python -m http.server 5500</code> mapē <code>frontend/</code> un atver http://localhost:5500."
        : "";
      mapNode.innerHTML = '<p class="status status--dark status--error">Robežu failu (' + esc(GEO_URL) + ") neizdevās ielādēt." + fileHint +
        ' Teritorijas var izvēlēties sarakstā zemāk.</p>';
      mapNode.setAttribute("aria-busy", "false");
      if (mapState.geoError) console.warn("[karte] GeoJSON kļūda:", mapState.geoError);
    } else {
      var v = mapState.view;
      // Novadi vispirms, valstspilsētas virspusē (tās ir mazākas un daļa ir anklāvi).
      onMap.sort(function (a, b) { return mapState.shapes[a.id].isCity - mapState.shapes[b.id].isCity; });
      var svg = '<svg viewBox="0 0 ' + v.w + " " + v.h + '" role="group" aria-label="Latvijas administratīvo teritoriju karte — ' + esc(METRICS[metric].label) + '">' +
        '<g class="map-shapes">';
      onMap.forEach(function (t) {
        var s = mapState.shapes[t.id];
        var c = classOf(t[metric]);
        var fill = c < 0 ? "#2F3436" : SCALE[c][0];
        svg += '<path class="tile' + (s.isCity ? " tile--city" : "") + '" d="' + s.d + '" fill="' + fill + '" fill-rule="evenodd"' +
          ' data-id="' + t.id + '" data-col="' + s.cx.toFixed(1) + '" data-row="' + s.cy.toFixed(1) + '"' +
          ' role="button" tabindex="-1" aria-pressed="false" aria-label="' + esc(tileLabel(t)) + '"/>';
      });
      svg += "</g>" +
        // Izcēlumi atsevišķā slānī — kontūra netiek pārklāta ar kaimiņu poligoniem.
        '<path class="map-hl map-hl--hover" id="map-hl-hover" d="" aria-hidden="true"/>' +
        '<path class="map-hl map-hl--sel" id="map-hl-sel" d="" aria-hidden="true"/>' +
        '<g class="map-labels" aria-hidden="true">';
      onMap.forEach(function (t) {
        var s = mapState.shapes[t.id], L = CITY_LABEL[t.code];
        if (!s.isCity || !L) return;
        svg += '<text x="' + (s.cx + L[1]).toFixed(1) + '" y="' + (s.cy + L[2]).toFixed(1) + '" text-anchor="' + L[3] + '" dominant-baseline="central">' + esc(L[0]) + "</text>";
      });
      svg += "</g></svg>" +
        '<div class="map-tip" id="map-tip" aria-hidden="true" hidden></div>';
      mapNode.innerHTML = svg;
      mapNode.setAttribute("aria-busy", "false");

      $$(".tile", mapNode).forEach(function (node) {
        node.addEventListener("click", function () { selectTerritory(Number(node.getAttribute("data-id")), true); });
        node.addEventListener("keydown", onTileKey);
        node.addEventListener("mouseenter", function (e) { showTip(node, e, false); });
        node.addEventListener("mousemove", function (e) { moveTip(e); });
        node.addEventListener("mouseleave", hideTip);
        node.addEventListener("focus", function () { showTip(node, null, true); });
        node.addEventListener("blur", hideTip);
      });
    }

    // Teritorijas ārpus kartes (piem., "Ārvalstīs vai nav zināms")
    var off = mapState.rows.filter(function (t) { return !mapState.shapes[t.id]; });
    var offNode = $("#map-offmap");
    offNode.innerHTML = off.length && onMap.length ? "Ārpus kartes: " + off.map(function (t) {
      return '<button type="button" class="offmap-btn" data-id="' + t.id + '">' + esc(t.name_lv) + "</button>";
    }).join(", ") : "";
    $$(".offmap-btn", offNode).forEach(function (b) {
      b.addEventListener("click", function () { selectTerritory(Number(b.getAttribute("data-id")), false); });
    });

    renderLegend();
    markSelectedTile();
  }

  /* ---------- Paskaidre (tooltip) ---------- */
  function showTip(node, e, fromFocus) {
    var t = mapState.byId[Number(node.getAttribute("data-id"))];
    var tip = $("#map-tip"), hl = $("#map-hl-hover");
    if (!t || !tip) return;
    var m = METRICS[mapState.metric], rank = mapState.rank[t.id];
    tip.innerHTML = '<span class="map-tip__name">' + esc(upper(t.name_lv)) + "</span>" +
      '<span class="map-tip__val">' + fmt(t[mapState.metric], m.decimals) + " <small>" + esc(m.short) + "</small></span>" +
      (rank ? '<span class="map-tip__sub">' + rank + ". vieta no " + mapState.rankTotal + " pēc NN uz 1000</span>" : "");
    tip.hidden = false;
    hl.setAttribute("d", node.getAttribute("d"));
    hl.classList.toggle("is-focus", !!fromFocus);
    if (e) moveTip(e);
    else {
      // Fokusā: novieto pie teritorijas centra
      var box = node.getBoundingClientRect(), host = $("#map").getBoundingClientRect();
      placeTip(box.left + box.width / 2 - host.left, box.top + box.height / 2 - host.top);
    }
  }
  function moveTip(e) {
    var host = $("#map").getBoundingClientRect();
    placeTip(e.clientX - host.left, e.clientY - host.top);
  }
  function placeTip(x, y) {
    var tip = $("#map-tip"), host = $("#map");
    if (!tip || tip.hidden) return;
    var w = tip.offsetWidth, h = tip.offsetHeight, W = host.clientWidth;
    var left = x + 14, top = y - h - 12;
    if (left + w > W) left = Math.max(0, x - w - 14);
    if (top < 0) top = y + 16;
    tip.style.transform = "translate(" + Math.round(left) + "px," + Math.round(top) + "px)";
  }
  function hideTip() {
    var tip = $("#map-tip"), hl = $("#map-hl-hover");
    if (tip) tip.hidden = true;
    if (hl) { hl.setAttribute("d", ""); hl.classList.remove("is-focus"); }
  }

  function renderLegend() {
    var m = METRICS[mapState.metric], b = mapState.breaks, d = m.decimals;
    if (!b.length) { $("#map-legend").innerHTML = ""; return; }
    var html = '<span class="legend__title">' + esc(m.label) + "</span>";
    for (var i = 0; i < SCALE.length; i++) {
      var txt = i === 0 ? "< " + fmt(b[0], d)
        : i === SCALE.length - 1 ? "≥ " + fmt(b[i - 1], d)
          : fmt(b[i - 1], d) + "–" + fmt(b[i], d);
      html += '<span class="legend__item"><span class="legend__swatch" style="background:' + SCALE[i][0] + '"></span>' + txt + "</span>";
    }
    html += '<span class="legend__item"><span class="legend__swatch legend__swatch--city"></span>valstspilsēta</span>';
    $("#map-legend").innerHTML = html;
  }

  function setMetric(metric) {
    if (!METRICS[metric] || metric === mapState.metric) return;
    mapState.metric = metric;
    $$("#metric-pills .pill").forEach(function (p) {
      p.setAttribute("aria-checked", String(p.getAttribute("data-metric") === metric));
      p.tabIndex = p.getAttribute("data-metric") === metric ? 0 : -1;
    });
    if (mapState.rows.length) renderMap();
    updateMetricNote();
  }

  /* ---------- Arhīva piezīmes kartei ---------- */
  // Prioritāte: teritorijai piesaistīta piezīme (jaunākā), citādi kategorija «Ģeogrāfija».
  function territoryNote(t) {
    return getNotes("").then(function (all) {
      var linked = all.filter(function (n) { return Number(n.territory_id) === Number(t.id); });
      if (linked.length) return { note: linked[0], context: "Piesaistīta teritorijai: " + t.name_lv };
      return getNotes("Ģeogrāfija").then(function (geo) {
        var n = pickNote(geo, t.id);
        return n ? { note: n, context: "Kategorija «Ģeogrāfija» · teritorijai piesaistītu piezīmju nav" } : null;
      });
    });
  }

  // «Sevišķi smagi» rādītājam — piezīme no kategorijas «Noziedzīgu nodarījumu smagums».
  var SEVERE_METRIC = "very_severe_count", SEVERE_NOTE_CATEGORY = "Noziedzīgu nodarījumu smagums";
  var metricNoteTurn = 0;
  function updateMetricNote() {
    var slot = $("#map-metric-note");
    if (!slot) return;
    if (mapState.metric !== SEVERE_METRIC) { slot.innerHTML = ""; return; }
    var turn = metricNoteTurn++;
    fillArchiveNote(slot, function () {
      return getNotes(SEVERE_NOTE_CATEGORY).then(function (list) {
        var n = pickNote(list, turn);
        return n ? { note: n, context: "Rādītājs «Sevišķi smagi noziegumi»" } : null;
      });
    }, function () { return mapState.metric === SEVERE_METRIC; });
  }

  function markSelectedTile() {
    var tiles = $$("#map .tile");
    var hasSelected = false, sel = $("#map-hl-sel");
    tiles.forEach(function (n) {
      var on = Number(n.getAttribute("data-id")) === mapState.selectedId;
      n.setAttribute("aria-pressed", String(on));
      n.setAttribute("tabindex", on ? "0" : "-1");
      if (on) { hasSelected = true; if (sel) sel.setAttribute("d", n.getAttribute("d")); }
    });
    if (!hasSelected && sel) sel.setAttribute("d", "");
    if (!hasSelected && tiles[0]) tiles[0].setAttribute("tabindex", "0");
  }

  // Bultiņas pārvieto fokusu uz tuvāko teritoriju attiecīgajā virzienā (pēc centroīdiem).
  function onTileKey(e) {
    var node = e.currentTarget;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      selectTerritory(Number(node.getAttribute("data-id")), true);
      return;
    }
    if (e.key === "Escape") { hideTip(); return; }
    var dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    var c = Number(node.getAttribute("data-col")), r = Number(node.getAttribute("data-row"));
    var best = null, bestScore = Infinity;
    $$("#map .tile").forEach(function (n) {
      if (n === node) return;
      var nc = Number(n.getAttribute("data-col")), nr = Number(n.getAttribute("data-row"));
      var dc = nc - c, dr = nr - r;
      var along = dir[0] ? dc * dir[0] : dr * dir[1];
      var across = dir[0] ? Math.abs(dr) : Math.abs(dc);
      if (along <= 0 || across > along * 2) return; // tikai ~±63° konusā
      var score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = n; }
    });
    if (best) {
      $$("#map .tile").forEach(function (n) { n.setAttribute("tabindex", "-1"); });
      best.setAttribute("tabindex", "0");
      best.focus();
    }
  }

  function selectTerritory(id, fromMap) {
    var t = mapState.byId[id];
    if (!t) return;
    mapState.selectedId = id;
    markSelectedTile();
    $("#territory-select").value = String(id);
    renderDossier(t);
    if (fromMap && window.matchMedia("(max-width: 960px)").matches) {
      $("#dossier").scrollIntoView({ block: "nearest" });
    }
  }

  function renderDossier(t) {
    var total = Number(t.crimes_total) || 0;
    var vs = Number(t.very_severe_count) || 0, s = Number(t.severe_count) || 0;
    var pctVs = total ? (vs / total) * 100 : 0, pctS = total ? (s / total) * 100 : 0;
    var rank = mapState.rank[t.id];

    var html =
      '<article class="dossier">' +
      '<span class="pin" aria-hidden="true"></span>' +
      '<div class="dossier__meta"><span class="case-no">LIETA NR. ' + pad3(t.id) + "</span><span>" + (Number(t.population) > 0 ? (/_novads/.test(t.code) ? "Novads" : "Valstspilsēta") : "Ārpus kartes") + "</span></div>" +
      '<h2 class="dossier__title" id="dossier-title">' + esc(upper(t.name_lv)) + " / 2025</h2>" +
      '<p class="stat__sub">Iedzīvotāji: ' + fmt(t.population) + (rank ? " · " + rank + ". vieta no " + mapState.rankTotal + " pēc NN uz 1000" : "") + "</p>" +
      '<hr class="dossier__divider">' +
      '<div class="stat-grid">' +
      stat("Kopā", fmt(total), "reģistrēti NN", false) +
      stat("Uz 1000 iedzīvotājiem", fmt(t.crimes_per_1000, 2), mapState.avgPer1000 ? "LV vidēji " + fmt(mapState.avgPer1000, 2) : "", true) +
      stat("Smagi noziegumi", fmt(s), fmt(pctS, 1) + " % no kopskaita", false) +
      stat("Sevišķi smagi noziegumi", fmt(vs), fmt(pctVs, 1) + " % no kopskaita", false) +
      "</div>" +
      '<div class="severity-bar" role="img" aria-label="Sevišķi smagi ' + fmt(pctVs, 1) + ' %, smagi ' + fmt(pctS, 1) + ' % no kopskaita">' +
      '<span class="severity-bar__vs" style="width:' + pctVs.toFixed(2) + '%"></span>' +
      '<span class="severity-bar__s" style="width:' + pctS.toFixed(2) + '%"></span></div>' +
      '<p class="severity-legend"><span><span class="sw-vs" aria-hidden="true">■</span> sevišķi smagi</span><span><span class="sw-s" aria-hidden="true">■</span> smagi</span><span>□ pārējie</span></p>' +
      '<aside class="inspector-note" aria-label="Izmeklētāja piezīme">' +
      '<p class="inspector-note__head">IZMEKLĒTĀJA PIEZĪME</p>' +
      '<p class="inspector-note__body" id="dossier-note">' + esc(autoNote(t)) + "</p>" +
      '<p class="inspector-note__foot">NAKTS MAIŅA / DEŽŪRIZMEKLĒTĀJS</p>' +
      "</aside>" +
      '<div class="archive-slot" id="dossier-archive" aria-live="polite"></div>' +
      "</article>";
    $("#dossier").innerHTML = html;
    fillArchiveNote($("#dossier-archive"), function () { return territoryNote(t); },
      function () { return mapState.selectedId === t.id; });

    function stat(label, value, sub, accent) {
      return '<div class="stat"><p class="stat__label">' + esc(label) + '</p><p class="stat__value' + (accent ? " stat__value--accent" : "") + '">' + value + "</p>" +
        (sub ? '<p class="stat__sub">' + esc(sub) + "</p>" : "") + "</div>";
    }
  }

  function autoNote(t) {
    var total = Number(t.crimes_total) || 0;
    if (!(Number(t.population) > 0)) {
      return "Šīs lietas notikuma vieta nav piesaistīta konkrētai teritorijai — " + fmt(total) + " nodarījumi bez adreses kartē. Statistikā tie ir, kartē — nav.";
    }
    var avg = mapState.avgPer1000, rate = Number(t.crimes_per_1000);
    var heavy = total ? ((Number(t.severe_count) + Number(t.very_severe_count)) / total) * 100 : 0;
    var heavyTxt = " Smago un sevišķi smago noziegumu īpatsvars — " + fmt(heavy, 1) + " %.";
    if (!avg) return "Rādītājs: " + fmt(rate, 2) + " NN uz 1000 iedzīvotājiem." + heavyTxt;
    var diff = ((rate - avg) / avg) * 100;
    if (diff >= 15) return "Uz 1000 iedzīvotājiem te reģistrēts par " + fmt(diff, 0) + " % vairāk nodarījumu nekā vidēji Latvijā. Šī iecirkņa lieta paliek uz galda." + heavyTxt;
    if (diff <= -15) return "Rādītājs ir par " + fmt(Math.abs(diff), 0) + " % zem valsts vidējā. Mierīgāks iecirknis — taču statistika nav alibi." + heavyTxt;
    return "Rādītājs ir tuvu valsts vidējam (" + fmt(avg, 2) + " uz 1000). Nekā izcila — tieši tāpēc vērts paskatīties rūpīgāk." + heavyTxt;
  }

  /* =========================================================
     1B. KOPSAVILKUMS UN DEMOGRĀFIJA (statisks JSON)
     Dati: assets/overview-2025.json (tools/build_overview.py no MEGADATA.xlsx).
     Ielādē ar parastu fetch — neietekmē API statusa joslu un karti.
     ========================================================= */
  var OVERVIEW_URL = "assets/overview-2025.json";
  // Validētas krāsas uz papīra virsmas #F1E7D2 (dataviz validate_palette: viss PASS)
  var OV = {
    accent: "#A83B35",                                     // viena sērija (līnija, joslas)
    men: "#2F6DB5", women: "#A83B35",                      // 2 kategorijas
    sev: ["#5E1D19", "#8E2F2A", "#B6594A", "#CF8C74"],      // ordināla skala (smagākais tumšākais)
    other: "#8A8478",                                      // "pēc piederības grupai" — nav smaguma pakāpe
    grid: "rgba(41,39,33,.12)", axis: "rgba(41,39,33,.38)", surface: "#F1E7D2"
  };
  var overviewLoaded = false;

  function loadOverview() {
    var body = $("#overview-body");
    if (!body) return;
    body.setAttribute("aria-busy", "true");
    body.innerHTML = '<p class="status status--dark">Ielādē kopsavilkumu…</p>';
    fetch(OVERVIEW_URL, { headers: { Accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        renderOverview(data);
        overviewLoaded = true;
      })
      .catch(function (err) {
        console.warn("[kopsavilkums] Neizdevās ielādēt " + OVERVIEW_URL + ":", err);
        var hint = location.protocol === "file:"
          ? " Lapa atvērta no diska (file://) — palaid to caur HTTP serveri (piem., <code>python -m http.server 5500</code> mapē <code>frontend/</code>)."
          : "";
        body.setAttribute("aria-busy", "false");
        body.innerHTML = '<div class="overview__error"><p class="status status--dark status--error">Kopsavilkuma datus neizdevās ielādēt.' + hint +
          ' Karte un pārējās sadaļas darbojas.</p><button type="button" class="btn btn--ghost" id="overview-retry">Mēģināt vēlreiz</button></div>';
        $("#overview-retry").addEventListener("click", loadOverview);
      });
  }

  /* ---------- Formatēšana ---------- */
  function pctTxt(v, d) { return fmt(v, d == null ? 1 : d) + " %"; }
  function deltaTxt(v) {
    if (v == null || isNaN(v)) return "—";
    var sign = v > 0 ? "▲\u00a0+" : v < 0 ? "▼\u00a0−" : "■\u00a0";
    return sign + fmt(Math.abs(v), 1) + "\u00a0%";
  }
  function compactTick(v) { return v >= 1000 ? fmt(v / 1000, 0) + "k" : fmt(v, 0); }
  function niceScale(max, count) {
    var raw = max / (count || 4), mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).filter(function (s) { return s >= raw; })[0];
    var top = Math.ceil(max / step) * step, ticks = [];
    for (var t = 0; t <= top + 1e-9; t += step) ticks.push(t);
    return { max: top, ticks: ticks };
  }
  function lum(hex) {
    var c = hex.replace("#", ""), rgb = [0, 2, 4].map(function (i) {
      var v = parseInt(c.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  /* ---------- Paskaidre (viena katrā diagrammā) ---------- */
  function ovTip(wrap) {
    var tip = document.createElement("div");
    tip.className = "ov-tip";
    tip.setAttribute("aria-hidden", "true");
    tip.hidden = true;
    wrap.appendChild(tip);
    return {
      show: function (html, x, y) {
        tip.innerHTML = html;
        tip.hidden = false;
        var w = tip.offsetWidth, h = tip.offsetHeight, W = wrap.clientWidth;
        var left = x + 12, top = y - h - 10;
        if (left + w > W) left = Math.max(0, x - w - 12);
        if (top < 0) top = y + 14;
        tip.style.transform = "translate(" + Math.round(left) + "px," + Math.round(top) + "px)";
      },
      hide: function () { tip.hidden = true; }
    };
  }

  /* ---------- Līniju diagramma (1–2 sērijas, krustpunkts + paskaidre) ---------- */
  function lineChart(wrap, cfg) {
    var W = 360, H = cfg.height || 190;
    var pad = { l: 38, r: cfg.endLabel ? 52 : 14, t: 16, b: 24 };
    var n = cfg.x.length, pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    var all = [];
    cfg.series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) all.push(v); }); });
    var sc = niceScale(Math.max.apply(null, all), 4);
    function X(i) { return pad.l + (n === 1 ? 0 : (i * pw) / (n - 1)); }
    function Y(v) { return pad.t + (1 - v / sc.max) * ph; }

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" class="ov-svg" role="img" aria-label="' + esc(cfg.label) + '">';
    sc.ticks.forEach(function (t) {
      svg += '<line x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="' + (t === 0 ? OV.axis : OV.grid) + '" stroke-width="1"/>' +
        '<text class="ov-axis" x="' + (pad.l - 6) + '" y="' + (Y(t) + 3.5).toFixed(1) + '" text-anchor="end">' + compactTick(t) + "</text>";
    });
    cfg.x.forEach(function (yr, i) {
      if (cfg.xTicks.indexOf(yr) < 0) return;
      svg += '<text class="ov-axis" x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + yr + "</text>";
    });
    cfg.series.forEach(function (s) {
      var d = "", pen = false, area = "", first = null, lastI = null;
      s.values.forEach(function (v, i) {
        if (v == null) { pen = false; return; }
        d += (pen ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1);
        pen = true;
        if (first == null) first = i;
        lastI = i;
      });
      if (cfg.area && first != null) {
        area = d + "L" + X(lastI).toFixed(1) + " " + Y(0).toFixed(1) + "L" + X(first).toFixed(1) + " " + Y(0).toFixed(1) + "Z";
        svg += '<path d="' + area + '" fill="' + s.color + '" fill-opacity=".1"/>';
      }
      svg += '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    });
    (cfg.marks || []).forEach(function (m) {
      var s = cfg.series[m.series || 0], v = s.values[m.i];
      svg += '<circle cx="' + X(m.i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="4" fill="' + s.color + '" stroke="' + OV.surface + '" stroke-width="2"/>' +
        '<text class="ov-mark" x="' + (X(m.i) + (m.dx || 0)).toFixed(1) + '" y="' + (Y(v) + (m.dy || -9)).toFixed(1) + '" text-anchor="' + (m.anchor || "middle") + '">' + esc(m.text) + "</text>";
    });
    svg += '<line class="ov-cross" x1="0" x2="0" y1="' + pad.t + '" y2="' + (H - pad.b) + '" stroke="' + OV.axis + '" stroke-width="1" visibility="hidden"/>';
    cfg.series.forEach(function (s, k) {
      svg += '<circle class="ov-cross-dot" data-k="' + k + '" r="4" fill="' + s.color + '" stroke="' + OV.surface + '" stroke-width="2" visibility="hidden"/>';
    });
    svg += '<rect class="ov-hit" x="' + pad.l + '" y="' + pad.t + '" width="' + pw + '" height="' + ph + '" fill="transparent" tabindex="0" role="slider"' +
      ' aria-label="' + esc(cfg.label + " — izmanto bultiņas, lai pārvietotos pa gadiem") + '" aria-valuemin="' + cfg.x[0] + '" aria-valuemax="' + cfg.x[n - 1] + '" aria-valuenow="' + cfg.x[n - 1] + '"/>';
    svg += "</svg>";
    wrap.innerHTML = svg;

    var svgEl = $("svg", wrap), hit = $(".ov-hit", wrap), cross = $(".ov-cross", wrap), dots = $$(".ov-cross-dot", wrap);
    var tip = ovTip(wrap), cur = n - 1;
    function show(i) {
      cur = i;
      var x = X(i);
      cross.setAttribute("x1", x); cross.setAttribute("x2", x); cross.setAttribute("visibility", "visible");
      var rows = "", topY = H;
      cfg.series.forEach(function (s, k) {
        var v = s.values[i];
        dots[k].setAttribute("visibility", v == null ? "hidden" : "visible");
        if (v != null) { dots[k].setAttribute("cx", x); dots[k].setAttribute("cy", Y(v)); topY = Math.min(topY, Y(v)); }
        rows += '<span class="ov-tip__row"><span class="ov-key" style="background:' + s.color + '"></span><strong>' + (v == null ? "—" : fmt(v)) + "</strong> " + esc(s.name) + "</span>";
      });
      if (cfg.extra) rows += cfg.extra(i);
      hit.setAttribute("aria-valuenow", cfg.x[i]);
      hit.setAttribute("aria-valuetext", cfg.x[i] + ": " + cfg.series.map(function (s) { return s.name + " " + (s.values[i] == null ? "nav datu" : fmt(s.values[i])); }).join(", "));
      var k = wrap.clientWidth / W;
      tip.show('<span class="ov-tip__head">' + cfg.x[i] + "</span>" + rows, x * k, topY * k);
    }
    function hide() {
      cross.setAttribute("visibility", "hidden");
      dots.forEach(function (d) { d.setAttribute("visibility", "hidden"); });
      tip.hide();
    }
    hit.addEventListener("pointermove", function (e) {
      var r = svgEl.getBoundingClientRect(), sx = (e.clientX - r.left) * (W / r.width);
      show(Math.max(0, Math.min(n - 1, Math.round(((sx - pad.l) / pw) * (n - 1)))));
    });
    hit.addEventListener("pointerleave", hide);
    hit.addEventListener("focus", function () { show(cur); });
    hit.addEventListener("blur", hide);
    hit.addEventListener("keydown", function (e) {
      var step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (e.key === "Home") step = -n; else if (e.key === "End") step = n;
      if (e.key === "Escape") { hide(); return; }
      if (!step) return;
      e.preventDefault();
      show(Math.max(0, Math.min(n - 1, cur + step)));
    });
  }

  /* ---------- Horizontālas joslas (viena sērija, dabiskā secībā) ---------- */
  function barChart(wrap, cfg) {
    var W = 360, rowH = 34, barH = 18, padL = 112, padR = 56, H = cfg.rows.length * rowH + 4;
    var max = Math.max.apply(null, cfg.rows.map(function (r) { return r.value; }));
    var pw = W - padL - padR;
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" class="ov-svg" role="list" aria-label="' + esc(cfg.label) + '">' +
      '<line x1="' + padL + '" x2="' + padL + '" y1="0" y2="' + H + '" stroke="' + OV.axis + '" stroke-width="1"/>';
    cfg.rows.forEach(function (r, i) {
      var y = i * rowH + (rowH - barH) / 2 + 2, w = Math.max(2, (r.value / max) * pw), rad = Math.min(4, w);
      // 4px noapaļots datu gals, taisns pie bāzes līnijas
      var d = "M" + padL + " " + y + "H" + (padL + w - rad).toFixed(1) + "Q" + (padL + w).toFixed(1) + " " + y + " " + (padL + w).toFixed(1) + " " + (y + rad) +
        "V" + (y + barH - rad) + "Q" + (padL + w).toFixed(1) + " " + (y + barH) + " " + (padL + w - rad).toFixed(1) + " " + (y + barH) + "H" + padL + "Z";
      svg += '<g class="ov-bar" tabindex="0" role="listitem" data-i="' + i + '" aria-label="' + esc(r.label + ": " + r.valueText + ". " + r.aria) + '">' +
        '<rect x="0" y="' + (i * rowH) + '" width="' + W + '" height="' + rowH + '" fill="transparent"/>' +
        '<text class="ov-rowlabel" x="' + (padL - 8) + '" y="' + (y + barH / 2 + 4) + '" text-anchor="end">' + esc(r.label) + "</text>" +
        '<path d="' + d + '" fill="' + OV.accent + '"/>' +
        '<text class="ov-value" x="' + (padL + w + 6).toFixed(1) + '" y="' + (y + barH / 2 + 4) + '">' + esc(r.valueText) + "</text></g>";
    });
    svg += "</svg>";
    wrap.innerHTML = svg;
    var tip = ovTip(wrap), svgEl = $("svg", wrap);
    $$(".ov-bar", wrap).forEach(function (g) {
      var r = cfg.rows[Number(g.getAttribute("data-i"))];
      function at() {
        var k = wrap.clientWidth / W, box = g.getBoundingClientRect(), host = svgEl.getBoundingClientRect();
        tip.show(r.tip, Math.min(wrap.clientWidth - 10, padL * k + (r.value / max) * pw * k), box.top - host.top + 4);
        g.classList.add("is-active");
      }
      function off() { tip.hide(); g.classList.remove("is-active"); }
      g.addEventListener("pointerenter", at);
      g.addEventListener("pointerleave", off);
      g.addEventListener("focus", at);
      g.addEventListener("blur", off);
    });
  }

  /* ---------- Augstā segmentētā josla (viens veselums, ≤ 6 daļas) ---------- */
  function segBar(wrap, parts, label) {
    var total = parts.reduce(function (s, p) { return s + p.value; }, 0);
    var html = '<div class="segbar" role="list" aria-label="' + esc(label) + '">';
    parts.forEach(function (p, i) {
      var share = (p.value / total) * 100;
      if (!p.value) return;
      html += '<div class="segbar__part" role="listitem" tabindex="0" data-i="' + i + '" style="flex:' + p.value + " 1 0;background:" + p.color + ";color:" + (lum(p.color) < 0.3 ? "#FFFFFF" : "#1F1D18") + '"' +
        ' aria-label="' + esc(p.name + ": " + fmt(p.value) + " NN, " + pctTxt(share)) + '"><span class="segbar__label">' + pctTxt(share, share < 10 ? 1 : 0) + "</span></div>";
    });
    html += "</div>";
    html += '<ul class="ov-legend">' + parts.map(function (p) {
      return '<li><span class="ov-swatch" style="background:' + p.color + '"></span>' + esc(p.name) + "</li>";
    }).join("") + "</ul>";
    wrap.innerHTML = html;
    var tip = ovTip(wrap);
    $$(".segbar__part", wrap).forEach(function (el) {
      var p = parts[Number(el.getAttribute("data-i"))];
      function at() {
        var host = wrap.getBoundingClientRect(), b = el.getBoundingClientRect();
        tip.show('<span class="ov-tip__row"><span class="ov-key" style="background:' + p.color + '"></span><strong>' + fmt(p.value) + "</strong> " + esc(p.name) + "</span>" +
          '<span class="ov-tip__sub">' + pctTxt((p.value / total) * 100) + " no visiem NN</span>", b.left - host.left + b.width / 2, b.top - host.top);
      }
      el.addEventListener("pointerenter", at);
      el.addEventListener("pointerleave", tip.hide);
      el.addEventListener("focus", at);
      el.addEventListener("blur", tip.hide);
    });
    fitSegLabels(wrap);
  }
  // Uzraksts daļā tikai tad, ja tas ietilpst ar atstarpi; citādi vērtība paliek paskaidrē un tabulā.
  function fitSegLabels(root) {
    $$(".segbar__part", root).forEach(function (el) {
      var lab = $(".segbar__label", el);
      lab.style.visibility = "hidden";
      lab.style.visibility = lab.offsetWidth + 12 <= el.clientWidth ? "visible" : "hidden";
    });
  }

  function ovTable(caption, head, rows, summary) {
    return '<details class="ov-details"><summary>' + esc(summary || "Tabulas skats") + "</summary>" + '<table class="ov-table"><caption class="sr-only">' + esc(caption) + "</caption><thead><tr>" +
      head.map(function (h, i) { return "<th scope=\"col\"" + (i ? ' class="num"' : "") + ">" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) {
        return "<tr>" + r.map(function (c, i) { return i ? '<td class="num">' + esc(c) + "</td>" : '<th scope="row">' + esc(c) + "</th>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></details>";
  }

  function ovStat(label, value, sub, accent) {
    return '<div class="stat"><p class="stat__label">' + esc(label) + '</p><p class="stat__value' + (accent ? " stat__value--accent" : "") + '">' + esc(value) + "</p>" +
      (sub ? '<p class="stat__sub">' + esc(sub) + "</p>" : "") + "</div>";
  }

  function renderOverview(d) {
    var body = $("#overview-body");
    var N = d.national, T = d.trend, V = d.victims;
    if (!N || !T || !V || !T.years || !V.years) throw new Error("Nepilnīgs JSON");

    /* --- 1. Kopsavilkums --- */
    var sev = N.severity;
    var sevParts = [
      { name: "Sevišķi smagi noziegumi", value: sev.very_severe, color: OV.sev[0] },
      { name: "Smagi noziegumi", value: sev.severe, color: OV.sev[1] },
      { name: "Mazāk smagi noziegumi", value: sev.less_severe, color: OV.sev[2] },
      { name: "Kriminālpārkāpumi", value: sev.criminal_violations, color: OV.sev[3] },
      { name: "Pēc piederības grupai", value: sev.by_group, color: OV.other }
    ];
    var c1 = '<article class="dossier ov-card" aria-labelledby="ov-h1">' +
      '<div class="dossier__meta"><span class="case-no">PIELIKUMS A</span><span>LATVIJA · 2025</span></div>' +
      '<h3 class="ov-card__title" id="ov-h1">Kopsavilkums</h3>' +
      '<div class="stat-grid">' +
      ovStat("Reģistrēti NN", fmt(N.crimes_total), deltaTxt(N.change_vs_2024_pct) + " pret 2024") +
      ovStat("Uz 1 000 iedzīvotājiem", fmt(N.per_1000, 2), "bez " + fmt(N.crimes_unknown_location) + " NN ar nezināmu vietu", true) +
      ovStat("Smagi + sevišķi smagi", pctTxt(N.heavy_share_pct), fmt(sev.very_severe + sev.severe) + " NN") +
      ovStat("Iedzīvotāji", fmt(N.population), "CSP, 2025") +
      "</div>" +
      '<h4 class="ov-sub">Valstspilsētu daļa</h4>' +
      '<ul class="meter-list">' +
      [["Noziedzīgie nodarījumi", N.cities.crimes_share_pct], ["Iedzīvotāji", N.cities.population_share_pct]].map(function (m) {
        return '<li class="meter-row"><span class="meter-row__name">' + esc(m[0]) + '</span><span class="meter" role="img" aria-label="' + esc(m[0] + ": valstspilsētās " + pctTxt(m[1])) + '"><span class="meter__fill" style="width:' + m[1] + '%"></span></span><span class="meter-row__val">' + pctTxt(m[1]) + "</span></li>";
      }).join("") + "</ul>" +
      '<p class="ov-note">' + N.cities.count + " valstspilsētās dzīvo " + pctTxt(N.cities.population_share_pct) + " iedzīvotāju, bet reģistrēti " + pctTxt(N.cities.crimes_share_pct) +
      " NN: " + fmt(N.cities.per_1000, 2) + " pret " + fmt(N.novadi.per_1000, 2) + " uz 1 000 novados.</p>" +
      '<h4 class="ov-sub">Smaguma struktūra</h4><div class="ov-chart" id="ov-sev"></div>' +
      ovTable("Kopsavilkums 2025", ["Rādītājs", "Vērtība"], [
        ["Reģistrēti NN", fmt(N.crimes_total)], ["Iedzīvotāji", fmt(N.population)], ["NN uz 1 000 iedz.", fmt(N.per_1000, 2)],
        ["Valstspilsētas: NN", fmt(N.cities.crimes) + " (" + pctTxt(N.cities.crimes_share_pct) + ")"],
        ["Valstspilsētas: iedzīvotāji", fmt(N.cities.population) + " (" + pctTxt(N.cities.population_share_pct) + ")"],
        ["Novadi: NN", fmt(N.novadi.crimes) + " (" + pctTxt(N.novadi.crimes_share_pct) + ")"],
        ["Novadi: iedzīvotāji", fmt(N.novadi.population) + " (" + pctTxt(N.novadi.population_share_pct) + ")"],
        ["NN ar nezināmu vietu", fmt(N.crimes_unknown_location)]
      ].concat(sevParts.map(function (p) { return [p.name, fmt(p.value) + " (" + pctTxt((p.value / N.crimes_total) * 100) + ")"]; })), "Tabulas skats: kopsavilkums") +
      "</article>";

    /* --- 2. Dinamika --- */
    var n = T.years.length, ys = T.years, peakI = ys.indexOf(T.peak.year);
    var chips = ["2024", "2020", "2015", "2010"].map(function (y) {
      return '<li class="ov-chip"><span class="ov-chip__k">pret ' + y + '</span><span class="ov-chip__v">' + deltaTxt(T.change_pct[y]) + "</span></li>";
    }).join("");
    var mainCats = T.categories.filter(function (c) { return !c.subcategory && c.y2025 != null; })
      .sort(function (a, b) { return b.y2025 - a.y2025; });
    var c2 = '<article class="dossier ov-card" aria-labelledby="ov-h2">' +
      '<div class="dossier__meta"><span class="case-no">PIELIKUMS B</span><span>' + ys[0] + "–" + ys[n - 1] + "</span></div>" +
      '<h3 class="ov-card__title" id="ov-h2">Dinamika pa gadiem</h3>' +
      '<p class="ov-lead">Reģistrētie NN kopā. Maksimums ' + T.peak.year + ". gadā (" + fmt(T.peak.value) + "), 2025. gadā " + fmt(T.total[n - 1]) + ".</p>" +
      '<div class="ov-chart" id="ov-trend"></div>' +
      '<ul class="ov-chips" aria-label="2025. gads salīdzinājumā">' + chips + "</ul>" +
      '<h4 class="ov-sub">Izmaiņa 2025 pret 2024 pa kategorijām</h4>' +
      '<table class="ov-table ov-table--compact"><thead><tr><th scope="col">Kategorija</th><th scope="col" class="num">2025</th><th scope="col" class="num">Izmaiņa</th></tr></thead><tbody>' +
      mainCats.map(function (c) {
        return '<tr><th scope="row">' + esc(c.name) + '</th><td class="num">' + fmt(c.y2025) + '</td><td class="num">' + deltaTxt(c.change_vs_2024_pct) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      ovTable("Reģistrētie NN pa gadiem", ["Gads", "NN kopā", "Pret iepr. gadu"], ys.map(function (y, i) {
        var prev = T.total[i - 1], v = T.total[i];
        return [String(y), fmt(v), i && prev ? deltaTxt(((v - prev) / prev) * 100) : "—"];
      }).reverse(), "Tabulas skats: visi gadi") +
      "</article>";

    /* --- 3. Cietušo demogrāfija --- */
    var vn = V.years.length, bands = V.age_bands;
    var minors = bands.filter(function (b) { return b.key !== "18+"; });
    var girls = minors.reduce(function (s, b) { return s + b.women; }, 0), boys = minors.reduce(function (s, b) { return s + b.men; }, 0);
    var c3 = '<article class="dossier ov-card" aria-labelledby="ov-h3">' +
      '<div class="dossier__meta"><span class="case-no">PIELIKUMS C</span><span>CIETUŠIE · ' + V.years[vn - 1] + "</span></div>" +
      '<h3 class="ov-card__title" id="ov-h3">Cietušo demogrāfija</h3>' +
      '<div class="stat-grid">' +
      ovStat("Cietušie", fmt(V.total_2025), deltaTxt(V.change_vs_2024_pct) + " pret 2024 · " + deltaTxt(V.change_vs_2016_pct) + " pret 2016") +
      ovStat("Sievietes / vīrieši", pctTxt(V.gender_share_2025_pct.women, 0) + " / " + pctTxt(V.gender_share_2025_pct.men, 0), fmt(V.women[vn - 1]) + " / " + fmt(V.men[vn - 1]) + " personas") +
      "</div>" +
      '<h4 class="ov-sub">Cietušie uz 100 000 iedz. pēc vecuma</h4><div class="ov-chart" id="ov-age"></div>' +
      '<p class="ov-note">Nepilngadīgo vidū biežāk cietušas meitenes: ' + fmt(girls) + " pret " + fmt(boys) + " zēniem.</p>" +
      '<h4 class="ov-sub">Cietušie pēc dzimuma, ' + V.years[0] + "–" + V.years[vn - 1] + "</h4>" +
      '<ul class="ov-legend ov-legend--lines"><li><span class="ov-linekey" style="background:' + OV.men + '"></span>Vīrieši</li><li><span class="ov-linekey" style="background:' + OV.women + '"></span>Sievietes</li></ul>' +
      '<div class="ov-chart" id="ov-gender"></div>' +
      ovTable("Cietušie pēc vecuma un dzimuma 2025", ["Vecuma grupa", "Cietušie", "Uz 100 000", "Vīrieši", "Sievietes"], bands.map(function (b) {
        return [b.label, fmt(b.victims), fmt(b.per_100k, 1), fmt(b.men), fmt(b.women)];
      }), "Tabulas skats: vecums un dzimums") +
      ovTable("Cietušie pēc dzimuma pa gadiem", ["Gads", "Kopā", "Vīrieši", "Sievietes"], V.years.map(function (y, i) {
        return [String(y), fmt(V.total[i]), fmt(V.men[i]), fmt(V.women[i])];
      }).reverse(), "Tabulas skats: pa gadiem") +
      "</article>";

    body.innerHTML = c1 + c2 + c3;
    body.setAttribute("aria-busy", "false");
    $("#overview-source").textContent = "Avots: " + d.meta.source_file + " (" + d.meta.sheets.join(", ") + "); " + d.meta.sources + ". " + (d.meta.notes || []).join(" ");

    segBar($("#ov-sev"), sevParts, "Noziedzīgo nodarījumu smaguma struktūra 2025");
    lineChart($("#ov-trend"), {
      label: "Reģistrētie noziedzīgie nodarījumi " + ys[0] + "–" + ys[n - 1],
      x: ys, xTicks: ys.filter(function (y, i) { return y % 5 === 0 || i === n - 1; }),
      series: [{ name: "NN kopā", color: OV.accent, values: T.total }],
      area: true, endLabel: true,
      marks: [
        { i: peakI, text: fmt(T.peak.value) },
        { i: n - 1, text: fmt(T.total[n - 1]), anchor: "start", dx: 7, dy: 4 }
      ],
      extra: function (i) {
        var prev = T.total[i - 1], v = T.total[i];
        return i && prev ? '<span class="ov-tip__sub">' + deltaTxt(((v - prev) / prev) * 100) + " pret " + ys[i - 1] + "</span>" : "";
      }
    });
    barChart($("#ov-age"), {
      label: "Cietušie uz 100 000 iedzīvotāju pēc vecuma grupas, 2025",
      rows: bands.map(function (b) {
        return {
          label: b.label, value: b.per_100k, valueText: fmt(b.per_100k, 1),
          aria: fmt(b.victims) + " cietušie no aptuveni " + fmt(b.population_est) + " iedzīvotājiem; vīrieši " + fmt(b.men) + ", sievietes " + fmt(b.women),
          tip: '<span class="ov-tip__head">' + esc(b.label) + '</span><span class="ov-tip__row"><strong>' + fmt(b.per_100k, 1) + "</strong> uz 100 000</span>" +
            '<span class="ov-tip__sub">' + fmt(b.victims) + " cietušie · ~" + fmt(b.population_est) + " iedz.</span>" +
            '<span class="ov-tip__sub">vīrieši ' + fmt(b.men) + " · sievietes " + fmt(b.women) + "</span>"
        };
      })
    });
    lineChart($("#ov-gender"), {
      label: "Cietušie pēc dzimuma " + V.years[0] + "–" + V.years[vn - 1],
      x: V.years, xTicks: V.years.filter(function (y, i) { return i % 3 === 0; }), height: 170,
      series: [{ name: "Vīrieši", color: OV.men, values: V.men }, { name: "Sievietes", color: OV.women, values: V.women }]
    });
  }

  var refitSeg = debounce(function () { if (overviewLoaded) fitSegLabels($("#overview-body")); }, 150);
  window.addEventListener("resize", refitSeg);

  /* Radio grupu bultiņu navigācija (filtru pogām) */
  function radioKeys(group) {
    var items = $$('[role="radio"]', group);
    items.forEach(function (b) { b.tabIndex = b.getAttribute("aria-checked") === "true" ? 0 : -1; });
    group.addEventListener("keydown", function (e) {
      var idx = items.indexOf(document.activeElement);
      if (idx < 0) return;
      var next = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next = items[(idx + 1) % items.length];
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = items[(idx - 1 + items.length) % items.length];
      if (next) { e.preventDefault(); next.focus(); next.click(); }
    });
  }

  /* =========================================================
     2. PATIESĪBA VAI BLĒŅAS?
     ========================================================= */
  var QUIZ_SIZE = 10;
  var quiz = { category: "", items: [], idx: 0, score: 0, answered: false };

  function initQuiz() {
    $$("#quiz-cats .pill").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cat = btn.getAttribute("data-cat");
        $$("#quiz-cats .pill").forEach(function (p) {
          var on = p === btn;
          p.setAttribute("aria-checked", String(on));
          p.tabIndex = on ? 0 : -1;
        });
        if (cat !== quiz.category) { quiz.category = cat; loadQuiz(); }
      });
    });
    radioKeys($("#quiz-cats"));
    loadQuiz();
  }

  function loadQuiz() {
    var wrap = $("#quiz");
    wrap.innerHTML = '<p class="status status--dark">Gatavo protokolu…</p>';
    api("/quiz" + qs({ limit: QUIZ_SIZE, category: quiz.category })).then(function (rows) {
      quiz.items = rows || [];
      quiz.idx = 0;
      quiz.score = 0;
      if (!quiz.items.length) {
        wrap.innerHTML = '<p class="status status--dark">Šajā kategorijā jautājumu nav.</p>';
        return;
      }
      renderQuestion();
    }).catch(function (err) {
      wrap.innerHTML = '<p class="status status--dark status--error">' + esc(errorText(err)) +
        '</p><button type="button" class="btn btn--ghost" id="quiz-retry">Mēģināt vēlreiz</button>';
      $("#quiz-retry").addEventListener("click", loadQuiz);
    });
  }

  function renderQuestion(focus) {
    var q = quiz.items[quiz.idx];
    quiz.answered = false;
    var n = quiz.items.length;
    $("#quiz").innerHTML =
      '<article class="dossier quiz-card" aria-labelledby="quiz-statement">' +
      '<div class="dossier__meta"><span class="case-no">NOPRATINĀŠANAS PROTOKOLS</span><span>JAUTĀJUMS ' +
      String(quiz.idx + 1).padStart(2, "0") + "/" + String(n).padStart(2, "0") + "</span></div>" +
      (q.category ? '<p style="margin-top:10px"><span class="tag">' + esc(q.category) + "</span></p>" : "") +
      '<p class="quiz-card__statement" id="quiz-statement">' + esc(q.statement) + "</p>" +
      '<div class="quiz-actions">' +
      '<button type="button" class="btn quiz-btn quiz-btn--true" data-answer="true">PATIESĪBA</button>' +
      '<button type="button" class="btn quiz-btn quiz-btn--false" data-answer="false">BLĒŅAS</button>' +
      "</div>" +
      '<div class="quiz-verdict" id="quiz-verdict" aria-live="assertive"></div>' +
      '<div class="quiz-explain" id="quiz-explain" hidden></div>' +
      '<div class="archive-slot" id="quiz-note" aria-live="polite"></div>' +
      "</article>" +
      '<p class="quiz-progress">Pareizi: ' + quiz.score + " no " + quiz.idx + "</p>";
    $$(".quiz-btn").forEach(function (b) {
      b.addEventListener("click", function () { answer(b.getAttribute("data-answer") === "true", b); });
    });
    if (focus) $(".quiz-btn").focus();
    fillArchiveNote($("#quiz-note"), function () { return quizNote(q); },
      function () { return quiz.items[quiz.idx] === q; });
  }

  /* ---------- Arhīva piezīme viktorīnai ----------
     Tēma = jautājuma kategorija (vai aktīvais filtrs). Ja tāda kategorija ir arī piezīmēm
     (Likums, Vēsture, Cietušie), to izmanto tieši; citādi — skaidri definēta atbilstība;
     ja nekas neatbilst vai kategorija ir tukša — «Viktorīna». */
  var QUIZ_NOTE_ALIASES = {
    "Šokējoši fakti": "Skaitļi un metodika",   // statistikas apgalvojumi → piezīmes par skaitļu pārbaudi
    "Kuriozi un ziņas": "Nakts maiņa"          // ziņu kuriozi → nakts maiņas atmosfēra
  };
  var QUIZ_NOTE_FALLBACK = "Viktorīna";
  function quizNoteCategory(topic) {
    if (topic && NOTE_CATEGORIES.indexOf(topic) >= 0) return topic;
    return (topic && QUIZ_NOTE_ALIASES[topic]) || QUIZ_NOTE_FALLBACK;
  }
  function quizNote(q) {
    var topic = q.category || quiz.category || "";
    var cat = quizNoteCategory(topic);
    function from(category, context) {
      return getNotes(category).then(function (list) {
        var n = pickNote(list, q.id);
        return n ? { note: n, context: context } : null;
      });
    }
    var ctx = topic ? "Tēma «" + topic + "»" + (cat !== topic ? " → piezīmes «" + cat + "»" : "") : "Vispārīga viktorīnas piezīme";
    return from(cat, ctx).then(function (found) {
      return found || (cat !== QUIZ_NOTE_FALLBACK ? from(QUIZ_NOTE_FALLBACK, "Vispārīga viktorīnas piezīme") : null);
    });
  }

  function answer(choice, btn) {
    if (quiz.answered) return;
    quiz.answered = true;
    var q = quiz.items[quiz.idx];
    var truth = q.is_true === true || q.is_true === "true" || q.is_true === 1;
    var ok = choice === truth;
    if (ok) quiz.score++;

    $$(".quiz-btn").forEach(function (b) { b.disabled = true; });
    btn.classList.add("is-chosen");

    var verdict = $("#quiz-verdict");
    verdict.innerHTML =
      '<p class="verdict-text ' + (ok ? "verdict-text--ok" : "verdict-text--bad") + '">' +
      (ok ? "✓ PAREIZI — liecība apstiprināta" : "✗ NEPAREIZI — liecība neiztur pārbaudi") + "</p>" +
      '<span class="stamp stamp-reveal ' + (truth ? "stamp--true" : "stamp--false") + '" role="img" aria-label="Zīmogs: ' + (truth ? "patiesība" : "blēņas") + '">' +
      (truth ? "PATIESĪBA" : "BLĒŅAS") + "</span>";

    var ex = $("#quiz-explain");
    ex.hidden = false;
    ex.innerHTML =
      '<hr class="dossier__divider">' +
      "<p>" + esc(q.explanation || "") + "</p>" +
      (q.source_ref ? '<p class="quiz-source">Avots: ' + esc(q.source_ref) + "</p>" : "") +
      '<div class="quiz-next"><button type="button" class="btn btn--ink" id="quiz-next">' +
      (quiz.idx + 1 < quiz.items.length ? "Nākamais jautājums →" : "Noslēgt protokolu →") + "</button></div>";

    // Divi kadri, lai pārejas sāktos no sākuma stāvokļa (tikai opacity + transform, 180ms)
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var st = $(".stamp-reveal", verdict);
        if (st) st.classList.add("is-in");
        ex.classList.add("is-in");
      });
    });

    var next = $("#quiz-next");
    next.addEventListener("click", function () {
      quiz.idx++;
      if (quiz.idx < quiz.items.length) renderQuestion(true);
      else renderQuizEnd();
    });
    next.focus({ preventScroll: true });
    $(".quiz-progress").textContent = "Pareizi: " + quiz.score + " no " + (quiz.idx + 1);
  }

  function renderQuizEnd() {
    var n = quiz.items.length, pct = n ? Math.round((quiz.score / n) * 100) : 0;
    var verdict = pct >= 80 ? "Izcils izmeklētājs. Blēņas tev neiziet cauri."
      : pct >= 50 ? "Labs darbs. Dažas liecības vēl jāpārbauda."
        : "Nakts bija gara. Paņem kafiju un mēģini vēlreiz.";
    $("#quiz").innerHTML =
      '<article class="dossier quiz-card" aria-labelledby="quiz-end-title">' +
      '<div class="dossier__meta"><span class="case-no">NOPRATINĀŠANAS PROTOKOLS</span><span>NOSLĒGTS</span></div>' +
      '<h2 class="dossier__title" id="quiz-end-title" tabindex="-1">REZULTĀTS</h2>' +
      '<p class="score">' + quiz.score + " / " + n + "</p>" +
      "<p>" + esc(verdict) + "</p>" +
      '<hr class="dossier__divider">' +
      '<div class="quiz-next"><button type="button" class="btn btn--ink" id="quiz-again">Jauna nopratināšana</button></div>' +
      "</article>";
    $("#quiz-again").addEventListener("click", loadQuiz);
    $("#quiz-end-title").focus();
  }

  /* =========================================================
     3. KRIMINĀLLIKUMA ARHĪVS
     ========================================================= */
  var LAW_PAGE = 12, LAW_MAX = 500;
  var law = { q: "", limit: LAW_PAGE, ctrl: null, items: [] };

  function initLaw() {
    var input = $("#article-q");
    var run = function () {
      var q = input.value.trim();
      if (q === law.q && law.items.length) return;
      law.q = q;
      law.limit = LAW_PAGE;
      loadArticles(false);
    };
    input.addEventListener("input", debounce(run, 300));
    $("#article-search").addEventListener("submit", function (e) { e.preventDefault(); law.items = []; run(); });
    $("#article-more").addEventListener("click", function () {
      law.limit = Math.min(LAW_MAX, law.limit + LAW_PAGE);
      loadArticles(true);
    });
    $("#article-list").addEventListener("click", onArticleClick);
    loadArticles(false);
  }

  function loadArticles(append) {
    if (law.ctrl) law.ctrl.abort();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    law.ctrl = ctrl;
    var list = $("#article-list"), meta = $("#article-meta"), more = $("#article-more");
    var prevCount = append ? law.items.length : 0;
    meta.textContent = "Meklē arhīvā…";
    if (!append) list.setAttribute("aria-busy", "true");
    more.disabled = true;

    // API nav nobīdes (offset) parametra, tāpēc "vairāk" palielina limit.
    api("/articles" + qs({ q: law.q, limit: law.limit }), { signal: ctrl && ctrl.signal }).then(function (rows) {
      law.items = rows || [];
      list.removeAttribute("aria-busy");
      if (!law.items.length) {
        list.innerHTML = "";
        meta.textContent = law.q ? "Pēc pieprasījuma „" + law.q + "” lietas nav atrastas." : "Arhīvs ir tukšs.";
        more.hidden = true;
        return;
      }
      if (append) {
        list.insertAdjacentHTML("beforeend", law.items.slice(prevCount).map(articleCard).join(""));
        var firstNew = list.children[prevCount];
        if (firstNew) { var h = $(".article-card__title", firstNew); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } }
      } else {
        list.innerHTML = law.items.map(articleCard).join("");
      }
      meta.textContent = "Atrastas lietas: " + law.items.length + (law.items.length >= law.limit && law.limit < LAW_MAX ? "+" : "") +
        (law.q ? " · pieprasījums: „" + law.q + "”" : "") +
        " · sakārtots pēc 2025. gada NN skaita";
      more.hidden = law.items.length < law.limit || law.limit >= LAW_MAX;
      more.disabled = false;
    }).catch(function (err) {
      if (err && err.name === "AbortError") return;
      list.removeAttribute("aria-busy");
      meta.innerHTML = '<span class="status--dark status--error">' + esc(errorText(err)) + "</span>";
      more.disabled = false;
    });
  }

  function articleCard(a, i) {
    var withClip = i % 4 === 0; // ≤ 25% kartīšu ar dekoru
    var no = articleNo(a.article_number);
    return '<article class="dossier article-card" data-id="' + a.id + '">' +
      (withClip ? clipSvg() : "") +
      '<div class="dossier__meta"><span class="case-no">KRIMINĀLLIKUMS</span><span>' + esc(a.chapter_label || "") + "</span></div>" +
      '<p class="article-card__no">' + esc(no) + " PANTS</p>" +
      '<h2 class="article-card__title">' + esc(a.official_title_lv) + "</h2>" +
      '<p class="article-card__text is-clamped">' + esc(a.plain_explanation || "Skaidrojums nav pieejams.") + "</p>" +
      '<div class="article-card__detail" id="art-detail-' + a.id + '" hidden></div>' +
      '<hr class="dossier__divider">' +
      '<div class="article-card__stats"><span>NN 2025: <strong>' + (a.crimes_2025_count != null && a.crimes_2025_count !== "" ? fmt(a.crimes_2025_count) : '—<span class="sr-only"> nav datu</span>') + "</strong></span><span>" + esc(a.category_name || "") + "</span></div>" +
      '<div class="article-card__actions">' +
      '<a class="link-official" href="' + likumiUrl(a.article_number) + '" target="_blank" rel="noopener noreferrer">likumi.lv ↗<span class="sr-only"> (' + esc(no) + " pants, atveras jaunā cilnē)</span></a>" +
      '<button type="button" class="open-case" aria-expanded="false" aria-controls="art-detail-' + a.id + '" data-id="' + a.id + '">ATVĒRT LIETU →</button>' +
      "</div></article>";
  }

  function onArticleClick(e) {
    var btn = e.target.closest(".open-case");
    if (!btn) return;
    var id = btn.getAttribute("data-id");
    var card = btn.closest(".article-card");
    var detail = $("#art-detail-" + id);
    var text = $(".article-card__text", card);
    var open = btn.getAttribute("aria-expanded") === "true";
    if (open) {
      btn.setAttribute("aria-expanded", "false");
      btn.textContent = "ATVĒRT LIETU →";
      detail.hidden = true;
      text.classList.add("is-clamped");
      return;
    }
    btn.setAttribute("aria-expanded", "true");
    btn.textContent = "AIZVĒRT LIETU ←";
    text.classList.remove("is-clamped");
    detail.hidden = false;
    if (detail.getAttribute("data-loaded")) return;
    detail.innerHTML = '<p class="status">Ielādē lietu…</p>';
    api("/articles/" + encodeURIComponent(id)).then(function (a) {
      detail.setAttribute("data-loaded", "1");
      text.textContent = a.plain_explanation || "Skaidrojums nav pieejams.";
      detail.innerHTML =
        '<div class="case-row"><span class="stat__label">Nodaļa</span><br>' + esc(a.chapter_label || "—") + "</div>" +
        '<div class="case-row"><span class="stat__label">Grupa</span><br>' + esc(a.category_name || "—") + "</div>" +
        '<div class="case-row"><span class="stat__label">Lietas ID (piezīmēm)</span><br><span style="font-family:var(--font-mono)">' + esc(a.id) + "</span></div>";
    }).catch(function (err) {
      detail.innerHTML = '<p class="status status--error">' + esc(errorText(err)) + "</p>";
    });
  }

  /* =========================================================
     4. DETEKTĪVA ARHĪVS
     ========================================================= */
  var NOTES_PAGE = 15, NOTES_MAX = 200;
  var notes = { category: "", limit: NOTES_PAGE, items: [], editing: null, updateMethod: undefined, newIds: {} };

  var FIELDS = ["title", "comment_text", "category", "territory_id", "article_id"];
  var FIELD_INPUT = { title: "#f-title", comment_text: "#f-comment", category: "#f-category", territory_id: "#f-territory", article_id: "#f-article" };
  var FIELD_ERR = { title: "#f-title-err", comment_text: "#f-comment-err", category: "#f-category-err", territory_id: "#f-territory-err", article_id: "#f-article-err" };
  var FIELD_NAME = { title: "Virsraksts", comment_text: "Komentārs", category: "Kategorija", territory_id: "Teritorija", article_id: "Panta ID" };

  function initArchive() {
    var opts = NOTE_CATEGORIES.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("");
    $("#f-category").innerHTML = opts;
    $("#note-filter").innerHTML = '<option value="">Visas kategorijas</option>' + opts;

    $("#note-filter").addEventListener("change", function (e) {
      notes.category = e.target.value;
      notes.limit = NOTES_PAGE;
      loadNotes();
    });
    $("#note-more").addEventListener("click", function () {
      notes.limit = Math.min(NOTES_MAX, notes.limit + NOTES_PAGE);
      loadNotes(true);
    });
    $("#note-list").addEventListener("click", function (e) {
      var b = e.target.closest(".note-row__edit");
      if (b) startEdit(Number(b.getAttribute("data-id")));
    });
    $("#note-new").addEventListener("click", function () { resetForm(); $("#f-title").focus(); });
    $("#f-cancel").addEventListener("click", function () { resetForm(); $("#note-new").focus(); });
    $("#note-form").addEventListener("submit", onSubmit);
    $("#f-comment").addEventListener("input", function (e) { $("#f-comment-count").textContent = e.target.value.length; });
    FIELDS.forEach(function (f) {
      $(FIELD_INPUT[f]).addEventListener("input", function () { setFieldError(f, ""); });
    });

    getTerritories().then(function (rows) {
      var sorted = (rows || []).slice().sort(function (a, b) { return a.name_lv.localeCompare(b.name_lv, "lv"); });
      $("#f-territory").insertAdjacentHTML("beforeend", sorted.map(function (t) {
        return '<option value="' + t.id + '">' + esc(t.name_lv) + "</option>";
      }).join(""));
    }).catch(function () { /* nav kritiski — lauks paliek neobligāts */ });

    detectUpdateEndpoint();
    resetForm();
    loadNotes();
  }

  // Labošanas metodi (PATCH /notes/{note_id}, PUT tiek atbalstīts arī) nolasa no /openapi.json.
  // Ja serverī tādas nav, "LABOT" saglabā izmaiņas kā jaunu protokolu.
  function detectUpdateEndpoint() {
    api("/openapi.json").then(function (spec) {
      var paths = (spec && spec.paths) || {};
      notes.updateMethod = null;
      Object.keys(paths).forEach(function (p) {
        if (/^\/notes\/\{[^}]+\}$/.test(p)) {
          if (paths[p].put) notes.updateMethod = "PUT";
          else if (paths[p].patch && !notes.updateMethod) notes.updateMethod = "PATCH";
        }
      });
    }).catch(function () { notes.updateMethod = null; });
  }

  function loadNotes(append) {
    var list = $("#note-list"), more = $("#note-more");
    if (!append) list.innerHTML = '<li class="case-row status">Šķirsta kartotēku…</li>';
    more.disabled = true;
    api("/notes" + qs({ category: notes.category, limit: notes.limit })).then(function (rows) {
      notes.items = rows || [];
      renderNotes();
      more.hidden = notes.items.length < notes.limit || notes.limit >= NOTES_MAX;
      more.disabled = false;
    }).catch(function (err) {
      list.innerHTML = '<li class="case-row status status--error">' + esc(errorText(err)) + "</li>";
      more.disabled = false;
    });
  }

  function renderNotes() {
    var list = $("#note-list");
    if (!notes.items.length) {
      list.innerHTML = '<li class="case-row status">Šajā kategorijā piezīmju nav.</li>';
      return;
    }
    list.innerHTML = notes.items.map(function (n) {
      var body = String(n.comment_text || "");
      var short = body.length > 140 ? body.slice(0, 137).trimEnd() + "…" : body;
      var cls = "case-row note-row" + (notes.editing === n.id ? " is-editing" : "") + (notes.newIds[n.id] ? " is-new" : "");
      return '<li class="' + cls + '" data-id="' + n.id + '">' +
        '<span class="note-row__no">#' + pad3(n.id) + "</span>" +
        '<span class="note-row__title">' + esc(n.title) + "</span>" +
        '<button type="button" class="note-row__edit" data-id="' + n.id + '" aria-label="Labot protokolu #' + pad3(n.id) + ": " + esc(n.title) + '">LABOT</button>' +
        '<span class="note-row__meta">' + esc(n.category || "—") + " · " + fmtDate(n.created_at) + "</span>" +
        '<p class="note-row__body">' + esc(short) + "</p>" +
        "</li>";
    }).join("");
  }

  function startEdit(id) {
    var n = notes.items.filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    clearErrors();
    notes.editing = id;
    $("#f-title").value = n.title || "";
    $("#f-comment").value = n.comment_text || "";
    $("#f-comment-count").textContent = $("#f-comment").value.length;
    $("#f-category").value = NOTE_CATEGORIES.indexOf(n.category) >= 0 ? n.category : "Nakts maiņa";
    $("#f-territory").value = n.territory_id != null ? String(n.territory_id) : "";
    $("#f-article").value = n.article_id != null ? String(n.article_id) : "";
    $("#protocol-no").textContent = "PROTOKOLS NR. " + pad3(id);
    $("#protocol-mode").textContent = "LABOŠANA";
    if (!notes.updateMethod) {
      showAlert("info", "LABOŠANA NAV PIEEJAMA SERVERĪ",
        "<p>API pašlaik neatbalsta esošu piezīmju labošanu. Saglabājot tiks izveidots <strong>jauns protokols</strong> ar šiem datiem; oriģināls paliks nemainīts.</p>");
    }
    renderNotes();
    $("#f-title").focus();
  }

  function resetForm() {
    notes.editing = null;
    $("#note-form").reset();
    $("#f-category").value = "Nakts maiņa";
    $("#f-comment-count").textContent = "0";
    $("#protocol-no").textContent = "PROTOKOLS NR. —";
    $("#protocol-mode").textContent = "JAUNS";
    clearErrors();
    if (notes.items.length) renderNotes();
  }

  /* ---- Validācija un kļūdas ---- */
  function setFieldError(field, msg) {
    var input = $(FIELD_INPUT[field]), err = $(FIELD_ERR[field]);
    if (!input || !err) return;
    err.textContent = msg || "";
    if (msg) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
  function clearErrors() {
    FIELDS.forEach(function (f) { setFieldError(f, ""); });
    var a = $("#form-alert");
    a.hidden = true;
    a.innerHTML = "";
    a.className = "form-alert";
  }
  function showAlert(kind, title, html) {
    var a = $("#form-alert");
    a.className = "form-alert" + (kind === "ok" ? " form-alert--ok" : "");
    a.innerHTML = '<p class="form-alert__title">' + esc(title) + "</p>" + html;
    a.hidden = false;
  }

  function readForm() {
    var art = $("#f-article").value.trim();
    var ter = $("#f-territory").value;
    return {
      title: $("#f-title").value,
      comment_text: $("#f-comment").value,
      category: $("#f-category").value,
      territory_id: ter ? Number(ter) : null,
      article_id: art === "" ? null : Number(art)
    };
  }

  function validate(data) {
    var errs = {};
    var t = data.title.trim().length, c = data.comment_text.trim().length;
    if (!t) errs.title = "Obligāts lauks.";
    else if (t < 3) errs.title = "Par īsu: vismaz 3 simboli (tagad " + t + ").";
    else if (t > 120) errs.title = "Par garu: ne vairāk kā 120 simboli.";
    if (!c) errs.comment_text = "Obligāts lauks.";
    else if (c < 10) errs.comment_text = "Par īsu: vismaz 10 simboli (tagad " + c + ").";
    else if (c > 1000) errs.comment_text = "Par garu: ne vairāk kā 1000 simboli.";
    if (NOTE_CATEGORIES.indexOf(data.category) < 0) errs.category = "Izvēlies kategoriju no saraksta.";
    if (data.article_id !== null && (!Number.isInteger(data.article_id) || data.article_id < 1)) errs.article_id = "Jābūt veselam skaitlim ≥ 1.";
    return errs;
  }

  // FastAPI/Pydantic 422 -> lauku kļūdas latviski
  function translate422(item) {
    var type = item && item.type, ctx = (item && item.ctx) || {};
    switch (type) {
      case "missing": return "Obligāts lauks.";
      case "string_too_short": return "Par īsu: vismaz " + ctx.min_length + " simboli.";
      case "string_too_long": return "Par garu: ne vairāk kā " + ctx.max_length + " simboli.";
      case "literal_error": return "Nederīga kategorija.";
      case "greater_than_equal": return "Jābūt ≥ " + ctx.ge + ".";
      case "int_parsing": case "int_type": case "int_from_float": return "Jābūt veselam skaitlim.";
      case "string_type": return "Jābūt tekstam.";
      default: return (item && item.msg) || "Nederīga vērtība.";
    }
  }

  function apply422(detail) {
    var list = Array.isArray(detail) ? detail : [];
    var general = [];
    var first = null;
    list.forEach(function (item) {
      var loc = (item && item.loc) || [];
      var field = loc[loc.length - 1];
      var msg = translate422(item);
      if (FIELD_INPUT[field]) {
        setFieldError(field, msg);
        if (!first) first = field;
        general.push("<li><strong>" + esc(FIELD_NAME[field]) + ":</strong> " + esc(msg) + "</li>");
      } else {
        general.push("<li>" + esc(msg) + "</li>");
      }
    });
    if (!list.length && detail) general.push("<li>" + esc(typeof detail === "string" ? detail : JSON.stringify(detail)) + "</li>");
    showAlert("error", "PROTOKOLS NAV PIEŅEMTS (422)", "<p>Serveris atrada kļūdas datos:</p><ul>" + general.join("") + "</ul>");
    if (first) $(FIELD_INPUT[first]).focus();
    else $("#form-alert").focus();
  }

  function onSubmit(e) {
    e.preventDefault();
    clearErrors();
    var data = readForm();
    var errs = validate(data);
    var keys = Object.keys(errs);
    if (keys.length) {
      keys.forEach(function (k) { setFieldError(k, errs[k]); });
      showAlert("error", "PĀRBAUDI PROTOKOLU",
        "<ul>" + keys.map(function (k) { return "<li><strong>" + esc(FIELD_NAME[k]) + ":</strong> " + esc(errs[k]) + "</li>"; }).join("") + "</ul>");
      $(FIELD_INPUT[keys[0]]).focus();
      return;
    }
    submitNote(data);
  }

  function submitNote(data) {
    var btn = $("#f-submit");
    btn.disabled = true;
    btn.textContent = "SAGLABĀ…";
    var editingId = notes.editing;
    var useUpdate = editingId != null && notes.updateMethod;
    var req = useUpdate
      ? api("/notes/" + editingId, { method: notes.updateMethod, body: data })
      : api("/notes", { method: "POST", body: data });

    req.then(function (row) {
      var saved = row || {};
      if (useUpdate) {
        notes.items = notes.items.map(function (n) { return n.id === saved.id ? saved : n; });
      } else if (!notes.category || notes.category === saved.category) {
        notes.items = [saved].concat(notes.items.filter(function (n) { return n.id !== saved.id; }));
      }
      if (saved.id != null) notes.newIds[saved.id] = true;
      clearNotesCache(); // karte/viktorīna nākamreiz ielādēs svaigas piezīmes
      resetForm();
      showAlert("ok", "PĀRBAUDĪTS",
        "<p>Protokols Nr. " + esc(pad3(saved.id != null ? saved.id : "—")) + " " + (useUpdate ? "atjaunināts" : "saglabāts arhīvā") + ".</p>");
      $("#form-alert").setAttribute("tabindex", "-1");
      $("#form-alert").focus();
    }).catch(function (err) {
      if (err.status === 422) { apply422(err.detail); return; }
      if (useUpdate && (err.status === 404 || err.status === 405)) {
        notes.updateMethod = null;
        showAlert("error", "LABOŠANA NAV PIEEJAMA",
          "<p>Serveris neatbalsta šo darbību (" + err.status + "). Izmaiņas nav saglabātas. Nospied „SAGLABĀT PROTOKOLU” vēlreiz, lai saglabātu kā jaunu protokolu.</p>");
        return;
      }
      showAlert("error", "SAGLABĀT NEIZDEVĀS", "<p>" + esc(errorText(err)) + "</p>");
      $("#form-alert").setAttribute("tabindex", "-1");
      $("#form-alert").focus();
    }).then(function () {
      btn.disabled = false;
      btn.textContent = "SAGLABĀT PROTOKOLU";
    });
  }

  /* ---------- Starts ---------- */
  window.addEventListener("hashchange", route);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", route);
  else route();
})();
