# Nakts maiņa — tehniskais apraksts

> Melnraksts. Pārbaudīts lokāli 2026-12-20 (Python 3.13, `mcp` 1.30.0).
> Vietas ar `⟨…⟩` jāaizpilda pēc MCP servera izvietošanas Render.

## 1. Pārskats

Tīmekļa lietotne par *Kriminālā statistika 2025* un *Krimināllikuma* datiem. Viena datubāze (Supabase PostgreSQL) apkalpo divus lasītājus:

- **cilvēks** — lapa `https://nakts-maina.onrender.com` (karte, kopsavilkums, viktorīna, Krimināllikuma arhīvs, detektīva piezīmes);
- **Claude** — MCP serveris `mcp_server/server.py`, kas tos pašus datus **tikai lasa**.

| Daļa | Tehnoloģija | Kur darbojas |
|---|---|---|
| Frontend | HTML + CSS + vanilla JS, bez būvēšanas soļa | Render: `nakts-maina` → https://nakts-maina.onrender.com |
| Backend (REST API) | FastAPI + psycopg 3 | Render: `nakts-maina-api` → https://nakts-maina-api.onrender.com (`/docs` — Swagger) |
| Datubāze | Supabase PostgreSQL, shēma `public` | Supabase mākonis |
| MCP serveris | Python `mcp` SDK 1.x (`FastMCP`) | lokāli (`stdio`) un ⟨Render: `nakts-maina-mcp`⟩ (Streamable HTTP) |

## 2. Uzbūves shēma

```mermaid
flowchart LR
    U[Lietotājs<br/>pārlūkā] -->|HTTPS| FE[Frontend<br/>nakts-maina.onrender.com]
    FE -->|fetch JSON<br/>GET / POST / PATCH| API[FastAPI<br/>nakts-maina-api.onrender.com]
    API -->|psycopg, DATABASE_URL| DB[(Supabase<br/>PostgreSQL)]
    C[Claude] -->|MCP: Streamable HTTP<br/>vai stdio lokāli| MCP[MCP serveris<br/>mcp_server/server.py]
    MCP -->|psycopg, tikai SELECT| DB
    FE -.->|statiski faili| GJ[assets/*.geojson<br/>assets/overview-2025.json]
```

Teksta variants:

```
Lietotājs ──HTTPS──▶ Frontend (statiska lapa) ──REST──▶ FastAPI ──┐
                                                                  ├──▶ Supabase PostgreSQL
Claude ──MCP (HTTP /mcp vai stdio)──▶ MCP serveris (tikai SELECT) ┘
```

API un MCP serveris izmanto **vienu un to pašu** savienojuma funkciju `backend/database.py → get_connection()`, tāpēc lapa un Claude vienmēr redz vienādus datus.

## 3. Repozitorija faili

| Ceļš | Saturs |
|---|---|
| `backend/main.py` | FastAPI maršruti, CORS (`ALLOWED_ORIGINS`) |
| `backend/models.py` | Pydantic modeļi un ievades pārbaude piezīmēm |
| `backend/database.py` | ielādē `backend/.env`, atver psycopg savienojumu (`dict_row`) |
| `backend/mcp_server.py` | tukšs fails no sākotnējās struktūras (netiek lietots) |
| `mcp_server/server.py` | MCP serveris, 4 lasīšanas rīki |
| `frontend/` | `index.html`, `app.js`, `style.css`, `assets/` (pašvaldību GeoJSON, 2025. gada kopsavilkums) |
| `tools/simplify_geojson.py` | vienkāršo oficiālo pašvaldību GeoJSON (VARAM / data.gov.lv, CC0) |
| `tools/build_overview.py` | no xlsx izveido `frontend/assets/overview-2025.json` |
| `make_sql.py` | ģenerē `UPDATE` SQL ar pantu skaitiem no xlsx (vienreizējs palīgrīks) |
| `!START_DEMO.bat` | lokālā palaišana Windows vidē |
| `requirements.txt` | atkarības (FastAPI, uvicorn, pydantic, psycopg, python-dotenv, `mcp` 1.x) |
| `.env.example` | vides mainīgo saraksts bez vērtībām |

## 4. Datubāzes tabulas

Dati nolasīti no `information_schema` 2026-12-20.

### `territories` — 43 ieraksti
Pašvaldības un pilsētas ar 2025. gada noziedzības rādītājiem.

