#!/usr/bin/env python3
"""Tests of tools/visual/compare.py on pictures made here: nothing needs a shell."""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'visual'))
import compare  # noqa: E402

failed = 0


def check(label, cond, detail=''):
    global failed
    print(('ok   ' if cond else f'FAIL {detail} ') + label)
    failed += 0 if cond else 1


rng = np.random.default_rng(1)
base = rng.integers(0, 200, size=(200, 300, 3)).astype(np.int16)

# identical, and small noise (anti-aliasing, a GPU's rounding): good
check('identical pictures are good', compare.compare(base, base.copy())['ok'])
noisy = np.clip(base + rng.integers(-10, 11, size=base.shape), 0, 255).astype(np.int16)
check('noise below the tolerance is good', compare.compare(base, noisy)['ok'])

# a block that changed colour: 40 x 30 of 300 x 200 = 2 % of the picture
changed = base.copy()
changed[50:80, 100:140] = (255, 0, 0)
result = compare.compare(base, changed)
check('a block that changed is refused', not result['ok'] and result['differing'] > 0, str(result))
check('and it says where (the box of the difference)', result['box'] == [100, 50, 40, 30], str(result['box']))
check('a masked block is not counted', compare.compare(base, changed, [[100, 50, 40, 30]])['ok'])
check('a mask that covers only part of it is not enough', not compare.compare(base, changed, [[100, 50, 20, 30]])['ok'])
check('a mask may reach past the edge', compare.compare(base, changed, [[90, 40, 400, 400]])['ok'])

# a little change under the limit is good, over it is not (the limit is 0.02 %: 12 pixels of these 60 000)
few = base.copy()
few[0, 0:10] = (255, 255, 255)           # 10 pixels: 0.017 %
check('a few pixels under the limit are good', compare.compare(base, few)['ok'])
more = base.copy()
more[0, 0:30] = (255, 255, 255)          # 30 pixels: 0.05 %
check('more pixels than the limit are refused', not compare.compare(base, more)['ok'])
check('the limit can be changed', compare.compare(base, more, max_fraction=0.01)['ok'])
check('the tolerance can be changed', compare.compare(base, noisy, tolerance=3)['ok'] is False)

# a shift by one pixel of a sharp picture is a difference (a layout that moved), and a colour channel counts
edge = np.zeros((100, 100, 3), dtype=np.int16)
edge[:, 50:] = 255
shifted = np.roll(edge, 3, axis=1)
check('a edge that moved by 3 pixels is seen', not compare.compare(edge, shifted, max_fraction=0.001)['ok'])
tint = edge.copy()
tint[:, :, 2] = 0
check('a channel that changed alone is seen', not compare.compare(edge, tint)['ok'])
check('the default limit is 0.02 %', compare.MAX_FRACTION == 0.0002)
check('another size is refused with the sizes', 'size' in compare.compare(base, base[:100])['reason'])

# the command: a directory of references and one of pictures
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    (tmp / 'ref').mkdir(); (tmp / 'new').mkdir()
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'ref' / 'a.png')
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'ref' / 'b.png')
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'new' / 'a.png')
    run = lambda *extra: subprocess.run([sys.executable, str(HERE / 'visual' / 'compare.py'), str(tmp / 'ref'), str(tmp / 'new'), *extra], capture_output=True, text=True)
    r = run()
    check('a reference with no picture fails', r.returncode == 1 and 'FAIL b' in r.stdout, r.stdout)
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'new' / 'b.png')
    r = run()
    check('every reference matched: good', r.returncode == 0, r.stdout)
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'new' / 'c.png')
    r = run()
    check('a picture with no reference fails (it is added on purpose)', r.returncode == 1 and 'no reference' in r.stdout, r.stdout)
    (tmp / 'new' / 'c.png').unlink()
    Image.fromarray(changed.astype(np.uint8)).save(tmp / 'new' / 'b.png')
    r = run('--out', str(tmp / 'diff'))
    check('a changed picture fails and writes the picture of the differences', r.returncode == 1 and (tmp / 'diff' / 'b-diff.png').exists(), r.stdout)
    (tmp / 'masks.json').write_text('{"b": [[100, 50, 40, 30]]}')
    r = run('--masks', str(tmp / 'masks.json'))
    check('the masks file is honoured', r.returncode == 0, r.stdout)

# redacting: the masked rectangle is painted over, the rest is untouched
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    (tmp / 'from').mkdir()
    Image.fromarray(base.astype(np.uint8)).save(tmp / 'from' / 'a.png')
    (tmp / 'masks.json').write_text('{"a": [[10, 20, 30, 40]]}')
    r = subprocess.run([sys.executable, str(HERE / 'visual' / 'compare.py'), '--redact', str(tmp / 'from'), str(tmp / 'to'), '--masks', str(tmp / 'masks.json')], capture_output=True, text=True)
    out = np.asarray(Image.open(tmp / 'to' / 'a.png').convert('RGB')).astype(np.int16)
    check('redact: the command succeeds', r.returncode == 0, r.stdout + r.stderr)
    check('redact: the masked rectangle is flat', (out[20:60, 10:40] == out[20, 10]).all() and not (base[20:60, 10:40] == out[20, 10]).all())
    outside = np.ones(base.shape[:2], dtype=bool)
    outside[20:60, 10:40] = False
    check('redact: everything else is untouched', (out[outside] == base[outside]).all())
    check('redact: a redacted reference still matches a candidate through the same mask', compare.compare(out, base, [[10, 20, 30, 40]])['ok'])

print('visual compare tests passed' if not failed else f'{failed} visual compare test(s) FAILED')
sys.exit(1 if failed else 0)
