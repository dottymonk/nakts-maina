"""Build frontend/assets/overview-2025.json (national summary, multi-year
trend and victim demographics) from Kriminālā_statistika_2025_MEGADATA.xlsx.

Usage (from the repo root; standard library only, no openpyxl/pandas needed):
  python -I tools/build_overview.py \
      [Kriminālā_statistika_2025_MEGADATA.xlsx] [frontend/assets/overview-2025.json]

Sheets read:
  "Reģionālā statistika"           national totals, city/novads split, severity
  "Dinamika pa gadiem"             registered offences 1990–2025 by category
  "Cietušo demogrāfija"            victims 2016–2025 by gender and age group
  "Cietušo demogrāfija (vecuma %)" population by age group (CSP IRD041 estimate)

The workbook's formula cells (per-1000 rates, shares, % changes) have no cached
values, so every derived figure is computed here from the raw counts. Rows are
located by their labels, not by fixed row numbers, and the totals of different
sheets are cross-checked before anything is written.
"""
import datetime
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "Kriminālā_statistika_2025_MEGADATA.xlsx"
DST = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "frontend" / "assets" / "overview-2025.json"

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


# ---------------------------------------------------------------- xlsx reader
class Workbook:
    def __init__(self, path):
        self.zip = zipfile.ZipFile(path)
        names = self.zip.namelist()
        self.strings = []
        if "xl/sharedStrings.xml" in names:
            for si in ET.fromstring(self.zip.read("xl/sharedStrings.xml")).iter(M + "si"):
                self.strings.append("".join(t.text or "" for t in si.iter(M + "t")))
        rels = {r.get("Id"): r.get("Target")
                for r in ET.fromstring(self.zip.read("xl/_rels/workbook.xml.rels"))}
        wb = ET.fromstring(self.zip.read("xl/workbook.xml"))
        self.sheets = {}
        for s in wb.iter(M + "sheet"):
            target = rels[s.get(R + "id")].lstrip("/")
            self.sheets[s.get("name").strip()] = target if target.startswith("xl/") else "xl/" + target

    def rows(self, name):
        """Return {row_number: [cell values]} with None for empty / uncached cells."""
        out = {}
        for row in ET.fromstring(self.zip.read(self.sheets[name])).iter(M + "row"):
            cells = {}
            for c in row.iter(M + "c"):
                col = 0
                for ch in re.match(r"[A-Z]+", c.get("r")).group():
                    col = col * 26 + ord(ch) - 64
                t, v = c.get("t"), c.find(M + "v")
                if t == "s" and v is not None:
                    val = self.strings[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(M + "t"))
                elif v is not None and v.text is not None:
                    val = v.text
                else:
                    val = None
                cells[col - 1] = val.strip() if isinstance(val, str) else val
            if cells:
                out[int(row.get("r"))] = [cells.get(i) for i in range(max(cells) + 1)]
        return out


def num(v):
    if v is None or v == "":
        return None
    f = float(v)
    return int(f) if f.is_integer() else f


def cell(row, i):
    return row[i] if i < len(row) else None


def pct(part, whole, nd=1):
    return round(100.0 * part / whole, nd) if whole else None


def change(new, old, nd=1):
    return round(100.0 * (new - old) / old, nd) if old else None


def find_header(rows, first_cell):
    for r in sorted(rows):
        if (cell(rows[r], 0) or "").replace("\n", " ").startswith(first_cell):
            return r
    raise SystemExit("Header %r not found" % first_cell)


# Rows in "Dinamika pa gadiem" that are subsets of another row (they would be
# double-counted if listed beside their parent). The frontend hides them from
# the compact category table but keeps them in the JSON.
SUBCATEGORIES = {
    "Tīši smagi miesas bojājumi",                     # ⊂ Tīši miesas bojājumi KL 125.-130.p.
    "Zādzība",                                         # KL 175.p. ⊂ Zādzība ... KL 175.p. un 180.p.
    "Zādzība, krāpšana, piesavināšanās nelielā apmērā",  # KL 180.p. ⊂ the same
    "Automašīnu zādzības",                            # ⊂ thefts
    "Zādzības no mājokļiem",                          # ⊂ thefts
}


def kl_split(label):
    """'Laupīšana KL 176.p.' -> ('Laupīšana', 'KL 176.p.')"""
    m = re.search(r"\s+(KL\s.*)$", label)
    if not m:
        return label.strip(), None
    name = re.sub(r"\s+pēc$", "", label[: m.start()].strip())  # "CSN ar cietušajiem pēc KL 260.p."
    return name, m.group(1).strip()


wb = Workbook(SRC)

