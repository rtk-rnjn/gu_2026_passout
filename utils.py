# utils.py

from __future__ import annotations

import csv
import math
import re
import statistics as st
import sys
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from pathlib import Path

BANDS = [(0.0, 6.0, "<6.0")] + [
    (x / 2, x / 2 + 0.5, f"{x / 2:g}-{x / 2 + 0.5:g}") for x in range(12, 20)
]

MONTH_NAMES = (
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)

MONTH_MAP = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}


def _parse_grad_date(raw: str) -> tuple[int, int, str] | None:
    text = _norm_space(raw)
    if not text:
        return None
    m_yr = re.search(r"\b(19\d{2}|20\d{2})\b", text)
    if not m_yr:
        return None
    year = int(m_yr.group(1))
    if not 1950 <= year <= 2035:
        return None
    month = 0
    for tok in re.findall(r"[A-Za-z]+", text.lower()):
        if tok in MONTH_MAP:
            month = MONTH_MAP[tok]
            break
    if month == 0:
        m_num = re.search(r"(?:19\d{2}|20\d{2})[-/](\d{1,2})\b", text)
        if m_num and 1 <= int(m_num.group(1)) <= 12:
            month = int(m_num.group(1))
    label = f"{MONTH_NAMES[month]} {year}" if month else str(year)
    return (year, month, label)


def _check_cgpa_div_mismatch(cgpa: float, div: str) -> bool:
    d = div.lower()
    if not d:
        return False
    if ("first" in d or "distinction" in d or "1st" in d) and cgpa < 5.5:
        return True
    return bool(("third" in d or "3rd" in d or "fail" in d) and cgpa >= 7.5)


