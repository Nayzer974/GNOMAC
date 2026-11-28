#!/usr/bin/env python3
"""Compares screenshots of the shell with reference ones (docs/PLAN-AMELIORATIONS.md, 21).

    compare.py REF_DIR CANDIDATE_DIR [--masks masks.json] [--out DIFF_DIR] [--tolerance 24] [--max-fraction 0.0002]

A pixel differs when one of its colour channels is further than `tolerance` (0..255) from the reference: that absorbs the anti-aliasing and
the rounding of a GPU, not a colour or a position that changed. A picture fails when more than `max-fraction` of its pixels (the masked ones
left out) differ: 0.02 % by default, about 400 pixels of a 1920 x 1080 picture. Two renders of the same scene differ by 0 pixels on the machine the
references were made on (measured), and a text moved by 3 pixels differs by about 1 500: the limit sits between the two. `masks.json` maps a picture name to rectangles [x, y, w, h] that are ignored (a clock, a reading of the machine).
Every reference needs a candidate, and every candidate a reference (a new picture is refused until it is added on purpose). On a failure a
picture of the differences is written to --out: the reference dimmed, what differs in red, what is masked in blue.
`--redact FROM TO --masks m.json` copies pictures with their masked rectangles painted over (what --update writes as references).
Exit code: 0 all good, 1 a picture differs or is missing, 2 a usage error.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TOLERANCE = 24
MAX_FRACTION = 0.0002


def load(path):
    return np.asarray(Image.open(path).convert('RGB'), dtype=np.int16)


def mask_of(shape, rects):
    mask = np.zeros(shape[:2], dtype=bool)
    for x, y, w, h in rects:
        mask[max(0, y):max(0, y + h), max(0, x):max(0, x + w)] = True
    return mask


def compare(ref, cand, rects=(), tolerance=TOLERANCE, max_fraction=MAX_FRACTION):
    """-> {ok, reason, differing, fraction, box}; `ref` and `cand` are RGB arrays."""
    if ref.shape != cand.shape:
        return {'ok': False, 'reason': f'size {cand.shape[1]}x{cand.shape[0]} instead of {ref.shape[1]}x{ref.shape[0]}', 'differing': None, 'fraction': None, 'box': None}
    masked = mask_of(ref.shape, rects)
    differs = (np.abs(ref - cand).max(axis=2) > tolerance) & ~masked
    counted = ref.shape[0] * ref.shape[1] - int(masked.sum())
    differing = int(differs.sum())
    fraction = differing / counted if counted else 0.0
    box = None
    if differing:
        ys, xs = np.nonzero(differs)
        box = [int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]
    ok = fraction <= max_fraction
    return {'ok': ok, 'reason': '' if ok else f'{differing} pixels differ ({fraction:.2%}, more than {max_fraction:.2%})', 'differing': differing, 'fraction': fraction, 'box': box}


def diff_picture(ref, cand, rects=(), tolerance=TOLERANCE):
    out = (ref * 0.35).astype(np.uint8)
    if ref.shape == cand.shape:
        masked = mask_of(ref.shape, rects)
        differs = (np.abs(ref - cand).max(axis=2) > tolerance) & ~masked
        out[masked] = (0, 0, 120)
        out[differs] = (255, 40, 40)
    return Image.fromarray(out)


REDACTED = (24, 24, 28)


def redact_dir(src_dir, dst_dir, masks):
    """Copies the pictures with their masked rectangles painted over: a reference must not keep what the mask leaves out (a user name, a network)."""
    Path(dst_dir).mkdir(parents=True, exist_ok=True)
    for path in sorted(Path(src_dir).glob('*.png')):
        pixels = np.asarray(Image.open(path).convert('RGB')).copy()
        pixels[mask_of(pixels.shape, masks.get(path.stem, []))] = REDACTED
        Image.fromarray(pixels).save(Path(dst_dir) / path.name)
        print(f'redacted {path.stem} ({len(masks.get(path.stem, []))} masks)')


def run(ref_dir, cand_dir, masks, out_dir, tolerance, max_fraction):
    refs = {p.stem: p for p in sorted(Path(ref_dir).glob('*.png'))}
    cands = {p.stem: p for p in sorted(Path(cand_dir).glob('*.png'))}
    failed = 0
    for name, ref_path in refs.items():
        if name not in cands:
            print(f'FAIL {name}: no picture was taken (the scenario did not reach it)')
            failed += 1
            continue
        rects = masks.get(name, [])
        result = compare(load(ref_path), load(cands[name]), rects, tolerance, max_fraction)
        if result['ok']:
            print(f"ok   {name} ({result['differing']} of its pixels differ, limit {max_fraction:.2%})")
            continue
        failed += 1
        print(f"FAIL {name}: {result['reason']}" + (f" in {result['box']}" if result['box'] else ''))
        if out_dir:
            Path(out_dir).mkdir(parents=True, exist_ok=True)
            diff_picture(load(ref_path), load(cands[name]), rects, tolerance).save(Path(out_dir) / f'{name}-diff.png')
    for name in cands:
        if name not in refs:
            print(f'FAIL {name}: a picture with no reference (add it on purpose: tools/visual-check.sh --update)')
            failed += 1
    return 1 if failed else 0


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('ref_dir')
    parser.add_argument('candidate_dir')
    parser.add_argument('--redact', action='store_true', help='copy REF_DIR to CANDIDATE_DIR with the masked rectangles painted over, instead of comparing')
    parser.add_argument('--masks')
    parser.add_argument('--out')
    parser.add_argument('--tolerance', type=int, default=TOLERANCE)
    parser.add_argument('--max-fraction', type=float, default=MAX_FRACTION)
    args = parser.parse_args(argv)
    masks = json.load(open(args.masks)) if args.masks else {}
    if args.redact:
        redact_dir(args.ref_dir, args.candidate_dir, masks)
        return 0
    return run(args.ref_dir, args.candidate_dir, masks, args.out, args.tolerance, args.max_fraction)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
