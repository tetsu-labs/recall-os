# Recall OS — agent instructions

- Existing `index.html` v0.2 is the baseline. Read README.md, ROADMAP.md, CHANGELOG.md and tests/README.md before modifying code. Preserve existing features and data; do not rewrite from scratch without justification.
- Goal: offline-first Anki-compatible study app; adopt useful competitor features independently and respect licenses. Prioritize data integrity over new features.
- Work in a separate branch and propose a PR; do not merge or publish without owner approval. Never commit personal decks, credentials or user data.
- First milestone: inspect existing code, add reproducible automated tests for CSV/TSV round trips (Japanese, quotes, tabs, newlines), JSON backup/restore, invalid inputs, duplicates, scheduling and practice/review separation. Fix confirmed bugs; preserve backwards compatibility. Add browser smoke tests if feasible and CI. Report exact commands/results and untested areas.
- Next milestones: APKG import/export with explicit supported formats and loss reporting; FSRS using a verified compatible implementation and tests; cloze/media; mock exams, analytics, exam planning; Markdown; optional sync and Learning OS integration. Do not claim complete Anki compatibility without actual interoperability tests.
- Keep local data safe: validate before replacing, transactional migrations or recoverable backups, sanitize untrusted HTML, no silent data loss. No external services by default.
- Update docs/changelog with each milestone. Prefer small reviewable changes; report blockers honestly.
