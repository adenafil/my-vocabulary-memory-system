# Personal vocabulary memory system

Dokumen ini mendefinisikan kebutuhan produk untuk aplikasi pribadi yang
menyimpan screenshot berisi bahasa Inggris, membantu proses kurasi manual, dan
merekam perkembangan pemahaman terhadap kata atau frasa dari waktu ke waktu.
Dokumen ini berfokus pada pengalaman produk dan mencatat arah teknologi yang
telah disepakati. Detail model data, kontrak API, deployment, dan implementasi
akan ditentukan dalam spesifikasi teknis terpisah.

## Ringkasan produk

Personal vocabulary memory system adalah arsip pribadi untuk menyimpan bukti
nyata ketika pengguna menemukan kata atau frasa bahasa Inggris. Bukti tersebut
dapat berupa screenshot subtitle film, serial televisi, artikel, percakapan,
video, media sosial, atau sumber lainnya.

Pengguna dapat mengunggah banyak screenshot dengan cepat tanpa harus langsung
mengisi informasi tambahan. Screenshot masuk ke inbox dan dapat dikurasi satu
per satu di lain waktu. Selama kurasi, pengguna mencari arti menggunakan sumber
pilihannya sendiri, memahami konteks, menandai kata atau frasa yang relevan,
dan mencatat pemahamannya.

Produk kemudian menghubungkan kemunculan kata yang sama di berbagai screenshot
dan menampilkan riwayat personal pengguna, termasuk kapan kata tersebut pertama
kali ditemukan, seberapa sering kata itu muncul, dalam konteks apa saja kata
tersebut digunakan, dan bagaimana tingkat pengenalannya berubah.

Produk ini bukan kamus dan bukan sistem pembelajaran yang mengkurasi materi
secara otomatis. OCR latar belakang yang terbatas hanya menyalin teks subtitle
yang terlihat ke Context; arti, terjemahan, tag, term, dan recognition tetap
ditentukan pengguna. Nilai utamanya terletak pada arsip konteks personal,
kurasi sadar oleh pengguna, dan statistik perjalanan belajar.

## Latar belakang

Saat menonton film, serial televisi, video, atau membaca artikel, pengguna
sering menemukan kata dan frasa bahasa Inggris yang belum dipahami. Pengguna
biasanya mengambil screenshot, mengumpulkannya, lalu mengirimkannya ke WhatsApp
sebagai tempat penyimpanan sementara.

Workflow tersebut menimbulkan beberapa masalah:

- Screenshot lama mudah tenggelam atau hilang.
- Pengguna sulit melanjutkan proses kurasi yang tertunda.
- Kata yang sama dapat ditemukan berulang kali tanpa diketahui.
- Konteks penggunaan lama sulit dicari kembali.
- Tidak ada catatan mengenai apakah sebuah kata masih asing, mulai familier,
  atau sudah dipahami.
- Tidak ada statistik yang menunjukkan perkembangan pemahaman pengguna.

Pengguna membutuhkan sistem yang mempertahankan kebiasaan alaminya: mengambil
banyak screenshot sekarang, lalu memprosesnya secara manual ketika memiliki
waktu dan energi.

## Visi produk

Produk menjadi memori eksternal yang mencatat perjalanan pengguna ketika
bertemu dengan bahasa Inggris dalam kehidupan nyata.

Visi ini dapat diringkas sebagai:

> **Simpan sekarang, pahami nanti, dan ingat melalui konteks.**

Produk tidak menggantikan proses berpikir pengguna. Produk menyediakan tempat
yang aman dan terstruktur agar pengguna dapat melakukan proses tersebut tanpa
kehilangan bahan, konteks, atau riwayat belajar.

## Sasaran produk

Produk harus membantu pengguna membangun arsip vocabulary personal tanpa
menambah beban ketika sedang menonton atau membaca.

Sasaran utamanya adalah:

- Mempercepat penyimpanan satu atau banyak screenshot.
- Menyediakan inbox untuk screenshot yang belum dikurasi.
- Mendukung kurasi manual secara bertahap tanpa field wajib yang berlebihan.
- Menghubungkan satu kata atau frasa dengan banyak konteks nyata.
- Menyimpan perubahan tingkat pengenalan pengguna dari waktu ke waktu.
- Menampilkan statistik yang membantu pengguna memahami perkembangannya.
- Memastikan screenshot tetap privat dan dapat ditemukan kembali.
- Menjadikan data kosong sebagai kondisi normal selama proses kurasi.

## Non-sasaran

Produk sengaja tidak mencoba menyelesaikan semua kebutuhan pembelajaran bahasa.
Batasan ini menjaga pengalaman tetap sederhana dan sesuai dengan kebiasaan
pengguna.

Hal-hal berikut tidak termasuk dalam cakupan awal:

- Menjalankan OCR latar belakang pada capture teks atau bahasa
  selain Inggris.
- Menggunakan hasil OCR untuk menebak arti, menerjemahkan, mengekstrak term,
  atau memberi tag secara otomatis.
- Mengirim screenshot ke AI untuk diproses di latar belakang.
- Menghasilkan arti, terjemahan, atau tag secara otomatis di luar pengisian
  Context dari teks yang terlihat.
- Menggantikan Google, AI assistant, atau kamus sebagai sumber definisi.
- Menjadi kamus bahasa Inggris yang lengkap.
- Menjadi platform pembelajaran untuk banyak pengguna.
- Menyediakan fitur sosial, berbagi koleksi, atau katalog screenshot publik.
- Menyediakan sistem spaced repetition yang kompleks.
- Menilai benar atau salahnya definisi yang ditulis pengguna.
- Menentukan detail model data, kontrak API, atau prosedur deployment dalam PRD
  ini.

## Pengguna sasaran

Versi awal dibuat untuk satu pengguna, yaitu pemilik aplikasi. Seluruh keputusan
produk mengutamakan kebutuhan personal dan tidak perlu mengakomodasi organisasi,
kelas, komunitas, atau pengguna publik.

