"""Home/Favorites tab toggle performance regression.

Regressions this guards against:
- conditional rendering destroying/rebuilding 1500+ DOM nodes per toggle
- display:none -> shown replaying ~88 entrance animations per switch
- per-toggle IndexedDB re-reads and cumulative long tasks

Both panels must stay mounted (hidden), entrance animations must play only once,
and repeated toggles must stay flat (~150-180ms, 0 long tasks, no animation replay).
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_context(viewport={"width": 1440, "height": 950}).new_page()
    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click()
        page.wait_for_function("() => !document.querySelector('div[role=dialog]')", timeout=3000)
    # Wait for real content (not just the skeleton) before sampling DOM counts —
    # otherwise a slow upstream makes the home panel look "unmounted" at ~300
    # nodes and the test false-fails. Falls back after 8s for empty accounts.
    try:
        page.wait_for_selector("main .card-base", timeout=8000)
    except Exception:
        pass
    page.wait_for_timeout(1000)  # let the first entrance finish + entrance-done land

    home_btn = page.locator("button:visible", has_text="首页").first
    fav_btn = page.locator("button:visible", has_text="收藏").first

    page.evaluate(
        """() => {
            window.__long = 0;
            try {
                new PerformanceObserver(list => {
                    for (const e of list.getEntries()) if (e.duration > 50) window.__long++;
                }).observe({ entryTypes: ['longtask'] });
            } catch {}
        }"""
    )

    durations = []
    dom_counts = []
    for i in range(8):
        target = fav_btn if i % 2 == 0 else home_btn
        t0 = page.evaluate("() => performance.now()")
        target.click()
        page.wait_for_timeout(120)
        t1 = page.evaluate("() => performance.now()")
        durations.append(t1 - t0)
        dom_counts.append(page.evaluate("() => document.querySelectorAll('*').length"))

    long_tasks = page.evaluate("() => window.__long")
    print(f"switch durations (ms): {[round(d) for d in durations]}")
    print(f"DOM node counts: {dom_counts}")
    print(f"long tasks: {long_tasks}")

    # Both panels mounted: DOM count must stay roughly constant, never collapse
    # to a tiny number (old code collapsed to 170 when only one panel rendered).
    if min(dom_counts) < 1000:
        failures.append(f"panels appear to unmount (min DOM nodes {min(dom_counts)})")
    # No runaway growth in toggle cost: last few should not be much worse than first.
    if durations[-1] > durations[0] * 1.6 + 30:
        failures.append(f"toggle cost grew: first={durations[0]:.0f}ms last={durations[-1]:.0f}ms")
    if long_tasks > 2:
        failures.append(f"cumulative long tasks while toggling: {long_tasks}")

    # Entrance animations must not replay: check right after a switch home.
    home_btn.click()
    page.wait_for_timeout(60)
    anims = page.evaluate(
        """() => {
            const running = document.getAnimations().filter(a => a.playState === 'running');
            return { count: running.length,
                     entrance: running.filter(a => a.animationName === 'cardEntrance' || a.animationName === 'contentFadeIn').length };
        }"""
    )
    print(f"animations running right after switch: {anims}")
    if anims["entrance"] > 0:
        failures.append(f"entrance animations replayed on tab switch: {anims['entrance']}")

    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL TAB PERFORMANCE CHECKS PASSED")
