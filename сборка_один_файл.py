# -*- coding: utf-8 -*-
"""Сборка версии «одним файлом»: hash.js и иконка встраиваются в index.html.

Зачем: на телефоне не нужно распаковывать архив и держать 5 файлов рядом — один .html
открывается сам по себе. Service worker в этой версии не нужен (офлайн и так: всё внутри).

Запуск: python сборка_один_файл.py
"""
import base64
import os
import re

BASE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(BASE, "dist")


def main():
    os.makedirs(DIST, exist_ok=True)
    html = open(os.path.join(BASE, "index.html"), encoding="utf-8").read()
    js = open(os.path.join(BASE, "hash.js"), encoding="utf-8").read()
    svg = open(os.path.join(BASE, "icon.svg"), encoding="utf-8").read()

    # 1. hash.js внутрь страницы
    assert '<script src="hash.js"></script>' in html, "не найден тег подключения hash.js"
    html = html.replace('<script src="hash.js"></script>', "<script>\n" + js + "\n</script>")

    # 2. манифест убираем, иконку кладём data-URI
    html = re.sub(r'\s*<link rel="manifest"[^>]*>', "", html)
    icon_uri = "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("ascii")
    html = re.sub(r'<link rel="icon"[^>]*>',
                  '<link rel="icon" href="' + icon_uri + '" type="image/svg+xml">', html)

    # 2б. фоновая картинка (баннер Canva) — внутрь страницы data-URI
    if '<img class="hero-art" src="hero.jpg"' in html:
        jpg = open(os.path.join(BASE, "hero.jpg"), "rb").read()
        hero_uri = "data:image/jpeg;base64," + base64.b64encode(jpg).decode("ascii")
        html = html.replace('<img class="hero-art" src="hero.jpg"',
                            '<img class="hero-art" src="' + hero_uri + '"')
        assert 'src="hero.jpg"' not in html, "баннер не встроился"

    # 3. регистрацию service worker убираем: в одном файле кэшировать нечего
    sw_block = re.search(r"\n  // --- Офлайн-кэш.*?\n  \}\n", html, re.S)
    assert sw_block, "не найден блок регистрации service worker"
    html = html[:sw_block.start()] + "\n" + html[sw_block.end():]

    out = os.path.join(DIST, "Хеш-чекер.html")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    print("собрано:", out, os.path.getsize(out), "байт")
    assert "src=\"hash.js\"" not in html
    assert "serviceWorker" not in html
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
