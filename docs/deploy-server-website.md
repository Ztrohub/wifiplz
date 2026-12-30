# Menjalankan server dan website WifiPlz (produksi)

Panduan ini menjelaskan cara menjalankan API dan website WifiPlz di satu mesin, dengan Nginx Proxy Manager (NPM) sebagai pintu masuk HTTPS. Tidak ada secret di dokumen ini. Semua nilai rahasia diisi di file `.env.prod` di server, bukan di repo.

Dua container yang dijalankan:

| Container | Fungsi | Port internal | Domain |
|---|---|---|---|
| `wifiplz-api` | API (Node.js, dibaca oleh APK) | `4000` | `api-wifiplz.lukasbudi.my.id` |
| `wifiplz-website` | Landing page, Privacy Policy, halaman hapus akun, `app-ads.txt` | `80` | `wifiplz.lukasbudi.my.id` |

Kedua container bergabung ke jaringan Docker eksternal `web-network`. Tidak ada port 80 atau 443 yang dibuka oleh container ini. Hanya NPM yang menerima koneksi dari internet.

Database PostgreSQL **tidak** ada di compose. Database sudah berjalan di mesin host.

---

## 1. Prasyarat

- Docker dan Docker Compose di mesin server.
- Jaringan Docker `web-network` sudah ada (dibuat sekali):

```powershell
docker network create web-network
```

Kalau sudah ada, perintah itu gagal dengan pesan "already exists". Itu tidak masalah.

- NPM berjalan dan container-nya ikut ke `web-network`. Kalau belum:

```powershell
docker network connect web-network <nama-container-npm>
```

- PostgreSQL 16 berjalan di mesin host (bukan di compose).
- Repo WifiPlz sudah ada di mesin server, dengan branch `main` yang terbaru.

## 2. DNS (di Cloudflare)

Buat dua A record yang mengarah ke IP publik server:

| Nama | Tipe | Nilai | Proxy |
|---|---|---|---|
| `api-wifiplz` | A | IP server | Aktif (awan oranye) |
| `wifiplz` | A | IP server | Aktif (awan oranye) |

Domain harus satu tingkat di bawah `lukasbudi.my.id`, supaya sertifikat gratis Cloudflare mencakupnya.

Catatan untuk `app.wifiplz.lukasbudi.my.id`: hostname ini hanya dipakai di dalam aplikasi Android, jadi **tidak perlu** A record.

## 3. PostgreSQL di host

Buat user dan database (sekali saja). Ganti `GANTI_PASSWORD` dengan password yang kuat, dan simpan di tempat aman:

```sql
CREATE USER wifiplz WITH PASSWORD 'GANTI_PASSWORD';
CREATE DATABASE wifiplz OWNER wifiplz;
```

PostgreSQL harus bisa menerima koneksi dari container:

1. **`postgresql.conf`**: `listen_addresses` harus mencakup alamat yang bisa dijangkau dari Docker. Untuk Linux, `'localhost,172.17.0.1'` atau `'*'` biasanya cukup. Untuk Docker Desktop di Windows, `'*'` atau alamat yang sesuai dengan VM Docker.

2. **`pg_hba.conf`**: tambahkan baris untuk subnet `web-network`. Ambil subnet-nya dengan:

```powershell
docker network inspect web-network --format "{{range .IPAM.Config}}{{.Subnet}} {{end}}"
```

Contoh baris (sesuaikan subnet dan metode autentikasi yang dipakai PostgreSQL Kas):

```
host    wifiplz    wifiplz    172.20.0.0/16    scram-sha-256
```

3. Muat ulang konfigurasi PostgreSQL setelah mengubah kedua file.

Container API mengakses host lewat `host.docker.internal`. Compose sudah memetakan nama itu ke gateway host. Di Docker Desktop, koneksi bisa datang dari alamat VM Docker. Kalau tes di bagian 7 gagal, cek log PostgreSQL untuk alamat yang ditolak, lalu tambahkan alamat itu ke `pg_hba.conf`.

