# TERA STORE Bab warna, staging demo

Build beneran dari POC 3 Bab warna yang sudah oke tuan, dengan konsep
8A, 1A, 2A, 3A, 4A, 5A, 6A, 7C. Ini staging demo lokal, belum live dan
belum dideploy. Deploy menunggu gas tuan. Root terablox.store, /white,
/white/admin, ecinyamamas, mail, DNS, dan data live tidak disentuh.

Semua item, harga, stok, voucher, hadiah gacha, dan nominal di sini demo
terlabeli. QRIS contoh tidak bisa dibayar dan QRIS statis tuan tidak
dikonversi jadi dinamis. Nilai voucher dan hadiah, minimum belanja, masa
berlaku, jam operasional, dan lama sesi admin belum ada angka tuan, jadi
nilai demo-nya bisa diubah lewat halaman admin.

## Cara jalan lokal

Tes otomatis, tanpa pasang apa pun selain Node:

    npm test

Server demo lokal, data di memori proses:

    node src/local.js
    # buka http://127.0.0.1:8787/ dan admin demo di /admin

Password admin wajib diatur lewat variabel lingkungan ADMIN_PASSWORD,
tidak ada nilai bawaan di jalur mana pun, login fail-closed bila kosong.
Endpoint reset dan jalan pintas waktu staging hanya hidup bila
STAGING_DEMO=1 dan ENVIRONMENT=staging-demo diatur eksplisit, data
ditanam di environment itu, dan tetap butuh sesi admin. Jalan lokal
staging demo: STAGING_DEMO=1 ENVIRONMENT=staging-demo ADMIN_PASSWORD
diatur lewat variabel lingkungan, lalu node src/local.js.

Jalan seperti Cloudflare nanti, sesudah wrangler terpasang:

    npx wrangler dev

Deploy tidak dijalankan dari sini. Sesudah tuan bilang gas, password admin
dipasang sebagai secret, bukan ditulis di wrangler.toml:

    npx wrangler secret put ADMIN_PASSWORD

## Arsitektur

Satu Cloudflare Worker + satu Durable Object SQLite, pola /white.
Semua request masuk ke satu Durable Object supaya reservasi stok dan
nominal unik diproses berurutan. Browser tidak dipercaya untuk uang:
harga, stok, voucher, tier gacha, nominal unik, dan status semua
diputuskan server di src/core.js.

- src/core.js, inti logika dan state machine pesanan.
- src/app.js, lapisan HTTP dan rute.
- src/pages.js, halaman toko Bab warna dan halaman admin terpisah.
- src/worker.js, Worker dan Durable Object SQLite.
- src/local.js, server lokal Node untuk coba tanpa Cloudflare.
- tests/, tes otomatis lokal, dijalankan dengan npm test.

## Rute

Halaman, URL bersih tanpa tanda pagar:

- / beranda Bab warna, hero langsung jualan
- /katalog katalog per map
- /keranjang cart multi-item
- /checkout username Roblox, voucher, QRIS demo, upload bukti
- /lacak tracking tanpa akun pakai token
- /gacha gacha harian voucher
- /admin admin terpisah, tidak ditautkan dari toko

API pembeli:

- GET /api/catalog
- POST /api/checkout, body items, username, voucherCodes, idempotencyKey wajib
- POST /api/proof, form trackingToken dan file proof
- POST /api/tracking, body token atau header x-tracking-token
- POST /api/gacha, body username, cookie device dipasang server

API admin, wajib sesi login dan token CSRF untuk aksi ubah data:

- POST /api/admin/login dan /api/admin/logout
- GET /api/admin/orders
- POST /api/admin/orders/:id/verify, body checklist tiga cocok
- POST /api/admin/orders/:id/deliver, FIFO terverifikasi tertua dulu
- POST /api/admin/orders/:id/cancel
- POST /api/admin/orders/:id/refund, /refunded, dan /refund-cancel
- POST /api/admin/orders/:id/proof-reviewed dan /proof-reject
- GET /api/admin/proof/:id, bukti privat khusus admin
- POST /api/admin/settings, angka demo yang bisa diubah
- POST /api/admin/items/:id, ubah item demo
- POST /api/admin/staging/reset, khusus staging
- POST /api/admin/staging/time, jalan pintas waktu khusus staging

