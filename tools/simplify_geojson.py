"""Topology-preserving simplification of the VZD/VARAM 2026 administrative
territories GeoJSON (EPSG:3059, LKS-92 TM) for the Nakts maiņa frontend.

Source (CC0 1.0): https://data.gov.lv/dati/eng/dataset/atr
  -> "Administratīvās teritorijas - 2026 (GeoJSON)"

Usage:
  python -I tools/simplify_geojson.py administrativas_teritorijas_2026.geojson \
      frontend/assets/latvia-municipalities.geojson [tolerance_m, default 120]

Output features carry `code` (matches /territories `code`), `nosaukums` and
`atvk` (official ATVK code). Coordinates stay in EPSG:3059 metres, rounded
to whole metres; the frontend projects them to SVG directly.

Rings are split into arcs at junction vertices (where the set of polygons
sharing a vertex changes), each arc is simplified once with Douglas-Peucker
in a canonical direction, and the same simplified arc is reused by every
polygon that shares it, so neighbouring borders stay gap-free.
"""
import json
import sys
import unicodedata

SRC, DST = sys.argv[1], sys.argv[2]
TOL = float(sys.argv[3]) if len(sys.argv) > 3 else 120.0
GRID = 1.0  # round to whole metres


def snap(p):
    return (round(p[0] / GRID) * GRID, round(p[1] / GRID) * GRID)


# Where the API territory code is not a plain slug of the official name.
CODE_OVERRIDES = {
    "madonas_novads": "madonas_novads_incl_varaklanu",
}


def slug(name):
    s = name.strip().lower().replace(" nov.", " novads")
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = "_".join(s.replace("-", " ").split())
    return CODE_OVERRIDES.get(s, s)


def dp(pts, tol):
    if len(pts) <= 2:
        return pts[:]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    t2 = tol * tol
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L2 == 0:
                d2 = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d2 > best:
                best, bi = d2, i
        if best > t2:
            keep[bi] = True
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]


data = json.load(open(SRC, encoding="utf-8"))
feats = data["features"]

# 1) snap + dedupe consecutive points; collect rings
rings = []  # (feature_idx, polygon_idx, ring_idx, [pts closed])
for fi, f in enumerate(feats):
    g = f["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    for pi, poly in enumerate(polys):
        for ri, ring in enumerate(poly):
            pts = []
            for p in ring:
                q = snap(p)
                if not pts or pts[-1] != q:
                    pts.append(q)
            if pts[0] != pts[-1]:
                pts.append(pts[0])
            rings.append((fi, pi, ri, pts))

# 2) which features use each vertex
owners = {}
for fi, _, _, pts in rings:
    for p in pts[:-1]:
        owners.setdefault(p, set()).add(fi)

# 3) junctions: owner set differs from a neighbour along the ring
junction = set()
for fi, _, _, pts in rings:
    n = len(pts) - 1
    for i in range(n):
        prev, cur, nxt = pts[i - 1], pts[i], pts[(i + 1) % n]
        if owners[cur] != owners[prev] or owners[cur] != owners[nxt] or len(owners[cur]) > 2:
            junction.add(cur)

cache = {}


def simplify_arc(arc):
    fwd = tuple(arc)
    rev = fwd[::-1]
    key = min(fwd, rev)
    if key not in cache:
        cache[key] = dp(list(key), TOL)
    out = cache[key]
    return out if key == fwd else out[::-1]


def simplify_ring(pts):
    n = len(pts) - 1
    ring = pts[:-1]
    idx = [i for i, p in enumerate(ring) if p in junction]
    if not idx:
        # closed ring with no junctions: canonical start = min point, canonical
        # direction, split at the farthest point so both sides agree
        s = ring.index(min(ring))
        r = ring[s:] + ring[:s]
        if r[1] > r[-1]:
            r = [r[0]] + r[1:][::-1]
            flipped = True
        else:
            flipped = False
        far = max(range(len(r)), key=lambda i: (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2)
        a = dp(r[: far + 1], TOL)
        b = dp(r[far:] + [r[0]], TOL)
        out = a[:-1] + b
        if flipped:
            out = out[::-1]
        return out
    out = []
    rot = ring[idx[0]:] + ring[: idx[0]] + [ring[idx[0]]]
    cut = [i for i, p in enumerate(rot) if p in junction]
    for a, b in zip(cut, cut[1:]):
        seg = simplify_arc(rot[a: b + 1])
        out.extend(seg if not out else seg[1:])
    return out


def area(r):
    return 0.5 * sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))


# 4) rebuild features
built = {}
dropped = 0
for fi, pi, ri, pts in rings:
    s = simplify_ring(pts)
    if len(s) < 4 or abs(area(s)) < (TOL * TOL):
        dropped += 1
        continue
    built.setdefault(fi, {}).setdefault(pi, {})[ri] = [[int(x), int(y)] for x, y in s]

out_feats = []
for fi, f in enumerate(feats):
    polys = []
    for pi in sorted(built.get(fi, {})):
        rs = built[fi][pi]
        if 0 not in rs:
            continue  # outer ring dropped -> drop polygon
        polys.append([rs[ri] for ri in sorted(rs)])
    name = f["properties"]["nosaukums"]
    out_feats.append({
        "type": "Feature",
        "properties": {
            "code": slug(name),
            "nosaukums": name,
            "atvk": f["properties"]["atrib"],
        },
        "geometry": {"type": "MultiPolygon", "coordinates": polys},
    })

out = {
    "type": "FeatureCollection",
    "name": "latvia-municipalities",
    "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::3059"}},
    "metadata": {
        "source": "VARAM / data.gov.lv dataset 'Administratīvās teritorijas' - 2026 (GeoJSON)",
        "source_url": "https://data.gov.lv/dati/eng/dataset/atr",
        "license": "CC0 1.0",
        "crs_note": "LKS-92 / Latvia TM (EPSG:3059), metres; x = easting, y = northing",
        "simplification": "topology-preserving Douglas-Peucker, tolerance %g m, snapped to 1 m" % TOL,
    },
    "features": out_feats,
}
with open(DST, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))

nv = sum(len(r) for f in out_feats for p in f["geometry"]["coordinates"] for r in p)
print("features", len(out_feats), "vertices", nv, "junctions", len(junction), "arcs", len(cache), "dropped rings", dropped)
