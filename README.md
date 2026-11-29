# Ernesto Chat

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

## Yang perlu kamu tahu

- **Chat realtime** memakai pengecekan pesan baru tiap 2 detik, bukan WebSocket, karena Vercel tidak mendukung WebSocket. Pesan biasanya tampil dalam 2 detik.
- **Paket gratis Upstash** cukup untuk pemakaian kecil sampai menengah. Kalau batas bulanannya habis, website berhenti menyimpan data sampai bulan berikutnya atau sampai kamu upgrade.
- **Username dan email** tidak bisa diubah setelah daftar. UID dibuat otomatis (mulai 100001) dan tidak bisa diubah.
- **Lupa password** belum ada fitur pemulihan, karena itu butuh layanan email.
- **Foto profil** diperkecil otomatis dan disimpan di database yang sama.

## Isi project

- `public/index.html`: seluruh tampilan website.
- `api/rpc.js`: backend (akun, chat, kontak, profil).
