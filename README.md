# Nakts maiņa — Kriminālā statistika 2025

Interactive website and detective archive based on *Kriminālā statistika 2025* and *Krimināllikums* data.

## Live Demo

- **Website:** https://nakts-maina.onrender.com
- **API Docs (Swagger):** https://nakts-maina-api.onrender.com/docs

*(Note: The free Render backend spins down after inactivity, so the first request may take 30–60 seconds to wake up.)*

## Project Structure

- **`frontend/`** — web interface (regional crime map, summary & demographics, quiz, Criminal Law archive, and detective archive with categorized notes).
- **`backend/`** — FastAPI server (REST API on port `8000`, handling Supabase PostgreSQL integration and notes).
- **`mcp_server/`** — read-only MCP server for Claude over the same database.
- **`tools/`** — helper scripts (data export and preparation).
- **`docs/`** — technical description and user guide (in Latvian).
- **`make_sql.py`** — SQL generation script.
- **`!START_DEMO.bat`** — one-click local launcher for Windows.
- **`requirements.txt`** — Python dependencies.
- **`.env.example`** — example environment variables file.

## Requirements (for Local Run)

- **Python 3.10+** installed (on Windows, make sure to check *Add Python to PATH* during installation).
- Internet access (required to connect to Supabase).
- A **`backend/.env`** file with the database connection: copy `.env.example` to `backend/.env` and fill in `DATABASE_URL`. This file is not in the repository and must never be committed.

## Quick Start (Windows)

1. Simply double-click **`!START_DEMO.bat`**.
   - The script automatically creates a `.venv` virtual environment, installs dependencies from `requirements.txt`, starts the backend (`http://localhost:8000`) and frontend (`http://localhost:5500`), and opens the website in your browser.
   - Dependencies are installed only when `.venv` is created. If you already have an older `.venv`, update it once with `.venv\Scripts\pip.exe install -r requirements.txt`.
2. Keep both console windows open while using the site.
3. To stop the app, simply close both console windows.

## MCP Server

`mcp_server/server.py` gives Claude four read-only tools over the same data the website shows: `get_territory_stats`, `search_articles`, `get_quiz_sample`, `get_inspector_notes`.

Run it locally from the repository root (stdio transport):

```
.venv\Scripts\python.exe -m mcp_server.server
```

It requires `mcp` 1.x (pinned in `requirements.txt`; `mcp` 2.x is not compatible). How to connect it to Claude and deploy it on Render: [`docs/LIETOTAJA_PAMACIBA.md`](docs/LIETOTAJA_PAMACIBA.md) and [`docs/TEHNISKAIS_APRAKSTS.md`](docs/TEHNISKAIS_APRAKSTS.md).
