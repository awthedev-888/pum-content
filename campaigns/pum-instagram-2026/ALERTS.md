# Notifikasi otomatis PUM

Pembaruan **11 Desember 2026** sudah aktif untuk kalender **Senin dan Kamis pukul 10.00 WITA**. Dua Issue simulasi—[post terbit #11](https://github.com/awthedev-888/pum-content/issues/11) dan [putaran Buffer #12](https://github.com/awthedev-888/pum-content/issues/12)—terbukti masuk ke Inbox penerima. [Bukti aktivasi, antrean dan batas pengujian](../../docs/superpowers/verification/2026-12-11-pum-mon-thu.md).

Notifikasi dikirim ke **GitHub Inbox @awthedev-888**. GitHub Actions membuat Issue yang ditugaskan kepada akun tersebut dan menyebutnya di isi Issue. Buffer dan GitHub Actions berjalan di cloud, sehingga Mac dan Codex dapat ditutup.

**Bukti riwayat pengiriman.** Pada 9 Desember 2026, penerima melihat notifikasi Inbox untuk Issue uji #8, lalu sistem menutup Issue itu secara otomatis. Pemeriksaan kesehatan live saat itu selesai tanpa insiden dan antrean Buffer tetap utuh. Bukti tersebut mencakup konfigurasi notifikasi kegagalan sebelum perubahan jadwal. Verifikasi perubahan jadwal dan format sukses mengikuti panduan cutover. [Issue uji #8](https://github.com/awthedev-888/pum-content/issues/8) · [Bukti pengujian sebelumnya](../../docs/superpowers/verification/2026-12-09-pum-alerts.md) · [Panduan cutover](SCHEDULE-CUTOVER.md)

## Jadwal dan notifikasi

Buffer dijadwalkan menerbitkan satu post setiap **Senin dan Kamis pukul 10.00 WITA**, dari 14 Desember 2026 sampai 29 April 2027. GitHub memeriksa pengisian antrean setiap hari pukul **10.15 WITA**. Putaran baru hanya dapat masuk setelah seluruh post dari putaran sebelumnya terverifikasi `sent` dan tersedia sepuluh slot. [Kalender editorial](EDITORIAL-CALENDAR.csv) · [Panduan operasional](README.md)

Pemeriksaan kesehatan berjalan setiap hari pada **02.35, 08.35, 14.35, dan 20.35 WITA**. Pemeriksaan tambahan **Senin dan Kamis pukul 10.45 WITA** berlangsung setelah masa tunggu publikasi 30 menit. GitHub dapat menunda eksekusi. Notifikasi mengikuti hasil pemeriksaan lengkap berikutnya.

| Kondisi | Bukti yang diperiksa | Notifikasi |
| --- | --- | --- |
| Post terkirim | Jadwal sudah tiba dan Buffer melaporkan `sent` untuk post yang cocok dengan tanggal, caption, channel, pengaturan feed otomatis dan identitas gambar terverifikasi | Satu Issue sukses untuk post tersebut |
| Putaran 2, 3, atau 4 masuk Buffer | Seluruh post pendahulu sudah jatuh tempo dan terverifikasi `sent`. Seluruh sepuluh post putaran itu cocok dengan tanggal, caption, channel, pengaturan feed otomatis dan identitas gambar terverifikasi, dengan status `scheduled`, `sending` atau `sent` yang sesuai waktunya | Satu Issue sukses untuk putaran tersebut |
| Workflow produksi gagal, timeout, atau memerlukan tindakan | Listener memeriksa penyelesaian `PUM Buffer Mondays` atau `PUM Health Monitor` di `main` | Issue workflow dengan tautan run |
| Buffer melaporkan koneksi terputus, channel terkunci, antrean dijeda, atau konfigurasi berubah | Metadata channel | Issue sesuai kondisi |
| Buffer melaporkan `error` untuk post kampanye | Metadata post | Issue post gagal |
| Post belum terkonfirmasi terkirim lewat jadwal +30 menit | Hasil pemeriksaan setelah masa tunggu | Issue publikasi belum terkonfirmasi |
| API, autentikasi, kuota, paginasi atau sumber belum dapat diverifikasi tuntas | Pemeriksaan yang tidak lengkap | Issue pemantauan tidak tersedia |

Identitas gambar berasal dari ID post dan aset Buffer yang diverifikasi saat migrasi atau pengisian antrean dan dipasangkan dengan SHA-256 gambar resmi. Pemantau hanya membaca metadata. Hasil tidak lengkap, kedaluwarsa, bertentangan atau di luar periode kampanye tidak memicu Issue sukses. Putaran 1 yang sudah berada di Buffer hanya menghasilkan notifikasi per post ketika pengiriman terkonfirmasi. Notifikasi sukses memakai status yang dilaporkan oleh Buffer. Jam publikasi Instagram aktual tidak tersedia dari pemeriksaan ini.

## Cara merespons

Buka tautan run pada Issue. Untuk insiden koneksi, periksa kembali channel @pum_indonesia di Buffer. Untuk post gagal atau belum terkonfirmasi, periksa post yang dimaksud dan pertahankan jadwal kampanye saat menelusuri penyebabnya. Pemantau beroperasi dalam mode baca saja.

Satu Issue kesehatan tetap terbuka selama insiden berlangsung. Pemeriksaan lengkap yang membuktikan pemulihan dapat menutup Issue terkait. Insiden yang belum terbukti pulih tetap terbuka setelah pemeriksaan tidak lengkap atau kampanye berakhir. Insiden yang muncul kembali dan kegagalan run lain dapat memicu notifikasi baru.

Issue sukses dibuat satu kali per post atau putaran, lalu ditutup otomatis. Sistem mencocokkan penanda pada Issue bot yang terbuka maupun tertutup untuk mencegah duplikasi. Pertahankan penanda internal dan gunakan komentar untuk catatan penanganan.

## Uji dan operasional

Untuk menguji kedua format keberhasilan secara terpisah, pilih `test_notification=true`, `dry_run=false`, lalu `test_kind=post-success` atau `test_kind=round-success` pada dispatch manual di `main`. Masing-masing membuat Issue berjudul **Uji**, menyebut **simulasi**, ditugaskan ke penerima, lalu ditutup otomatis. Uji ini memeriksa pengiriman Inbox dan tidak menyatakan sebuah post atau putaran nyata telah berhasil.

- **Pratinjau kesehatan.** Jalankan **PUM Health Monitor** di `main` dengan `dry_run=true` (default) dan `test_notification=false`. Pratinjau tidak membuat atau menutup Issue kesehatan. Listener workflow tetap memantau kegagalan eksekusi.
- **Uji format sukses.** Gunakan `dry_run=false`, `test_notification=true`, dan `test_kind=success`. Gunakan `test_kind=generic` untuk uji pengiriman umum. Kedua uji membuat Issue bertanda **uji**, memverifikasi penugasan ke @awthedev-888, lalu menutup Issue. Cocokkan tautan Issue uji dengan notifikasi di Inbox penerima. Uji memakai penanda tersendiri dan antrean Buffer tetap utuh.
- **Menjalankan ulang.** Job penulis Issue menerima artifact kesehatan dari run yang sama dan memeriksa identitas attempt serta waktu pemeriksaan. Jalankan ulang semua job dengan **Re-run all jobs**, atau buat run baru, agar data Buffer dibaca kembali. Pembaca Buffer tidak memiliki izin menulis Issue dan penulis Issue tidak menerima key Buffer.

Panggilan Buffer dan Issue untuk kampanye berhenti pada **30 April 2027 pukul 10.00 WITA (02.00 UTC)**. Runner mungkin masih dimulai untuk memeriksa batas waktu. Issue insiden yang belum pulih tetap tersedia. Konfirmasi publikasi tetap bergantung pada status masing-masing post.

## Batas operasional

- Pengaturan akun menentukan tampilan GitHub Inbox, email, dan push. Verifikasi Inbox pada akun penerima diperlukan untuk membuktikan pengiriman uji. Email khusus tidak dikonfigurasi.
- Pemeriksaan terjadwal dapat terlambat atau terlewat saat layanan GitHub terganggu. Pemantau bergantung pada Actions untuk melaporkan insiden. Jurnal eksekusi pengisian antrean mencatat run produksi dan membantu menjaga aktivitas repositori publik.
- Kuota Buffer dibagi dengan penggunaan lain. Pemantau membatasi setiap pemeriksaan hingga enam query dan melaporkan ketidaktersediaan saat kuota atau data tidak mencukupi.

[Rancangan jadwal dan notifikasi sukses](../../docs/superpowers/specs/2026-12-09-pum-success-mon-thu-design.md) · [Rancangan awal notifikasi kegagalan](../../docs/superpowers/specs/2026-12-08-pum-cloud-alerts-design.md)
