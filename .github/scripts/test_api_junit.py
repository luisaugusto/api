"""Regression tests for the API JUnit filter."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET


SCRIPT = Path(__file__).resolve().with_name("api-junit.py")


class ReportTests(unittest.TestCase):
    def convert(self, cases, *, expect_report=True):
        with tempfile.TemporaryDirectory() as directory:
            process = subprocess.run(
                [sys.executable, SCRIPT], cwd=directory, capture_output=True,
                input=f"<testsuite>{cases}</testsuite>", text=True,
            )
            report = Path(directory) / "api-junit.xml"
            if not expect_report:
                self.assertNotEqual(process.returncode, 0)
                self.assertIn("No API test cases", process.stderr)
                self.assertFalse(report.exists())
                return
            self.assertEqual(process.returncode, 0, process.stderr)
            return ET.parse(report).getroot()

    def test_file_failure_after_pass(self):
        suite = self.convert("""
            <testcase name="ok" time="0.1"/>
            <testcase name="tests/game.mjs" file="/repo/tests/game.mjs" time="0.2">
                <failure message="private">details</failure>
            </testcase>
        """)
        self.assertEqual(suite.get("tests"), "2")
        self.assertEqual(suite.get("failures"), "1")
        self.assertEqual(suite.get("time"), "0.300000")
        self.assertEqual(suite[1].get("name"), "tests/game.mjs")
        failure = suite[1].find("failure")
        self.assertIsNotNone(failure)
        self.assertEqual(failure.attrib, {})
        self.assertIsNone(failure.text)

    def test_load_failure_without_registered_tests(self):
        for tag in ("failure", "error"):
            with self.subTest(tag=tag):
                suite = self.convert(
                    f'<testcase name="game.mjs" time="0.1"><{tag}/></testcase>'
                )
                self.assertEqual(suite.get(tag + "s"), "1")
                self.assertIsNotNone(suite.find(f"testcase/{tag}"))

    def test_skip_and_assertion_failure(self):
        suite = self.convert("""
            <testcase name="game.mjs" time="0.1"/>
            <testcase name="later" time="0"><skipped/></testcase>
            <testcase name="check" time="0.2"><failure/></testcase>
        """)
        self.assertEqual(suite.get("tests"), "2")
        self.assertEqual(suite.get("skipped"), "1")
        self.assertEqual(suite.get("failures"), "1")

    def test_empty_suite_or_synthetic_pass_produces_no_report(self):
        self.convert("", expect_report=False)
        self.convert('<testcase name="game.mjs" time="0.1"/>', expect_report=False)


if __name__ == "__main__":
    unittest.main()
