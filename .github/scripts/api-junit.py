"""Keep only stable case identities, outcomes and timings from Node's JUnit stream."""

import sys
import xml.etree.ElementTree as ET

source = ET.parse(sys.stdin.buffer)
suite = ET.Element("testsuite", name="API board games")
duration = 0.0

for case in source.iter("testcase"):
    # Node emits a synthetic file-level pass when no tests are registered.
    name = case.attrib["name"]
    file_case = name.endswith(".mjs") and case.get("file", name).endswith(name)
    if file_case and case.find("failure") is None and case.find("error") is None:
        continue
    seconds = case.attrib["time"]
    duration += float(seconds)
    result = ET.SubElement(suite, "testcase", classname="board-games",
                           name=name, time=seconds)
    # Assertion messages, stack traces and captured output may contain payloads.
    for status in ("failure", "error", "skipped"):
        if case.find(status) is not None:
            ET.SubElement(result, status)

if not len(suite):
    sys.exit("No API test cases reported")

suite.set("tests", str(len(suite)))
suite.set("time", f"{duration:.6f}")
for tag, count in (("failure", "failures"), ("error", "errors"), ("skipped", "skipped")):
    suite.set(count, str(len(suite.findall(f"testcase/{tag}"))))

ET.ElementTree(suite).write("api-junit.xml", encoding="utf-8", xml_declaration=True)
