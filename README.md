# JWells — Oil Well Production Surveillance & Forecasting System

Dashboard surveillance produksi migas 100% client-side (React + Vite + Tailwind CSS + Supabase JS SDK), siap deploy ke Netlify. Tanpa backend berbayar, tanpa API LLM/token AI saat runtime — semua perhitungan, analisa, dan prediksi berjalan di browser.

## Fitur

- **Bilingual ID/EN** — toggle bahasa di header mengubah seluruh label, tooltip istilah teknis, dan pesan alert (kamus statis, bukan terjemahan AI).
- **Tema Oil & Gas Control Room** — dark/light mode, angka besar tabular-nums, kontras tinggi untuk operator lapangan.
- **Visual selectors** — kartu sumur bergambar dengan koordinat (WSI-01 Banjarejo Blora, CAL-01 Ngraho Cepu, + Tambah Sumur Baru), klasifikasi kedalaman dengan ilustrasi penampang (Shallow/Intermediate/Deep/Ultra-Deep), skema pompa ESP vs SRP, selector kategori gauge dengan ikon manometer (Low/Medium/High/Ultra-High), multi-select peralatan (Tubing, Rig, Wellhead, Pressure Gauge, VSD, Flowmeter, Sonolog Gun).
- **Input tekanan presisi** — THP, CP, PIP (Average & Last + delta otomatis), PDP, Flowline: preset cepat, slider, input angka, dan konversi Bar/kPa langsung di tooltip.
- **Form harian standar laporan KBE/SPU/MOS** — shift, cuaca, suhu ambient; BOPD/BWPD dengan BFPD & Water Cut otomatis; sonolog (SFL/WFL, Pump Submergence & Hydrostatic Pressure otomatis); ESP Hz atau SPM/Stroke Length; mode operasi (Normal/Rocking/Buka-Tutup); stok & lifting SPU KBE dan SOT MOS Menggung dengan Closing Stock selalu otomatis dari mass balance.
- **Quick Paste / Import** — modal "Paste Laporan Teks Harian" mem-parsing teks laporan (format KBE Production 25 Nov 2026) dan mengisi form otomatis, termasuk THP/CP/Intake Psi. Mendukung format angka ID (1.250,50) dan EN (1,250.50); field yang dihitung otomatis (BFPD, WC) tidak diimpor.
- **Analisa & Alert Control** — delta Latest vs Previous (BOPD, WC, THP, CP, PIP), diagram interaktif Trace a Control Loop, deteksi masalah rule-based (High WC >95%, Gas Lock/Pump Off, Tubing Leak/Casing Communication, High Backpressure, Intermittent Build-up Optimal, Runtime ESP rendah) + anomali Z-Score tekanan (|z| > 2 vs rata-rata 30 hari), dengan status Normal/Warning/Critical dan rekomendasi tindakan.
- **ML Forecasting client-side** — Arps Decline (Exponential & Hyperbolic, dipilih via BIC) dan Multivariate Regression berbobot recency (jam online, frekuensi Hz, Intake Psi, cuaca), proyeksi BOPD 7 & 30 hari, panel parameter paling berpengaruh (korelasi Pearson + koefisien ternormalisasi). Model per sumur, dilatih ulang otomatis setiap ada data baru. Bila data kurang, tampil status "data belum cukup" — tanpa prediksi karangan.
- **Database Supabase + auto-backup** — satu jalur tulis dengan cap audit (`username`, `user_email`, timestamp); tiap Simpan otomatis membuat cadangan IndexedDB dan menawarkan/otomatis mengunduh backup `.json`; ekspor laporan `.xlsx` (Daily Production, SPU KBE, MOS Menggung, Alerts). Mode offline: tulisan masuk antrean (outbox) dan terkirim saat koneksi pulih.

## Login tanpa email

Login memakai **username + password** saja. Di Supabase, username dipetakan ke email sintetis `<username>@jwells.local`, sehingga auth Supabase + RLS tetap bekerja tanpa user perlu tahu email.

