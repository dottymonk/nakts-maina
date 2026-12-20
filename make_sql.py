import re
import pandas as pd

XLSX_PATH = "Kriminālā_statistika_2025_MEGADATA.xlsx"
CHUNK_SIZE = 150  # сколько строк в одном SQL-файле

xls = pd.ExcelFile(XLSX_PATH)
chapter_sheets = [
    s for s in xls.sheet_names
    if "nodaļa" in s.lower() and s.strip() != "Nodaļas"
]

counts = {}
for sheet in chapter_sheets:
    df = pd.read_excel(XLSX_PATH, sheet_name=sheet, header=None)
    # Ищем строку с итогами (обычно "Kopā" в первых столбцах)
    total_row_idx = None
    for idx in range(min(15, len(df))):
        row_text = " ".join(str(x) for x in df.iloc[idx, :5] if pd.notna(x)).lower()
        if "kopā" in row_text:
            total_row_idx = idx
            break
    if total_row_idx is None:
        continue

    headers = df.iloc[1]
    totals = df.iloc[total_row_idx]

    for h, t in zip(headers, totals):
        if pd.isna(h):
            continue
        m = re.match(r"^\s*([0-9]+[¹²³⁴⁵⁶⁷⁸⁹⁰]*)\.p\.\s*[—–-]", str(h))
        if not m:
            continue
        art = m.group(1).strip()
        try:
            val = int(float(t))
        except Exception:
            val = 0
        counts[art] = counts.get(art, 0) + val

rows = [f"('{art}', {val})" for art, val in sorted(counts.items())]
if not rows:
    raise RuntimeError("Не удалось распарсить статьи — проверь номера строк заголовка и 'Kopā'.")

for i in range(0, len(rows), CHUNK_SIZE):
    part = rows[i:i + CHUNK_SIZE]
    sql = (
        "UPDATE public.law_articles AS la\n"
        "SET crimes_2025_count = v.cnt\n"
        "FROM (VALUES\n  " + ",\n  ".join(part) + "\n"
        ") AS v(article_number, cnt)\n"
        "WHERE la.article_number = v.article_number;\n"
    )
    fname = f"update_crimes_part_{i // CHUNK_SIZE + 1}.sql"
    with open(fname, "w", encoding="utf-8") as f:
        f.write(sql)
    print(f"Saved {fname} ({len(part)} rows)")