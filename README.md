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

## v0.7 ZIP / APKG import on iPhone (experimental)
Build with Node 24 using npm install and npm run build, or download the recall-os-pwa Actions artifact. Serve the entire artifact together over HTTPS (including archive.js, sql-wasm.js and sql-wasm.wasm). After initial online cache setup, the importer requires no network/server. In the Anki compatibility section, select a ZIP, APKG, COLPKG, TSV, CSV or JSON and press 取り込み. ZIP entries can be nested in folders; text files without a deck header use the file path as the deck name. Legacy SQLite and modern Zstandard SQLite Anki packages are recognized, with modern format preferred over placeholder databases. Basic two-field, single-template text cards only; template formatting is not rendered. Unsupported cards are counted, and broken archives abort before committing. Existing cards are preserved and matching deck/front/back or Anki GUID/deck duplicates skipped. Anki review history, media, cloze and complex note types are not imported. New Anki cards enter FSRS as new cards. ZIP/decompression limit 32 MiB combined, 4000 entries, two nested levels, 20000 cards per import; actual iOS localStorage capacity can be much lower. Keep external JSON backups. The old Python bridge remains for APKG export. Real iPhone and full Anki interoperability testing are still required.

## v0.8 large deck storage
- IndexedDB schema v2 is the primary store; cards are records, and only changed or deleted records are written. Transactions include a revision check to prevent stale tabs from overwriting newer data. The last transaction's inverse changes support undo.
- At first launch on the same origin, the existing localStorage or v0.6 recovery snapshot is migrated. When both differ, select which to migrate. Legacy data is retained, not updated. Do not switch back to the old version and expect changes to sync. Export external JSON backups regularly.
- ZIP/APKG/colpkg: 64 MiB aggregate selected expansion and file limit, 10,000 entries and 50,000 cards per import; Zstandard window is limited to 32 MiB. CSV/TSV/JSON input up to 128 MiB; merge limited to 50,000 cards per import. Complete JSON restore supports the 128 MiB file limit. Actual usable size depends on browser memory and storage quotas. The current app still keeps card metadata/content in memory and scans it for stats and search; only 50 rows are rendered at a time.
- Browser storage is scoped to the origin; if moving to GitHub Pages, export JSON from the old URL and restore at the new URL. iOS may evict storage despite persistence requests. Offline operation needs the full PWA build and a successful initial cache installation. Physical iPhone testing remains necessary.
- For GitHub Pages, use repository Settings → Pages → Source: GitHub Actions. The Pages workflow builds only the static application assets; no local card data, API keys, or decks are uploaded. Standard expected URL: https://tetsu-labs.github.io/recall-os/ (available after deployment succeeds).

## v0.9 mobile navigation
The app opens on the deck list. Tap a deck to review it; counts distinguish unreviewed cards and previously reviewed cards due now. The bottom navigation links to review, search, add/edit, and additional settings. ZIP/APKG import, JSON backups, analytics, and offline setup are under その他. Existing stored cards and review history remain in the same database; export a backup before relying on browser storage. The interface is inspired by the workflows described in the AnkiMobile deck-list and study-screen documentation; it is an independent app, not AnkiMobile.

## v0.9.1 ZIP import
ZIP archives may contain deck files plus explicitly marked non-import audit records. Folders named like `03_要確認・統合記録`, paths marked `非インポート` and `集計.json`/ `前版_集計.json` are excluded and counted; other invalid RecallOS backup JSON still aborts the import without modifying existing cards. HTML-enabled Anki text fields retain supported line breaks and entities as plain text. Cards with unsupported media or complex markup are skipped and counted. See the result beside the import button, and open the deck list to review the new cards.


## v0.11 Anki scheduling and review history (browser importer)
- Export an Anki APKG/COLPKG with scheduling information included. In その他 → Anki互換・バックアップ, leave 復習予定・履歴を移行する checked. Uncheck it for new cards only.
- Migrates supported text cards' due date, interval, review/lapse counters, raw revlog rows (timestamp, rating, interval, previous interval, factor, time, type), and available FSRS stability/difficulty. If memory state is unavailable but usable rating history exists, the state is estimated by replay using Recall OS default FSRS parameters. If neither is present, no history or last-review timestamp is invented; FSRS begins on the next evaluation. Day-based due dates use collection creation epoch + day offset; timezone, daylight saving and rollover differences are not reproduced exactly. Filtered decks use original due/deck; suspended/buried cards remain paused until manually resumed in search.
- Existing reviewed cards are not overwritten; exact matching unreviewed cards without imported history can be updated after confirmation. Search lists the imported Anki history. The imported raw history remains a snapshot; later Recall OS ratings update the existing Recall OS review counters and FSRS state. JSON backups and existing Supabase card synchronization retain the migrated fields without schema changes.
- Maximum 5,000 source revlog rows per card; other file/entry limits remain. Anki media, cloze, complex templates, direct browser APKG export, AnkiWeb protocol and exact Anki scheduling parameter parity are not included in this release. Local Python bridge remains unchanged. Automated synthetic legacy/modern database tests, migration and duplicate tests are included; physical iPhone testing is still required.

## v0.11.1 Safe backup restoration and sync
- 「JSON安全復元（追加のみ）」 adds missing cards; same ID or same deck/front/back are skipped. Existing cards and their review history remain unchanged. Invalid, canceled, and duplicate-only restores do not change data.
- 「JSON完全復元」 requires an explicit replacement confirmation and is available only in a browser collection that has never been configured for sync (logging out is not isolation). For full restore testing, use a separate non-syncing browser profile.
- Before a successful restore, the full previous local collection is saved atomically in IndexedDB, together with the restored data and (if configured) a persistent sync pause. 「復元直前の自動バックアップを出力」 exports the most recent snapshot. It stays local, replaces the previous pre-restore snapshot, and is not an external backup; regularly save 「全データ保存」 to Files.
- After safe restoration on a configured sync device, review the results and explicitly press 「同期を再開」. A missing local card without deletion intent is fetched from cloud rather than uploaded as a tombstone. A confirmed individual deletion records durable intent atomically with the card removal; sync acknowledges it when successful. Existing genuine cloud deletions still propagate. Synced undo that would remove cards is blocked.
- Update every connected device to v0.11.1 before testing restore; old versions still use the previous sync behavior. No database schema migration or external service changes are required. Two-device reconciliation, interrupted-response retry, local restoration, revision safety and restart persistence are tested with synthetic data. Physical iPhone airplane-mode launch and real Supabase synchronization remain unverified.
