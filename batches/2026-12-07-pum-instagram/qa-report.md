# Laporan QA — 7 Desember 2026

**Status: 10 post selesai diproduksi sebagai draft tinjauan internal; verifikasi brand lengkap tertunda.**

## Generasi gambar independen
Lulus: sepuluh panggilan native image_gen.imagegen yang terpisah, satu artwork per panggilan. Sepuluh artefak sumber berbeda tersimpan di work/artwork/. Tidak ada generasi grid, pemotongan poster dari grid, carousel atau video. File sumber asli 1122 × 1402; komposisi final mempertahankan proporsi dan hanya membuang margin latar kosong secara konservatif. Ilustrasi diturunkan ukurannya sekitar0,605–0,773×, tanpa pembesaran.

image-prompts.json menyimpan seluruh prompt. work/generation-records.json mencatat artefak keluaran dan jalur sumber. API request ID tidak disediakan tool; nama artefak tidak diklaim sebagai API request ID. Mode yang dipakai adalah tool bawaan, bukan CLI/API berbayar eksternal.

## Ukuran dan format
Lulus: tepat10 PNG terpisah, semuanya1080 × 1350 (4:5), dengan hash berbeda. Folder images/ hanya berisi sepuluh final tersebut. Manifest memasangkan masing-masing gambar, caption dan sumber.

## Brand dan logo
Logo asli PNG cocok byte-per-byte dengan ekspor lokal PUM Brand Kit, dan dikomposisikan terpisah dari artwork. Bentuk dipertahankan melalui skala seragam; hanya margin transparan dibuang. Warna bidang final memakai teal#0E5555, mint#D2E8D7, putih netral dan aksen oranye#FF8538 yang tercantum pada SVG asli. Nilai oranye lama#FF6900 dan bidang krem yang belum terverifikasi tidak dipakai dalam komposisi akhir.

**Tertunda:** plugin Canva mengonfirmasi identitas kit kAF0RW_Znl0 tetapi tidak mengekspos panduan lengkap; halaman kit browser meminta masuk. Font heading, presedensi palet sosial terkini, aturan ilustrasi dan minimum clear space belum dikonfirmasi terhadap isi kit saat ini. Jadi brand_status tetap pending pada seluruh post. Lihat sources/brand-reference.md.

## Tipografi
Noto Sans variable dirender pada weight700/width100 untuk headline, Noto Sans untuk teks kecil, Permanent Marker untuk CTA. File font lokal berlisensi tidak didistribusikan dalam ZIP.
CSS website resmi sekarang menyebut RetailVariable untuk heading, berbeda dari implementasi lama workspace. Permintaan font tersebut menghasilkan HTTP403. Noto Sans Bold pada draft bukan klaim font heading Canva resmi.

## Bahasa Indonesia dan pasangan caption
Lulus pemeriksaan editorial: sepuluh headline sesuai naskah, CTA “BACA DESKRIPSI”, dan tagline “Together we grow.” Teks final diketik secara deterministik, bukan ejaan hasil model gambar.
Sepuluh caption mengikuti tujuan → pendekatan → tindakan tanpa label WHY/HOW/WHAT, memuat tips praktis, CTA dan hashtag. Post09 direvisi agar selaras dengan ilustrasi akses masuk kafe dan komunikasi inklusif. Caption identik antara file dan content.json pada pemeriksaan akhir.

## Riset dan fakta
Sumber PUM dan institusi terkait telah ditelusuri; pemetaan klaim tersedia pada sources/ tiap post. Tidak ada statistik dampak, nama klien, testimoni, hasil proyek, biaya atau janji ketersediaan layanan yang dibuat-buat. Ilustrasi adalah contoh editorial hipotetis, bukan dokumentasi kegiatan nyata.
Sebagian sumber hanya tersedia dalam cuplikan indeks; batas akses dijelaskan dalam catatan sumber. Saran disajikan sebagai praktik umum, bukan aturan hukum lintas sektor atau jaminan hasil.

## Kebaruan dan audit Instagram
Sepuluh sudut baru diperiksa terhadap references/content-history.md dan tiga screenshot referensi. Profil Instagram publik dan tautan unggahan dapat dilihat; akses caption individual meminta masuk. Audit lengkap arsip dan analitik tidak tersedia. Tidak ada klaim kebaruan terhadap seluruh arsip yang tidak bisa diakses.
Riwayat lokal ditambah sebagai generated review drafts, bukan published.

## Inspeksi visual dan keterbacaan
Setiap final diinspeksi secara individual pada1080 × 1350 serta360 × 450. Headline terbaca, tidak melampaui bidang, CTA dan logo utuh, jarak aman terjaga, tidak ada peregangan atau pemotongan tambahan pada subjek. Teks seri dan tagline adalah elemen sekunder; isi edukasi lengkap tetap tersedia dalam caption.

| Post | Ukuran penuh | Ukuran ponsel | Catatan |
|---|---|---|---|
| 01 | Lulus | Lulus | Percakapan pelanggan sesuai caption. |
| 02 | Lulus | Lulus | Penyerahan produk dan janji layanan. |
| 03 | Lulus | Lulus | Produk dan kemasan tampak utuh; header putih. |
| 04 | Lulus | Lulus | Diskusi prototipe sesuai validasi pasar. |
| 05 | Lulus | Lulus | Rak dan pemeriksaan stok jelas. |
| 06 | Lulus | Lulus | Percakapan pasokan; tidak mengklaim kemitraan nyata. |
| 07 | Lulus | Lulus | Pengamatan energi, tanpa angka penghematan. |
| 08 | Lulus | Lulus | Bukti transaksi ilustratif kosong. |
| 09 | Lulus | Lulus | Pelanggan pengguna kursi roda sebagai pihak mandiri. |
| 10 | Lulus | Lulus | Pemeriksaan mesin tertutup, tanpa instruksi perbaikan berbahaya. |

## Hasil validator yang diminta
Perintah:
```
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram --expected 10
```
Hasil aktual: **FAIL, exit1**. Satu temuan untuk setiap post: brand verification pending. Tidak ada kegagalan jumlah, dimensi, keunikan, pasangan berkas atau deklarasi QA visual.

Perintah tambahan untuk paket draft:
```
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram --expected 10 --allow-drafts
```
Hasil aktual: **PASS, exit0** —10 posts; unique PNGs, dimensions, captions, sources, and declared QA.

Validator memeriksa struktur dan status yang dicatat; bukan bukti otomatis kebenaran fakta atau kepatuhan brand.

## Sebelum publikasi
Verifikasi font heading dan panduan terkini dari Canva, termasuk palet sosial, aturan ilustrasi dan clear space. Render ulang bila spesifikasi yang disetujui berbeda. Tidak ada post yang diterbitkan, dijadwalkan atau dikirim. Tidak ada desain Canva existing yang dimodifikasi.

## Canva verification update — 8 December 2026

The scoped brand review is complete against the available official Canva kit, explicitly accepted by the user as the final reference on 8 December. Current palette, available Heading/Bold and CTA font families, and authentic logo match. Earlier pending findings in this production report are superseded within that approved scope. Unavailable written logo-placement, illustration and Instagram typography rules remain documented limits. All image bytes and prior visual-review findings remain unchanged. See [current brand audit](brand-audit.md) and [per-post evidence](brand-audit.json).