Karakteristik pengguna adalah:

- Sering menemukan bahasa Inggris melalui media dan bacaan sehari-hari.
- Lebih suka menyimpan screenshot dengan cepat daripada mengisi form panjang.
- Sering mengumpulkan banyak screenshot sebelum mengkurasinya.
- Ingin mencari arti menggunakan sumber yang dipilih sendiri.
- Menganggap proses mencari dan menulis arti sebagai bagian dari pembelajaran.
- Ingin melihat kembali konteks nyata, bukan hanya definisi kata.
- Ingin mengetahui perkembangan tanpa tekanan target belajar formal.

## Prinsip produk

Prinsip berikut menjadi panduan ketika menentukan fitur atau mengubah alur
produk.

### Capture harus cepat

Pengguna harus dapat mengunggah screenshot tanpa menghentikan aktivitas utama.
Upload tidak boleh mewajibkan judul sumber, teks, arti, terjemahan, atau tag.

### Kurasi dilakukan oleh pengguna

Pengguna menentukan sendiri term target, arti, catatan, dan recognition yang
ingin disimpan. Sistem hanya dapat menyalin teks subtitle yang terlihat ke
Context melalui OCR dengan batas keyakinan dan provenance yang jelas; sistem
tidak menebak arti, membuat terjemahan, atau memberi tag.

### Data kosong adalah data yang valid

Screenshot tanpa teks, arti, tag, atau sumber tetap merupakan record yang sah.
Pengguna dapat melengkapinya nanti atau membiarkannya kosong.

### Progress dapat disimpan kapan saja

Kurasi tidak harus selesai dalam satu sesi. Pengguna dapat mengisi sebagian
informasi, menyimpan draft, lalu melanjutkannya di lain waktu.

### Konteks lebih penting daripada definisi tunggal

Produk mempertahankan screenshot dan situasi ketika sebuah kata ditemukan.
Definisi membantu pemahaman, tetapi konteks personal adalah nilai pembeda
utamanya.

### Riwayat lebih penting daripada status final

Ingatan berubah. Produk menyimpan perjalanan dari tidak tahu, mulai familier,
ragu, hingga tahu, bukan hanya satu nilai `remembered` yang terus ditimpa.

### Statistik harus informatif, bukan menghakimi

Inbox yang banyak atau kata yang terlupakan bukan kegagalan. Statistik membantu
pengguna memahami kebiasaan dan perkembangan tanpa menciptakan tekanan.

### Konten bersifat privat

Screenshot dan catatan hanya dapat diakses oleh pemilik aplikasi. Produk tidak
menyediakan akses publik atau fitur berbagi pada cakupan awal.

## Istilah domain

Istilah berikut memastikan setiap bagian produk menggunakan bahasa yang sama.

### Capture

Capture adalah bahan mentah yang disimpan pengguna. Capture dapat berupa
screenshot, potongan teks, atau frame video, dan dapat disimpan tanpa metadata
tambahan.

### Session

Session adalah pengelompokan opsional untuk capture yang berasal dari satu
kegiatan atau sumber, misalnya satu episode, chapter, artikel, game, atau
percakapan. Session berbeda dari authentication session dan tidak menggantikan
Inbox. Metadata sumber pada Session bersifat opsional dan dapat diwarisi oleh
capture di dalamnya. Session dapat di-pin agar tetap berada di atas daftar
tanpa mengubah `updated_at`-nya, dan daftar Session dapat dicari berdasarkan
nama atau metadata sumber.

### Inbox

Inbox adalah kumpulan capture yang belum selesai dikurasi. Inbox merupakan
ruang kerja, bukan daftar kesalahan atau tugas yang terlambat.

### Term

Term adalah bentuk kanonis dari kata atau frasa yang ingin diingat. Sebagai
contoh, teks `shelled out` pada screenshot dapat dihubungkan ke term
`shell out`.

### Encounter

Encounter adalah satu peristiwa ketika pengguna menemukan term dalam konteks
tertentu. Satu term dapat memiliki banyak encounter, dan satu capture dapat
memuat lebih dari satu term.

### Context

Context adalah kalimat, potongan percakapan, gambar, sumber, atau catatan yang
menjelaskan penggunaan term pada encounter tertentu. Context dapat ditulis
pengguna atau diisi dari OCR subtitle; provenance mencatat asalnya. Saran OCR
yang belum diterima disimpan terpisah dan bukan bagian dari Context.

### Recognition

Recognition mencatat seberapa jauh pengguna memahami term ketika menjumpainya,
sebelum mencari arti atau membaca catatan lama.

### Curation

Curation adalah proses manual ketika pengguna meninjau capture, mencari arti
dengan alat pilihannya, menentukan term, dan menambahkan informasi yang dianggap
berguna.

## Status capture

Status capture menunjukkan posisi item dalam workflow tanpa memaksa semua item
mencapai tahap akhir.

- **Inbox:** Capture sudah tersimpan dan belum mulai dikurasi.
- **In progress:** Sebagian informasi sudah diisi, tetapi kurasi belum dianggap
  selesai.
- **Curated:** Pengguna menganggap informasi penting sudah cukup lengkap.
- **Archived:** Capture tidak perlu diproses lebih lanjut, tetapi tetap disimpan.

Pengguna harus dapat mengubah status secara manual. Sistem tidak boleh menandai
capture sebagai curated hanya karena field tertentu telah diisi.

## Tingkat recognition

Recognition merepresentasikan pengalaman pengguna ketika menemukan term dalam
konteks nyata. Nilainya melekat pada encounter, bukan menjadi status permanen
term.

Tingkat recognition yang digunakan adalah:

- **Unknown:** Pengguna tidak mengetahui arti term.
- **Familiar:** Pengguna merasa pernah melihat term, tetapi tidak ingat artinya.
- **Uncertain:** Pengguna memiliki perkiraan arti, tetapi belum yakin.
- **Known:** Pengguna langsung memahami term dalam konteks tersebut.

