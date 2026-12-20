import os
from pathlib import Path
from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row

# Load backend/.env
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(env_path)

DATABASE_URL = os.getenv("DATABASE_URL")


def get_connection():
  if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is not in backend/.env")
  return psycopg.connect(DATABASE_URL, row_factory=dict_row)