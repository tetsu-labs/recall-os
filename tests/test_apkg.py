import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from tools.apkg import import_package, export_package, check_package

class APKGTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            source = p / "source.json"
            card = dict(front="日本語 <test>\nsecond", back="回答 & answer", deck="Network::CCNA", tags="network test")
            source.write_text(json.dumps([card]), encoding="utf-8")
            self.assertEqual(export_package(source, p / "deck.apkg"), 1)
            self.assertEqual(import_package(p / "deck.apkg", p / "result.json"), (1, 0))
            result = json.loads((p / "result.json").read_text(encoding="utf-8"))["cards"][0]
            for key in ("front", "back", "deck"):
                self.assertEqual(result[key], card[key])
            self.assertEqual(set(result["tags"].split()), set(card["tags"].split()))
            self.assertEqual(result["reviews"], 0)
            with self.assertRaises(FileExistsError):
                export_package(source, p / "deck.apkg")

    def test_unsafe_zip(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "bad.apkg"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("../escape", "bad")
            with self.assertRaises(ValueError):
                check_package(p)

if __name__ == "__main__":
    unittest.main()
