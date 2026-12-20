# Nakts maiņa — Kriminālā statistika 2025

Interactive website and detective archive based on *Kriminālā statistika 2025* and *Krimināllikums* data.

## Project Structure

- **`frontend/`** — web interface (map, statistics, quiz, law archive, and detective notes).
- **`backend/`** — FastAPI server (API on port `8000`, handling notes and database integration).
- **`data/`** — source data files.
- **`tools/`** — helper scripts (data export and preparation).
- **`mcp_server/`** — MCP server module.
- **`make_sql.py`** — SQL generation script.
- **`requirements.txt`** — Python dependencies.
- **`.env.example`** — example environment variables file.

## Requirements

- **Python 3.10+** installed (on Windows, make sure to check *Add Python to PATH* during installation).
- Internet access (required to connect to Supabase).

```bash
python -m venv .venv