def load(path: Path):
    try:
        with path.open(newline="", encoding="utf-8-sig", errors="replace") as f:
            rows = list(csv.reader(f))
    except OSError as e:
        sys.exit(f"Cannot open {path}: {e.strerror}")

    for h, row in enumerate(rows[:10]):
        head = [" ".join(c.lower().split()) for c in row]
        if any("cgpa" == c or "cgpa" in c for c in head):
            break
    else:
        sys.exit("No CGPA header found in the first 10 rows.")

    def find_col(*keys, required=False):
        for key in keys:
            for i, name in enumerate(head):
                if key in name:
                    return i
        if required:
            sys.exit(f"Missing column: {keys[0]}")
        return None

    c_adm = find_col("admn", "admission", required=True)
    c_name = find_col("studentsname", "student name", "student details", required=True)
    c_prog = find_col(
        "programmename (english)",
        "program name",
        "name of program",
        "programme",
        required=True,
    )
    c_cgpa = head.index("cgpa") if "cgpa" in head else find_col("cgpa", required=True)
    c_enr = find_col("enroll", "enrol", "registration", "reg no")
    c_div = find_col("division", "div")
    c_year = find_col(
        "passed out", "pass out", "passing year", "graduation year", "year"
    )
    c_qual = find_col("ug/pg", "qualification", "degree type", "level")

    def cell(row, idx):
        if idx is None or idx >= len(row):
            return ""
        return row[idx].strip()

    raw_rows = rows[h + 1 :]
    students: list = []
    skipped = 0

    col_present = {
        "Admission Number": c_adm is not None,
        "Enrollment Number": c_enr is not None,
        "Name": c_name is not None,
        "Programme": c_prog is not None,
        "CGPA": c_cgpa is not None,
        "Division": c_div is not None,
        "Graduation Date": c_year is not None,
        "Qualification": c_qual is not None,
    }
    filled_counts = Counter()
    missing_counts = Counter()
    adm_counter = Counter()
    enr_counter = Counter()
    name_prog_counter = Counter()
    prog_variants: dict[str, set[str]] = defaultdict(set)
    div_variants: dict[str, set[str]] = defaultdict(set)

    invalid_cgpa = 0
    invalid_year = 0
    cgpa_div_mismatch = 0
    issues: list[str] = []

    for r_idx, row in enumerate(raw_rows, start=h + 2):
        adm_raw = cell(row, c_adm)
        enr_raw = cell(row, c_enr)
        name_raw = cell(row, c_name)
        prog_raw = cell(row, c_prog)
        cg_raw = cell(row, c_cgpa)
        div_raw = cell(row, c_div)
        yr_raw = cell(row, c_year)
        qual_raw = cell(row, c_qual)

        for key, val in (
            ("Admission Number", adm_raw),
            ("Enrollment Number", enr_raw),
            ("Name", name_raw),
            ("Programme", prog_raw),
            ("CGPA", cg_raw),
            ("Division", div_raw),
            ("Graduation Date", yr_raw),
            ("Qualification", qual_raw),
        ):
            if col_present[key]:
                if val:
                    filled_counts[key] += 1
                else:
                    missing_counts[key] += 1

        adm = adm_raw.upper()
        enr = enr_raw.upper()
        prog = _norm_space(prog_raw)
        div = _norm_space(div_raw)
        qual = _norm_space(qual_raw)

        if adm:
            adm_counter[adm] += 1
        if enr:
            enr_counter[enr] += 1
        if prog:
            prog_variants[prog.lower()].add(prog_raw)
        if div:
            div_variants[div.lower()].add(div_raw)

        grad_key: tuple[int, int] | None = None
        grad_label = ""
        if yr_raw:
            parsed = _parse_grad_date(yr_raw)
            if parsed is not None:
                grad_key = (parsed[0], parsed[1])
                grad_label = parsed[2]
            else:
                invalid_year += 1
                if len(issues) < 8:
                    issues.append(f"Row {r_idx}: invalid graduation date '{yr_raw}'")

        try:
            cg = float(cg_raw)
            if not 0.0 <= cg <= 10.0:
                raise ValueError
        except ValueError:
            if cg_raw:
                invalid_cgpa += 1
                if len(issues) < 8:
                    issues.append(f"Row {r_idx}: invalid CGPA '{cg_raw}'")
            skipped += 1
            continue

        if not prog:
            skipped += 1
            continue

        if name_raw:
            name_prog_counter[(name_raw.lower(), prog.lower())] += 1

        if _check_cgpa_div_mismatch(cg, div):
            cgpa_div_mismatch += 1
            if len(issues) < 8:
                issues.append(f"Row {r_idx}: CGPA {cg:.2f} vs Division '{div}'")

        students.append(
            {
                "adm": adm,
                "enr": enr,
                "name": _norm_space(name_raw),
                "prog": prog,
                "cgpa": cg,
                "div": div or "Unspecified",
                "grad_key": grad_key,
                "grad_label": grad_label,
                "qual": qual or "Unspecified",
            }
        )

    if not students:
        sys.exit("No usable student rows.")

    dq = {
        "raw_rows": len(raw_rows),
        "valid_rows": len(students),
        "skipped_rows": skipped,
        "unique_adm": len(adm_counter),
        "unique_enr": len(enr_counter),
        "col_present": col_present,
        "filled_counts": dict(filled_counts),
        "missing_counts": dict(missing_counts),
        "invalid_cgpa": invalid_cgpa,
        "invalid_year": invalid_year,
        "dup_adm_ids": sum(1 for c in adm_counter.values() if c > 1),
        "dup_adm_extra": sum(c - 1 for c in adm_counter.values() if c > 1),
        "dup_enr_ids": sum(1 for c in enr_counter.values() if c > 1),
        "dup_enr_extra": sum(c - 1 for c in enr_counter.values() if c > 1),
        "dup_name_prog": sum(1 for c in name_prog_counter.values() if c > 1),
        "inconsistent_progs": sum(1 for s in prog_variants.values() if len(s) > 1),
        "inconsistent_divs": sum(1 for s in div_variants.values() if len(s) > 1),
        "cgpa_div_mismatch": cgpa_div_mismatch,
        "issues": issues,
    }
    return students, dq


def _percentile(sorted_v: list[float], pct: float) -> float:
    n = len(sorted_v)
    if n == 1:
        return sorted_v[0]
    idx = (pct / 100.0) * (n - 1)
    lo = math.floor(idx)
    hi = min(n - 1, lo + 1)
    frac = idx - lo
    return sorted_v[lo] + frac * (sorted_v[hi] - sorted_v[lo])