## 4. File `.env.prod`

Salin contoh, lalu isi nilainya:

```powershell
cd C:\WKWK\WifinyaApaya
copy .env.production.example .env.prod
```

Isi setiap baris berikut di `.env.prod` (nilai contoh hanya gambaran):

| Variabel | Isi |
|---|---|
| `SITE_DOMAIN` | `wifiplz.lukasbudi.my.id` |
| `API_DOMAIN` | `api-wifiplz.lukasbudi.my.id` |
| `DATABASE_URL` | `postgres://wifiplz:GANTI_PASSWORD@host.docker.internal:5432/wifiplz` |
| `PGSSL` | `false` (ubah ke `true` hanya kalau PostgreSQL memakai SSL) |
| `APP_SECRET` | String acak panjang, baru untuk produksi. Lihat catatan di bawah. |
| `JWT_SECRET` | String acak panjang lain. |
| `GOOGLE_CLIENT_ID` | Web Client ID dari Google Cloud Console (sama dengan `VITE_GOOGLE_CLIENT_ID` di APK). |
| `ADMIN_EMAILS` | Email Google yang boleh membuka menu Admin, dipisah koma. |
| `TURNSTILE_SECRET_KEY` | Secret key dari widget Turnstile produksi. |
| `CLIENT_ORIGIN` | `https://app.wifiplz.lukasbudi.my.id` (origin WebView APK). |
| `TRUST_PROXY` | `2` (Cloudflare proxy, lalu NPM). |
| `POST_LIMIT_PER_HOUR` | `10` |

Catatan penting:
- `APP_SECRET` dipakai untuk mengenkripsi password Wi-Fi di database. Kalau data dari database dev dipindahkan, `APP_SECRET` harus sama dengan dev. Kalau tidak, password lama tidak bisa dibaca. Kalau database produksi kosong, pakai nilai baru.
- `JWT_SECRET` hanya untuk token login. Mengubahnya membuat semua pengguna harus login ulang.
- `.env.prod` tidak boleh masuk git. File itu sudah diabaikan oleh `.gitignore`.

Kalau nama variabel masih `APP_DOMAIN`, ubah menjadi `API_DOMAIN`. Compose akan berhenti dengan pesan kalau variabel itu kosong.

## 5. Nginx Proxy Manager

Buat dua **Proxy Host** di NPM.

**API:**
- Domain Names: `api-wifiplz.lukasbudi.my.id`
- Scheme: `http`
- Forward Hostname / IP: `wifiplz-api`
- Forward Port: `4000`
- Cache Assets, Block Common Exploits: boleh diaktifkan.
- Tab SSL: pilih sertifikat Let's Encrypt baru, aktifkan **Force SSL** dan **HTTP/2 support**.

**Website:**
- Domain Names: `wifiplz.lukasbudi.my.id`
- Scheme: `http`
- Forward Hostname / IP: `wifiplz-website`
- Forward Port: `80`
- Tab SSL: sama seperti di atas.

Karena Cloudflare proxy aktif, mode SSL di Cloudflare sebaiknya **Full (strict)**.

## 6. Menjalankan

Jalankan dari folder repo, dengan `.env.prod` sudah terisi:

```powershell
cd C:\WKWK\WifinyaApaya
docker compose --env-file .env.prod -f docker-compose.server.yml up -d --build
docker compose --env-file .env.prod -f docker-compose.website.yml up -d
```

Urutan tidak penting. Kalau salah satu container gagal, cek log di bagian 8.

### Perbarui setelah ada perubahan kode

```powershell
cd C:\WKWK\WifinyaApaya
git pull
docker compose --env-file .env.prod -f docker-compose.server.yml up -d --build
docker compose --env-file .env.prod -f docker-compose.website.yml up -d
```