| Kolonna | Tips | Piezīme |
|---|---|---|
| `id` | bigint, PK | |
| `code` | text, NOT NULL | piem. `riga`, `daugavpils`, `valmieras_novads` |
| `name_lv` | text, NOT NULL | piem. `Rīga` |
| `population` | integer | `NULL` ierakstam `arvalstis_vai_nav_zinams` |
| `crimes_total` | integer, NOT NULL | reģistrētie noziedzīgie nodarījumi 2025 |
| `crimes_per_1000` | numeric | uz 1000 iedzīvotājiem |
| `severe_count`, `very_severe_count` | integer, NOT NULL | smagi / sevišķi smagi |

### `law_articles` — 494 ieraksti
Krimināllikuma panti.

| Kolonna | Tips | Piezīme |
|---|---|---|
| `id` | bigint, PK | |
| `article_number` | text, NOT NULL | glabājas ar `.0`, piem. `175.0` |
| `chapter_label`, `category_name` | text | nodaļa un grupa |
| `official_title_lv` | text, NOT NULL | oficiālais nosaukums |
| `plain_explanation` | text | skaidrojums vienkāršā valodā |
| `crimes_2025_count` | integer, NOT NULL | reģistrēto nodarījumu skaits 2025 |

### `quiz_questions` — 50 ieraksti
Viktorīna „Patiesība vai blēņas?”.

| Kolonna | Tips | Piezīme |
|---|---|---|
| `id` | bigint, PK | |
| `category` | text, NOT NULL | `Cietušie`, `Kuriozi un ziņas`, `Likums`, `Šokējoši fakti`, `Vēsture` |
| `statement`, `explanation` | text, NOT NULL | apgalvojums un skaidrojums |
| `is_true` | boolean, NOT NULL | pareizā atbilde |
| `source_ref` | text | avots |
| `territory_id` | bigint, **FK → `territories.id`** | |
| `article_id` | bigint | loģiska saite uz `law_articles.id` (bez FK ierobežojuma) |

### `inspector_notes` — 100 ieraksti (10 kategorijās pa 10)
Detektīva piezīmes. **Vienīgā tabula, ko lapa var mainīt** (pievienot un labot).

| Kolonna | Tips | Piezīme |
|---|---|---|
| `id` | bigint, PK | |
| `title` | text, NOT NULL | 3–120 simboli (pārbauda API) |
| `comment_text` | text, NOT NULL | 10–1000 simboli (pārbauda API) |
| `category` | text, NOT NULL | viena no 10 kategorijām (sk. 6. punktu) |
| `territory_id` | bigint, **FK → `territories.id`** | var būt `NULL` |
| `article_id` | bigint | loģiska saite uz `law_articles.id` (bez FK) |
| `created_at` | timestamptz, NOT NULL | sākotnējiem 100 ierakstiem visiem viens laiks |

### Saites

```
territories 1 ──── * inspector_notes   (inspector_notes.territory_id, FK)
territories 1 ──── * quiz_questions    (quiz_questions.territory_id, FK)
law_articles 1 ··· * inspector_notes   (article_id, bez FK)
law_articles 1 ··· * quiz_questions    (article_id, bez FK)
```

## 5. REST API

| Metode | Ceļš | Ko dara |
|---|---|---|
| GET | `/health` | `{"status":"ok"}` |
| GET | `/territories` | visas teritorijas, pēc `crimes_total` dilstoši |
| GET | `/articles?q=&limit=` | pantu meklēšana pēc numura, nosaukuma, skaidrojuma (limit 1–500) |
| GET | `/articles/{id}` | viens pants; 404 „Pants nav atrasts” |
| GET | `/quiz?category=&limit=` | nejauši viktorīnas jautājumi (limit 1–100) |
| GET | `/notes?category=&limit=` | piezīmes (limit 1–200) |
| POST | `/notes` | jauna piezīme → 201 |
| PATCH | `/notes/{id}` | daļēja labošana; 404 „Piezīme nav atrasta” |

CORS atļauj tikai `ALLOWED_ORIGINS` (bez tā — `http://localhost:5500` un `http://127.0.0.1:5500`), metodes GET/POST/PATCH, bez sīkdatnēm.

## 6. Datu pārbaude (O3)

`backend/models.py` noraida nederīgus datus ar **HTTP 422** pirms vaicājuma datubāzei:

- `title` — tukšas atstarpes tiek nogrieztas; mazāk par 3 vai vairāk par 120 simboliem → kļūda;
- `comment_text` — 10–1000 simboli;
- `category` — tikai: `Ģeogrāfija`, `Skaitļi un metodika`, `Noziedzīgu nodarījumu smagums`, `Likums`, `Viktorīna`, `Panākumi un progress`, `Kļūdas un padomi`, `Vēsture`, `Cietušie`, `Nakts maiņa`;
- `territory_id`, `article_id` — veseli skaitļi ≥ 1;
- PATCH: `null` laukiem `title` / `comment_text` / `category` → „Lauks nedrīkst būt null — izlaid to, ja nav jāmaina.”; tukšs ķermenis → „Nav norādīti lauki atjaunināšanai”.

## 7. MCP serveris

### Transports

- `mcp_server/server.py` beigās ir `mcp.run()` → noklusējuma transports ir **`stdio`**. Tādā veidā serveri var pievienot tikai lokāli (Claude Desktop konfigurācija vai Claude Code), **nevis** kā attālinātu savienotāju claude.ai.
- Tas pats objekts `mcp` bez koda izmaiņām var darboties arī ar **Streamable HTTP** (galapunkts `/mcp`), ja to palaiž ar komandu no 9.3. punkta. Šis režīms ir vajadzīgs prasībai V3 / O5 (publiska `https` adrese).
- SSE transports netiek izmantots.

### Atkarības

`requirements.txt` satur `mcp>=1.30.0,<2.0.0` (pārbaudīts ar 1.30.0). Augšējā robeža ir obligāta: `mcp` 2.x (2026. gada decembrī — 2.4.0) servera kodu nepalaiž — `ModuleNotFoundError: No module named 'mcp.server.fastmcp'` (2.x šī klase pārsaukta par `MCPServer`).

Pārējās atkarības arī no `requirements.txt` (`psycopg[binary]`, `python-dotenv`). Serveris importē `backend.database`, tāpēc tas jāpalaiž no repozitorija saknes (`python -m mcp_server.server`) vai ar `PYTHONPATH=<repozitorija sakne>`.

### Rīki

Servera nosaukums: `nakts-maina-readonly`. Visi rīki izpilda tikai `SELECT` ar parametrizētiem vaicājumiem (`%s`), meklēšana ir `ILIKE '%teksts%'`.

Katra rīka apraksts (latviski) pasaka, **kad** to lietot un kad lietot citu rīku. Serverim ir arī vispārīgas `instructions`: rīki tikai lasa, un teksta paziņojums nozīmē, ka nekas nav atrasts.

| Rīks | Kad Claude to lieto |
|---|---|
| `get_territory_stats` | jautājums par noziegumu skaitu, rādītāju uz 1000 vai smagiem nodarījumiem konkrētā pilsētā / novadā |
| `search_articles` | jautājums par KL pantu pēc numura vai nosaukuma un tā nodarījumu skaitu 2025 |
| `get_quiz_sample` | viktorīnas jautājumi vai apgalvojuma pārbaude |
| `get_inspector_notes` | detektīva piezīmes, piezīme ar konkrētu virsrakstu vai tēmā |

| Rīks | Parametri | Ko atgriež |
|---|---|---|
| `get_territory_stats` | `name_or_code: str` (obligāts) | līdz 10 teritorijām, kuru `name_lv` vai `code` satur tekstu, pēc `crimes_total` dilstoši: `id, code, name_lv, population, crimes_total, crimes_per_1000, severe_count, very_severe_count` |
| `search_articles` | `query: str` (obligāts), `limit: int = 10` (1–50) | KL panti, kur numurs, nosaukums vai skaidrojums satur tekstu, pēc `crimes_2025_count` dilstoši: `id, article_number, chapter_label, category_name, official_title_lv, plain_explanation, crimes_2025_count` |
| `get_quiz_sample` | `category: str \| null`, `limit: int = 5` (1–20) | nejauši viktorīnas jautājumi (precīza kategorijas sakritība): `id, category, statement, is_true, explanation, source_ref` |
| `get_inspector_notes` | `category: str \| null`, `limit: int = 5` (1–20) | piezīmes pēc `created_at` dilstoši (precīza kategorijas sakritība): `id, category, title, comment_text, territory_id, article_id` |

Piemērs (pārbaudīts): `get_territory_stats("Rīga")` → `{"code": "riga", "population": 601157, "crimes_total": 16339, "crimes_per_1000": "27.18", ...}`.

