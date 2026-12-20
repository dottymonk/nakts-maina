# Nakts maiņa — Kriminālā statistika 2025

Interactive website and detective archive based on *Kriminālā statistika 2025* and *Krimināllikums* data.

## Live Demo

- **Website:** https://nakts-maina.onrender.com
- **API Docs (Swagger):** https://nakts-maina-api.onrender.com/docs

*(Note: The free Render backend spins down after inactivity, so the first request may take 30–60 seconds to wake up.)*

## Project Structure

- **`frontend/`** — web interface (regional crime map, summary & demographics, quiz, Criminal Law archive, and detective archive with categorized notes).
- **`backend/`** — FastAPI server (REST API on port `8000`, handling Supabase PostgreSQL integration and notes).
- **`tools/`** — helper scripts (data export and preparation).
- **`mcp_server/`** — MCP server module.
- **`make_sql.py`** — SQL generation script.
- **`start.bat`** — one-click local launcher for Windows.
- **`requirements.txt`** — Python dependencies.
- **`.env.example`** — example environment variables file.

## Requirements (for Local Run)

- **Python 3.10+** installed (on Windows, make sure to check *Add Python to PATH* during installation).
- Internet access (required to connect to Supabase).

## Quick Start (Windows)

1. Simply double-click **`start.bat`**.
   - The script automatically creates a `.venv` virtual environment, installs dependencies from `requirements.txt`, starts the backend (`http://localhost:8000`) and frontend (`http://localhost:5500`), and opens the website in your browser.
2. Keep both console windows open while using the site.
3. To stop the app, simply close both console windows.

*(If you are running this from the submission archive, `.env` is already pre-configured with access to the database.)*

## Manual Setup & Run (Windows / macOS / Linux)

1. Make sure `.env` is present in the root folder (otherwise copy `.env.example` to `.env` and fill in your Supabase credentials and `ALLOWED_ORIGINS`).
2. Create a virtual environment and install dependencies:

```bash
python -m venv .venv
