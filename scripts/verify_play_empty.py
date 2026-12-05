"""Smoke: play page must never sit behind the optimizing overlay forever."""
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

    # an unknown/deprecated site must render the empty state, not a stuck overlay
    # Real route shape is /play/:site/:id (App.tsx routes).
    page.goto(f"{BASE}/play/__no_such_site__/1", wait_until="domcontentloaded")
    page.wait_for_timeout(2500)
    state = page.evaluate(
        """() => ({
            overlay: !!document.querySelector('.animate-radar-sweep'),
            stuckText: document.body.innerText.includes('已完成 0/0'),
            hasNotFound: document.body.innerText.includes('未找到视频') || document.body.innerText.includes('播放源不存在'),
            hasBack: !!document.querySelector('a[aria-label], button[aria-label]'),
        })"""
    )
    print("unknown site:", state)
    if state["stuckText"]:
        failures.append("still stuck on '已完成 0/0' overlay")
    if not state["hasNotFound"]:
        failures.append("no empty-state message rendered")

    b.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("PLAY EMPTY-STATE CHECK PASSED")
