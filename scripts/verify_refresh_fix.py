"""Verify BOTH refresh modes after the fix:
- F5 (page.reload)
- Ctrl+Shift+R (CDP Page.reload ignoreCache=true)
For each: first single click must open the menu AND keep it open (no flash-close).
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []


def prep(page):
    if page.evaluate("() => window.location.pathname.startsWith('/login')"):
        page.fill("#password-input", "warhut")
        page.click("button[type=submit]")
        page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(500)
    if page.evaluate("() => !!document.querySelector('div[role=dialog]')"):
        page.locator("div[role=dialog] button", has_text="我已知晓").click()
        page.wait_for_function("() => !document.querySelector('div[role=dialog]')", timeout=3000)
    page.wait_for_timeout(300)


def first_click(page, label):
    btn = page.locator("button[aria-label='切换主题']:visible")
    btn.click()
    # sample the critical window where flash-close happened
    states = []
    for ms in [30, 100, 250]:
        page.wait_for_timeout(ms if not states else ms - states[-1][0])
        states.append((ms, page.evaluate(
            """() => !!document.querySelector("[role=menu][aria-label='主题风格']")"""
        )))
    ok = all(s for _, s in states)
    print(f"  {label}: menu stayed open = {ok}  samples={states}")
    if not ok:
        failures.append(f"{label}: flash-close still present")
    # close for next round
    page.mouse.click(700, 500)
    page.wait_for_timeout(400)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 950})
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)

    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    prep(page)
    page.wait_for_timeout(1500)

    print("=== F5 reload ===")
    page.reload(wait_until="domcontentloaded")
    prep(page)
    first_click(page, "F5 first click")

    print("\n=== Ctrl+Shift+R (hard reload, ignore cache) ===")
    cdp.send("Page.reload", {"ignoreCache": True})
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(300)
    prep(page)
    first_click(page, "Hard first click")

    # also the user menu once
    print("\n=== user menu after hard reload ===")
    page.locator("button[aria-label='用户菜单']:visible").click()
    page.wait_for_timeout(250)
    um = page.evaluate("() => !!document.querySelector(\"[role=menu][aria-label='用户菜单']\")")
    print(f"  user menu open = {um}")
    if not um:
        failures.append("user menu failed after hard reload")

    browser.close()

print()
if failures:
    print("FAILURES:", failures)
    raise SystemExit(1)
print("ALL REFRESH CHECKS PASSED")