Nilai kosong memiliki arti yang berbeda dari **Unknown**. Nilai kosong berarti
pengguna belum menilai recognition, sedangkan **Unknown** berarti pengguna sudah
menilai dan memang belum mengetahui term tersebut.

## Alur utama pengguna

Pengalaman utama terdiri dari capture cepat, kurasi manual, dan peninjauan
riwayat term.

### Mengunggah capture

Pengguna menyimpan bahan tanpa harus langsung mempelajarinya.

1. Pengguna memilih satu atau banyak screenshot.
2. Produk mengunggah dan menyimpan seluruh screenshot.
3. Produk menambahkan setiap screenshot ke inbox.
4. Produk mengonfirmasi jumlah capture yang berhasil disimpan.
5. Pengguna dapat meninggalkan aplikasi tanpa mengisi informasi lain.

### Menyimpan teks

Pengguna dapat menyimpan bahan bacaan tanpa screenshot.

1. Pengguna membuka Add text dan menempelkan satu potongan teks atau satu
   halaman utuh.
2. Pada mode Split into cards, produk memecah halaman menjadi beberapa kartu
   berdasarkan kalimat atau paragraf.
3. Pengguna dapat mengedit, menggabungkan, atau mengecualikan setiap kartu
   sebelum menyimpan.
4. Produk menyimpan kartu yang dipilih sebagai capture teks terpisah dalam satu
   urutan baca, dengan metadata sumber dan Session yang sama bila diisi.

### Mengkurasi capture

Pengguna memproses inbox sesuai waktu dan energi yang tersedia.

1. Pengguna membuka salah satu capture dari inbox.
2. Pengguna melihat screenshot dalam ukuran yang mudah dibaca.
3. Pengguna mencari arti secara mandiri melalui Google, AI assistant, kamus,
   atau sumber lain di luar workflow otomatis produk.
4. Pengguna menambahkan satu atau beberapa term.
5. Pengguna dapat menambahkan bentuk aktual, arti dalam konteks, teks konteks,
   terjemahan, sumber, dan catatan pribadi.
6. Pengguna memilih tingkat recognition jika ingin mencatatnya.
7. Pengguna menyimpan draft atau menandai capture sebagai curated.
8. Produk menawarkan perpindahan cepat ke capture berikutnya.

### Menambahkan encounter baru untuk term lama

Produk mempertahankan identitas term ketika pengguna menemukannya kembali.

1. Pengguna membuka capture baru.
2. Pengguna mulai mengetik term yang ditemukan.
3. Produk menampilkan term yang sudah ada sebagai pilihan.
4. Pengguna memilih term yang sesuai atau membuat term baru.
5. Produk menyimpan capture sebagai encounter baru untuk term tersebut.
6. Riwayat term menampilkan konteks baru tanpa menghapus konteks lama.

### Meninjau perjalanan sebuah term

Pengguna dapat menjawab pertanyaan, “Di mana saya pernah melihat ini?”

1. Pengguna mencari atau memilih sebuah term.
2. Produk menampilkan arti atau catatan yang pernah disimpan.
3. Produk menampilkan seluruh encounter secara kronologis.
4. Produk menampilkan screenshot dan konteks untuk setiap encounter.
5. Produk menampilkan perubahan recognition dari waktu ke waktu.
6. Produk menampilkan ringkasan statistik term tersebut.

## Kebutuhan fungsional

Kebutuhan berikut mendefinisikan kemampuan minimum produk dari sudut pandang
pengguna.

### Capture dan media

Produk harus mendukung penyimpanan screenshot dan teks sebagai bahan mentah.

- Pengguna dapat menyimpan potongan teks tanpa screenshot.
- Pengguna dapat menempelkan satu halaman lalu memecahnya menjadi beberapa
  capture teks berdasarkan kalimat atau paragraf.
- Sebelum menyimpan hasil pemecahan, pengguna dapat mengedit, menggabungkan,
  atau mengecualikan setiap kartu.
- Capture hasil pemecahan disimpan dalam satu urutan baca dengan metadata
  sumber dan Session yang sama bila diisi.
- Satu pemecahan dibatasi hingga 50.000 karakter, 200 kartu, dan 10.000
  karakter per kartu.
- Pengguna dapat mengunggah satu screenshot.
- Pengguna dapat mengunggah banyak screenshot dalam satu tindakan.
- Upload tidak mewajibkan metadata selain file.
- Produk menampilkan status berhasil atau gagal untuk setiap file.
- Produk mempertahankan urutan capture yang diunggah jika memungkinkan.
- Produk menampilkan versi gambar yang tetap membuat teks mudah dibaca.
- Produk menyimpan media secara privat.
- Pengguna dapat menghapus capture secara permanen melalui tindakan yang jelas.
- Produk meminta konfirmasi sebelum penghapusan permanen.

### Inbox

Inbox harus membantu pengguna melanjutkan kurasi tanpa kehilangan posisi.

- Produk menampilkan seluruh capture yang belum selesai dikurasi.
- Pengguna dapat membuka capture langsung dari inbox.
- Produk menampilkan jumlah item berdasarkan status.
- Pengguna dapat berpindah ke capture sebelumnya atau berikutnya.
- Produk menyimpan posisi terakhir dalam sesi kurasi jika memungkinkan.
- Pengguna dapat melewati capture tanpa mengubahnya.
- Pengguna dapat mengarsipkan capture yang tidak ingin dikurasi.
- Pengguna dapat memfilter capture berdasarkan status.

### Kurasi manual

Form kurasi harus fleksibel agar pengguna dapat menyimpan sedikit atau banyak
informasi.

- Seluruh field kurasi bersifat opsional.
- Pengguna dapat menyimpan perubahan parsial sebagai draft.
- Pengguna dapat menambahkan teks konteks secara manual.
- Untuk capture gambar, pengguna dapat memilih area subtitle pada screenshot dan
  menjalankan pembacaan teks manual; hasilnya selalu tampil sebagai pratinjau
  yang dapat diedit dan tidak diterapkan tanpa konfirmasi.
