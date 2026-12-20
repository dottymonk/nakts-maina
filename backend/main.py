import os
from typing import Optional
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from backend.database import get_connection
from backend.models import InspectorNoteCreate, InspectorNoteUpdate

app = FastAPI(title="Nakts maiņa API", version="1.0.0")

# CORS: only the frontend origin(s) may call the API from a browser.
# Set ALLOWED_ORIGINS (comma-separated, no trailing slash) in the environment or
# backend/.env, e.g. ALLOWED_ORIGINS=https://nakts-maina.netlify.app
# Without it, only the local dev server (python -m http.server 5500) is allowed.
DEV_ORIGINS = ["http://localhost:5500", "http://127.0.0.1:5500"]
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
] or DEV_ORIGINS

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,  # the frontend sends no cookies or auth headers
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "Accept"],
)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/territories")
def list_territories():
    with get_connection() as conn:
        rows = conn.execute(
            "select * from public.territories order by crimes_total desc"
        ).fetchall()
    return rows


@app.get("/articles")
def list_articles(
    q: Optional[str] = Query(default=None, description="Поиск по номеру или названию"),
    limit: int = Query(default=50, ge=1, le=500),
):
    with get_connection() as conn:
        if q:
            like = f"%{q.strip()}%"
            rows = conn.execute(
                """
                select * from public.law_articles
                where article_number ilike %s
                   or official_title_lv ilike %s
                   or coalesce(plain_explanation, '') ilike %s
                order by crimes_2025_count desc, article_number asc
                limit %s
                """,
                (like, like, like, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                select * from public.law_articles
                order by crimes_2025_count desc, article_number asc
                limit %s
                """,
                (limit,),
            ).fetchall()
    return rows


@app.get("/articles/{article_id}")
def get_article(article_id: int):
    with get_connection() as conn:
        row = conn.execute(
            "select * from public.law_articles where id = %s",
            (article_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Pants nav atrasts")
    return row


@app.get("/quiz")
def list_quiz(
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
):
    with get_connection() as conn:
        if category:
            rows = conn.execute(
                """
                select * from public.quiz_questions
                where category = %s
                order by random()
                limit %s
                """,
                (category, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                select * from public.quiz_questions
                order by random()
                limit %s
                """,
                (limit,),
            ).fetchall()
    return rows


@app.get("/notes")
def list_notes(
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
):
    with get_connection() as conn:
        if category:
            rows = conn.execute(
                """
                select * from public.inspector_notes
                where category = %s
                order by created_at desc
                limit %s
                """,
                (category, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                select * from public.inspector_notes
                order by created_at desc
                limit %s
                """,
                (limit,),
            ).fetchall()
    return rows


@app.post("/notes", status_code=201)
def create_note(note: InspectorNoteCreate):
    with get_connection() as conn:
        row = conn.execute(
            """
            insert into public.inspector_notes
                (title, comment_text, category, territory_id, article_id)
            values (%s, %s, %s, %s, %s)
            returning *
            """,
            (
                note.title.strip(),
                note.comment_text.strip(),
                note.category,
                note.territory_id,
                note.article_id,
            ),
        ).fetchone()
        conn.commit()
    return row


@app.patch("/notes/{note_id}")
def update_note(note_id: int, note: InspectorNoteUpdate):
    fields = note.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=422, detail="Nav norādīti lauki atjaunināšanai")

    # Trimming, length checks and "no null for title/comment_text/category" are
    # enforced by InspectorNoteUpdate (422 before we get here). Column names come
    # from the model's fixed field list, never from raw user input.
    set_clauses = [f"{col} = %s" for col in fields]
    params = list(fields.values()) + [note_id]

    with get_connection() as conn:
        row = conn.execute(
            f"""
            update public.inspector_notes
            set {", ".join(set_clauses)}
            where id = %s
            returning *
            """,
            params,
        ).fetchone()
        conn.commit()

    if not row:
        raise HTTPException(status_code=404, detail="Piezīme nav atrasta")
    return row