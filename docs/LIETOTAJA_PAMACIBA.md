# Nakts maiņa — lietotāja pamācība: MCP servera pievienošana Claude

> Melnraksts. ⟨…⟩ jāaizpilda pēc MCP servera izvietošanas.

MCP serveris ļauj Claude atbildēt uz jautājumiem pēc tiem pašiem datiem, kas redzami lapā https://nakts-maina.onrender.com. Serveris datus **tikai lasa**: Claude nevar neko pievienot, mainīt vai dzēst.

**MCP servera adrese:** `https://⟨nakts-maina-mcp⟩.onrender.com/mcp`

Pieejamie rīki:

| Rīks | Kad Claude to izmanto |
|---|---|
| `get_territory_stats` | jautājums par noziedzību konkrētā pilsētā vai novadā (piem., „Daugavpils”, „Valmieras novads”) |
| `search_articles` | jautājums par Krimināllikuma pantu (numurs vai nosaukums, piem., „175”, „zādzība”) un tā gadījumu skaitu 2025 |
| `get_quiz_sample` | viktorīnas jautājumi „patiesība vai blēņas” |
| `get_inspector_notes` | detektīva piezīmes no lapas sadaļas „Detektīva arhīvs” |

---

## A. Pievienot kā pielāgotu savienotāju (claude.ai vai Claude Desktop)

Šis ir galvenais veids. Darbojas jebkurā datorā, nekas nav jāinstalē.

1. **Pamodini serveri.** Bezmaksas Render serveris aizmieg. Atver pārlūkā `https://⟨nakts-maina-mcp⟩.onrender.com/mcp` un pagaidi līdz minūtei. Ja redzi kļūdu `Not Acceptable` vai līdzīgu JSON tekstu — **serveris ir nomodā**, tas ir pareizi.
2. Atver https://claude.ai un pieslēdzies.
3. Atver **Settings → Connectors** (Iestatījumi → Savienotāji).
4. Nospied **Add custom connector**.
5. Aizpildi:
   - **Name:** `Nakts maiņa`
   - **Remote MCP server URL:** `https://⟨nakts-maina-mcp⟩.onrender.com/mcp` — ar `/mcp` beigās.
   - OAuth laukus atstāj tukšus (serverim nav pieteikšanās).
6. Nospied **Add**. Savienotāju sarakstā jāparādās „Nakts maiņa”.
7. Atver jaunu sarunu. Ievades lauka rīku izvēlnē (ikona ar slīdņiem / „Search and tools”) pārliecinies, ka **Nakts maiņa** ir ieslēgts.
8. Pārbaudi: uzraksti `Kādi rīki tev ir pieejami no Nakts maiņa?` — jāredz 4 rīki no tabulas augstāk.
9. Uzdod jautājumu, piem.: `Cik noziegumu 2025. gadā reģistrēti Daugavpilī?` Atbildē Claude parāda izsaukto rīku (`get_territory_stats`); to var izvērst, lai redzētu pieprasījumu un atbildi. Pareizā atbilde: 2324 nodarījumi, 29,56 uz 1000 iedzīvotājiem.
10. Pirmo reizi Claude var prasīt atļauju izmantot rīku — izvēlies **Allow** (vai „Always allow”).

Bezmaksas kontā var pievienot **vienu** pielāgotu savienotāju. Ja tur jau ir cits, vispirms to noņem.

Claude Desktop lietotnē savienotāji, kas pievienoti claude.ai, parādās automātiski (tas pats konts).

## B. Lokāli bez interneta servera (Claude Desktop, stdio)

Izstrādei vai, ja Render serveris nav pieejams. Vajadzīgs repozitorijs savā datorā un `backend/.env` ar `DATABASE_URL`.

1. Repozitorija saknē vienreiz palaid `!START_DEMO.bat` (tas izveido `.venv`). Logus var aizvērt.
2. Ja `.venv` izveidota pirms `mcp` pievienošanas `requirements.txt`, atjauno atkarības (instalēs `mcp` 1.x):
   ```
   .venv\Scripts\pip.exe install -r requirements.txt
   ```
3. Pārbaudi, ka serveris startē (no repozitorija saknes):
   ```
   .venv\Scripts\python.exe -m mcp_server.server
   ```
   Ja nav kļūdas un kursors gaida — viss kārtībā. Aizver ar `Ctrl+C`.
