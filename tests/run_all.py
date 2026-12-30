# -*- coding: utf-8 -*-
"""Единый прогон всех проверок «Хеш-чекера». Код 0 — всё зелёное.

Запуск: python tests/run_all.py
Нужны: python (этот же), node (в PATH или переменная NODE), Chrome в стандартном месте.
"""
import os
import shutil
import subprocess
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.environ.get("NODE") or shutil.which("node") or "node"


def run(title, cmd, env=None):
    r = subprocess.run(cmd, cwd=BASE, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=600, env=env)
    tail = (r.stdout.strip().splitlines() or [""])[-1][:160]
    print(f"{'OK ' if r.returncode == 0 else 'СБОЙ'} {title} (код {r.returncode}) {tail}")
    if r.returncode != 0:
        print(r.stdout[-800:], r.stderr[-800:])
    return r.returncode == 0


def main():
    env = dict(os.environ, HERMES_PY=sys.executable)
    checks = [
        ("ядро против Python hashlib (66 значений)", [sys.executable, "tests/verify_hashes.py"], None),
        ("ядро в Node: все шесть алгоритмов", [NODE, "tests/run_hashes.js"], None),
        ("потоковый расчёт кусками (1020 значений)", [NODE, "tests/test_stream.js"], None),
        ("сборка версии одним файлом", [sys.executable, "сборка_один_файл.py"], None),
        ("интерфейс, многaфайловая версия", [NODE, "tests/ui_test_full.js", "index.html"], None),
        ("интерфейс, версия одним файлом", [NODE, "tests/ui_test_full.js", "dist/Хеш-чекер.html"], None),
        ("скорость: файл 20 МБ", [NODE, "tests/perf_test.js", "index.html", "20"], None),
        ("экран не замирает: файл 60 МБ", [NODE, "tests/ui_alive_test.js", "index.html", "60"], None),
        ("офлайн-режим (service worker)", [NODE, "tests/offline_test.js"], env),
    ]
    results = [(t, run(t, c, e)) for t, c, e in checks]
    bad = [t for t, ok in results if not ok]
    print("\nИТОГ:", "всё зелёное" if not bad else "дефекты: " + "; ".join(bad))
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
