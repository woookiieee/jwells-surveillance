# DESIGN.md — JWells Control Room

Arah visual untuk dashboard surveillance produksi migas. Filter kualitas UI: `antislop.md` di root proyek.

## Tujuan

Operator lapangan membaca dashboard di siang terik dan malam di control room. Prioritas: **terbaca, cepat, jujur**.

- Kontras tinggi (WCAG AA), angka besar `tabular-nums`, target sentuh ~44 px.
- Palet: netral steel (slate) + 1 aksen amber (oil) + warna status semantik (normal hijau, warning amber, critical merah). Warna status tidak dihitung dekorasi.
- Dark mode default (control room), light mode untuk siang lapangan; pilihan tersimpan di localStorage.
- Radius seragam (`rounded-card`), tanpa glassmorphism, tanpa glow — satu-satunya sorotan adalah SpotlightCard pada kartu KPI dan highlight border pada elemen terpilih.

## Gerakan (Motion + Lenis)

Hanya transisi mikro: kartu KPI muncul (opacity + y 10 px, 200 ms), modal dan toast (opacity + scale 0.96→1), panah alur control loop bernafas pelan. Tidak ada koreografi scroll, tidak ada animasi ambient berat, tidak ada efek WebGL/kursor. Lenis untuk smooth scroll halaman. `prefers-reduced-motion` dihormati via `MotionConfig reducedMotion="user"` dan guard Lenis.

## Komponen React Bits

Counter (angka KPI odometer, `intro=false` agar tidak menghitung dari nol tiap latihan ulang), CountUp (proyeksi), SpotlightCard (kartu KPI). Sumber: registry resmi `reactbits.dev` varian TS-TW; lisensi MIT + Commons Clause.

## Data yang jujur (anti-slop)

- Setiap view punya keadaan kosong, memuat, dan gagal (dengan tombol Coba lagi).
- Tanpa data historis cukup, forecast menampilkan "Data belum cukup" — bukan angka karangan.
- Proyeksi selalu dilabeli "Proyeksi (bukan data aktual)" dan menampilkan R² serta jumlah titik.
- Closing Stock tidak pernah diinput manual; selisih carry-over antar hari ditampilkan.
- Copy tanpa em dash, tanpa buzzword; label tombol menyebut aksi sebenarnya dalam kedua bahasa.

## Bahasa

Kamus ID/EN statis (`lib/i18n`). ID adalah bentuk acuan; EN bertipe `Dictionary` sehingga kunci yang kurang/lebih gagal saat compile. Angka & tanggal diformat `Intl.NumberFormat`/`DateTimeFormat` per locale. Satuan (BOPD, Psi, bbl) tidak diterjemahkan.