# ------------------------------------------------- 1) Reģionālā statistika
reg = wb.rows("Reģionālā statistika")
h = find_header(reg, "Kategorija")
SEV = ["very_severe", "severe", "less_severe", "criminal_violations", "by_group"]
groups = {"city": dict(population=0, crimes=0, count=0), "novads": dict(population=0, crimes=0, count=0),
          "unknown": dict(population=0, crimes=0, count=0)}
severity = dict.fromkeys(SEV, 0)
for r in sorted(k for k in reg if k > h):
    row = reg[r]
    kind = cell(row, 0)
    if kind in (None, "") or kind.upper() == "KOPĀ":
        continue
    key = {"Valstspilsēta": "city", "Novads": "novads"}.get(kind, "unknown")
    pop, crimes = num(cell(row, 2)) or 0, num(cell(row, 3)) or 0
    parts = [num(cell(row, 9 + i)) or 0 for i in range(5)]
    if sum(parts) != crimes:
        raise SystemExit("Severity parts do not add up for %r: %s != %s" % (cell(row, 1), sum(parts), crimes))
    g = groups[key]
    g["population"] += pop
    g["crimes"] += crimes
    g["count"] += 1
    for k, v in zip(SEV, parts):
        severity[k] += v

crimes_total = sum(g["crimes"] for g in groups.values())
population = groups["city"]["population"] + groups["novads"]["population"]
crimes_located = groups["city"]["crimes"] + groups["novads"]["crimes"]

# ---------------------------------------------------- 2) Dinamika pa gadiem
dyn = wb.rows("Dinamika pa gadiem")
h = find_header(dyn, "Noziedzīgo nodarījumu kategorija")
header = dyn[h]
year_cols = [(i, int(v)) for i, v in enumerate(header) if v and re.fullmatch(r"\d{4}", str(v))]
years = [y for _, y in year_cols]
categories = []
total_series = None
for r in sorted(k for k in dyn if k > h):
    row = dyn[r]
    label = cell(row, 0)
    if not label:
        continue
    series = [num(cell(row, i)) for i, _ in year_cols]
    if label == "Pavisam":
        total_series = series
        continue
    name, kl = kl_split(label)
    v = dict(zip(years, series))
    categories.append({
        "name": name, "kl": kl,
        "subcategory": name in SUBCATEGORIES,
        "y2024": v.get(2024), "y2025": v.get(2025),
        "change_vs_2024_pct": change(v[2025], v[2024]) if v.get(2025) is not None and v.get(2024) else None,
        "change_vs_2015_pct": change(v[2025], v[2015]) if v.get(2025) is not None and v.get(2015) else None,
    })
if total_series is None:
    raise SystemExit('"Pavisam" row not found in "Dinamika pa gadiem"')
tot = dict(zip(years, total_series))
if tot[2025] != crimes_total:
    raise SystemExit("Dinamika 2025 total %s != regional total %s" % (tot[2025], crimes_total))
peak_year = max(years, key=lambda y: tot[y] or 0)

# --------------------------------------------------- 3) Cietušo demogrāfija
vic = wb.rows("Cietušo demogrāfija")
h = find_header(vic, "Dzimums")
vh = vic[h]
v_cols = [(i, int(re.search(r"(\d{4})", str(t)).group(1))) for i, t in enumerate(vh)
          if t and str(t).startswith("Cietušie")]
nn_cols = [(i, int(re.search(r"(\d{4})", str(t)).group(1))) for i, t in enumerate(vh)
           if t and str(t).startswith("NN ar ciet")]
v_years = [y for _, y in v_cols]
by = {}
for r in sorted(k for k in vic if k > h):
    row = vic[r]
    if cell(row, 2) != "Pavisam":
        continue
    by[(cell(row, 0), cell(row, 1))] = {
        "victims": [num(cell(row, i)) for i, _ in v_cols],
        "nn": [num(cell(row, i)) for i, _ in nn_cols],
    }
GENDERS = {"Vīrieši": "men", "Sievietes": "women", "Nav zināms": "unknown"}
AGE_ROWS = {"Pavisam": "all", "13 gadi un mazāk": "le13", "17 gadi un mazāk": "le17"}
v = {(GENDERS.get(g, "all"), AGE_ROWS[a]): d for (g, a), d in by.items() if a in AGE_ROWS}
last = -1  # index of 2025
total_victims = v[("all", "all")]["victims"]
gsum = sum(v[(g, "all")]["victims"][last] for g in ("men", "women", "unknown"))
if gsum != total_victims[last]:
    raise SystemExit("Victims by gender %s != total %s" % (gsum, total_victims[last]))

# --------------------------------------- 4) Cietušo demogrāfija (vecuma %)
age = wb.rows("Cietušo demogrāfija (vecuma %)")
h = find_header(age, "Vecuma grupa")
age_pop = {}
for r in sorted(k for k in age if k > h):
    row = age[r]
    label = cell(row, 0) or ""
    if not label:
        break
    key = ("all" if label.startswith("Pavisam") else "le13" if label.startswith("13 gadi")
           else "le17" if label.startswith("17 gadi") else None)
    if key and key not in age_pop:  # section 1 only; later sections reuse the same labels
        age_pop[key] = num(cell(row, 1))
