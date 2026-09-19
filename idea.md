“shelled out for” di sini berarti “mengeluarkan uang / membayar untuk”.

“…shelled out for the, uh, pay-per-view here.”

Artinya kira-kira:

“…mengeluarkan uang untuk acara pay-per-view ini.”

shell out (for something) = mengeluarkan uang untuk sesuatu, biasanya dengan nuansa agak berat/terpaksa karena mahal.
pay-per-view (PPV) = acara siaran yang harus dibayar secara khusus untuk bisa menontonnya.

Jadi “I shelled out $50 for it” = “Aku keluar duit $50 buat itu.”

Saya ingin buat aplikasi untuk seperti ini, yaitu mempermudah saya menyimpan foto/teks berisi subtitle atau kata bahasa inggris yanh Saya tau, tujuan saya menyimpan adalah ingin mengetahui statistic kata yang sudah saya pernah ketemui yang saya ingat atau lupa dan meninjau konteks penggunaan kata yanh berbeda². Biasanya saya masih manual dan sering kali hilanglah teks² lama, contoh : saya sudah mengumpulkan 40 foto subs dari film/tv series text yang saya gk tau artinya, lalu saya upload semua ke whatsapp, nanti baru saya curate satu² makna dari ini apa, lalu saya lanjut lagi, memang tentu gk semua langsung saya ingat tapi jika 3/10x saya ketemu ini terus pasti saya ingat tergantung seberapa ngaruh dan efek teks ini di circumstances saya melihatnya. Menurutmu brainstorming nya kek apa? Rencana pagi ini saya mau buat API nya dulu, dan yah saya juga perlu mikirin soal storage nyimpen gambar di server, saya juga harus mikirin kalau make R2 cf keknya gk bisa takutnya copyright so i guess in my VPS it's okay as long as i keep private for myself. Menurutmu gmna? Jadi ntar aku pasti compressed everything the image untuk tujuan efficiency 

Menurutku ide ini justru lebih menarik kalau diposisikan bukan sebagai “aplikasi flashcard vocabulary”, tetapi sebagai personal corpus / vocabulary memory system: kamu menyimpan bukti nyata bahwa kamu pernah bertemu sebuah kata, lalu aplikasi mengukur perjalanan kata itu dari “pernah lihat” → “pernah dipahami” → “pernah ketemu lagi” → “mulai ingat”.

Dan workflow yang kamu ceritakan sebenarnya sudah memberikan desain aplikasinya.

1. Konsep utamanya: pisahkan "WORD" dan "ENCOUNTER"

Ini menurutku bagian paling penting.

Misalnya kamu menemukan:

“...shelled out for the pay-per-view here.”

Kamu sebenarnya punya dua hal:

Word

shell out
meaning: mengeluarkan uang / membayar
status: learning

dan

Encounter

word: shell out
source: Movie X
subtitle: "...shelled out for the pay-per-view here."
image: screenshot.jpg
date_seen: 2026-09-19
meaning_at_the_time: "mengeluarkan uang"

Jadi satu kata bisa punya 20 encounter.

Contoh:

shell out

Encounter #1
"I shelled out $50 for it."

Encounter #2
"...shelled out for the pay-per-view here."

Encounter #3
"How much did you shell out?"

Encounter #4
"I had to shell out for a new laptop."

Ini jauh lebih menarik daripada sekadar:

shell out = mengeluarkan uang

Karena tujuanmu memang melihat bagaimana kata itu digunakan dalam dunia nyata.

2. Saya akan membuat 3 level data
Level 1 — Vocabulary
Vocabulary
-----------
id
lemma
part_of_speech
status
notes
created_at
updated_at

Misalnya:

id: 183
lemma: shell out
part_of_speech: phrasal verb
status: learning
Level 2 — Encounter

Setiap kali kamu menemukan kata tersebut:

Encounter
---------
id
vocabulary_id
text
translation
image_id
source_type
source_title
episode
timestamp
created_at

Contoh:

vocabulary_id: 183

text:
"...shelled out for the pay-per-view here."

translation:
"...mengeluarkan uang untuk pay-per-view ini."

source:
Movie / TV

image:
abc123.webp
Level 3 — Review / Memory

Ini yang menurutku bisa menjadi fitur paling keren.

Review
------
id
vocabulary_id
encounter_id
reviewed_at
remembered
confidence

Misalnya:

19 Sep
shell out
❌ lupa

22 Sep
shell out
❌ lupa

27 Sep
shell out
🤔 ingat sedikit

5 Oct
shell out
✅ ingat

19 Oct
shell out
✅ langsung tahu

Kemudian aplikasi bisa menunjukkan:

shell out

Encountered: 7 times
Reviewed: 4 times
Remembered: 3/4
Last seen: 12 days ago

Itu jauh lebih meaningful daripada sekadar “kamu punya 1.238 vocabulary.”

