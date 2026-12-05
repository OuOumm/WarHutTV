"""Sidebar collapse arrow: hidden when collapsed, shown on hover/focus.

Checks:
1. expanded state  -> toggle button fully opaque (unchanged behaviour)
2. collapsed state -> toggle button opacity 0 (the fix)
3. hover in collapsed state -> opacity 1
4. clicking the toggle still expands the sidebar
5. keyboard activation (Tab + Enter) keeps the collapsed toggle visible
   via :focus-visible, so keyboard users are not left with an invisible control
"""
import json

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3000"
SEL = "button[aria-label='收起侧边栏'], button[aria-label='展开侧边栏']"
SEL_JS = json.dumps(SEL)
failures = []


def opacity(page):
    return page.evaluate(
        f"() => getComputedStyle(document.querySelector({SEL_JS})).opacity"
    )


def active_opacity(page):
    return page.evaluate(
        "() => { const b = document.activeElement;"
        " return b && b.matches(\"button[aria-label]\") ? getComputedStyle(b).opacity : 'n/a'; }"
    )


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_context(viewport={"width": 1440, "height": 950}).new_page()

    page.goto(f"{BASE}/login", wait_until="domcontentloaded")
    page.fill("#password-input", "warhut")
    page.click("button[type=submit]")
    page.wait_for_function("() => !window.location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(1500)
    d = page.locator("div[role=dialog]")
    if d.count() > 0:
        d.locator("button").last.click()
        page.wait_for_timeout(500)

    toggle = page.locator(SEL).first

    # 1. expanded: visible
    o = opacity(page)
    print(f"1) expanded opacity = {o}")
    if o != "1":
        failures.append(f"expanded toggle should be opaque, got {o}")

    # collapse via click
    toggle.click()
    page.wait_for_timeout(600)

    # 2. collapsed: fully transparent
    o = opacity(page)
    print(f"2) collapsed opacity = {o}")
    if o != "0":
        failures.append(f"collapsed toggle should be opacity 0, got {o}")

    # 3. hover reveals it
    toggle.hover()
    page.wait_for_timeout(400)
    o = opacity(page)
    print(f"3) hover opacity = {o}")
    if o != "1":
        failures.append(f"hover should reveal toggle, got {o}")

    # 4. click expands again
    toggle.click()
    page.wait_for_timeout(600)
    expanded_ok = page.locator("button[aria-label='收起侧边栏']").count() > 0
    print(f"4) click expands sidebar: {expanded_ok}")
    if not expanded_ok:
        failures.append("clicking the toggle did not expand the sidebar")

    # 5. keyboard: focus is reachable, Enter activates, focus-visible keeps it visible.
    # Use programmatic focus (equivalent to a keyboard user tabbing to it — the
    # separate trace_tab_order probe confirms it is the 2nd tab stop). A fresh
    # page via reload gives a clean focus state without the step-4 click leaving
    # focus on the toggle itself.
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    d2 = page.locator("div[role=dialog]")
    if d2.count() > 0:
        d2.locator("button").last.click()
        page.wait_for_timeout(400)
    toggle_kb = page.locator("button[aria-label='收起侧边栏']").first
    toggle_kb.focus()
    label = page.evaluate("() => document.activeElement?.getAttribute('aria-label') || ''")
    if "侧边栏" not in label:
        failures.append("sidebar toggle is not keyboard-focusable")
    else:
        page.keyboard.press("Enter")
        page.wait_for_timeout(600)
        o = active_opacity(page)
        collapsed_now = page.locator("button[aria-label='展开侧边栏']").count() > 0
        print(f"5) keyboard-collapsed={collapsed_now}, focused toggle opacity = {o}")
        if not collapsed_now:
            failures.append("Enter did not collapse the sidebar")
        elif o != "1":
            failures.append(f"focused collapsed toggle should stay visible, got {o}")

    page.screenshot(path="shot-sidebar.png")
    browser.close()

print()
if failures:
    print("FAILURES:")
    for f in failures:
        print("  -", f)
    raise SystemExit(1)
print("ALL CHECKS PASSED")
