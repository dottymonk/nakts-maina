# Uzvedņu žurnāls — Nakts maiņa

> Melnraksts. Rezultāti un kļūdas ņemti no Git vēstures un 2026-12-20 audita.
> Vietās ⟨UZVEDNE⟩ ieliec savas **īstās** uzvednes no Claude sarunu vēstures (nevis pārstāstu).
> MI rīks: Claude Code (modelis Claude Opus 5.5).

## 1. posms — Pieteikums (T1, repozitorijs)

- **Uzvedne:** ⟨UZVEDNE⟩
- **Rezultāts:** commit `d9d7552` „Initial project structure” — tukši faili `backend/`, `frontend/`, `data/`.
- **Mans lēmums:** sava tēma (10.), dati no *Kriminālā statistika 2025* un Krimināllikuma.

## 2. posms — Lapa un dati

- **Uzvedne (datubāze, imports):** ⟨UZVEDNE⟩
- **Uzvedne (frontend, karte, piezīmju labošana):** ⟨UZVEDNE⟩
- **Rezultāts:** commit `223c29f` — arhīva stila lapa, SVG karte no VARAM pašvaldību GeoJSON (`tools/simplify_geojson.py`), `PATCH /notes/{id}` ar 422 pārbaudēm, CORS caur `ALLOWED_ORIGINS`, pirmā `mcp_server/server.py` versija.
- **Uzvedne (kopsavilkums un demogrāfija):** ⟨UZVEDNE⟩
- **Rezultāts:** commit `d0259e7` — `tools/build_overview.py` lasa xlsx un pārrēķina rādītājus (formulu šūnām xlsx failā nav saglabātu vērtību), sadaļa „Kopsavilkums un demogrāfija (2025)”.
- **Uzvedne (konteksta piezīmes kartē un viktorīnā):** ⟨UZVEDNE⟩
- **Rezultāts:** commit `bcab4f1`.

## 3. posms — Publicēšana

- **Uzvedne:** ⟨UZVEDNE⟩
- **Rezultāts:** Render servisi `nakts-maina` (lapa) un `nakts-maina-api` (FastAPI); `api-base` iestatīts uz `https://nakts-maina-api.onrender.com`; `ALLOWED_ORIGINS` Render vidē.

## 4. posms — MCP serveris

- **Uzvedne (rīki):** ⟨UZVEDNE⟩
- **Uzvedne (audits, 2026-12-20, saīsināti):** „Pārbaudi `mcp_server/` un repozitoriju: failus un atkarības, transportu (stdio / SSE / Streamable HTTP), vai serveri var pievienot Claude kā attālinātu savienotāju, rīku sarakstu; ja vajag atsevišķu Render servisu — soļus, nesabojājot `nakts-maina-api` un `nakts-maina`. Uzraksti `docs/TEHNISKAIS_APRAKSTS.md`, `docs/LIETOTAJA_PAMACIBA.md`, `uzvednes.md` un pārbaudes sarakstu. Kodu un DB shēmu nemaini, `git push` bez manas atļaujas nedari.”
- **Rezultāts:** atrasts, ka serveris ir tikai `stdio`, `mcp` versija nav fiksēta, rīki neatbilst O4; sagatavota Render palaišanas komanda bez koda izmaiņām (pārbaudīta lokāli).

## 5. posms — Apraksti

- **Uzvedne:** (tā pati audita uzvedne) + ⟨UZVEDNE, ja labo/tulko tekstus⟩
- **Rezultāts:** šis fails, tehniskais apraksts, lietotāja pamācība.

## 6. posms — Noslēgums

- **Uzvedne (prezentācija):** ⟨UZVEDNE⟩
- **Uzvedne (ZIP, T3):** ⟨UZVEDNE⟩

---

## MI kļūdas

> Prasībām pietiek ar 3. Atstāj tās, kuras pats vari izskaidrot aizstāvēšanā.

### 1. MCP bibliotēkas versija nebija fiksēta — serveris nestartē

- **Kas bija nepareizi:** MI uzrakstīja `from mcp.server.fastmcp import FastMCP`, bet `mcp` nepievienoja `requirements.txt` un nenorādīja versiju. 2026. gada decembrī `pip install mcp` instalē 2.4.0, kur `FastMCP` ir pārsaukts par `MCPServer`.
- **Kā pamanīju:** audita laikā tīrā vidē palaižot `python -m mcp_server.server`: `ModuleNotFoundError: No module named 'mcp.server.fastmcp'. This is mcp 2.x …`.
- **Kā izlaboju:** `requirements.txt` pievienots `mcp>=1.30.0,<2.0.0`. Pārbaude: tīrā vidē `pip install -r requirements.txt` instalē 1.30.0, un visi 4 rīki atbild gan caur stdio, gan Streamable HTTP.