3. Bahkan jangan hanya menghitung vocabulary

Menurutku statistik yang menarik justru:

Exposure

Total encounters: 2,481

Unique vocabulary

Unique words/phrases: 837

Repeated encounters

Words encountered 3+ times: 214

Memory

Currently remembered: 381

Forgotten

Previously known but currently forgotten: 96

Context diversity

Misalnya:

run into

8 encounters
5 different contexts
3 movies
2 TV series

Ini menunjukkan bahwa kamu bukan cuma menghafal definisi, tapi membangun semantic familiarity.

4. Workflow yang kamu lakukan sekarang sebenarnya bisa dijadikan pipeline

Sekarang:

Screenshot → WhatsApp → kumpulkan 40 → curate satu-satu → translate → selesai

Aplikasi:

        SCREENSHOT
             ↓
          UPLOAD
             ↓
      ┌──────────────┐
      │ INBOX / RAW  │
      └──────────────┘
             ↓
       CURATE LATER
             ↓
       identify word
             ↓
       add meaning
             ↓
       attach context
             ↓
        VOCABULARY
             ↓
       future encounters
             ↓
          REVIEW

Jadi Inbox menurutku wajib ada.

Contohnya kamu lagi nonton film dan menemukan:

“He's a bit off.”

Kamu tidak perlu langsung membuka form panjang.

Cukup:

+ Capture

→ screenshot masuk Inbox.

Malamnya:

Inbox: 17 uncategorized encounters

Kamu curate satu-satu.

5. Bahkan "tidak tahu kata mana" bisa menjadi feature

Misalnya screenshot:

“He shelled out for the pay-per-view.”

Kamu upload.

Lalu kamu tandai:

Target:
[ shell out ]

Kemudian aplikasi otomatis menyimpan seluruh kalimat sebagai context.

Ini penting karena jangan hanya menyimpan kata yang dipelajari.

Simpan:

target word + surrounding sentence + image

Karena beberapa tahun kemudian kamu mungkin tidak ingat kenapa kata tersebut terasa familiar.

6. Saya bahkan akan membuat "Memory Timeline"

Misalnya:

shell out
Sep 19
First encountered
❌ Unknown

Sep 21
Curated
"mengeluarkan uang"

Sep 28
Encounter #2
"I shelled out $50."

Oct 03
Review
❌ Forgot

Oct 12
Encounter #3
"I had to shell out..."

Oct 15
Review
✅ Remembered

Nov 01
Encounter #4
...

Lalu kamu bisa melihat:

It took 4 encounters before you consistently remembered this expression.

Itu menurutku justru inti aplikasi yang kamu bayangkan.

7. Jangan terlalu cepat membuat "AI"

Kalau pagi ini kamu mau mulai API, aku justru menyarankan jangan mulai dari OCR/AI dulu.

Buat backend yang kuat dulu.

MVP:

POST   /vocabularies
GET    /vocabularies
GET    /vocabularies/:id
PATCH  /vocabularies/:id
DELETE /vocabularies/:id

POST   /encounters
GET    /encounters
GET    /encounters/:id
DELETE /encounters/:id

POST   /reviews
GET    /reviews

POST   /media/upload
DELETE /media/:id

Nanti baru:

POST /ocr
POST /translate
POST /analyze-context

Jadi AI/OCR hanya membantu input, bukan menjadi fondasi aplikasi.

8. Database schema awal

Kalau kamu pakai PostgreSQL, aku mungkin mulai sesederhana ini:

users
  id
  email

vocabularies
  id
  user_id
  term
  normalized_term
  meaning
  part_of_speech
  status
  created_at
  updated_at

encounters
  id
  vocabulary_id
  user_id
  text
  translation
  source_title
  source_type
  episode
  timestamp
  created_at

media
  id
  user_id
  storage_key
  mime_type
  size
  width
  height
  created_at

reviews
  id
  vocabulary_id
  encounter_id
  remembered
  confidence
  reviewed_at

Kemudian relationship-nya:

Vocabulary
   │
   ├──── Encounter
   │         │
   │         └──── Media
   │
   └──── Review

Satu vocabulary → banyak encounter.

Itu desain yang menurutku paling penting untuk use case kamu.

9. Tentang gambar: saya justru tidak akan menyimpan gambar di PostgreSQL

Simpan:

PostgreSQL
↓
metadata

dan:

R2 / VPS storage
↓
actual image

Database hanya punya:

storage_key =
users/123/encounters/abc123.webp

Jangan:

image BYTEA

untuk aplikasi seperti ini.

10. Dan soal R2 vs VPS + copyright: ada satu hal yang perlu diluruskan

R2 bukan berarti otomatis "copyright problem", dan VPS bukan berarti otomatis "aman secara copyright".

Cloudflare sendiri menyatakan bahwa bucket R2 secara default private, dan akses publik harus diaktifkan secara eksplisit. R2 juga mendukung access control/presigned URLs.