if set(age_pop) != {"all", "le13", "le17"} or abs(age_pop["all"] - population) > 10:
    raise SystemExit("Age-group population looks wrong: %r (regional total %s)" % (age_pop, population))


def vic25(g, a):
    return v[(g, a)]["victims"][last]


bands = []
for key, label, pop, sel in [
    ("0-13", "0–13 g.", age_pop["le13"], lambda g: vic25(g, "le13")),
    ("14-17", "14–17 g.", age_pop["le17"] - age_pop["le13"], lambda g: vic25(g, "le17") - vic25(g, "le13")),
    ("18+", "18 g. un vecāki", age_pop["all"] - age_pop["le17"], lambda g: vic25(g, "all") - vic25(g, "le17")),
]:
    victims = sel("all")
    bands.append({
        "key": key, "label": label,
        "population_est": round(pop),
        "victims": victims,
        "men": sel("men"), "women": sel("women"),
        "per_100k": round(victims / pop * 100000, 1),
        "share_of_victims_pct": pct(victims, total_victims[last]),
    })

out = {
    "meta": {
        "title": "Kopsavilkums un demogrāfija (2025)",
        "source_file": SRC.name,
        "sheets": ["Reģionālā statistika", "Dinamika pa gadiem", "Cietušo demogrāfija",
                   "Cietušo demogrāfija (vecuma %)"],
        "sources": "Valsts policija / IeM IC (Kriminālā statistika 2025, NOR010, cietušo statistika); "
                   "CSP RIG040, IRD041 (iedzīvotāji)",
        "generated": datetime.date.today().isoformat(),
        "notes": [
            "NN uz 1 000 iedzīvotājiem rēķināts bez NN ar nezināmu vietu (tāpat kā kartē).",
            "0–13 un 0–17 gadu iedzīvotāju skaits ir CSP 5 gadu grupu lineāra interpolācija.",
        ],
    },
    "national": {
        "year": 2025,
        "population": population,
        "crimes_total": crimes_total,
        "crimes_located": crimes_located,
        "crimes_unknown_location": groups["unknown"]["crimes"],
        "per_1000": round(crimes_located / population * 1000, 2),
        "change_vs_2024_pct": change(tot[2025], tot[2024]),
        "severity": severity,
        "heavy_share_pct": pct(severity["very_severe"] + severity["severe"], crimes_total),
        "cities": {
            "count": groups["city"]["count"],
            "crimes": groups["city"]["crimes"], "population": groups["city"]["population"],
            "crimes_share_pct": pct(groups["city"]["crimes"], crimes_total),
            "population_share_pct": pct(groups["city"]["population"], population),
            "per_1000": round(groups["city"]["crimes"] / groups["city"]["population"] * 1000, 2),
        },
        "novadi": {
            "count": groups["novads"]["count"],
            "crimes": groups["novads"]["crimes"], "population": groups["novads"]["population"],
            "crimes_share_pct": pct(groups["novads"]["crimes"], crimes_total),
            "population_share_pct": pct(groups["novads"]["population"], population),
            "per_1000": round(groups["novads"]["crimes"] / groups["novads"]["population"] * 1000, 2),
        },
    },
    "trend": {
        "years": years,
        "total": total_series,
        "peak": {"year": peak_year, "value": tot[peak_year]},
        "change_pct": {str(y): change(tot[2025], tot[y]) for y in (2024, 2020, 2015, 2010)},
        "categories": categories,
    },
    "victims": {
        "years": v_years,
        "total": total_victims,
        "nn_with_victims": v[("all", "all")]["nn"],
        "men": v[("men", "all")]["victims"],
        "women": v[("women", "all")]["victims"],
        "unknown": v[("unknown", "all")]["victims"],
        "total_2025": total_victims[last],
        "change_vs_2024_pct": change(total_victims[last], total_victims[-2]),
        "change_vs_2016_pct": change(total_victims[last], total_victims[0]),
        "gender_share_2025_pct": {
            "men": pct(vic25("men", "all"), total_victims[last]),
            "women": pct(vic25("women", "all"), total_victims[last]),
        },
        "age_bands": bands,
    },
}

DST.parent.mkdir(parents=True, exist_ok=True)
with open(DST, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, ensure_ascii=False, indent=1)
    fh.write("\n")
print("wrote %s (%d bytes): %d offences, %d victims, %d trend years"
      % (DST.relative_to(ROOT) if DST.is_relative_to(ROOT) else DST, DST.stat().st_size,
         crimes_total, total_victims[last], len(years)))
