"""Независимая сверка ядра хешей: Node-прогон против hashlib/zlib (Python).

Запуск: python tests/verify_hashes.py
Код возврата 0 — все 78 значений (10 текстов + бинарный блок) × 6 алгоритмов совпали.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import zlib
from pathlib import Path

КОРЕНЬ = Path(__file__).resolve().parents[1]
ВХОДЫ = [
    b"",
    "abc".encode(),
    "Привет, мир".encode(),
    b"a" * 55,
    b"a" * 56,
    b"a" * 64,
    b"a" * 1000,
    b"The quick brown fox jumps over the lazy dog",
    b"0123456789" * 1000,
    "ё".encode() * 777,
    bytes(range(256)),
]


def main() -> int:
    node = subprocess.run(["node", str(КОРЕНЬ / "tests" / "run_hashes.js")],
                          capture_output=True, text=True, encoding="utf-8")
    if node.returncode != 0:
        print("МОДУЛЬ УПАЛ:", node.stderr[-800:])
        return 1
    got = json.loads(node.stdout)
    if len(got) != len(ВХОДЫ):
        print(f"строк {len(got)}, ожидалось {len(ВХОДЫ)}")
        return 1

    ошибок = 0
    проверено = 0
    for data, row in zip(ВХОДЫ, got):
        ожидание = {
            "md5": hashlib.md5(data).hexdigest(),
            "sha1": hashlib.sha1(data).hexdigest(),
            "sha256": hashlib.sha256(data).hexdigest(),
            "sha384": hashlib.sha384(data).hexdigest(),
            "sha512": hashlib.sha512(data).hexdigest(),
            "crc32": format(zlib.crc32(data) & 0xFFFFFFFF, "08x"),
        }
        for algo, want in ожидание.items():
            проверено += 1
            if row.get(algo) != want:
                ошибок += 1
                print(f"РАЗНО {algo} на {row['input']!r}: JS={row.get(algo)} PY={want}")
        if row["lenBytes"] != len(data):
            ошибок += 1
            print(f"длина байт не совпала: {row['input']!r}")

    print(f"проверено значений: {проверено}, расхождений: {ошибок}")
    print("ИТОГ:", "ОК" if ошибок == 0 else "ЕСТЬ ДЕФЕКТЫ")
    return 0 if ошибок == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
