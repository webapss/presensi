# Security Specification — e-Presensi Pegawai (Firebase)

## 1. Data Invariants
1. **Identitas Pengguna & RBAC**: Setiap akun di `/users/{uid}` wajib memiliki `uid == request.auth.uid` saat registrasi. Peran `superadmin` hanya dapat dibuat oleh email bootstrap terverifikasi (`kruismpndua@gmail.com`) atau diubah oleh `superadmin` aktif lainnya. Pengguna tidak dapat menaikkan perannya sendiri.
2. **Isolasi PII Pegawai**: Data penuh pegawai (`/employees/{nip}` yang memuat NIP lengkap dan nomor WhatsApp) hanya dapat dibaca staf terverifikasi (`superadmin`, `admin`, `operator`, `viewer`) dan hanya dapat diubah oleh `admin` / `superadmin`. Indeks kiosk (`/kiosk_employees/{empKey}`) hanya menyimpan nama tampilan, 4 digit akhir NIP, nomor urut, dan hash SHA-256 NIP.
3. **Integritas Kehadiran**: Dokumen `/attendance/{recordId}` menggunakan ID deterministik `{date}_{nip}` dengan format tanggal `YYYY-MM-DD`, tanpa menyimpan blob base64 gambar secara langsung. Foto dan surat izin/sakit dipisahkan di `/attendance_media/{mediaId}` dengan batas ukuran payload `<= 650000` karakter.
4. **Integritas Waktu & Field Abadi**: Seluruh `createdAt` pada pembuatan dan `updatedAt` pada pembaruan wajib sama dengan `request.time`. Field `createdAt`, `nip`, `date`, dan `uid` bersifat immutable setelah dibuat.
5. **Audit Log Notifikasi WhatsApp**: Dokumen `/wa_logs/{logId}` hanya dapat dibuat oleh staf `operator`, `admin`, atau `superadmin` terverifikasi dengan `sentBy == request.auth.uid` dan bersifat immutable setelah tercatat (hanya `superadmin` yang dapat menghapus log).
6. **Kunci Pengaturan & Lisensi**: Konfigurasi sensitif (`/settings/kiosk_lock`, `/settings/wa_templates`, `/licenses/{code}`) dibatasi ketat untuk `admin`/`superadmin`. Token API WhatsApp Gateway tidak pernah disimpan di Firestore maupun dikirim ke klien — disimpan eksklusif di environment variable server (`server.ts`).

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Assigned Superadmin**: Pengguna baru mengirim `{ uid: "u1", email: "evil@example.com", role: "superadmin", active: true }` ke `/users/u1` → `PERMISSION_DENIED`.
2. **Role Escalation Update**: Operator memperbarui `/users/u1` dengan `{ role: "superadmin" }` → `PERMISSION_DENIED`.
3. **Unverified Email Admin Spoof**: Token dengan `email: "kruismpndua@gmail.com"` tetapi `email_verified: false` mencoba menulis `/settings/school` → `PERMISSION_DENIED`.
4. **Shadow Field Injection (Employee)**: Admin mengirim field tambahan `{ isVerified: true, gajiRahasia: 99999999 }` saat membuat `/employees/198001012005011001` → `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Permintaan menulis `/employees/` dengan ID 200 karakter berisi spasi dan karakter khusus → `PERMISSION_DENIED`.
6. **PII Scraping (Unauthenticated)**: Pengunjung anonim memanggil `list` pada `/employees` → `PERMISSION_DENIED`.
7. **Attendance Impersonation**: Pengguna `pending` atau anonim membuat dokumen `/attendance/2026-12-20_198001012005011001` → `PERMISSION_DENIED`.
8. **Client Timestamp Forgery**: Operator membuat `/attendance/...` dengan `createdAt: "2020-01-01T00:00:00Z"` alih-alih `request.time` → `PERMISSION_DENIED`.
9. **Oversized Media Payload (DoW)**: Operator mengunggah `/attendance_media/...` dengan `dataUrl` berukuran 900KB → `PERMISSION_DENIED`.
10. **Tukin Invalid Percentage**: Admin menulis `/tukin/2026-12_198001012005011001` dengan `pctLate: 150` → `PERMISSION_DENIED`.
11. **Forged WA Log Sender**: Operator menulis `/wa_logs/log1` dengan `sentBy: "admin_lain"` → `PERMISSION_DENIED`.
12. **License Creation by Non-Superadmin**: Admin biasa mencoba membuat `/licenses/AAAA-BBBB-CCCC-DDDD` → `PERMISSION_DENIED`.

## 3. Test Verification Matrix
Semua 12 payload di atas diverifikasi oleh `firestore.rules.test.ts` terhadap aturan pada `firestore.rules`.
