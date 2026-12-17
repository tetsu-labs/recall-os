# recall-os

## Recall OS v0.2
Anki互換CSV/TSV入出力、カード管理、簡易分散学習、選択式・記述式練習、苦手集中、試験計画、JSONバックアップを備えたローカル学習アプリ。

`index.html` をダウンロードし、ChromeまたはEdgeで開いて利用する。ブラウザ内の学習データは定期的にJSONへバックアップすること。

APKG、FSRS、AnkiWeb同期は未実装。実ブラウザ・Anki相互互換試験は未実施。詳細は ROADMAP.md を参照。

## Experimental APKG bridge

Python 3.12: `python -m pip install -r requirements-apkg.txt`

- Import: `python tools/apkg.py import deck.apkg imported.json` then select imported.json in Recall OS and use the merge/import button.
- Export: save Recall OS JSON backup, then `python tools/apkg.py export recall-backup.json deck.apkg`.

Only simple two-field single-template text cards are supported; line breaks and HTML entities are decoded. Other HTML, sound, cloze and multi-template cards are skipped and counted. Custom template semantics are not preserved. Scheduling, media and review history are not transferred. The bridge uses a temporary Anki collection and never opens the user profile. Use trusted packages only. Existing output files are not overwritten. Python CLI only; browser APKG UI not implemented. CI result must be checked before relying on the converter.

## v0.4 browser APKG bridge

Install dependencies with `python -m pip install -r requirements-apkg.txt`, then run `python server.py` and open `http://127.0.0.1:8765/`. Select an APKG in the new APKG section, then import or export. The service listens only on loopback and checks Host, Origin and a per-process token. Do not expose it publicly. Use trusted packages only. Browser storage differs between file URLs and HTTP origins: export a JSON backup from the old app and import it into the new origin before use. Keep the same port. Only basic text cards are supported; no scheduling, media or full template transfer. HTTP integration tests are included; real browser UI testing remains outstanding.

## v0.5 iPhone PWA (experimental)

Build with Node 24: `npm install`, then `npm run build`. Serve index.html, scheduler.js, sw.js, manifest.webmanifest and icon.svg together over HTTPS. The PWA build workflow provides these files as an artifact. Open the HTTPS URL in Safari and use Share → Add to Home Screen. Verify airplane-mode startup after the cache is ready. No public hosting has been configured. Export JSON before changing origins; iOS may evict browser storage. Existing cards retain their old due date until reviewed, at which point FSRS starts with a new memory state (historical parameters cannot be reconstructed). The old localStorage backend remains; IndexedDB and physical iPhone testing are pending. APKG conversion still requires the local Python bridge; use JSON/TSV on static hosting.

## v0.6 recovery mirror
IndexedDB stores an asynchronous recovery snapshot alongside the existing localStorage commit journal. Divergent snapshots require explicit restore or overwrite confirmation. This is not full IndexedDB migration, and both stores may be evicted by iOS. Keep external JSON backups. Physical iPhone testing is pending.
