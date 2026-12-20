from typing import Optional
from mcp.server.fastmcp import FastMCP
from backend.database import get_connection

mcp = FastMCP(
    "nakts-maina-readonly",
    instructions=(
        "Nakts maiņa: Latvijas noziedzības statistika 2025, Krimināllikuma panti, "
        "viktorīnas jautājumi un detektīva piezīmes no lapas https://nakts-maina.onrender.com. "
        "Visi rīki datus tikai lasa. Ja rīks atgriež teksta paziņojumu, nevis ierakstus, "
        "tas nozīmē, ka datubāzē nekas netika atrasts — pasaki to lietotājam, neizdomā datus."
    ),
)


def _not_found(message: str) -> str:
    return f"Nekas nav atrasts: {message}"


def _known_categories(table: str) -> str:
    # `table` is one of two fixed names below, never user input.
    with get_connection() as conn:
        rows = conn.execute(
            f"select distinct category from public.{table} order by category"
        ).fetchall()
    return ", ".join(r["category"] for r in rows)


@mcp.tool()
def get_territory_stats(name_or_code: str) -> list[dict] | str:
    """Noziedzības statistika 2025. gadā konkrētā Latvijas pilsētā vai novadā.

    Lieto, kad jautā, cik noziegumu reģistrēts kādā pilsētā vai novadā, cik tas ir
    uz 1000 iedzīvotājiem vai cik ir smagu / sevišķi smagu nodarījumu
    (piem. "Daugavpils", "Valmieras novads", kods "riga").
    Meklē pēc nosaukuma vai koda daļas, atgriež līdz 10 teritorijām, lielākās vispirms.
    Nelieto Krimināllikuma pantiem — tiem ir search_articles.
    """
    text = name_or_code.strip()
    if not text:
        return _not_found("norādi pilsētas vai novada nosaukumu vai kodu.")
    like = f"%{text}%"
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
    if not rows:
        return _not_found(
            f"teritorija '{text}' nav datubāzē. Datos ir tikai Latvijas pilsētas un novadi; "
            "mēģini nosaukumu ar garumzīmēm (piem. 'Rīga') vai kodu (piem. 'riga')."
        )
    return rows


@mcp.tool()
def search_articles(query: str, limit: int = 10) -> list[dict] | str:
    """Krimināllikuma (KL) panti un reģistrēto nodarījumu skaits pēc tiem 2025. gadā.

    Lieto, kad jautā par konkrētu KL pantu pēc numura (piem. "175") vai par noziegumu
    veidu pēc nosaukuma vai skaidrojuma (piem. "zādzība", "krāpšana"), vai cik
    nodarījumu pēc panta reģistrēts 2025. gadā.
    Atgriež līdz `limit` pantiem (1–50, noklusējumā 10), biežākie vispirms.
    Panta numurs datos glabājas ar ".0" (piem. "175.0").
    Nelieto statistikai pa pilsētām — tai ir get_territory_stats.
    """
    text = query.strip()
    if not text:
        return _not_found("norādi panta numuru vai nosaukuma daļu.")
    safe_limit = max(1, min(limit, 50))
    like = f"%{text}%"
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
    if not rows:
        return _not_found(
            f"Krimināllikumā nav panta, kura numurs, nosaukums vai skaidrojums satur '{text}'."
        )
    return rows


@mcp.tool()
def get_quiz_sample(category: Optional[str] = None, limit: int = 5) -> list[dict] | str:
    """Nejauši viktorīnas „Patiesība vai blēņas?” jautājumi ar pareizo atbildi un skaidrojumu.

    Lieto, kad lietotājs grib viktorīnas jautājumus, pārbaudīt kādu apgalvojumu no
    viktorīnas vai uzzināt, kādi jautājumi ir kādā tēmā.
    `category` ir precīzs nosaukums: "Cietušie", "Kuriozi un ziņas", "Likums",
    "Šokējoši fakti", "Vēsture"; bez tā — no visām tēmām. `limit` 1–20, noklusējumā 5.
    Lauks `is_true` ir pareizā atbilde — neatklāj to, ja lietotājs grib minēt pats.
    """
    safe_limit = max(1, min(limit, 20))
    cat = category.strip() if category else ""
    with get_connection() as conn:
        if cat:
            rows = conn.execute(
                """
                select id, category, statement, is_true, explanation, source_ref
                from public.quiz_questions
                where category = %s
                order by random()
                limit %s
                """,
                (cat, safe_limit),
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
    if not rows:
        if cat:
            return _not_found(
                f"viktorīnā nav kategorijas '{cat}'. "
                f"Pieejamās kategorijas: {_known_categories('quiz_questions')}."
            )
        return _not_found("viktorīnā vēl nav neviena jautājuma.")
    return rows


@mcp.tool()
def get_inspector_notes(category: Optional[str] = None, limit: int = 5) -> list[dict] | str:
    """Detektīva piezīmes no lapas sadaļas „Detektīva arhīvs”.

    Lieto, kad jautā par detektīva / izmeklētāja piezīmēm vai komentāriem, par piezīmi
    ar konkrētu virsrakstu vai par piezīmēm kādā tēmā.
    `category` ir precīzs nosaukums, piem. "Ģeogrāfija", "Likums", "Vēsture",
    "Cietušie", "Nakts maiņa", "Viktorīna", "Skaitļi un metodika",
    "Noziedzīgu nodarījumu smagums", "Panākumi un progress", "Kļūdas un padomi".
    Jaunākās vispirms. `limit` 1–20, noklusējumā 5 — ja meklē konkrētu piezīmi
    kategorijā, norādi limit 20, jo kategorijā var būt vairāk par 5 piezīmēm.
    Piezīmes var pievienot un labot lapā, tāpēc atbilde atspoguļo pašreizējos datus.
    """
    safe_limit = max(1, min(limit, 20))
    cat = category.strip() if category else ""
    with get_connection() as conn:
        if cat:
            rows = conn.execute(
                """
                select id, category, title, comment_text, territory_id, article_id
                from public.inspector_notes
                where category = %s
                order by created_at desc
                limit %s
                """,
                (cat, safe_limit),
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
    if not rows:
        if cat:
            return _not_found(
                f"nav detektīva piezīmju kategorijā '{cat}'. "
                f"Kategorijas ar piezīmēm: {_known_categories('inspector_notes')}."
            )
        return _not_found("detektīva arhīvā vēl nav nevienas piezīmes.")
    return rows


if __name__ == "__main__":
    mcp.run()