4. Claude Desktop: **Settings → Developer → Edit Config**. Atvērsies `%APPDATA%\Claude\claude_desktop_config.json`.
5. Ieraksti (aizstāj ceļu ar savu; Windows ceļos `\` jāraksta divreiz):
   ```json
   {
     "mcpServers": {
       "nakts-maina": {
         "command": "C:\\ceļš\\uz\\nakts-maina\\.venv\\Scripts\\python.exe",
         "args": ["-m", "mcp_server.server"],
         "env": { "PYTHONPATH": "C:\\ceļš\\uz\\nakts-maina" }
       }
     }
   }
   ```
   `PYTHONPATH` ir obligāts: serveris importē `backend.database`, un Claude Desktop to palaiž no citas mapes.
6. Pilnībā aizver Claude Desktop (arī no paziņojumu joslas ikonas) un atver no jauna.
7. Rīku izvēlnē jāparādās „nakts-maina” ar 4 rīkiem.

## C. Claude Code (komandrinda)

Attālinātais serveris:
```
claude mcp add --transport http nakts-maina https://⟨nakts-maina-mcp⟩.onrender.com/mcp
```
Lokālais serveris (no repozitorija saknes):
```
claude mcp add nakts-maina -e PYTHONPATH=%CD% -- %CD%\.venv\Scripts\python.exe -m mcp_server.server
```
Pārbaude: `claude mcp list` vai sarunā `/mcp`.

---

## Kļūdas un ko darīt

| Ko redzi | Iemesls | Ko darīt |
|---|---|---|
| Claude: „couldn't connect”, „timeout” pirmajā mēģinājumā | Render serveris guļ | Atver `…/mcp` pārlūkā, pagaidi ~1 min, atkārto jautājumu |
| Savienotājs pievienots, bet rīki neparādās | adrese bez `/mcp` vai ar kļūdu | Pārbaudi URL: `https://…onrender.com/mcp`. Noņem un pievieno savienotāju no jauna |
| Pārlūkā `…/mcp` rāda `Not Acceptable` / 406 | tā ir normāla atbilde parastam pārlūka pieprasījumam | Nekas nav jādara, serveris darbojas |
| `421 Misdirected Request` / `Invalid Host header` | serveris palaists bez `enable_dns_rebinding_protection=False` | Render Start Command jāatbilst `TEHNISKAIS_APRAKSTS.md` 9.3. punktam |
| Render žurnālā `ModuleNotFoundError: No module named 'mcp.server.fastmcp'` | instalēta `mcp` 2.x | Pārbaudi, ka `requirements.txt` ir `mcp>=1.30.0,<2.0.0` un Render būvē no jaunākā commit; lokāli `.venv\Scripts\pip.exe install -r requirements.txt` |
| `ModuleNotFoundError: No module named 'mcp'` | `mcp` nav instalēts šajā vidē | `.venv\Scripts\pip.exe install -r requirements.txt` |
| `ModuleNotFoundError: No module named 'backend'` | serveris palaists no `mcp_server` mapes vai bez `PYTHONPATH` | Palaid no repozitorija saknes ar `-m mcp_server.server` vai iestati `PYTHONPATH` |
| `RuntimeError: DATABASE_URL is not in backend/.env` | nav `backend/.env` vai Render vides mainīgā | Lokāli: nokopē `.env.example` uz `backend/.env` un aizpildi; Render: pievieno `DATABASE_URL` servisam `nakts-maina-mcp` |
| `connection failed` / `could not translate host name` | nepareizs `DATABASE_URL` vai Supabase projekts apturēts | Pārbaudi, vai lapa rāda datus; Supabase panelī atjauno projektu (Restore) |
| Claude saka „Nekas nav atrasts”, bet lapā dati ir | kategorija uzrakstīta bez garumzīmēm vai citā formā | Rīka paziņojumā ir pareizo kategoriju saraksts — lieto precīzu nosaukumu: `Ģeogrāfija`, nevis `geografija`; teritorijām der arī kods (`riga`) |
| Claude atbild no galvas, rīku neizsauc | savienotājs sarunā izslēgts | Ieslēdz „Nakts maiņa” rīku izvēlnē; jautājumā piemini „izmanto Nakts maiņa datus” |
| Claude rāda vecus datus pēc labošanas lapā | lapā izmaiņa nav saglabāta | Pārlādē lapu un pārliecinies, ka piezīme saglabāta; tad jautā vēlreiz jaunā ziņā |
| Claude Desktop: serveris „failed” / sarkans | nepareizs ceļš konfigurācijā | Settings → Developer → apskati žurnālu; pārbaudi `command` ceļu un dubultos `\\` |