- Pengguna dapat menambahkan terjemahan secara manual.
- Pengguna dapat menambahkan catatan personal.
- Pengguna dapat menambahkan informasi sumber jika mengetahuinya.
- Pengguna dapat menambahkan lebih dari satu term pada satu capture.
- Pengguna dapat mengubah atau menghapus term dari capture.
- Pengguna dapat menentukan sendiri kapan capture dianggap selesai.
- Produk tidak mengirim capture ke AI secara otomatis.
- Produk tidak mengisi arti, terjemahan, tag, term, atau recognition secara
  otomatis.

### OCR latar belakang untuk Context

OCR latar belakang membantu mengisi Context pada capture gambar yang masih
kosong. OCR ini adalah alat transkripsi, bukan alat pemahaman: hasilnya hanya
teks yang terlihat pada subtitle.

- Hanya capture gambar dengan Context kosong yang diproses. Capture teks dan
  capture yang sudah memiliki Context tidak pernah dipilih.
- Sumber pembacaan adalah gambar display yang tersimpan.
- Pass latar belakang menggunakan bahasa Inggris.
- Pembacaan memakai band tersempit yang menghasilkan teks layak: area subtitle
  bawah yang sama dengan pembaca manual, lalu area subtitle yang lebih tinggi,
  area bawah yang lebih lebar, dan gambar penuh sebagai upaya terakhir. Band
  yang lebih lebar hanya cadangan saat band sempit tidak punya kata yang layak;
  band lebar tidak boleh menggantikan bacaan sempit yang sudah terbaca hanya
  karena skornya lebih tinggi, sebab area yang lebih tinggi lebih mudah
  menangkap elemen terang dari adegan.
- Token lemah yang jelas bukan kata (tanpa huruf, atau satu–dua huruf yang
  bukan kata pendek umum) dibuang sebagai noise specular atau letterbox,
  penanda dialog di awal baris (`- `, `– `, `— `) dihapus, dan huruf I kapital
  yang terbaca sebagai pipa atau kurung (`| was`, `[t's`, `[ don't`) diperbaiki
  tanpa mengubah sound cue dalam kurung, dan pipa liar di akhir baris dibuang.
  Jumlah fragmen berhuruf yang dibuang dilaporkan sebagai `noiseWords`.
- Hasil hanya mengisi Context secara otomatis jika rata-rata confidence minimal
  60, tidak ada weak word, `noiseWords` nol, panjang 1–4 baris, maksimal 300
  karakter, mengandung huruf, dan bukan hanya efek suara seperti
  `[MUSIC PLAYING]`.
- Hasil yang tidak memenuhi ambang tersebut disimpan sebagai saran OCR dan
  ditampilkan di halaman capture; Context tetap kosong sampai pengguna memilih
  **Use suggestion** atau menulis sendiri.
- Context yang sudah ditulis pengguna tidak pernah ditimpa, termasuk jika
  pengguna mengisinya saat OCR sedang berjalan.
- Setiap Context menyimpan provenance: `manual` untuk tulisan pengguna dan
  `ocr` untuk isi otomatis. Mengubah teks OCR menjadikan provenance `manual`;
  membiarkannya tidak berubah tetap `ocr`; menghapus Context menandai OCR
  sebagai `dismissed`.
- Status OCR per capture membedakan `pending`, `applied`, `suggested`, `empty`,
  `failed`, `skipped`, `dismissed`, dan `not_applicable`. Mengisi Context secara
  manual saat OCR masih `pending` menandai OCR sebagai `skipped`. `failed` dan
  `empty` tidak dicoba ulang otomatis; operator dapat memintanya ulang secara
  eksplisit. Saran OCR juga hanya dibaca ulang lewat permintaan operator
  eksplisit, yang boleh mengganti `ocr_text` dan mengisi Context bila pembacaan
  baru lolos semua ambang, tetapi tidak pernah menimpa Context yang sudah ada.
- OCR latar belakang berjalan sebagai batch terjadwal di VPS, bukan di jalur
  upload atau permintaan kurasi. Batch dibatasi jumlah item, waktu jalan, dan
  satu proses OCR pada satu waktu agar tidak mengganggu API.
- OCR tidak mengisi arti, terjemahan, tag, term, atau recognition, dan tidak
  mengirim gambar ke layanan AI atau layanan OCR pihak ketiga.
- Hasil otomatis harus dapat diidentifikasi dan dibatalkan tanpa menyentuh
  Context yang ditulis manual.

### Term dan encounter

Produk harus menghubungkan penggunaan kata atau frasa yang sama tanpa
menghilangkan bentuk aktual pada masing-masing context.

- Pengguna dapat membuat term berupa satu kata atau frasa.
- Pengguna dapat menyimpan bentuk kanonis term.
- Pengguna dapat menyimpan bentuk yang muncul pada capture.
- Produk menyarankan term yang sudah ada ketika pengguna mengetik.
- Pengguna dapat menghubungkan encounter baru ke term yang sudah ada.
- Satu term dapat terhubung ke banyak capture.
- Satu capture dapat terhubung ke banyak term.
- Setiap hubungan term dan capture dapat memiliki arti dalam konteks sendiri.
- Setiap encounter dapat memiliki recognition sendiri.
- Perubahan pada encounter tidak boleh menghapus encounter sebelumnya.

### Pencarian dan penemuan kembali

Pencarian harus membantu pengguna menemukan pengalaman lama, bukan hanya daftar
kata.

- Pengguna dapat mencari term berdasarkan bentuk kanonis.
- Pengguna dapat mencari berdasarkan bentuk yang pernah muncul.
- Pengguna dapat mencari potongan teks konteks yang telah ditulis.
- Hasil pencarian menampilkan capture dan ringkasan konteks terkait.
- Pengguna dapat membuka halaman detail term dari hasil pencarian.
- Pengguna dapat mengurutkan encounter dari yang terbaru atau terlama.

