# JWells - Engineering Workflow & Calculation Reference

> Focused technical reference for Production, Reservoir, and Field Engineers explaining how JWells works and how every number is calculated.

---

## 1. End-to-End Engineering Workflow

```mermaid
flowchart LR
    S1["1. Field Data Input<br/>Well Readings (BOPD, BWPD, Hours,<br/>THP/CP/PIP/PDP, Hz/SPM, SFL/WFL)<br/>+ Tank Gauging (KBE, MOS, CPA)<br/>or Quick Paste (skips computed fields)"]
    S2["2. Automatic Calculations<br/>Validate rates & hours >= 0<br/>BFPD, WC%, dPIP, Submergence,<br/>Hydrostatic Psi, Auto Closing Stock,<br/>Carry-Over Gap Check"]
    S3["3. Per-Well Analytics Engine<br/>Retrain Arps Decline (90d, BIC)<br/>Retrain Weighted Regression (w=0.99^age)<br/>Evaluate 6 Rules + 30d Z-Score"]

    S1 --> S2 --> S3

    S3 --> O1["A. Surveillance Dashboard<br/>KPIs, Day Deltas, Trends, Stock"]
    S3 --> O2["B. Alert & Control Loop<br/>Normal/Warn/Crit + Recommendations"]
    S3 --> O3["C. Production Forecast<br/>7/30d Arps vs Regression + Drivers"]
    S3 --> O4["D. What-If Simulation<br/>Read-Only 8 Methods, +/-10% Sens., Payback"]
```

### How It Works
1. **Field Data Input**: Operator enters or Quick-Pastes daily well readings and storage tank gauging. Any computed line in pasted text (`BFPD`, `WC`, `Closing Stock`) is skipped so imported text can never override a formula.
2. **Automatic Calculations**: Non-negative validation runs first (`bopd >= 0`, `bwpd >= 0`, `online_hours >= 0`), followed by all fluid rate, wellbore pressure, and storage mass-balance formulas.
3. **Per-Well Analytics Engine**: Models train independently per well (500 ms debounce on load and save) so one well's history never affects another well.
4. **Engineering Outputs**: Feeds KPIs, problem diagnostics, 7/30-day forecasts, and read-only what-if simulations. Whenever history is below minimum sample requirements, the system reports **Insufficient Data** rather than fabricating predictions.

---

## 2. Production, Wellbore & Tank Mass Balance Calculations

```mermaid
flowchart TD
    subgraph A["A. Well Fluid Rates & Deltas"]
        I1["BOPD, BWPD (>= 0)"] --> F1["BFPD = BOPD + BWPD"]
        F1 --> F2["Water Cut (%)<br/>BFPD > 0: (BWPD / BFPD) * 100<br/>BFPD = 0: 0%"]
        F1 --> F3["Delta vs Previous Day<br/>abs = V(t) - V(t-1)<br/>pct = (abs / |V(t-1)|) * 100"]
    end

    subgraph B["B. Wellbore & Sonolog Physics"]
        P1["PIP Avg & Last -> dPIP = PIP_last - PIP_avg"]
        P2["Submergence (m) = Pump_Depth - WFL"] --> P3["P_hydro (Psi) = max(0, Sub * 0.098)"]
        P4["Conversions: Bar = Psi * 0.0689476 | kPa = Psi * 6.894757"]
    end

    subgraph C["C. Tank Mass Balance (Automatic Closing Stock)"]
        KBE["SPU KBE<br/>Closing = Opening + Oil_Prod - Transfer"]
        MOS["MOS Menggung<br/>Available = Opening + Receipt - Losses<br/>Closing = Available - Lifting"]
        CPA["CPA Mudi (Separate Inventory)<br/>Available = Opening + Receipt - Losses<br/>Closing = Available - Lifting"]
        CHK["Carry-Over Check: Gap = |Opening(n) - Closing(n-1)|<br/>Stock rounded to 1e-6 bbl for exact DB constraint check"]
        KBE --> MOS
        KBE & MOS & CPA --> CHK
    end
```

### Formula Summary

