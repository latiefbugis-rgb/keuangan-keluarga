# Keuangan Keluarga

Aplikasi web sederhana untuk mencatat dan memahami keuangan keluarga, dilengkapi konsultan keuangan berbasis AI (Claude) yang bisa diajak berdialog.

## Fitur

**Dompet / pos ("amplop")**
- Buat dompet sendiri (mis. Dapur, Sekolah Anak, Cicilan, Tabungan) dengan nama, ikon emoji, warna, dan saldo awal
- **Aturan pembagian pemasukan** per dompet: persentase, nominal tetap, atau tidak otomatis. Nominal tetap diisi dulu, lalu persentase dari sisanya; sisa pembulatan masuk ke "dompet sisa" pilihan Anda (atau "Belum dibagi")
- Saat mencatat pemasukan, aplikasi **mengusulkan pembagiannya** ke setiap dompet; angkanya bisa diubah sebelum disimpan
- Kategori pemasukan tertentu bisa **langsung masuk ke satu dompet** (mis. hasil investasi → Tabungan)
- **Pindah dana** antar dompet kapan saja (tidak dihitung sebagai pengeluaran)
- Saat mencatat pengeluaran, **pilih dompetnya**; muncul peringatan bila saldonya tidak cukup
- Simulasi pembagian: "kalau menerima Rp10 juta, masuk ke mana saja?"

**🎯 Target per dompet** (tab Dompet)
- **🔁 Tagihan bulanan** (SPP, BPJS, wifi, cicilan): ✅ *Lunas bulan ini* saat pembayaran bulan itu mencapai jumlahnya, atau ditandai lunas manual; kosong lagi bulan berikutnya. Bisa diberi masa berlaku (mis. Jan–Jun 2027)
- **📏 Batas belanja bulanan** (belanja harian, bensin, jajan): 🟢 Aman → ⚠️ Hampir habis (80%) → 🔴 Terlewati
- **🏁 Pelunasan** (utang, uang pangkal): semua pembayaran dijumlahkan, lengkap dengan perkiraan bulan lunas, sampai 🎉 LUNAS
- **🏦 Tabungan tujuan** (Lebaran, kurban, pajak kendaraan): terisi dari saldo dompetnya, tenggat terdekat didahulukan; 🟢 Terkumpul → ✅ Terbayar, dengan peringatan "perlu ±Rp…/hari"
- **Isi target (sub-dompet)**: saldo dompet bisa disisihkan ke target-targetnya — langsung setelah pemasukan dibagi (angka terisi otomatis: tagihan, lalu batas belanja, tabungan, pelunasan) atau kapan saja lewat tombol **🎯 Isi target** di kartu dompet. Kartu dompet menampilkan dana yang disisihkan dan saldo bebas; pembayaran untuk target mengurangi isinya. Tabungan tujuan terisi dari dana yang disisihkan
- Target bulanan & batas bisa **ditautkan ke kategori**: semua pengeluaran di kategori itu (termasuk transaksi lama dan hasil impor) otomatis terhitung, dengan pilihan memindahkan pengeluaran itu ke dompet target
- Saat mencatat pengeluaran, pilih **Untuk target**: dompet, kategori, jumlah tagihan, dan catatan terisi otomatis. Begitu target tercapai muncul pemberitahuan 🎉
- Ringkasan menampilkan kartu target bulan ini dan daftar yang perlu perhatian; konsultan ikut membaca status target