### 2. MI pieņēma, ka hostu un portu var iestatīt ar vides mainīgajiem

- **Kas bija nepareizi:** pirmā Render palaišanas ideja bija `FASTMCP_HOST=0.0.0.0 FASTMCP_PORT=$PORT`. `mcp` 1.30 tos ignorē, jo `FastMCP(...)` saņem `host='127.0.0.1'`, `port=8000` kā konstruktora noklusējumus.
- **Kā pamanīju:** serveris žurnālā rakstīja `Uvicorn running on http://127.0.0.1:8000` — nevis norādītais ports, turklāt tas pats ports, kurā lokāli strādā API. Klients saņēma `ConnectError`.
- **Kā izlaboju:** palaišanas komandā iestata `mcp.settings.host` un `mcp.settings.port = int(os.environ['PORT'])` pirms `mcp.run(...)`. Pārbaudīju, ka ports ir aizņemts tikai uz brīdi un pēc tam atbrīvots.

### 3. Attālinātais serveris noraidīja Render domēnu (421)

- **Kas bija nepareizi:** arī ar pareizu hostu/portu serveris atbildēja `421 Misdirected Request`. Tā kā `FastMCP` tika izveidots ar `127.0.0.1`, bibliotēka automātiski ieslēdza DNS rebinding aizsardzību un atļāva tikai `localhost` `Host` galvenes.
- **Kā pamanīju:** lokāls tests ar galveni `Host: nakts-maina-mcp.onrender.com` (tā, kā būs Render) — žurnālā `Invalid Host header`.
- **Kā izlaboju:** palaišanas komandā `transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False)`. Atkārtots tests ar to pašu galveni un `Origin: https://claude.ai`: `list_tools` un `call_tool` strādā.

### 4. MCP rīku apraksti neatbilst prasībai O4

- **Kas bija nepareizi:** rīku apraksti ir krievu valodā un pasaka tikai, *ko* rīks dara, nevis *kad* to lietot. Ja nekas nav atrasts, rīks atgriež `[]` bez paskaidrojuma, bet O4 prasa, lai rīks to pasaka.
- **Kā pamanīju:** salīdzinot `list_tools` atbildi ar `Nosleguma_darba_prasibas.pdf` (O4) un izsaucot `get_territory_stats("Tallina")` → `content: []`.
- **Kā izlaboju:** `mcp_server/server.py` — apraksti latviski ar „Lieto, kad …” un „Nelieto … — tam ir …”; servera `instructions`; tukšam rezultātam rīks atgriež „Nekas nav atrasts: …” ar iemeslu, bet nepareizas kategorijas gadījumā arī pareizo kategoriju sarakstu no DB. SQL vaicājumi un atgrieztās kolonnas nav mainīti. Pārbaudīts ar 10 izsaukumiem (atrasts / neatrasts / tukšs teksts / nepareiza kategorija).

### 5. „Jaunākā piezīme” nav noteikta

- **Kas bija nepareizi:** MI sākumā plānoja T2 1. rindu kā „jaunākā piezīme kategorijā Ģeogrāfija”. Visām 100 importētajām piezīmēm ir viens un tas pats `created_at`, tāpēc `order by created_at desc` secība nav noteikta.
- **Kā pamanīju:** divi vienādi vaicājumi pēc kārtas atgrieza dažādas „jaunākās” piezīmes (id 1, pēc tam id 2); `count(distinct created_at) = 1`.
- **Kā izlaboju:** T2 1./4. rinda jautā par konkrētu piezīmi pēc virsraksta („Punkts kartē”), un 4. rindā to labo lapā.

### 6. Testi atstāja liekus ierakstus produkcijas datubāzē

- **Kas bija nepareizi:** pārbaudot lapu ar headless Edge, MI atkārtoti izmantoja to pašu pārlūka profilu. Edge atjaunoja iepriekšējo cilni un vēlreiz izpildīja testa lapu, kas izveidoja papildu piezīmi (id 105) Supabase.
- **Kā pamanīju:** Rīgas dosjē parādījās divas testa piezīmes, kaut gan tika veidota viena.
- **Kā izlaboju:** katram testa palaidienam jauns pārlūka profils; testa piezīmes 103–105 izdzēstas (2026-12-20 tabulā ir 100 ieraksti).
