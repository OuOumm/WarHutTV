"""Apple-HIG polish (P1-P3) end-to-end checks.

P1  background layers are static (no full-viewport looping motion)
P2  popovers anchor to their trigger (transform-origin) and animate in
P3  popovers play a symmetric exit before unmounting (not instant vanish)
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []


def dismiss(page):
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        btns = d.locator("button")
        if btns.count() > 0:
            btns.last.click()
            page.wait_for_timeout(500)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_context(viewport={"width": 1440, "height": 950}).new_page()

    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(1500)
    dismiss(page)

    # ---------- P1: background layers static ----------
    orb_anim = page.evaluate("() => getComputedStyle(document.querySelector('.orb-a')).animationName")
    glow_anim = page.evaluate("() => getComputedStyle(document.body, '::before').animationName")
    print(f"P1) orb animationName = {orb_anim!r}, body::before = {glow_anim!r}")
    if orb_anim != "none":
        failures.append(f"orb still animating: {orb_anim}")
    if glow_anim != "none":
        failures.append(f"body::before glow still animating: {glow_anim}")

    # ---------- P2 + P3: theme menu anchor / enter / exit ----------
    # The button exists in both the desktop top bar and the mobile header;
    # only one is visible at this viewport, so pick the visible one.
    theme_btn = page.locator("button[aria-label='切换主题']:visible")
    theme_btn.click()
    page.wait_for_selector("[role=menu][aria-label='主题风格']", timeout=5000)
    menu = page.locator("[role=menu][aria-label='主题风格']")
    cls = menu.get_attribute("class") or ""
    print(f"P2) menu classes include dropdown-in: {'dropdown-in' in cls}, origin-top-right: {'origin-top-right' in cls}")
    if "dropdown-in" not in cls:
        failures.append("menu missing dropdown-in enter class")
    if "origin-top-right" not in cls:
        failures.append("menu missing origin-top-right anchor")
    # the scale must originate at the trigger (top-right corner), not the centre.
    # transform-origin is expressed in the element's local (untransformed) box,
    # so compare against offsetWidth — getBoundingClientRect would report the
    # animation's scaled size mid-flight.
    origin_info = page.evaluate(
        """() => {
            const m = document.querySelector("[role=menu][aria-label='主题风格']");
            const [ox, oy] = getComputedStyle(m).transformOrigin.split(' ').map(parseFloat);
            return { ox, oy, layoutWidth: m.offsetWidth };
        }"""
    )
    print(f"P2) transform-origin = {origin_info}")
    anchored_right = abs(origin_info["ox"] - origin_info["layoutWidth"]) < 2
    anchored_top = origin_info["oy"] == 0
    if not (anchored_right and anchored_top):
        failures.append(f"menu origin not anchored top-right: {origin_info}")

    # close and catch the exit window (140ms) — element must still be mounted
    page.mouse.click(700, 500)  # click outside
    exit_state = page.evaluate(
        """() => {
            const m = document.querySelector("[role=menu][aria-label='主题风格']");
            return m ? { present: true, cls: m.className } : { present: false };
        }"""
    )
    print(f"P3) immediately after close: {exit_state}")
    if not exit_state.get("present"):
        failures.append("menu unmounted instantly — no exit animation window")
    elif "dropdown-out" not in exit_state.get("cls", ""):
        failures.append(f"menu closing but missing dropdown-out class: {exit_state.get('cls')}")

    page.wait_for_timeout(300)
    gone = page.locator("[role=menu][aria-label='主题风格']").count()
    print(f"P3) menu unmounted after exit window: {gone == 0}")
    if gone != 0:
        failures.append("menu never unmounted after exit")

    # ---------- P2 + P3: search history dropdown ----------
    # seed a search so history exists
    page.goto(f"{BASE}/search?wd=%E6%B5%8B%E8%AF%95", wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    dismiss(page)

    box = page.locator("#search-input").first
    box.click()
    page.wait_for_selector("#search-history", timeout=5000)
    dh_cls = page.locator("#search-history").get_attribute("class") or ""
    print(f"P2) search dropdown origin-top: {'origin-top' in dh_cls}, dropdown-in: {'dropdown-in' in dh_cls}")
    if "origin-top" not in dh_cls or "dropdown-in" not in dh_cls:
        failures.append("search dropdown missing origin-top / dropdown-in")

    # blur -> the input keeps the dropdown for a 120ms click-targeting delay,
    # then the exit animation runs for ~140ms. Sample inside that exit window.
    page.evaluate("() => document.querySelector('#search-input').blur()")
    page.wait_for_timeout(160)
    s_exit = page.evaluate(
        """() => {
            const d = document.querySelector('#search-history');
            return d ? { present: true, cls: d.className } : { present: false };
        }"""
    )
    print(f"P3) search dropdown during exit: {s_exit}")
    if not s_exit.get("present") or "dropdown-out" not in s_exit.get("cls", ""):
        failures.append(f"search dropdown exit not observed: {s_exit}")

    page.screenshot(path="shot-hig.png")
    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL CHECKS PASSED")