**Ja nekas nav atrasts**, rīks atgriež tekstu, kas sākas ar `Nekas nav atrasts:` un paskaidro iemeslu (pārbaudīts):

| Izsaukums | Atbilde |
|---|---|
| `get_territory_stats("Tallina")` | `Nekas nav atrasts: teritorija 'Tallina' nav datubāzē. Datos ir tikai Latvijas pilsētas un novadi; mēģini nosaukumu ar garumzīmēm (piem. 'Rīga') vai kodu (piem. 'riga').` |
| `search_articles("kosmosa pirāti")` | `Nekas nav atrasts: Krimināllikumā nav panta, kura numurs, nosaukums vai skaidrojums satur 'kosmosa pirāti'.` |
| `get_quiz_sample(category="Sports")` | `Nekas nav atrasts: viktorīnā nav kategorijas 'Sports'. Pieejamās kategorijas: Cietušie, Kuriozi un ziņas, Likums, Šokējoši fakti, Vēsture.` |
| `get_inspector_notes(category="geografija")` | `Nekas nav atrasts: nav detektīva piezīmju kategorijā 'geografija'. Kategorijas ar piezīmēm: …` (saraksts no DB) |
| tukšs teksts (`"   "`) | `Nekas nav atrasts: norādi pilsētas vai novada nosaukumu vai kodu.` |

Kategoriju sarakstu paziņojumā nolasa no datubāzes (`select distinct category`), tāpēc tas sakrīt ar pašreizējiem datiem.

## 8. Lokālā palaišana

Prasības: Python 3.10+ (ar „Add Python to PATH”), internets, fails `backend/.env` ar `DATABASE_URL` (paraugs — `.env.example`).

### Lapa un API

1. Dubultklikšķis uz **`!START_DEMO.bat`** repozitorija saknē.
2. Skripts: izveido `.venv`, instalē `requirements.txt`, palaiž API `http://localhost:8000` un lapu `http://localhost:5500`, atver pārlūku.
3. Abi konsoles logi jātur atvērti; aizverot tos, lietotne apstājas.

Ar roku (no repozitorija saknes):

```
.venv\Scripts\python.exe -m uvicorn backend.main:app --port 8000
.venv\Scripts\python.exe -m http.server 5500 --directory frontend
```

Piezīme: `frontend/index.html` `<meta name="api-base">` norāda uz `https://nakts-maina-api.onrender.com`, tātad arī lokālā lapa izmanto publicēto API. Lokālajam API šo vērtību iestata tukšu.

### MCP serveris (stdio)

```
.venv\Scripts\python.exe -m mcp_server.server
```

`mcp` instalē `!START_DEMO.bat` kopā ar `requirements.txt`, bet tikai tad, kad `.venv` tiek izveidots. Vecākai `.venv` vienreiz: `.venv\Scripts\pip.exe install -r requirements.txt`.

Serveris gaida MCP ziņojumus standarta ievadē; to palaiž Claude, nevis cilvēks (sk. `docs/LIETOTAJA_PAMACIBA.md`).

## 9. Izvietošana Render

### 9.1. Esošie servisi (nemainīt)

| Serviss | Tips | Adrese |
|---|---|---|
| `nakts-maina-api` | Web Service (Python) | https://nakts-maina-api.onrender.com |
| `nakts-maina` | Static Site (`frontend/`) | https://nakts-maina.onrender.com |

Vides mainīgie API servisam: `DATABASE_URL`, `ALLOWED_ORIGINS=https://nakts-maina.onrender.com`. ⟨Precīzās Build/Start komandas pārrakstīt no Render paneļa.⟩

### 9.2. Kāpēc atsevišķs serviss

MCP serveris ir savs process ar savu portu. Pievienojot to kā **jaunu** Web Service no tā paša repozitorija, esošie divi servisi netiek aiztikti. Vienīgā ietekme uz `nakts-maina-api`: tā nākamā būvēšana no `requirements.txt` instalēs arī `mcp` (API to neimportē, palaišana nemainās).

### 9.3. Soļi

1. Render → **New → Web Service** → tas pats GitHub repozitorijs, zars `main`.
2. **Name:** `nakts-maina-mcp`. **Root Directory:** tukšs (repozitorija sakne). **Runtime:** Python 3. **Instance:** Free.
3. **Build Command:**
   ```
   pip install -r requirements.txt
   ```
