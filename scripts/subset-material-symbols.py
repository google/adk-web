#!/usr/bin/env python3
# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     https://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Offline verifier and axis instancer for Material Symbols Rounded (Apache-2.0).

Instances `GRAD=0`, `wght=200..600`, `opsz=20..48` while preserving `FILL=0..1`
and `GSUB` `FeatureVariations` (`LookupType` 4 and 7) so every icon listed in
`src/styles/materialSymbolsSubset.ts` resolves with zero missing ligatures.

Usage:
    python3 scripts/subset-material-symbols.py --verify
    python3 scripts/subset-material-symbols.py --instance
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

UI_ROOT = Path(__file__).resolve().parents[1]
SUBSET_TS = UI_ROOT / "src/styles/materialSymbolsSubset.ts"
FONT_WOFF2 = UI_ROOT / "public/fonts/material-symbols/MaterialSymbolsRounded-Subset.woff2"


def read_wanted_names() -> list[str]:
    source = SUBSET_TS.read_text(encoding="utf-8")
    m = re.search(r"MATERIAL_SYMBOLS_SUBSET[^=]*=\s*\[([\s\S]*?)\];", source)
    if not m:
        raise RuntimeError(f"Could not locate MATERIAL_SYMBOLS_SUBSET in {SUBSET_TS}")
    return re.findall(r"'([a-z0-9_]+)'", m.group(1))


def collect_ligatures(tt: TTFont) -> set[str]:
    cmap = tt.getBestCmap() or {}
    rev_cmap = {v: chr(k) for k, v in cmap.items()}
    ligs: set[str] = set()
    if "GSUB" not in tt:
        return ligs
    for lk in tt["GSUB"].table.LookupList.Lookup:
        subtables = lk.SubTable
        if lk.LookupType == 7:
            subtables = [
                st.ExtSubTable
                for st in subtables
                if getattr(st, "ExtensionLookupType", 0) == 4
            ]
        elif lk.LookupType != 4:
            continue
        for st in subtables:
            for first, llist in st.ligatures.items():
                c0 = rev_cmap.get(first, "")
                for lig in llist:
                    word = c0 + "".join(rev_cmap.get(g, "") for g in lig.Component)
                    ligs.add(word)
    return ligs


def verify_font(font_path: Path) -> int:
    tt = TTFont(font_path)
    wanted = read_wanted_names()
    ligs = collect_ligatures(tt)
    missing = [name for name in wanted if name not in ligs]
    fv = getattr(tt["GSUB"].table, "FeatureVariations", None) if "GSUB" in tt else None
    family = tt["name"].getName(1, 3, 1, 0x409)
    axes = (
        [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in tt["fvar"].axes]
        if "fvar" in tt
        else []
    )
    print(f"Font: {font_path.name} ({font_path.stat().st_size:,} B), family={family}")
    print(f"Axes: {axes}, FeatureVariations={bool(fv)}")
    print(f"Ligatures: {len(wanted) - len(missing)}/{len(wanted)} present, missing={len(missing)}")
    if missing:
        print(f"ERROR: missing ligatures: {missing[:20]}", file=sys.stderr)
        return 1
    if not fv:
        print("ERROR: FeatureVariations (FILL=1) missing from GSUB", file=sys.stderr)
        return 1
    return 0


def instance_font(font_path: Path) -> int:
    tt = TTFont(font_path)
    instancer.instantiateVariableFont(
        tt,
        {"GRAD": 0, "wght": (200, 400, 600), "opsz": (20, 24, 48)},
        inplace=True,
        optimize=True,
    )
    tt.flavor = "woff2"
    tmp = font_path.with_suffix(".tmp.woff2")
    tt.save(tmp)
    rc = verify_font(tmp)
    if rc != 0:
        tmp.unlink(missing_ok=True)
        return rc
    tmp.replace(font_path)
    digest = hashlib.md5(font_path.read_bytes()).hexdigest()[:8]
    print(f"Updated {font_path} (md5[:8]={digest})")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--verify", action="store_true", help="Verify committed WOFF2 subset.")
    parser.add_argument("--instance", action="store_true", help="Instance GRAD=0 and verify.")
    parser.add_argument("--font", type=Path, default=FONT_WOFF2, help="Path to WOFF2 font.")
    args = parser.parse_args()
    if args.instance:
        return instance_font(args.font)
    return verify_font(args.font)


if __name__ == "__main__":
    sys.exit(main())
