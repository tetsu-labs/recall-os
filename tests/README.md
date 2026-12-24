# Tests

自動テストは未実装。優先検証項目：CSV/TSV往復、JSON復元、重複排除、復習間隔、練習履歴の分離、ブラウザ再起動後の保存、Anki相互互換。

## v0.3
Run `node --test tests/*.test.mjs` from the repository root. Backup tests are implemented; browser and Anki round-trip tests remain outstanding.

## v0.11.1
Run `npm ci --ignore-scripts`, `npm run build`, `npm test`. Synthetic two-device tests use a mock Supabase RPC endpoint (not any real account); DOM tests use fake IndexedDB and actual app controls. The earlier Postgres RPC test checks CAS and RLS with PGlite. Physical iPhone PWA airplane-mode launch and live Supabase sync remain manual acceptance checks.
