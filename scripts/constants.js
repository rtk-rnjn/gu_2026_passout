const BANDS = [
    [0.0, 6.0, "<6.0"],
    [6.0, 6.5, "6-6.5"],
    [6.5, 7.0, "6.5-7"],
    [7.0, 7.5, "7-7.5"],
    [7.5, 8.0, "7.5-8"],
    [8.0, 8.5, "8-8.5"],
    [8.5, 9.0, "8.5-9"],
    [9.0, 9.5, "9-9.5"],
    [9.5, 10.0, "9.5-10"],
];

const MONTH_NAMES = [
    "", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
];

const MONTH_MAP = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, september: 9, oct: 10, october: 10,
    nov: 11, november: 11, dec: 12, december: 12,
};

const PROG_SORT_COLS = [
    ["prog", "Programme", false],
    ["n", "N", true],
    ["share_pct", "Share %", true],
    ["mean", "Mean", true],
    ["median", "Median", true],
    ["std", "Std", true],
    ["top", "Top", true],
    ["skew", "Skew", true],
    ["gini", "Gini", true],
    ["ge8", ">=8%", true],
];

const TOPPER_MODES = [
    ["top100", "Top 100 Overall"],
    ["bot100", "Bottom 100 Overall"],
    ["prog", "Programme Toppers"],
    ["year", "Graduation Period Toppers"],
    ["qual", "Qualification Toppers"],
    ["div", "Division Toppers"],
];

