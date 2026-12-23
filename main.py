# main.py

from __future__ import annotations

import inspect
import statistics as st
from pathlib import Path
from typing import ClassVar

from rich.markup import escape
from rich.text import Text
from textual import events
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, ScrollableContainer, Vertical
from textual.geometry import Size
from textual.screen import ModalScreen
from textual.widgets import (
    Button,
    DataTable,
    Footer,
    Input,
    Static,
    TabbedContent,
    TabPane,
)

from help import HELP_LIST, HELP_MAP
from utils import (
    BANDS,
    _tail6_key,
    analyze,
    band_counts,
    band_index,
    load,
    search_students,
)

DATA_FILE = Path("data.csv")
BP_XS = 52  # Small & standard mobile (320px..430px)
BP_NARROW = 90  # Large mobile & portrait tablet (up to ~768px)
BP_MD = 120  # Landscape tablet & compact desktop
BP_SHORT = 22  # Short terminal / mobile virtual keyboard open

BLK_FULL = "\N{FULL BLOCK}"
BLK_FRAC = (
    "",
    "\N{LEFT ONE EIGHTH BLOCK}",
    "\N{LEFT ONE QUARTER BLOCK}",
    "\N{LEFT THREE EIGHTHS BLOCK}",
    "\N{LEFT HALF BLOCK}",
    "\N{LEFT FIVE EIGHTHS BLOCK}",
    "\N{LEFT THREE QUARTERS BLOCK}",
    "\N{LEFT SEVEN EIGHTHS BLOCK}",
)
VBLK = (
    " ",
    "\N{LOWER ONE EIGHTH BLOCK}",
    "\N{LOWER ONE QUARTER BLOCK}",
    "\N{LOWER THREE EIGHTHS BLOCK}",
    "\N{LOWER HALF BLOCK}",
    "\N{LOWER FIVE EIGHTHS BLOCK}",
    "\N{LOWER THREE QUARTERS BLOCK}",
    "\N{LOWER SEVEN EIGHTHS BLOCK}",
    "\N{FULL BLOCK}",
)
SHADE_LIGHT = "\N{LIGHT SHADE}"
BOX_H = "\N{BOX DRAWINGS LIGHT HORIZONTAL}"
BOX_V = "\N{BOX DRAWINGS LIGHT VERTICAL}"
BOX_HV = "\N{BOX DRAWINGS HEAVY VERTICAL}"
TRI_UP = "\N{BLACK UP-POINTING TRIANGLE}"
SORT_ASC = "\N{BLACK UP-POINTING SMALL TRIANGLE}"
SORT_DESC = "\N{BLACK DOWN-POINTING SMALL TRIANGLE}"
SEPERATOR = "\N{FULLWIDTH VERTICAL LINE}"


PROG_SORT_COLS = (
    ("prog", "Programme", False),
    ("n", "N", True),
    ("share_pct", "Share %", True),
    ("mean", "Mean", True),
    ("median", "Median", True),
    ("std", "Std", True),
    ("top", "Top", True),
    ("skew", "Skew", True),
    ("gini", "Gini", True),
    ("ge8", ">=8%", True),
)

TOPPER_MODES = (
    ("top100", "Top 100 Overall"),
    ("bot100", "Bottom 100 Overall"),
    ("prog", "Programme Toppers"),
    ("year", "Graduation Period Toppers"),
    ("qual", "Qualification Toppers"),
    ("div", "Division Toppers"),
)

TAB_LABELS_WIDE = {
    "tab-1": "1 Overview",
    "tab-2": "2 Programmes",
    "tab-3": "3 Trends & Qualifications",
    "tab-4": "4 Toppers",
    "tab-5": "5 Compare",
    "tab-6": "6 Quality",
    "tab-7": "7 Guide",
}

TAB_LABELS_COMPACT = {
    "tab-1": "1 Overview",
    "tab-2": "2 Progs",
    "tab-3": "3 Trends",
    "tab-4": "4 Toppers",
    "tab-5": "5 Compare",
    "tab-6": "6 Quality",
    "tab-7": "7 Guide",
}


def _bar_string(ratio: float, width: int) -> tuple[str, str]:
    """Return (filled_part, track_part) using 1/8-block horizontal precision."""
    width = max(4, width)
    ratio = max(0.0, min(1.0, ratio))
    units = round(ratio * width * 8)
    full, rem = divmod(units, 8)
    filled = BLK_FULL * full + (BLK_FRAC[rem] if rem and full < width else "")
    track = SHADE_LIGHT * max(0, width - len(filled))
    return filled, track


def draw_hbar_chart(
    rows: list[tuple[str, float, str, str]],
    width: int,
    max_val: float,
    highlight_idx: int | None = None,
) -> Text:
    out = Text(no_wrap=True, overflow="ignore")
    if not rows:
        out.append("No data available.", style="#64748b")
        return out

    label_w = max(len(r[0]) for r in rows)
    val_w = max(len(r[2]) for r in rows)
    min_bar = 8 if width < BP_XS else 12
    bar_w = max(min_bar, width - label_w - val_w - 4)
    denom = max_val if max_val > 0 else 1.0

    for i, (label, val, val_text, style) in enumerate(rows):
        if i:
            out.append("\n")
        is_hi = i == highlight_idx
        lbl_style = "bold #38bdf8" if is_hi else "#cbd5e1"
        bar_style = "#38bdf8" if is_hi else style
        filled, track = _bar_string(val / denom, bar_w)
        out.append(f"{label:>{label_w}} ", style=lbl_style)
        out.append(BOX_V, style="#475569")
        out.append(filled, style=bar_style)
        out.append(track, style="#262c38")
        out.append(
            f" {val_text:>{val_w}}", style="bold #38bdf8" if is_hi else "#94a3b8"
        )
    return out


def draw_boxplot(t: dict, width: int, student_cgpa: float | None = None) -> Text:
    out = Text(no_wrap=True, overflow="ignore")
    track_w = max(20, width - 2)
    lo, hi = t["low"], t["top"]
    span = hi - lo

    def pos(val: float) -> int:
        if span <= 1e-9:
            return track_w // 2
        return max(0, min(track_w - 1, round((val - lo) / span * (track_w - 1))))

    p_lo, p_q1, p_med = pos(lo), pos(t["q1"]), pos(t["median"])
    p_q3, p_hi, p_mean = pos(t["q3"]), pos(hi), pos(t["mean"])

    out.append(" ")
    for x in range(track_w):
        if x == p_med:
            out.append(BOX_HV, style="bold #facc15")
        elif p_q1 <= x <= p_q3:
            out.append(BLK_FULL, style="#3b82f6")
        elif x == p_lo or x == p_hi:
            out.append(BOX_V, style="#94a3b8")
        elif p_lo < x < p_hi:
            out.append(BOX_H, style="#64748b")
        else:
            out.append(" ")

    out.append("\n ")
    if student_cgpa is not None:
        p_you = pos(student_cgpa)
        tag = f"{TRI_UP} YOU {student_cgpa:.2f}"
        start = min(max(0, p_you), max(0, track_w - len(tag)))
        out.append(" " * start)
        out.append(tag, style="bold #38bdf8")
    else:
        tag = f"{TRI_UP} Mean {t['mean']:.2f}"
        start = min(max(0, p_mean), max(0, track_w - len(tag)))
        out.append(" " * start)
        out.append(tag, style="bold #4ade80")

    out.append("\n ")
    if width < 56:
        legend = (
            f"Low {lo:.2f} {SEPERATOR} Q1 {t['q1']:.2f} {SEPERATOR} Med {t['median']:.2f}\n "
            f"Q3 {t['q3']:.2f} {SEPERATOR} Top {hi:.2f}"
        )
    else:
        legend = (
            f"Low {lo:.2f} {SEPERATOR} Q1 {t['q1']:.2f} {SEPERATOR} "
            f"Median {t['median']:.2f} {SEPERATOR} Q3 {t['q3']:.2f} {SEPERATOR} Top {hi:.2f}"
        )
    out.append(legend, style="#94a3b8")
    return out


def draw_split_and_zruler(
    segments: list[tuple[str, int, str]],
    width: int,
    z: float | None = None,
    actual_pct: float | None = None,
    norm_cdf: float | None = None,
) -> Text:
    out = Text(no_wrap=True, overflow="ignore")
    total = sum(c for _, c, _ in segments) or 1
    bar_w = max(14, width - 2)

    raw = [c / total * bar_w for _, c, _ in segments]
    widths = [int(x) for x in raw]
    rem = bar_w - sum(widths)
    order = sorted(range(len(raw)), key=lambda i: -(raw[i] - widths[i]))
    for idx in order[:rem]:
        widths[idx] += 1

    out.append(" ")
    for (_, _, color), seg_w in zip(segments, widths):
        if seg_w > 0:
            out.append(BLK_FULL * seg_w, style=color)
    out.append("\n")

    label_w = max((len(label) for label, _, _ in segments), default=11)
    for label, count, color in segments:
        pct = 100.0 * count / total
        out.append("\n ")
        out.append(BLK_FULL * 2, style=color)
        out.append(f" {label:<{label_w}}", style="#e2e8f0")
        out.append(f" {count:>4}", style="bold #f8fafc")
        out.append(f" ({pct:5.1f}%)", style="#94a3b8")

    out.append("\n\n ")
    scale_w = max(15, bar_w)
    if z is not None:
        clamped = max(-3.0, min(3.0, z))
        p_z = round((clamped + 3.0) / 6.0 * (scale_w - 1))
        mid = scale_w // 2
        for x in range(scale_w):
            if x == p_z:
                out.append(BLK_FULL, style="bold #38bdf8")
            elif x == mid:
                out.append(BOX_HV, style="#facc15")
            elif x in (0, scale_w - 1):
                out.append(BOX_V, style="#64748b")
            else:
                out.append(BOX_H, style="#475569")
        out.append("\n ")
        out.append(
            f"-3{SEPERATOR}Z{SEPERATOR}0{SEPERATOR}Z{SEPERATOR}+3  ", style="#64748b"
        )
        out.append(f"Z={z:+.2f}", style="bold #38bdf8")
        if actual_pct is not None and norm_cdf is not None:
            out.append(
                f"\n Actual {actual_pct:.1f}% vs Gaussian CDF {norm_cdf:.1f}%",
                style="#94a3b8",
            )
    else:
        out.append(
            "Search Name / Admission Number / Enrollment Number for Z-ruler.",
            style="#64748b",
        )
    return out