### Timeline term

Halaman term menjadi pusat pengalaman “where have I seen this before?”

- Produk menampilkan semua encounter untuk sebuah term.
- Produk menampilkan screenshot pada setiap encounter.
- Produk menampilkan konteks, arti, sumber, dan catatan yang tersedia.
- Produk menampilkan tanggal pertama dan terakhir term ditemukan.
- Produk menampilkan jumlah total encounter.
- Produk menampilkan urutan perubahan recognition.
- Produk tetap menampilkan encounter meskipun sebagian datanya kosong.

### Statistik

Statistik harus berasal dari aktivitas nyata pengguna dan dapat dipahami tanpa
pengetahuan teknis.

- Produk menampilkan jumlah seluruh capture.
- Produk menampilkan jumlah capture berdasarkan status.
- Produk menampilkan jumlah term unik.
- Produk menampilkan jumlah seluruh encounter.
- Produk menampilkan jumlah term yang ditemukan dua, tiga, atau lebih kali.
- Produk menampilkan term yang paling sering ditemukan.
- Produk menampilkan term yang berubah dari **Unknown** menjadi **Known**.
- Produk menampilkan term yang sebelumnya **Known**, tetapi encounter terbaru
  bernilai **Familiar**, **Uncertain**, atau **Unknown**.
- Produk menampilkan first seen dan last seen untuk setiap term.
- Produk menampilkan jumlah sumber berbeda jika data sumber tersedia.
- Statistik mengabaikan nilai recognition yang belum pernah dinilai.

## Informasi yang dapat dicatat

Informasi berikut dapat disimpan, tetapi tidak semuanya harus diisi pada setiap
capture atau encounter.

### Informasi capture

Capture menyimpan media dan status pengelolaannya.

- Gambar.
- Waktu upload.
- Status curation.
- Waktu capture jika diketahui.
- Catatan umum.

### Informasi sumber

Informasi sumber membantu pengguna mengingat asal konteks tanpa menjadi syarat
kurasi.

- Jenis sumber, seperti film, serial televisi, video, artikel, buku, percakapan,
  media sosial, atau lainnya.
- Judul sumber.
- Episode atau bagian.
- Posisi waktu dalam video.
- URL sumber.
- Detail bebas lainnya.

### Informasi encounter

Encounter menyimpan pemahaman pengguna terhadap penggunaan term tertentu.

- Term kanonis.
- Bentuk term yang tampil pada screenshot.
- Teks konteks.
- Arti dalam konteks.
- Terjemahan.
- Tingkat recognition.
- Catatan pribadi.
- Waktu encounter.

## Aturan data

Aturan berikut mencegah hilangnya konteks dan menjaga statistik tetap bermakna.

- Capture tetap valid meskipun belum memiliki term.
- Capture tetap valid meskipun seluruh data selain gambar masih kosong.
- Nilai kosong tidak berarti **Unknown** atau lupa.
- Term tidak memiliki satu status ingatan permanen.
- Recognition dicatat pada setiap encounter.
- Menemukan term yang sama membuat encounter baru, bukan menimpa encounter lama.
- Satu capture dapat memiliki nol, satu, atau banyak term.
- Satu term dapat memiliki nol, satu, atau banyak encounter.
- Bentuk aktual dan bentuk kanonis disimpan secara terpisah ketika keduanya
  berbeda.
- Data statistik dapat dihitung ulang dari capture, encounter, dan recognition.
- Penghapusan capture harus memperbarui statistik terkait.
- Penghapusan term tidak boleh dilakukan tanpa menjelaskan dampaknya terhadap
  encounter yang terhubung.

## Contoh pengalaman

Contoh berikut menunjukkan bagaimana sebuah frasa berkembang dari capture
mentah menjadi riwayat personal.

### Capture pertama

Pengguna mengunggah screenshot dengan subtitle:

> “...shelled out for the, uh, pay-per-view here.”

Capture langsung masuk inbox tanpa teks atau tag. Ketika melakukan kurasi,
pengguna mencari arti melalui AI atau Google, lalu menyimpan:

- Term: `shell out`.
- Bentuk aktual: `shelled out`.
- Arti dalam konteks: mengeluarkan uang atau membayar, biasanya dengan nuansa
  berat, enggan, atau karena harganya mahal.
- Recognition: **Unknown**.

### Capture berikutnya

Beberapa waktu kemudian, pengguna menemukan:

> “I had to shell out for a new laptop.”

Pengguna menghubungkannya ke term `shell out` yang sudah ada dan memilih
recognition **Familiar**. Produk sekarang menampilkan dua encounter tanpa
menggabungkan atau menghapus konteks keduanya.

### Setelah beberapa encounter

Setelah term ditemukan beberapa kali, halaman detail dapat menampilkan:

```text
SHELL OUT

Encountered: 5 times
First seen: September 19, 2026
Last seen: November 4, 2026

Recognition:
Unknown → Familiar → Uncertain → Known → Known
```

Pengguna dapat membuka setiap encounter untuk melihat screenshot dan memahami
mengapa term tersebut terasa familier.

## Pengalaman empty state

Empty state harus menjelaskan tindakan berikutnya tanpa membuat pengguna merasa
bahwa data kosong adalah kesalahan.

### Inbox kosong

Produk menjelaskan bahwa belum ada capture yang menunggu untuk dikurasi dan
menawarkan tindakan untuk mengunggah screenshot.

### Capture belum dikurasi

Produk menampilkan screenshot secara penuh dan menjelaskan bahwa seluruh
informasi tambahan bersifat opsional. Tindakan utama adalah mulai menambahkan
term atau berpindah ke capture lain.

### Term belum memiliki arti

Produk tetap menampilkan timeline term dan memberi ruang untuk menambahkan arti
nanti. Ketiadaan arti tidak menyembunyikan encounter.

### Belum ada statistik recognition

Produk menjelaskan bahwa statistik akan tersedia setelah pengguna menilai
recognition pada beberapa encounter. Sistem tidak menganggap encounter tanpa
penilaian sebagai **Unknown**.

