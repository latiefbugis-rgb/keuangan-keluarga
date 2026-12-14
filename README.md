# Keuangan Keluarga

Aplikasi web sederhana untuk mencatat dan memahami keuangan keluarga, dilengkapi konsultan keuangan berbasis AI (Claude) yang bisa diajak berdialog.

## Fitur

**Pemasukan**
- Total pemasukan **harian, mingguan, bulanan, dan tahunan** (dengan navigasi ke periode sebelumnya/berikutnya dan perbandingan dengan periode lalu)
- Rata-rata pemasukan per hari
- **Sumber pemasukan**: gaji, usaha, freelance, bonus/THR, hasil investasi, sewa, pemberian, lainnya — lengkap dengan persentasenya

**Pengeluaran**
- Riwayat semua pengeluaran (siapa, kapan, untuk apa) — bisa difilter, diubah, dan dihapus
- **Pembagian dari pemasukan**: berapa persen pemasukan yang terpakai untuk Kebutuhan, Keinginan, Tabungan & Investasi, dan berapa yang belum terpakai, dibandingkan patokan 50/30/20
- **Pengeluaran per jenis** (16 jenis: makanan, tempat tinggal, pendidikan, cicilan, hiburan, dll.)
- **Pengeluaran per prioritas**: Wajib → Penting → Keinginan (prioritas otomatis terisi sesuai jenis, bisa diubah)
- Grafik pemasukan vs pengeluaran (bisa dilihat juga sebagai tabel) dan daftar pengeluaran terbesar
- Catatan & saran otomatis (mis. pengeluaran melebihi pemasukan, tabungan di bawah 10%, dsb.)

**Konsultan (dialog & saran)**
- Chat dengan "Penasihat Keuangan Keluarga" yang membaca ringkasan data Anda (bulan ini, minggu ini, 2 bulan sebelumnya, tahun ini)
- Memakai Claude (`claude-opus-5-5`) jika kredensial Anthropic tersedia; jika tidak, otomatis memakai **mode offline** berbasis aturan sehingga tetap bisa memberi saran dasar

## Menjalankan

Butuh Node.js 20 atau lebih baru.

```bash
npm install
npm run seed     # opsional: isi data contoh 3 bulan
npm start        # buka http://localhost:3000
```

## Membuka dari HP (online)

Aplikasi bisa dipasang online gratis memakai **Render** (server) + **Neon** (database PostgreSQL), lalu dibuka dari HP mana saja dengan **kata sandi keluarga**.

1. **Database** — daftar di https://neon.tech, buat project (region *Singapore*), lalu salin *connection string*-nya (`postgresql://...`).
2. **Server** — daftar di https://render.com dengan akun GitHub, klik **New → Blueprint**, pilih repositori `keuangan-keluarga`. Render membaca `render.yaml` dan meminta:
   - `APP_PASSWORD`: kata sandi keluarga (minimal 8 karakter)
   - `DATABASE_URL`: connection string dari Neon
   - `ANTHROPIC_API_KEY`: opsional, untuk konsultan AI
3. Tunggu proses deploy selesai, lalu buka alamat `https://keuangan-keluarga-xxxx.onrender.com` di HP.
4. **Pasang di layar utama HP**: Android (Chrome) → menu ⋮ → *Tambahkan ke layar utama* / *Instal aplikasi*; iPhone (Safari) → tombol Bagikan → *Tambah ke Layar Utama*.

Catatan:
- Paket gratis Render "tertidur" setelah 15 menit tidak dipakai; pembukaan pertama setelahnya butuh ±1 menit. Data tetap aman di Neon.
- Mengganti `APP_PASSWORD` otomatis mengeluarkan semua perangkat yang sedang masuk.
- Tanpa `APP_PASSWORD`, aplikasi menolak berjalan dalam mode produksi agar data keluarga tidak terbuka untuk umum.
- Untuk mengisi data contoh ke database online (opsional): `DATABASE_URL=postgresql://... npm run seed` — **ini menghapus semua data yang ada**.

### Mengaktifkan konsultan AI (Claude)

Masuk lewat browser dengan Anthropic CLI (`ant auth login`), **atau** set API key dari https://console.anthropic.com:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm start
```

Variabel lain (opsional):

| Variabel | Fungsi | Bawaan |
|---|---|---|
| `PORT` | Port server | `3000` |
| `APP_PASSWORD` | Kata sandi keluarga; wajib saat online | — (tanpa kata sandi) |
| `SESSION_SECRET` | Kunci tanda tangan sesi login | acak setiap start |
| `DATABASE_URL` | PostgreSQL; jika kosong memakai file JSON | — |
| `DATA_FILE` | Lokasi file data (tanpa `DATABASE_URL`) | `data/db.json` |
| `TZ` | Zona waktu untuk "hari ini" | zona waktu server |
| `CLAUDE_MODEL` | Model Claude untuk konsultan | `claude-opus-5-5` |
| `ADVISOR_MODE` | `offline` untuk mematikan AI | — |

Catatan: konsultan memakai fallback sisi server (`fallbacks: "default"`), sehingga jika model menolak sebuah permintaan, API otomatis melanjutkannya dengan model cadangan. Ringkasan keuangan keluarga dikirim ke Anthropic API setiap kali Anda bertanya.

## Struktur

```
server.js            API Express + penyajian halaman
lib/categories.js    Sumber pemasukan, jenis pengeluaran, prioritas, patokan 50/30/20
lib/finance.js       Perhitungan periode, ringkasan, alokasi, wawasan, validasi
lib/advisor.js       Konsultan: Claude (streaming) + saran offline
lib/store.js         Penyimpanan: file JSON atau PostgreSQL
lib/auth.js          Login dengan kata sandi keluarga
public/              Antarmuka (HTML/CSS/JS tanpa framework)
scripts/seed.js      Data contoh
test/                Uji unit (npm test)
```

Saat dijalankan di komputer sendiri, data disimpan di `data/db.json` (tidak ikut di-commit) — cadangkan berkala. Saat online, data disimpan di PostgreSQL.

Uji PostgreSQL: `TEST_DATABASE_URL=postgresql://... npm test`.

## API

| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/meta` | Daftar sumber, jenis, prioritas |
| GET/POST | `/api/transactions` | Daftar (`?type=&from=&to=`) / tambah transaksi |
| PUT/DELETE | `/api/transactions/:id` | Ubah / hapus |
| GET | `/api/summary?period=day\|week\|month\|year&date=YYYY-MM-DD` | Ringkasan periode |
| POST | `/api/chat` | Dialog dengan konsultan (Server-Sent Events) |