## Aturan yang terkunci

- 8A hero langsung jualan, katalog per map, cart multi-item.
- 1A gacha hadiah voucher saja, tier 80, 15, 5 ditentukan server.
- 2A voucher satu per pesanan, tidak stack, terkunci saat checkout.
- 3A batas bayar 30 menit dengan reservasi stok. Lewat batas pesanan
  kedaluwarsa, stok dan nominal unik lepas, bukti telat tidak lunas.
- 4A verifikasi QRIS checklist tiga cocok: nominal unik, transaksi masuk
  asli, username. Upload bukti hanya menunggu verifikasi, bukan lunas.
- 5A antre kirim manual FIFO dari pesanan terverifikasi tertua, server
  menolak lompat antre.
- 6A batal dan refund bertahap, ditulis terbuka sebelum bayar, riwayat
  transisi tercatat, transisi tidak sah ditolak server.
- 7C klaim gacha hybrid username Roblox plus device, tanpa login
  pembeli. Username sama device beda ditolak, username beda device sama
  ditolak, variasi huruf dan spasi tidak memberi klaim ekstra.
- QRIS manual demo nominal unik maksimal tambah Rp50, unik antar pesanan
  pending, ada tombol salin dan sisa waktu.
- Tracking memakai token acak yang disimpan sebagai hash di server.
- Sesi admin tersimpan di server dan benar-benar putus saat logout.
- Reset data demo dan jalan pintas waktu hanya sesudah login admin.

## Scope audit untuk Bug Finder

Staging resmi untuk audit adalah build lokal ini, sesudah ecii
menyerahkan alamat staging yang tuan setujui. Bahan audit: 36 tes
rencana Bug Finder, fokus Bab warna H5 sampai H8, plus tes otomatis di
tests/ sebagai bukti awal, bukan pengganti audit.

Syarat staging audit aman tetap berlaku: data demo terlabeli, QRIS contoh
tidak bisa dibayar, tidak ada pesanan atau bukti asli, tidak ada
kredensial asli, ada reset data demo dan jalan pintas waktu, ada item
stok habis, voucher demo HEMATDEMO, dan pesanan bisa dibuat di tiap
status lewat alur toko dan admin.

Yang belum teruji: HP asli tuan termasuk portrait sekitar 980px, teks
membesar, keyboard, dan file picker, deploy Cloudflare sungguhan,
avatar Roblox asli, aset item asli, dan data asli tuan.

## Catatan fix audit 36 tes

- Username Roblox divalidasi formatnya di server dan semua render
  toko serta admin di-escape, jadi markup username tidak jalan.
- Baris cart item yang sama digabung sebelum cek stok.
- Pesanan menunggu verifikasi punya batas verificationMinutes demo
  1440 menit, lewat itu stok, voucher, dan nominal unik dilepas dan
  bukti tidak otomatis lunas.
- Bukti terkunci sesudah admin membukanya, verifikasi terikat hash
  dan versi bukti, file bukti disajikan dengan nosniff dan CSP sandbox.
- Checkout memakai idempotency key, retry tidak membuat order dobel.
- Batas jujur gacha 7C: tanpa login pembeli, orang yang mengganti
  cookie device dan memakai username alt masih bisa klaim lagi.
  Format username, batas per username, batas per device, dan rate
  limit menaikkan biaya farming, tapi ini bukan anti-farming penuh.
  Kepemilikan username Roblox tidak dibuktikan di staging demo ini.
- Katalog publik tidak menampilkan item nonaktif atau stok persis.
- Flash sale server-side tersedia lewat pengaturan admin, harga sale
  hanya berlaku di antara waktu mulai dan selesai yang diatur.

## Catatan fix audit ulang ronde 2

