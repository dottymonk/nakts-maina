# Manuālais pārbaudes saraksts (pirms iesniegšanas 22.12.2026)

> Darba fails; pirms ZIP izveides vari to izdzēst vai atstāt.

## 0. Bloķētāji pirms ekrānuzņēmumiem

- [ ] **V3/O5:** izvietot `nakts-maina-mcp` Render (`TEHNISKAIS_APRAKSTS.md` 9.3.) un ierakstīt adresi `⟨…⟩/mcp` abos docs failos.
- [x] **O4:** rīku apraksti latviski pasaka, *kad* tos lietot; tukšam rezultātam — „Nekas nav atrasts: …” (zars `mcp-tools-and-docs`, pārbaudīts lokāli).
- [x] `mcp>=1.30.0,<2.0.0` pievienots `requirements.txt`.

## 1. T2 — 5 ekrānuzņēmumi (`docs/ekranuznemumi/1.png` … `5.png`)

Katram: **vispirms** nolasi atbildi lapā, **tad** jaunā Claude sarunā ar ieslēgtu „Nakts maiņa” savienotāju ievadi jautājumu. Ekrānuzņēmumā jābūt redzamam jautājumam, izvērstam rīka izsaukumam un atbildei. Pirms sākšanas atver lapu, API un `/mcp`, lai serveri pamostas.

Gaidāmās vērtības nolasītas no datubāzes 2026-12-20.

| Nr. | Jautājums Claude (ievadi precīzi) | Gaidāmā atbilde no lapas (kur skatīt) | Rīks |
|---|---|---|---|
| 1 | `Izmanto Nakts maiņa datus: kāds ir teksts detektīva piezīmei ar virsrakstu "Punkts kartē" kategorijā Ģeogrāfija?` | „Pat viens punkts kartē var izskatīties dramatiski. It īpaši, ja aizmirst par mērogu.” (DETEKTĪVA ARHĪVS → filtrs Ģeogrāfija → „Punkts kartē”) | `get_inspector_notes` (category „Ģeogrāfija”) |
| 2 | `Izmanto Nakts maiņa datus: cik noziedzīgu nodarījumu 2025. gadā reģistrēti Daugavpilī un cik tas ir uz 1000 iedzīvotājiem?` | 2324; 29,56 uz 1000 (NOZIEGUMU KARTE → Daugavpils dosjē) | `get_territory_stats` |
| 3 | `Izmanto Nakts maiņa datus: cik noziedzīgu nodarījumu 2025. gadā reģistrēti pēc Krimināllikuma 175. panta, un kā šis pants saucas?` | 175. pants „Zādzība”, 3368 (KRIMINĀLLIKUMA ARHĪVS → meklē „175”) | `search_articles` |
| 4 | **Vispirms lapā** DETEKTĪVA ARHĪVS labo piezīmi „Punkts kartē”: teksts → `Pat viens punkts kartē var izskatīties dramatiski. Pārbaudīts 2026-12-21 aizstāvēšanai.` Saglabā, pārlādē lapu, pārliecinies. **Tad jaunā sarunā** — tas pats jautājums kā 1. rindā. | jaunais teksts | `get_inspector_notes` |
| 5 | `Izmanto Nakts maiņa datus: kāda ir noziedzības statistika Tallinas pilsētā?` | Claude pasaka, ka tas nav atrasts (Tallinas datubāzē nav) | `get_territory_stats` → „Nekas nav atrasts: teritorija 'Tallina' nav datubāzē …” |

Piezīmes:
- 1. un 4. rindai jautā pēc **virsraksta**, nevis „jaunākā piezīme”: visām 100 sākotnējām piezīmēm ir viens `created_at`, un „jaunākā” mainās starp vaicājumiem.
- Ja Claude 1./4. rindā izsauc rīku bez kategorijas (5 nejaušas piezīmes) un neatrod, papildini: `… izsauc get_inspector_notes ar category "Ģeogrāfija" un limit 20`.
- 4. rinda pēc teksta pārbaudes ir jāatstāj (vai jāatjauno sākotnējais teksts pēc aizstāvēšanas) — tā ir produkcijas DB.
- Teksts 4. rindai: 10–1000 simboli, citādi API atgriezīs 422 — to var izmantot O3 demonstrācijai.
- 5. rindā ekrānuzņēmumā izvērs rīka izsaukumu, lai redzams rīka paša teksts „Nekas nav atrasts …”.
- 3. rindā rīks atgriež 3 pantus (meklē arī skaidrojumā, kur minēts 175); pareizā rinda ir `175.0` „Zādzība”, 3368.

## 2. GitHub (V2, O6, O7, V9)

Stāvoklis 2026-12-20:

- [x] Repozitorijs `dottymonk/nakts-maina` ir **publisks** → lektors nav jāuzaicina.
- [x] `origin/main` ir **11 commit** (≥ 8).
- [ ] O6 „saprotami nosaukumi”: 7 no 11 ir GitHub tīmekļa noklusējumi („Add files via upload”, „Update index.html”, „Delete README.md”). Vēsturi nepārrakstīt; nākamos commit (docs, MCP labojums, ekrānuzņēmumi) nosaukt skaidri, piem. `Add technical description and user guide`, `Make MCP tool descriptions say when to use them`, `Add MCP test screenshots`.
- [ ] Lokālie zari (`main`, `overview-demographics`, `contextual-notes`) **atpaliek** no `origin/main`; `contextual-notes` saturs sakrīt ar `origin/main`, izņemot `!START_DEMO.bat`, `make_sql.py` un README. Jaunos failus commit uz zara no `origin/main`, nevis `contextual-notes`.
- [x] README saskaņots ar `!START_DEMO.bat` (zars `mcp-tools-and-docs`).
- [x] README teikums par iepriekš sagatavotu `.env` arhīvā noņemts; tā vietā norāde izveidot `backend/.env` no `.env.example`. DB piekļuvi, ja vajag, sūtīt lektoram personīgi.
- [x] Git vēsturē nav paroļu / `postgres://` / JWT (pārbaudīts `git log --all -p`).
- [x] README ir MCP sadaļa ar rīku sarakstu.
- [ ] Pēc izvietošanas README pievienot MCP adresi (V3).
- [ ] **ZIP (V9):** pēc pēdējā push → GitHub → Code → Download ZIP → pārsaukt `Uzvards_Vards_noslegums.zip`. Atvērt un pārbaudīt: ir `docs/`, `uzvednes.md`, `docs/ekranuznemumi/1–5.png`; **nav** `.env`.
- [ ] Pēc push pārbaudīt, ka Render `nakts-maina-api` un `nakts-maina` joprojām atbild (auto-deploy no `main`).

## 3. T3 (V10) — ko ierakstīt

| Nr. | Vērtība |
|---|---|
| V1 | https://nakts-maina.onrender.com |
| V2 | https://github.com/dottymonk/nakts-maina |
| V3 | ⟨https://nakts-maina-mcp.onrender.com/mcp⟩ |
| V4 | `docs/ekranuznemumi/1.png … 5.png` |
| V5 | `docs/TEHNISKAIS_APRAKSTS.md` |
| V6 | `docs/LIETOTAJA_PAMACIBA.md` |
| V7 | `uzvednes.md` |
| V8 | ⟨prezentācijas fails⟩ |
| V9 | `Uzvards_Vards_noslegums.zip` |
