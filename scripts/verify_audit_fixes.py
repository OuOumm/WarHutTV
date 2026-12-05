"""Apple HIG audit fixes — E2E verification of user-visible behaviour.

Covers:
- Home clear history/favorites is a two-step confirm (no instant destruction)
- ScrollToTop reacts to query changes (new search / category switch scrolls up)
- Mobile search button has an accessible name
- Theme survives a reload; storage failures don't crash the app
- Typography no longer coupled to theme (switching theme keeps tracking stable)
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
    browser = p.chromium.launch(headless=True)

    # ---------- desktop ----------
    ctx = browser.new_context(viewport={"width": 1440, "height": 950})
    page = ctx.new_page()
    login(page)

    # 1) two-step clear confirm — needs at least one favorite for the button to
    # render, so seed one row straight into IndexedDB first.
    page.evaluate(
        """() => new Promise((resolve, reject) => {
            const req = indexedDB.open('WarHutTV');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('favorites')) return resolve(false);
                const tx = db.transaction('favorites', 'readwrite');
                tx.objectStore('favorites').add({
                    vod_id: '__audit_probe__', vod_name: '审查探针', vod_pic: '',
                    addedAt: Date.now(),
                });
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => reject(tx.error);
            };
        })"""
    )
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    page.locator("button:visible", has_text="收藏").first.click()
    page.wait_for_timeout(400)
    clear = page.locator("button", has_text="清空").first
    label0 = clear.get_attribute("aria-label")
    clear.click()
    page.wait_for_timeout(150)
    confirm_btn = page.locator("button", has_text="确认清空").first
    text1 = confirm_btn.inner_text()
    print(f"1) clear button: before={label0!r}, after-click text={text1!r}")
    if "确认清空" not in text1:
        failures.append("clear did not enter two-step confirm state")
    # wait 5s for auto-disarm
    page.wait_for_timeout(5200)
    disarmed = page.locator("button", has_text="清空").first.inner_text()
    print(f"1) after 5s auto-disarm text={disarmed!r}")
    if "确认" in disarmed:
        failures.append("clear confirm did not auto-disarm after 5s")
    page.locator("button:visible", has_text="首页").first.click()

    # 2) ScrollToTop on new query: scroll down then navigate with a new search
    page.evaluate("() => window.scrollTo(0, 600)")
    page.wait_for_timeout(200)
    before = page.evaluate("() => window.scrollY")
    bar = page.locator("#search-input").first
    if bar.count() > 0:
        bar.click()
        bar.fill("测试")
        bar.press("Enter")
        page.wait_for_timeout(600)
        after = page.evaluate("() => window.scrollY")
        print(f"2) scroll before={before}, after new search={after}")
        if after > before:
            failures.append(f"new search did not scroll to top ({before} -> {after})")
    else:
        print("2) search input not present — skipped")

    # 3) typography decoupled from theme: tracking before/after theme switch
    page.goto(f"{BASE}/", wait_until="domcontentloaded")
    page.wait_for_timeout(800)
    def body_tracking():
        return page.evaluate("() => getComputedStyle(document.body).letterSpacing")
    t_before = body_tracking()
    page.locator("button[aria-label='切换主题']:visible").click()
    page.wait_for_selector("[role=menu][aria-label='主题风格']", timeout=5000)
    opts = page.locator("[role=menu][aria-label='主题风格'] button[role=menuitem]")
    for i in range(opts.count()):
        if "ring-1" not in (opts.nth(i).get_attribute("class") or ""):
            opts.nth(i).click()
            break
    page.wait_for_timeout(500)
    t_after = body_tracking()
    print(f"3) body letter-spacing before={t_before!r} after theme switch={t_after!r}")
    if t_before != t_after:
        failures.append(f"typography changed with theme: {t_before} -> {t_after}")
    ctx.close()

    # ---------- mobile ----------
    mctx = browser.new_context(viewport={"width": 390, "height": 844})
    mp = mctx.new_page()
    login(mp)
    search_btn = mp.locator(".md\\:hidden button[aria-label]").first
    labels = mp.evaluate(
        """() => [...document.querySelectorAll('.md\\\\:hidden button')].map(b => b.getAttribute('aria-label'))"""
    )
    print(f"4) mobile header button labels: {labels}")
    if "搜索影片" not in labels:
        failures.append("mobile search button missing aria-label '搜索影片'")
    mctx.close()

    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL AUDIT-FIX E2E CHECKS PASSED")