const HELP_LIST = [
    [
        "math_notations",
        "Mathematical Notations & Symbols Reference",
        "Only standard mathematical and statistical notations are abbreviated in this app; all other labels (names, programmes, divisions, qualifications, dates) are shown in full.\n" +
        "  N                  : Sample size (total number of students in the dataset or group)\n" +
        "  CGPA               : Cumulative Grade Point Average (0 to 10 scale)\n" +
        "  Q1, Q2, Q3         : 1st (25%), 2nd (50% / Median), and 3rd (75%) Quartiles\n" +
        "  IQR                : Interquartile Range (Q3 - Q1), width of the middle 50%\n" +
        "  P10, P90, P95, P99 : 10th, 90th, 95th, and 99th Percentile cutoffs\n" +
        "  Std (\u03C3)            : Population Standard Deviation (spread around the Mean)\n" +
        "  Var (\u03C3\u00B2)           : Variance (Standard Deviation squared)\n" +
        "  CV                 : Coefficient of Variation (Std / Mean, expressed as %)\n" +
        "  MAD / AAD          : Median Absolute Deviation / Average Absolute Deviation\n" +
        "  GM, HM, RMS        : Geometric Mean, Harmonic Mean, Root Mean Square\n" +
        "  Z, Mod Z           : Standard Z-score and Outlier-resistant Modified Z-score\n" +
        "  T, S1..S9          : T-score (50 + 10*Z) and Stanine band (1 to 9)\n" +
        "  IQ-eq              : IQ-equivalent rescaling (100 + 15*Z)\n" +
        "  CDF                : Cumulative Distribution Function (Gaussian bell-curve %)\n" +
        "  Skew, Kurt         : Skewness (tail direction) and Excess Kurtosis (tail weight)\n" +
        "  Gini               : Gini Coefficient (0 = equal scores, 1 = maximal inequality)\n" +
        "  H (bits / b)       : Shannon Entropy measured in bits\n" +
        "  r                  : Pearson correlation coefficient (-1 to +1)\n" +
        "  HHI                : Herfindahl-Hirschman Index (programme concentration, 0-10000)\n" +
        "  >=8%, >=9%, <6     : Percentage of students meeting a CGPA threshold\n" +
        "  + / - / x          : Signed difference above/below benchmark, or ratio multiple",
        "Reading a compact line such as 'Std 0.65 | IQR 0.80 | MAD 0.40 | H 2.45b | >=8: 62%' means: Standard Deviation is 0.65, middle-50% spread is 0.80, typical distance from Median is 0.40, band diversity is 2.45 bits, and 62% of students scored at least 8.0 CGPA.",
        "Press '?' from anywhere to reopen this notation reference, click any highlighted stat label for a detailed explanation, or browse the Guide tab (key 7) for individual formulas and examples.",
        "Keeping mathematical notations concise lets dense statistical panels stay readable while preserving full, untruncated text for programme names, student names, and categories.",
    ],
    [
        "sample_size",
        "N (Sample Size / Cohort Count)",
        "The total number of valid student records in the selected cohort, programme, or entire dataset.",
        "If N = 120 for a programme, every average, percentile, and rank for that programme is computed across those 120 students.",
        "Larger N gives more stable averages and percentiles. Very small N (such as N < 10) makes percentages, Skew, and Kurtosis volatile.",
        "Tells you how much weight to place on a programme's statistics before comparing it against larger batches.",
    ],
    [
        "cgpa",
        "CGPA (Cumulative Grade Point Average)",
        "Your credit-weighted average grade across all completed semesters on a 0 to 10 scale.",
        "If you earn 8.0 in Sem 1 and 9.0 in Sem 2 with equal credits, your CGPA is 8.50. A semester with more credits pulls the average more.",
        "Closer to 10.0 is stronger. Every +0.10 gets harder to earn as you complete more semesters.",
        "It is the primary summary score used to compare overall academic standing across your cohort.",
    ],
    [
        "thresholds",
        "Grade Thresholds (>=8%, >=9%, <6.0)",
        "Inequality symbols (>= means greater than or equal to; < means strictly less than) showing the share of students crossing key CGPA cutoffs.",
        "If >=8% is 64% and >=9% is 18%, then 64% of the cohort scored at least 8.0 CGPA and 18% scored at least 9.0 CGPA.",
        "Higher >=8% and >=9% indicate stronger or more leniently graded cohorts; higher <6.0 flags a larger tail of low scores.",
        "Quickly reveals how common distinction-level grades are inside a programme without inspecting the full histogram.",
    ],
    [
        "rank",
        "Rank, Dense Rank & Reverse Rank",
        "Line the whole class up from highest CGPA to lowest. Rank skips numbers after ties, Dense Rank counts distinct score tiers, and Reverse Rank counts up from the bottom.",
        "For scores 9.5, 9.0, 9.0, 8.5: the 8.5 student has Rank 4 (3 students ahead), Dense Rank 3 (only 2 higher score levels: 9.5 and 9.0), and Reverse Rank 1 (lowest in class).",
        "Lower Rank and Dense Rank are better (#1 is top). Higher Reverse Rank means more classmates sit below you.",
        "Separates headcount (how many people are ahead of you) from score gaps (how many distinct grade tiers separate you from #1).",
    ],
    [
        "percentile",
        "Percentile (P10, P90, P95, P99) & % Ahead",
        "Imagine scaling your class to 100 students. Your percentile is how many of those 100 scored at or below your CGPA -- it is a class standing, NOT your exam percentage. Notation Pk (like P10, P90, P95, P99) is the CGPA cutoff at the k-th percentile.",
        "At the 85th percentile, 85% of classmates are at or below your CGPA, and 15% are strictly ahead of you. If P90 = 8.90, scoring 8.90 puts you in the top 10%.",
        "Higher percentile is better (P90+ is top 10%, P99+ is top 1%). Lower % Ahead is better.",
        "Puts a class of 25 and a batch of 500 on the same 0-100 standing scale so comparisons stay fair.",
    ],
    [
        "mean",
        "Mean (Arithmetic Average)",
        "Add every student's CGPA together and divide by the total number of students (N).",
        "For 5 students with CGPAs 6.0, 7.0, 8.0, 9.0, and 10.0: (6 + 7 + 8 + 9 + 10) / 5 = 8.00.",
        "Scoring above the Mean puts you ahead of the arithmetic average of the group.",
        "Fastest baseline for a cohort, though a handful of very low or very high scores can pull it away from the typical student.",
    ],
    [
        "median",
        "Median (Q2 / Middle Student)",
        "Sort everyone from lowest to highest CGPA and pick the exact midpoint (also written Q2 or P50). Half the class is at or above it, and half is at or below it.",
        "For CGPAs 2.0, 7.8, 8.0, 8.2, and 8.4: the single 2.0 drags the Mean down to 6.88, while the Median stays steady at 8.00.",
        "Scoring above the Median places you in the upper half of the class.",
        "Gives a truer picture of the 'typical' student whenever extreme outliers skew the Mean.",
    ],
    [
        "mode",
        "Mode (Most Common CGPA)",
        "The exact CGPA value that shows up more often than any other in the class. Notation like 8.10 (12x) means 8.10 appears 12 times.",
        "If 12 students landed on exactly 8.10 and no other score repeats 12 times, the Mode is 8.10 (12x).",
        "Highlights where grades pile up most densely. In small classes with two-decimal CGPAs, ties or low counts are normal.",
        "Spots heavy tie clusters, common grading plateaus, or rounding bottlenecks.",
    ],
    [
        "quartiles",
        "Quartiles (Q1, Q3), IQR, Trimean & Midhinge",
        "Split the sorted class into four equal quarters: Q1 marks the 25% point, Median (Q2) marks 50%, and Q3 marks 75%. IQR = Q3 - Q1 is the width of the middle 50%. Midhinge = (Q1 + Q3) / 2, and Trimean = (Q1 + 2*Median + Q3) / 4.",
        "If Q1 = 7.0 and Q3 = 8.4, then 25% score below 7.0, 25% score above 8.4, and the middle half spans a 1.4-point band (IQR = 1.4).",
        "Above Q3 puts you in the top quarter. A narrow IQR means most classmates are tightly bunched; a wide IQR means broad separation.",
        "Maps directly to the box in the box-and-whisker chart (Q1 to Q3) and measures spread without being distorted by outliers.",
    ],
    [
        "std",
        "Spread (Std / \u03C3, Var / \u03C3\u00B2 & CV)",
        "Standard Deviation (Std, symbol \u03C3) is the typical distance of scores from the Mean. Variance (Var, symbol \u03C3\u00B2) is Std squared. Coefficient of Variation (CV = 100 * Std / Mean) expresses spread as a percentage of the Mean.",
        "Class A (scores clustered around 7.9-8.1) has a tiny Std (~0.08). Class B (scores spanning 5.0-9.8) has a large Std (~1.40).",
        "Low Std means tight packing where +0.20 CGPA jumps many ranks. High Std means wide gaps between students. Lower CV means more uniform grading relative to the average.",
        "Shows how much a 0.50 CGPA gap actually matters in your specific programme.",
    ],
    [
        "z_score",
        "Z-Score (Z = (x - Mean) / Std)",
        "Measures how many Standard Deviations (Std) your CGPA sits above or below the class Mean.",
        "If Mean = 8.0 and Std = 0.5, a 9.0 is 1.0 above average = 2 spreads, so Z = +2.00. A 7.5 sits 1 spread below, so Z = -1.00.",
        "0 is exactly average, positive is above average, negative is below. On a bell-shaped curve, beyond +2.0 or -2.0 is roughly the top or bottom 2.5%.",
        "Normalizes grading leniency so you can fairly compare an 8.5 in a tough programme against a 9.0 in an easier one.",
    ],
    [
        "t_stanine",
        "T-Score (T), Stanine (S1..S9) & IQ-eq",
        "Three classic testing scales that repackage your Z-score into positive, easy-to-scan numbers: T = 50 + 10*Z, Stanine (S1 to S9) = 9 equal-width Z bands, and IQ-eq = 100 + 15*Z.",
        "An average student (Z = 0) gets T = 50, Stanine S5, and IQ-eq 100. At Z = +1.0, that becomes T = 60, Stanine S7, and IQ-eq 115.",
        "T-score: 50 is average, 60+ is strong. Stanine: S1-S3 below average, S4-S6 average, S7-S9 above average. IQ-eq is just a playful rescaling of your class rank, not an intelligence test.",
        "Lets you read relative standing at a glance without negative signs or decimals.",
    ],
    [
        "mod_z",
        "Modified Z-Score (Mod Z), MAD & AAD",
        "MAD (Median Absolute Deviation) is the median distance from the Median. AAD (Average Absolute Deviation) is the mean distance from the Mean. Mod Z = 0.6745 * (x - Median) / MAD replaces Mean and Std with Median and MAD so extreme outliers cannot warp your score.",
        "If 100 students score near 8.0 and 1 student has 0.5, standard Z-scores shift noticeably, while Mod Z stays anchored to the main pack.",
        "Read Mod Z on the same scale as Z-score: 0 is the middle, +2.0 is standout, and beyond +/-3.5 flags an extreme outlier.",
        "Serves as an outlier-resistant backup to Z-score when a cohort has dropouts, zeros, or heavy skew.",
    ],
    [
        "gauss",
        "Gaussian CDF vs Actual Percentile",
        "CDF stands for Cumulative Distribution Function. Gaussian CDF predicts what your percentile WOULD be if the class followed a textbook normal bell curve. Comparing it against your Actual Percentile reveals how lopsided the real grades are.",
        "If Gaussian CDF says 84% (predicting 16% above you) but Actual Percentile is 90% (only 10% above you), the upper tail is thinner than a bell curve expects.",
        "Close values mean grades closely follow a normal bell curve. A large gap means heavy skew, grade caps, or bunching near the top or bottom.",
        "Tests whether your programme's grading actually behaves like a bell curve instead of assuming it does.",
    ],
    [
        "skew",
        "Skewness (Skew: Direction of the Tail)",
        "Measures whether the grade distribution is balanced or stretched out to one side with a long tail (third standardized moment).",
        "Negative skew (e.g. -0.8): most students score high (8-9) while a few low scores stretch the tail left. Positive skew (+0.8): most cluster lower with a few high toppers stretching right.",
        "Within +/-0.5 is roughly symmetric; 0.5 to 1.0 is moderate skew; beyond +/-1.0 is strong skew.",
        "University CGPAs are typically negatively skewed because passing grades cluster in the 7-9 band while low scores trail far left.",
    ],
    [
        "kurt",
        "Excess Kurtosis (Kurt: Tail Heaviness & Outliers)",
        "Measures how often extreme scores appear in the tails compared to a standard bell curve (fourth standardized moment minus 3, so a bell curve has Kurt = 0).",
        "Near 0 matches a normal curve. +2.0 means heavier tails with more surprise extremes; -1.0 means lighter tails where scores spread out more evenly without extremes.",
        "Positive = outlier-prone / heavy tails. Negative = flatter, more uniform spread with fewer extreme scores.",
        "Explains why two classes with the exact same Mean and Std can still have very different numbers of extreme highs and lows.",
    ],
    [
        "gini",
        "Gini Coefficient (Score Inequality)",
        "Adapted from economics (income inequality) to measure how evenly CGPA points are distributed across the class, from 0 (identical) to 1 (maximally unequal).",
        "If every student has the exact same CGPA, Gini = 0.000. Wider gaps between top performers and struggling students push Gini upward.",
        "For 0-10 CGPAs, typical values sit around 0.02 to 0.12. Lower means tightly equal outcomes; higher means sharper separation between toppers and the rest.",
        "Provides a single, scale-free measure of grade disparity across different programmes and batches.",
    ],
    [
        "entropy",
        "Shannon Entropy (H, in Bits / b)",
        "Borrowed from information theory (symbol H, unit bits or b): measures how unpredictable a random student's CGPA band is (roughly how many yes/no questions it takes to guess their band).",
        "If everyone falls in the 8.0-8.5 band, H = 0.00b (zero uncertainty). If students split evenly across all 9 bands, H = 3.17b (maximum spread).",
        "Higher bits = students spread broadly across many CGPA bands. Lower bits = most students packed into just 1 or 2 bands.",
        "Shows at a glance whether a programme uses the full 0-10 grading scale or compresses everyone into a narrow band.",
    ],
    [
        "outliers",
        "Tukey Outliers (1.5x IQR Fence)",
        "A standard box-plot rule that flags any score more than 1.5 * IQR below Q1 or above Q3.",
        "If Q1 = 7.0 and Q3 = 8.0 (IQR = 1.0), the normal fence runs from 5.5 to 9.5. Any score below 5.5 or above 9.5 is flagged as a Tukey Outlier.",
        "'Normal' sits inside the expected cohort fence. 'High Outlier' marks an exceptional standout; 'Low Outlier' marks a score far below the pack.",
        "Automatically highlights extraordinary performers as well as potential data-entry errors or incomplete records.",
    ],
    [
        "alt_means",
        "GM, HM, RMS & Trimmed 10% Means",
        "Four specialized averages: HM (Harmonic Mean) weights low scores most heavily; GM (Geometric Mean) captures multiplicative balance; RMS (Root Mean Square) weights high scores most; Trimmed 10% drops the top and bottom 10% before averaging.",
        "For 4.0 and 9.0: HM = 5.54, GM = 6.00, Arithmetic Mean = 6.50, RMS = 6.96 -- they always follow HM <= GM <= Arithmetic Mean <= RMS.",
        "When all four sit close together, the class has very little spread. A wide gap between HM and RMS signals wide dispersion or very low outliers.",
        "Reveals how much extreme low or high scores pull the average, while Trimmed 10% gives a clean, outlier-proof benchmark.",
    ],
    [
        "pearson",
        "Year-CGPA Correlation (Pearson r)",
        "A score from -1 to +1 (symbol r) showing whether cohort CGPAs follow a straight-line upward or downward trend across graduation years.",
        "r = +0.40 means newer batches tend to have higher CGPAs; r = 0.00 means no steady linear trend; r = -0.40 means CGPAs trended down over time.",
        "|r| below 0.2 is weak or flat, 0.2 to 0.5 is moderate, and above 0.5 is strong. Sign (+ or -) gives the direction.",
        "Spots multi-year grade inflation or tightening across batches -- though it shows the trend, not the underlying cause.",
    ],
    [
        "hhi",
        "HHI (Herfindahl-Hirschman Index)",
        "Sum of squared percentage shares of enrollment across programmes (0 to 10,000). Squaring gives large programmes much heavier weight to measure dominance.",
        "If 1 programme holds 100% of students, HHI = 100^2 = 10,000. If 10 programmes hold 10% each, HHI = 10 * 10^2 = 1,000.",
        "Below 1,500 = broadly diverse enrollment; 1,500-2,500 = moderately concentrated; above 2,500 = dominated by a few large programmes.",
        "Shows whether university-wide stats reflect a balanced mix of degrees or are mostly driven by one or two giant programmes.",
    ],
];
const HELP_MAP = Object.fromEntries(HELP_LIST.map((item) => [item[0], item]));