"""
Bundles the built Vite app (dist/) into a single, 100% self-contained, zero-external-dependency,
single-click portable HTML file:
    ../Play Cozy Golf.html

Uses pure Python stdlib (no Pillow or external packages required).
"""
import glob
import os
import re
import sys

WEB_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ROOT_DIR = os.path.abspath(os.path.join(WEB_DIR, ".."))
DIST_DIR = os.path.join(WEB_DIR, "dist")
OUT_HTML = os.path.join(ROOT_DIR, "Play Cozy Golf.html")

FAVICON_DATA_URI = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
    "%3Crect width='64' height='64' rx='14' fill='%23112119'/%3E"
    "%3Cpath d='M20 50V14l24 8-24 8' fill='%23f2d16b'/%3E"
    "%3Ccircle cx='20' cy='14' r='4' fill='%237ef2a4'/%3E"
    "%3Crect x='16' y='48' width='32' height='4' rx='2' fill='%236fa882'/%3E%3C/svg%3E"
)


def verify_self_contained(html: str) -> None:
    urls = re.findall(r"https?://[^\s'\"<>\\)]+", html, flags=re.IGNORECASE)
    bad_urls = [
        u for u in urls
        if u.rstrip(".,;:!?`'\"/").lower() != "http://www.w3.org/2000/svg"
    ]
    forbidden = [
        ("assets/original", "legacy extracted asset path"),
        ("klepto", "external font klepto"),
        ("manu3", "external font manu3"),
        ('<link rel="stylesheet"', "external stylesheet link"),
        ("<script src=", "external script tag"),
    ]
    lower = html.lower()
    errors = [label for token, label in forbidden if token.lower() in lower]
    if bad_urls:
        errors.append(f"external URL(s): {', '.join(sorted(set(bad_urls))[:5])}")
    if "window.__COZY_GOLF_ASSETS__={};" not in html:
        errors.append("missing window.__COZY_GOLF_ASSETS__={}; marker")
    if "<style>" not in html or '<script type="module">' not in html:
        errors.append("missing inline <style> or <script type=\"module\">")
    if errors:
        raise RuntimeError(f"Self-contained check failed: {', '.join(errors)}")


def build_standalone_html() -> None:
    css_files = sorted(glob.glob(os.path.join(DIST_DIR, "assets", "*.css")))
    js_files = sorted(glob.glob(os.path.join(DIST_DIR, "assets", "*.js")))
    if not css_files or not js_files:
        raise RuntimeError("Missing dist/assets/*.css or *.js — run vite build first.")

    with open(css_files[0], "r", encoding="utf-8") as f:
        css_text = f.read()
    with open(js_files[0], "r", encoding="utf-8") as f:
        js_text = f.read()

    safe_css = re.sub(r"</style", r"<\\/style", css_text, flags=re.IGNORECASE)
    safe_js = re.sub(r"</script", r"<\\/script", js_text, flags=re.IGNORECASE)

    html = f"""<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#112119" />
    <meta name="description" content="Cozy Golf — design, play and manage your own golf resort. Modern stylized visuals and procedural audio, no external game assets." />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="mobile-web-app-capable" content="yes" />
    <link rel="icon" type="image/svg+xml" href="{FAVICON_DATA_URI}" />
    <title>Cozy Golf — Portable Edition</title>
    <style>{safe_css}</style>
  </head>
  <body>
    <div id="app" data-mode="modern">
      <canvas id="game-canvas"></canvas>
      <div id="hud-root"></div>
      <div id="modal-root"></div>
      <div id="toast-root"></div>
    </div>
    <script>window.__COZY_GOLF_ASSETS__={{}};</script>
    <script type="module">{safe_js}</script>
  </body>
</html>
"""

    verify_self_contained(html)

    with open(OUT_HTML, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)

    size_kb = os.path.getsize(OUT_HTML) / 1024
    print(f"Built standalone portable HTML: {OUT_HTML} ({size_kb:.1f} KB, 0 external dependencies)")


if __name__ == "__main__":
    try:
        build_standalone_html()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
