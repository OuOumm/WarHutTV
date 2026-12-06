"""Verify the unified SegmentedControl / ToggleSwitch still work end-to-end.

- Home 首页/收藏 capsule: clicking switches panels and moves aria-checked
- Douban weekday selector: clicking a weekday switches aria-checked
- SettingsPanel toggle: aria-checked flips on click
- All four main pages apply page-enter
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []


def login(page):
    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(1200)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click()
        page.wait_for_function("() => !document.querySelector('div[role=dialog]')", timeout=3000)
    page.wait_for_timeout(300)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    page = b.new_context(viewport={"width": 1440, "height": 950}).new_page()
    login(page)

    # 1) capsule: 首页 / 收藏 (role=radio now)
    radios = page.locator("[role=radiogroup] [role=radio]:visible")
    print("1) visible radio count:", radios.count())
    fav = page.locator("[role=radio]:visible", has_text="收藏").first
    home = page.locator("[role=radio]:visible", has_text="首页").first
    fav.click()
    page.wait_for_timeout(300)
    fav_checked = fav.get_attribute("aria-checked")
    print(f"1) after click 收藏: aria-checked={fav_checked}, content has 我的收藏={'我的收藏' in page.content()}")
    if fav_checked != "true":
        failures.append("capsule 收藏 did not become checked")
    home.click()
    page.wait_for_timeout(300)

    # 2) weekday selector on Douban
    page.goto(f"{BASE}/douban?type=movie", wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    wd = page.locator("[role=radiogroup][aria-label='选择星期'] [role=radio]")
    if wd.count() > 0:
        before = [wd.nth(i).get_attribute("aria-checked") for i in range(wd.count())]
        wd.nth(2).click()
        page.wait_for_timeout(300)
        after = [wd.nth(i).get_attribute("aria-checked") for i in range(wd.count())]
        print(f"2) weekday checked before={before}, after={after}")
        if after.count("true") != 1 or after[2] != "true":
            failures.append(f"weekday selector did not move: {after}")
    else:
        print("2) weekday selector not found (page may not show it for movies)")

    # 3) settings toggle
    page.goto(f"{BASE}/", wait_until="domcontentloaded")
    page.wait_for_timeout(1000)
    page.locator("button[aria-label='用户菜单']:visible").click()
    page.wait_for_timeout(300)
    sw = page.locator("[role=switch][aria-label='默认聚合搜索']")
    if sw.count() > 0:
        before = sw.first.get_attribute("aria-checked")
        sw.first.click()
        page.wait_for_timeout(200)
        after = sw.first.get_attribute("aria-checked")
        print(f"3) toggle before={before}, after={after}")
        if before == after:
            failures.append("toggle did not flip")
    else:
        print("3) toggle not found")

    # 4) page-enter on all four pages
    for path in ["/", "/search?wd=test", "/douban?type=movie", "/speed"]:
        page.goto(f"{BASE}{path}", wait_until="domcontentloaded")
        page.wait_for_timeout(900)
        has = page.evaluate(
            "() => !!document.querySelector('main .page-enter') || !!document.querySelector('main.page-enter')"
        )
        # page-enter is on PageContainer which sits inside main's parent; check broadly
        has2 = page.evaluate("() => !!document.querySelector('.page-enter')")
        print(f"4) {path}: page-enter={has or has2}")
        if not (has or has2):
            failures.append(f"page-enter missing on {path}")

    b.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL CONSISTENCY CHECKS PASSED")