| Quantity | Formula | Notes |
|---|---|---|
| Gross Fluid (`BFPD`) | `BOPD + BWPD` | Auto-computed |
| Water Cut (`WC %`) | `(BWPD / BFPD) * 100` (`0` if `BFPD = 0`) | Prevents `NaN` on shut-in days |
| Day-over-Day Delta | `abs = V(t) - V(t-1)`; `pct = abs / |V(t-1)| * 100` | `pct` hidden if `V(t-1) = 0` |
| PIP Delta (`dPIP`) | `PIP_last - PIP_avg` | Positive = pressure build-up |
| Pump Submergence (`m`) | `Pump_Depth - WFL` | Blank if WFL unmeasured |
| Hydrostatic Pressure (`Psi`) | `max(0, Sub * G_f)` (`G_f = 0.098 Psi/m`) | Clamped at 0 |
| Gauge Unit Conversions | `Bar = Psi * 0.0689476`; `kPa = Psi * 6.894757` | Shown in gauge tooltips |
| SPU KBE Closing (`bbl`) | `Opening + Oil_Production - Crude_Transfer` | Never typed manually; rounded to `1e-6` |
| MOS / CPA Available (`bbl`) | `Opening + Prod_Receipt - Losses` | Separate inventory per facility |
| MOS / CPA Closing (`bbl`) | `Opening + Prod_Receipt - Lifting_Crude - Losses` | Verified by DB `CHECK` constraint |
| Carry-Over Gap (`bbl`) | `|Opening(day n) - Closing(day n-1)|` | Flags opening/closing mismatch |

---

## 3. Problem Identification & Alert Control Logic

```mermaid
flowchart TD
    In["Well Config (Lift, Gauge Ratings) + Chronological Daily History"] --> Rules
    In --> ZMod

    subgraph Rules["A. 6 Deterministic Engineering Rules"]
        R1["1. High Water Cut [WARNING]<br/>WC > 95% & production"]
        R2["2. Gas Lock / Pump Off [CRITICAL]<br/>ESP & dPIP < -10 Psi & dTHP < -30%"]
        R3["3. Tubing Leak / Comm. [WARNING]<br/>THP > 0 & (0.8*THP <= CP < THP or CP spike > 5 Psi)"]
        R4["4. High Backpressure [WARNING]<br/>THP > THP gauge class upper bound (50/500/2000)"]
        R5["5. Build-Up Optimal [NORMAL]<br/>open_shut & THP = 0 & prod & hours > 0"]
        R6["6. Low ESP Runtime [WARNING]<br/>ESP & online_hours < 20 & production"]
    end

    subgraph ZMod["B. 30-Day Statistical Z-Score (THP, CP, PIP)"]
        Z1["Trailing 30 days (excluding today)"] --> Z2{"n >= 7?"}
        Z2 -- No --> Z3["Building baseline (no alert)"]
        Z2 -- Yes --> Z4["z = (x - mean) / sd (0 if sd = 0)<br/>|z| > 3 CRITICAL | 2 < |z| <= 3 WARNING"]
    end

    Rules & ZMod --> Out["Overall Status (Normal / Warning / Critical)<br/>+ Interactive Control Loop: Hz/Mode -> PIP/WFL -> dP/THP/CP -> BFPD/BOPD"]
```

---

## 4. Forecasting Calculations (Arps Decline & Weighted Regression)

```mermaid
flowchart TD
    Hist["Per-Well Valid BOPD History (Chronological)"] --> Arps
    Hist --> Reg

    subgraph Arps["Method 1: Arps Decline Curve (Time-Based)"]
        A1["Last 90 days; exclude online_hours = 0 & BOPD = 0"] --> A2["Exponential (n >= 14, k=2)<br/>ln(q) = a + b*t -> qi = e^a, di = -b"]
        A2 --> A3["Hyperbolic Grid (n >= 20, k=3)<br/>b = 0.05..0.95 -> q^(-b) = A + B*t"]
        A3 --> A4["Select lowest BIC = n*ln(SSE/n) + k*ln(n)<br/>Project forward from window-end index t_end (+1..+30d)"]
    end

    subgraph Reg["Method 2: Weighted Multivariate Regression (Condition-Based)"]
        M1["n >= 20; X = [Hours, Hz/SPM, PIP(or THP), Weather(0..3)]"] --> M2["Weights w = 0.99^(age days); standardize Z<br/>Drop columns with std <= 1e-8"]
        M2 --> M3["Solve (Z^T W Z) beta = Z^T W z_y (Gauss-Jordan)<br/>Hold latest conditions for 7/30d estimate + Pearson r ranking"]
    end

    Arps & Reg --> Guard["Guardrail: n < 14 (Arps) or n < 20 (Regression) -> 'Insufficient Data'"]
```

