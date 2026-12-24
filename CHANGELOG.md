# Changelog

## v0.2
- 選択式・記述式練習、苦手集中、ノートからのカード生成、試験計画を追加。
- 練習と通常復習の成績を分離。

## v0.1
- カード管理、CSV/TSV、簡易復習、ローカル保存、JSONバックアップ。

## v0.3
- Versioned JSON backups, exact restore, validation, previous snapshot and rollback on failed saves.
- Node regression tests and GitHub Actions added; execution result pending.

## v0.4
- Added local HTTP bridge and browser APKG import/export with duplicate exclusion, confirmation, origin checks and token protection.
- Added HTTP integration tests. No media or scheduling transfer yet.

## v0.9
- Deck-first, mobile-friendly navigation: deck list, review, search, add/edit and settings/analysis.
- Per-deck new and due-review counts, tappable study cards, review rating buttons and direct card editing.
- Existing IndexedDB data, scheduling, ZIP/APKG imports and backup controls remain in the same origin/schema. Refresh the app after the service worker update.
- Added a DOM/IndexedDB regression test for navigation, create/edit/review and reload. Physical iPhone testing is still pending.

## v0.9.1
- Fixed ZIP imports containing explicitly marked non-import audit records and summary JSON files. These are excluded rather than parsed as cards.
- HTML-enabled Anki TSV fields are converted to safe plain text (line breaks and basic entities); unsupported media/complex fields are counted as skipped.
- Import progress, failure and completion counts now appear directly beside the import controls. Re-import continues to skip duplicates.
- Added regression coverage for mixed study ZIPs, non-backup JSON rejection and transactional re-import.

## v0.11.1
- Added merge-only JSON safe restore and local-only exact restore, a transactional pre-restore snapshot, and persistent post-restore sync pause with explicit resume.
- Explicit deletion intent is saved atomically with a local deletion; missing cards without intent are recovered from the remote collection.
- Added synthetic two-device, offline review, lost-response retry, restore, restart, stale revision and deletion intent regression coverage. Existing IndexedDB and Supabase schemas preserved.