Jadi secara teknis kamu bisa punya:

Your App
   ↓
Private R2 bucket
   ↓
only authenticated requests

Tanpa gambar subtitle-mu menjadi URL publik.

Dan R2 memang cocok untuk kasus seperti ini; Cloudflare secara eksplisit mendokumentasikan R2 untuk penyimpanan user-generated content dan penggunaan signed URL untuk upload.

Yang berbeda adalah pertanyaan hak cipta.

Menyimpan screenshot film/TV secara privat di VPS tidak otomatis membuat penggunaan tersebut legal, sementara menyimpannya di R2 juga tidak otomatis membuatnya ilegal. Pertanyaan hukumnya bergantung pada yurisdiksi dan cara penggunaannya. DJKI sendiri membedakan konsumsi pribadi dari penggunaan publik/komersial dalam konteks film, tetapi itu bukan berarti semua bentuk penyalinan pribadi otomatis mendapat pengecualian hak cipta.

Untuk aplikasi pribadi, tidak dipublikasikan, tidak membagikan screenshot ke orang lain, profil risikonya tentu berbeda dari aplikasi yang membuat database screenshot film publik, tetapi aku tidak akan menyebutnya sebagai jaminan hukum.

Secara teknis, aku malah akan pilih:

R2 private bucket > menyimpan semua image di VPS

kalau aplikasi ini nantinya berkembang.

11. Soal compression: YES, tapi jangan overcompress

Untuk screenshot subtitle, biasanya tidak perlu mempertahankan PNG original yang besar.

Pipeline:

Original screenshot
       ↓
resize
       ↓
WebP / AVIF
       ↓
store

Misalnya:

1920 × 1080 PNG
       ↓
WebP quality 75
       ↓
~100–300 KB

tergantung screenshot-nya.

Tapi aku akan menyimpan original hanya kalau memang kamu merasa mungkin diperlukan.

Kalau tujuan utamanya:

membaca subtitle + melihat konteks visual

maka compressed WebP sudah sangat cukup.

12. Dan R2 sekarang cukup menarik untuk kasusmu

Per September 2026, R2 Standard tercantum $0.015/GB-month, dengan 10 GB-month storage gratis per bulan, 1 juta Class A operations dan 10 juta Class B operations, serta egress internet gratis.

Jadi misalnya suatu hari kamu punya:

160,000 screenshots
× 150 KB
≈ 24 GB

storage-nya tidak akan menjadi sesuatu yang luar biasa besar.

Dan R2 tidak punya batas jumlah object per bucket secara praktis pada level dokumentasi mereka; bucket dapat memiliki unlimited objects.

13. Tapi ada satu fitur yang menurutku bakal membuat aplikasi ini jauh lebih "kamu"
"Where have I seen this before?"

Kamu klik:

feud

Aplikasi:

FEUD

Meaning:
perseteruan / permusuhan

You encountered this 6 times.

─────────────────────

1. Movie A
"...their decades-long feud..."

2. TV Series B
"The two families have been feuding..."

3. Article
"...political feud..."

4. Movie C
"They've been feuding for years."

Kemudian:

First encountered: 18 Sep 2026
Last encountered: 04 Nov 2026
Different contexts: 4
Times reviewed: 3
Currently remembered: Yes

Ini akan membuat aplikasimu terasa seperti personal linguistic archaeology.

Kamu bisa melihat kembali:

"Oh, ternyata gue sudah pernah melihat kata ini 8 bulan lalu."

Kalau aku yang membangun pagi ini

Aku akan menahan diri dari frontend dulu dan membuat vertical slice kecil:

PostgreSQL
     +
Backend API
     +
R2

Lalu pastikan workflow ini sudah bekerja:

POST /encounters
       ↓
upload screenshot
       ↓
R2
       ↓
save metadata PostgreSQL
       ↓
GET /encounters/:id
       ↓
lihat screenshot + subtitle
       ↓
assign vocabulary

Kalau satu screenshot bisa masuk → tersimpan → dicari → dikaitkan dengan vocabulary, fondasi aplikasinya sudah jadi.

Baru setelah itu tambahkan OCR → translation → review → statistics → spaced repetition.

Dan menurutku jangan mendesain aplikasinya sebagai "dictionary pribadi". Desainlah sebagai database perjalanan kamu bertemu bahasa Inggris. Karena data yang paling berharga bukan cuma “shell out = mengeluarkan uang”, tetapi “kapan aku pertama kali melihatnya, dalam kalimat apa, di film mana, sudah berapa kali muncul, dan kapan akhirnya otakku mulai mengenalinya secara otomatis.”

If you want, I can:

Rinci langkah API awal untuk menyimpan encounter dan vocabulary
Jelaskan strategi kompresi gambar terbaik untuk screenshot subtitle
Kembangkan model data untuk hubungan antar vocabulary, encounter, dan review