def draw_year_sparkline(
    grad_stats: dict, grad_order: list[str], year_cgpa_r: float | None, width: int
) -> Text:
    out = Text(no_wrap=True, overflow="ignore")
    if not grad_order:
        out.append("No Passed Out Year column found in CSV.", style="#64748b")
        return out

    means = [grad_stats[lbl]["mean"] for lbl in grad_order]
    lo, hi = min(means), max(means)
    span = hi - lo

    spark = []
    for m in means:
        idx = 4 if span <= 1e-9 else max(1, min(8, round((m - lo) / span * 7) + 1))
        spark.append(VBLK[idx] * 2)

    peak_y = max(grad_order, key=lambda lbl: grad_stats[lbl]["n"])
    low_y = min(grad_order, key=lambda lbl: grad_stats[lbl]["n"])
    best_y = max(grad_order, key=lambda lbl: grad_stats[lbl]["mean"])
    r_txt = "N/A" if year_cgpa_r is None else f"{year_cgpa_r:+.3f}"

    out.append("Average CGPA Trend: ", style="#94a3b8")
    out.append(" ".join(spark), style="bold #38bdf8")
    out.append(f"\n{grad_order[0]} .. {grad_order[-1]}  {SEPERATOR}  ", style="#94a3b8")
    out.append(f"Pearson r = {r_txt}", style="bold #facc15")
    out.append(
        f"\nPeak: {peak_y} (N={grad_stats[peak_y]['n']})  {SEPERATOR}  "
        f"Low: {low_y} (N={grad_stats[low_y]['n']})",
        style="#cbd5e1",
    )
    out.append(
        f"\nBest Average: {best_y} ({grad_stats[best_y]['mean']:.2f})  {SEPERATOR}  "
        f"Range: {lo:.2f}..{hi:.2f}",
        style="#4ade80",
    )
    return out


def hlink(label: str, topic: str) -> str:
    return f"[@click=app.show_help('{topic}')][#94a3b8]{label}[/][/]"


def format_clickable_kv(pairs: list[tuple[str, str | None, str, str]]) -> str:
    key_w = max((len(label) for label, *_ in pairs), default=14)
    lines = []
    for label, topic, val, color in pairs:
        padded = f"{label:<{key_w}}"
        if topic:
            key_part = f"[@click=app.show_help('{topic}')][#94a3b8]{padded}[/][/]"
        else:
            key_part = f"[#94a3b8]{padded}[/]"
        lines.append(f"{key_part}  [{color}]{escape(val)}[/]")
    return "\n".join(lines)


def format_help_card(topic_key: str) -> str:
    _, title, simple, example, how_to_read, why = HELP_MAP[topic_key]
    return (
        f"[bold #38bdf8]{escape(title)}[/]\n\n"
        f"[bold #4ade80]In simple words[/]\n[#e2e8f0]{escape(simple)}[/]\n\n"
        f"[bold #facc15]Classroom example[/]\n[#cbd5e1]{escape(example)}[/]\n\n"
        f"[bold #a78bfa]How to read the number[/]\n[#cbd5e1]{escape(how_to_read)}[/]\n\n"
        f"[bold #fb7185]Why it matters here[/]\n[#94a3b8]{escape(why)}[/]"
    )


def format_prog_math(prog: str, t: dict) -> str:
    top_div = t["div_counts"].most_common(2)
    div_str = ", ".join(f"{k}: {v}" for k, v in top_div) or "N/A"
    top1 = t["top3"][0] if t["top3"] else None
    top_str = f"{top1['name']} ({top1['cgpa']:.2f})" if top1 else "N/A"
    return "\n".join(
        [
            f"[#64748b]Programme [/] [bold #f8fafc]{escape(prog)}[/] [#94a3b8]({hlink('N', 'sample_size')}={t['n']})[/]",
            f"{hlink('Means     ', 'alt_means')} [#e2e8f0]Mean {t['mean']:.2f} {SEPERATOR} GM {t['geom_mean']:.2f} {SEPERATOR} HM {t['harm_mean']:.2f} {SEPERATOR} RMS {t['rms']:.2f}[/]",
            f"{hlink('Robust    ', 'quartiles')} [#cbd5e1]Trimmed 10% {t['trim_mean']:.2f} {SEPERATOR} Trimean {t['trimean']:.2f} {SEPERATOR} Midhinge {t['midhinge']:.2f}[/]",
            f"{hlink('Spread    ', 'std')} [#facc15]Std {t['std']:.2f} {SEPERATOR} Var {t['var']:.3f} {SEPERATOR} CV {t['cv']:.1f}% {SEPERATOR} IQR {t['iqr']:.2f}[/]",
            f"{hlink('Tails     ', 'percentile')} [#38bdf8]MAD {t['mad']:.2f} {SEPERATOR} P10 {t['p10']:.2f} {SEPERATOR} P90 {t['p90']:.2f} {SEPERATOR} P99 {t['p99']:.2f}[/]",
            f"{hlink('Shape     ', 'skew')} [#a78bfa]Skew {t['skew']:+.2f} {SEPERATOR} Kurt {t['kurt']:+.2f} {SEPERATOR} Gini {t['gini']:.3f} {SEPERATOR} H {t['entropy']:.2f}b[/]",
            f"{hlink('Counts    ', 'mode')} [#4ade80]Mode {t['mode_val']:.2f} ({t['mode_cnt']}x) {SEPERATOR} Ties {t['ties_pct']:.0f}% {SEPERATOR} Outliers {t['outliers']} {SEPERATOR} >=9%: {t['ge9']:.0f}%[/]",
            f"[#64748b]Divisions [/] [#cbd5e1]{escape(div_str)} (Distinction {t['dist_pct']:.0f}%)[/]",
            f"[#64748b]Topper    [/] [bold #38bdf8]{escape(top_str)}[/]",
        ]
    )


class ScrollPanel(ScrollableContainer):
    """Horizontally and vertically scrollable panel preserving full untruncated lines."""

    def __init__(self, content: str = "", *, wrap: bool = False, **kwargs):
        super().__init__(**kwargs)
        self._wrap = wrap
        self._initial = content
        body_cls = "scroll-content-wrap" if wrap else "scroll-content"
        self._body = Static("", classes=body_cls)

    def compose(self) -> ComposeResult:
        yield self._body

    def on_mount(self) -> None:
        if self._initial:
            self.update(self._initial)

    def update(self, content: str | Text) -> None:
        renderable = Text.from_markup(content) if isinstance(content, str) else content
        if not self._wrap:
            renderable.no_wrap = True
            renderable.overflow = "ignore"
        self._body.update(renderable)


class ChartBox(ScrollableContainer):
    """Horizontally scrollable chart container that never truncates full labels."""

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self._renderer = None
        self._body = Static("", classes="scroll-content")

    def compose(self) -> ComposeResult:
        yield self._body

    def set_renderer(self, fn) -> None:
        self._renderer = fn
        self._redraw()

    def on_resize(self, _event) -> None:
        self._redraw()

    def _redraw(self) -> None:
        if self._renderer is None:
            return
        w = max(20, self.content_size.width or 44)
        renderable = self._renderer(w)
        if isinstance(renderable, Text):
            renderable.no_wrap = True
            renderable.overflow = "ignore"
        self._body.update(renderable)


class HelpModal(ModalScreen):
    BINDINGS: ClassVar[list[Binding]] = [
        Binding("escape", "dismiss", "Close"),
        Binding("enter", "dismiss", "Close"),
        Binding("q", "dismiss", "Close"),
    ]

    CSS = inspect.cleandoc(
        """
        HelpModal {
            align: center middle;
            background: rgba(10, 12, 16, 0.78);
        }
        #help-dialog {
            width: 92%;
            max-width: 84;
            height: auto;
            max-height: 90%;
            background: #181c24;
            border: heavy #38bdf8;
            padding: 1 2;
        }
        #help-scroll {
            height: auto;
            max-height: 1fr;
            overflow-y: auto;
            overflow-x: hidden;
        }
        #help-footer-row {
            margin-top: 1;
            height: auto;
            align-vertical: middle;
        }
        #help-footer {
            width: 1fr;
            height: auto;
            color: #64748b;
        }
        #help-close {
            min-width: 9;
            height: 3;
            border: solid #38bdf8;
            background: #1e293b;
            color: #f8fafc;
        }
        """
    )

    def __init__(self, topic_key: str):
        super().__init__()
        self.topic_key = topic_key

    def compose(self) -> ComposeResult:
        with Vertical(id="help-dialog"):
            with ScrollableContainer(id="help-scroll"):
                yield Static(format_help_card(self.topic_key))
            with Horizontal(id="help-footer-row"):
                yield Static("Esc / Enter to close", id="help-footer")
                yield Button("Close", id="help-close")

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "help-close":
            self.dismiss()


