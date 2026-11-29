"""Recapture selected public Avonbrook source sections. No data-room inputs are read."""
import argparse
import json
import re
import subprocess
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

BASE = "https://avonbrook.fabieworks.com"
URLS = [BASE + "/", BASE + "/amb-series", BASE + "/quality"]


class Document(HTMLParser):
    """Collect text in source order while retaining heading and table boundaries."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        if tag in {"p", "h1", "h2", "h3", "td", "li"}:
            self.stack.append((tag, []))

    def handle_data(self, data):
        if self.stack:
            self.stack[-1][1].append(data)

    def handle_endtag(self, tag):
        if self.stack and self.stack[-1][0] == tag:
            elem, content = self.stack.pop()
            text = " ".join("".join(content).split())
            self.blocks.append((elem, text))


def selections(url, html):
    doc = Document()
    doc.feed(html)
    blocks = doc.blocks
    sections = []

    def add(locator, text):
        if text:
            sections.append({"locator": locator, "text": text})

    if url == BASE + "/":
        for tag, text in blocks:
            if tag == "h1" and "made in" in text:
                add("Home · manufacturing headline", text)
            if tag == "h3" and "supply chain" in text:
                add("Why Choose Avonbrook? · sourcing headline", text)
            if tag == "p" and re.search(r",\s*ON\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d,\s*Canada$", text):
                add("Footer · facility municipality and country", text.split(", ", 1)[1])
    elif url.endswith("/amb-series"):
        cells = [text for tag, text in blocks if tag == "td"]
        for i, cell in enumerate(cells[:-1]):
            if cell == "AMB-240":
                add("AMB Series Variants · AMB-240 row", cell + " | " + cells[i + 1])
    elif url.endswith("/quality"):
        for i, (tag, text) in enumerate(blocks[:-1]):
            if tag == "h2" and "ISO 9001" in text and blocks[i + 1][0] == "p":
                first_sentence = blocks[i + 1][1].split(". ", 1)[0].rstrip(".") + "."
                add("Quality · " + text, first_sentence)
    if not sections:
        raise ValueError("Could not match expected public sections at " + url)
    return sections


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "dist/assets/website-evidence.json")
    args = cli.parse_args()
    records = []
    for url in URLS:
        response = subprocess.run(
            ["curl", "--fail", "--location", "--silent", "--show-error", "--max-time", "20", url],
            check=True, capture_output=True, text=True)
        records.append({"url": url, "capturedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                        "pages": selections(url, response.stdout)})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(".tmp")
    tmp.write_text(json.dumps(records, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(args.output)
    print(f"Captured {len(records)} public pages, {sum(len(r['pages']) for r in records)} source sections.")


if __name__ == "__main__":
    main()