- Batas verifikasi dikunci sejak upload bukti pertama. Upload ulang,
  termasuk sesudah bukti ditolak admin, tidak memperpanjang batas total
  itu. Reviewed hanya dari tombol eksplisit admin, membuka file bukti
  tidak lagi mengunci bukti. Admin bisa menolak bukti dan pembeli bisa
  upload ulang dalam batas total yang sama.
- Checkout API wajib idempotency key. Record-nya hanya menyimpan hash
  payload, kedaluwarsa 24 jam, dan replay dengan isi pesanan berbeda
  ditolak. Token tracking selalu acak independen dan hanya hash-nya
  yang disimpan. Sejak ronde 4 token hanya diterbitkan sekali dan
  replay hanya mengembalikan status pesanan tanpa kredensial baru.
- Gacha dibatasi juga per jaringan, maksimal 1 klaim per jaringan per
  hari demo, selain batas username dan device. Batas jujurnya tetap:
  tanpa login pembeli, jaringan dan device baru plus username alt masih
  bisa klaim. Ini bukan anti-farming penuh dan kepemilikan username
  Roblox tidak dibuktikan.
- Body JSON dan bukti dibaca streaming dengan batas ukuran dan timeout
  di semua jalur, termasuk server lokal. Identitas rate limit hanya
  dipercaya bila runtime membuktikan request lewat Cloudflare, header
  cf-connecting-ip kiriman langsung tidak dipercaya dan embernya per
  subnet. Sejak ronde 4 ember dipisah per aksi dan aksi pembeli
  memakai sidik user-agent pendek untuk keadilan ember bersama.
- Cookie admin SameSite Strict dan Secure di https serta host bukan
  lokal, login dan aksi admin wajib token CSRF, sesi tidak menyimpan
  password. Sejak ronde 4 rotasi password otomatis menggugurkan sesi
  lama lewat versi sesi turunan PBKDF2.
- Daftar pesanan admin tersaring tanpa hash sensitif, semua JSON API
  no-store, dan token tracking dikirim lewat body atau header, bukan
  query alamat.
- Mengganti kode voucher demo mencabut kode lama, kode yang dipilih
  kembali hidup lagi selama belum pernah dipakai. Mengganti nilai atau
  minimum menyegarkan kode yang sama hanya bila belum pernah dipakai,
  voucher used tidak pernah segar lagi. Tier hadiah gacha, kode
  voucher, jam operasional, dan flash sale bisa diedit dari admin.
  Semua kegagalan voucher memakai satu pesan generik supaya respons
  tidak jadi oracle status kode.
- Total nominal yang sama dikarantina 24 jam sesudah pesanan berakhir,
  supaya transfer lama tidak tertukar pesanan baru.
- Tulis kritis berjalan dalam satu transaksi, rollback penuh bila gagal
  di tengah. Endpoint staging menolak jalan bila environment bukan
  staging-demo eksplisit atau data tidak ditanam di environment itu,
  label demo di order tidak dipercaya. Geser waktu divalidasi bilangan
  bulat 0 sampai 31 hari per panggilan.
- Transisi tolak bukti dan batalkan pengajuan refund tersedia bertahap
  sesuai aturan 6A, riwayatnya tercatat.

## Catatan fix audit ulang ronde 3

- Settings dari seed fresh dan seed lama yang belum punya jam
  operasional sama-sama bisa diubah, patch tier, flash sale, kode
  voucher, dan jam operasional terbukti dari data fresh di tes.
- Token tracking acak independen entropi tinggi, hanya hash disimpan.
  Sejak ronde 4 replay idempotency tidak menerbitkan token baru dan
  tidak mencabut token sah, kunci yang sama sesudah TTL tidak menimpa
  tracking pesanan lama.
- Guard staging berdasarkan environment eksplisit dan penanda asal
  seed dari server, bukan label demo di settings atau order.
- Gacha dibatasi 1 klaim per subnet jaringan per hari demo selain
  username dan device. Batas jujurnya tetap: rotasi jaringan, cookie
  device baru, dan username alt masih bisa klaim tanpa login pembeli.
  Ini bukan anti-farming penuh dan kepemilikan username Roblox tidak
  dibuktikan.
