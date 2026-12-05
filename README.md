
# Hotel UNIDA Gontor

Sistem Informasi Jasa Pemesanan Kamar Berbasis Web pada Hotel UNIDA Gontor.

## Teknologi

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS
- PostgreSQL
- Prisma ORM 6
- Auth.js / NextAuth Credentials

## Role Pengguna

### USER
- Registrasi dan login
- Melihat kamar
- Mengecek ketersediaan
- Membuat reservasi
- Melihat riwayat reservasi
- Mengunggah bukti pembayaran DP
- Memantau status reservasi

### ADMIN
- Dashboard operasional
- Manajemen tipe dan unit kamar
- Manajemen fasilitas
- Melihat reservasi tamu
- Verifikasi atau penolakan DP
- Check-in dan pencatatan pelunasan
- Check-out
- Laporan reservasi dan pembayaran
- Ekspor laporan CSV

## Instalasi Lokal

Pastikan Node.js dan PostgreSQL tersedia.

```bash
npm install
npx prisma generate
npm run dev
```

Buka http://localhost:3000.

## Environment Variables

Buat file `.env` atau `.env.local` sesuai konfigurasi
Prisma dan Next.js yang dipakai.

Variabel penting:

```env
POSTGRES_PRISMA_URL="ISI_URL_POSTGRES_POOLING"
POSTGRES_URL_NON_POOLING="ISI_URL_POSTGRES_DIRECT"
AUTH_SECRET="ISI_SECRET_RANDOM_YANG_AMAN"
```

Kontak hotel opsional:

```env
HOTEL_CONTACT_PHONE=""
HOTEL_CONTACT_EMAIL=""
HOTEL_CONTACT_ADDRESS=""
HOTEL_CONTACT_WHATSAPP=""
```

Jangan commit file `.env` atau secret database ke GitHub.

## Database

Schema Prisma berada di:

`prisma/schema.prisma`

Generate Prisma Client:

```bash
npx prisma generate
```

Jika database baru dan migration telah diverifikasi:

```bash
npx prisma migrate deploy
```

Jangan menjalankan `prisma migrate reset` pada database
yang sudah berisi data reservasi.

## Pengujian

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Jalankan website:

```bash
npm run dev
```

Uji login, role, availability, booking, DP,
verifikasi admin, pelunasan, check-in, check-out,
dashboard, dan laporan.

## Rute Website

### Publik
- `/`
- `/about`
- `/rooms`
- `/rooms/[id]`
- `/contact`
- `/signin`
- `/register`

### User
- `/my-reservation`
- `/my-reservation/[id]`

### Admin
- `/admin`
- `/admin/rooms`
- `/admin/room-types`
- `/admin/amenities`
- `/admin/reservations`
- `/admin/reports`

## Pembayaran

DP reservasi menggunakan pengaturan sistem
BOOKING_DP_AMOUNT, dengan nilai default Rp100.000.

Status reservasi:
- PENDING_DP
- WAITING_DP_VERIFICATION
- CONFIRMED
- CANCELLED
- CHECKED_IN
- CHECKED_OUT

Jenis pembayaran:
- DP
- SETTLEMENT

Pembayaran manual. Tidak menggunakan payment gateway.

Admin wajib memastikan dana benar-benar diterima
sebelum melakukan verifikasi pembayaran.

## Workflow Git

Buat branch fitur dari main:

```bash
git switch main
git pull origin main
git switch -c feature/nama-fitur
```

Setelah selesai dan diuji:

```bash
git add .
git commit -m "feat: deskripsi perubahan"
git push -u origin feature/nama-fitur
```

Buat Pull Request menuju main di GitHub.
Lakukan review dan merge setelah pengujian berhasil.

## Deployment

Target deployment: Vercel.

1. Push kode yang sudah diuji ke GitHub.
2. Import repository ke Vercel.
3. Gunakan framework Next.js.
4. Isi environment variables Production.
5. Pastikan database PostgreSQL dapat diakses.
6. Jalankan deployment.
7. Uji ulang seluruh alur pada domain production.

Gunakan database terpisah untuk pengujian/preview
jika memungkinkan.

## Keamanan dan Pengujian Lanjutan

Sebelum menggunakan website dengan data tamu sungguhan,
pastikan:
- Akses API dibatasi berdasarkan role.
- Data reservasi pribadi hanya untuk pemilik.
- Bukti pembayaran hanya untuk pihak berwenang.
- Tidak ada double booking.
- Reservasi yang belum membayar DP memiliki aturan kedaluwarsa.
- Check-in hanya diproses untuk tanggal dan status yang sah.
- Konfirmasi pelunasan transfer/QRIS diverifikasi secara nyata.
- Kontak resmi dan kebijakan hotel telah ditetapkan.
- Backup dan pemulihan database telah disiapkan.

## Catatan

Proyek ini menggunakan pendekatan pengembangan Waterfall.
Dokumentasi pengujian Black Box harus mencatat hasil aktual,
bukan hanya skenario yang direncanakan.