## Privasi dan kepemilikan data

Karena capture dapat berasal dari tontonan, artikel, percakapan, atau bahan
personal lainnya, privasi merupakan kebutuhan inti produk.

- Seluruh media bersifat privat secara default.
- Akses media memerlukan autentikasi pemilik aplikasi.
- Produk tidak menyediakan URL publik permanen untuk media.
- Produk tidak menyediakan fitur berbagi dalam cakupan awal.
- Produk tidak menggunakan capture untuk pelatihan model atau pemrosesan AI.
- Produk tidak mengirim media ke layanan analisis pihak ketiga.
- OCR latar belakang berjalan lokal di VPS dengan Tesseract dan hanya membaca
  gambar display yang sudah tersimpan; tidak ada gambar yang dikirim ke layanan
  OCR eksternal.
- Pengguna dapat menghapus capture dan data terkait.
- Pengguna tetap bertanggung jawab atas bahan yang disimpan dan penggunaannya.

## Keandalan dan keberlanjutan data

Produk dibuat untuk mencegah hilangnya koleksi lama. Karena itu, kemampuan
menyimpan dan memulihkan data lebih penting daripada fitur otomatisasi.

- Capture yang dinyatakan berhasil diunggah harus tersedia setelah pengguna
  kembali ke aplikasi.
- Kegagalan pada satu file tidak boleh menggagalkan seluruh batch upload.
- Produk harus menghindari record yang menunjuk ke media yang tidak tersedia.
- Produk harus mempertahankan draft kurasi yang telah disimpan.
- Data media dan catatan harus dapat dicadangkan.
- Produk harus menyediakan jalur pemulihan data jika penyimpanan utama gagal.
- Pengguna harus dapat mengekspor data personal pada pengembangan berikutnya.

Karena PostgreSQL dikelola sendiri di VPS, backup di luar VPS utama merupakan
kebutuhan wajib. Backup yang hanya tersimpan pada server yang sama tidak cukup
untuk melindungi data dari kegagalan server atau disk.

- Backup database harus berjalan secara otomatis dan terjadwal.
- Backup harus disimpan secara privat di lokasi terpisah dari VPS utama.
- Beberapa versi backup lama harus dipertahankan untuk menghindari overwrite
  oleh backup yang rusak.
- Prosedur restore harus didokumentasikan dan diuji secara berkala.
- Penggunaan disk dan kegagalan backup harus dapat dipantau.
- Migration database harus dapat dijalankan secara terkontrol dan dilacak.

## Arah teknologi

Arah teknologi berikut telah dipilih untuk MVP. Keputusan ini menjaga sistem
tetap ringan, menyediakan kontrol atas data utama, dan tidak mengubah tujuan
produk yang berfokus pada manual curation.

| Layer | Pilihan | Peran |
| --- | --- | --- |
| Runtime dan bahasa | Bun dan TypeScript | Menjalankan API dan menjaga type safety. |
| API framework | Hono | Menyediakan HTTP API yang ringan. |
| Database | PostgreSQL di VPS | Menyimpan metadata, term, encounter, dan statistik. |
| Database access | Drizzle dan Bun SQL | Mengelola schema, migration, dan query PostgreSQL. |
| Media storage | Private S3-compatible object storage | Menyimpan screenshot dan turunannya. |
| Authentication | Server-side session | Mengamankan aplikasi single-user. |
| Frontend | Astro | Menyediakan application shell dan halaman produk. |
| Hosting aplikasi | VPS | Menjalankan API dan menyajikan frontend. |

### Topologi aplikasi

Frontend dan API direncanakan berjalan pada VPS yang sama agar aplikasi dapat
menggunakan satu origin. Pendekatan ini menyederhanakan cookie authentication,
menghindari kebutuhan CORS antara frontend dan API, dan mengurangi bagian
deployment yang perlu dikelola.

```text
Browser
   ↓ HTTPS
Reverse proxy on VPS
   ├── Astro frontend
   └── /api → Bun + Hono
                   ├── Drizzle + Bun SQL → PostgreSQL
                   └── Private S3-compatible object storage
```

Hono mendukung beberapa runtime, tetapi portabilitas runtime bukan sasaran MVP.
API akan dioptimalkan untuk Bun di VPS karena PostgreSQL juga dikelola pada
infrastruktur tersebut.

### PostgreSQL

PostgreSQL telah tersedia pada VPS dan dapat diakses untuk administrasi dari
komputer lokal. Detail host, port, dan perintah akses tetap berada dalam catatan
infrastruktur lokal dan tidak disalin ke PRD.

Konfigurasi database aplikasi harus memenuhi ketentuan berikut:

- API menggunakan database dan role khusus aplikasi.
- API tidak menggunakan role superuser `postgres` untuk operasi normal.
- Role aplikasi hanya mendapat hak yang dibutuhkan oleh schema aplikasi.
- Kredensial database tidak disimpan di source code atau committed file.
- Koneksi database dari internet dibatasi berdasarkan kebutuhan dan sumber
  akses.
- Jika memungkinkan, API terhubung ke PostgreSQL melalui jaringan lokal VPS.
- Koneksi administratif remote menggunakan kanal terenkripsi dan akses yang
  dibatasi.
- Backup database disimpan di luar VPS utama.

### Authentication

Produk menggunakan session yang disimpan di server, bukan Lucia atau custom
JWT. Lucia tidak digunakan karena package tersebut telah deprecated, sedangkan
JWT tidak memberikan keuntungan penting untuk aplikasi web single-user dengan
satu API.

Authentication MVP memiliki batasan berikut:

- Produk menyediakan satu akun tanpa public registration.
- Password disimpan sebagai password hash yang kuat.
- Login menghasilkan opaque random session token.
- Database hanya menyimpan hash dari session token.
- Browser menerima session melalui cookie `HttpOnly`, `Secure`, dan
  `SameSite`.