4. **Start Command** (viena rinda, `server.py` nemaina):
   ```
   python -c "import os; from mcp_server.server import mcp; from mcp.server.transport_security import TransportSecuritySettings as T; mcp.settings.host='0.0.0.0'; mcp.settings.port=int(os.environ['PORT']); mcp.settings.transport_security=T(enable_dns_rebinding_protection=False); mcp.run(transport='streamable-http')"
   ```
   - `host`/`port` jāiestata kodā: `mcp` 1.30 ignorē `FASTMCP_HOST` / `FASTMCP_PORT` (pārbaudīts — serveris palikās uz `127.0.0.1:8000`).
   - DNS rebinding aizsardzība jāizslēdz, citādi Render domēna `Host` galvene saņem **421 Misdirected Request**. Šī aizsardzība sargā serverus lokālajā tīklā; publiskam serverim tā nav vajadzīga.
5. **Environment:** `DATABASE_URL` — tā pati vērtība kā `nakts-maina-api` (labāk ar Render *Environment Group*, lai vērtība ir vienuviet). `ALLOWED_ORIGINS` nav vajadzīgs.
6. **Health Check Path:** atstāt tukšu (`GET /mcp` bez MCP galvenēm atbild 406, tas ir normāli).
7. Pēc izvietošanas MCP adrese: `https://⟨nakts-maina-mcp⟩.onrender.com/mcp`.
8. Pārbaude: pievieno adresi Claude (sk. pamācību) un pajautā „Kādi rīki tev ir pieejami no Nakts maiņa?” — jāredz 4 rīki.

Lokāli pārbaudīts ar to pašu komandu (`PORT=8765`, svešs `Host`, `Origin: https://claude.ai`): `initialize`, `list_tools` un `call_tool` strādā.

## 10. Drošība

- Paroles un atslēgas glabājas tikai `backend/.env` (lokāli) un Render vides mainīgajos. `.env` un `backend/.env` ir `.gitignore`. Git vēsture pārbaudīta (2026-12-20): nav `postgres://` adrešu, JWT vai paroļu.
- MCP rīki izpilda tikai `SELECT`; visi lietotāja ievades dati nonāk vaicājumā kā parametri, nevis teksta salikšanā. `limit` vērtības ir ierobežotas (≤ 20 vai ≤ 50).
- API PATCH kolonnu nosaukumi nāk no fiksēta Pydantic modeļa lauku saraksta, nevis no lietotāja.
- CORS — tikai lapas domēns.
- Dati: publiska statistika (*Kriminālā statistika 2025*, Krimināllikums, VARAM pašvaldību robežas CC0) un izdomātas piezīmes / viktorīnas teksti.

## 11. Ierobežojumi un zināmās problēmas

| # | Ierobežojums | Sekas |
|---|---|---|
| 1 | Nav lietotāju kontu | jebkurš ar lapas adresi var pievienot un labot piezīmes |
| 2 | Render Free aizmieg pēc ~15 min | pirmais pieprasījums lapai, API vai MCP var ilgt ~1 min; Claude var ziņot par noildzi — atkārto |
| 3 | MCP serveris bez pieteikšanās | jebkurš ar adresi var lasīt (tikai lasīt) tos pašus publiskos datus, ko redz lapā |
| 4 | `search_articles` meklē arī skaidrojumā | `175` atgriež arī pantus, kuru skaidrojumā minēts 175 (piem. 180. pants) |
| 5 | `mcp` fiksēts uz 1.x | pāreja uz 2.x prasa koda izmaiņas (`FastMCP` → `MCPServer`) |
| 6 | Kategoriju filtrs ir precīza sakritība | `geografija` neatrod neko; rīks tad parāda pareizos kategoriju nosaukumus |
| 7 | `article_number` glabājas kā `175.0` | meklēšana `175` strādā (ILIKE), bet atbildē redzams `.0` |
| 8 | Visām 100 sākotnējām piezīmēm ir viens `created_at` | „jaunākā piezīme” starp tām nav noteikta, secība var mainīties |
| 9 | `get_quiz_sample` atgriež arī `is_true` | Claude redz pareizo atbildi |
| 10 | Katram pieprasījumam jauns DB savienojums | pietiek mazai slodzei |
| 11 | Supabase bezmaksas projekts tiek apturēts pēc ilgākas neaktivitātes | pirms aizstāvēšanas atver lapu |
| 12 | `!START_DEMO.bat` instalē atkarības tikai, veidojot `.venv` | pēc `requirements.txt` izmaiņām vecā `.venv` jāatjauno ar roku |