def _norm_space(val: str) -> str:
    return " ".join(val.strip().split())


def band_counts(scores):
    return [
        sum(lo <= x < hi or (hi == 10.0 and x == 10.0) for x in scores)
        for lo, hi, _ in BANDS
    ]


def band_index(cgpa: float) -> int:
    for i, (lo, hi, _) in enumerate(BANDS):
        if lo <= cgpa < hi or (hi == 10.0 and cgpa == 10.0):
            return i
    return 0


def compute_group_stats(scores: list[float]):
    v = sorted(scores)
    n = len(v)
    mean = st.fmean(v)
    q = st.quantiles(v, n=4, method="inclusive") if n > 1 else v * 3
    q1, median, q3 = q[0], q[1], q[2]
    iqr = q3 - q1
    std = st.pstdev(v)
    var = std * std
    cv = (100.0 * std / mean) if mean > 1e-9 else 0.0
    low, top = v[0], v[-1]
    rng = top - low

    pos = [x for x in v if x > 0.0]
    geom_mean = math.exp(st.fmean(math.log(x) for x in pos)) if pos else 0.0
    harm_mean = (len(pos) / sum(1.0 / x for x in pos)) if pos else 0.0
    rms = math.sqrt(st.fmean(x * x for x in v))
    k_trim = int(n * 0.10)
    trim_mean = st.fmean(v[k_trim : n - k_trim]) if n >= 5 and k_trim > 0 else mean
    midrange = 0.5 * (low + top)
    midhinge = 0.5 * (q1 + q3)
    trimean = 0.25 * (q1 + 2.0 * median + q3)

    mad = st.median(abs(x - median) for x in v)
    aad = st.fmean(abs(x - mean) for x in v)

    p10 = _percentile(v, 10.0)
    p90 = _percentile(v, 90.0)
    p95 = _percentile(v, 95.0)
    p99 = _percentile(v, 99.0)

    if std > 1e-9:
        skew = st.fmean(((x - mean) / std) ** 3 for x in v)
        kurt = st.fmean(((x - mean) / std) ** 4 for x in v) - 3.0
    else:
        skew, kurt = 0.0, 0.0

    if mean > 1e-9 and n > 1:
        gini = sum((2 * i - n + 1) * x for i, x in enumerate(v)) / (n * n * mean)
    else:
        gini = 0.0

    counts = band_counts(v)
    entropy = -sum((c / n) * math.log2(c / n) for c in counts if c > 0)

    freq = Counter(v)
    mode_val, mode_cnt = max(freq.items(), key=lambda kv: (kv[1], kv[0]))
    unique = len(freq)
    ties_pct = 100.0 * sum(c for c in freq.values() if c > 1) / n

    lo_fence = q1 - 1.5 * iqr
    hi_fence = q3 + 1.5 * iqr
    outliers = sum(x < lo_fence or x > hi_fence for x in v)

    ge8 = 100.0 * sum(x >= 8.0 for x in v) / n
    ge9 = 100.0 * sum(x >= 9.0 for x in v) / n
    lt6 = 100.0 * sum(x < 6.0 for x in v) / n

    return {
        "v": v,
        "uniq": sorted(freq),
        "n": n,
        "unique": unique,
        "ties_pct": ties_pct,
        "mean": mean,
        "geom_mean": geom_mean,
        "harm_mean": harm_mean,
        "rms": rms,
        "trim_mean": trim_mean,
        "midrange": midrange,
        "midhinge": midhinge,
        "trimean": trimean,
        "q1": q1,
        "median": median,
        "q3": q3,
        "iqr": iqr,
        "p10": p10,
        "p90": p90,
        "p95": p95,
        "p99": p99,
        "std": std,
        "var": var,
        "cv": cv,
        "mad": mad,
        "aad": aad,
        "skew": skew,
        "kurt": kurt,
        "gini": gini,
        "entropy": entropy,
        "mode_val": mode_val,
        "mode_cnt": mode_cnt,
        "lo_fence": lo_fence,
        "hi_fence": hi_fence,
        "outliers": outliers,
        "ge8": ge8,
        "ge9": ge9,
        "lt6": lt6,
        "top": top,
        "low": low,
        "range": rng,
    }