---

## 5. What-If Enhancement Simulation & Payback

```mermaid
flowchart TD
    P1["1. Classify Well Profile<br/>Lift (ESP/SRP/NF), Intermittent (<12h or open_shut), High WC (>=50%)"] --> G{"Method Applicable?"}
    G -- No --> B["Blocked with stated reason"]
    G -- Yes --> Base["2a. Baseline (7/30/90d)<br/>Arps decline if fitted, else 7-day mean BOPD"]
    G -- Yes --> Fac["2b. Uplift Factor F = q_new / q_base<br/>Regression | SRP Displacement | Water Shut-Off Mass Balance |<br/>Stimulation Radial Inflow | Explicit Assumption"]
    Base & Fac --> Cum["3a. Scenario = Baseline * F<br/>Cumulative Baseline, Scenario & Delta Oil (bbl)"]
    Fac --> Sens["3b. +/-10% Sensitivity per Input<br/>Optional Payback: first day Cum_Delta * OilPrice >= Cost"]
    Cum & Sens --> Verd["3c. Honesty Flags & Verdict (OK / Verify / None)<br/>Export 4-Sheet Excel & A4 PDF Summary (Read-Only)"]
```

### The 8 Enhancement Methods

| Method | Applies To | Formula / Calculation Basis |
|---|---|---|
| **ESP Frequency** | ESP wells | Regression what-if: `predict(target Hz) / predict(current Hz)` (20-70 Hz) |
| **SRP Pump** | SRP wells | Upper-bound displacement ratio `(SPM_new * Stroke_new) / (SPM_now * Stroke_now)`, cross-checked vs regression |
| **Downtime** | Continuous (`>= 12 h/day`) | Regression what-if on `online_hours` (0-24 h) |
| **Cycle Time** | Intermittent (`< 12 h` or `open_shut`) | Regression what-if on `online_hours` (either direction allowed) |
| **Water Shut-Off** | High WC (`>= 50%`) | Mass balance: `Oil_new = Gross * (1 - WC_target/100)`, `F = Oil_new / BOPD_now`, reports `waterSaved` |
| **Stimulation** | All wells | Steady-state radial inflow: `(ln(re/rw) - 0.75 + S_now) / (ln(re/rw) - 0.75 + S_after)` |
| **Gas Lift** | All wells | Explicit engineer assumption: `F = 1 + upliftPct / 100` (low confidence) |
| **Backpressure** | All wells | Explicit engineer assumption: `F = 1 + upliftPct / 100` (low confidence) |

---

## 6. Worked Numerical Example (WSI-01)

- **Inputs**: `BOPD = 4.47`, `BWPD = 900.14`, `Online = 24 h`, `THP = 9 Psi`, `CP = 20 Psi`, `PIP avg = 236 Psi`, `PIP last = 233 Psi`, `ESP = 53 Hz`, `WFL = 205 m`, `Pump Depth = 600 m`.
- **Rates**: `BFPD = 4.47 + 900.14 = 904.61 bbl/d`; `WC = 900.14 / 904.61 * 100 = 99.51%`.
- **Wellbore**: `dPIP = 233 - 236 = -3 Psi`; `Submergence = 600 - 205 = 395 m`; `P_hydro = 395 * 0.098 = 38.7 Psi`.
- **Alerts**: Rule 1 triggers `Warning: High Water Cut` (`99.51% > 95%`). Rule 3 does **not** trigger because steady `CP > THP` is normal ESP annulus pressure (no spike or approach from below).
- **Stocks**: KBE `1152.40 + 29.55 - 0 = 1181.95 bbl`; MOS `2940.10 + 29.55 - 0.20 - 0 = 2969.45 bbl` (`Available = Closing = 2969.45 bbl`).
- **Simulation (Water Shut-Off to 98% WC)**: `Oil_new = 904.61 * (1 - 0.98) = 18.09 BOPD` (`F = 4.05`, `waterSaved = 13.62 BWPD`; flagged as aggressive for engineering review).
