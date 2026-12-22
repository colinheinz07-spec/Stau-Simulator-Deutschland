"""Smoke test of the actual offline map, including the dedicated solver."""
import math
import shutil
from playwright.sync_api import sync_playwright


def merc(lat, lon):
    return ((lon+180)*256/360, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)*128)


def exercise(browser, name, width, height):
    mobile = name == "phone"
    page = browser.new_page(viewport={"width": width, "height": height}, has_touch=mobile,
                            locale="de-DE", timezone_id="Europe/Berlin")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # All simulation assets must work without the external map tiles.
    page.route("https://**", lambda route: route.abort())
    page.set_default_timeout(20000)
    try:
        page.goto("http://127.0.0.1:8787/")
        page.wait_for_selector("canvas[data-fitted=yes]")
        page.wait_for_function('document.querySelector("#sim-toggle").title.includes("im Web Worker")')
        box = page.locator("#map canvas").first.bounding_box()
        # The same initial bounds as fit(CORRIDOR), test a real touch on A3.
        a, b = merc(50.15, 6.80), merc(51.06, 8.21)
        scale = min(max(150, box["width"]-42)/abs(a[0]-b[0]),
                    max(180, box["height"]-56)/abs(a[1]-b[1]))
        pt = merc(50.45367, 7.77734)
        x, y = [box[k]+box[dim]/2+(pt[i]-(a[i]+b[i])/2)*scale
                for i, (k, dim) in enumerate([("x", "width"), ("y", "height")])]
        (page.touchscreen.tap if mobile else page.mouse.click)(x, y)
        page.wait_for_selector("#detail-drawer.open #reference-row:visible")
        page.wait_for_function("""() => {
            const box = document.querySelector('#detail-drawer').getBoundingClientRect();
            return box.bottom <= innerHeight+1 && box.right <= innerWidth+1;
        }""")
        reference = page.locator("#detail-reference")
        print(name, page.locator("#detail-heading").inner_text(), reference.inner_text(),
              page.locator("#detail-capacity").inner_text(), flush=True)
        assert "Dernbach" in reference.inner_text() and "Kfz/Tag" in reference.inner_text()
        assert reference.evaluate("e => e.scrollWidth <= e.clientWidth+1")
        page.screenshot(path=f"map-{name}-details.png")
        page.locator("#close-drawer").click()
        page.locator("#sim-toggle").click()
        page.wait_for_function("document.querySelector('#sim-vehicles').innerText !== '0'")
        page.wait_for_function("document.querySelector('#sim-clock').innerText !== '0:00'")
        page.locator("#sim-toggle").click()
        print(name, page.locator("#map-status").inner_text(), flush=True)
        assert not errors, errors
    finally:
        print(name, page.locator("#sim-toggle").get_attribute("title"), errors, flush=True)
        page.screenshot(path=f"map-{name}.png")
        page.close()


with sync_playwright() as pw:
    chrome = pw.chromium.launch(executable_path=shutil.which("google-chrome"))
    for viewport in [("phone", 390, 844), ("desktop", 1440, 940)]:
        exercise(chrome, *viewport)
    chrome.close()