- Bukti bayar diurai dari buffer berbatas tanpa duplikasi multipart,
  hash bukti dihitung dari byte langsung, dimensi gambar dicek sebelum
  decode supaya header bom dekompresi ditolak, body terkompresi dan
  body yang terlalu lama dikirim ditolak.
- Kontras teks ok dan err admin serta toko minimal 4,5 banding 1 di
  mode terang dan gelap, dihitung di tes. Aksi admin hanya tampil
  untuk status yang sah, hero katalog kosong tidak mati, hitungan
  cart basi konsisten, timer memakai jam server, dan mode gelap
  mengikuti preferensi perangkat tanpa mengubah bab warna.

## Catatan fix audit ulang ronde 4

- Patch settings parsial dari seed fresh terbukti terpisah untuk tier,
  nilai voucher, kode voucher, verificationMinutes, minimum belanja,
  dan flash sale. Jam operasional punya nilai bawaan nyata di seed,
  kunci patch bernilai kosong tidak menghapus nilai bawaan.
- Token tracking hanya diterbitkan sekali pada checkout pertama.
  Replay idempotency mengembalikan status pesanan yang sama tanpa
  kredensial baru dan tanpa mencabut token pembeli sah, jadi kunci dan
  isi pesanan yang diketahui orang lain tidak bisa dipakai mengambil
  alih tracking.
- Guard staging memeriksa isi data saat ini, bukan hanya asal seed.
  Pesanan harus lahir di staging-demo dan bukti, voucher, serta klaim
  gacha harus demo. Reset butuh konfirmasi destruktif eksplisit dari
  halaman admin dan API. ENVIRONMENT dan STAGING_DEMO tidak punya
  nilai bawaan di wrangler.toml, keduanya diatur eksplisit hanya untuk
  deploy staging demo.
- Gacha dibatasi 1 klaim per subnet jaringan per hari demo selain
  username dan device, cookie device ditandatangani server, dan rate
  limit gacha diperketat. Batas jujurnya tetap: rotasi jaringan,
  menghapus cookie untuk device baru, dan username alt masih bisa
  klaim tanpa login pembeli. Ini bukan anti-farming penuh dan
  kepemilikan username Roblox tidak dibuktikan.
- Ember rate limit dipisah per aksi. Aksi pembeli memakai subnet plus
  sidik user-agent pendek supaya pengguna sah yang berbagi subnet atau
  ember luar Cloudflare tidak langsung saling menghabiskan kuota,
  login admin tetap ember subnet murni. Sidik user-agent bisa
  dipalsukan, ini keadilan ember bukan bukti identitas. Perilaku
  request.cf yang diteruskan ke Durable Object belum terbukti di
  runtime Cloudflare sungguhan karena belum deploy.
- Versi sesi admin diturunkan dari password aktif dengan PBKDF2 dan
  di-cache di memori Durable Object, jadi rotasi password otomatis
  menggugurkan sesi lama tanpa version bump manual.
  ADMIN_PASSWORD_VERSION eksplisit tetap bisa memaksa semua sesi gugur.
- Parser multipart hanya menerima delimiter di awal baris yang diikuti
  CRLF atau penutup, nama bagian persis, tanpa bagian ganda atau
  asing, dan isi file tetap view dari buffer berbatas. Bukti yang
  tergantikan dan bukti yatim dibersihkan. Struktur PNG diurai per
  chunk dengan CRC, JPEG per marker sampai scan, WebP per chunk RIFF.
  Decode piksel penuh tidak tersedia di runtime Worker ini, jadi bukti
  tetap disajikan ke admin dengan nosniff dan CSP sandbox.
- Halaman toko dan admin: saveCart aman bila penyimpanan perangkat
  penuh atau ditolak, aksi admin terkunci selama permintaan berjalan,
  waktu flash sale dibaca dan ditampilkan dalam zona waktu perangkat
  admin, pratinjau voucher hanya ringkasan sisi pembeli tanpa membuka
  status kode ke oracle, target sentuh minimal 44px, kata panjang
  tidak meluber, file picker memvalidasi tipe dan ukuran sebelum
  kirim, dan label status admin bahasa manusia sentence case.
