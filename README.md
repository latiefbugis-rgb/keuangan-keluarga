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

### Mengaktifkan konsultan AI (Claude)

Masuk lewat browser dengan Anthropic CLI (`ant auth login`), **atau** set API key dari https://console.anthropic.com:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm start
```

Variabel lain (opsional):

| Variabel | Fungsi | Bawaan |
|---|---|---|
| `PORT` | Port server | `3000` |
| `DATA_FILE` | Lokasi file data | `data/db.json` |
| `CLAUDE_MODEL` | Model Claude untuk konsultan | `claude-opus-5-5` |
| `ADVISOR_MODE` | `offline` untuk mematikan AI | — |

Catatan: konsultan memakai fallback sisi server (`fallbacks: "default"`), sehingga jika model menolak sebuah permintaan, API otomatis melanjutkannya dengan model cadangan. Ringkasan keuangan keluarga dikirim ke Anthropic API setiap kali Anda bertanya.

## Struktur

```
server.js            API Express + penyajian halaman
lib/categories.js    Sumber pemasukan, jenis pengeluaran, prioritas, patokan 50/30/20
lib/finance.js       Perhitungan periode, ringkasan, alokasi, wawasan, validasi
lib/advisor.js       Konsultan: Claude (streaming) + saran offline
lib/store.js         Penyimpanan file JSON
public/              Antarmuka (HTML/CSS/JS tanpa framework)
scripts/seed.js      Data contoh
test/                Uji unit (npm test)
```

Data disimpan di `data/db.json` (tidak ikut di-commit). Cadangkan file ini secara berkala.

## API

| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/meta` | Daftar sumber, jenis, prioritas |
| GET/POST | `/api/transactions` | Daftar (`?type=&from=&to=`) / tambah transaksi |
| PUT/DELETE | `/api/transactions/:id` | Ubah / hapus |
| GET | `/api/summary?period=day\|week\|month\|year&date=YYYY-MM-DD` | Ringkasan periode |
| POST | `/api/chat` | Dialog dengan konsultan (Server-Sent Events) |