- Pengguna dapat logout dan mencabut session aktif.
- OAuth dan social login tidak termasuk dalam scope MVP.

### Frontend

Astro digunakan sebagai frontend dan application shell. Workflow yang sangat
interaktif, seperti batch upload, inbox, dan curation workspace, dapat memakai
interactive island yang terisolasi.

- Satu workflow kompleks menggunakan satu application island utama jika
  komponennya perlu berbagi state.
- Produk menghindari banyak island kecil yang saling bergantung.
- Static rendering bukan requirement untuk halaman privat.
- Frontend dapat dievaluasi ulang jika sebagian besar aplikasi berkembang
  menjadi satu client-side application besar.

### Media storage

Private S3-compatible object storage menyimpan screenshot secara privat. PostgreSQL hanya menyimpan
metadata dan object key, bukan binary image atau temporary access URL.

- Bucket media tidak memiliki public access.
- Produk menyimpan object key yang stabil di database.
- Produk membuat temporary access URL ketika media perlu ditampilkan.
- Temporary URL tidak disimpan sebagai data permanen.
- Image validation dan compression merupakan bagian dari upload. OCR latar
  belakang adalah pass terjadwal terpisah yang membaca gambar display yang
  tersimpan, bukan bagian dari upload atau AI processing.
- Inbox, timeline, dan review memakai gambar display yang sama.
- Original image dapat dihapus setelah turunan tervalidasi jika kebijakan
  penyimpanan memilih untuk tidak mempertahankannya.
- Backup database disimpan terpisah dari media operasional jika object storage yang sama juga dipakai
  sebagai lokasi backup.

### Pencarian

Pencarian awal menggunakan kemampuan PostgreSQL tanpa search service tambahan.
Implementasi dimulai dari kebutuhan term, bentuk aktual, context, translation,
dan personal note.

Full-text search dan index khusus hanya ditambahkan setelah volume data dan pola
pencarian menunjukkan kebutuhan nyata. Produk harus mempertimbangkan bahwa data
pencarian dapat berisi campuran bahasa Inggris dan Indonesia.

## Pengalaman yang tidak diinginkan

Produk harus menghindari pola yang bertentangan dengan kebiasaan pengguna dan
tujuan utama aplikasi.

- Memaksa pengguna mengisi form sebelum screenshot dapat disimpan.
- Menganggap capture tanpa teks sebagai data tidak lengkap yang invalid.
- Mengirim seluruh inbox ke AI tanpa tindakan eksplisit pengguna.
- Menghasilkan ratusan tag otomatis yang tidak pernah ditinjau pengguna.
- Mengisi Context dari OCR berkualitas rendah tanpa penanda, atau menimpa
  Context yang ditulis pengguna.
- Mengubah inbox menjadi daftar tugas yang menimbulkan rasa bersalah.
- Menghapus konteks lama ketika term yang sama ditemukan kembali.
- Menyamakan belum dinilai dengan tidak tahu.
- Membatasi satu capture hanya untuk satu term.
- Membuat term baru setiap kali bentuk katanya berubah.
- Menampilkan screenshot melalui URL publik permanen.

## Ruang lingkup MVP

MVP harus membuktikan bahwa produk lebih berguna daripada menyimpan screenshot
di WhatsApp. MVP tidak perlu mencakup seluruh ide lanjutan.

MVP mencakup:

- Upload satu atau banyak screenshot.
- Penyimpanan media secara privat.
- Inbox dengan status capture.
- Detail capture dengan gambar yang mudah dibaca.
- Penyimpanan draft kurasi.
- Penambahan satu atau beberapa term secara manual.
- Pemilihan term yang sudah pernah dibuat.
- Penyimpanan bentuk aktual dan arti dalam konteks.
- Penyimpanan recognition per encounter.
- Informasi sumber yang opsional.
- Halaman detail term dan timeline encounter.
- Pencarian term.
- Statistik dasar capture, term, encounter, dan recognition.
- Pembacaan teks subtitle manual dari crop screenshot, dengan pratinjau yang
  dapat diedit sebelum mengisi Context.
- Pengisian Context otomatis dari OCR latar belakang berbahasa Inggris untuk
  capture gambar dengan Context kosong, dibatasi ambang keyakinan, disimpan
  dengan provenance, dan menyisakan hasil lemah sebagai saran.
- Pengarsipan dan penghapusan capture.

MVP tidak mencakup:

- OCR latar belakang untuk capture teks atau bahasa selain Inggris.
- Automatic transcription.
- Automatic translation.
- Automatic term extraction.
- Automatic tagging.
- Background AI processing.
- Review scheduler atau spaced repetition kompleks.
- Fitur sosial atau berbagi publik.
- Multi-user workspace.
- Browser extension atau integrasi capture lintas platform.

## Kriteria keberhasilan MVP

MVP dianggap berhasil ketika pengguna dapat menggantikan workflow WhatsApp
untuk satu siklus nyata pengumpulan dan kurasi.

Skenario keberhasilannya adalah:

1. Pengguna mengunggah sekitar 40 screenshot dalam satu sesi.
2. Seluruh screenshot yang berhasil diunggah muncul di inbox.
3. Pengguna meninggalkan aplikasi tanpa melakukan kurasi.
4. Pengguna kembali dan melanjutkan dari inbox.
5. Pengguna mengkurasi screenshot satu per satu tanpa kehilangan progres.
6. Pengguna menambahkan `shelled out` sebagai bentuk aktual dari `shell out`.
7. Pengguna menemukan term yang sama pada screenshot berikutnya.
8. Produk menghubungkan screenshot baru ke term lama sebagai encounter baru.
9. Pengguna membuka `shell out` dan melihat seluruh konteks yang pernah disimpan.
10. Statistik menunjukkan jumlah encounter dan perubahan recognition dengan
    benar.
11. Seluruh media dan catatan tetap tersedia setelah pengguna kembali di lain
    waktu.

Indikator tambahan yang dapat digunakan setelah MVP dipakai adalah:

- Persentase upload yang berhasil.
- Jumlah capture yang berhasil dikurasi.
- Waktu yang dibutuhkan untuk menyimpan satu batch screenshot.
- Jumlah term yang ditemukan kembali dalam encounter berbeda.
- Frekuensi pengguna membuka timeline term lama.
- Persentase capture yang dapat ditemukan kembali melalui pencarian.

## Prioritas pengembangan produk

Pengembangan produk dilakukan secara bertahap agar nilai utama dapat divalidasi
sebelum menambahkan fitur yang lebih luas.

### Fase 1: Capture dan manual curation

Fase pertama membuktikan alur utama dari upload hingga term timeline.

- Batch upload.
- Private media.
- Inbox.
- Draft curation.
- Term dan encounter.
- Recognition.
- Term timeline.
- Pencarian dasar.

### Fase 2: Statistik personal

Fase kedua membantu pengguna memahami perkembangan dari data yang telah
dikumpulkan.

- Statistik exposure.
- Perubahan recognition.
- Term yang sering muncul.
- Term yang mulai dipahami.
- Term yang mungkin terlupakan.
- Ringkasan aktivitas kurasi.

### Fase 3: Peninjauan opsional

Fase ketiga dapat menyediakan cara meninjau koleksi tanpa mengubah produk
menjadi aplikasi flashcard yang kaku.

- Membuka encounter lama secara acak.
- Memfilter term berdasarkan recognition.
- Meninjau beberapa konteks untuk term yang sama.
- Mencatat hasil review terpisah dari natural encounter.

### Fase 4: Kenyamanan capture

Fase keempat dapat mengurangi langkah upload setelah workflow inti terbukti
berguna.

- Integrasi share dari perangkat.
- Shortcut untuk batch capture.
- Deteksi file duplikat.
- Pengelompokan upload berdasarkan sesi.
- Ekspor dan impor data.

Fase ini tidak memerlukan pemrosesan AI otomatis.

## Pertanyaan terbuka

Beberapa keputusan produk dapat dijawab setelah MVP digunakan dengan data
nyata. Pertanyaan ini tidak menghalangi pengembangan alur utama.

- Apakah arti umum perlu disimpan pada term, atau cukup arti per encounter?
- Apakah satu capture dapat mewakili beberapa encounter pada waktu berbeda?
- Apakah pengguna membutuhkan source sebagai entitas yang dapat digunakan ulang?
- Apakah tanggal encounter berbeda dari tanggal upload perlu selalu tersedia?
- Seberapa penting pencarian melalui catatan dan terjemahan?
- Apakah status **Archived** cukup, atau diperlukan alasan archive?
- Apakah pengguna membutuhkan fitur merge ketika term duplikat dibuat?
- Apakah pengguna ingin mengedit banyak capture sekaligus setelah upload?
- Apakah statistik mingguan berguna, atau statistik kumulatif sudah cukup?
- Apakah intentional review akan dipakai, atau natural encounter sudah memenuhi
  kebutuhan utama?

## Keputusan produk saat ini

Keputusan berikut telah disepakati dan menjadi dasar MVP sampai penggunaan
nyata menunjukkan kebutuhan untuk mengubahnya.

- Produk dibuat sebagai aplikasi pribadi untuk satu pengguna.
- Screenshot dapat diunggah tanpa metadata.
- Batch upload merupakan kebutuhan utama.
- Screenshot masuk ke inbox dan dikurasi secara manual.
- Field teks dan metadata boleh kosong untuk waktu yang tidak ditentukan.
- Pengguna mencari arti melalui AI, Google, kamus, atau sumber pilihannya sendiri.
- Produk menyediakan pembacaan teks subtitle manual dari crop screenshot sebagai
  bantuan mengisi Context atau menyertakan teksnya dalam prompt AI yang disalin.
- Produk menjalankan OCR latar belakang berbahasa Inggris secara batch dan
  terjadwal hanya untuk capture gambar dengan Context kosong. Hasil dengan
  confidence minimal 60, tanpa weak word, 1–4 baris, dan maksimal 300 karakter
  boleh mengisi Context; hasil lain disimpan sebagai saran.
- Context dari OCR memiliki provenance dan dapat diubah menjadi tulisan manual.
  Produk tidak pernah menimpa Context manual dan menyediakan jalur rollback
  untuk Context yang diisi OCR.
- Produk tidak memproses screenshot melalui AI di latar belakang.
- Produk tidak mengisi arti, terjemahan, tag, term, atau recognition secara
  otomatis.
- Satu term dapat memiliki banyak encounter.
- Satu capture dapat memuat beberapa term.
- Recognition disimpan sebagai riwayat per encounter.
- Produk menampilkan statistik untuk refleksi, bukan untuk memberi tekanan.
- Screenshot disimpan secara privat dan tidak dibagikan kepada publik.
- API menggunakan Bun, TypeScript, dan Hono.
- Metadata disimpan di PostgreSQL yang dikelola sendiri pada VPS.
- Database diakses melalui Drizzle dan Bun SQL.
- Screenshot disimpan dalam private S3-compatible object storage.
- Authentication menggunakan server-side session, bukan Lucia atau JWT.
- Frontend menggunakan Astro dan direncanakan berjalan pada VPS yang sama dengan
  API.
- Detail implementasi dan operasional akan ditentukan dalam dokumen teknis
  terpisah.

## Langkah berikutnya

Setelah PRD ini disetujui, pekerjaan berikutnya adalah menentukan scope MVP
secara final, menyusun alur layar utama, dan membuat spesifikasi teknis terpisah.
Spesifikasi teknis tersebut dapat membahas model data, kontrak API, pengelolaan
media, autentikasi, migration, deployment, backup, dan restore tanpa mengubah
tujuan produk yang ditetapkan dalam dokumen ini. Sebelum API terhubung ke
PostgreSQL, siapkan database dan role khusus aplikasi serta batasi akses remote
yang saat ini digunakan untuk administrasi.