class MatchModal(ModalScreen):
    BINDINGS: ClassVar[list[Binding]] = [
        Binding("escape", "cancel", "Cancel"),
        Binding("c", "add_to_compare", "Add to Compare"),
    ]

    CSS = inspect.cleandoc(
        """
        MatchModal {
            align: center middle;
            background: rgba(10, 12, 16, 0.78);
        }
        #match-dialog {
            width: 94%;
            max-width: 120;
            height: 85%;
            max-height: 26;
            background: #181c24;
            border: heavy #38bdf8;
            padding: 1 2;
        }
        #match-title {
            height: auto;
            margin-bottom: 1;
        }
        #match-table {
            height: 1fr;
            background: #111318;
            border: solid #2a3140;
            overflow-x: auto;
            overflow-y: auto;
        }
        #match-actions {
            margin-top: 1;
            height: auto;
            align-horizontal: right;
        }
        #match-actions Button {
            min-width: 8;
            height: 3;
            margin-left: 1;
            border: solid #334155;
            background: #232936;
            color: #f8fafc;
        }
        #match-open {
            border: solid #38bdf8;
        }
        """
    )

    def __init__(self, query: str, matches: list[dict], target_mode: str = "view"):
        super().__init__()
        self.query_str = query
        self.matches = matches
        self.target_mode = target_mode

    def compose(self) -> ComposeResult:
        hint = (
            "Enter to add to Compare"
            if self.target_mode == "compare"
            else "Enter to open  |  [c] add to Compare"
        )
        with Vertical(id="match-dialog"):
            yield Static(
                f"[bold #38bdf8]{len(self.matches)} matches for '{escape(self.query_str)}'[/]  "
                f"[#94a3b8](sorted by Enrollment / last-6 ID)  {SEPERATOR}  {hint}  {SEPERATOR}  Esc to close[/]",
                id="match-title",
            )
            yield DataTable(id="match-table", cursor_type="row")
            with Horizontal(id="match-actions"):
                yield Button(
                    "Add" if self.target_mode == "compare" else "Open",
                    id="match-open",
                )
                if self.target_mode != "compare":
                    yield Button("+ Compare", id="match-cmp")
                yield Button("Cancel", id="match-cancel")

    def on_mount(self) -> None:
        table = self.query_one("#match-table", DataTable)
        for col in (
            "Enrollment Number",
            "Admission Number",
            "Name",
            "Programme",
            "Graduation Period",
            "CGPA",
        ):
            table.add_column(col)
        for s in self.matches:
            table.add_row(
                s["enr"] or "-",
                s["adm"],
                s["name"],
                s["prog"],
                s["grad_label"] or "-",
                f"{s['cgpa']:.2f}",
            )
        table.focus()

    def on_button_pressed(self, event: Button.Pressed) -> None:
        bid = event.button.id
        table = self.query_one("#match-table", DataTable)
        if bid == "match-cancel":
            self.action_cancel()
        elif bid == "match-cmp":
            self.action_add_to_compare()
        elif bid == "match-open" and 0 <= table.cursor_row < len(self.matches):
            self.dismiss((self.target_mode, self.matches[table.cursor_row]))

    def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
        if 0 <= event.cursor_row < len(self.matches):
            self.dismiss((self.target_mode, self.matches[event.cursor_row]))

    def action_add_to_compare(self) -> None:
        table = self.query_one("#match-table", DataTable)
        if 0 <= table.cursor_row < len(self.matches):
            self.dismiss(("compare", self.matches[table.cursor_row]))

    def action_cancel(self) -> None:
        self.dismiss(None)


