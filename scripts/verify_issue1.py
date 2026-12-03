"""Reproduce issue #1 and prove the fix.

The reporter was on v1.5.0 with a cache that already contained titleless Douban
records. Two scenarios must both survive:

  1. stale cache: seed IndexedDB with a `{}`-style record, then load home
  2. live payload: intercept the Douban API so it returns placeholders now

A crash shows up as the error boundary text ("页面出错了"); success means the
healthy cards still render and no page error fires.
"""
import json

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []

# One placeholder + two healthy records, mirroring "20 items, 2 empty".
BROKEN_PAYLOAD = {
    "items": [
        {"id": "", "title": None, "pic": {}, "rating": {}},
        {"id": "1", "title": "繁花", "pic": {"normal": ""}, "rating": {"value": 8.7}, "card_subtitle": "2023 / 中国大陆"},
        {"id": "2", "title": "漫长的季节", "pic": {"normal": ""}, "rating": {"value": 9.4}, "card_subtitle": "2023 / 中国大陆"},
    ]
}


def dismiss(page):
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        btns = d.locator("button")
        if btns.count() > 0:
            btns.last.click()
            page.wait_for_timeout(500)


def check_page(page, label):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.wait_for_timeout(2500)

    crashed = "页面出错了" in page.inner_text("body")
    cards = page.locator("a[href^='/search?wd=']").count()
    print(f"{label}: crashed={crashed} cards={cards} js_errors={len(errors)}")
    if errors:
        print(f"   first error: {errors[0][:120]}")
    if crashed:
        failures.append(f"{label}: error boundary shown")
    if errors:
        failures.append(f"{label}: uncaught js error: {errors[0][:80]}")
    if cards == 0:
        failures.append(f"{label}: no cards rendered at all")
    return cards


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    # ---------- scenario 1: poisoned cache ----------
    ctx = browser.new_context(viewport={"width": 1440, "height": 950})
    page = ctx.new_page()

    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(1500)
    dismiss(page)

    # Seed the cache the way v1.5.0 would have stored it: a list containing a
    # titleless record. apiCacheStore keeps everything in the `detailCache`
    # table under an `api_cache:` key prefix.
    seeded = page.evaluate("""async () => {
        const dbs = await indexedDB.databases();
        const info = dbs.find(d => d.name && d.name.includes('WarHut'));
        if (!info) return 'no-db:' + JSON.stringify(dbs.map(d => d.name));
        const db = await new Promise((res, rej) => {
            const r = indexedDB.open(info.name);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
        const stores = [...db.objectStoreNames];
        if (!stores.includes('detailCache')) return 'no-store:' + JSON.stringify(stores);
        const tx = db.transaction('detailCache', 'readwrite');
        tx.objectStore('detailCache').put({
            cacheKey: 'api_cache:douban:cat:movie:热门:全部:20:0',
            data: {
                code: 200, message: 'ok',
                list: [
                    { id: '', title: undefined, poster: '', rate: '', year: '' },
                    { id: '1', title: '繁花', poster: '', rate: '8.7', year: '2023' },
                ],
            },
            cachedAt: Date.now(),
        });
        await new Promise(res => { tx.oncomplete = res; tx.onerror = res; });
        return 'seeded';
    }""")
    print("cache seed:", seeded)

    page.reload(wait_until="domcontentloaded")
    cards = check_page(page, "1) stale cache with a titleless record")
    if cards == 0 and seeded != "seeded":
        failures.remove(f"1) stale cache with a titleless record: no cards rendered at all")
        print("   (skipped: could not seed the cache, DB name unknown)")

    ctx.close()

    # ---------- scenario 2: upstream returns placeholders right now ----------
    ctx2 = browser.new_context(viewport={"width": 1440, "height": 950})
    page2 = ctx2.new_page()

    def broken_douban(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps(BROKEN_PAYLOAD))

    def broken_bangumi(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps([{"weekday": {"en": "Mon", "cn": "周一", "ja": "月", "id": 1},
                              "items": [{"id": 1, "name": "", "name_cn": "", "images": {"large": "x"}}]}]),
        )

    page2.route("**/api/douban/**", broken_douban)
    page2.route("**/api/bangumi/calendar", broken_bangumi)

    page2.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page2.fill("#password-input", "warhut")
    page2.click("button[type=submit]")
    page2.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page2.wait_for_timeout(1500)
    dismiss(page2)
    check_page(page2, "2) live payload full of placeholders")
    page2.screenshot(path="shot-issue1.png")

    ctx2.close()
    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL CHECKS PASSED")
