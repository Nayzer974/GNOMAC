#!/usr/bin/env python3
"""Tests of tools/perf/check.py on logs written here: nothing needs a shell."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'perf'))
import check  # noqa: E402

failed = 0


def ok(label, cond, detail=''):
    global failed
    print(('ok   ' if cond else f'FAIL {detail} ') + label)
    failed += 0 if cond else 1


LOG = """
GNOME Shell-Message: 19:44:04: GNOMAC startup: 24 modules built in 598 ms, longest block 56 ms
GNOME Shell-Message: 19:44:50: GNOMAC-SMOKE: PERF idle_cpu_pct 1.25
GNOME Shell-Message: 19:44:50: GNOMAC-SMOKE: PERF idle_frames_per_s 0.07
GNOME Shell-Message: 19:45:30: GNOMAC-SMOKE: PERF idle_cpu_pct 1.31
GNOME Shell-Message: 19:45:31: GNOMAC-SMOKE: PERF rss_growth_mb -3.5
GNOME Shell-Message: 19:45:31: GNOMAC-SMOKE: a line that is not a measure PERFECT 12
"""
m = check.parse(LOG)
ok('PERF lines are read', m['idle_frames_per_s'] == 0.07 and m['rss_growth_mb'] == -3.5, str(m))
ok('the last value of a metric wins', m['idle_cpu_pct'] == 1.31)
ok('the start-up line is read', (m['startup_modules'], m['startup_ms'], m['startup_longest_block_ms']) == (24, 598, 56), str(m))
ok('nothing else is taken for a measure', set(m) == {'idle_cpu_pct', 'idle_frames_per_s', 'rss_growth_mb', 'startup_modules', 'startup_ms', 'startup_longest_block_ms'}, str(set(m)))
ok('an empty log has no measures', check.parse('') == {})

limits = {'idle_cpu_pct': {'max': 2.5}, 'startup_ms': {'max': 1500}, 'startup_modules': {'min': 20}, 'locked_cpu_pct': {'max': 3.0}}
rows = {r['name']: r for r in check.evaluate(limits, m)}
ok('under the limit is good', rows['idle_cpu_pct']['ok'] and rows['startup_ms']['ok'])
ok('a minimum is judged too', rows['startup_modules']['ok'])
ok('a limited metric that was not measured FAILS (silence is not a pass)', not rows['locked_cpu_pct']['ok'] and rows['locked_cpu_pct']['note'] == 'NOT MEASURED')
ok('a measure with no limit is shown, not judged', rows['idle_frames_per_s']['ok'] and rows['idle_frames_per_s']['note'] == 'no limit')
over = {r['name']: r for r in check.evaluate({'idle_cpu_pct': {'max': 1.0}}, m)}
ok('over the limit fails and says so', not over['idle_cpu_pct']['ok'] and over['idle_cpu_pct']['note'] == 'over 1.0')
ok('exactly at the limit is good', check.evaluate({'idle_cpu_pct': {'max': 1.31}}, m)[0]['ok'])
under = check.evaluate({'startup_modules': {'min': 30}}, m)[0]
ok('under a minimum fails', not under['ok'] and under['note'] == 'under 30')
ok('a negative growth is fine', check.evaluate({'rss_growth_mb': {'max': 5}}, m)[0]['ok'])
ok('the table says which one failed', 'FAIL idle_cpu_pct' in check.render(check.evaluate({'idle_cpu_pct': {'max': 1.0}}, m), {}))

with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    (tmp / 'log').write_text(LOG)
    (tmp / 'good.json').write_text(json.dumps({'limits': {'idle_cpu_pct': {'max': 2.5, 'unit': '%'}}}))
    (tmp / 'bad.json').write_text(json.dumps({'limits': {'idle_cpu_pct': {'max': 1.0, 'unit': '%'}}}))
    run = lambda budget: subprocess.run([sys.executable, str(HERE / 'perf' / 'check.py'), str(tmp / 'log'), str(tmp / budget)], capture_output=True, text=True)
    ok('the command: within the budget exits 0', run('good.json').returncode == 0)
    r = run('bad.json')
    ok('the command: over the budget exits 1 and names it', r.returncode == 1 and 'FAIL idle_cpu_pct' in r.stdout, r.stdout)
    ok('the command: no arguments is a usage error', subprocess.run([sys.executable, str(HERE / 'perf' / 'check.py')], capture_output=True, text=True).returncode == 2)

print('perf check tests passed' if not failed else f'{failed} perf check test(s) FAILED')
sys.exit(1 if failed else 0)