class Explorer(App):
    TITLE = "CGPA Explorer"
    BINDINGS: ClassVar[list[Binding]] = [
        Binding("ctrl+q", "quit", "Quit"),
        Binding("q", "quit_if_not_input", "Quit", show=False),
        Binding("/", "focus_search", "Search"),
        Binding("f", "focus_filter", "Filter"),
        Binding("?", "show_notations_help", "Notations"),
        Binding("1", "tab_1", "Overview"),
        Binding("2", "tab_2", "Programmes"),
        Binding("3", "tab_3", "Trends"),
        Binding("4", "tab_4", "Toppers"),
        Binding("5", "tab_5", "Compare"),
        Binding("6", "tab_6", "Quality"),
        Binding("7", "tab_7", "Guide"),
        Binding("s", "cycle_sort", "Sort"),
        Binding("r", "reverse_sort", "Reverse"),
        Binding("t", "cycle_toppers", "Board"),
        Binding("a", "add_current_compare", "Add Compare"),
        Binding("d", "remove_compare", "Delete Compare", show=False),
        Binding("x", "clear_compare", "Clear Compare", show=False),
        Binding("escape", "blur_input", "Unfocus", show=False),
    ]

    CSS = inspect.cleandoc(Path("css.css").read_text(encoding="utf-8"))

    def __init__(self, students, data, dq):
        super().__init__()
        self.students = students
        self.data = data
        self.stats = data["progs"]
        self.dq = dq
        self.current_student: dict | None = None
        self.prog_sort_idx = 3
        self.prog_sort_desc = True
        self.prog_filter = ""
        self.prog_names: list[str] = []
        self.topper_mode_idx = 0
        self.top_sort_col = "cgpa"
        self.top_sort_desc = True
        self.top_filter = ""
        self.topper_rows: list[tuple[str, dict]] = []
        self.compare_list: list[dict] = []
        self.cmp_sort_col = "cgpa"
        self.cmp_sort_desc = True
        self.guide_filter = ""
        self.guide_keys: list[str] = [x[0] for x in HELP_LIST]

    def compose(self) -> ComposeResult:
        with Horizontal(id="topbar"):
            with Horizontal(id="brand-row"):
                yield Static(
                    f"[bold #38bdf8]CGPA Explorer[/]  [#94a3b8]{len(self.students)} students {SEPERATOR} {len(self.stats)} programmes[/]",
                    id="brand",
                )
                yield Button("?", id="btn-help", classes="action-btn")
            yield Input(
                placeholder="Search Name / Admission Number / Enrollment Number",
                id="adm-input",
                classes="flat-input",
            )

        yield Static("", id="status-bar", classes="status-bar")

        with TabbedContent(id="tabs"):
            with TabPane("1 Overview", id="tab-1"):
                with Horizontal(id="student-bar-row"):
                    yield ScrollPanel("", id="student-bar", classes="status-bar-scroll")
                    yield Button("+ Compare", id="btn-ov-compare", classes="action-btn")
                with Horizontal(classes="kpi-row"):
                    yield ScrollPanel("", id="kpi-cgpa", classes="kpi")
                    yield ScrollPanel("", id="kpi-rank", classes="kpi kpi-green")
                    yield ScrollPanel("", id="kpi-z", classes="kpi kpi-amber")
                    yield ScrollPanel("", id="kpi-overall", classes="kpi kpi-purple")
                    yield ScrollPanel(
                        "", id="kpi-cross", classes="kpi kpi-rose kpi-last"
                    )
                with Horizontal(id="dash-body"):
                    with Vertical(id="left-col"):
                        yield ChartBox(id="bands-panel", classes="panel")
                        yield ChartBox(id="box-panel", classes="panel")
                    with Vertical(id="mid-col"):
                        yield ChartBox(id="compare-panel", classes="panel")
                        yield ChartBox(id="split-panel", classes="panel")
                    with Vertical(id="right-col"):
                        yield ScrollPanel("", id="user-math-panel", classes="panel")
                        yield ScrollPanel("", id="prog-mini-panel", classes="panel")

            with TabPane("2 Programmes", id="tab-2"):
                with Horizontal(classes="bar-row"):
                    yield ScrollPanel("", id="prog-bar", classes="bar-text")
                    with Horizontal(classes="action-group"):
                        yield Button("Sort", id="btn-prog-sort", classes="action-btn")
                        yield Button("Rev", id="btn-prog-rev", classes="action-btn")
                    yield Input(
                        placeholder="Filter programmes (f)",
                        id="prog-filter",
                        classes="flat-input",
                    )
                with Horizontal(id="prog-split"):
                    yield DataTable(id="prog-table", cursor_type="row")
                    with Vertical(id="prog-right"):
                        yield ChartBox(id="prog-bands-panel", classes="panel")
                        yield ChartBox(id="prog-box-panel", classes="panel")
                        yield ScrollPanel("", id="prog-math-panel", classes="panel")

            with TabPane("3 Trends & Qualifications", id="tab-3"):
                yield ScrollPanel("", id="trends-bar", classes="status-bar-scroll")
                with Horizontal(id="trends-split"):
                    with Vertical(id="trends-left"):
                        yield ChartBox(id="year-bars-panel", classes="panel")
                        yield ChartBox(id="year-spark-panel", classes="panel")
                    with Vertical(id="trends-right"):
                        yield ChartBox(id="qual-panel", classes="panel")
                        yield ChartBox(id="div-panel", classes="panel")

            with TabPane("4 Toppers", id="tab-4"):
                with Horizontal(classes="bar-row"):
                    yield ScrollPanel("", id="top-bar", classes="bar-text")
                    with Horizontal(classes="action-group"):
                        yield Button("Board", id="btn-top-board", classes="action-btn")
                        yield Button("Sort", id="btn-top-sort", classes="action-btn")
                        yield Button("Rev", id="btn-top-rev", classes="action-btn")
                        yield Button("+ Cmp", id="btn-top-cmp", classes="action-btn")
                    yield Input(
                        placeholder="Filter name / ID / programme / date (f)",
                        id="top-filter",
                        classes="flat-input",
                    )
                with Horizontal(id="top-split"):
                    yield DataTable(id="top-table", cursor_type="row")
                    with Vertical(id="top-right"):
                        yield ScrollPanel("", id="top-card", classes="panel")
                        yield ChartBox(id="top-cmp", classes="panel")

            with TabPane("5 Compare", id="tab-5"):
                with Horizontal(classes="bar-row"):
                    yield ScrollPanel("", id="cmp-bar", classes="bar-text")
                    with Horizontal(classes="action-group"):
                        yield Button("Sort", id="btn-cmp-sort", classes="action-btn")
                        yield Button("Del", id="btn-cmp-del", classes="action-btn")
                        yield Button("Clear", id="btn-cmp-clr", classes="action-btn")
                    yield Input(
                        placeholder="Add student by Name / Admission / Enrollment",
                        id="cmp-input",
                        classes="flat-input",
                    )
                with Horizontal(id="cmp-split"):
                    yield DataTable(id="cmp-table", cursor_type="row")
                    with Vertical(id="cmp-right"):
                        yield ChartBox(id="cmp-cgpa-chart", classes="panel")
                        yield ChartBox(id="cmp-z-chart", classes="panel")
                        yield ScrollPanel("", id="cmp-summary", classes="panel")

            with TabPane("6 Quality", id="tab-6"):
                with Horizontal(classes="kpi-row"):
                    yield ScrollPanel("", id="dq-kpi-raw", classes="kpi")
                    yield ScrollPanel("", id="dq-kpi-valid", classes="kpi kpi-green")
                    yield ScrollPanel("", id="dq-kpi-dups", classes="kpi kpi-amber")
                    yield ScrollPanel(
                        "", id="dq-kpi-bad", classes="kpi kpi-rose kpi-last"
                    )
                with Horizontal(id="dq-split"):
                    with Vertical(id="dq-left"):
                        yield ScrollPanel("", id="dq-checks", classes="panel")
                    with Vertical(id="dq-right"):
                        yield ChartBox(id="dq-complete", classes="panel")
                        yield ScrollPanel("", id="dq-issues", classes="panel")

            with TabPane("7 Guide", id="tab-7"):
                yield Static(
                    "[#94a3b8]Select any term or mathematical notation to see a plain-language explanation.[/]",
                    classes="status-bar",
                )
                with Horizontal(id="guide-split"):
                    with Vertical(id="guide-left"):
                        yield Input(
                            placeholder="Filter terms and notations (f)...",
                            id="guide-filter",
                            classes="flat-input",
                        )
                        yield DataTable(id="guide-table", cursor_type="row")
                    yield ScrollPanel("", id="guide-detail", classes="panel", wrap=True)
        yield Footer()

    def on_mount(self) -> None:
        self._set_panel_titles()
        self._show_dataset_overview()
        self._rebuild_prog_table()
        self._populate_trends()
        self._rebuild_toppers()
        self._rebuild_compare()
        self._populate_data_quality()
        self._rebuild_guide_table()
        self._apply_responsive_layout(self.size)

    def on_button_pressed(self, event: Button.Pressed) -> None:
        bid = event.button.id
        if isinstance(self.focused, Input):
            self.set_focus(None)
        if bid == "btn-help":
            self.push_screen(HelpModal("math_notations"))
        elif bid == "btn-ov-compare":
            if self.current_student is not None:
                self._add_to_compare(self.current_student)
                self.notify(f"Added {self.current_student['name']} to Compare")
            else:
                self.notify("Search and select a student first.")
        elif bid in ("btn-prog-sort", "btn-top-sort", "btn-cmp-sort"):
            self.action_cycle_sort()
        elif bid in ("btn-prog-rev", "btn-top-rev"):
            self.action_reverse_sort()
        elif bid == "btn-top-board":
            self.action_cycle_toppers()
        elif bid == "btn-top-cmp":
            self.action_add_current_compare()
        elif bid == "btn-cmp-del":
            self.action_remove_compare()
        elif bid == "btn-cmp-clr":
            self.action_clear_compare()

    def on_resize(self, event: events.Resize) -> None:
        self._apply_responsive_layout(event.size)

    def _apply_responsive_layout(self, size: Size) -> None:
        w, h = size.width, size.height
        is_xs = w < BP_XS
        is_narrow = w < BP_NARROW
        is_md = BP_NARROW <= w < BP_MD
        is_short = h < BP_SHORT

        self.screen.set_class(is_xs, "-xs")
        self.screen.set_class(is_narrow, "-narrow")
        self.screen.set_class(is_md, "-md")
        self.screen.set_class(is_short, "-short")

        labels = TAB_LABELS_COMPACT if is_narrow else TAB_LABELS_WIDE
        tabs_widget = self.query_one("#tabs", TabbedContent)
        for tab_id, label in labels.items():
            try:
                tab = tabs_widget.get_tab(tab_id)
                if str(tab.label) != label:
                    tab.label = label
            except Exception:
                pass

    def _set_panel_titles(self) -> None:
        titles = {
            "#bands-panel": "CGPA Band Distribution",
            "#box-panel": "Spread & Quartiles",
            "#compare-panel": "CGPA Benchmarks",
            "#split-panel": "Classmates & Z-Ruler",
            "#user-math-panel": "Student Statistics",
            "#prog-mini-panel": "Programme Statistics",
            "#prog-bands-panel": "Programme Bands",
            "#prog-box-panel": "Programme Quartiles",
            "#prog-math-panel": "Programme Deep Statistics",
            "#year-bars-panel": "Graduates by Period (Year-over-Year & Mean CGPA)",
            "#year-spark-panel": "Graduation Trend & Pearson r",
            "#qual-panel": "Qualification Levels (Share & Average CGPA)",
            "#div-panel": "Division Breakdown (Share & Average CGPA)",
            "#top-card": "Selected Student Summary",
            "#top-cmp": "Student vs Programme",
            "#cmp-cgpa-chart": "CGPA Comparison (0-10)",
            "#cmp-z-chart": "Programme Percentile Comparison (%)",
            "#cmp-summary": "Head-to-Head Verdict",
            "#dq-checks": "Validation & Integrity Audit",
            "#dq-complete": "Column Completeness (%)",
            "#dq-issues": "Sample Flagged Rows",
            "#guide-detail": "Plain-Language Explanation",
        }
        for sel, title in titles.items():
            self.query_one(sel).border_title = title

    def action_show_help(self, topic_key: str) -> None:
        """Open the popup modal for a clicked statistical term or mathematical notation."""
        if topic_key in HELP_MAP:
            self.push_screen(HelpModal(topic_key))

    def action_show_notations_help(self) -> None:
        """Open the Mathematical Notations & Symbols Reference modal."""
        if isinstance(self.focused, Input):
            return
        self.push_screen(HelpModal("math_notations"))

    def _show_dataset_overview(self, error: str | None = None) -> None:
        self.current_student = None
        t = self.data["all"]
        if error:
            self.query_one("#student-bar", ScrollPanel).update(
                f"[bold #f87171]{error}[/]"
            )
        else:
            self.query_one("#student-bar", ScrollPanel).update(
                "[#94a3b8]Search by Name, Admission Number, or Enrollment Number above."
            )

        self.query_one("#kpi-cgpa", ScrollPanel).update(
            f"{hlink('MEAN', 'mean')} / {hlink('MEDIAN', 'median')}\n"
            f"[bold #38bdf8]{t['mean']:.2f}[/]  [#94a3b8]Median {t['median']:.2f}[/]"
        )
        self.query_one("#kpi-rank", ScrollPanel).update(
            f"{hlink('STUDENTS (N)', 'sample_size')}\n"
            f"[bold #4ade80]{t['n']}[/]  [#94a3b8]{len(self.stats)} programmes[/]"
        )
        self.query_one("#kpi-z", ScrollPanel).update(
            f"{hlink('Std / CV', 'std')}\n"
            f"[bold #facc15]{t['std']:.2f}[/]  [#94a3b8]CV {t['cv']:.1f}%[/]"
        )
        self.query_one("#kpi-overall", ScrollPanel).update(
            f"{hlink('Skew', 'skew')} / {hlink('Kurt', 'kurt')}\n"
            f"[bold #a78bfa]{t['skew']:+.2f}[/]  [#94a3b8]Kurt {t['kurt']:+.2f}[/]"
        )
        self.query_one("#kpi-cross", ScrollPanel).update(
            f"{hlink('Gini', 'gini')} / {hlink('HHI', 'hhi')}\n"
            f"[bold #fb7185]{t['gini']:.3f}[/]  [#94a3b8]HHI {self.data['hhi']:.0f}[/]"
        )

        counts = band_counts(t["v"])
        max_c = max(counts) or 1
        rows = [
            (label, float(c), f"{c:>4} ({100.0 * c / t['n']:4.1f}%)", "#60a5fa")
            for (_, _, label), c in zip(BANDS, counts)
        ]
        self.query_one("#bands-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(rows, w, max_c)
        )
        self.query_one("#box-panel", ChartBox).set_renderer(
            lambda w: draw_boxplot(t, w)
        )

        cmp_rows = [
            ("Top", t["top"], f"{t['top']:.2f}", "#4ade80"),
            ("P90", t["p90"], f"{t['p90']:.2f}", "#38bdf8"),
            ("Median", t["median"], f"{t['median']:.2f}", "#facc15"),
            ("Mean", t["mean"], f"{t['mean']:.2f}", "#a78bfa"),
        ]
        self.query_one("#compare-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(cmp_rows, w, 10.0)
        )

        top_q = sum(x >= t["q3"] for x in t["v"])
        mid_q = sum(t["q1"] <= x < t["q3"] for x in t["v"])
        bot_q = t["n"] - top_q - mid_q
        segs = [
            ("Top 25%", top_q, "#4ade80"),
            ("Middle 50%", mid_q, "#38bdf8"),
            ("Bottom 25%", bot_q, "#f87171"),
        ]
        self.query_one("#split-panel", ChartBox).set_renderer(
            lambda w: draw_split_and_zruler(segs, w)
        )

        self.query_one(
            "#user-math-panel", ScrollPanel
        ).border_title = "Dataset Statistics"
        self.query_one("#user-math-panel", ScrollPanel).update(
            format_clickable_kv(
                [
                    (
                        "GM / HM",
                        "alt_means",
                        f"{t['geom_mean']:.2f} / {t['harm_mean']:.2f}",
                        "#e2e8f0",
                    ),
                    (
                        "RMS / Trimmed 10%",
                        "alt_means",
                        f"{t['rms']:.2f} / {t['trim_mean']:.2f}",
                        "#e2e8f0",
                    ),
                    (
                        "Trimean",
                        "quartiles",
                        f"{t['trimean']:.2f} (Midhinge {t['midhinge']:.2f})",
                        "#cbd5e1",
                    ),
                    (
                        "Var / IQR",
                        "std",
                        f"{t['var']:.3f} / {t['iqr']:.2f}",
                        "#facc15",
                    ),
                    (
                        "MAD / AAD",
                        "mod_z",
                        f"{t['mad']:.2f} / {t['aad']:.2f}",
                        "#cbd5e1",
                    ),
                    (
                        "P10 / P90",
                        "percentile",
                        f"{t['p10']:.2f} / {t['p90']:.2f}",
                        "#38bdf8",
                    ),
                    (
                        "P95 / P99",
                        "percentile",
                        f"{t['p95']:.2f} / {t['p99']:.2f}",
                        "#38bdf8",
                    ),
                    (
                        "Mode / H",
                        "entropy",
                        f"{t['mode_val']:.2f} ({t['mode_cnt']}x) {SEPERATOR} {t['entropy']:.2f}b",
                        "#4ade80",
                    ),
                    (
                        "Unique / Ties",
                        None,
                        f"{t['unique']} / {t['ties_pct']:.1f}%",
                        "#cbd5e1",
                    ),
                    (
                        "Outliers",
                        "outliers",
                        f"{t['outliers']} (Tukey 1.5x IQR)",
                        "#fb7185",
                    ),
                    (
                        ">=9% / >=8%",
                        "thresholds",
                        f"{t['ge9']:.1f}% / {t['ge8']:.1f}%",
                        "#4ade80",
                    ),
                ]
            )
        )
        self.query_one(
            "#prog-mini-panel", ScrollPanel
        ).border_title = "Dataset Extremes"
        best_p = max(self.stats, key=lambda p: self.stats[p]["mean"])
        worst_p = min(self.stats, key=lambda p: self.stats[p]["mean"])
        big_p = max(self.stats, key=lambda p: self.stats[p]["n"])
        small_p = min(self.stats, key=lambda p: self.stats[p]["n"])
        self.query_one("#prog-mini-panel", ScrollPanel).update(
            format_clickable_kv(
                [
                    (
                        "Highest Average",
                        "mean",
                        f"{self.stats[best_p]['mean']:.2f} ({best_p})",
                        "#4ade80",
                    ),
                    (
                        "Lowest Average",
                        "mean",
                        f"{self.stats[worst_p]['mean']:.2f} ({worst_p})",
                        "#f87171",
                    ),
                    (
                        "Largest Programme",
                        "sample_size",
                        f"N={self.stats[big_p]['n']} ({big_p})",
                        "#38bdf8",
                    ),
                    (
                        "Smallest Programme",
                        "sample_size",
                        f"N={self.stats[small_p]['n']} ({small_p})",
                        "#facc15",
                    ),
                ]
            )
        )

    def _show_student(self, s: dict) -> None:
        self.current_student = s
        t = self.stats[s["prog"]]
        ahead_pct = s["ahead_pct"]
        if ahead_pct < 10:
            verdict, v_color = "Top 10%", "#4ade80"
        elif ahead_pct < 25:
            verdict, v_color = "Top 25%", "#38bdf8"
        elif ahead_pct < 50:
            verdict, v_color = "Upper half", "#facc15"
        else:
            verdict, v_color = "Lower half", "#f87171"

        yr_s = f" {SEPERATOR} {escape(s['grad_label'])}" if s["grad_label"] else ""
        qual_s = (
            f" {SEPERATOR} {escape(s['qual'])}" if s["qual"] != "Unspecified" else ""
        )
        div_s = f" {SEPERATOR} {escape(s['div'])}" if s["div"] != "Unspecified" else ""
        enr_s = f" {SEPERATOR} {escape(s['enr'])}" if s["enr"] else ""
        out_s = f" [bold #fb7185][{s['tukey']}][/]" if s["tukey"] != "Normal" else ""

        self.query_one("#student-bar", ScrollPanel).update(
            f"[bold #f8fafc]{escape(s['name'])}[/] [#94a3b8]{escape(s['adm'])}{enr_s} {SEPERATOR} "
            f"{escape(s['prog'])}{qual_s}{yr_s}{div_s}[/]  [bold {v_color}]{verdict}[/]{out_s}"
        )

        self.query_one("#kpi-cgpa", ScrollPanel).update(
            f"{hlink('CGPA', 'cgpa')} [#94a3b8]({s['cgpa'] * 10:.1f}%)[/]\n"
            f"[bold #38bdf8]{s['cgpa']:.2f}[/]  [#94a3b8]{s['dev_mean']:+.2f} vs mean[/]"
        )
        self.query_one("#kpi-rank", ScrollPanel).update(
            f"{hlink('PROGRAMME RANK', 'rank')} / {hlink('PERCENTILE', 'percentile')}\n"
            f"[bold #4ade80]#{s['rank']}/{t['n']}[/]  [#94a3b8]Dense #{s['dense_rank']} {SEPERATOR} P{s['pct']:.1f}[/]"
        )
        self.query_one("#kpi-z", ScrollPanel).update(
            f"{hlink('Z', 'z_score')} / {hlink('T / Stanine', 't_stanine')}\n"
            f"[bold #facc15]{s['z']:+.2f}[/]  [#94a3b8]T {s['t_score']:.1f} {SEPERATOR} S{s['stanine']}[/]"
        )
        self.query_one("#kpi-overall", ScrollPanel).update(
            f"{hlink('OVERALL', 'z_score')} [#94a3b8](Z / Raw)[/]\n"
            f"[bold #a78bfa]#{s['overall']}[/]  [#94a3b8]Raw #{s['raw_overall']}/{s['total']}[/]"
        )
        self.query_one("#kpi-cross", ScrollPanel).update(
            f"[#94a3b8]CROSS-PROGRAMME[/]\n"
            f"[bold #fb7185]{s['beats_progs']}/{s['num_progs']} averages[/]  [#94a3b8]#1 in {s['top_in_progs']}[/]"
        )

        counts = band_counts(t["v"])
        max_c = max(counts) or 1
        hi_idx = band_index(s["cgpa"])
        rows = [
            (
                label,
                float(c),
                f"{c:>3} ({100.0 * c / t['n']:4.1f}%)"
                + (" <YOU" if i == hi_idx else "     "),
                "#475569",
            )
            for i, ((_, _, label), c) in enumerate(zip(BANDS, counts))
        ]
        self.query_one("#bands-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(rows, w, max_c, highlight_idx=hi_idx)
        )
        self.query_one("#box-panel", ChartBox).set_renderer(
            lambda w: draw_boxplot(t, w, student_cgpa=s["cgpa"])
        )

        cmp_rows = [
            ("You", s["cgpa"], f"{s['cgpa']:.2f}", "#38bdf8"),
            ("Mean", t["mean"], f"{t['mean']:.2f}", "#a78bfa"),
            ("Median", t["median"], f"{t['median']:.2f}", "#facc15"),
            ("Top", t["top"], f"{t['top']:.2f}", "#4ade80"),
        ]
        self.query_one("#compare-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(cmp_rows, w, 10.0, highlight_idx=0)
        )

        segs = [
            ("Above you", s["ahead"], "#f87171"),
            ("Same as you", s["tied"], "#facc15"),
            ("Below you", s["below"], "#4ade80"),
        ]
        self.query_one("#split-panel", ChartBox).set_renderer(
            lambda w: draw_split_and_zruler(
                segs, w, z=s["z"], actual_pct=s["pct"], norm_cdf=s["norm_cdf"]
            )
        )

        nxt = (
            "Topper!"
            if s["next"] is None
            else f"+{s['next'] - s['cgpa']:.2f} ({s['next']:.2f})"
        )
        prv = (
            "Lowest"
            if s["prev"] is None
            else f"-{s['cgpa'] - s['prev']:.2f} ({s['prev']:.2f})"
        )
        yr_rk = f"#{s['year_rank']}/{s['year_n']}" if s["year_rank"] else "N/A"
        self.query_one(
            "#user-math-panel", ScrollPanel
        ).border_title = "Student Statistics"
        self.query_one("#user-math-panel", ScrollPanel).update(
            format_clickable_kv(
                [
                    (
                        "Graduation / Qualification",
                        "rank",
                        f"{yr_rk} {SEPERATOR} #{s['qual_rank']}/{s['qual_n']}",
                        "#38bdf8",
                    ),
                    (
                        "Division / Reverse Rank",
                        "rank",
                        f"#{s['div_rank']}/{s['div_n']} {SEPERATOR} Bottom #{s['rev_rank']}",
                        "#cbd5e1",
                    ),
                    (
                        "Quartile / Decile",
                        "quartiles",
                        f"Q{s['quartile']} {SEPERATOR} Decile {s['decile']}/10",
                        "#4ade80",
                    ),
                    (
                        "Mod Z / IQ-eq",
                        "mod_z",
                        f"{s['mod_z']:+.2f} {SEPERATOR} IQ-eq {s['iq_eq']:.0f}",
                        "#facc15",
                    ),
                    (
                        "Gaussian CDF vs Actual",
                        "gauss",
                        f"{s['norm_cdf']:.1f}% vs {s['pct']:.1f}%",
                        "#38bdf8",
                    ),
                    (
                        "Range Position",
                        "cgpa",
                        f"{s['minmax']:.1f}% of [Low..Top]",
                        "#cbd5e1",
                    ),
                    (
                        "vs Mean / Median",
                        "median",
                        f"{s['dev_mean']:+.2f} / {s['dev_med']:+.2f} ({s['ratio_mean']:.3f}x)",
                        "#e2e8f0",
                    ),
                    ("Next Up", None, nxt, "#4ade80"),
                    ("Next Down", None, prv, "#f87171"),
                    (
                        "Gap to Top / P90",
                        "percentile",
                        f"{s['gap_top']:.2f} / {s['gap_p90']:+.2f}",
                        "#a78bfa",
                    ),
                    (
                        "Tukey Fence",
                        "outliers",
                        s["tukey"],
                        "#fb7185" if s["tukey"] != "Normal" else "#94a3b8",
                    ),
                ]
            )
        )

        self.query_one(
            "#prog-mini-panel", ScrollPanel
        ).border_title = "Programme Statistics"
        self.query_one("#prog-mini-panel", ScrollPanel).update(
            format_clickable_kv(
                [
                    ("Programme", None, s["prog"], "bold #f8fafc"),
                    (
                        "Means",
                        "alt_means",
                        f"GM {t['geom_mean']:.2f} {SEPERATOR} HM {t['harm_mean']:.2f} {SEPERATOR} RMS {t['rms']:.2f}",
                        "#e2e8f0",
                    ),
                    (
                        "Spread",
                        "std",
                        f"Std {t['std']:.2f} {SEPERATOR} IQR {t['iqr']:.2f} {SEPERATOR} MAD {t['mad']:.2f}",
                        "#facc15",
                    ),
                    (
                        "Shape",
                        "skew",
                        f"Skew {t['skew']:+.2f} {SEPERATOR} Kurt {t['kurt']:+.2f} {SEPERATOR} Gini {t['gini']:.3f}",
                        "#a78bfa",
                    ),
                    (
                        "Mode / H",
                        "entropy",
                        f"{t['mode_val']:.2f} ({t['mode_cnt']}x) {SEPERATOR} H {t['entropy']:.2f}b",
                        "#4ade80",
                    ),
                ]
            )
        )

    def _filtered_sorted_programmes(self) -> list[str]:
        q = self.prog_filter.strip().lower()
        pool = [p for p in self.stats if q in p.lower()] if q else list(self.stats)
        key_name, _, _ = PROG_SORT_COLS[self.prog_sort_idx]
        if key_name == "prog":
            return sorted(pool, key=lambda p: p.lower(), reverse=self.prog_sort_desc)
        return sorted(
            pool,
            key=lambda p: (self.stats[p][key_name], p.lower()),
            reverse=self.prog_sort_desc,
        )

    def _rebuild_prog_table(self, keep_prog: str | None = None) -> None:
        self.prog_names = self._filtered_sorted_programmes()
        _, col_label, _ = PROG_SORT_COLS[self.prog_sort_idx]
        arrow = SORT_DESC if self.prog_sort_desc else SORT_ASC
        self.query_one("#prog-bar", ScrollPanel).update(
            f"[bold #38bdf8]{len(self.prog_names)}/{len(self.stats)}[/] programmes  {SEPERATOR}  "
            f"Sort: [bold #38bdf8]{col_label} {arrow}[/] (click header / [bold]s[/]/[bold]r[/])  "
            f"{SEPERATOR}  {hlink('HHI', 'hhi')} {self.data['hhi']:.0f}"
        )

        table = self.query_one("#prog-table", DataTable)
        table.clear(columns=True)
        for i, (key_name, label, _) in enumerate(PROG_SORT_COLS):
            hdr = f"{label} {arrow}" if i == self.prog_sort_idx else label
            table.add_column(hdr, key=key_name)

        for p in self.prog_names:
            t = self.stats[p]
            table.add_row(
                p,
                str(t["n"]),
                f"{t['share_pct']:.1f}%",
                f"{t['mean']:.2f}",
                f"{t['median']:.2f}",
                f"{t['std']:.2f}",
                f"{t['top']:.2f}",
                f"{t['skew']:+.2f}",
                f"{t['gini']:.3f}",
                f"{t['ge8']:.0f}%",
                key=p,
            )

        if self.prog_names:
            row_idx = (
                self.prog_names.index(keep_prog) if keep_prog in self.prog_names else 0
            )
            table.move_cursor(row=row_idx)
            self._show_programme(self.prog_names[row_idx])

    def _show_programme(self, prog: str) -> None:
        t = self.stats[prog]
        counts = band_counts(t["v"])
        max_c = max(counts) or 1
        rows = [
            (label, float(c), f"{c:>3} ({100.0 * c / t['n']:4.1f}%)", "#60a5fa")
            for (_, _, label), c in zip(BANDS, counts)
        ]
        bands_box = self.query_one("#prog-bands-panel", ChartBox)
        bands_box.border_title = f"{prog} (N={t['n']})"
        bands_box.set_renderer(lambda w: draw_hbar_chart(rows, w, max_c))
        self.query_one("#prog-box-panel", ChartBox).set_renderer(
            lambda w: draw_boxplot(t, w)
        )
        self.query_one("#prog-math-panel", ScrollPanel).update(
            format_prog_math(prog, t)
        )

    def _populate_trends(self) -> None:
        grads = self.data["grads"]
        grad_order = self.data["grad_order"]
        quals = self.data["quals"]
        divs = self.data["divs"]
        r = self.data["year_cgpa_r"]
        r_str = "N/A" if r is None else f"{r:+.3f}"

        self.query_one("#trends-bar", ScrollPanel).update(
            f"[bold #38bdf8]{len(grad_order)}[/] graduation periods  {SEPERATOR}  "
            f"[bold #4ade80]{len(quals)}[/] qualifications  {SEPERATOR}  "
            f"[bold #facc15]{len(divs)}[/] divisions  {SEPERATOR}  "
            f"{hlink('Pearson r', 'pearson')} = [bold #a78bfa]{r_str}[/]"
        )

        show_periods = grad_order[-12:]
        max_yn = max((grads[lbl]["n"] for lbl in show_periods), default=1)
        yr_rows = []
        for lbl in show_periods:
            gt = grads[lbl]
            yoy = "" if gt["yoy_pct"] is None else f" {gt['yoy_pct']:+4.0f}%"
            yr_rows.append(
                (
                    lbl,
                    gt["n"],
                    f"N={gt['n']:>4} mean {gt['mean']:.2f}{yoy}",
                    "#38bdf8",
                )
            )
        self.query_one("#year-bars-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(yr_rows, w, max_yn)
        )
        self.query_one("#year-spark-panel", ChartBox).set_renderer(
            lambda w: draw_year_sparkline(grads, grad_order, r, w)
        )

        q_sorted = sorted(quals.items(), key=lambda kv: -kv[1]["n"])[:8]
        max_qn = max((v["n"] for _, v in q_sorted), default=1)
        q_rows = [
            (
                k,
                v["n"],
                f"N={v['n']:>4} ({v['share_pct']:4.1f}%) mean {v['mean']:.2f}",
                "#4ade80",
            )
            for k, v in q_sorted
        ]
        self.query_one("#qual-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(q_rows, w, max_qn)
        )

        d_sorted = sorted(divs.items(), key=lambda kv: -kv[1]["n"])[:8]
        max_dn = max((v["n"] for _, v in d_sorted), default=1)
        d_rows = [
            (
                k,
                v["n"],
                f"N={v['n']:>4} ({v['share_pct']:4.1f}%) mean {v['mean']:.2f}",
                "#facc15",
            )
            for k, v in d_sorted
        ]
        self.query_one("#div-panel", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(d_rows, w, max_dn)
        )

    def _topper_base_rows(
        self,
    ) -> tuple[list[tuple[str, dict]], tuple[tuple[str, str], ...]]:
        mode_key, _ = TOPPER_MODES[self.topper_mode_idx]
        if mode_key in ("top100", "bot100"):
            rev = mode_key == "top100"
            ordered = sorted(
                self.students,
                key=lambda s: (s["cgpa"] if rev else -s["cgpa"],),
                reverse=True,
            )[:100]
            rows = [(str(i), s) for i, s in enumerate(ordered, 1)]
            cols = (
                ("cat", "#"),
                ("enr", "Enrollment Number"),
                ("adm", "Admission Number"),
                ("name", "Name"),
                ("prog", "Programme"),
                ("grad", "Graduation Date"),
                ("cgpa", "CGPA"),
                ("z", "Z"),
            )
            return rows, cols

        bucket_map = {
            "prog": ("Programme", self.data["progs"]),
            "year": ("Graduation Period", self.data["grads"]),
            "qual": ("Qualification", self.data["quals"]),
            "div": ("Division", self.data["divs"]),
        }
        cat_label, buckets = bucket_map[mode_key]
        rows = [(str(k), bt["top3"][0]) for k, bt in buckets.items() if bt["top3"]]
        cols = (
            ("cat", cat_label),
            ("enr", "Enrollment Number"),
            ("adm", "Admission Number"),
            ("name", "Topper"),
            ("cgpa", "CGPA"),
            ("z", "Z"),
        )
        return rows, cols

    def _topper_sort_key(self, item: tuple[str, dict], col: str):
        cat, s = item
        if col == "cat":
            return (int(cat), "") if cat.isdigit() else (0, cat.lower())
        if col == "enr":
            return _tail6_key(s["enr"] or s["adm"])
        if col == "adm":
            return _tail6_key(s["adm"])
        if col == "name":
            return s["name"].lower()
        if col == "prog":
            return s["prog"].lower()
        if col == "grad":
            return s["grad_key"] or (0, 0)
        if col == "z":
            return s["z"]
        return s["cgpa"]

    def _rebuild_toppers(self) -> None:
        _, mode_label = TOPPER_MODES[self.topper_mode_idx]
        rows, cols = self._topper_base_rows()
        col_keys = [c[0] for c in cols]
        if self.top_sort_col not in col_keys:
            self.top_sort_col = "cgpa"
            self.top_sort_desc = True

        q = self.top_filter.strip().lower()
        if q:
            rows = [
                (cat, s)
                for cat, s in rows
                if q in cat.lower()
                or q in s["name"].lower()
                or q in s["adm"].lower()
                or q in s["enr"].lower()
                or q in s["prog"].lower()
                or q in s["grad_label"].lower()
            ]

        rows = sorted(
            rows,
            key=lambda it: self._topper_sort_key(it, self.top_sort_col),
            reverse=self.top_sort_desc,
        )
        self.topper_rows = rows

        arrow = SORT_DESC if self.top_sort_desc else SORT_ASC
        self.query_one("#top-bar", ScrollPanel).update(
            f"[bold #38bdf8]{mode_label}[/] (N={len(rows)})  {SEPERATOR}  "
            f"[bold]t[/] switch  {SEPERATOR}  click header/[bold]s[/]/[bold]r[/] sort  "
            f"{SEPERATOR}  [bold]Enter[/] open / [bold]a[/] compare"
        )

        table = self.query_one("#top-table", DataTable)
        table.clear(columns=True)
        for key, label in cols:
            hdr = f"{label} {arrow}" if key == self.top_sort_col else label
            table.add_column(hdr, key=key)

        for cat, s in rows:
            if len(cols) == 8:
                table.add_row(
                    cat,
                    s["enr"] or "-",
                    s["adm"],
                    s["name"],
                    s["prog"],
                    s["grad_label"] or "-",
                    f"{s['cgpa']:.2f}",
                    f"{s['z']:+.2f}",
                )
            else:
                table.add_row(
                    cat,
                    s["enr"] or "-",
                    s["adm"],
                    s["name"],
                    f"{s['cgpa']:.2f}",
                    f"{s['z']:+.2f}",
                )

        if rows:
            table.move_cursor(row=0)
            self._show_topper_preview(rows[0][1])

    def _show_topper_preview(self, s: dict) -> None:
        t = self.stats[s["prog"]]
        self.query_one("#top-card", ScrollPanel).update(
            format_clickable_kv(
                [
                    ("Name", None, s["name"], "bold #f8fafc"),
                    (
                        "Admission / Enrollment",
                        None,
                        f"{s['adm']} {SEPERATOR} {s['enr'] or '-'}",
                        "#94a3b8",
                    ),
                    ("Programme", None, s["prog"], "#38bdf8"),
                    (
                        "Qualification / Graduation",
                        None,
                        f"{s['qual']} {SEPERATOR} {s['grad_label'] or '-'}",
                        "#cbd5e1",
                    ),
                    ("Division", None, s["div"], "#facc15"),
                    (
                        "CGPA",
                        "cgpa",
                        f"{s['cgpa']:.2f} (Top {t['top']:.2f})",
                        "bold #4ade80",
                    ),
                    (
                        "Programme Rank",
                        "rank",
                        f"#{s['rank']}/{t['n']} (P{s['pct']:.1f})",
                        "#4ade80",
                    ),
                    (
                        "Overall",
                        "z_score",
                        f"Z #{s['overall']} {SEPERATOR} Raw #{s['raw_overall']}",
                        "#a78bfa",
                    ),
                    (
                        "Z / Stanine",
                        "t_stanine",
                        f"{s['z']:+.2f} {SEPERATOR} S{s['stanine']} {SEPERATOR} {s['tukey']}",
                        "#facc15",
                    ),
                ]
            )
        )
        cmp_rows = [
            ("Student", s["cgpa"], f"{s['cgpa']:.2f}", "#38bdf8"),
            ("Programme Mean", t["mean"], f"{t['mean']:.2f}", "#a78bfa"),
            ("Programme Median", t["median"], f"{t['median']:.2f}", "#facc15"),
            (
                "University Mean",
                self.data["all"]["mean"],
                f"{self.data['all']['mean']:.2f}",
                "#4ade80",
            ),
        ]
        self.query_one("#top-cmp", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(cmp_rows, w, 10.0, highlight_idx=0)
        )

    def _add_to_compare(self, s: dict) -> None:
        if all(
            x["adm"] != s["adm"] or x["name"] != s["name"] for x in self.compare_list
        ):
            self.compare_list.append(s)
        self._rebuild_compare()

    def _cmp_sort_key(self, s: dict, col: str):
        if col == "name":
            return s["name"].lower()
        if col == "adm":
            return _tail6_key(s["adm"])
        if col == "prog":
            return s["prog"].lower()
        if col == "rank":
            return s["rank"]
        if col == "pct":
            return s["pct"]
        if col == "z":
            return s["z"]
        if col == "stanine":
            return s["stanine"]
        if col == "overall":
            return s["overall"]
        return s["cgpa"]

    def _rebuild_compare(self) -> None:
        cols = (
            ("name", "Name"),
            ("adm", "Admission Number"),
            ("prog", "Programme"),
            ("cgpa", "CGPA"),
            ("rank", "Rank"),
            ("pct", "Percentile %"),
            ("z", "Z"),
            ("stanine", "Stanine"),
            ("overall", "Overall Rank"),
        )
        self.compare_list.sort(
            key=lambda s: self._cmp_sort_key(s, self.cmp_sort_col),
            reverse=self.cmp_sort_desc,
        )
        arrow = SORT_DESC if self.cmp_sort_desc else SORT_ASC
        self.query_one("#cmp-bar", ScrollPanel).update(
            f"Comparing [bold #38bdf8]{len(self.compare_list)}[/] students  {SEPERATOR}  "
            f"Click header to sort  {SEPERATOR}  [bold]d[/] remove  {SEPERATOR}  [bold]x[/] clear  "
            f"{SEPERATOR}  [bold]Enter[/] open"
        )

        table = self.query_one("#cmp-table", DataTable)
        table.clear(columns=True)
        for key, label in cols:
            hdr = f"{label} {arrow}" if key == self.cmp_sort_col else label
            table.add_column(hdr, key=key)

        for s in self.compare_list:
            table.add_row(
                s["name"],
                s["adm"],
                s["prog"],
                f"{s['cgpa']:.2f}",
                f"#{s['rank']}",
                f"{s['pct']:.1f}%",
                f"{s['z']:+.2f}",
                f"S{s['stanine']}",
                f"#{s['overall']}",
            )

        palette = ("#38bdf8", "#4ade80", "#facc15", "#a78bfa", "#fb7185", "#60a5fa")
        if not self.compare_list:
            self.query_one("#cmp-cgpa-chart", ChartBox).set_renderer(
                lambda _w: Text(
                    "Add 2 or more students above (or press 'a' on Overview/Toppers).",
                    style="#64748b",
                    no_wrap=True,
                    overflow="ignore",
                )
            )
            self.query_one("#cmp-z-chart", ChartBox).set_renderer(
                lambda _w: Text(
                    "Percentile bars will appear here.",
                    style="#64748b",
                    no_wrap=True,
                    overflow="ignore",
                )
            )
            self.query_one("#cmp-summary", ScrollPanel).update(
                "[#64748b]Add students to see head-to-head CGPA and Z-score leaders.[/]"
            )
            return

        cg_rows = [
            (s["name"], s["cgpa"], f"{s['cgpa']:.2f}", palette[i % len(palette)])
            for i, s in enumerate(self.compare_list[:8])
        ]
        self.query_one("#cmp-cgpa-chart", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(cg_rows, w, 10.0)
        )

        pct_rows = [
            (
                s["name"],
                s["pct"],
                f"{s['pct']:5.1f}% (Z {s['z']:+.2f})",
                palette[i % len(palette)],
            )
            for i, s in enumerate(self.compare_list[:8])
        ]
        self.query_one("#cmp-z-chart", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(pct_rows, w, 100.0)
        )

        top_cg = max(self.compare_list, key=lambda s: s["cgpa"])
        low_cg = min(self.compare_list, key=lambda s: s["cgpa"])
        top_z = max(self.compare_list, key=lambda s: s["z"])
        gap = top_cg["cgpa"] - low_cg["cgpa"]
        self.query_one("#cmp-summary", ScrollPanel).update(
            f"[bold #4ade80]Highest CGPA:[/] {escape(top_cg['name'])} ({top_cg['cgpa']:.2f})  "
            f"{SEPERATOR}  [#94a3b8]Spread: {gap:.2f}[/]\n"
            f"[bold #facc15]Strongest in Class ({hlink('Z', 'z_score')}):[/] "
            f"{escape(top_z['name'])} (Z {top_z['z']:+.2f}, P{top_z['pct']:.1f})\n"
            f"[#94a3b8]Group Mean CGPA: {st.fmean(s['cgpa'] for s in self.compare_list):.2f}[/]"
        )

    def _populate_data_quality(self) -> None:
        dq = self.dq
        raw = dq["raw_rows"] or 1
        dups = dq["dup_adm_extra"] + dq["dup_enr_extra"]
        bad = dq["invalid_cgpa"] + dq["invalid_year"] + dq["cgpa_div_mismatch"]

        self.query_one("#dq-kpi-raw", ScrollPanel).update(
            f"[#94a3b8]RAW CSV ROWS[/]\n"
            f"[bold #38bdf8]{dq['raw_rows']}[/]  [#94a3b8]Unique Admission {dq['unique_adm']}[/]"
        )
        self.query_one("#dq-kpi-valid", ScrollPanel).update(
            f"[#94a3b8]VALID RECORDS[/]\n"
            f"[bold #4ade80]{dq['valid_rows']}[/]  [#94a3b8]{100.0 * dq['valid_rows'] / raw:.1f}% usable[/]"
        )
        self.query_one("#dq-kpi-dups", ScrollPanel).update(
            f"[#94a3b8]DUPLICATES[/]\n"
            f"[bold #facc15]{dups}[/]  [#94a3b8]Name + Programme {dq['dup_name_prog']}[/]"
        )
        self.query_one("#dq-kpi-bad", ScrollPanel).update(
            f"[#94a3b8]ANOMALIES[/]\n"
            f"[bold #fb7185]{bad}[/]  [#94a3b8]Skipped {dq['skipped_rows']}[/]"
        )

        self.query_one("#dq-checks", ScrollPanel).update(
            format_clickable_kv(
                [
                    (
                        "Duplicate Admission IDs",
                        None,
                        f"{dq['dup_adm_ids']} IDs ({dq['dup_adm_extra']} extra rows)",
                        "#facc15" if dq["dup_adm_ids"] else "#4ade80",
                    ),
                    (
                        "Duplicate Enrollment IDs",
                        None,
                        f"{dq['dup_enr_ids']} IDs ({dq['dup_enr_extra']} extra rows)",
                        "#facc15" if dq["dup_enr_ids"] else "#4ade80",
                    ),
                    (
                        "Duplicate Name + Programme",
                        None,
                        f"{dq['dup_name_prog']} potential duplicates",
                        "#facc15" if dq["dup_name_prog"] else "#4ade80",
                    ),
                    (
                        "Missing CGPA",
                        None,
                        f"{dq['missing_counts'].get('CGPA', 0)} rows",
                        "#fb7185" if dq["missing_counts"].get("CGPA", 0) else "#4ade80",
                    ),
                    (
                        "Invalid CGPA",
                        None,
                        f"{dq['invalid_cgpa']} out-of-range / non-numeric",
                        "#fb7185" if dq["invalid_cgpa"] else "#4ade80",
                    ),
                    (
                        "Invalid Dates",
                        None,
                        f"{dq['invalid_year']} rows",
                        "#fb7185" if dq["invalid_year"] else "#4ade80",
                    ),
                    (
                        "CGPA / Division Clash",
                        None,
                        f"{dq['cgpa_div_mismatch']} mismatches",
                        "#fb7185" if dq["cgpa_div_mismatch"] else "#4ade80",
                    ),
                    (
                        "Programme Case Differences",
                        None,
                        f"{dq['inconsistent_progs']} inconsistent names",
                        "#facc15" if dq["inconsistent_progs"] else "#4ade80",
                    ),
                    (
                        "Division Case Differences",
                        None,
                        f"{dq['inconsistent_divs']} inconsistent labels",
                        "#facc15" if dq["inconsistent_divs"] else "#4ade80",
                    ),
                    (
                        "Tukey Outliers",
                        "outliers",
                        f"{self.data['all']['outliers']} global CGPA outliers",
                        "#38bdf8",
                    ),
                    (
                        "Programme HHI",
                        "hhi",
                        f"{self.data['hhi']:.0f} / 10000 concentration",
                        "#a78bfa",
                    ),
                ]
            )
        )

        comp_rows = []
        for col in (
            "Admission Number",
            "Enrollment Number",
            "Name",
            "Programme",
            "CGPA",
            "Division",
            "Graduation Date",
            "Qualification",
        ):
            if dq["col_present"][col]:
                pct = 100.0 * dq["filled_counts"].get(col, 0) / raw
                color = (
                    "#4ade80"
                    if pct >= 98.0
                    else ("#facc15" if pct >= 80.0 else "#f87171")
                )
                comp_rows.append((col, pct, f"{pct:5.1f}%", color))
            else:
                comp_rows.append((col, 0.0, "absent", "#475569"))

        self.query_one("#dq-complete", ChartBox).set_renderer(
            lambda w: draw_hbar_chart(comp_rows, w, 100.0)
        )

        if dq["issues"]:
            issue_text = "\n".join(
                f"[#fb7185]{SEPERATOR}[/] {escape(x)}" for x in dq["issues"][:6]
            )
        else:
            issue_text = "[bold #4ade80]No invalid values or CGPA-Division mismatches detected.[/]"
        self.query_one("#dq-issues", ScrollPanel).update(issue_text)

    def _rebuild_guide_table(self) -> None:
        q = self.guide_filter.strip().lower()
        items = [
            item
            for item in HELP_LIST
            if not q or q in item[1].lower() or q in item[2].lower()
        ]
        self.guide_keys = [item[0] for item in items]
        table = self.query_one("#guide-table", DataTable)
        table.clear(columns=True)
        table.add_column(f"Topics ({len(items)})")
        for _, title, *_ in items:
            table.add_row(title)
        if self.guide_keys:
            table.move_cursor(row=0)
            self.query_one("#guide-detail", ScrollPanel).update(
                format_help_card(self.guide_keys[0])
            )
        else:
            self.query_one("#guide-detail", ScrollPanel).update(
                "[#64748b]No matching topics.[/]"
            )

    def _handle_match_result(self, result) -> None:
        if not result:
            return
        mode, student = result
        if mode == "compare":
            self._add_to_compare(student)
            self.query_one("#tabs", TabbedContent).active = "tab-5"
        else:
            self.query_one("#tabs", TabbedContent).active = "tab-1"
            self._show_student(student)

    def on_input_submitted(self, event: Input.Submitted) -> None:
        iid = event.input.id
        q = event.value.strip()
        if iid == "adm-input":
            if not q:
                self._show_dataset_overview()
                return
            matches = search_students(self.students, q)
            if not matches:
                self._show_dataset_overview(
                    error=f"No student found matching '{escape(q)}'."
                )
            elif len(matches) == 1:
                self.query_one("#tabs", TabbedContent).active = "tab-1"
                self._show_student(matches[0])
            else:
                self.push_screen(
                    MatchModal(q, matches, target_mode="view"),
                    self._handle_match_result,
                )
        elif iid == "cmp-input":
            if not q:
                return
            matches = search_students(self.students, q)
            if not matches:
                self.query_one("#cmp-bar", ScrollPanel).update(
                    f"[bold #f87171]No student matching '{escape(q)}'.[/]"
                )
            elif len(matches) == 1:
                self._add_to_compare(matches[0])
                event.input.value = ""
            else:
                event.input.value = ""
                self.push_screen(
                    MatchModal(q, matches, target_mode="compare"),
                    self._handle_match_result,
                )

    def on_input_changed(self, event: Input.Changed) -> None:
        iid = event.input.id
        if iid == "prog-filter":
            self.prog_filter = event.value
            self._rebuild_prog_table()
        elif iid == "top-filter":
            self.top_filter = event.value
            self._rebuild_toppers()
        elif iid == "guide-filter":
            self.guide_filter = event.value
            self._rebuild_guide_table()

    def on_data_table_row_highlighted(self, event: DataTable.RowHighlighted) -> None:
        tid = event.data_table.id
        if tid == "prog-table" and 0 <= event.cursor_row < len(self.prog_names):
            self._show_programme(self.prog_names[event.cursor_row])
        elif tid == "top-table" and 0 <= event.cursor_row < len(self.topper_rows):
            self._show_topper_preview(self.topper_rows[event.cursor_row][1])
        elif tid == "guide-table" and 0 <= event.cursor_row < len(self.guide_keys):
            self.query_one("#guide-detail", ScrollPanel).update(
                format_help_card(self.guide_keys[event.cursor_row])
            )

    def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
        tid = event.data_table.id
        if tid == "top-table" and 0 <= event.cursor_row < len(self.topper_rows):
            self.query_one("#tabs", TabbedContent).active = "tab-1"
            self._show_student(self.topper_rows[event.cursor_row][1])
        elif tid == "cmp-table" and 0 <= event.cursor_row < len(self.compare_list):
            self.query_one("#tabs", TabbedContent).active = "tab-1"
            self._show_student(self.compare_list[event.cursor_row])

    def on_data_table_header_selected(self, event: DataTable.HeaderSelected) -> None:
        tid = event.data_table.id
        col_key = str(event.column_key.value)
        if tid == "prog-table":
            keys = [c[0] for c in PROG_SORT_COLS]
            if col_key not in keys:
                return
            idx = keys.index(col_key)
            table = self.query_one("#prog-table", DataTable)
            keep = (
                self.prog_names[table.cursor_row]
                if 0 <= table.cursor_row < len(self.prog_names)
                else None
            )
            if idx == self.prog_sort_idx:
                self.prog_sort_desc = not self.prog_sort_desc
            else:
                self.prog_sort_idx = idx
                self.prog_sort_desc = PROG_SORT_COLS[idx][2]
            self._rebuild_prog_table(keep_prog=keep)
        elif tid == "top-table":
            if col_key == self.top_sort_col:
                self.top_sort_desc = not self.top_sort_desc
            else:
                self.top_sort_col = col_key
                self.top_sort_desc = col_key in ("cgpa", "z", "grad")
            self._rebuild_toppers()
        elif tid == "cmp-table":
            if col_key == self.cmp_sort_col:
                self.cmp_sort_desc = not self.cmp_sort_desc
            else:
                self.cmp_sort_col = col_key
                self.cmp_sort_desc = col_key in ("cgpa", "pct", "z", "stanine")
            self._rebuild_compare()

    def action_cycle_sort(self) -> None:
        if isinstance(self.focused, Input):
            return
        active = self.query_one("#tabs", TabbedContent).active
        if active == "tab-2":
            table = self.query_one("#prog-table", DataTable)
            keep = (
                self.prog_names[table.cursor_row]
                if 0 <= table.cursor_row < len(self.prog_names)
                else None
            )
            self.prog_sort_idx = (self.prog_sort_idx + 1) % len(PROG_SORT_COLS)
            self.prog_sort_desc = PROG_SORT_COLS[self.prog_sort_idx][2]
            self._rebuild_prog_table(keep_prog=keep)
        elif active == "tab-4":
            _, cols = self._topper_base_rows()
            keys = [c[0] for c in cols]
            idx = (
                (keys.index(self.top_sort_col) + 1) % len(keys)
                if self.top_sort_col in keys
                else 0
            )
            self.top_sort_col = keys[idx]
            self.top_sort_desc = self.top_sort_col in ("cgpa", "z", "grad")
            self._rebuild_toppers()
        elif active == "tab-5":
            keys = (
                "name",
                "adm",
                "prog",
                "cgpa",
                "rank",
                "pct",
                "z",
                "stanine",
                "overall",
            )
            idx = (keys.index(self.cmp_sort_col) + 1) % len(keys)
            self.cmp_sort_col = keys[idx]
            self.cmp_sort_desc = self.cmp_sort_col in ("cgpa", "pct", "z", "stanine")
            self._rebuild_compare()

    def action_reverse_sort(self) -> None:
        if isinstance(self.focused, Input):
            return
        active = self.query_one("#tabs", TabbedContent).active
        if active == "tab-2":
            table = self.query_one("#prog-table", DataTable)
            keep = (
                self.prog_names[table.cursor_row]
                if 0 <= table.cursor_row < len(self.prog_names)
                else None
            )
            self.prog_sort_desc = not self.prog_sort_desc
            self._rebuild_prog_table(keep_prog=keep)
        elif active == "tab-4":
            self.top_sort_desc = not self.top_sort_desc
            self._rebuild_toppers()
        elif active == "tab-5":
            self.cmp_sort_desc = not self.cmp_sort_desc
            self._rebuild_compare()

    def action_cycle_toppers(self) -> None:
        if isinstance(self.focused, Input):
            return
        self.topper_mode_idx = (self.topper_mode_idx + 1) % len(TOPPER_MODES)
        self.query_one("#tabs", TabbedContent).active = "tab-4"
        self._rebuild_toppers()

    def action_add_current_compare(self) -> None:
        if isinstance(self.focused, Input):
            return
        active = self.query_one("#tabs", TabbedContent).active
        if active == "tab-1" and self.current_student is not None:
            self._add_to_compare(self.current_student)
            self.notify(f"Added {self.current_student['name']} to Compare")
        elif active == "tab-4":
            table = self.query_one("#top-table", DataTable)
            if 0 <= table.cursor_row < len(self.topper_rows):
                s = self.topper_rows[table.cursor_row][1]
                self._add_to_compare(s)
                self.notify(f"Added {s['name']} to Compare")

    def action_remove_compare(self) -> None:
        if isinstance(self.focused, Input):
            return
        if self.query_one("#tabs", TabbedContent).active != "tab-5":
            return
        table = self.query_one("#cmp-table", DataTable)
        if 0 <= table.cursor_row < len(self.compare_list):
            self.compare_list.pop(table.cursor_row)
            self._rebuild_compare()

    def action_clear_compare(self) -> None:
        if isinstance(self.focused, Input):
            return
        if self.query_one("#tabs", TabbedContent).active == "tab-5":
            self.compare_list.clear()
            self._rebuild_compare()

    def action_focus_search(self) -> None:
        self.query_one("#adm-input", Input).focus()

    def action_focus_filter(self) -> None:
        if isinstance(self.focused, Input):
            return
        active = self.query_one("#tabs", TabbedContent).active
        target = {
            "tab-2": "#prog-filter",
            "tab-4": "#top-filter",
            "tab-5": "#cmp-input",
            "tab-7": "#guide-filter",
        }.get(active)
        if target:
            self.query_one(target, Input).focus()

    def action_blur_input(self) -> None:
        self.set_focus(None)

    def action_quit_if_not_input(self) -> None:
        if not isinstance(self.focused, Input):
            self.exit()

    def _switch_tab(self, tab_id: str) -> None:
        if not isinstance(self.focused, Input):
            self.query_one("#tabs", TabbedContent).active = tab_id

    def action_tab_1(self) -> None:
        self._switch_tab("tab-1")

    def action_tab_2(self) -> None:
        self._switch_tab("tab-2")

    def action_tab_3(self) -> None:
        self._switch_tab("tab-3")

    def action_tab_4(self) -> None:
        self._switch_tab("tab-4")

    def action_tab_5(self) -> None:
        self._switch_tab("tab-5")

    def action_tab_6(self) -> None:
        self._switch_tab("tab-6")

    def action_tab_7(self) -> None:
        self._switch_tab("tab-7")


def main() -> None:
    students, dq = load(DATA_FILE)
    data = analyze(students)
    Explorer(students, data, dq).run()


if __name__ == "__main__":
    main()
