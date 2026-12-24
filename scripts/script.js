(function () {
    "use strict";

    const DEFAULT_CSV_URL = "https://raw.githubusercontent.com/rtk-rnjn/gu_2026_passout/refs/heads/main/data/data.csv";

    function esc(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function normSpace(val) {
        return String(val ?? "").trim().replace(/\s+/g, " ");
    }

    function erf(x) {
        const sign = x >= 0 ? 1 : -1;
        const ax = Math.abs(x);
        const t = 1.0 / (1.0 + 0.3275911 * ax);
        const y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
        return sign * y;
    }

    function bisectLeft(arr, x) {
        let lo = 0, hi = arr.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (arr[mid] < x) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    function bisectRight(arr, x) {
        let lo = 0, hi = arr.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (x < arr[mid]) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    function fmean(arr) {
        if (!arr.length) return 0;
        let s = 0;
        for (let i = 0; i < arr.length; i++) s += arr[i];
        return s / arr.length;
    }

    function medianSorted(v) {
        const n = v.length;
        if (!n) return 0;
        const mid = n >>> 1;
        return n % 2 === 1 ? v[mid] : 0.5 * (v[mid - 1] + v[mid]);
    }

    function percentileSorted(sortedV, pct) {
        const n = sortedV.length;
        if (n === 0) return 0;
        if (n === 1) return sortedV[0];
        const idx = (pct / 100.0) * (n - 1);
        const lo = Math.floor(idx);
        const hi = Math.min(n - 1, lo + 1);
        const frac = idx - lo;
        return sortedV[lo] + frac * (sortedV[hi] - sortedV[lo]);
    }

    function quartilesInclusive(sortedV) {
        if (sortedV.length <= 1) {
            const x = sortedV[0] ?? 0;
            return [x, x, x];
        }
        return [
            percentileSorted(sortedV, 25),
            percentileSorted(sortedV, 50),
            percentileSorted(sortedV, 75),
        ];
    }

    function parseGradDate(raw) {
        const text = normSpace(raw);
        if (!text) return null;
        const mYr = text.match(/\b(19\d{2}|20\d{2})\b/);
        if (!mYr) return null;
        const year = parseInt(mYr[1], 10);
        if (year < 1950 || year > 2035) return null;
        let month = 0;
        const tokens = text.toLowerCase().match(/[a-z]+/g) || [];
        for (const tok of tokens) {
            if (MONTH_MAP[tok]) {
                month = MONTH_MAP[tok];
                break;
            }
        }
        if (month === 0) {
            const mNum = text.match(/(?:19\d{2}|20\d{2})[-/](\d{1,2})\b/);
            if (mNum) {
                const mm = parseInt(mNum[1], 10);
                if (mm >= 1 && mm <= 12) month = mm;
            }
        }
        const label = month ? `${MONTH_NAMES[month]} ${year}` : String(year);
        return [year, month, label];
    }

    function checkCgpaDivMismatch(cgpa, div) {
        const d = div.toLowerCase();
        if (!d) return false;
        if ((d.includes("first") || d.includes("distinction") || d.includes("1st")) && cgpa < 5.5) {
            return true;
        }
        return (d.includes("third") || d.includes("3rd") || d.includes("fail")) && cgpa >= 7.5;
    }

    function bandCounts(scores) {
        return BANDS.map(([lo, hi]) => {
            let c = 0;
            for (let i = 0; i < scores.length; i++) {
                const x = scores[i];
                if ((lo <= x && x < hi) || (hi === 10.0 && x === 10.0)) c++;
            }
            return c;
        });
    }

    function bandIndex(cgpa) {
        for (let i = 0; i < BANDS.length; i++) {
            const [lo, hi] = BANDS[i];
            if ((lo <= cgpa && cgpa < hi) || (hi === 10.0 && cgpa === 10.0)) return i;
        }
        return 0;
    }

    function tail6Key(code) {
        const clean = String(code ?? "").trim().toUpperCase();
        const tail = clean ? clean.slice(-6) : "";
        const digits = tail.replace(/\D/g, "");
        return [digits ? parseInt(digits, 10) : 0, clean];
    }

    function cmpTuple2(a, b) {
        if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
        if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
        return 0;
    }

    function cmpStudentId(a, b) {
        const pa = tail6Key(a.enr || a.adm);
        const pb = tail6Key(b.enr || b.adm);
        const c1 = cmpTuple2(pa, pb);
        if (c1 !== 0) return c1;
        return cmpTuple2(tail6Key(a.adm), tail6Key(b.adm));
    }

    function pearson(xs, ys) {
        const n = xs.length;
        if (n < 2) return null;
        const mx = fmean(xs);
        const my = fmean(ys);
        let num = 0, dx2 = 0, dy2 = 0;
        for (let i = 0; i < n; i++) {
            const dx = xs[i] - mx;
            const dy = ys[i] - my;
            num += dx * dy;
            dx2 += dx * dx;
            dy2 += dy * dy;
        }
        const dx = Math.sqrt(dx2);
        const dy = Math.sqrt(dy2);
        if (dx <= 1e-9 || dy <= 1e-9) return null;
        return num / (dx * dy);
    }

    function parseCSV(text) {
        const rows = [];
        let row = [];
        let field = "";
        let inQuotes = false;
        const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
        for (let i = 0; i < clean.length; i++) {
            const ch = clean[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (clean[i + 1] === '"') {
                        field += '"';
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    field += ch;
                }
            } else {
                if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ",") {
                    row.push(field);
                    field = "";
                } else if (ch === "\r") {
                    if (clean[i + 1] === "\n") i++;
                    row.push(field);
                    rows.push(row);
                    row = [];
                    field = "";
                } else if (ch === "\n") {
                    row.push(field);
                    rows.push(row);
                    row = [];
                    field = "";
                } else {
                    field += ch;
                }
            }
        }
        if (field.length > 0 || row.length > 0) {
            row.push(field);
            rows.push(row);
        }
        return rows;
    }

    function loadCSVText(csvText) {
        const rows = parseCSV(csvText);
        let headerIdx = -1;
        let head = [];
        for (let h = 0; h < Math.min(10, rows.length); h++) {
            const normalized = rows[h].map((c) => c.toLowerCase().trim().replace(/\s+/g, " "));
            if (normalized.some((c) => c === "cgpa" || c.includes("cgpa"))) {
                headerIdx = h;
                head = normalized;
                break;
            }
        }
        if (headerIdx === -1) {
            throw new Error("No CGPA header found in the first 10 rows.");
        }

        function findCol(keys, required = false) {
            for (const key of keys) {
                for (let i = 0; i < head.length; i++) {
                    if (head[i].includes(key)) return i;
                }
            }
            if (required) throw new Error(`Missing required column: ${keys[0]}`);
            return null;
        }

        const cAdm = findCol(["admn", "admission"], true);
        const cName = findCol(["studentsname", "student name", "student details", "name"], true);
        const cProg = findCol(["programmename (english)", "program name", "name of program", "programme", "program"], true);
        const cCgpa = head.indexOf("cgpa") !== -1 ? head.indexOf("cgpa") : findCol(["cgpa"], true);
        const cEnr = findCol(["enroll", "enrol", "registration", "reg no"]);
        const cDiv = findCol(["division", "div"]);
        const cYear = findCol(["passed out", "pass out", "passing year", "graduation year", "graduation date", "year"]);
        const cQual = findCol(["ug/pg", "qualification", "degree type", "level"]);

        const cell = (row, idx) => (idx === null || idx >= row.length ? "" : String(row[idx]).trim());
        const rawRows = rows.slice(headerIdx + 1).filter((r) => r.some((c) => String(c).trim() !== ""));
        const students = [];
        let skipped = 0;

        const colPresent = {
            "Admission Number": cAdm !== null,
            "Enrollment Number": cEnr !== null,
            "Name": cName !== null,
            "Programme": cProg !== null,
            "CGPA": cCgpa !== null,
            "Division": cDiv !== null,
            "Graduation Date": cYear !== null,
            "Qualification": cQual !== null,
        };
        const filledCounts = {};
        const missingCounts = {};
        const admCounter = new Map();
        const enrCounter = new Map();
        const nameProgCounter = new Map();
        const progVariants = new Map();
        const divVariants = new Map();

        let invalidCgpa = 0;
        let invalidYear = 0;
        let cgpaDivMismatch = 0;
        const issues = [];

        for (let i = 0; i < rawRows.length; i++) {
            const row = rawRows[i];
            const rIdx = headerIdx + 2 + i;
            const admRaw = cell(row, cAdm);
            const enrRaw = cell(row, cEnr);
            const nameRaw = cell(row, cName);
            const progRaw = cell(row, cProg);
            const cgRaw = cell(row, cCgpa);
            const divRaw = cell(row, cDiv);
            const yrRaw = cell(row, cYear);
            const qualRaw = cell(row, cQual);

            const pairs = [
                ["Admission Number", admRaw],
                ["Enrollment Number", enrRaw],
                ["Name", nameRaw],
                ["Programme", progRaw],
                ["CGPA", cgRaw],
                ["Division", divRaw],
                ["Graduation Date", yrRaw],
                ["Qualification", qualRaw],
            ];
            for (const [k, val] of pairs) {
                if (colPresent[k]) {
                    if (val) filledCounts[k] = (filledCounts[k] || 0) + 1;
                    else missingCounts[k] = (missingCounts[k] || 0) + 1;
                }
            }

            const adm = admRaw.toUpperCase();
            const enr = enrRaw.toUpperCase();
            const prog = normSpace(progRaw);
            const div = normSpace(divRaw);
            const qual = normSpace(qualRaw);

            if (adm) admCounter.set(adm, (admCounter.get(adm) || 0) + 1);
            if (enr) enrCounter.set(enr, (enrCounter.get(enr) || 0) + 1);
            if (prog) {
                const pl = prog.toLowerCase();
                if (!progVariants.has(pl)) progVariants.set(pl, new Set());
                progVariants.get(pl).add(progRaw);
            }
            if (div) {
                const dl = div.toLowerCase();
                if (!divVariants.has(dl)) divVariants.set(dl, new Set());
                divVariants.get(dl).add(divRaw);
            }

            let gradKey = null;
            let gradLabel = "";
            if (yrRaw) {
                const parsed = parseGradDate(yrRaw);
                if (parsed) {
                    gradKey = [parsed[0], parsed[1]];
                    gradLabel = parsed[2];
                } else {
                    invalidYear++;
                    if (issues.length < 8) issues.push(`Row ${rIdx}: invalid graduation date '${yrRaw}'`);
                }
            }

            const cg = cgRaw === "" ? NaN : Number(cgRaw);
            if (!Number.isFinite(cg) || cg < 0.0 || cg > 10.0) {
                if (cgRaw) {
                    invalidCgpa++;
                    if (issues.length < 8) issues.push(`Row ${rIdx}: invalid CGPA '${cgRaw}'`);
                }
                skipped++;
                continue;
            }

            if (!prog) {
                skipped++;
                continue;
            }

            if (nameRaw) {
                const npKey = `${nameRaw.toLowerCase()}||${prog.toLowerCase()}`;
                nameProgCounter.set(npKey, (nameProgCounter.get(npKey) || 0) + 1);
            }

            if (checkCgpaDivMismatch(cg, div)) {
                cgpaDivMismatch++;
                if (issues.length < 8) issues.push(`Row ${rIdx}: CGPA ${cg.toFixed(2)} vs Division '${div}'`);
            }

            students.push({
                adm,
                enr,
                name: normSpace(nameRaw),
                prog,
                cgpa: cg,
                div: div || "Unspecified",
                grad_key: gradKey,
                grad_label: gradLabel,
                qual: qual || "Unspecified",
            });
        }

        if (!students.length) {
            throw new Error("No usable student rows found in CSV.");
        }

        let dupAdmIds = 0, dupAdmExtra = 0;
        for (const c of admCounter.values()) {
            if (c > 1) { dupAdmIds++; dupAdmExtra += c - 1; }
        }
        let dupEnrIds = 0, dupEnrExtra = 0;
        for (const c of enrCounter.values()) {
            if (c > 1) { dupEnrIds++; dupEnrExtra += c - 1; }
        }
        let dupNameProg = 0;
        for (const c of nameProgCounter.values()) if (c > 1) dupNameProg++;
        let inconsistentProgs = 0;
        for (const s of progVariants.values()) if (s.size > 1) inconsistentProgs++;
        let inconsistentDivs = 0;
        for (const s of divVariants.values()) if (s.size > 1) inconsistentDivs++;

        const dq = {
            raw_rows: rawRows.length,
            valid_rows: students.length,
            skipped_rows: skipped,
            unique_adm: admCounter.size,
            unique_enr: enrCounter.size,
            col_present: colPresent,
            filled_counts: filledCounts,
            missing_counts: missingCounts,
            invalid_cgpa: invalidCgpa,
            invalid_year: invalidYear,
            dup_adm_ids: dupAdmIds,
            dup_adm_extra: dupAdmExtra,
            dup_enr_ids: dupEnrIds,
            dup_enr_extra: dupEnrExtra,
            dup_name_prog: dupNameProg,
            inconsistent_progs: inconsistentProgs,
            inconsistent_divs: inconsistentDivs,
            cgpa_div_mismatch: cgpaDivMismatch,
            issues,
        };
        return { students, dq };
    }

    function computeGroupStats(scores) {
        const v = scores.slice().sort((a, b) => a - b);
        const n = v.length;
        const mean = fmean(v);
        const [q1, median, q3] = quartilesInclusive(v);
        const iqr = q3 - q1;

        let varSum = 0;
        for (let i = 0; i < n; i++) {
            const d = v[i] - mean;
            varSum += d * d;
        }
        const variance = n > 0 ? varSum / n : 0;
        const std = Math.sqrt(variance);
        const cv = mean > 1e-9 ? (100.0 * std) / mean : 0.0;
        const low = v[0];
        const top = v[n - 1];
        const rng = top - low;

        const pos = v.filter((x) => x > 0.0);
        const geom_mean = pos.length ? Math.exp(fmean(pos.map((x) => Math.log(x)))) : 0.0;
        const harm_mean = pos.length ? pos.length / pos.reduce((acc, x) => acc + 1.0 / x, 0) : 0.0;
        const rms = Math.sqrt(fmean(v.map((x) => x * x)));
        const kTrim = Math.floor(n * 0.10);
        const trim_mean = n >= 5 && kTrim > 0 ? fmean(v.slice(kTrim, n - kTrim)) : mean;
        const midrange = 0.5 * (low + top);
        const midhinge = 0.5 * (q1 + q3);
        const trimean = 0.25 * (q1 + 2.0 * median + q3);

        const absMed = v.map((x) => Math.abs(x - median)).sort((a, b) => a - b);
        const mad = medianSorted(absMed);
        const aad = fmean(v.map((x) => Math.abs(x - mean)));

        const p10 = percentileSorted(v, 10.0);
        const p90 = percentileSorted(v, 90.0);
        const p95 = percentileSorted(v, 95.0);
        const p99 = percentileSorted(v, 99.0);

        let skew = 0.0, kurt = 0.0;
        if (std > 1e-9) {
            let s3 = 0, s4 = 0;
            for (let i = 0; i < n; i++) {
                const z = (v[i] - mean) / std;
                s3 += z * z * z;
                s4 += z * z * z * z;
            }
            skew = s3 / n;
            kurt = s4 / n - 3.0;
        }

        let gini = 0.0;
        if (mean > 1e-9 && n > 1) {
            let gSum = 0;
            for (let i = 0; i < n; i++) gSum += (2 * i - n + 1) * v[i];
            gini = gSum / (n * n * mean);
        }

        const counts = bandCounts(v);
        let entropy = 0.0;
        for (const c of counts) {
            if (c > 0) {
                const p = c / n;
                entropy -= p * Math.log2(p);
            }
        }

        const freq = new Map();
        for (let i = 0; i < n; i++) {
            freq.set(v[i], (freq.get(v[i]) || 0) + 1);
        }
        let mode_val = v[0], mode_cnt = 0;
        for (const [val, cnt] of freq.entries()) {
            if (cnt > mode_cnt || (cnt === mode_cnt && val > mode_val)) {
                mode_val = val;
                mode_cnt = cnt;
            }
        }
        const unique = freq.size;
        let tiedCount = 0;
        for (const cnt of freq.values()) if (cnt > 1) tiedCount += cnt;
        const ties_pct = (100.0 * tiedCount) / n;

        const lo_fence = q1 - 1.5 * iqr;
        const hi_fence = q3 + 1.5 * iqr;
        let outliers = 0, ge8c = 0, ge9c = 0, lt6c = 0;
        for (let i = 0; i < n; i++) {
            const x = v[i];
            if (x < lo_fence || x > hi_fence) outliers++;
            if (x >= 8.0) ge8c++;
            if (x >= 9.0) ge9c++;
            if (x < 6.0) lt6c++;
        }

        return {
            v,
            uniq: Array.from(freq.keys()).sort((a, b) => a - b),
            n,
            unique,
            ties_pct,
            mean,
            geom_mean,
            harm_mean,
            rms,
            trim_mean,
            midrange,
            midhinge,
            trimean,
            q1,
            median,
            q3,
            iqr,
            p10,
            p90,
            p95,
            p99,
            std,
            var: variance,
            cv,
            mad,
            aad,
            skew,
            kurt,
            gini,
            entropy,
            mode_val,
            mode_cnt,
            lo_fence,
            hi_fence,
            outliers,
            ge8: (100.0 * ge8c) / n,
            ge9: (100.0 * ge9c) / n,
            lt6: (100.0 * lt6c) / n,
            top,
            low,
            range: rng,
        };
    }

    function analyze(students) {
        const total = students.length;
        const progGroups = new Map();
        const gradGroups = new Map();
        const qualGroups = new Map();
        const divGroups = new Map();

        for (const s of students) {
            if (!progGroups.has(s.prog)) progGroups.set(s.prog, []);
            progGroups.get(s.prog).push(s);

            if (s.grad_key !== null) {
                const gk = `${s.grad_key[0]}-${String(s.grad_key[1]).padStart(2, "0")}|${s.grad_label}`;
                if (!gradGroups.has(gk)) gradGroups.set(gk, { key: s.grad_key, label: s.grad_label, items: [] });
                gradGroups.get(gk).items.push(s);
            }

            if (!qualGroups.has(s.qual)) qualGroups.set(s.qual, []);
            qualGroups.get(s.qual).push(s);

            if (!divGroups.has(s.div)) divGroups.set(s.div, []);
            divGroups.get(s.div).push(s);
        }

        function buildBucket(items) {
            const g = computeGroupStats(items.map((x) => x.cgpa));
            g.share_pct = (100.0 * g.n) / total;
            const divCounts = new Map();
            const qualCounts = new Map();
            let distN = 0, firstN = 0;
            for (const x of items) {
                divCounts.set(x.div, (divCounts.get(x.div) || 0) + 1);
                qualCounts.set(x.qual, (qualCounts.get(x.qual) || 0) + 1);
                const dl = x.div.toLowerCase();
                if (dl.includes("distinction")) distN++;
                if (dl.includes("first") || dl.includes("1st")) firstN++;
            }
            g.div_counts = Array.from(divCounts.entries()).sort((a, b) => b[1] - a[1]);
            g.qual_counts = Array.from(qualCounts.entries()).sort((a, b) => b[1] - a[1]);
            g.top3 = items.slice().sort((a, b) => (b.cgpa !== a.cgpa ? b.cgpa - a.cgpa : cmpStudentId(a, b))).slice(0, 3);
            g.dist_pct = (100.0 * distN) / g.n;
            g.first_pct = (100.0 * firstN) / g.n;
            return g;
        }

        const progs = {};
        for (const [p, items] of progGroups.entries()) progs[p] = buildBucket(items);

        const grads = {};
        const gradOrder = [];
        const sortedGrads = Array.from(gradGroups.values()).sort((a, b) =>
            a.key[0] !== b.key[0] ? a.key[0] - b.key[0] : a.key[1] - b.key[1]
        );
        for (const entry of sortedGrads) {
            const b = buildBucket(entry.items);
            b.sort_key = entry.key;
            grads[entry.label] = b;
            gradOrder.push(entry.label);
        }

        const quals = {};
        for (const [q, items] of qualGroups.entries()) quals[q] = buildBucket(items);

        const divs = {};
        for (const [d, items] of divGroups.entries()) divs[d] = buildBucket(items);

        let prevN = null;
        for (const lbl of gradOrder) {
            const curN = grads[lbl].n;
            grads[lbl].yoy_pct = prevN !== null && prevN > 0 ? (100.0 * (curN - prevN)) / prevN : null;
            prevN = curN;
        }

        let hhi = 0;
        for (const t of Object.values(progs)) hhi += t.share_pct * t.share_pct;

        const yrXs = [];
        const yrYs = [];
        for (const s of students) {
            if (s.grad_key !== null) {
                yrXs.push(s.grad_key[0] + Math.max(0, s.grad_key[1] - 1) / 12.0);
                yrYs.push(s.cgpa);
            }
        }
        const yearCgpaR = pearson(yrXs, yrYs);

        const progMeans = Object.values(progs).map((t) => t.mean).sort((a, b) => a - b);
        const progTops = Object.values(progs).map((t) => t.top).sort((a, b) => a - b);
        const numProgs = Object.keys(progs).length;

        for (const s of students) {
            const t = progs[s.prog];
            const cg = s.cgpa;
            const left = bisectLeft(t.v, cg);
            const upto = bisectRight(t.v, cg);
            const n = t.n;
            const ahead = n - upto;
            const tied = upto - left - 1;
            const below = left;
            const pct = (100.0 * upto) / n;
            const z = t.std > 1e-9 ? (cg - t.mean) / t.std : 0.0;
            const mod_z = t.mad > 1e-9 ? (0.67448975 * (cg - t.median)) / t.mad : 0.0;
            const norm_cdf = 50.0 * (1.0 + erf(z / Math.SQRT2));
            const t_score = 50.0 + 10.0 * z;
            const iq_eq = 100.0 + 15.0 * z;
            const stanine = Math.max(1, Math.min(9, Math.floor(2.0 * z + 5.5)));
            const decile = Math.min(10, Math.max(1, Math.ceil(pct / 10.0)));
            const quartile = cg >= t.q3 ? 4 : cg >= t.median ? 3 : cg >= t.q1 ? 2 : 1;

            const dense_rank = t.uniq.length - bisectRight(t.uniq, cg) + 1;
            const rev_rank = left + 1;
            const minmax = t.range > 1e-9 ? ((cg - t.low) / t.range) * 100.0 : 100.0;
            const ratio_mean = t.mean > 1e-9 ? cg / t.mean : 0.0;
            const tukey = cg > t.hi_fence ? "High Outlier" : cg < t.lo_fence ? "Low Outlier" : "Normal";

            let year_rank = null, year_n = 0;
            if (s.grad_label && grads[s.grad_label]) {
                const gt = grads[s.grad_label];
                const gUpto = bisectRight(gt.v, cg);
                year_rank = gt.n - gUpto + 1;
                year_n = gt.n;
            }

            const qt = quals[s.qual];
            const qUpto = bisectRight(qt.v, cg);
            const qual_rank = qt.n - qUpto + 1;
            const qual_n = qt.n;

            const dt = divs[s.div];
            const dUpto = bisectRight(dt.v, cg);
            const div_rank = dt.n - dUpto + 1;
            const div_n = dt.n;

            Object.assign(s, {
                rank: ahead + 1,
                dense_rank,
                rev_rank,
                ahead,
                tied,
                below,
                pct,
                ahead_pct: (100.0 * ahead) / n,
                z,
                mod_z,
                t_score,
                iq_eq,
                stanine,
                norm_cdf,
                decile,
                quartile,
                dev_mean: cg - t.mean,
                dev_med: cg - t.median,
                ratio_mean,
                minmax,
                gap_top: t.top - cg,
                gap_low: cg - t.low,
                gap_p90: t.p90 - cg,
                next: upto < n ? t.v[upto] : null,
                prev: left > 0 ? t.v[left - 1] : null,
                tukey,
                beats_progs: bisectLeft(progMeans, cg),
                top_in_progs: bisectRight(progTops, cg),
                num_progs: numProgs,
                year_rank,
                year_n,
                qual_rank,
                qual_n,
                div_rank,
                div_n,
            });
        }

        const zs = students.map((s) => Number(s.z.toFixed(9))).sort((a, b) => a - b);
        const rawCgs = students.map((s) => s.cgpa).sort((a, b) => a - b);
        for (const s of students) {
            const zUpto = bisectRight(zs, Number(s.z.toFixed(9)));
            const rUpto = bisectRight(rawCgs, s.cgpa);
            Object.assign(s, {
                overall: total - zUpto + 1,
                overall_pct: (100.0 * zUpto) / total,
                raw_overall: total - rUpto + 1,
                raw_overall_pct: (100.0 * rUpto) / total,
                total,
            });
        }

        return {
            progs,
            grads,
            grad_order: gradOrder,
            quals,
            divs,
            all: computeGroupStats(students.map((s) => s.cgpa)),
            hhi,
            year_cgpa_r: yearCgpaR,
        };
    }

    function searchStudents(students, query) {
        const q = normSpace(query);
        if (!q) return [];
        const qUp = q.toUpperCase();
        const exact = students.filter((s) => s.adm === qUp || (s.enr && s.enr === qUp));
        if (exact.length) return exact.sort(cmpStudentId);

        const qLo = q.toLowerCase();
        return students
            .filter((s) => s.name.toLowerCase().includes(qLo) || s.adm.includes(qUp) || (s.enr && s.enr.includes(qUp)))
            .sort(cmpStudentId);
    }

    function hlink(label, topic) {
        return `<button type="button" class="hlink" data-help="${esc(topic)}">${esc(label)}</button>`;
    }

    function fmtSign(val, decimals = 2) {
        const s = val.toFixed(decimals);
        return val >= 0 ? `+${s}` : s;
    }

    function renderKV(pairs) {
        return pairs
            .map(([label, topic, val, color]) => {
                const keyHtml = topic ? hlink(label, topic) : esc(label);
                return `<div class="kv-row"><span class="kv-key">${keyHtml}</span><span class="kv-val font-mono-num" style="color:${color}">${esc(val)}</span></div>`;
            })
            .join("");
    }

    function renderHBarChart(rows, maxVal, highlightIdx = null) {
        if (!rows.length) {
            return `<div class="text-xs text-[#64748b] py-2">No data available.</div>`;
        }
        const denom = maxVal > 0 ? maxVal : 1.0;
        const body = rows
            .map(([label, val, valText, color], i) => {
                const isHi = i === highlightIdx;
                const pct = Math.max(0, Math.min(100, (val / denom) * 100));
                const lblColor = isHi ? "#38bdf8" : "#cbd5e1";
                const barColor = isHi ? "#38bdf8" : color;
                const valColor = isHi ? "#38bdf8" : "#94a3b8";
                const weight = isHi ? "font-bold" : "";
                return `
            <div class="hbar-row">
              <div class="truncate text-left ${weight}" style="color:${lblColor}" title="${esc(label)}">${esc(label)}</div>
              <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${barColor}"></div></div>
              <div class="font-mono-num text-right whitespace-nowrap ${weight}" style="color:${valColor}">${esc(valText)}</div>
            </div>`;
            })
            .join("");
        return `<div class="hbar-chart">${body}</div>`;
    }

    function renderBoxplot(t, studentCgpa = null) {
        const lo = t.low;
        const hi = t.top;
        const span = hi - lo;
        const posPct = (val) => (span <= 1e-9 ? 50 : Math.max(0, Math.min(100, ((val - lo) / span) * 100)));

        const pQ1 = posPct(t.q1);
        const pMed = posPct(t.median);
        const pQ3 = posPct(t.q3);
        const pMean = posPct(t.mean);
        const markerVal = studentCgpa !== null ? studentCgpa : t.mean;
        const markerPct = posPct(markerVal);
        const markerColor = studentCgpa !== null ? "#38bdf8" : "#4ade80";
        const markerLabel = studentCgpa !== null ? `YOU ${studentCgpa.toFixed(2)}` : `Mean ${t.mean.toFixed(2)}`;

        return `
        <div class="pt-1 pb-1">
          <svg viewBox="0 0 400 54" class="w-full h-14 overflow-visible" preserveAspectRatio="none">
            <!-- Whisker line -->
            <line x1="6" y1="18" x2="394" y2="18" stroke="#64748b" stroke-width="2" />
            <!-- Min / Max ticks -->
            <line x1="6" y1="10" x2="6" y2="26" stroke="#94a3b8" stroke-width="2" />
            <line x1="394" y1="10" x2="394" y2="26" stroke="#94a3b8" stroke-width="2" />
            <!-- IQR Box -->
            <rect x="${6 + (pQ1 / 100) * 388}" y="8" width="${Math.max(2, ((pQ3 - pQ1) / 100) * 388)}" height="20" fill="#3b82f6" />
            <!-- Median line -->
            <line x1="${6 + (pMed / 100) * 388}" y1="6" x2="${6 + (pMed / 100) * 388}" y2="30" stroke="#facc15" stroke-width="3" />
            <!-- Mean / You triangle -->
            <polygon points="${6 + (markerPct / 100) * 388},32 ${1 + (markerPct / 100) * 388},41 ${11 + (markerPct / 100) * 388},41" fill="${markerColor}" />
          </svg>
          <div class="flex items-center justify-between text-[11px] font-mono-num -mt-1">
            <span style="color:${markerColor}" class="font-bold">&#9650; ${esc(markerLabel)}</span>
            <span class="text-[#94a3b8]">IQR ${t.iqr.toFixed(2)}</span>
          </div>
          <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#94a3b8] font-mono-num mt-1.5 pt-1.5 border-t border-[#1f2532]">
            <span>Low <b class="text-[#e2e8f0]">${lo.toFixed(2)}</b></span>
            <span>Q1 <b class="text-[#e2e8f0]">${t.q1.toFixed(2)}</b></span>
            <span>Med <b class="text-[#facc15]">${t.median.toFixed(2)}</b></span>
            <span>Q3 <b class="text-[#e2e8f0]">${t.q3.toFixed(2)}</b></span>
            <span>Top <b class="text-[#e2e8f0]">${hi.toFixed(2)}</b></span>
          </div>
        </div>`;
    }

    function renderSplitAndZRuler(segments, z = null, actualPct = null, normCdf = null) {
        const total = segments.reduce((a, s) => a + s[1], 0) || 1;
        const barHtml = segments
            .map(([, count, color]) => {
                const w = (count / total) * 100;
                return w > 0 ? `<div style="width:${w.toFixed(2)}%;background:${color};height:100%"></div>` : "";
            })
            .join("");

        const legendHtml = segments
            .map(([label, count, color]) => {
                const pct = (100.0 * count) / total;
                return `
            <div class="flex items-center justify-between text-xs py-0.5">
              <span class="flex items-center gap-2 text-[#e2e8f0]">
                <span class="inline-block w-2.5 h-2.5 shrink-0" style="background:${color}"></span>
                ${esc(label)}
              </span>
              <span class="font-mono-num">
                <b class="text-[#f8fafc]">${count}</b>
                <span class="text-[#94a3b8] ml-1">(${pct.toFixed(1)}%)</span>
              </span>
            </div>`;
            })
            .join("");

        let zHtml = `<div class="text-xs text-[#64748b] mt-3 pt-2 border-t border-[#1f2532]">Search Name / Admission Number / Enrollment Number for Z-ruler.</div>`;
        if (z !== null) {
            const clamped = Math.max(-3.0, Math.min(3.0, z));
            const pctPos = ((clamped + 3.0) / 6.0) * 100;
            const cdfLine = actualPct !== null && normCdf !== null
                ? `<div class="text-[11px] text-[#94a3b8] font-mono-num mt-1">Actual <b class="text-[#e2e8f0]">${actualPct.toFixed(1)}%</b> vs Gaussian CDF <b class="text-[#e2e8f0]">${normCdf.toFixed(1)}%</b></div>`
                : "";
            zHtml = `
          <div class="mt-3 pt-2.5 border-t border-[#1f2532]">
            <div class="relative h-5 flex items-center">
              <div class="w-full h-1 bg-[#334155]"></div>
              <div class="absolute left-0 top-1 h-3 w-0.5 bg-[#64748b]"></div>
              <div class="absolute left-1/2 top-0.5 h-4 w-0.5 bg-[#facc15] -translate-x-1/2"></div>
              <div class="absolute right-0 top-1 h-3 w-0.5 bg-[#64748b]"></div>
              <div class="absolute top-0.5 h-4 w-2 bg-[#38bdf8] -translate-x-1/2" style="left:${pctPos.toFixed(2)}%"></div>
            </div>
            <div class="flex items-center justify-between text-[11px] font-mono-num text-[#64748b]">
              <span>-3</span>
              <span>0</span>
              <span class="text-[#38bdf8] font-bold">Z = ${fmtSign(z, 2)}</span>
              <span>+3</span>
            </div>
            ${cdfLine}
          </div>`;
        }

        return `
        <div>
          <div class="w-full h-3.5 flex bg-[#232936] overflow-hidden mb-2">${barHtml}</div>
          <div>${legendHtml}</div>
          ${zHtml}
        </div>`;
    }

    function renderYearSparkline(gradStats, gradOrder, yearCgpaR) {
        if (!gradOrder.length) {
            return `<div class="text-xs text-[#64748b]">No Passed Out Year column found in CSV.</div>`;
        }
        const means = gradOrder.map((lbl) => gradStats[lbl].mean);
        const lo = Math.min(...means);
        const hi = Math.max(...means);
        const span = hi - lo;

        const peakY = gradOrder.reduce((a, b) => (gradStats[b].n > gradStats[a].n ? b : a));
        const lowY = gradOrder.reduce((a, b) => (gradStats[b].n < gradStats[a].n ? b : a));
        const bestY = gradOrder.reduce((a, b) => (gradStats[b].mean > gradStats[a].mean ? b : a));
        const rTxt = yearCgpaR === null ? "N/A" : fmtSign(yearCgpaR, 3);

        const barCount = means.length;
        const barW = Math.max(8, Math.floor(360 / Math.max(barCount, 1)) - 4);
        const gap = 4;
        const totalW = barCount * (barW + gap);
        const barsSvg = means
            .map((m, i) => {
                const norm = span <= 1e-9 ? 0.5 : (m - lo) / span;
                const h = Math.max(6, Math.round(norm * 36 + 8));
                const x = i * (barW + gap);
                const y = 46 - h;
                return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="#38bdf8"><title>${esc(gradOrder[i])}: ${m.toFixed(2)}</title></rect>`;
            })
            .join("");

        return `
        <div class="space-y-1.5 text-xs">
          <div class="flex items-end gap-3">
            <span class="text-[#94a3b8] shrink-0">Avg CGPA Trend</span>
            <svg viewBox="0 0 ${Math.max(60, totalW)} 48" class="h-12 flex-1 max-w-md" preserveAspectRatio="none">${barsSvg}</svg>
          </div>
          <div class="font-mono-num text-[#94a3b8]">
            ${esc(gradOrder[0])} .. ${esc(gradOrder[gradOrder.length - 1])}
            <span class="mx-1.5 text-[#334155]">|</span>
            ${hlink("Pearson r", "pearson")} = <b class="text-[#facc15]">${esc(rTxt)}</b>
          </div>
          <div class="font-mono-num text-[#cbd5e1]">
            Peak: <b>${esc(peakY)}</b> (N=${gradStats[peakY].n})
            <span class="mx-1.5 text-[#334155]">|</span>
            Low: <b>${esc(lowY)}</b> (N=${gradStats[lowY].n})
          </div>
          <div class="font-mono-num text-[#4ade80]">
            Best Average: <b>${esc(bestY)}</b> (${gradStats[bestY].mean.toFixed(2)})
            <span class="mx-1.5 text-[#334155]">|</span>
            Range: ${lo.toFixed(2)}..${hi.toFixed(2)}
          </div>
        </div>`;
    }

    function renderHelpCard(topicKey) {
        const entry = HELP_MAP[topicKey];
        if (!entry) return "";
        const [, title, simple, example, howToRead, why] = entry;
        const isMonoBlock = topicKey === "math_notations";
        return `
        <div class="space-y-4">
          <h2 class="text-base font-bold text-[#38bdf8] m-0">${esc(title)}</h2>
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-[#4ade80] mb-1">In simple words</div>
            <div class="${isMonoBlock ? "font-mono-num text-[11.5px] whitespace-pre-wrap bg-[#111318] border border-[#2a3140] p-2.5" : "text-[#e2e8f0]"}">${esc(simple)}</div>
          </div>
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-[#facc15] mb-1">Classroom example</div>
            <div class="text-[#cbd5e1]">${esc(example)}</div>
          </div>
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-[#a78bfa] mb-1">How to read the number</div>
            <div class="text-[#cbd5e1]">${esc(howToRead)}</div>
          </div>
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-[#fb7185] mb-1">Why it matters here</div>
            <div class="text-[#94a3b8]">${esc(why)}</div>
          </div>
        </div>`;
    }

    const SWARM_PREF_KEY = "cgpa_swarm_enabled";

    function isBigScreen() {
        return window.matchMedia("(min-width: 1024px)").matches &&
            !window.matchMedia("(pointer: coarse) and (hover: none)").matches;
    }

    function getInitialSwarmEnabled() {
        try {
            const saved = localStorage.getItem(SWARM_PREF_KEY);
            if (saved === "true") return true;
            if (saved === "false") return false;
        } catch {}
        return isBigScreen();
    }

    const state = {
        students: [],
        swarmEnabled: getInitialSwarmEnabled(),
        data: null,
        dq: null,
        datasetName: "Sample CSV",
        isSample: true,
        activeTab: "tab-1",
        currentStudent: null,
        progSortIdx: 3,
        progSortDesc: true,
        progFilter: "",
        progNames: [],
        selectedProg: null,
        topperModeIdx: 0,
        topSortCol: "cgpa",
        topSortDesc: true,
        topFilter: "",
        topperRows: [],
        selectedTopIdx: 0,
        compareList: [],
        cmpSortCol: "cgpa",
        cmpSortDesc: true,
        selectedCmpIdx: 0,
        guideFilter: "",
        guideKeys: HELP_LIST.map((x) => x[0]),
        selectedGuideIdx: 0,
        matchModalState: null,
    };

    function showToast(msg) {
        const container = document.getElementById("toast-container");
        const el = document.createElement("div");
        el.className = "toast-item";
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => {
            el.remove();
        }, 2600);
    }

    function openHelpModal(topicKey) {
        if (!HELP_MAP[topicKey]) return;
        document.getElementById("help-modal-body").innerHTML = renderHelpCard(topicKey);
        document.getElementById("help-modal").classList.remove("hidden");
    }

    function closeHelpModal() {
        document.getElementById("help-modal").classList.add("hidden");
    }

    function openMatchModal(query, matches, targetMode) {
        state.matchModalState = { query, matches, targetMode, selectedIdx: 0 };
        const hint = targetMode === "compare" ? "Enter to add to Compare" : "Enter to open | [c] add to Compare";
        document.getElementById("match-title").innerHTML =
            `<b class="text-[#38bdf8]">${matches.length} matches for '${esc(query)}'</b> <span class="text-[#94a3b8]">(sorted by Enrollment / last-6 ID) | ${hint}</span>`;
        document.getElementById("match-open").textContent = targetMode === "compare" ? "Add" : "Open";
        document.getElementById("match-cmp").classList.toggle("hidden", targetMode === "compare");
        document.activeElement?.blur();
        renderMatchModalRows();
        document.getElementById("match-modal").classList.remove("hidden");
    }

    function renderMatchModalRows() {
        const m = state.matchModalState;
        if (!m) return;
        const tbody = document.querySelector("#match-table tbody");
        tbody.innerHTML = m.matches
            .map(
                (s, i) => `
          <tr data-idx="${i}" class="${i === m.selectedIdx ? "selected" : ""}">
            <td class="font-mono-num">${esc(s.enr || "-")}</td>
            <td class="font-mono-num">${esc(s.adm)}</td>
            <td class="font-medium text-[#f8fafc]">${esc(s.name)}</td>
            <td>${esc(s.prog)}</td>
            <td>${esc(s.grad_label || "-")}</td>
            <td class="num font-mono-num font-bold text-[#38bdf8]">${s.cgpa.toFixed(2)}</td>
          </tr>`
            )
            .join("");
    }

    function closeMatchModal() {
        state.matchModalState = null;
        document.getElementById("match-modal").classList.add("hidden");
    }

    function confirmMatchModal(modeOverride = null) {
        const m = state.matchModalState;
        if (!m || m.selectedIdx < 0 || m.selectedIdx >= m.matches.length) return;
        const student = m.matches[m.selectedIdx];
        const mode = modeOverride || m.targetMode;
        closeMatchModal();
        if (mode === "compare") {
            addToCompare(student);
            switchTab("tab-5");
        } else {
            switchTab("tab-1");
            showStudent(student);
            triggerSwarmIfEnabled({ targets: ["#tab-1"] });
        }
    }

    function normalizeCsvUrl(rawUrl) {
        const trimmed = rawUrl.trim();
        if (!trimmed) throw new Error("Enter a CSV URL.");
        let parsed;
        try {
            parsed = new URL(trimmed);
        } catch {
            throw new Error("Invalid URL format. Include https://");
        }
        if (parsed.protocol !== "https:") {
            throw new Error("Only public https:// URLs are supported.");
        }
        const host = parsed.hostname.toLowerCase();
        if (
            host === "localhost" ||
            host === "127.0.0.1" ||
            host === "::1" ||
            host.endsWith(".local") ||
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
        ) {
            throw new Error("Local or private network URLs cannot be fetched from the browser.");
        }

        if (host === "github.com") {
            const m = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
            if (m) {
                return {
                    fetchUrl: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`,
                    label: m[3].split("/").pop() || "github.csv",
                };
            }
        }

        if (host === "docs.google.com" && parsed.pathname.includes("/spreadsheets/d/")) {
            const m = parsed.pathname.match(/\/spreadsheets\/d\/([^/]+)/);
            if (m) {
                const gid = parsed.searchParams.get("gid") || (parsed.hash.match(/gid=(\d+)/)?.[1] ?? "0");
                return {
                    fetchUrl: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${encodeURIComponent(gid)}`,
                    label: "Google Sheet",
                };
            }
        }

        const tail = parsed.pathname.split("/").filter(Boolean).pop() || host;
        return { fetchUrl: parsed.href, label: decodeURIComponent(tail).slice(0, 28) };
    }

    function closeUrlModal() {
        document.getElementById("url-modal").classList.add("hidden");
    }

    async function fetchCsvFromUrl(rawUrl, fromModal = true) {
        const status = document.getElementById("url-status");
        const btn = document.getElementById("url-fetch-btn");
        let target;
        try {
            target = normalizeCsvUrl(rawUrl);
        } catch (err) {
            if (fromModal) {
                status.textContent = err.message;
                status.className = "text-xs min-h-[18px] text-[#f87171]";
            } else {
                showToast(err.message);
            }
            return;
        }

        if (fromModal) {
            btn.disabled = true;
            btn.textContent = "Loading...";
            status.textContent = `Fetching ${target.fetchUrl} ...`;
            status.className = "text-xs min-h-[18px] text-[#38bdf8] font-mono-num break-all";
        }

        try {
            const resp = await fetch(target.fetchUrl, { mode: "cors" });
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status} ${resp.statusText || ""}`.trim());
            }
            const text = await resp.text();
            if (!text.trim()) throw new Error("Fetched file is empty.");
            const ok = loadDataset(text, target.label, false);
            if (ok) {
                if (fromModal) closeUrlModal();
            } else if (fromModal) {
                status.textContent = "Loaded file did not contain a valid CGPA CSV table.";
                status.className = "text-xs min-h-[18px] text-[#f87171]";
            }
        } catch (err) {
            const msg = err?.name === "TypeError"
                ? "Could not fetch the data. Check your connection and reload the page."
                : `Failed to load CSV: ${err.message}`;
            if (fromModal) {
                status.textContent = msg;
                status.className = "text-xs min-h-[18px] text-[#f87171]";
            } else {
                showToast(msg);
            }
        } finally {
            if (fromModal) {
                btn.disabled = false;
                btn.textContent = "Fetch";
            }
        }
    }

    function switchTab(tabId) {
        state.activeTab = tabId;
        document.querySelectorAll("#tabs-nav .tab-btn").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.tab === tabId);
        });
        document.querySelectorAll(".tab-pane").forEach((pane) => {
            pane.classList.toggle("active", pane.id === tabId);
        });
    }

    function showDatasetOverview(error = null) {
        if (!state.data) return;
        state.currentStudent = null;
        const t = state.data.all;
        const stats = state.data.progs;
        const bar = document.getElementById("student-bar");
        document.getElementById("btn-ov-reset").classList.add("hidden");

        if (error) {
            bar.innerHTML = `<span class="font-bold text-[#f87171]">${esc(error)}</span>`;
        } else {
            bar.innerHTML = `<span class="text-[#94a3b8]">Dataset Overview — Search by Name, Admission Number, or Enrollment Number above.</span>`;
        }

        document.getElementById("kpi-cgpa").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("MEAN", "mean")} / ${hlink("MEDIAN", "median")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#38bdf8]">${t.mean.toFixed(2)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Median ${t.median.toFixed(2)}</span></div>`;

        document.getElementById("kpi-rank").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("STUDENTS (N)", "sample_size")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#4ade80]">${t.n}</b> <span class="text-xs text-[#94a3b8] ml-1.5">${Object.keys(stats).length} programmes</span></div>`;

        document.getElementById("kpi-z").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("Std / CV", "std")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#facc15]">${t.std.toFixed(2)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">CV ${t.cv.toFixed(1)}%</span></div>`;

        document.getElementById("kpi-overall").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("Skew", "skew")} / ${hlink("Kurt", "kurt")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#a78bfa]">${fmtSign(t.skew, 2)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Kurt ${fmtSign(t.kurt, 2)}</span></div>`;

        document.getElementById("kpi-cross").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("Gini", "gini")} / ${hlink("HHI", "hhi")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#fb7185]">${t.gini.toFixed(3)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">HHI ${state.data.hhi.toFixed(0)}</span></div>`;

        const counts = bandCounts(t.v);
        const maxC = Math.max(...counts, 1);
        const bandRows = BANDS.map(([, , label], i) => [
            label,
            counts[i],
            `${counts[i]} (${((100.0 * counts[i]) / t.n).toFixed(1)}%)`,
            "#60a5fa",
        ]);
        document.getElementById("bands-panel").innerHTML = renderHBarChart(bandRows, maxC);
        document.getElementById("box-panel").innerHTML = renderBoxplot(t);

        const cmpRows = [
            ["Top", t.top, t.top.toFixed(2), "#4ade80"],
            ["P90", t.p90, t.p90.toFixed(2), "#38bdf8"],
            ["Median", t.median, t.median.toFixed(2), "#facc15"],
            ["Mean", t.mean, t.mean.toFixed(2), "#a78bfa"],
        ];
        document.getElementById("compare-panel").innerHTML = renderHBarChart(cmpRows, 10.0);

        const topQ = t.v.filter((x) => x >= t.q3).length;
        const midQ = t.v.filter((x) => x >= t.q1 && x < t.q3).length;
        const botQ = t.n - topQ - midQ;
        document.getElementById("split-panel").innerHTML = renderSplitAndZRuler([
            ["Top 25%", topQ, "#4ade80"],
            ["Middle 50%", midQ, "#38bdf8"],
            ["Bottom 25%", botQ, "#f87171"],
        ]);

        document.getElementById("user-math-title").textContent = "Dataset Statistics";
        document.getElementById("user-math-panel").innerHTML = renderKV([
            ["GM / HM", "alt_means", `${t.geom_mean.toFixed(2)} / ${t.harm_mean.toFixed(2)}`, "#e2e8f0"],
            ["RMS / Trimmed 10%", "alt_means", `${t.rms.toFixed(2)} / ${t.trim_mean.toFixed(2)}`, "#e2e8f0"],
            ["Trimean", "quartiles", `${t.trimean.toFixed(2)} (Midhinge ${t.midhinge.toFixed(2)})`, "#cbd5e1"],
            ["Var / IQR", "std", `${t.var.toFixed(3)} / ${t.iqr.toFixed(2)}`, "#facc15"],
            ["MAD / AAD", "mod_z", `${t.mad.toFixed(2)} / ${t.aad.toFixed(2)}`, "#cbd5e1"],
            ["P10 / P90", "percentile", `${t.p10.toFixed(2)} / ${t.p90.toFixed(2)}`, "#38bdf8"],
            ["P95 / P99", "percentile", `${t.p95.toFixed(2)} / ${t.p99.toFixed(2)}`, "#38bdf8"],
            ["Mode / H", "entropy", `${t.mode_val.toFixed(2)} (${t.mode_cnt}x) | ${t.entropy.toFixed(2)}b`, "#4ade80"],
            ["Unique / Ties", null, `${t.unique} / ${t.ties_pct.toFixed(1)}%`, "#cbd5e1"],
            ["Outliers", "outliers", `${t.outliers} (Tukey 1.5x IQR)`, "#fb7185"],
            [">=9% / >=8%", "thresholds", `${t.ge9.toFixed(1)}% / ${t.ge8.toFixed(1)}%`, "#4ade80"],
        ]);

        const progKeys = Object.keys(stats);
        const bestP = progKeys.reduce((a, b) => (stats[b].mean > stats[a].mean ? b : a));
        const worstP = progKeys.reduce((a, b) => (stats[b].mean < stats[a].mean ? b : a));
        const bigP = progKeys.reduce((a, b) => (stats[b].n > stats[a].n ? b : a));
        const smallP = progKeys.reduce((a, b) => (stats[b].n < stats[a].n ? b : a));

        document.getElementById("prog-mini-title").textContent = "Dataset Extremes";
        document.getElementById("prog-mini-panel").innerHTML = renderKV([
            ["Highest Average", "mean", `${stats[bestP].mean.toFixed(2)} (${bestP})`, "#4ade80"],
            ["Lowest Average", "mean", `${stats[worstP].mean.toFixed(2)} (${worstP})`, "#f87171"],
            ["Largest Programme", "sample_size", `N=${stats[bigP].n} (${bigP})`, "#38bdf8"],
            ["Smallest Programme", "sample_size", `N=${stats[smallP].n} (${smallP})`, "#facc15"],
        ]);
    }

    function showStudent(s) {
        state.currentStudent = s;
        const t = state.data.progs[s.prog];
        document.getElementById("btn-ov-reset").classList.remove("hidden");

        let verdict = "Lower half", vColor = "#f87171";
        if (s.ahead_pct < 10) { verdict = "Top 10%"; vColor = "#4ade80"; }
        else if (s.ahead_pct < 25) { verdict = "Top 25%"; vColor = "#38bdf8"; }
        else if (s.ahead_pct < 50) { verdict = "Upper half"; vColor = "#facc15"; }

        const parts = [s.adm];
        if (s.enr) parts.push(s.enr);
        parts.push(s.prog);
        if (s.qual !== "Unspecified") parts.push(s.qual);
        if (s.grad_label) parts.push(s.grad_label);
        if (s.div !== "Unspecified") parts.push(s.div);
        const outBadge = s.tukey !== "Normal" ? ` <span class="font-bold text-[#fb7185] ml-1">[${esc(s.tukey)}]</span>` : "";

        document.getElementById("student-bar").innerHTML =
            `<b class="text-[#f8fafc] text-[13px]">${esc(s.name)}</b> <span class="text-[#94a3b8] ml-1">${esc(parts.join(" | "))}</span> <b class="ml-2" style="color:${vColor}">${verdict}</b>${outBadge}`;

        document.getElementById("kpi-cgpa").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("CGPA", "cgpa")} (${(s.cgpa * 10).toFixed(1)}%)</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#38bdf8]">${s.cgpa.toFixed(2)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">${fmtSign(s.dev_mean, 2)} vs mean</span></div>`;

        document.getElementById("kpi-rank").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("PROGRAMME RANK", "rank")} / ${hlink("PERCENTILE", "percentile")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#4ade80]">#${s.rank}/${t.n}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Dense #${s.dense_rank} | P${s.pct.toFixed(1)}</span></div>`;

        document.getElementById("kpi-z").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("Z", "z_score")} / ${hlink("T / Stanine", "t_stanine")}</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#facc15]">${fmtSign(s.z, 2)}</b> <span class="text-xs text-[#94a3b8] ml-1.5">T ${s.t_score.toFixed(1)} | S${s.stanine}</span></div>`;

        document.getElementById("kpi-overall").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">${hlink("OVERALL", "z_score")} (Z / Raw)</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#a78bfa]">#${s.overall}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Raw #${s.raw_overall}/${s.total}</span></div>`;

        document.getElementById("kpi-cross").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">CROSS-PROGRAMME</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#fb7185]">${s.beats_progs}/${s.num_progs} avg</b> <span class="text-xs text-[#94a3b8] ml-1.5">#1 in ${s.top_in_progs}</span></div>`;

        const counts = bandCounts(t.v);
        const maxC = Math.max(...counts, 1);
        const hiIdx = bandIndex(s.cgpa);
        const bandRows = BANDS.map(([, , label], i) => [
            label,
            counts[i],
            `${counts[i]} (${((100.0 * counts[i]) / t.n).toFixed(1)}%)${i === hiIdx ? " <YOU" : ""}`,
            "#475569",
        ]);
        document.getElementById("bands-panel").innerHTML = renderHBarChart(bandRows, maxC, hiIdx);
        document.getElementById("box-panel").innerHTML = renderBoxplot(t, s.cgpa);

        const cmpRows = [
            ["You", s.cgpa, s.cgpa.toFixed(2), "#38bdf8"],
            ["Mean", t.mean, t.mean.toFixed(2), "#a78bfa"],
            ["Median", t.median, t.median.toFixed(2), "#facc15"],
            ["Top", t.top, t.top.toFixed(2), "#4ade80"],
        ];
        document.getElementById("compare-panel").innerHTML = renderHBarChart(cmpRows, 10.0, 0);

        document.getElementById("split-panel").innerHTML = renderSplitAndZRuler(
            [
                ["Above you", s.ahead, "#f87171"],
                ["Same as you", s.tied, "#facc15"],
                ["Below you", s.below, "#4ade80"],
            ],
            s.z,
            s.pct,
            s.norm_cdf
        );

        const nxt = s.next === null ? "Topper!" : `+${(s.next - s.cgpa).toFixed(2)} (${s.next.toFixed(2)})`;
        const prv = s.prev === null ? "Lowest" : `-${(s.cgpa - s.prev).toFixed(2)} (${s.prev.toFixed(2)})`;
        const yrRk = s.year_rank ? `#${s.year_rank}/${s.year_n}` : "N/A";

        document.getElementById("user-math-title").textContent = "Student Statistics";
        document.getElementById("user-math-panel").innerHTML = renderKV([
            ["Graduation / Qualification", "rank", `${yrRk} | #${s.qual_rank}/${s.qual_n}`, "#38bdf8"],
            ["Division / Reverse Rank", "rank", `#${s.div_rank}/${s.div_n} | Bottom #${s.rev_rank}`, "#cbd5e1"],
            ["Quartile / Decile", "quartiles", `Q${s.quartile} | Decile ${s.decile}/10`, "#4ade80"],
            ["Mod Z / IQ-eq", "mod_z", `${fmtSign(s.mod_z, 2)} | IQ-eq ${s.iq_eq.toFixed(0)}`, "#facc15"],
            ["Gaussian CDF vs Actual", "gauss", `${s.norm_cdf.toFixed(1)}% vs ${s.pct.toFixed(1)}%`, "#38bdf8"],
            ["Range Position", "cgpa", `${s.minmax.toFixed(1)}% of [Low..Top]`, "#cbd5e1"],
            ["vs Mean / Median", "median", `${fmtSign(s.dev_mean, 2)} / ${fmtSign(s.dev_med, 2)} (${s.ratio_mean.toFixed(3)}x)`, "#e2e8f0"],
            ["Next Up", null, nxt, "#4ade80"],
            ["Next Down", null, prv, "#f87171"],
            ["Gap to Top / P90", "percentile", `${s.gap_top.toFixed(2)} / ${fmtSign(s.gap_p90, 2)}`, "#a78bfa"],
            ["Tukey Fence", "outliers", s.tukey, s.tukey !== "Normal" ? "#fb7185" : "#94a3b8"],
        ]);

        document.getElementById("prog-mini-title").textContent = "Programme Statistics";
        document.getElementById("prog-mini-panel").innerHTML = renderKV([
            ["Programme", null, s.prog, "#f8fafc"],
            ["Means", "alt_means", `GM ${t.geom_mean.toFixed(2)} | HM ${t.harm_mean.toFixed(2)} | RMS ${t.rms.toFixed(2)}`, "#e2e8f0"],
            ["Spread", "std", `Std ${t.std.toFixed(2)} | IQR ${t.iqr.toFixed(2)} | MAD ${t.mad.toFixed(2)}`, "#facc15"],
            ["Shape", "skew", `Skew ${fmtSign(t.skew, 2)} | Kurt ${fmtSign(t.kurt, 2)} | Gini ${t.gini.toFixed(3)}`, "#a78bfa"],
            ["Mode / H", "entropy", `${t.mode_val.toFixed(2)} (${t.mode_cnt}x) | H ${t.entropy.toFixed(2)}b`, "#4ade80"],
        ]);
    }

    function rebuildProgTable(keepProg = null) {
        if (!state.data) return;
        const stats = state.data.progs;
        const q = state.progFilter.trim().toLowerCase();
        const pool = Object.keys(stats).filter((p) => !q || p.toLowerCase().includes(q));
        const [keyName, colLabel] = PROG_SORT_COLS[state.progSortIdx];

        pool.sort((a, b) => {
            let cmp = 0;
            if (keyName === "prog") cmp = a.toLowerCase().localeCompare(b.toLowerCase());
            else {
                cmp = stats[a][keyName] - stats[b][keyName];
                if (cmp === 0) cmp = a.toLowerCase().localeCompare(b.toLowerCase());
            }
            return state.progSortDesc ? -cmp : cmp;
        });
        state.progNames = pool;

        const arrow = state.progSortDesc ? "\u25BE" : "\u25B4";
        document.getElementById("prog-bar").innerHTML =
            `<b class="text-[#38bdf8]">${pool.length}/${Object.keys(stats).length}</b> programmes <span class="mx-1.5 text-[#334155]">|</span> Sort: <b class="text-[#38bdf8]">${esc(colLabel)} ${arrow}</b> <span class="mx-1.5 text-[#334155]">|</span> ${hlink("HHI", "hhi")} ${state.data.hhi.toFixed(0)}`;

        if (keepProg && pool.includes(keepProg)) state.selectedProg = keepProg;
        else if (!state.selectedProg || !pool.includes(state.selectedProg)) state.selectedProg = pool[0] || null;

        const thead = document.querySelector("#prog-table thead");
        thead.innerHTML =
            "<tr>" +
            PROG_SORT_COLS.map(([k, lbl], i) => {
                const isNum = i > 0;
                const hdr = i === state.progSortIdx ? `${lbl} ${arrow}` : lbl;
                return `<th data-col="${k}" class="${isNum ? "num" : ""}">${esc(hdr)}</th>`;
            }).join("") +
            "</tr>";

        const tbody = document.querySelector("#prog-table tbody");
        tbody.innerHTML = pool
            .map((p) => {
                const t = stats[p];
                const sel = p === state.selectedProg ? "selected" : "";
                return `
            <tr data-prog="${esc(p)}" class="${sel}">
              <td class="font-medium text-[#f8fafc]">${esc(p)}</td>
              <td class="num font-mono-num">${t.n}</td>
              <td class="num font-mono-num">${t.share_pct.toFixed(1)}%</td>
              <td class="num font-mono-num text-[#38bdf8] font-bold">${t.mean.toFixed(2)}</td>
              <td class="num font-mono-num">${t.median.toFixed(2)}</td>
              <td class="num font-mono-num">${t.std.toFixed(2)}</td>
              <td class="num font-mono-num text-[#4ade80]">${t.top.toFixed(2)}</td>
              <td class="num font-mono-num">${fmtSign(t.skew, 2)}</td>
              <td class="num font-mono-num">${t.gini.toFixed(3)}</td>
              <td class="num font-mono-num">${t.ge8.toFixed(0)}%</td>
            </tr>`;
            })
            .join("");

        if (state.selectedProg) showProgramme(state.selectedProg);
        else {
            document.getElementById("prog-bands-title").textContent = "Programme Bands";
            document.getElementById("prog-bands-panel").innerHTML = `<div class="text-xs text-[#64748b]">No matching programmes.</div>`;
            document.getElementById("prog-box-panel").innerHTML = "";
            document.getElementById("prog-math-panel").innerHTML = "";
        }
    }

    function showProgramme(prog) {
        state.selectedProg = prog;
        const t = state.data.progs[prog];
        if (!t) return;

        document.querySelectorAll("#prog-table tbody tr").forEach((tr) => {
            tr.classList.toggle("selected", tr.dataset.prog === prog);
        });

        const counts = bandCounts(t.v);
        const maxC = Math.max(...counts, 1);
        const rows = BANDS.map(([, , label], i) => [
            label,
            counts[i],
            `${counts[i]} (${((100.0 * counts[i]) / t.n).toFixed(1)}%)`,
            "#60a5fa",
        ]);

        document.getElementById("prog-bands-title").textContent = `${prog} (N=${t.n})`;
        document.getElementById("prog-bands-panel").innerHTML = renderHBarChart(rows, maxC);
        document.getElementById("prog-box-panel").innerHTML = renderBoxplot(t);

        const topDiv = t.div_counts.slice(0, 2).map(([k, v]) => `${k}: ${v}`).join(", ") || "N/A";
        const top1 = t.top3[0];
        const topStr = top1 ? `${top1.name} (${top1.cgpa.toFixed(2)})` : "N/A";

        document.getElementById("prog-math-panel").innerHTML = renderKV([
            ["Programme", "sample_size", `${prog} (N=${t.n})`, "#f8fafc"],
            ["Means", "alt_means", `Mean ${t.mean.toFixed(2)} | GM ${t.geom_mean.toFixed(2)} | HM ${t.harm_mean.toFixed(2)} | RMS ${t.rms.toFixed(2)}`, "#e2e8f0"],
            ["Robust", "quartiles", `Trim 10% ${t.trim_mean.toFixed(2)} | Trimean ${t.trimean.toFixed(2)} | Midhinge ${t.midhinge.toFixed(2)}`, "#cbd5e1"],
            ["Spread", "std", `Std ${t.std.toFixed(2)} | Var ${t.var.toFixed(3)} | CV ${t.cv.toFixed(1)}% | IQR ${t.iqr.toFixed(2)}`, "#facc15"],
            ["Tails", "percentile", `MAD ${t.mad.toFixed(2)} | P10 ${t.p10.toFixed(2)} | P90 ${t.p90.toFixed(2)} | P99 ${t.p99.toFixed(2)}`, "#38bdf8"],
            ["Shape", "skew", `Skew ${fmtSign(t.skew, 2)} | Kurt ${fmtSign(t.kurt, 2)} | Gini ${t.gini.toFixed(3)} | H ${t.entropy.toFixed(2)}b`, "#a78bfa"],
            ["Counts", "mode", `Mode ${t.mode_val.toFixed(2)} (${t.mode_cnt}x) | Ties ${t.ties_pct.toFixed(0)}% | Out ${t.outliers} | >=9%: ${t.ge9.toFixed(0)}%`, "#4ade80"],
            ["Divisions", null, `${topDiv} (Distinction ${t.dist_pct.toFixed(0)}%)`, "#cbd5e1"],
            ["Topper", null, topStr, "#38bdf8"],
        ]);
    }

    function populateTrends() {
        const { grads, grad_order: gradOrder, quals, divs, year_cgpa_r: r } = state.data;
        const rStr = r === null ? "N/A" : fmtSign(r, 3);

        document.getElementById("trends-bar").innerHTML =
            `<b class="text-[#38bdf8]">${gradOrder.length}</b> graduation periods <span class="mx-1.5 text-[#334155]">|</span> ` +
            `<b class="text-[#4ade80]">${Object.keys(quals).length}</b> qualifications <span class="mx-1.5 text-[#334155]">|</span> ` +
            `<b class="text-[#facc15]">${Object.keys(divs).length}</b> divisions <span class="mx-1.5 text-[#334155]">|</span> ` +
            `${hlink("Pearson r", "pearson")} = <b class="text-[#a78bfa]">${esc(rStr)}</b>`;

        const showPeriods = gradOrder.slice(-12);
        const maxYn = Math.max(...showPeriods.map((lbl) => grads[lbl].n), 1);
        const yrRows = showPeriods.map((lbl) => {
            const gt = grads[lbl];
            const yoy = gt.yoy_pct === null ? "" : ` ${fmtSign(gt.yoy_pct, 0)}%`;
            return [lbl, gt.n, `N=${gt.n} mean ${gt.mean.toFixed(2)}${yoy}`, "#38bdf8"];
        });
        document.getElementById("year-bars-panel").innerHTML = renderHBarChart(yrRows, maxYn);
        document.getElementById("year-spark-panel").innerHTML = renderYearSparkline(grads, gradOrder, r);

        const qSorted = Object.entries(quals).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
        const maxQn = Math.max(...qSorted.map(([, v]) => v.n), 1);
        const qRows = qSorted.map(([k, v]) => [k, v.n, `N=${v.n} (${v.share_pct.toFixed(1)}%) mean ${v.mean.toFixed(2)}`, "#4ade80"]);
        document.getElementById("qual-panel").innerHTML = renderHBarChart(qRows, maxQn);

        const dSorted = Object.entries(divs).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
        const maxDn = Math.max(...dSorted.map(([, v]) => v.n), 1);
        const dRows = dSorted.map(([k, v]) => [k, v.n, `N=${v.n} (${v.share_pct.toFixed(1)}%) mean ${v.mean.toFixed(2)}`, "#facc15"]);
        document.getElementById("div-panel").innerHTML = renderHBarChart(dRows, maxDn);
    }

    function topperBaseRows() {
        const [modeKey] = TOPPER_MODES[state.topperModeIdx];
        if (modeKey === "top100" || modeKey === "bot100") {
            const rev = modeKey === "top100";
            const ordered = state.students
                .slice()
                .sort((a, b) => (rev ? b.cgpa - a.cgpa : a.cgpa - b.cgpa))
                .slice(0, 100);
            const rows = ordered.map((s, i) => [String(i + 1), s]);
            const cols = [
                ["cat", "#"],
                ["enr", "Enrollment Number"],
                ["adm", "Admission Number"],
                ["name", "Name"],
                ["prog", "Programme"],
                ["grad", "Graduation Date"],
                ["cgpa", "CGPA"],
                ["z", "Z"],
            ];
            return { rows, cols };
        }
        const bucketMap = {
            prog: ["Programme", state.data.progs],
            year: ["Graduation Period", state.data.grads],
            qual: ["Qualification", state.data.quals],
            div: ["Division", state.data.divs],
        };
        const [catLabel, buckets] = bucketMap[modeKey];
        const rows = Object.entries(buckets)
            .filter(([, bt]) => bt.top3 && bt.top3.length)
            .map(([k, bt]) => [String(k), bt.top3[0]]);
        const cols = [
            ["cat", catLabel],
            ["enr", "Enrollment Number"],
            ["adm", "Admission Number"],
            ["name", "Topper"],
            ["cgpa", "CGPA"],
            ["z", "Z"],
        ];
        return { rows, cols };
    }

    function cmpTopper(a, b, col) {
        const [catA, sA] = a;
        const [catB, sB] = b;
        if (col === "cat") {
            const aDig = /^\d+$/.test(catA);
            const bDig = /^\d+$/.test(catB);
            if (aDig && bDig) return parseInt(catA, 10) - parseInt(catB, 10);
            return catA.toLowerCase().localeCompare(catB.toLowerCase());
        }
        if (col === "enr") return cmpTuple2(tail6Key(sA.enr || sA.adm), tail6Key(sB.enr || sB.adm));
        if (col === "adm") return cmpTuple2(tail6Key(sA.adm), tail6Key(sB.adm));
        if (col === "name") return sA.name.toLowerCase().localeCompare(sB.name.toLowerCase());
        if (col === "prog") return sA.prog.toLowerCase().localeCompare(sB.prog.toLowerCase());
        if (col === "grad") {
            const gA = sA.grad_key || [0, 0];
            const gB = sB.grad_key || [0, 0];
            return gA[0] !== gB[0] ? gA[0] - gB[0] : gA[1] - gB[1];
        }
        if (col === "z") return sA.z - sB.z;
        return sA.cgpa - sB.cgpa;
    }

    function rebuildToppers() {
        if (!state.data) return;
        const [, modeLabel] = TOPPER_MODES[state.topperModeIdx];
        let { rows, cols } = topperBaseRows();
        const colKeys = cols.map((c) => c[0]);
        if (!colKeys.includes(state.topSortCol)) {
            state.topSortCol = "cgpa";
            state.topSortDesc = true;
        }

        const q = state.topFilter.trim().toLowerCase();
        if (q) {
            rows = rows.filter(
                ([cat, s]) =>
                    cat.toLowerCase().includes(q) ||
                    s.name.toLowerCase().includes(q) ||
                    s.adm.toLowerCase().includes(q) ||
                    s.enr.toLowerCase().includes(q) ||
                    s.prog.toLowerCase().includes(q) ||
                    s.grad_label.toLowerCase().includes(q)
            );
        }

        rows.sort((a, b) => {
            const c = cmpTopper(a, b, state.topSortCol);
            return state.topSortDesc ? -c : c;
        });
        state.topperRows = rows;
        state.selectedTopIdx = rows.length ? 0 : -1;

        const arrow = state.topSortDesc ? "\u25BE" : "\u25B4";
        document.getElementById("top-bar").innerHTML =
            `<b class="text-[#38bdf8]">${esc(modeLabel)}</b> (N=${rows.length}) <span class="mx-1.5 text-[#334155]">|</span> Double-click row to open in Overview`;

        const thead = document.querySelector("#top-table thead");
        thead.innerHTML =
            "<tr>" +
            cols
                .map(([key, label]) => {
                    const isNum = key === "cgpa" || key === "z" || key === "cat";
                    const hdr = key === state.topSortCol ? `${label} ${arrow}` : label;
                    return `<th data-col="${key}" class="${isNum ? "num" : ""}">${esc(hdr)}</th>`;
                })
                .join("") +
            "</tr>";

        const tbody = document.querySelector("#top-table tbody");
        tbody.innerHTML = rows
            .map(([cat, s], i) => {
                const sel = i === state.selectedTopIdx ? "selected" : "";
                if (cols.length === 8) {
                    return `
              <tr data-idx="${i}" class="${sel}">
                <td class="num font-mono-num text-[#94a3b8]">${esc(cat)}</td>
                <td class="font-mono-num">${esc(s.enr || "-")}</td>
                <td class="font-mono-num">${esc(s.adm)}</td>
                <td class="font-medium text-[#f8fafc]">${esc(s.name)}</td>
                <td>${esc(s.prog)}</td>
                <td>${esc(s.grad_label || "-")}</td>
                <td class="num font-mono-num font-bold text-[#4ade80]">${s.cgpa.toFixed(2)}</td>
                <td class="num font-mono-num text-[#facc15]">${fmtSign(s.z, 2)}</td>
              </tr>`;
                }
                return `
            <tr data-idx="${i}" class="${sel}">
              <td class="font-medium text-[#38bdf8]">${esc(cat)}</td>
              <td class="font-mono-num">${esc(s.enr || "-")}</td>
              <td class="font-mono-num">${esc(s.adm)}</td>
              <td class="font-medium text-[#f8fafc]">${esc(s.name)}</td>
              <td class="num font-mono-num font-bold text-[#4ade80]">${s.cgpa.toFixed(2)}</td>
              <td class="num font-mono-num text-[#facc15]">${fmtSign(s.z, 2)}</td>
            </tr>`;
            })
            .join("");

        if (rows.length) showTopperPreview(rows[0][1], 0);
        else {
            document.getElementById("top-card").innerHTML = `<div class="text-xs text-[#64748b]">No matching students.</div>`;
            document.getElementById("top-cmp").innerHTML = "";
        }
    }

    function showTopperPreview(s, idx) {
        state.selectedTopIdx = idx;
        document.querySelectorAll("#top-table tbody tr").forEach((tr) => {
            tr.classList.toggle("selected", Number(tr.dataset.idx) === idx);
        });
        const t = state.data.progs[s.prog];
        document.getElementById("top-card").innerHTML = renderKV([
            ["Name", null, s.name, "#f8fafc"],
            ["Admission / Enrollment", null, `${s.adm} | ${s.enr || "-"}`, "#94a3b8"],
            ["Programme", null, s.prog, "#38bdf8"],
            ["Qualification / Graduation", null, `${s.qual} | ${s.grad_label || "-"}`, "#cbd5e1"],
            ["Division", null, s.div, "#facc15"],
            ["CGPA", "cgpa", `${s.cgpa.toFixed(2)} (Top ${t.top.toFixed(2)})`, "#4ade80"],
            ["Programme Rank", "rank", `#${s.rank}/${t.n} (P${s.pct.toFixed(1)})`, "#4ade80"],
            ["Overall", "z_score", `Z #${s.overall} | Raw #${s.raw_overall}`, "#a78bfa"],
            ["Z / Stanine", "t_stanine", `${fmtSign(s.z, 2)} | S${s.stanine} | ${s.tukey}`, "#facc15"],
        ]);

        const cmpRows = [
            ["Student", s.cgpa, s.cgpa.toFixed(2), "#38bdf8"],
            ["Programme Mean", t.mean, t.mean.toFixed(2), "#a78bfa"],
            ["Programme Median", t.median, t.median.toFixed(2), "#facc15"],
            ["University Mean", state.data.all.mean, state.data.all.mean.toFixed(2), "#4ade80"],
        ];
        document.getElementById("top-cmp").innerHTML = renderHBarChart(cmpRows, 10.0, 0);
    }

    function addToCompare(s) {
        if (!state.compareList.some((x) => x.adm === s.adm && x.name === s.name)) {
            state.compareList.push(s);
        }
        rebuildCompare();
    }

    function cmpCompareVal(a, b, col) {
        if (col === "name") return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
        if (col === "adm") return cmpTuple2(tail6Key(a.adm), tail6Key(b.adm));
        if (col === "prog") return a.prog.toLowerCase().localeCompare(b.prog.toLowerCase());
        if (col === "rank") return a.rank - b.rank;
        if (col === "pct") return a.pct - b.pct;
        if (col === "z") return a.z - b.z;
        if (col === "stanine") return a.stanine - b.stanine;
        if (col === "overall") return a.overall - b.overall;
        return a.cgpa - b.cgpa;
    }

    function rebuildCompare() {
        const cols = [
            ["name", "Name"],
            ["adm", "Admission Number"],
            ["prog", "Programme"],
            ["cgpa", "CGPA"],
            ["rank", "Rank"],
            ["pct", "Percentile %"],
            ["z", "Z"],
            ["stanine", "Stanine"],
            ["overall", "Overall Rank"],
        ];

        state.compareList.sort((a, b) => {
            const c = cmpCompareVal(a, b, state.cmpSortCol);
            return state.cmpSortDesc ? -c : c;
        });
        if (state.selectedCmpIdx >= state.compareList.length) {
            state.selectedCmpIdx = Math.max(0, state.compareList.length - 1);
        }

        const badge = document.getElementById("cmp-count-badge");
        badge.textContent = String(state.compareList.length);
        badge.classList.toggle("hidden", state.compareList.length === 0);

        const arrow = state.cmpSortDesc ? "\u25BE" : "\u25B4";
        document.getElementById("cmp-bar").innerHTML =
            `Comparing <b class="text-[#38bdf8]">${state.compareList.length}</b> students <span class="mx-1.5 text-[#334155]">|</span> Click header to sort <span class="mx-1.5 text-[#334155]">|</span> Double-click row to open`;

        const thead = document.querySelector("#cmp-table thead");
        thead.innerHTML =
            "<tr>" +
            cols
                .map(([key, label], i) => {
                    const isNum = i >= 3;
                    const hdr = key === state.cmpSortCol ? `${label} ${arrow}` : label;
                    return `<th data-col="${key}" class="${isNum ? "num" : ""}">${esc(hdr)}</th>`;
                })
                .join("") +
            "<th></th></tr>";

        const tbody = document.querySelector("#cmp-table tbody");
        if (!state.compareList.length) {
            tbody.innerHTML = `<tr><td colspan="10" class="text-center text-[#64748b] py-8">No students in Compare yet. Add students above or click "+ Compare" on Overview / Toppers.</td></tr>`;
            document.getElementById("cmp-cgpa-chart").innerHTML = `<div class="text-xs text-[#64748b]">Add 2 or more students above (or press 'a' on Overview/Toppers).</div>`;
            document.getElementById("cmp-z-chart").innerHTML = `<div class="text-xs text-[#64748b]">Percentile bars will appear here.</div>`;
            document.getElementById("cmp-summary").innerHTML = `<div class="text-xs text-[#64748b]">Add students to see head-to-head CGPA and Z-score leaders.</div>`;
            return;
        }

        tbody.innerHTML = state.compareList
            .map((s, i) => {
                const sel = i === state.selectedCmpIdx ? "selected" : "";
                return `
            <tr data-idx="${i}" class="${sel}">
              <td class="font-medium text-[#f8fafc]">${esc(s.name)}</td>
              <td class="font-mono-num">${esc(s.adm)}</td>
              <td>${esc(s.prog)}</td>
              <td class="num font-mono-num font-bold text-[#38bdf8]">${s.cgpa.toFixed(2)}</td>
              <td class="num font-mono-num">#${s.rank}</td>
              <td class="num font-mono-num">${s.pct.toFixed(1)}%</td>
              <td class="num font-mono-num text-[#facc15]">${fmtSign(s.z, 2)}</td>
              <td class="num font-mono-num">S${s.stanine}</td>
              <td class="num font-mono-num text-[#a78bfa]">#${s.overall}</td>
              <td class="num"><button type="button" class="action-btn text-[11px] py-0 px-1.5 cmp-row-del" data-idx="${i}" title="Remove">&times;</button></td>
            </tr>`;
            })
            .join("");

        const palette = ["#38bdf8", "#4ade80", "#facc15", "#a78bfa", "#fb7185", "#60a5fa"];
        const cgRows = state.compareList.slice(0, 8).map((s, i) => [s.name, s.cgpa, s.cgpa.toFixed(2), palette[i % palette.length]]);
        document.getElementById("cmp-cgpa-chart").innerHTML = renderHBarChart(cgRows, 10.0);

        const pctRows = state.compareList.slice(0, 8).map((s, i) => [
            s.name,
            s.pct,
            `${s.pct.toFixed(1)}% (Z ${fmtSign(s.z, 2)})`,
            palette[i % palette.length],
        ]);
        document.getElementById("cmp-z-chart").innerHTML = renderHBarChart(pctRows, 100.0);

        const topCg = state.compareList.reduce((a, b) => (b.cgpa > a.cgpa ? b : a));
        const lowCg = state.compareList.reduce((a, b) => (b.cgpa < a.cgpa ? b : a));
        const topZ = state.compareList.reduce((a, b) => (b.z > a.z ? b : a));
        const gap = topCg.cgpa - lowCg.cgpa;
        const groupMean = fmean(state.compareList.map((s) => s.cgpa));

        document.getElementById("cmp-summary").innerHTML = `
        <div class="space-y-1 text-xs">
          <div><b class="text-[#4ade80]">Highest CGPA:</b> ${esc(topCg.name)} <span class="font-mono-num">(${topCg.cgpa.toFixed(2)})</span> <span class="text-[#334155] mx-1">|</span> <span class="text-[#94a3b8] font-mono-num">Spread: ${gap.toFixed(2)}</span></div>
          <div><b class="text-[#facc15]">Strongest in Class (${hlink("Z", "z_score")}):</b> ${esc(topZ.name)} <span class="font-mono-num">(Z ${fmtSign(topZ.z, 2)}, P${topZ.pct.toFixed(1)})</span></div>
          <div class="text-[#94a3b8] font-mono-num">Group Mean CGPA: <b class="text-[#e2e8f0]">${groupMean.toFixed(2)}</b></div>
        </div>`;
    }

    function populateDataQuality() {
        const dq = state.dq;
        const raw = dq.raw_rows || 1;
        const dups = dq.dup_adm_extra + dq.dup_enr_extra;
        const bad = dq.invalid_cgpa + dq.invalid_year + dq.cgpa_div_mismatch;

        document.getElementById("dq-kpi-raw").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">RAW CSV ROWS</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#38bdf8]">${dq.raw_rows}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Unique Adm ${dq.unique_adm}</span></div>`;

        document.getElementById("dq-kpi-valid").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">VALID RECORDS</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#4ade80]">${dq.valid_rows}</b> <span class="text-xs text-[#94a3b8] ml-1.5">${((100.0 * dq.valid_rows) / raw).toFixed(1)}% usable</span></div>`;

        document.getElementById("dq-kpi-dups").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">DUPLICATES</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#facc15]">${dups}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Name+Prog ${dq.dup_name_prog}</span></div>`;

        document.getElementById("dq-kpi-bad").innerHTML = `
        <div class="text-[11px] text-[#94a3b8]">ANOMALIES</div>
        <div class="mt-0.5 font-mono-num"><b class="text-base text-[#fb7185]">${bad}</b> <span class="text-xs text-[#94a3b8] ml-1.5">Skipped ${dq.skipped_rows}</span></div>`;

        const missingCgpa = dq.missing_counts["CGPA"] || 0;
        document.getElementById("dq-checks").innerHTML = renderKV([
            ["Duplicate Admission IDs", null, `${dq.dup_adm_ids} IDs (${dq.dup_adm_extra} extra rows)`, dq.dup_adm_ids ? "#facc15" : "#4ade80"],
            ["Duplicate Enrollment IDs", null, `${dq.dup_enr_ids} IDs (${dq.dup_enr_extra} extra rows)`, dq.dup_enr_ids ? "#facc15" : "#4ade80"],
            ["Duplicate Name + Programme", null, `${dq.dup_name_prog} potential duplicates`, dq.dup_name_prog ? "#facc15" : "#4ade80"],
            ["Missing CGPA", null, `${missingCgpa} rows`, missingCgpa ? "#fb7185" : "#4ade80"],
            ["Invalid CGPA", null, `${dq.invalid_cgpa} out-of-range / non-numeric`, dq.invalid_cgpa ? "#fb7185" : "#4ade80"],
            ["Invalid Dates", null, `${dq.invalid_year} rows`, dq.invalid_year ? "#fb7185" : "#4ade80"],
            ["CGPA / Division Clash", null, `${dq.cgpa_div_mismatch} mismatches`, dq.cgpa_div_mismatch ? "#fb7185" : "#4ade80"],
            ["Programme Case Differences", null, `${dq.inconsistent_progs} inconsistent names`, dq.inconsistent_progs ? "#facc15" : "#4ade80"],
            ["Division Case Differences", null, `${dq.inconsistent_divs} inconsistent labels`, dq.inconsistent_divs ? "#facc15" : "#4ade80"],
            ["Tukey Outliers", "outliers", `${state.data.all.outliers} global CGPA outliers`, "#38bdf8"],
            ["Programme HHI", "hhi", `${state.data.hhi.toFixed(0)} / 10000 concentration`, "#a78bfa"],
        ]);

        const cols = [
            "Admission Number", "Enrollment Number", "Name", "Programme",
            "CGPA", "Division", "Graduation Date", "Qualification",
        ];
        const compRows = cols.map((col) => {
            if (dq.col_present[col]) {
                const pct = (100.0 * (dq.filled_counts[col] || 0)) / raw;
                const color = pct >= 98.0 ? "#4ade80" : pct >= 80.0 ? "#facc15" : "#f87171";
                return [col, pct, `${pct.toFixed(1)}%`, color];
            }
            return [col, 0.0, "absent", "#475569"];
        });
        document.getElementById("dq-complete").innerHTML = renderHBarChart(compRows, 100.0);

        if (dq.issues.length) {
            document.getElementById("dq-issues").innerHTML = dq.issues
                .slice(0, 6)
                .map((x) => `<div class="text-xs font-mono-num py-0.5"><span class="text-[#fb7185] mr-1.5">|</span>${esc(x)}</div>`)
                .join("");
        } else {
            document.getElementById("dq-issues").innerHTML = `<div class="text-xs font-bold text-[#4ade80]">No invalid values or CGPA-Division mismatches detected.</div>`;
        }
    }

    function rebuildGuideTable() {
        const q = state.guideFilter.trim().toLowerCase();
        const items = HELP_LIST.filter((item) => !q || item[1].toLowerCase().includes(q) || item[2].toLowerCase().includes(q));
        state.guideKeys = items.map((item) => item[0]);
        state.selectedGuideIdx = items.length ? 0 : -1;

        document.querySelector("#guide-table thead").innerHTML = `<tr><th>Topics (${items.length})</th></tr>`;
        document.querySelector("#guide-table tbody").innerHTML = items
            .map(([, title], i) => `<tr data-idx="${i}" class="${i === 0 ? "selected" : ""}"><td>${esc(title)}</td></tr>`)
            .join("");

        if (state.guideKeys.length) {
            document.getElementById("guide-detail").innerHTML = renderHelpCard(state.guideKeys[0]);
        } else {
            document.getElementById("guide-detail").innerHTML = `<div class="text-xs text-[#64748b]">No matching topics.</div>`;
        }
    }

    function selectGuideTopic(idx) {
        if (idx < 0 || idx >= state.guideKeys.length) return;
        state.selectedGuideIdx = idx;
        document.querySelectorAll("#guide-table tbody tr").forEach((tr) => {
            tr.classList.toggle("selected", Number(tr.dataset.idx) === idx);
        });
        document.getElementById("guide-detail").innerHTML = renderHelpCard(state.guideKeys[idx]);
    }

    function loadDataset(csvText, name, isSample = false) {
        try {
            const { students, dq } = loadCSVText(csvText);
            const data = analyze(students);
            state.students = students;
            state.dq = dq;
            state.data = data;
            state.datasetName = name;
            state.isSample = isSample;
            state.currentStudent = null;
            state.compareList = [];
            state.selectedProg = null;
            state.progFilter = "";
            state.topFilter = "";
            document.getElementById("prog-filter").value = "";
            document.getElementById("top-filter").value = "";
            document.getElementById("adm-input").value = "";

            document.getElementById("brand-meta").textContent =
                `${students.length} students | ${Object.keys(data.progs).length} programmes`;
            document.getElementById("dataset-badge").textContent = name;

            showDatasetOverview();
            rebuildProgTable();
            populateTrends();
            rebuildToppers();
            rebuildCompare();
            populateDataQuality();
            rebuildGuideTable();

            if (!isSample) showToast(`Loaded ${name} (${students.length} valid records)`);
            return true;
        } catch (err) {
            showToast(`CSV error: ${err.message}`);
            return false;
        }
    }

    function runGlobalSearch() {
        const input = document.getElementById("adm-input");
        const q = input.value.trim();
        if (!q) {
            switchTab("tab-1");
            showDatasetOverview();
            return;
        }
        const matches = searchStudents(state.students, q);
        if (!matches.length) {
            switchTab("tab-1");
            showDatasetOverview(`No student found matching '${q}'.`);
        } else if (matches.length === 1) {
            switchTab("tab-1");
            showStudent(matches[0]);
            triggerSwarmIfEnabled({ targets: ["#tab-1"] });
        } else {
            openMatchModal(q, matches, "view");
        }
    }

    function runCompareAdd() {
        const input = document.getElementById("cmp-input");
        const q = input.value.trim();
        if (!q) return;
        const matches = searchStudents(state.students, q);
        if (!matches.length) {
            showToast(`No student matching '${q}'.`);
        } else if (matches.length === 1) {
            addToCompare(matches[0]);
            input.value = "";
            showToast(`Added ${matches[0].name} to Compare`);
        } else {
            input.value = "";
            openMatchModal(q, matches, "compare");
        }
    }

    const SWARM_SRC = "scripts/swarm_cursor.js";
    let swarmLoading = false;

    function updateSwarmMenuUI() {
        const toggleBtn = document.getElementById("btn-swarm-toggle");
        if (toggleBtn) {
            toggleBtn.textContent = state.swarmEnabled ? "Disable swarming" : "Enable swarming";
        }
    }

    function closeSwarmMenu() {
        const menu = document.getElementById("swarm-menu");
        const btn = document.getElementById("btn-swarm");
        if (menu) menu.classList.add("hidden");
        if (btn) btn.setAttribute("aria-expanded", "false");
    }

    function toggleSwarmMenu() {
        const menu = document.getElementById("swarm-menu");
        const btn = document.getElementById("btn-swarm");
        if (!menu || !btn) return;
        const willOpen = menu.classList.contains("hidden");
        menu.classList.toggle("hidden", !willOpen);
        btn.setAttribute("aria-expanded", String(willOpen));
    }

    function setSwarmEnabled(enabled) {
        state.swarmEnabled = Boolean(enabled);
        try {
            localStorage.setItem(SWARM_PREF_KEY, String(state.swarmEnabled));
        } catch {}
        updateSwarmMenuUI();
        if (!state.swarmEnabled && window.__swarmRebuild?.app) {
            window.__swarmRebuild.stop(false);
        }
    }

    function loadSwarmScript(opts = null) {
        if (swarmLoading) return;
        swarmLoading = true;
        window.__swarmInitialOpts = opts;
        const script = document.createElement("script");
        script.src = SWARM_SRC;
        script.onload = () => { swarmLoading = false; };
        script.onerror = () => {
            swarmLoading = false;
            window.__swarmInitialOpts = null;
            script.remove();
            showToast(`Could not load ${SWARM_SRC}`);
        };
        document.head.appendChild(script);
    }

    function playSwarm(opts = null) {
        closeSwarmMenu();
        document.activeElement?.blur();
        if (opts && opts.targets && window.__swarmRebuild) {
            window.__swarmRebuild.restart(opts);
            return;
        }
        requestAnimationFrame(() => {
            if (window.__swarmRebuild) {
                window.__swarmRebuild.restart(opts);
                return;
            }
            loadSwarmScript(opts);
        });
    }

    function triggerSwarmIfEnabled(opts = null) {
        if (!state.swarmEnabled) return;
        playSwarm(opts);
    }

    function toggleSwarm() {
        closeSwarmMenu();
        document.activeElement?.blur();
        if (window.__swarmRebuild) {
            window.__swarmRebuild.toggle();
            return;
        }
        loadSwarmScript();
    }

    function cycleSort() {
        if (!state.data) return;
        if (state.activeTab === "tab-2") {
            state.progSortIdx = (state.progSortIdx + 1) % PROG_SORT_COLS.length;
            state.progSortDesc = PROG_SORT_COLS[state.progSortIdx][2];
            rebuildProgTable(state.selectedProg);
        } else if (state.activeTab === "tab-4") {
            const { cols } = topperBaseRows();
            const keys = cols.map((c) => c[0]);
            const idx = keys.includes(state.topSortCol) ? (keys.indexOf(state.topSortCol) + 1) % keys.length : 0;
            state.topSortCol = keys[idx];
            state.topSortDesc = ["cgpa", "z", "grad"].includes(state.topSortCol);
            rebuildToppers();
        } else if (state.activeTab === "tab-5") {
            const keys = ["name", "adm", "prog", "cgpa", "rank", "pct", "z", "stanine", "overall"];
            const idx = (keys.indexOf(state.cmpSortCol) + 1) % keys.length;
            state.cmpSortCol = keys[idx];
            state.cmpSortDesc = ["cgpa", "pct", "z", "stanine"].includes(state.cmpSortCol);
            rebuildCompare();
        }
    }

    function reverseSort() {
        if (state.activeTab === "tab-2") {
            state.progSortDesc = !state.progSortDesc;
            rebuildProgTable(state.selectedProg);
        } else if (state.activeTab === "tab-4") {
            state.topSortDesc = !state.topSortDesc;
            rebuildToppers();
        } else if (state.activeTab === "tab-5") {
            state.cmpSortDesc = !state.cmpSortDesc;
            rebuildCompare();
        }
    }

    function cycleToppers() {
        state.topperModeIdx = (state.topperModeIdx + 1) % TOPPER_MODES.length;
        switchTab("tab-4");
        rebuildToppers();
    }

    function addCurrentCompare() {
        if (state.activeTab === "tab-1") {
            if (state.currentStudent) {
                addToCompare(state.currentStudent);
                showToast(`Added ${state.currentStudent.name} to Compare`);
            } else {
                showToast("Search and select a student first.");
            }
        } else if (state.activeTab === "tab-4") {
            if (state.selectedTopIdx >= 0 && state.selectedTopIdx < state.topperRows.length) {
                const s = state.topperRows[state.selectedTopIdx][1];
                addToCompare(s);
                showToast(`Added ${s.name} to Compare`);
            }
        }
    }

    function removeSelectedCompare() {
        if (state.activeTab !== "tab-5") return;
        if (state.selectedCmpIdx >= 0 && state.selectedCmpIdx < state.compareList.length) {
            const removed = state.compareList.splice(state.selectedCmpIdx, 1)[0];
            rebuildCompare();
            showToast(`Removed ${removed.name}`);
        }
    }

    function clearCompare() {
        if (state.activeTab !== "tab-5") return;
        state.compareList = [];
        rebuildCompare();
        showToast("Cleared Compare list");
    }

    function bindEvents() {
        document.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-help]");
            if (btn) {
                e.stopPropagation();
                openHelpModal(btn.dataset.help);
            }
        });

        document.getElementById("tabs-nav").addEventListener("click", (e) => {
            const btn = e.target.closest(".tab-btn");
            if (btn) switchTab(btn.dataset.tab);
        });

        document.getElementById("btn-home").addEventListener("click", () => {
            switchTab("tab-1");
            showDatasetOverview();
        });
        document.getElementById("btn-swarm").addEventListener("click", (e) => {
            e.stopPropagation();
            toggleSwarmMenu();
        });
        document.getElementById("btn-swarm-play").addEventListener("click", () => {
            playSwarm();
        });
        document.getElementById("btn-swarm-toggle").addEventListener("click", () => {
            closeSwarmMenu();
            setSwarmEnabled(!state.swarmEnabled);
        });
        document.addEventListener("click", (e) => {
            if (!e.target.closest("#swarm-dropdown")) closeSwarmMenu();
        });
        document.getElementById("btn-search-go").addEventListener("click", runGlobalSearch);
        document.getElementById("adm-input").addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.stopPropagation();
            runGlobalSearch();
        });

        document.getElementById("btn-ov-reset").addEventListener("click", () => showDatasetOverview());
        document.getElementById("btn-ov-compare").addEventListener("click", addCurrentCompare);

        document.getElementById("btn-prog-sort").addEventListener("click", cycleSort);
        document.getElementById("btn-prog-rev").addEventListener("click", reverseSort);
        document.getElementById("prog-filter").addEventListener("input", (e) => {
            state.progFilter = e.target.value;
            rebuildProgTable(state.selectedProg);
        });
        document.querySelector("#prog-table thead").addEventListener("click", (e) => {
            const th = e.target.closest("th[data-col]");
            if (!th) return;
            const idx = PROG_SORT_COLS.findIndex((c) => c[0] === th.dataset.col);
            if (idx === -1) return;
            if (idx === state.progSortIdx) state.progSortDesc = !state.progSortDesc;
            else {
                state.progSortIdx = idx;
                state.progSortDesc = PROG_SORT_COLS[idx][2];
            }
            rebuildProgTable(state.selectedProg);
        });
        document.querySelector("#prog-table tbody").addEventListener("click", (e) => {
            const tr = e.target.closest("tr[data-prog]");
            if (tr) showProgramme(tr.dataset.prog);
        });

        document.getElementById("btn-top-board").addEventListener("click", cycleToppers);
        document.getElementById("btn-top-sort").addEventListener("click", cycleSort);
        document.getElementById("btn-top-rev").addEventListener("click", reverseSort);
        document.getElementById("btn-top-cmp").addEventListener("click", addCurrentCompare);
        document.getElementById("btn-top-open").addEventListener("click", () => {
            if (state.selectedTopIdx >= 0 && state.selectedTopIdx < state.topperRows.length) {
                switchTab("tab-1");
                showStudent(state.topperRows[state.selectedTopIdx][1]);
            }
        });
        document.getElementById("top-filter").addEventListener("input", (e) => {
            state.topFilter = e.target.value;
            rebuildToppers();
        });
        document.querySelector("#top-table thead").addEventListener("click", (e) => {
            const th = e.target.closest("th[data-col]");
            if (!th) return;
            const col = th.dataset.col;
            if (col === state.topSortCol) state.topSortDesc = !state.topSortDesc;
            else {
                state.topSortCol = col;
                state.topSortDesc = ["cgpa", "z", "grad"].includes(col);
            }
            rebuildToppers();
        });
        document.querySelector("#top-table tbody").addEventListener("click", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (!tr) return;
            const idx = Number(tr.dataset.idx);
            if (idx >= 0 && idx < state.topperRows.length) showTopperPreview(state.topperRows[idx][1], idx);
        });
        document.querySelector("#top-table tbody").addEventListener("dblclick", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (!tr) return;
            const idx = Number(tr.dataset.idx);
            if (idx >= 0 && idx < state.topperRows.length) {
                switchTab("tab-1");
                showStudent(state.topperRows[idx][1]);
            }
        });

        document.getElementById("btn-cmp-sort").addEventListener("click", cycleSort);
        document.getElementById("btn-cmp-del").addEventListener("click", removeSelectedCompare);
        document.getElementById("btn-cmp-clr").addEventListener("click", clearCompare);
        document.getElementById("btn-cmp-add").addEventListener("click", runCompareAdd);
        document.getElementById("cmp-input").addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.stopPropagation();
            runCompareAdd();
        });
        document.querySelector("#cmp-table thead").addEventListener("click", (e) => {
            const th = e.target.closest("th[data-col]");
            if (!th) return;
            const col = th.dataset.col;
            if (col === state.cmpSortCol) state.cmpSortDesc = !state.cmpSortDesc;
            else {
                state.cmpSortCol = col;
                state.cmpSortDesc = ["cgpa", "pct", "z", "stanine"].includes(col);
            }
            rebuildCompare();
        });
        document.querySelector("#cmp-table tbody").addEventListener("click", (e) => {
            const delBtn = e.target.closest(".cmp-row-del");
            if (delBtn) {
                e.stopPropagation();
                const idx = Number(delBtn.dataset.idx);
                if (idx >= 0 && idx < state.compareList.length) {
                    state.compareList.splice(idx, 1);
                    rebuildCompare();
                }
                return;
            }
            const tr = e.target.closest("tr[data-idx]");
            if (!tr) return;
            state.selectedCmpIdx = Number(tr.dataset.idx);
            document.querySelectorAll("#cmp-table tbody tr").forEach((r) => {
                r.classList.toggle("selected", Number(r.dataset.idx) === state.selectedCmpIdx);
            });
        });
        document.querySelector("#cmp-table tbody").addEventListener("dblclick", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (!tr) return;
            const idx = Number(tr.dataset.idx);
            if (idx >= 0 && idx < state.compareList.length) {
                switchTab("tab-1");
                showStudent(state.compareList[idx]);
            }
        });

        document.getElementById("guide-filter").addEventListener("input", (e) => {
            state.guideFilter = e.target.value;
            rebuildGuideTable();
        });
        document.querySelector("#guide-table tbody").addEventListener("click", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (tr) selectGuideTopic(Number(tr.dataset.idx));
        });

        document.getElementById("help-close").addEventListener("click", closeHelpModal);
        document.getElementById("help-modal").addEventListener("click", (e) => {
            if (e.target.id === "help-modal") closeHelpModal();
        });

        document.getElementById("match-cancel").addEventListener("click", closeMatchModal);
        document.getElementById("match-open").addEventListener("click", () => confirmMatchModal());
        document.getElementById("match-cmp").addEventListener("click", () => confirmMatchModal("compare"));
        document.getElementById("match-modal").addEventListener("click", (e) => {
            if (e.target.id === "match-modal") closeMatchModal();
        });
        document.querySelector("#match-table tbody").addEventListener("click", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (!tr || !state.matchModalState) return;
            state.matchModalState.selectedIdx = Number(tr.dataset.idx);
            renderMatchModalRows();
        });
        document.querySelector("#match-table tbody").addEventListener("dblclick", (e) => {
            const tr = e.target.closest("tr[data-idx]");
            if (!tr || !state.matchModalState) return;
            state.matchModalState.selectedIdx = Number(tr.dataset.idx);
            confirmMatchModal();
        });

        document.addEventListener("keydown", (e) => {
            if (e.ctrlKey && e.altKey && !e.metaKey && e.code === "KeyS") {
                e.preventDefault();
                if (!e.repeat) toggleSwarm();
                return;
            }
            if (window.__swarmRebuild?.app) return;

            const swarmMenuOpen = !document.getElementById("swarm-menu").classList.contains("hidden");
            if (swarmMenuOpen && e.key === "Escape") {
                e.preventDefault();
                closeSwarmMenu();
                return;
            }

            const helpOpen = !document.getElementById("help-modal").classList.contains("hidden");
            const matchOpen = !document.getElementById("match-modal").classList.contains("hidden");
            const urlOpen = !document.getElementById("url-modal").classList.contains("hidden");

            if (urlOpen) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closeUrlModal();
                }
                return;
            }

            if (helpOpen) {
                if (e.key === "Escape" || e.key === "Enter" || e.key === "q") {
                    e.preventDefault();
                    closeHelpModal();
                }
                return;
            }
            if (matchOpen && state.matchModalState) {
                const m = state.matchModalState;
                if (e.key === "Escape") { e.preventDefault(); closeMatchModal(); }
                else if (e.key === "Enter") { e.preventDefault(); confirmMatchModal(); }
                else if (e.key === "c") { e.preventDefault(); confirmMatchModal("compare"); }
                else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    m.selectedIdx = Math.min(m.matches.length - 1, m.selectedIdx + 1);
                    renderMatchModalRows();
                } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    m.selectedIdx = Math.max(0, m.selectedIdx - 1);
                    renderMatchModalRows();
                }
                return;
            }

            const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
            if (e.key === "Escape" && inInput) {
                document.activeElement.blur();
                return;
            }
            if (inInput) return;

            if (e.key === "/") {
                e.preventDefault();
                document.getElementById("adm-input").focus();
            } else if (e.key === "?") {
                e.preventDefault();
                openHelpModal("math_notations");
            } else if (e.key === "f") {
                const map = { "tab-2": "prog-filter", "tab-4": "top-filter", "tab-5": "cmp-input", "tab-7": "guide-filter" };
                const targetId = map[state.activeTab];
                if (targetId) {
                    e.preventDefault();
                    document.getElementById(targetId).focus();
                }
            } else if (e.key >= "1" && e.key <= "7") {
                switchTab(`tab-${e.key}`);
            } else if (e.key === "s") {
                cycleSort();
            } else if (e.key === "r") {
                reverseSort();
            } else if (e.key === "t") {
                cycleToppers();
            } else if (e.key === "a") {
                addCurrentCompare();
            } else if (e.key === "d") {
                removeSelectedCompare();
            } else if (e.key === "x") {
                clearCompare();
            }
        });
    }

    bindEvents();
    updateSwarmMenuUI();
    rebuildGuideTable();
    document.getElementById("student-bar").textContent = "Loading data...";
    fetchCsvFromUrl(DEFAULT_CSV_URL, false).then(() => {
        if (!state.data) {
            document.getElementById("dataset-badge").textContent = "Data unavailable";
            document.getElementById("student-bar").textContent = "Could not load the data. Reload the page to try again.";
            return;
        }
        triggerSwarmIfEnabled();
    });
})();