Website cukup dengan `up -d` tanpa `--build`, karena isinya folder `website/` yang dipasang sebagai volume. Perubahan file di `website/` langsung terlihat setelah `git pull`.

### Menghentikan

```powershell
docker compose --env-file .env.prod -f docker-compose.server.yml down
docker compose --env-file .env.prod -f docker-compose.website.yml down
```

## 7. Tes

Jalankan tes ini setelah kedua container aktif dan NPM sudah diatur.

**a. Status container:**
```powershell
docker ps --filter name=wifiplz
```
Kedua container harus berstatus `Up`.

**b. API bisa dijangkau dari internet:**
```powershell
curl -s https://api-wifiplz.lukasbudi.my.id/api/ads/config
```
Hasilnya JSON seperti `{"native":false,"interstitial":true}`.

**c. Koneksi database dari dalam container API:**
```powershell
docker exec wifiplz-api node -e "const {Client}=require('pg');const c=new Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>{console.log('db ok');return c.end()}).catch(e=>console.error(e.message))"
```
Harus menulis `db ok`. Kalau gagal, pesan error akan menunjukkan penyebabnya (biasanya `pg_hba.conf` atau `listen_addresses`).

**d. Website dan halaman publik:**
```powershell
curl -sI https://wifiplz.lukasbudi.my.id/
curl -sI https://wifiplz.lukasbudi.my.id/privacy.html
curl -sI https://wifiplz.lukasbudi.my.id/delete-account.html
curl -s https://wifiplz.lukasbudi.my.id/app-ads.txt
```
Semuanya harus `200`, dan `app-ads.txt` harus menampilkan satu baris dari AdMob.

**e. Login tamu lewat API:**
```powershell
curl -s -X POST https://api-wifiplz.lukasbudi.my.id/api/auth/guest -H "Content-Type: application/json" -d "{\"deviceId\":\"tes-deploy-0001\"}"
```
Harus mengembalikan token. Ini membuat satu akun tamu di database, jadi jalankan hanya sekali untuk tes.

## 8. Log dan pemecahan masalah

Lihat log:
```powershell
docker compose --env-file .env.prod -f docker-compose.server.yml logs -f api
docker compose --env-file .env.prod -f docker-compose.website.yml logs -f website
```

Masalah umum:

| Gejala | Penyebab yang mungkin |
|---|---|
| `API_DOMAIN belum diisi` | `.env.prod` belum ada, atau masih memakai `APP_DOMAIN`. |
| API mati dengan `JWT_SECRET is not set` | `JWT_SECRET` dan `APP_SECRET` kosong di `.env.prod`. |
| `db ok` tidak muncul | `pg_hba.conf`, `listen_addresses`, atau `DATABASE_URL` salah. |
| NPM menampilkan 502 | Container tidak ada di `web-network`, atau nama container di NPM salah. |
| Website menampilkan 404 untuk `app-ads.txt` | Folder `website/` belum ter-pull di server. |
| Rate limit salah menghitung client | `TRUST_PROXY` tidak sesuai dengan jumlah proxy di depan API. |
| Login Google gagal di APK | Android OAuth client belum dibuat untuk `com.ztroidlabs.wifiplz` dan SHA-1 rilis. |
| Turnstile gagal di APK | Hostname `app.wifiplz.lukasbudi.my.id` belum ada di daftar widget. |

## 9. APK yang terhubung ke server ini

APK produksi dibangun dari `client/.env.apkprod`. File itu tidak masuk git. Isinya harus menunjuk ke `https://api-wifiplz.lukasbudi.my.id/api`, dengan Google Client ID, Turnstile site key, dan App ID AdMob produksi.

```powershell
cd C:\WKWK\WifinyaApaya\client
npm run build:apk:prod
cd android
.\gradlew.bat bundleRelease -PapkProd=true
```

Hasilnya ada di `client\android\app\build\outputs\bundle\release\app-release.aab`.
