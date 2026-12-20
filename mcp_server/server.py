from typing import Optional
from mcp.server.fastmcp import FastMCP
from backend.database import get_connection

mcp = FastMCP("nakts-maina-readonly")


@mcp.tool()
def get_territory_stats(name_or_code: str) -> list[dict]:
    """Возвращает статистику преступности 2025 по названию или коду территории Латвии."""
    like = f"%{name_or_code.strip()}%"
    with get_connection() as conn:
        rows = conn.execute(
            """
            select id, code, name_lv, population, crimes_total,
                   crimes_per_1000, severe_count, very_severe_count
            from public.territories
            where name_lv ilike %s or code ilike %s
            order by crimes_total desc
            limit 10
            """,
            (like, like),
        ).fetchall()
    return rows


@mcp.tool()
def search_articles(query: str, limit: int = 10) -> list[dict]:
    """Поиск статей Уголовного закона Латвии (Krimināllikums) по номеру или названию."""
    safe_limit = max(1, min(limit, 50))
    like = f"%{query.strip()}%"
    with get_connection() as conn:
        rows = conn.execute(
            """
            select id, article_number, chapter_label, category_name,
                   official_title_lv, plain_explanation, crimes_2025_count
            from public.law_articles
            where article_number ilike %s
               or official_title_lv ilike %s
               or coalesce(plain_explanation, '') ilike %s
            order by crimes_2025_count desc
            limit %s
            """,
            (like, like, like, safe_limit),
        ).fetchall()
    return rows


@mcp.tool()
def get_quiz_sample(category: Optional[str] = None, limit: int = 5) -> list[dict]:
    """Возвращает случайную выборку вопросов викторины Правда/Ложь."""
    safe_limit = max(1, min(limit, 20))
    with get_connection() as conn:
        if category:
            rows = conn.execute(
                """
                select id, category, statement, is_true, explanation, source_ref
                from public.quiz_questions
                where category = %s
                order by random()
                limit %s
                """,
                (category.strip(), safe_limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                select id, category, statement, is_true, explanation, source_ref
                from public.quiz_questions
                order by random()
                limit %s
                """,
                (safe_limit,),
            ).fetchall()
    return rows


@mcp.tool()
def get_inspector_notes(category: Optional[str] = None, limit: int = 5) -> list[dict]:
    """Возвращает комментарии следователя с фильтрацией по категории."""
    safe_limit = max(1, min(limit, 20))
    with get_connection() as conn:
        if category:
            rows = conn.execute(
                """
                select id, category, title, comment_text, territory_id, article_id
                from public.inspector_notes
                where category = %s
                order by created_at desc
                limit %s
                """,
                (category.strip(), safe_limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                select id, category, title, comment_text, territory_id, article_id
                from public.inspector_notes
                order by created_at desc
                limit %s
                """,
                (safe_limit,),
            ).fetchall()
    return rows


if __name__ == "__main__":
    mcp.run()