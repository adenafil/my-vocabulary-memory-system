# Vendored Tesseract language data

This directory holds the English LSTM data the OCR service prefers over the
distro's fast model. `ocr.service.ts` points `TESSDATA_PREFIX` here for `eng`
runs when `eng.traineddata` is present.

## Provenance

| | |
| --- | --- |
| File | `eng.traineddata` (15,400,601 bytes) |
| Source | `https://github.com/tesseract-ocr/tessdata_best/raw/main/eng.traineddata` |
| sha256 | `8280aed0782fe27257a68ea10fe7ef324ca0f8d85bd2fd145d1c2b560bcb66ba` |
| Upstream state | `eng.traineddata` has not changed since the repository's initial import on 2017-09-14 (commit `9ddc24e7` by the Tesseract team) — verified against the GitHub commits API on 2026-10-25 |
| Format | LSTM float model (requires `--oem 1`, already pinned by the service), compatible with Tesseract 4.1+ through 5.x |
| The `configs/` copy | The `tsv` config file and friends copied from the distro package (`/usr/share/tesseract-ocr/5/tessdata/configs`) — a custom `TESSDATA_PREFIX` is also where Tesseract looks for configs |

Tesseract ships three trained-data families: `tessdata` (standard), 
`tessdata_fast`, and `tessdata_best`. The Debian packages install the fast
family; it trades accuracy for ~4x smaller files and lower runtime, which is
why real subtitle frames misread ("crossnairs") while the best family reads
them correctly. The best family is frozen — accuracy changes for English are
unlikely — so the vendored file is not chasing a moving target.

## Updating the data

When upstream changes (check the upstream `eng.traineddata` commit history,
or clip from a newer release):

1. Download the replacement and compare its sha256 against this README.
2. Replace `eng.traineddata` here and update the table above (hash, date,
   upstream state).
3. Run `bun test apps/api/tests/unit/ocr.service.test.ts`. The real-Tesseract
   fixtures are the quality gate: `contoh.jpeg`, the compressed broadcast
   frame, and `crosshairs.webp` (a real 1280x574 video capture where the fast
   model read "crossnairs") must all still read correctly, and the crosshairs
   test additionally requires `weakWords > 0`. If a candidate model fails
   those fixtures it is not an upgrade, whatever its release notes say.

Only `eng` is vendored. `ind` and `eng+ind` runs keep using the distro data;
if Indonesian quality ever needs the same treatment, vendor that file here too
and extend `tessdataEnv` in `ocr.service.ts`.
