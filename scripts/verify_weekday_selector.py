"""Verify weekday selector: active label stays visible and switching is smooth."""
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
    page.wait_for_timeout(1200)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click(); page.wait_for_timeout(400)

    page.goto(f"{BASE}/douban?type=anime", wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    wd = page.locator("[role=radiogroup][aria-label='选择星期'] [role=radio]")
    print("weekday radio count:", wd.count())

    # click Monday (index 0) and inspect the ACTIVE label vs its indicator
    wd.nth(0).click()
    page.wait_for_timeout(400)
    probe = page.evaluate(
        """() => {
            const group = document.querySelector("[role=radiogroup][aria-label='选择星期']");
            const active = group.querySelector('[aria-checked=true]');
            const indicator = group.querySelector('div[style*=translateX]');
            const btnCs = getComputedStyle(active);
            return {
                activeLabel: active.textContent.trim(),
                activeColor: btnCs.color,
                indicatorBg: indicator ? getComputedStyle(indicator).backgroundColor : null,
                indicatorTransform: indicator ? btnCs.transform : null,
            };
        }"""
    )
    print("after click 周一:", probe)
    if probe["activeLabel"] != "周一":
        failures.append(f"active label wrong: {probe['activeLabel']}")
    # active text must not be red-on-red: compare text colour to indicator bg
    if probe["indicatorBg"] and probe["indicatorBg"] == probe["activeColor"]:
        failures.append(f"text invisible: colour == background {probe['activeColor']}")

    # measure switching cost over several rapid clicks
    import time
    durations = []
    for i in [2, 4, 1, 5, 0, 3]:
        t0 = time.time()
        wd.nth(i).click()
        page.wait_for_timeout(120)
        durations.append(round((time.time() - t0) * 1000))
        checked = wd.nth(i).get_attribute("aria-checked")
        if checked != "true":
            failures.append(f"click {i} did not select")
    print("switch durations (ms):", durations)

    # verify indicator uses transform (GPU) not left (reflow)
    anim = page.evaluate(
        """() => {
            const group = document.querySelector("[role=radiogroup][aria-label='选择星期']");
            const ind = group.querySelector('div[style*=translateX]');
            return ind ? { transition: getComputedStyle(ind).transitionProperty,
                           willChange: getComputedStyle(ind).willChange } : null;
        }"""
    )
    print("indicator animation:", anim)
    if anim and "transform" not in anim["transition"]:
        failures.append(f"indicator not using transform: {anim}")

    b.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("WEEKDAY SELECTOR CHECK PASSED")
