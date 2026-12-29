import io
import unittest
from pathlib import Path

import main
from streamlit.testing.v1 import AppTest


class StreamlitSmokeTests(unittest.TestCase):
    def test_homepage(self):
        app = AppTest.from_file(str(Path(main.__file__)), default_timeout=25).run()
        self.assertFalse(app.exception)
        self.assertEqual(app.title[0].value, main.APP_TITLE)

    def test_single_source_with_no_models(self):
        data = (("policy.txt", b"Refunds take seven days."),)
        v, index, _, errors = main.build_indexes(data, "Keyword", "", "", 400, 30)
        self.assertEqual(errors, [])
        hits = main.hybrid_search("Refunds", v, index, 5, 0)
        self.assertIn("seven days. [1]", main.extractive_answer("Refunds", hits))
        self.assertEqual(main.hybrid_search("Mars", v, index, 5, 0), [])

    def test_section_spans_chunks(self):
        text = ("TECHNICAL SKILLS\n• Languages: Scala,\nKotlin\n"
                "• Tools: Podman, Terraform\nPROJECTS\nA separate project.")
        data = (("example.txt", text.encode()),)
        vector, index, _, _ = main.build_indexes(data, "Keyword", "", "", 40, 8)
        for question in ("technical skills", "what are the technical skills in this document"):
            hits = main.hybrid_search(question, vector, index, 5, 0)
            answer = main.extractive_answer(question, hits)
            self.assertIn("Scala, Kotlin", answer)
            self.assertIn("Podman, Terraform", answer)
            self.assertNotIn("PROJECTS", answer)

    def test_bad_overlap(self):
        with self.assertRaises(ValueError):
            main.split_documents([], 200, 200, "")

    def test_sheet_metadata(self):
        from openpyxl import Workbook
        workbook = Workbook()
        workbook.active.title = "Totals"
        workbook.active.append(["Budget", 50000])
        stream = io.BytesIO()
        workbook.save(stream)
        _, _, chunks, errors = main.build_indexes(
            (("book.xlsx", stream.getvalue()),), "Keyword", "", "", 500, 40
        )
        self.assertFalse(errors)
        self.assertEqual(main.source_label(chunks[0]), "book.xlsx, sheet Totals")


if __name__ == "__main__":
    unittest.main()