## Menjalankan

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit test (vitest)
npm run build    # output ke dist/
npm run preview  # preview build produksi
```

Tanpa Supabase, aplikasi langsung berjalan dalam **Mode Demo** (data seed di IndexedDB, akun `operator / jwells2026`) supaya grafik dan analisa tampil sejak buka pertama.

## Setup Supabase

1. Buat proyek di [supabase.com](https://supabase.com) (tier gratis cukup).
2. Buka **SQL Editor** dan jalankan seluruh `supabase_schema.sql` (tabel, RLS, user `operator / jwells2026`, seed 60 hari termasuk laporan 25 Nov 2026).
3. Salin `.env.example` → `.env`, isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` (anon public key, bukan service_role).
4. **Wajib**: di Dashboard → Authentication → Providers → Email, **matikan public sign-ups** agar hanya user yang dibuat lewat SQL yang bisa masuk.
5. Menambah user baru (SQL editor):
   ```sql
   -- buat hash baru di https://supabase.com/docs/guides/auth (password hashing bcrypt)
   -- catatan: auth.users tidak punya unique index biasa di email (partial index),
   -- jadi pakai WHERE NOT EXISTS, bukan ON CONFLICT (email) — 42P10.
   insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token)
   select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
          'operator2@jwells.local', '$2a$10$<bcrypt-hash>', now(), now(), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, '', ''
   where not exists (select 1 from auth.users where email = 'operator2@jwells.local');
   ```
   lalu tambahkan baris `auth.identities` seperti contoh di `supabase_schema.sql` bagian 3.

## Deploy ke Netlify

1. Push repo ini ke GitHub/GitLab.
2. Netlify → Add new site → Import from Git.
3. Build command `npm run build`, publish directory `dist` (sudah terpasang di `netlify.toml`).
4. Tambahkan environment variables `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` di Netlify (Site settings → Environment variables), lalu redeploy.

Atau drag-and-drop folder `dist/` setelah `npm run build`.

## Struktur

```
src/
  lib/
    calc/production.ts     # BFPD, WC, delta PIP, submergence, hydro, mass balance stok
    ml/                    # stats, Arps, regresi berbobot, Z-Score, pipeline latih
    alerts/rules.ts        # rule-based + Z-Score alert control
    parse/reportParser.ts  # Quick Paste parser
    i18n/                  # kamus ID (bentuk acuan) & EN bertipe Dictionary
    store.ts               # satu jalur tulis (audit + Supabase + backup + outbox)
    backup/local-backup.ts # IndexedDB: backups, outbox, cache
    export/exporters.ts    # JSON dump & XLSX (SheetJS)
    demo/seed.ts           # seed deterministik 60 hari + laporan 25 Nov 2026
  components/              # UI, schematics SVG, charts, React Bits (registry resmi)
  pages/                   # Dashboard, DataEntry, Analysis, Forecast, Backup
supabase_schema.sql        # DDL + RLS + user + seed
netlify.toml               # build & SPA redirect
```

## Catatan kualitas

- `antislop.md` di root proyek dipakai sebagai filter kualitas UI (data nyata, keadaan kosong/memuat/gagal di setiap view, kontrol berfungsi, kontras, `prefers-reduced-motion`, tanpa em dash di copy, gerakan mikro saja).
- Komponen React Bits (Counter, CountUp, SpotlightCard) di-vendor dari registry resmi `https://reactbits.dev/r/<Component>-TS-TW.json`.
- Motion hanya untuk transisi mikro (kartu KPI, modal, toast, dropdown); Lenis aktif untuk smooth scroll; keduanya menghormati `prefers-reduced-motion`.
- RLS aktif di semua tabel; client hanya memegang anon key; `service_role` tidak pernah masuk kode client.
- Angka stok seed (SPU KBE & MOS Menggung) adalah contoh koheren secara mass balance; ganti dengan data gauging riil saat tersedia.