def _tail6_key(code: str) -> tuple[int, str]:
    clean = code.strip().upper()
    tail = clean[-6:] if clean else ""
    digits = "".join(ch for ch in tail if ch.isdigit())
    return (int(digits) if digits else 0, clean)


def _student_id_sort_key(s) -> tuple[tuple[int, str], tuple[int, str]]:
    primary = s["enr"] if s["enr"] else s["adm"]
    return (_tail6_key(primary), _tail6_key(s["adm"]))


def _pearson(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 2:
        return None
    mx = st.fmean(xs)
    my = st.fmean(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx <= 1e-9 or dy <= 1e-9:
        return None
    return num / (dx * dy)


def analyze(students: list[dict]):
    total = len(students)
    prog_groups = defaultdict(list)
    grad_groups = defaultdict(list)
    qual_groups = defaultdict(list)
    div_groups = defaultdict(list)

    for s in students:
        prog_groups[s["prog"]].append(s)
        if s["grad_key"] is not None:
            grad_groups[(s["grad_key"], s["grad_label"])].append(s)
        qual_groups[s["qual"]].append(s)
        div_groups[s["div"]].append(s)

    def build_bucket(items: list[dict]) -> dict:
        g = compute_group_stats([x["cgpa"] for x in items])
        g["share_pct"] = 100.0 * g["n"] / total
        g["div_counts"] = Counter(x["div"] for x in items)
        g["qual_counts"] = Counter(x["qual"] for x in items)
        g["top3"] = sorted(items, key=lambda x: (-x["cgpa"], _student_id_sort_key(x)))[
            :3
        ]
        dist_n = sum(1 for x in items if "distinction" in x["div"].lower())
        first_n = sum(
            1 for x in items if "first" in x["div"].lower() or "1st" in x["div"].lower()
        )
        g["dist_pct"] = 100.0 * dist_n / g["n"]
        g["first_pct"] = 100.0 * first_n / g["n"]
        return g

    stats = {p: build_bucket(items) for p, items in prog_groups.items()}
    grad_stats = {}
    grad_order: list[str] = []
    for (gkey, glabel), items in sorted(grad_groups.items(), key=lambda kv: kv[0][0]):
        b = build_bucket(items)
        b["sort_key"] = gkey
        grad_stats[glabel] = b
        grad_order.append(glabel)

    qual_stats = {q: build_bucket(items) for q, items in qual_groups.items()}
    div_stats = {d: build_bucket(items) for d, items in div_groups.items()}

    prev_n = None
    for lbl in grad_order:
        cur_n = grad_stats[lbl]["n"]
        if prev_n is not None and prev_n > 0:
            grad_stats[lbl]["yoy_pct"] = 100.0 * (cur_n - prev_n) / prev_n
        else:
            grad_stats[lbl]["yoy_pct"] = None
        prev_n = cur_n

    hhi = sum(t["share_pct"] ** 2 for t in stats.values())

    yr_xs = [
        s["grad_key"][0] + (max(0, s["grad_key"][1] - 1) / 12.0)
        for s in students
        if s["grad_key"] is not None
    ]
    yr_ys = [s["cgpa"] for s in students if s["grad_key"] is not None]
    year_cgpa_r = _pearson(yr_xs, yr_ys)

    prog_means = sorted(t["mean"] for t in stats.values())
    prog_tops = sorted(t["top"] for t in stats.values())
    num_progs = len(stats)

    for s in students:
        t = stats[s["prog"]]
        cg = s["cgpa"]
        left = bisect_left(t["v"], cg)
        upto = bisect_right(t["v"], cg)
        n = t["n"]
        ahead = n - upto
        tied = upto - left - 1
        below = left
        pct = 100.0 * upto / n
        z = (cg - t["mean"]) / t["std"] if t["std"] > 1e-9 else 0.0
        mod_z = 0.67448975 * (cg - t["median"]) / t["mad"] if t["mad"] > 1e-9 else 0.0
        norm_cdf = 50.0 * (1.0 + math.erf(z / math.sqrt(2.0)))
        t_score = 50.0 + 10.0 * z
        iq_eq = 100.0 + 15.0 * z
        stanine = max(1, min(9, math.floor(2.0 * z + 5.5)))
        decile = min(10, max(1, math.ceil(pct / 10.0)))
        if cg >= t["q3"]:
            quartile = 4
        elif cg >= t["median"]:
            quartile = 3
        elif cg >= t["q1"]:
            quartile = 2
        else:
            quartile = 1

        dense_rank = len(t["uniq"]) - bisect_right(t["uniq"], cg) + 1
        rev_rank = left + 1
        minmax = ((cg - t["low"]) / t["range"] * 100.0) if t["range"] > 1e-9 else 100.0
        ratio_mean = (cg / t["mean"]) if t["mean"] > 1e-9 else 0.0
        if cg > t["hi_fence"]:
            tukey = "High Outlier"
        elif cg < t["lo_fence"]:
            tukey = "Low Outlier"
        else:
            tukey = "Normal"

        if s["grad_label"] in grad_stats:
            gt = grad_stats[s["grad_label"]]
            g_upto = bisect_right(gt["v"], cg)
            year_rank, year_n = gt["n"] - g_upto + 1, gt["n"]
        else:
            year_rank, year_n = None, 0

        qt = qual_stats[s["qual"]]
        q_upto = bisect_right(qt["v"], cg)
        qual_rank, qual_n = qt["n"] - q_upto + 1, qt["n"]

        dt = div_stats[s["div"]]
        d_upto = bisect_right(dt["v"], cg)
        div_rank, div_n = dt["n"] - d_upto + 1, dt["n"]

        s.update(
            rank=ahead + 1,
            dense_rank=dense_rank,
            rev_rank=rev_rank,
            ahead=ahead,
            tied=tied,
            below=below,
            pct=pct,
            ahead_pct=100.0 * ahead / n,
            z=z,
            mod_z=mod_z,
            t_score=t_score,
            iq_eq=iq_eq,
            stanine=stanine,
            norm_cdf=norm_cdf,
            decile=decile,
            quartile=quartile,
            dev_mean=cg - t["mean"],
            dev_med=cg - t["median"],
            ratio_mean=ratio_mean,
            minmax=minmax,
            gap_top=t["top"] - cg,
            gap_low=cg - t["low"],
            gap_p90=t["p90"] - cg,
            next=t["v"][upto] if upto < n else None,
            prev=t["v"][left - 1] if left > 0 else None,
            tukey=tukey,
            beats_progs=bisect_left(prog_means, cg),
            top_in_progs=bisect_right(prog_tops, cg),
            num_progs=num_progs,
            year_rank=year_rank,
            year_n=year_n,
            qual_rank=qual_rank,
            qual_n=qual_n,
            div_rank=div_rank,
            div_n=div_n,
        )

    zs = sorted(round(s["z"], 9) for s in students)
    raw_cgs = sorted(s["cgpa"] for s in students)
    for s in students:
        z_upto = bisect_right(zs, round(s["z"], 9))
        r_upto = bisect_right(raw_cgs, s["cgpa"])
        s.update(
            overall=total - z_upto + 1,
            overall_pct=100.0 * z_upto / total,
            raw_overall=total - r_upto + 1,
            raw_overall_pct=100.0 * r_upto / total,
            total=total,
        )

    return {
        "progs": stats,
        "grads": grad_stats,
        "grad_order": grad_order,
        "quals": qual_stats,
        "divs": div_stats,
        "all": compute_group_stats([s["cgpa"] for s in students]),
        "hhi": hhi,
        "year_cgpa_r": year_cgpa_r,
    }


def search_students(students: list[dict], query: str) -> list[dict]:
    q = _norm_space(query)
    if not q:
        return []
    q_up = q.upper()
    exact = [s for s in students if s["adm"] == q_up or (s["enr"] and s["enr"] == q_up)]
    if exact:
        return sorted(exact, key=_student_id_sort_key)

    q_lo = q.lower()
    matches = [
        s
        for s in students
        if q_lo in s["name"].lower()
        or q_up in s["adm"]
        or (s["enr"] and q_up in s["enr"])
    ]
    return sorted(matches, key=_student_id_sort_key)