**Tempel Rencana** (menu ⚙️)
- Tempel satu blok teks untuk membuat/mengubah dompet, aturan pembagian, kategori, dan prioritas sekaligus, misalnya hasil diskusi dengan konsultan. Ada pratinjau sebelum diterapkan; tidak ada yang dihapus, saldo tetap aman
- **Pembagian otomatis sesuai target** (tab Dompet → *Cara membagi pemasukan*): tanpa persentase. Setiap pemasukan dibagi menurut kebutuhan target bulan ini — tagihan, batas belanja, dan porsi tabungan (sisa kebutuhan ÷ sisa bulan sampai tenggat) — dan langsung mengisi targetnya. Bila pemasukan bulan ini diperkirakan cukup, semua kebutuhan diisi proporsional (cocok untuk pemasukan harian); bila kurang, bertingkat: tagihan → batas → tabungan. Kelebihan ke pelunasan (sisa terkecil dulu), lalu dompet sisa. Perkiraan pemasukan diisi sendiri atau rata-rata 3 bulan terakhir. Mengubah atau menghapus pemasukan ikut memperbarui isi targetnya
- **Tab Anggaran (tabel)**: semua target per dompet dalam satu tabel seperti spreadsheet — target, kebutuhan per bulan, terpakai/terkumpul, sisa, isi, dan status, dengan subtotal per dompet dan total. Nama, jenis, dan jumlah target bisa diubah langsung di sel; pos baru bisa ditambah dari baris kosong di tiap dompet. Pengeluaran bulan ini yang belum masuk target mana pun tampil terpisah dan bisa dijadikan batas belanja dengan satu ketukan. Pindah bulan untuk melihat bulan lain, dan unduh CSV untuk dibuka di Excel. Datanya sama dengan target di tab Dompet, jadi selalu tersinkron
- **Pembagian manual**: di formulir pemasukan pilih **✍️ Manual** untuk mengetik sendiri jumlah per dompet (Rp atau persen, mis. `20%`), dengan tombol **Sisa** per dompet. Setelah disimpan, jendela 🎯 Isi Target terbuka untuk memilih target yang diisi. Pilihan Otomatis/Manual diingat di perangkat itu
- **Bagikan dana "Belum dibagi" ke beberapa dompet sekaligus**: tombol **Bagikan** di kartu 📥 Belum dibagi membuka daftar semua dompet dengan usulan sesuai aturan; isi Rp, persen, atau ketuk **Sisa**, lalu simpan. Sesudahnya jendela 🎯 Isi Target terbuka untuk dompet yang punya target
- **Gabungkan yang dobel**: tulis `Nama lama | gabung ke Nama baru` di bagian [DOMPET], [PENGELUARAN], atau [PEMASUKAN]. Semua transaksi, saldo, target, dan kategorinya dipindah, lalu yang lama dihapus. Bisa juga lewat tombol 🔀 Gabungkan di jendela ubah dompet/kategori
- "Isi dengan rencana saat ini" menampilkan pengaturan sekarang dalam format yang sama (lengkap dengan saldo & jumlah transaksi setelah tanda #), untuk diubah atau didiskusikan

```
[DOMPET]
🏠 Kebutuhan | 50%
🎓 Sekolah Anak | Rp1.000.000
💰 Tabungan | 20%
🎉 Jajan & Hiburan | sisa

[PENGELUARAN]
🍚 Belanja dapur | Kebutuhan | wajib
🎬 Nonton | Jajan & Hiburan | keinginan

[PEMASUKAN]
💼 Gaji
🏪 Usaha istri | Tabungan

[TARGET]
# nama | dompet | jenis (bulanan/batas/lunas/tabungan) | jumlah | waktu (opsional) | sudah dibayar (pelunasan)
🎓 SPP Kakak | Sekolah Anak | bulanan | Rp1.000.000 | Jan–Jun 2027
🛒 Belanja harian | Kebutuhan | batas | Rp1.500.000 | kategori: Makanan & Minuman
🤝 Utang ke saudara | Kebutuhan | lunas | Rp10.000.000 | | sudah Rp2.000.000
🌙 Lebaran | Tabungan | tabungan | Rp3.000.000 | sebelum Feb 2027
```

**Kategori & impor**
- Kategori pemasukan dan pengeluaran bisa **ditambah, diubah, dihapus**, lengkap dengan **ikon emoji** pilihan sendiri, kelompok 50/30/20, prioritas, dan dompet bawaan
- **Buat kategori dari daftar**: tempel daftar (satu per baris, emoji di depan jadi ikon)
- **Impor CSV dari Money Lover** atau spreadsheet lain: kategori & dompet yang belum ada dibuat otomatis; ada pratinjau sebelum disimpan
- Transaksi tanggal lampau bisa dicatat kapan saja

**Pemasukan**
- Total pemasukan **harian, mingguan, bulanan, dan tahunan** (dengan navigasi ke periode sebelumnya/berikutnya dan perbandingan dengan periode lalu)
- Rata-rata pemasukan per hari
- **Sumber pemasukan**: gaji, usaha, freelance, bonus/THR, hasil investasi, sewa, pemberian, lainnya — lengkap dengan persentasenya

**Pengeluaran**
- Riwayat transaksi **dikelompokkan per hari** dengan total harian, navigasi per bulan, pencarian, dan filter per jenis/dompet; ketuk untuk mengubah atau menghapus
- **Pembagian dari pemasukan**: berapa persen pemasukan yang terpakai untuk Kebutuhan, Keinginan, Tabungan & Investasi, dan berapa yang belum terpakai, dibandingkan patokan 50/30/20
- **Pengeluaran per kategori** (16 kategori bawaan: makanan, tempat tinggal, pendidikan, cicilan, hiburan, dll. — bisa ditambah sendiri)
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

Aplikasi bisa dipasang online **gratis tanpa kartu kredit** memakai **Vercel** (server) + **Neon** (database PostgreSQL), lalu dibuka dari HP mana saja dengan **kata sandi keluarga**.

1. **Database**: daftar di https://neon.tech, buat project (region *Singapore*), lalu tekan **Connect** dan salin *connection string*-nya (`postgresql://...`).
2. **Server**: daftar di https://vercel.com dengan akun GitHub (paket *Hobby*), lalu **Add New → Project → Import** repositori `keuangan-keluarga`. Biarkan *Framework Preset: Other* dan pengaturan build apa adanya (`vercel.json` sudah mengaturnya). Buka **Environment Variables** dan isi:
   - `APP_PASSWORD`: kata sandi keluarga (minimal 8 karakter)
   - `DATABASE_URL`: connection string dari Neon
   - `ANTHROPIC_API_KEY`: opsional, untuk konsultan AI
3. Tekan **Deploy**. Setelah selesai, buka alamat `https://keuangan-keluarga-xxxx.vercel.app` di HP.
4. **Pasang di layar utama HP**: Android (Chrome) → menu ⋮ → *Tambahkan ke layar utama* / *Instal aplikasi*; iPhone (Safari) → tombol Bagikan → *Tambah ke Layar Utama*.

Catatan:
- Setiap perubahan yang di-push ke `main` otomatis terpasang di Vercel.
- Tanggal "hari ini" mengikuti zona waktu WIB (ubah dengan `APP_TIMEZONE`, mis. `Asia/Makassar`).
- Mengganti `APP_PASSWORD` otomatis mengeluarkan semua perangkat yang sedang masuk. `SESSION_SECRET` opsional; tanpa itu kunci sesi diturunkan dari `DATABASE_URL`.
- Bila `APP_PASSWORD` atau `DATABASE_URL` belum diisi, aplikasi menampilkan halaman petunjuk dan tidak membuka data.
- Alternatif: `render.yaml` tetap tersedia untuk Render (Render bisa meminta kartu kredit).
- Untuk mengisi data contoh ke database online (opsional): `DATABASE_URL=postgresql://... npm run seed`. **Perintah ini menghapus semua data yang ada.**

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
| `SESSION_SECRET` | Kunci tanda tangan sesi login | diturunkan dari `DATABASE_URL`, atau acak setiap start |
| `DATABASE_URL` | PostgreSQL; jika kosong memakai file JSON | — |
| `DATA_FILE` | Lokasi file data (tanpa `DATABASE_URL`) | `data/db.json` |
| `APP_TIMEZONE` | Zona waktu untuk "hari ini" | `Asia/Jakarta` |
| `CLAUDE_MODEL` | Model Claude untuk konsultan | `claude-opus-5-5` |
| `ADVISOR_MODE` | `offline` untuk mematikan AI | — |

Catatan: konsultan memakai fallback sisi server (`fallbacks: "default"`), sehingga jika model menolak sebuah permintaan, API otomatis melanjutkannya dengan model cadangan. Ringkasan keuangan keluarga dikirim ke Anthropic API setiap kali Anda bertanya.

## Struktur

```
server.js            API Express + penyajian halaman
api/index.js         Titik masuk untuk Vercel (serverless)
vercel.json          Pengaturan Vercel
lib/categories.js    Kategori & dompet bawaan, prioritas, patokan 50/30/20
lib/wallets.js       Pembagian pemasukan, saldo dompet, validasi dompet/kategori
lib/importer.js      Baca CSV (Money Lover/spreadsheet) dan rencanakan impor
lib/targets.js       Target: jenis, status (lunas/aman/terkumpul…), tulisan waktu
lib/plan.js          Tempel Rencana: baca, terapkan, dan ekspor rencana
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
| GET | `/api/meta` | Kategori, dompet + saldo, prioritas, pengaturan |
| GET/POST | `/api/transactions` | Daftar (`?type=&from=&to=`) / tambah transaksi (`income`, `expense`, `transfer`) |
| POST | `/api/transactions/check` | Cek saldo dompet sebelum menyimpan |
| POST/PUT/DELETE | `/api/wallets[/:id]` | Kelola dompet |
| PUT | `/api/settings` | `remainderWalletId`, `allocMode` (`percent`/`target`), `expectedIncome` |
| POST | `/api/allocate` | Usulan pembagian `{amount, category, date?, id?}`; mode target juga mengembalikan `funds` per target |
| POST/PUT/DELETE | `/api/categories[/:id]` | Kelola kategori |
| POST | `/api/categories/bulk` | Buat kategori dari daftar teks |
| GET | `/api/targets[?date=]` | Status semua target + ringkasan |
| POST/PUT/DELETE | `/api/targets[/:id]` | Kelola target |
| POST | `/api/wallets/:id/merge`, `/api/categories/:id/merge` | Gabungkan ke `{into}` lalu hapus |
| POST | `/api/targets/fund` | Tetapkan isi target `{items:[{targetId, isi}]}` (dibatasi saldo dompet) |
| POST | `/api/targets/:id/done` | Tandai tagihan bulan ini lunas (`{done:false}` untuk membatalkan) |
| GET/POST | `/api/plan[?commit=1]` | Rencana saat ini / pratinjau & terapkan rencana `{text}` |
| POST | `/api/import[?commit=1]` | Pratinjau / simpan impor CSV (body: teks CSV) |
| PUT/DELETE | `/api/transactions/:id` | Ubah / hapus |
| GET | `/api/summary?period=day\|week\|month\|year&date=YYYY-MM-DD` | Ringkasan periode |
| POST | `/api/chat` | Dialog dengan konsultan (Server-Sent Events) |
