"""Generate the public, neighbourhood-level age overlay, never using the private income workbook.
Amsterdam: CBS 86165NED (2025) published wijk-code join, using published rounded counts.
Brussels: IBSA neighbourhood exports 2204 (under 3) and 2333 (65+), both 2025.
Pass a downloaded CBS OData JSON as the first argument.
"""
import json, math, sys
from pathlib import Path
import openpyxl

root = Path(__file__).resolve().parents[1]
def write(name, obj):
    (root / "public/data" / name).write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False) + "\n")

def ibsa(name, title):
    f = root / "data/source/extra/mdq_tables" / name
    raw = list(openpyxl.load_workbook(f, read_only=True, data_only=True).active.values)
    assert title in raw[0][2] and str(raw[1][2]) == "2025"
    output = {}
    for code, _, value, *_ in raw[6:]:
        try:
            k = str(int(code))
            pct = float(str(value).replace(",", "."))
            if math.isfinite(pct) and 0 <= pct <= 100:
                output[k] = pct
        except (ValueError, TypeError):
            pass
    return output

children = ibsa("2204_65413.xlsx", "moins de 3 ans")
older = ibsa("2333_65327.xlsx", "65 ans et plus")
cbs = {x["WijkenEnBuurten"].strip(): x for x in json.loads(Path(sys.argv[1]).read_text())["value"]}
rows = json.loads((root / "public/data/neighbourhood_priority.json").read_text())["rows"]
def share(n, total):
    return round(100 * n / total, 1) if isinstance(n, int) and isinstance(total, int) and total >= 100 and 0 <= n <= total else None
out = {}
for r in rows:
    code = r["neighbourhood_code"]
    if r["city"] == "Brussels":
        values = [children.get(code), older.get(code)]
    else:
        source = cbs.get("WK0363" + code, {})
        total = source.get("AantalInwoners_5")
        values = [share(source.get("k_0Tot15Jaar_8"), total), share(source.get("k_65JaarOfOuder_12"), total)]
    if any(v is not None for v in values):
        out[r["id"]] = values

counts = {city: [sum(1 for id, values in out.items() if id.startswith(city+':') and values[i] is not None) for i in [0,1]] for city in ["Brussels","Amsterdam"]}
assert counts["Brussels"][0] >= 100 and counts["Brussels"][1] >= 100
assert counts["Amsterdam"][0] >= 85 and counts["Amsterdam"][1] >= 85
write("ranking-age.json", out)
