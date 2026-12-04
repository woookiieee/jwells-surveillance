# JWells — Project Documentation

**JWells (Oil Well Production Surveillance & Forecasting System)** is a 100% client-side oil & gas production surveillance, diagnostic, forecasting, and what-if simulation web application built with React, TypeScript, Vite, Tailwind CSS, and Supabase JS SDK.

All petroleum engineering formulas, statistical machine learning models, alert rules, simulations, and report exports (XLSX/PDF/JSON) execute directly in the browser with **zero AI/LLM API tokens at runtime** and full offline-first resilience.

---

## Table of Contents

1. [Architecture Overview & System Flowchart](#1-architecture-overview--system-flowchart)
2. [Tech Stack & Project Structure](#2-tech-stack--project-structure)
3. [Authentication & Dual-Mode Operation](#3-authentication--dual-mode-operation)
4. [Database Schema, RLS & Real Field Dataset](#4-database-schema-rls--real-field-dataset)
5. [Single Write Path, Offline Sync & Local Backup](#5-single-write-path-offline-sync--local-backup)
6. [Petroleum Engineering & Production Logic](#6-petroleum-engineering--production-logic)
7. [Client-Side Machine Learning Pipeline](#7-client-side-machine-learning-pipeline)
8. [Alert Control & Problem Identification](#8-alert-control--problem-identification)
9. [What-If Enhancement Simulation & Reporting](#9-what-if-enhancement-simulation--reporting)
10. [Quick Paste Report Parser](#10-quick-paste-report-parser)
11. [UI Pages, Components & Design System](#11-ui-pages-components--design-system)
12. [Exports, Backups & Deployment Operations](#12-exports-backups--deployment-operations)

---

## 1. Architecture Overview & System Flowchart

JWells is deployed as a static single-page application (SPA) on Netlify and connects directly from the browser to Supabase (Auth + PostgreSQL via PostgREST with Row Level Security). When Supabase environment variables are absent, it runs seamlessly in **Demo Mode** backed by IndexedDB using real converted field production history.

### High-Level System Architecture Flowchart

```mermaid
flowchart TB
    subgraph Client["Browser Client (100% Static SPA - Netlify)"]
        direction TB
        Providers["Context Providers<br/>I18nProvider -> ThemeProvider -> AuthProvider -> AppDataProvider"]

        subgraph UI["Pages & UI Layer"]
            Login["LoginPage<br/>(Username + Password)"]
            Dash["DashboardPage<br/>(KPIs, Trends, Deltas, Stock)"]
            Entry["DataEntryPage<br/>(KBE/MOS/CPA Form + Quick Paste)"]
            Analysis["AnalysisPage<br/>(Control Loop, Rules, Z-Score)"]
            Forecast["ForecastPage<br/>(Arps vs Regression, Drivers)"]
            Sim["SimulationPage<br/>(8 Methods + XLSX/PDF Report)"]
            Backup["BackupPage<br/>(JSON/XLSX Export + IDB Log)"]
        end

        subgraph Engines["Client-Side Domain & Compute Engines (Zero AI Token)"]
            Calc["calc/production.ts<br/>BFPD, WC%, Submergence,<br/>Mass Balance, Conversions"]
            ML["ml/train.ts<br/>Arps BIC + Weighted Regression<br/>+ Pearson Correlations"]
            Alerts["alerts/rules.ts<br/>6 Engineering Rules +<br/>30-Day Z-Score Anomalies"]
            SimEng["simulation/engine.ts<br/>Read-Only What-If Engine<br/>+ Sensitivity & Payback"]
            Parser["parse/reportParser.ts<br/>Daily Text Report Parser"]
            Exporter["export/exporters.ts &<br/>simulation/reports.ts<br/>JSON, SheetJS XLSX, jsPDF"]
        end

        subgraph Persistence["Repository & Offline Storage"]
            Store["store.ts<br/>Single Write Path + Audit Stamp"]
            IDBBackup[("IndexedDB: jwells-backup<br/>stores: backups, outbox, cache")]
            IDBDemo[("IndexedDB: jwells-demo<br/>stores: wells, daily, stocks")]
        end
    end

    subgraph Cloud["Supabase Cloud (ap-southeast-1)"]
        Auth["Supabase Auth (GoTrue)<br/>Synthetic Email: user@jwells.local"]
        API["PostgREST API<br/>Anon Publishable Key + JWT"]
        PG[("PostgreSQL + RLS<br/>wells, daily_production,<br/>stock_kbe, stock_mos, stock_cpa")]
    end

    Providers --> UI
    UI --> Engines
    UI --> Store
    Store --> IDBBackup
    Store -- "No Supabase Env (Demo Mode)" --> IDBDemo
    Store -- "Supabase Configured (Online)" --> API
    Login --> Auth
    Auth -- "Session JWT" --> API
    API -- "RLS Enforced" --> PG
    Store -. "Debounced 500ms Retrain" .-> ML
```

### Core Engineering Rules

| Domain | Rule / Invariant |
|---|---|
| **Field Units** | All production figures use standard oilfield units: **BOPD**, **BWPD**, **BFPD**, **Water Cut (%)**, **Psi** (THP, CP, PIP, PDP, Flowline), **bbl** (stock), **m** (depth/SFL/WFL), **Hz** (ESP), **SPM** (SRP). |
| **Computed Fields** | `BFPD`, `Water Cut`, `PIP Delta`, `Submergence`, `Hydrostatic Psi`, `Available to Lift`, and `Closing Stock` are always calculated automatically; never typed manually or imported. |
| **Zero AI Tokens** | Forecasting, regression, anomaly detection, simulation, and bilingual translations run deterministically in TypeScript without external AI APIs. |
| **Data Safety** | All writes pass through `src/lib/store.ts`, attaching `username`, `user_email`, and ISO `created_at` timestamp, persisting to IndexedDB backup log, and queuing offline writes in an outbox. |
| **Bilingual UI** | Complete static dictionary in Bahasa Indonesia (`id.ts`, canonical type) and English (`en.ts`, type-checked against `Dictionary`). |

---

## 2. Tech Stack & Project Structure

### Dependencies (`package.json`)

| Category | Package | Purpose |
|---|---|---|
| Core UI | `react` 18.3.1, `react-dom` 18.3.1, `typescript` 5.6.3 | Component framework & strict typing |
| Build & Test | `vite` 7.0.0, `vitest` 3.0.0 | Bundling (`es2022`), chunk splitting, unit testing |
| Styling | `tailwindcss` 3.4.17, `postcss`, `autoprefixer` | Control-room dark/light theme & utility CSS |
| Motion & Scroll | `motion` 12.23.12 (`motion/react`), `lenis` 1.1.18 | Micro-transitions & reduced-motion-aware smooth scroll |
| Charts | `recharts` 2.15.0 | Responsive time-series & projection charts |
| Backend SDK | `@supabase/supabase-js` 2.48.1 | Auth & PostgREST database queries (anon key only) |
| Reporting | `xlsx` 0.18.5 (SheetJS CE), `jspdf` 4.2.1, `jspdf-autotable` 5.0.9 | Client-side Excel & PDF report generation |

### Vite Manual Chunks (`vite.config.ts`)

Production builds split heavy libraries into dedicated chunks (`charts`, `xlsx`, `supabase`, `pdf`) to keep initial bundle load fast.

### Directory Layout

```text
jwells-surveillance/
├── netlify.toml                  # Static build & SPA /* -> /index.html redirect (Node 22)
├── supabase_schema.sql           # Idempotent DDL, CHECK constraints, RLS, grants & real seed
├── DESIGN.md / antislop.md       # Control-room UI design spec & quality gate checklist
├── scripts/
│   └── convert-real-data.mjs     # Converts field Excel workbooks -> src/lib/demo/realData.ts
└── src/
    ├── main.tsx                  # Provider tree root
    ├── App.tsx                   # App shell, header, nav, Lenis smooth scroll, route switching
    ├── index.css                 # Theme tokens, hero band (.page-hero), stagger animations
    ├── pages/
    │   ├── LoginPage.tsx         # Username + password login (Supabase or Demo SHA-256)
    │   ├── DashboardPage.tsx     # KPI cards, production/pressure/WC charts, deltas, stock
    │   ├── DataEntryPage.tsx     # Well config, daily form, gauge controls, stock, Quick Paste
    │   ├── AnalysisPage.tsx      # Deltas, ControlLoop, rule-based alerts, Z-Score anomalies
    │   ├── ForecastPage.tsx      # Arps vs weighted regression projections & feature drivers
    │   ├── SimulationPage.tsx    # 8 what-if enhancement methods + Executive Reporting (XLSX/PDF)
    │   └── BackupPage.tsx        # JSON dump, XLSX report, IndexedDB audit log, auto-download
    ├── components/
    │   ├── PageHeader.tsx        # Shared adaptive hero band header
    │   ├── WellSwitch.tsx        # Global well selector chips synced across analytic pages
    │   ├── ControlLoop.tsx       # Interactive 4-node cause-effect control loop diagram
    │   ├── ToastHost.tsx         # Notification toasts with optional backup download action
    │   ├── charts/TrendChart.tsx # Theme-reactive Recharts multi-series line chart
    │   ├── reactbits/            # Vendored official React Bits: Counter, CountUp, SpotlightCard
    │   └── ui/                   # GaugeIcon, Modal, Schematics, Skeleton, StatusBadge, Tooltip
    └── lib/
        ├── types.ts              # Domain interfaces mirroring supabase_schema.sql
        ├── wells.ts              # Master well catalog, depth/pressure classes, presets, enums
        ├── facilities.ts         # Storage facility registry (MOS Menggung, CPA Mudi)
        ├── auth.tsx              # AuthProvider (Supabase synthetic email / Demo SHA-256)
        ├── AppDataContext.tsx    # Global snapshot, well selection, ML retrain, saveDaily/saveWell
        ├── store.ts              # Single write path, Supabase/Demo/Cache loader, outbox flush
        ├── theme.tsx             # Dark (default) / light mode persisted in localStorage
        ├── supabase/client.ts    # Supabase client init & syntheticEmail() helper
        ├── backup/local-backup.ts# IndexedDB wrapper for jwells-backup (backups, outbox, cache)
        ├── calc/production.ts    # Oilfield formulas & mass balance (unit tested)
        ├── ml/                   # stats.ts, arps.ts, regression.ts, anomaly.ts, train.ts
        ├── alerts/rules.ts       # Rule-based problem detection + Z-Score integration
        ├── simulation/           # methods.ts, engine.ts, reports.ts
        ├── parse/reportParser.ts # Quick Paste daily text report parser
        ├── export/exporters.ts   # Full JSON dump, single-row JSON, 5-sheet XLSX report
        ├── demo/                 # realData.ts, seed.ts, sqlSeedGen.ts
        └── i18n/                 # id.ts (canonical), en.ts (typed), index.tsx (I18nProvider)
```

---

## 3. Authentication & Dual-Mode Operation

Operators log in using **username + password only** (no email input).

- **Supabase Mode** (`VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` configured):
  - `syntheticEmail(username)` transforms `username` to `<username>@jwells.local`.
  - Calls `supabase.auth.signInWithPassword()`.
  - Distinguishes error states: `required`, `network` (server unreachable), `unconfirmed` (`email_not_confirmed`), and `invalid`.
  - Public sign-ups are disabled in Supabase Dashboard; administrators create accounts via **Authentication -> Users -> Add user** with **Auto Confirm User** checked.
- **Demo Mode** (no Supabase env vars):
  - Seeds default account `operator / jwells2026` using random salt + Web Crypto `SHA-256` stored in `localStorage` (`jw-demo-users`, session in `jw-demo-session`).
  - Loads and mutates data in IndexedDB `jwells-demo`.

### Authentication & Data Bootstrap Flowchart

```mermaid
flowchart TD
    Start([App Mounts]) --> CheckEnv{VITE_SUPABASE_URL &<br/>ANON_KEY set?}

    CheckEnv -- Yes --> SupaSession["supabase.auth.getSession()"]
    CheckEnv -- No --> DemoSession["Read localStorage<br/>jw-demo-session"]

    SupaSession --> HasUser{Session active?}
    DemoSession --> HasUser

    HasUser -- No --> LoginUI["Render LoginPage"]
    LoginUI --> Submit["Operator enters<br/>username + password"]
    Submit --> ModeAuth{Supabase Mode?}
    ModeAuth -- Yes --> SupaSignIn["Map to username@jwells.local<br/>signInWithPassword()"]
    ModeAuth -- No --> DemoSignIn["Verify salted SHA-256<br/>against jw-demo-users"]
    SupaSignIn --> AuthOK{Success?}
    DemoSignIn --> AuthOK
    AuthOK -- No --> ShowErr["Show specific error:<br/>invalid / network / unconfirmed"] --> LoginUI
    AuthOK -- Yes --> LoadData

    HasUser -- Yes --> LoadData["AppDataProvider.refresh() -> store.loadAll()"]

    LoadData --> LoadMode{Supabase Mode?}
    LoadMode -- No --> DemoDB["Load IndexedDB jwells-demo<br/>Auto-migrate if stale vs SEED_FIRST_DATE"]
    LoadMode -- Yes --> FetchSupa["Parallel fetch:<br/>wells, daily_production, stock_kbe, stock_mos<br/>+ probe stock_cpa (graceful cpaReady)"]

    FetchSupa --> FetchOK{Fetch OK?}
    FetchOK -- Yes --> WriteCache["Save snapshot to<br/>jwells-backup.cache"] --> SetState
    FetchOK -- No --> ReadCache["Fallback: readCache('last-snapshot')"]
    ReadCache --> CacheHit{Cache exists?}
    CacheHit -- Yes --> SetState
    CacheHit -- No --> ShowLoadErr["Show Error Banner + Retry Button"]

    DemoDB --> SetState["Set snapshot & default selectedWell"]
    SetState --> Retrain["Schedule debounced 500ms<br/>trainAll(snapshot.daily)"]
    SetState --> Flush["flushOutbox() if online"]
    Retrain --> Ready([Render Active Dashboard Page])
```

---

## 4. Database Schema, RLS & Real Field Dataset

### Entity-Relationship Diagram

```mermaid
erDiagram
    WELLS ||--o{ DAILY_PRODUCTION : "produces"

    WELLS {
        text id PK "e.g. WSI-01, CAL-01"
        text location
        numeric latitude
        numeric longitude
        numeric depth_m
        text depth_class "shallow | intermediate | deep | ultra_deep"
        text lift_type "esp | srp | nf"
        text power_source "diesel | gas | pln | null"
        numeric pump_depth_m
        numeric fluid_gradient_psi_per_m "default 0.098"
        jsonb equipment "EquipmentKey[]"
        jsonb gauge_classes "Record<GaugeParam, PressureClass>"
        text username
        text user_email
        timestamptz created_at
    }

    DAILY_PRODUCTION {
        uuid id PK
        text well_id FK "UNIQUE(well_id, date)"
        date date "UNIQUE(well_id, date)"
        text hour "HH:MM"
        text shift "pagi | siang | sore | malam"
        numeric ambient_temp_c
        text weather "cerah | berawan | hujan_ringan | hujan_lebat"
        numeric bopd "CHECK >= 0"
        numeric bwpd "CHECK >= 0"
        numeric online_hours "CHECK >= 0"
        text status "production | injection | suspended | abandoned"
        numeric thp_psi
        numeric cp_psi
        numeric pip_avg_psi
        numeric pip_last_psi
        numeric pdp_psi
        numeric flowline_psi
        numeric esp_hz
        numeric spm
        numeric stroke_length_m
        text op_mode "normal | rocking | open_shut"
        numeric sfl_m
        numeric wfl_m
        text username
        text user_email
        timestamptz created_at
    }

    STOCK_KBE {
        uuid id PK
        date date UK
        numeric opening_stock
        numeric oil_production
        numeric crude_transfer
        numeric closing_stock "CHECK = opening + prod - transfer"
        text username
        text user_email
        timestamptz created_at
    }

    STOCK_MOS {
        uuid id PK
        date date UK
        numeric opening_stock
        numeric prod_receipt
        numeric lifting_crude
        numeric lifting_quantity_total
        numeric losses
        numeric available_to_lift
        numeric closing_stock "CHECK = opening + receipt - lifting - losses"
        text username
        text user_email
        timestamptz created_at
    }

    STOCK_CPA {
        uuid id PK
        date date UK
        numeric opening_stock
        numeric prod_receipt
        numeric lifting_crude
        numeric lifting_quantity_total
        numeric losses
        numeric available_to_lift
        numeric closing_stock "CHECK = opening + receipt - lifting - losses"
        text username
        text user_email
        timestamptz created_at
    }
```

### Security & Row Level Security (RLS)

- **RLS enabled** on all 5 tables (`wells`, `daily_production`, `stock_kbe`, `stock_mos`, `stock_cpa`).
- **Grants**: `authenticated` receives `SELECT, INSERT, UPDATE` on all 5 tables; `anon` receives **no grants** (zero unauthenticated access).
- **Policies**:
  - `SELECT`: `using (true)` for `authenticated` (team-wide surveillance).
  - `INSERT`: `with check (user_email = auth.jwt() ->> 'email')` (enforces caller identity).
  - `UPDATE`: `using (true) with check (true)` for `authenticated` (allows operators to correct team records or overwrite same-date entries via upsert, while stamping their own audit metadata).
- **Graceful Degradation (`cpaReady`)**: If `stock_cpa` returns PostgreSQL error `42P01` (table not yet created) or `42501` (privileges not yet granted), `loadAll()` marks `snapshot.cpaReady = false` and continues loading the rest of the app cleanly until the schema is re-run.

### Real Field History Pipeline

Real field production workbooks are converted into both Demo Mode seed data and `supabase_schema.sql`:

```mermaid
flowchart LR
    XL1["Trend SSP WSI-01 2026.xlsx<br/>(PIP, CP, Hz, WFL)"] --> Script["scripts/convert-real-data.mjs"]
    XL2["Prod Model KBE v.10.2026-2.xlsm<br/>(Daily Oil/Water/Gross + KBE/MOS Closing)"] --> Script
    Script --> RealTS["src/lib/demo/realData.ts"]
    RealTS --> SeedTS["src/lib/demo/seed.ts"]
    SeedTS --> DemoMode["Demo Mode IndexedDB<br/>(jwells-demo)"]
    SeedTS --> SqlGen["src/lib/demo/sqlSeedGen.ts"]
    SqlGen --> SchemaSQL["supabase_schema.sql"]
```

**Current Real Dataset Coverage (`2024-12-12` to `2026-10-11`):**
- **WSI-01** (Desa Banjarejo, Blora; Shallow ESP, 650 m): **655 daily records** (with PIP/CP/Hz/WFL trend data).
- **CAL-01** (Desa Ngraho, Cepu; Shallow Natural Flow `nf`, 650 m): **96 daily records** (since first production `2026-07-06`, 0 BWPD).
- **SPU KBE Stock**: **668 daily records** with real closing stocks and chained openings.
- **SOT MOS Menggung Stock**: **668 daily records** with real closing stocks, cumulative lifting, and chained openings.
- **CPA Mudi Stock**: Starts empty (ready for operator entries).

---

## 5. Single Write Path, Offline Sync & Local Backup

Every write (`saveDailyRecord`, `saveStockKbe`, `saveStockMos`, `saveStockCpa`, `upsertWell`) flows through `src/lib/store.ts` to guarantee audit trails, exact mass balance rounding, IndexedDB backup, and offline queuing.

### Write, Backup & Offline Replay Flowchart

```mermaid
flowchart TD
    Submit["Operator clicks Save<br/>(DataEntryPage)"] --> Validate{"bopd >= 0 &&<br/>bwpd >= 0 &&<br/>online_hours >= 0?"}
    Validate -- No --> ErrNeg["Toast Error: NEGATIVE_VALUES"]
    Validate -- Yes --> CalcStock["Compute & roundStock(1e-6):<br/>KBE Closing, MOS/CPA Closing & Available"]
    CalcStock --> Stamp["Attach Audit Stamp:<br/>username, user_email, created_at"]

    Stamp --> Mode{Supabase Mode?}
    Mode -- No --> DemoWrite["Replace-by-key in<br/>IndexedDB jwells-demo"]
    DemoWrite --> LogBackup1["backupLocal()<br/>jwells-backup.backups"]
    LogBackup1 --> LocalState

    Mode -- Yes --> Upsert["Supabase .upsert()<br/>onConflict: (well_id,date) or (date)"]
    Upsert --> UpsertOK{Success?}
    UpsertOK -- Yes --> LogBackup2["backupLocal()<br/>jwells-backup.backups"] --> LocalState
    UpsertOK -- No --> IsOffline{navigator.onLine == false?}
    IsOffline -- Yes --> Enqueue["enqueueOffline()<br/>jwells-backup.outbox"] --> LocalState
    IsOffline -- No --> ErrSave["Toast Error: errorSave"]

    LocalState["Optimistic Update AppDataContext snapshot<br/>+ scheduleRetrain(updatedDaily) (500ms debounce)"]
    LocalState --> AutoDL{autoDownloadBackup<br/>enabled?}
    AutoDL -- Yes --> DLJson["Auto-download<br/>jwells-save-backup-<ts>.json"] --> ToastOK["Show Success Toast"]
    AutoDL -- No --> ToastOffer["Show Success Toast with<br/>'Download Backup' action button"]

    OnlineEvt(["Browser 'online' event<br/>or app refresh()"]) --> FlushLoop["flushOutbox() in FIFO order"]
    FlushLoop --> Replay["Supabase .upsert() using CONFLICT_TARGETS map"]
    Replay --> ReplayOK{Success?}
    ReplayOK -- Yes --> RemoveQ["removeFromOutbox(id)<br/>Continue next item"]
    ReplayOK -- No --> StopQ["Break loop to preserve FIFO order"]
```

---

## 6. Petroleum Engineering & Production Logic

Implemented in `src/lib/calc/production.ts` and `src/lib/wells.ts`. Calculations run at full floating-point precision and round only on display (except stock storage, which rounds to `1e-6` via `roundStock()` to match PostgreSQL `numeric` `CHECK` constraints without binary float drift).

### Production & Wellbore Formulas

| Metric | Formula | Notes |
|---|---|---|
| **Gross Fluid (BFPD)** | $\text{BFPD} = \text{BOPD} + \text{BWPD}$ | Auto-computed |
| **Water Cut (WC %)** | $\text{WC} = \begin{cases} \frac{\text{BWPD}}{\text{BFPD}} \times 100 & \text{if } \text{BFPD} > 0 \\ 0 & \text{if } \text{BFPD} = 0 \end{cases}$ | Guards against `NaN` on shut-in days |
| **PIP Delta (Psi)** | $\Delta\text{PIP} = \text{PIP}_{\text{last}} - \text{PIP}_{\text{avg}}$ | Positive = intake pressure build-up |
| **Pump Submergence (m)** | $\text{Sub} = \text{Pump Depth} - \text{WFL}$ | Returns `null` if WFL unmeasured |
| **Hydrostatic Pressure (Psi)** | $P_{\text{hydro}} = \max(0, \text{Sub} \times G_f)$ | Default gradient $G_f = 0.098\text{ Psi/m}$ |
| **Pressure Conversions** | $\text{Bar} = \text{Psi} \times 0.0689476$<br>$\text{kPa} = \text{Psi} \times 6.894757$ | Displayed in gauge tooltips |
| **Delta vs Previous** | $\Delta_{\text{abs}} = V_{\text{latest}} - V_{\text{prev}}$<br>$\Delta_{\%} = \frac{\Delta_{\text{abs}}}{|V_{\text{prev}}|} \times 100$ | `pct` is `null` if $V_{\text{prev}} = 0$ or missing |

### Stock Mass Balance Formulas

| Facility | Table | Formulas |
|---|---|---|
| **SPU KBE** | `stock_kbe` | $\text{Closing} = \text{Opening} + \text{Oil Production} - \text{Crude Transfer}$ |
| **SOT MOS Menggung** | `stock_mos` | $\text{Available to Lift} = \text{Opening} + \text{Prod Receipt} - \text{Losses}$<br>$\text{Closing} = \text{Opening} + \text{Prod Receipt} - \text{Lifting Crude} - \text{Losses}$ |
| **CPA Mudi** | `stock_cpa` | Same mass balance as MOS Menggung, isolated in its own table |
| **Carry-Over Gap** | UI check | $|\text{Opening}_{n} - \text{Closing}_{n-1}|$, warns operator on mismatch |

### Classifications

- **Depth Classes**: `shallow` (`< 800 m`), `intermediate` (`800-2000 m`), `deep` (`2000-3500 m`), `ultra_deep` (`> 3500 m`).
- **Pressure Gauge Classes**: `low` (`0-50 Psi`), `medium` (`50-500 Psi`), `high` (`500-2000 Psi`), `ultra_high` (`> 2000 Psi`).
- **Lift Types**: `esp` (Electrical Submersible Pump), `srp` (Sucker Rod Pump), `nf` (Natural Flow, hides pump-specific inputs).
- **Power Sources**: `diesel` (Genset), `gas` (Gas Engine), `pln` (Grid).

---

## 7. Client-Side Machine Learning Pipeline

All models live in `src/lib/ml/`, train per well, and retrain automatically (500 ms debounce) whenever data loads or a record is saved.

### ML Training & Forecasting Flowchart

```mermaid
flowchart TD
    Data["All DailyRecord[]<br/>grouped by well_id"] --> Sort["Filter finite BOPD<br/>Sort ascending by date"]

    Sort --> ArpsBranch["Arps Decline Window<br/>Last 90 days<br/>Exclude online_hours == 0 or bopd == 0"]
    Sort --> RegBranch["Weighted Regression<br/>All valid rows for well"]
    Sort --> CorrBranch["Feature Correlations<br/>Pearson r vs BOPD"]

    ArpsBranch --> CheckN1{n >= 14?}
    CheckN1 -- No --> ArpsFail["INSUFFICIENT_DATA"]
    CheckN1 -- Yes --> FitExp["Fit Exponential:<br/>ln(q) = a + b*t<br/>qi = e^a, di = -b (2 params)"]
    FitExp --> CheckN2{n >= 20?}
    CheckN2 -- Yes --> FitHyp["Grid Search Hyperbolic:<br/>b = 0.05..0.95 (step 0.05)<br/>q^(-b) = A + B*t (3 params)"]
    CheckN2 -- No --> PickBIC
    FitHyp --> PickBIC["Select best candidate<br/>by lowest BIC"]
    PickBIC --> ArpsOut["ArpsFit {kind, qi, di, b, r2, n}<br/>+ arpsStartT (window end index)<br/>forecastArps(m, 30, startT)"]

    RegBranch --> CheckR{n >= 20?}
    CheckR -- No --> RegFail["INSUFFICIENT_DATA"]
    CheckR -- Yes --> Features["Build X = [online_hours,<br/>esp_hz ?? spm ?? 0,<br/>pip_avg_psi ?? thp_psi,<br/>weather_intensity (0..3)]"]
    Features --> Weights["Recency Weights:<br/>w_i = 0.99^(age in days)"]
    Weights --> Std["Weighted Standardization<br/>Drop columns with std <= 1e-8"]
    Std --> Solve["Solve (Z^T W Z) beta = Z^T W z_y<br/>via Gauss-Jordan + partial pivoting"]
    Solve --> RegOut["RegressionFit {means, stds, beta, r2, n}<br/>projectRegression() holds latest conditions"]

    CorrBranch --> CorrOut["Pearson r for:<br/>hours, hz/spm, pip, weather, thp"]

    ArpsOut --> StoreModel["WellModels[wellId]"]
    ArpsFail --> StoreModel
    RegOut --> StoreModel
    RegFail --> StoreModel
    CorrOut --> StoreModel
```

### Model Details

1. **Arps Decline Curve Analysis (`src/lib/ml/arps.ts`)**:
   - Exponential: $q(t) = q_i e^{-d_i t}$ ($k = 2$ parameters).
   - Hyperbolic: $q(t) = q_i (1 + b d_i t)^{-1/b}$ ($k = 3$ parameters, grid searched over $b \in \{0.05, 0.10, \dots, 0.95\}$).
   - Model Selection via Bayesian Information Criterion: $\text{BIC} = n \ln(\text{SSE}/n) + k \ln(n)$.
   - Continuation offset `arpsStartT` ensures projections extend from the end of the training window rather than resetting to $t=0$.
2. **Weighted Multivariate Linear Regression (`src/lib/ml/regression.ts`)**:
   - Exponential recency decay weight $w_i = 0.99^{\text{days\_old}}$ prioritizes recent operating regimes.
   - Standardized feature space allows direct comparison of $|\beta_j|$ across different units (hours, Hz, Psi, weather intensity).
   - Constant/near-constant columns ($\sigma \le 10^{-8}$) are safely dropped before solving and mapped back as $\beta_j = 0$ to prevent singular matrices.
3. **Z-Score Anomaly Detection (`src/lib/ml/anomaly.ts`)**:
   - Evaluates `thp`, `cp`, and `pip` against the same well's rolling 30-day baseline (excluding the latest day).
   - Requires at least `minPoints = 7` points; otherwise reports metric as "building baseline".
   - $z = (x - \mu) / \sigma$ (returns 0 if $\sigma = 0$). Triggers `warning` when $|z| > 2$ and `critical` when $|z| > 3$.

---

## 8. Alert Control & Problem Identification

Implemented in `src/lib/alerts/rules.ts` and displayed on `DashboardPage` and `AnalysisPage` alongside the interactive `ControlLoop` diagram (`Hz/SPM & Mode -> Intake & Fluid Level -> dP & THP/CP -> BFPD & BOPD`).

### Alert Evaluation Flowchart

```mermaid
flowchart TD
    In["evaluateAlerts(well, wellRecords)"] --> Sort["Sort by date; extract latest & prev"]
    Sort --> R1{"WC > 95% AND<br/>status == 'production'?"}
    R1 -- Yes --> A1["WARNING: high_water_cut"]

    Sort --> R2{"lift == 'esp' AND<br/>PIP drop > 10 Psi AND<br/>THP drop > 30%?"}
    R2 -- Yes --> A2["CRITICAL: gas_lock"]

    Sort --> R3{"THP > 0 AND<br/>(0.8*THP <= CP < THP<br/>OR (CP >= 0.8*THP AND CP spike > 5 Psi))?"}
    R3 -- Yes --> A3["WARNING: tubing_leak"]

    Sort --> R4{"THP > upper bound of<br/>well.gauge_classes.thp?"}
    R4 -- Yes --> A4["WARNING: high_backpressure"]

    Sort --> R5{"op_mode == 'open_shut' AND<br/>THP == 0 AND status == 'production'<br/>AND online_hours > 0?"}
    R5 -- Yes --> A5["NORMAL: buildup_optimal"]

    Sort --> R6{"lift == 'esp' AND<br/>online_hours < 20 AND<br/>status == 'production'?"}
    R6 -- Yes --> A6["WARNING: low_runtime_esp"]

    Sort --> R7["Z-Score vs 30-day history<br/>(min 7 pts) for THP, CP, PIP"]
    R7 --> ZCheck{"|z| > 3 -> CRITICAL<br/>2 < |z| <= 3 -> WARNING"}
    ZCheck -- Triggered --> A7["WARNING/CRITICAL: pressure_deviation"]

    A1 & A2 & A3 & A4 & A5 & A6 & A7 --> Worst["worstLevel() -> normal | warning | critical"]
```

---

## 9. What-If Enhancement Simulation & Reporting

The **Simulasi** page (`SimulationPage.tsx`, `src/lib/simulation/methods.ts`, `engine.ts`, `reports.ts`) evaluates production-enhancement scenarios **read-only**; it never mutates production history or writes to Supabase.

### Simulation Execution Flowchart

```mermaid
flowchart TD
    Pick["Operator selects Well +<br/>Enhancement Method + Inputs +<br/>Horizon (7 / 30 / 90d) + Optional Economics"] --> Ctx["Compute WellContext:<br/>lift, avgHours7, WC%, Gross,<br/>intermittent (<12h or open_shut),<br/>highWaterCut (>=50%)"]

    Ctx --> Guard{"method.applies(ctx)<br/>returns block reason?"}
    Guard -- Blocked --> BlockUI["Show NOT_APPLICABLE reason<br/>(espOnly / srpOnly / continuousOnly /<br/>intermittentOnly / highWcOnly)"]
    Guard -- Allowed --> Clamp["Clamp inputs to valid [min, max]"]

    Clamp --> Base{"Arps model fitted?"}
    Base -- Yes --> BaseArps["Baseline rates[1..H] =<br/>arpsRate(model, startT + day)"]
    Base -- No --> BaseFlat["Baseline rates[1..H] =<br/>flat 7-day mean BOPD"]

    Clamp --> Factor["computeFactor() per method model:<br/>regression / displacement /<br/>massbalance / inflow / assumption"]
    Factor --> Notes["Generate Honest Notes:<br/>extrapolation, counterintuitive,<br/>upper_bound, aggressive (>50%),<br/>history_short (<30d), etc."]

    BaseArps & BaseFlat --> Apply["Scenario rates = Baseline * factor<br/>Compute cumulative baseline, scenario, delta"]
    Apply --> Sens["Sensitivity Analysis:<br/>Re-run computeFactor at -10% and +10% per input"]
    Apply --> Econ{"Oil price > 0 &<br/>Cost > 0?"}
    Econ -- Yes --> Payback["Compute deltaRevenue &<br/>paybackDays (first day cumDelta*price >= cost)"]
    Econ -- No --> Verdict

    Sens & Payback & Notes --> Verdict{"Recommendation:<br/>uplift <= 0.1% -> 'none'<br/>low conf or extrapolated -> 'verify'<br/>otherwise -> 'ok'"}
    Verdict --> Out["Render Chart, Metrics, Sensitivity & Notes<br/>Enable Reporting Tab: Export XLSX (4 sheets) / PDF"]
```

### Catalogue of 8 Enhancement Methods (`src/lib/simulation/methods.ts`)

| Method ID | Applicability | Underlying Model | Math / Mechanism | Inputs |
|---|---|---|---|---|
| `esp_frequency` | ESP wells only | `regression` | Ratios well's regression `predict(target Hz) / predict(current Hz)` | `hz` (20-70 Hz) |
| `srp_pump` | SRP wells only | `displacement` | Upper-bound displacement ratio $(\text{SPM}_{\text{new}} \cdot L_{\text{new}}) / (\text{SPM}_{\text{now}} \cdot L_{\text{now}})$, cross-checked against regression | `spm` (1-20), `stroke` (0.5-4 m) |
| `downtime` | Continuous wells ($\ge 12\text{h}$/day) | `regression` | Regression what-if on `online_hours` (feature 0) | `hours` (0-24) |
| `cycle` | Intermittent wells ($< 12\text{h}$ or `open_shut`) | `regression` | Regression what-if on `online_hours` (allows either direction) | `hours` (0-24) |
| `water_shutoff` | High Water Cut ($\ge 50\%$) | `massbalance` | $\text{Oil}_{\text{new}} = \text{Gross} \times (1 - \text{WC}_{\text{target}}/100)$; outputs `waterNew` & `waterSaved` | `wcTarget` (0-99.9%), `gross` (BFPD) |
| `stimulation` | All wells | `inflow` | Steady-state radial inflow ratio $\frac{\ln(r_e/r_w) - 0.75 + S_{\text{now}}}{\ln(r_e/r_w) - 0.75 + S_{\text{after}}}$ | `skinNow`, `skinAfter`, `re` (m), `rw` (m) |
| `gas_lift` | All wells | `assumption` | Explicit engineer assumption $1 + \text{uplift\%}/100$ (low confidence) | `upliftPct` (-50% to +200%) |
| `backpressure` | All wells | `assumption` | Explicit engineer assumption $1 + \text{uplift\%}/100$ (low confidence) | `upliftPct` (-50% to +200%) |

---

## 10. Quick Paste Report Parser

Implemented in `src/lib/parse/reportParser.ts` and invoked via the modal in `DataEntryPage.tsx`.

### Parsing Flow

```mermaid
flowchart LR
    Raw["Pasted Text Report<br/>(KBE Production format)"] --> Header["Extract Well ID regex<br/>(WSI-01, CAL-01, etc.)<br/>& Date (DD Mon YYYY / ISO / DD/MM/YYYY)"]
    Header --> Lines["Split lines & clean"]
    Lines --> Skip{"Computed field?<br/>(BFPD, WC, Closing Stock)"}
    Skip -- Yes --> LogSkip["Record as matched (skipped)<br/>Never overwrite formulas"]
    Skip -- No --> Alias["Longest-prefix alias match<br/>(ID & EN labels)"]
    Alias --> InlinePIP["Check original line for<br/>inline 'Last <num>' on Intake/PIP"]
    Alias --> NumParse["Parse number:<br/>ID (1.250,50) & EN (1,250.50)<br/>or map enums (weather/shift/status/mode)"]
    NumParse --> Section["Disambiguate stock:<br/>1st Opening Stock -> KBE<br/>2nd Opening Stock -> MOS<br/>'CPA ...' prefix -> CPA Mudi"]
    Section --> ApplyForm["Switch selectedWell FIRST<br/>then overlay parsed fields onto form"]
```

---

## 11. UI Pages, Components & Design System

### Page Summary

| Page | Key Functionality |
|---|---|
| **`LoginPage`** | Username + password login, language & theme toggle, distinct error feedback, Demo Mode credential hint. |
| **`DashboardPage`** | Adaptive `PageHeader` with `WellSwitch` & `StatusBadge`, 6 KPI `SpotlightCard`s with `Counter` (BOPD, BWPD, BFPD, WC%, Online Hours, THP), 3 `TrendChart`s (Production, Pressures, Water Cut), Latest-vs-Previous delta table, active alerts summary, 7/30-day Arps & Regression preview, latest SPU KBE / MOS Menggung / CPA Mudi stock summary. |
| **`DataEntryPage`** | Well selector cards + Add Well modal; clickable Depth Class, Lift Schematic (`esp`/`srp`/`nf`), Equipment chips, and Power Source chips (persisted immediately via `saveWell`); Date/Shift/Weather; Production inputs with live BFPD & WC%; Gauge inputs (THP/CP always on; PIP/PDP/Flowline toggleable) with presets, sliders, Bar/kPa tooltips & gauge-class rating selector; Sonolog (SFL/WFL + live submergence & hydrostatic pressure); SPU KBE, MOS Menggung & CPA Mudi stock cards with live mass balance & carry-over gap warnings; Quick Paste modal. |
| **`AnalysisPage`** | Latest-vs-Previous delta table, interactive 4-stage `ControlLoop` diagram, rule-based problem diagnosis cards with bilingual recommendations, and 30-day Z-Score anomaly status (including baseline-building progress). |
| **`ForecastPage`** | Side-by-side Arps Decline vs Weighted Multivariate Regression cards (showing model type, $q_i$, $d_i$, $R^2$, point count, and animated `CountUp` 7/30-day projections, or honest "Insufficient Data" notice), combined 60-day actual + 30-day dual-projection chart, and ranked Most Influential Parameters panel (Pearson $r$ & normalized $\beta$). |
| **`SimulationPage`** | Two tabs: **Method Simulation** (8-method catalogue with applicability badges, parameter inputs, 7/30/90-day horizon, optional oil price/cost economics, cumulative comparison chart, +/-10% sensitivity table, honest notes & verdict) and **Reporting** (executive summary preview + one-click XLSX and PDF download). |
| **`BackupPage`** | Full JSON database dump, 5-sheet operational XLSX workbook export, auto-download toggle (`jw-auto-backup`), and IndexedDB local backup log viewer with clear action. |

### Design System & Motion Standards

- **Theme**: Dark control-room default (`#0e1522` / `#142033`) and warm bone light mode (`#f5f4f0` / `#fbfaf7`), persisted in `localStorage` (`jw-theme`). `TrendChart` reacts dynamically via `useTheme()`.
- **Motion & Lenis**: `MotionConfig reducedMotion="user"` wraps the app; animations are limited to lightweight micro-transitions (KPI entrance, modal/toast scale, control-loop arrow pulse). `Lenis` (`duration: 0.9`) is bypassed automatically when `prefers-reduced-motion: reduce` is set.
- **React Bits**: Vendored `Counter`, `CountUp`, and `SpotlightCard` from the official `reactbits.dev` TS-TW registry (no WebGL or cursor effects).
- **Bilingual i18n**: `src/lib/i18n/id.ts` defines the canonical `Dictionary` type; `en.ts` is strictly typed against it and verified by `i18n.test.ts`. Numbers and dates use `Intl.NumberFormat` / `DateTimeFormat`.

---

## 12. Exports, Backups & Deployment Operations

### Export Formats

| Export | File Pattern | Contents |
|---|---|---|
| Single-row save backup | `jwells-save-backup-<timestamp>.json` | Saved row + table + ISO export timestamp (auto-downloaded on save if enabled) |
| Full database backup | `jwells-backup-<datetime>.json` | Full snapshot of `wells`, `daily_production`, `stock_kbe`, `stock_mos`, `stock_cpa` |
| Operational Excel report | `jwells-report-<YYYY-MM-DD>.xlsx` | 5 sheets: `Daily Production` (with computed BFPD & WC%), `SPU KBE`, `MOS Menggung`, `CPA Mudi`, `Alerts` |
| Simulation Excel report | `jwells-simulation-<well>-<method>-<date>.xlsx` | 4 sheets: `Summary`, `Projection`, `Parameters` (with sensitivity), `Analysis` |
| Simulation PDF report | `jwells-simulation-<well>-<method>.pdf` | A4 executive summary table, notes, verdict, and disclaimer via `jsPDF` + `jspdf-autotable` |

### Local Commands & Testing

```bash
npm install      # Install dependencies
npm run dev      # Start Vite dev server (http://localhost:5173)
npm test         # Run Vitest suite (7 test files: calc, ml, parse, simulation, seed, sqlSeed, i18n)
npm run build    # Type-check (tsc -b) + production bundle to dist/
npm run preview  # Serve production dist/ locally (http://localhost:4173)
```

### Deployment Workflow (Supabase + Netlify)

1. **Supabase**:
   - Run `supabase_schema.sql` in the SQL Editor (idempotent; creates tables, constraints, RLS, `authenticated` grants, and real field history seed).
   - Create operator users in **Authentication -> Users -> Add user** (`<username>@jwells.local`, check **Auto Confirm User**).
   - Disable **Allow new users to sign up** under **Authentication -> Providers -> Email**.
2. **Netlify**:
   - Connect Git repository (`npm run build`, publish directory `dist`, configured in `netlify.toml`).
   - Set build-time environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable anon key only; never `service_role`).
   - Trigger deploy; Netlify serves the static SPA with automatic fallback routing to `/index.html`.
3. **Updating Real Field Seed Data**:
   - Place updated field workbooks (`Prod Model KBE v.10.2026-2.xlsm`, `Trend SSP WSI-01 2026.xlsx`) in the script working folder and run `node scripts/convert-real-data.mjs` to regenerate `src/lib/demo/realData.ts`, then regenerate `supabase_schema.sql` via `buildSeedSql()`.
