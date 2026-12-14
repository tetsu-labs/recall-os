"""Local, isolated APKG conversion. Never opens the user's Anki profile."""
import argparse
import html
import json
import re
import tempfile
import uuid
import zipfile
from pathlib import Path
from anki.collection import Collection, ImportAnkiPackageRequest, ImportAnkiPackageOptions, ExportAnkiPackageOptions

MAX_BYTES = 100 * 1024 * 1024
def check_package(path):
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("Package exceeds 100 MiB")
    with zipfile.ZipFile(path) as z:
        entries = z.infolist()
        if len(entries) > 10000 or sum(x.file_size for x in entries) > MAX_BYTES:
            raise ValueError("Expanded package exceeds limits")
        names = set()
        for x in entries:
            if x.filename in names or not re.fullmatch(r"[A-Za-z0-9_.-]+", x.filename) or x.filename in (".", ".."):
                raise ValueError("Unsafe package member")
            names.add(x.filename)

def import_package(source, output):
    check_package(source)
    cards = []
    skipped = 0
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(str(Path(tmp) / "collection.anki2"))
        try:
            col.import_anki_package(ImportAnkiPackageRequest(package_path=str(source.resolve()), options=ImportAnkiPackageOptions(merge_notetypes=True, with_scheduling=False, with_deck_configs=False)))
            for cid in col.find_cards(""):
                card = col.get_card(cid)
                note = card.note()
                model = note.note_type()
                if len(note.fields) != 2 or len(model["tmpls"]) != 1 or model["type"] != 0 or card.ord != 0:
                    skipped += 1
                    continue
                front, back = note.fields
                front, back = (re.sub(r"<br\\s*/?>", "\\n", x, flags=re.I) for x in (front, back))
                if re.search(r"<[^>]*>|\[sound:|\{\{c\d+::", front + back, re.I):
                    skipped += 1
                    continue
                front, back = html.unescape(front), html.unescape(back)
                if not front.strip() or not back.strip():
                    skipped += 1
                    continue
                deck = col.decks.get(card.did)["name"]
                cards.append(dict(id=str(uuid.uuid5(uuid.NAMESPACE_URL, str(note.guid)+":"+deck)), front=front, back=back, tags=" ".join(note.tags), deck=deck, due=0, interval=0, reviews=0, lapses=0))
        finally:
            col.close()
    with output.open("x", encoding="utf-8") as stream:
        json.dump(dict(format="recall-os", version=1, cards=cards), stream, ensure_ascii=False)
    return len(cards), skipped

def export_package(source, output):
    if source.stat().st_size > MAX_BYTES:
        raise ValueError("Backup exceeds 100 MiB")
    data = json.loads(source.read_text(encoding="utf-8-sig"))
    if isinstance(data, dict) and (data.get("format") != "recall-os" or data.get("version") != 1):
        raise ValueError("Unsupported backup version")
    cards = data if isinstance(data, list) else data["cards"]
    if not isinstance(cards, list) or not cards:
        raise ValueError("Expected nonempty card list")
    if output.exists():
        raise FileExistsError(output)
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(str(Path(tmp) / "collection.anki2"))
        package = Path(tmp) / "export.apkg"
        try:
            model = col.models.by_name("Basic")
            if model is None:
                raise ValueError("Basic note type unavailable")
            for c in cards:
                if not all(isinstance(c.get(k), str) for k in ("front", "back", "tags", "deck")) or not c["front"].strip() or not c["back"].strip():
                    raise ValueError("Invalid card")
                note = col.new_note(model)
                note.fields[0] = html.escape(c["front"]).replace("\n", "<br>")
                note.fields[1] = html.escape(c["back"]).replace("\n", "<br>")
                note.tags = c["tags"].split()
                col.add_note(note, col.decks.id(c["deck"] or "Default"))
            col.export_anki_package(out_path=str(package), options=ExportAnkiPackageOptions(with_scheduling=False, with_deck_configs=False, with_media=False, legacy=False), limit=None)
        finally:
            col.close()
        with output.open("xb") as stream:
            stream.write(package.read_bytes())
    return len(cards)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["import", "export"])
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    if a.mode == "import":
        count, skipped = import_package(a.source, a.output)
        print(f"Imported {count}; skipped {skipped}. Scheduling and media not imported.")
    else:
        print(f"Exported {export_package(a.source, a.output)}. Scheduling and media not exported.")

if __name__ == "__main__":
    main()
