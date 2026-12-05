"""Apple HIG polish round 2 — verify P1-P5 in a real browser.

P1 theme swap adds a temporary html.theme-transitioning class (eased palette)
P2 interactive controls carry a >=44px hit target (::after pseudo)
P3 prefers-reduced-transparency / prefers-contrast media queries exist
P4 capsule indicator uses critically-damped easing (no overshoot)
P5 play affordance: visible on touch, hover-gated on hover-capable devices
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
failures = []


def login(page):
    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(900)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click()
        page.wait_for_function("() => !document.querySelector('div[role=dialog]')", timeout=3000)
    page.wait_for_timeout(200)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 950})
    page = ctx.new_page()
    login(page)

    # ---------- P1: theme transition class ----------
    page.locator("button[aria-label='切换主题']:visible").click()
    page.wait_for_selector("[role=menu][aria-label='主题风格']", timeout=5000)
    # observe html class mutations so we don't depend on sampling timing
    page.evaluate(
        """() => {
            window.__clsLog = [];
            new MutationObserver(() => window.__clsLog.push(document.documentElement.className))
                .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        }"""
    )
    theme_before = page.evaluate("() => document.documentElement.dataset.theme")
    # the active option carries `ring-1`; click a different one
    options = page.locator("[role=menu][aria-label='主题风格'] button[role=menuitem]")
    clicked = False
    for i in range(options.count()):
        opt = options.nth(i)
        if "ring-1" not in (opt.get_attribute("class") or ""):
            opt.click()
            clicked = True
            break
    if not clicked and options.count() > 1:
        options.nth(1).click()
    page.wait_for_timeout(450)
    theme_after = page.evaluate("() => document.documentElement.dataset.theme")
    log = page.evaluate("() => window.__clsLog")
    appeared = any("theme-transitioning" in c for c in log)
    removed = "theme-transitioning" not in page.evaluate("() => document.documentElement.className")
    print(f"P1) theme {theme_before} -> {theme_after}; class appeared={appeared}, removed={removed}")
    if theme_before == theme_after:
        failures.append("P1: theme did not change on click")
    if not appeared:
        failures.append("P1: theme-transitioning class not applied on swap")
    if not removed:
        failures.append("P1: theme-transitioning class not removed after swap")

    # ---------- P2: touch target hit area (checked in the touch context below) ----------
    # On pointer-fine desktops the ::after is intentionally disabled so it can't
    # overlap adjacent sticky chrome; the 44px target is verified on touch.

    # ---------- P3: media query coverage ----------
    mq = page.evaluate(
        """() => {
            const found = { reducedTransparency: false, contrast: false };
            for (const sheet of document.styleSheets) {
                let rules; try { rules = sheet.cssRules; } catch { continue; }
                const walk = rs => { for (const r of rs) {
                    const t = r.cssText || '';
                    if (t.includes('prefers-reduced-transparency')) found.reducedTransparency = true;
                    if (t.includes('prefers-contrast')) found.contrast = true;
                    if (r.cssRules) walk(r.cssRules);
                }};
                walk(rules);
            }
            return found;
        }"""
    )
    print(f"P3) media queries = {mq}")
    if not mq["reducedTransparency"] or not mq["contrast"]:
        failures.append(f"P3: missing media query: {mq}")

    # ---------- P4: capsule indicator easing ----------
    # Find the capsule sliding indicator by its inline left/willChange style and
    # read its computed timing function (should be critically damped, no overshoot).
    capsule_ok = page.evaluate(
        """() => {
            // Find the capsule sliding indicator by its inline left/width style
            const el = [...document.querySelectorAll('div')].find(d => d.style.left && d.style.willChange === 'left, width');
            if (!el) return null;
            return getComputedStyle(el).transitionTimingFunction;
        }"""
    )
    print(f"P4) capsule timing = {capsule_ok}")
    if capsule_ok and "cubic-bezier(0.16, 1, 0.3, 1)" not in capsule_ok:
        failures.append(f"P4: unexpected capsule easing: {capsule_ok}")

    # ---------- P5: play overlay on hover-capable device ----------
    # desktop context has hover; overlay should be opacity 0 until card hover
    page.goto(f"{BASE}/", wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    ov = page.locator(".play-overlay").first
    if ov.count() > 0:
        opacity_plain = ov.evaluate("e => getComputedStyle(e).opacity")
        print(f"P5) desktop overlay opacity (no hover) = {opacity_plain}")
        if opacity_plain != "0":
            failures.append(f"P5: desktop overlay should hide without hover: {opacity_plain}")
    else:
        print("P5) no cards on home (no data) — skipping hover probe")

    ctx.close()

    # touch-only context (no hover) — overlay should be visible
    tctx = browser.new_context(viewport={"width": 1024, "height": 768}, has_touch=True, is_mobile=False)
    tpage = tctx.new_page()
    tpage.goto(f"{BASE}/login", wait_until="domcontentloaded")
    tpage.fill("#password-input", "warhut")
    tpage.click("button[type=submit]")
    tpage.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    tpage.wait_for_timeout(1200)
    td = tpage.locator("div[role=dialog]")
    if td.count() > 0:
        td.locator("button").last.click()
        tpage.wait_for_timeout(400)
    tov = tpage.locator(".play-overlay").first
    if tov.count() > 0:
        touch_opacity = tov.evaluate("e => getComputedStyle(e).opacity")
        hover = tpage.evaluate("() => window.matchMedia('(hover: hover) and (pointer: fine)').matches")
        print(f"P5) touch overlay opacity = {touch_opacity}, hover-capable = {hover}")
        if touch_opacity != "1":
            failures.append(f"P5: touch overlay should be visible: {touch_opacity}")
    else:
        print("P5) no cards on touch home — skipping")

    # ---------- P2 (touch context): 44px hit area ----------
    hit = tpage.evaluate(
        """() => {
            const btn = [...document.querySelectorAll("button.touch-target")]
                .find(b => b.offsetParent !== null);
            if (!btn) return null;
            const after = getComputedStyle(btn, '::after');
            return { w: after.width, h: after.height, display: after.display };
        }"""
    )
    print(f"P2) touch-target ::after (touch device) = {hit}")
    if not hit or hit.get("w") != "44px" or hit.get("h") != "44px" or hit.get("display") == "none":
        failures.append(f"P2: touch target not 44x44 on touch device: {hit}")
    tctx.close()
    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL HIG ROUND-2 CHECKS PASSED")
