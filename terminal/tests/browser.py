"""Exercise every public view, mobile navigation and a native Excel round trip."""

import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook

HERE = Path(__file__).resolve().parents[1]
registry = json.loads((HERE / "modules.json").read_text())
base = [k for k, v in registry.items() if v["phase"] == 1]
specs = [k for k, v in registry.items() if v["phase"] >= 2]


def check(url, sizes, W):
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.getenv("BLOOM_TEST_CHROMIUM"))
        for width, height in sizes:
            p = b.new_page(
                viewport=dict(width=width, height=height), accept_downloads=True
            )
            p.set_default_timeout(12000)
            errors = []
            p.on("pageerror", lambda e: errors.append(str(e)))
            try:
                p.goto(url)
                p.wait_for_selector(".chart svg")
                assert p.locator("nav button").count() == 22
                p.screenshot(path=str(W / f"home{width}.png"))

                def nav(i):
                    if width < 1061:
                        p.locator("#menu").click()
                    p.locator(f'nav button[data-id="{i}"]').click()
                    p.wait_for_selector("#content .panel:not(.empty)")
                    if i in specs:
                        assert p.locator(".analysis .facts").count(), (
                            i,
                            p.locator("#content").inner_text()[:300],
                        )
                        assert p.locator("#content .empty").count() == 0, (
                            i,
                            p.locator("#content").inner_text()[:300],
                        )
                    assert p.evaluate(
                        "document.documentElement.scrollWidth<=innerWidth"
                    ), (width, i)
                    assert not errors, errors

                for i in sorted(base) + sorted(specs):
                    nav(i)
                    if i in ["04", "07", "22", "23"]:
                        p.screenshot(path=str(W / f"{i}-{width}.png"))
                    if i == "04":
                        p.fill("[name=window]", "8")
                        p.click("#options .primary")
                        assert p.locator(".facts .big").nth(1).inner_text() == "8"
                    if i == "05":
                        p.select_option("[name=sector]", "Technology")
                        p.click("#options .primary")
                        assert p.locator("tbody tr").count() == 1
                    if i == "06":
                        p.fill("[name=sharesCrore]", "20")
                        p.click("#options .primary")
                        assert (
                            p.locator(".facts .big")
                            .first.inner_text()
                            .startswith("29,064")
                        )
                    if i == "07":
                        p.click("#editInputs")
                        p.fill("[name=IN-0001-qty]", "100")
                        p.click("#editData .primary")
                        assert "100" in p.locator("tbody tr").first.inner_text()
                    if i == "21":
                        p.fill("[name=keyword]", "chip design")
                        p.click("#options .primary")
                        assert p.locator("article").count() == 1
                        p.click("#ack")
                        assert p.locator("article").count() == 0
                        p.click("#replay")
                        assert p.locator("article").count() == 1
                    if i == "22":
                        p.select_option("[name=source]", "saved-07")
                        p.click("#options .primary")
                        p.wait_for_selector("#xlsx")
                        with p.expect_download() as d:
                            p.click("#xlsx")
                        d.value.save_as(str(W / "check.xlsx"))
                        book = load_workbook(W / "check.xlsx")
                        assert (
                            book.active["B2"].value == 100 and book.active.max_row == 5
                        )
                    if i == "23":
                        p.fill("[name=query]", "xyzunknown")
                        p.click("#options .primary")
                        assert (
                            "No matching evidence" in p.locator("#content").inner_text()
                        )
                        p.fill("[name=query]", "revenue")
                        p.click("#options .primary")
                        assert p.locator("article").count() > 0
                        p.click("#method")
                        assert "bloom-ai-research" in p.locator("dialog").inner_text()
                        p.click("#close")
                p.goto(url + "?module=23")
                p.wait_for_selector("article")
                assert p.locator("nav .active").get_attribute("data-id") == "23"
                assert not errors, errors
                print(
                    "PASS",
                    width,
                    "static",
                    len(base) + len(specs),
                    "views and interactive checks",
                    flush=True,
                )
            except Exception:
                print(
                    "ERROR",
                    errors,
                    p.locator("#error").text_content(),
                    p.locator("#notice").text_content(),
                    p.locator("#title").text_content(),
                    p.locator("#content").inner_text()[:230],
                    flush=True,
                )
                raise
            finally:
                p.close()
        b.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        check(
            (HERE.parent / "docs/index.html").as_uri(),
            [(1440, 940), (390, 844), (320, 700)],
            Path(directory),
        )
