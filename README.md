# Qais PRIVATE WEB

Website chat dengan akun, UID, chat pribadi, kontak, dan profil. Semua data tersimpan permanen di database, jadi tidak hilang saat logout, ganti perangkat, atau deploy ulang.

## Cara pasang (3 langkah)

**1. Upload ke GitHub**
Buat repository baru, lalu upload seluruh isi folder ini (folder `api`, `public`, dan file `package.json`, `vercel.json`).

**2. Deploy di Vercel**
Buka vercel.com, pilih **Add New > Project**, pilih repository tadi, lalu klik **Deploy**. Tidak perlu mengisi apa pun.

**3. Hubungkan penyimpanan (cukup sekali, sekitar 1 menit)**
1. Di Vercel, buka project kamu, lalu menu **Storage**.
2. Klik **Create Database**, pilih **Upstash (Redis)**, pilih paket **Free**, lalu **Create**.
3. Pastikan database terhubung ke project ini (klik **Connect Project** bila diminta).
4. Buka **Deployments**, klik titik tiga pada deploy terakhir, lalu **Redeploy**.

Selesai. Buka website, daftar akun, dan chat sudah bisa dipakai. Kunci database dipasang otomatis oleh Vercel. Kamu tidak perlu menyalin API key atau membuat file `.env`.

Kalau layar login menampilkan peringatan kuning "Penyimpanan belum terhubung", ulangi langkah 3.

## Fitur grup

- Tombol **+ Grup baru** ada di tab Chat. Isi nama grup, lalu undang anggota lewat UID atau pilih dari kontak.
- Semua anggota boleh mengundang anggota baru lewat UID. Pemilik grup bisa mengeluarkan anggota dan mengganti nama grup.
- Ketuk nama grup di bagian atas chat untuk membuka info grup. Anggota yang keluar tidak lagi melihat pesan grup.
- Kalau pemilik keluar, kepemilikan pindah ke anggota berikutnya. Grup yang kosong dihapus otomatis.
- Maksimal 50 anggota per grup.

## Yang perlu kamu tahu

- **Chat realtime** memakai pengecekan pesan baru tiap 3 detik, bukan WebSocket, karena Vercel tidak mendukung WebSocket. Pesan biasanya tampil dalam 3 detik.
- **Paket gratis Upstash** cukup untuk pemakaian kecil sampai menengah. Kalau batas bulanannya habis, website berhenti menyimpan data sampai bulan berikutnya atau sampai kamu upgrade.
- **Username dan email** tidak bisa diubah setelah daftar. UID dibuat otomatis (mulai 100001) dan tidak bisa diubah.
- **Lupa password** belum ada fitur pemulihan, karena itu butuh layanan email.
- **Foto profil** diperkecil otomatis dan disimpan di database yang sama.

## Isi project

- `public/index.html`: seluruh tampilan website.
- `api/rpc.js`: backend (akun, chat, kontak, profil).
