# Notifikasi otomatis PUM

Tujuan notifikasi: **GitHub Inbox akun @awthedev-888**, melalui Issue di repositori ini yang ditugaskan dan menyebut akun tersebut. Tidak memerlukan Mac/Codex menyala, layanan berbayar tambahan, atau API key baru.

Aktif dan diuji pada **9 Desember 2026**: [Issue uji #8](https://github.com/awthedev-888/pum-content/issues/8) benar-benar cocok dengan notifikasi Inbox penerima, kemudian sudah ditutup otomatis. Pemeriksaan kesehatan live lengkap tidak menemukan insiden dan tidak mengubah antrean. [Bukti pengujian dan batas operasional](../../docs/superpowers/verification/2026-12-09-pum-alerts.md).

## Yang dipantau

| Kondisi | Pemeriksaan | Notifikasi |
| --- | --- | --- |
| Workflow produksi gagal, timeout, atau memerlukan tindakan | Setelah `PUM Buffer Mondays` atau `PUM Health Monitor` selesai pada `main` | Issue workflow dengan tautan run |
| Buffer secara eksplisit melaporkan koneksi terputus | Metadata channel tiap enam jam | Issue koneksi Buffer |
| Channel terkunci, antrean dijeda, atau konfigurasi berubah | Pemeriksaan yang sama | Issue konfigurasi yang sesuai |
| Buffer melaporkan `error` untuk post kampanye | Metadata post | Issue post gagal |
| Post belum memiliki kecocokan `sent` yang valid setelah jadwal +30 menit | Pemeriksaan Senin 10.45 WITA, serta pemeriksaan berkala | Issue publikasi belum terkonfirmasi |
| API/auth/limit/paginasi/sumber tidak dapat diperiksa tuntas | Setiap pemeriksaan | Issue pemantauan tidak tersedia; tidak dianggap bukti koneksi terputus atau publikasi sukses |

Jadwal pemeriksaan berkala: **02.35, 08.35, 14.35, 20.35 WITA** setiap hari. Pemeriksaan tambahan **Senin 10.45 WITA** berjalan sesudah jadwal terbit 10.00 WITA dan masa tunggu 30 menit. GitHub dapat menunda eksekusi; waktu ini adalah jadwal pemeriksaan, bukan jaminan waktu penerimaan notifikasi.

**Jadwal terbit tetap Senin 10.00 WITA**, 14 Desember 2026–13 September 2027. Pengisian empat putaran tetap mengikuti seluruh post sebelumnya berstatus `sent` dan kapasitas sepuluh slot. Pemantau tidak mengunggah, mengubah, menjadwal ulang, menghapus, atau menerbitkan post. Tiga puluh post yang memang belum masuk Buffer tidak dianggap gagal sebelum batas waktunya.

## Cara merespons

Buka tautan run dan Buffer pada Issue. Untuk koneksi, periksa kembali channel @pum_indonesia di Buffer. Untuk post gagal atau belum terkonfirmasi, periksa keadaan post yang tepat; pemantau tidak menggeser tanggal atau melakukan publikasi susulan otomatis.

Issue yang sama tidak mengirim komentar berulang selama insiden kesehatan masih terbuka. Kejadian kembali atau run workflow gagal yang berbeda mendapat pemberitahuan yang sesuai. Pemeriksaan lengkap yang membuktikan pemulihan dapat menutup Issue terkait. Pemeriksaan tidak lengkap dan berakhirnya kampanye tidak menutup insiden yang belum terbukti pulih.

Issue menggunakan penanda internal berversi untuk mencegah duplikasi. Tambahkan catatan penanganan dengan komentar; pertahankan penanda tersebut. Hanya Issue milik bot dengan penanda yang sesuai yang dikelola otomatis.

## Uji dan operasional

Jalankan **PUM Health Monitor** secara manual dengan `dry_run=true` untuk pratinjau tanpa perubahan Issue kesehatan. Default ini tidak mengirim notifikasi kondisi kesehatan. Kegagalan eksekusi workflow produksi tetap dipantau oleh listener kegagalan terpisah, termasuk ketika pemeriksaan manual mengalami kegagalan eksekusi.

Uji pengiriman yang sengaja diaktifkan menggunakan `dry_run=false` dan `test_notification=true` pada `main`. Sistem membuat Issue yang jelas bertanda **uji**, memverifikasi penugasan ke @awthedev-888, lalu menutupnya. Ini tidak menyatakan ada kegagalan publikasi dan tidak mengubah antrean Buffer.

Hasil kesehatan dikirim antarjob melalui artifact dari run yang sama, dengan identitas attempt pembuatnya. Seluruh pembacaan dan pengiriman kesehatan diproses berurutan. Pengiriman live menolak hasil dari attempt lama; bila perlu mengulang, pilih **Re-run all jobs** atau buat run baru agar kondisi Buffer dibaca ulang. Job pembaca Buffer tidak memiliki izin menulis Issue; job penulis Issue tidak menerima key Buffer. Semua pemeriksaan berjalan pada runner Ubuntu GitHub.

Pada 14 September 2027 pukul 10.00 WITA, panggilan Buffer dan Issue dihentikan. Run yang dimulai setelah batas itu melewati langkah jaringan melalui pemeriksaan waktu lokal; startup runner minimal masih terjadi. Insiden belum pulih tetap dapat dilihat. Penutupan periode bukan bukti seluruh post telah terbit.

## Batas yang perlu diketahui

- GitHub Inbox dan email mengikuti preferensi notifikasi akun. Issue, penugasan dan tautan run dapat diverifikasi; tampilnya push di perangkat tidak dijamin. Email khusus tidak dikonfigurasi.
- Pemeriksaan terjadwal dapat terlambat atau terlewat karena layanan GitHub. Pemantau yang berjalan di GitHub tidak dapat melaporkan penghentian total GitHub Actions saat ia sendiri tidak berjalan. Jurnal eksekusi mingguan yang sudah ada membantu menjaga aktivitas repositori publik.
- Buffer `sent` pada post otomatis berarti Buffer melaporkan pengiriman; waktu aktual publikasi yang tidak disediakan API tidak dibuat-buat.
- Kuota API Buffer dibagi dengan penggunaan lain. Pemantau membatasi setiap pemeriksaan pada enam query dan melaporkan ketidaktersediaan jika kuota atau kelengkapan data tidak mencukupi.

Rancangan dan sumber resmi: [cloud alerts design](../../docs/superpowers/specs/2026-12-08-pum-cloud-alerts-design.md).
