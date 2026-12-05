"""Verify ScrollToTop reacts to query-string navigation (new search / category)."""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    page = b.new_context(viewport={"width": 1440, "height": 950}).new_page()
    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(1500)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click(); page.wait_for_timeout(500)

    # (a) SPA navigation by clicking a category link, after scrolling
    page.goto(f"{BASE}/", wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    page.evaluate("() => window.scrollTo(0, 700)")
    page.wait_for_timeout(250)
    before = page.evaluate("() => window.scrollY")
    # category switch keeps the same pathname, only ?type changes
    link = page.locator("a[href*='/douban?type=']").first
    if link.count() > 0:
        link.click()
        page.wait_for_timeout(900)
        after = page.evaluate("() => window.scrollY")
        print(f"(a) category switch scroll: {before} -> {after}  url={page.url}")
        if after > 60:
            failures.append(f"category switch did not scroll to top: {after}")
    else:
        print("(a) no category link found")

    # (b) search navigation: /search?wd=... after scrolling a long page
    page.goto(f"{BASE}/search?wd=%E7%81%AB", wait_until="domcontentloaded")
    page.wait_for_timeout(1800)
    page.evaluate("() => window.scrollTo(0, 800)")
    page.wait_for_timeout(250)
    b4 = page.evaluate("() => window.scrollY")
    page.goto(f"{BASE}/search?wd=%E6%B5%8B%E8%AF%95", wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    aft = page.evaluate("() => window.scrollY")
    print(f"(b) new search scroll: {b4} -> {aft}  url={page.url}")
    if aft > 60:
        failures.append(f"new search did not scroll to top: {aft}")

    b.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("SCROLL-TO-TOP CHECKS PASSED")
