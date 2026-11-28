#!/usr/bin/env python3
"""Compares the measures of tools/probes/perf-budget.js (and the start-up line of the extension) with the limits of tools/perf-budget.json.

    check.py LOG BUDGET.json

The probe writes `PERF name value` lines; the extension writes `GNOMAC startup: N modules built in X ms, longest block Y ms`. Both are read
from the log of the test session. Every metric that has a limit MUST have been measured (a probe that stopped early fails, it does not pass by
silence); a measure without a limit is shown, not judged. Exit code: 0 within budget, 1 over budget or not measured, 2 a usage error.
"""
import json
import re
import sys

PERF = re.compile(r'PERF (\w+) (-?[0-9]+(?:\.[0-9]+)?)')
STARTUP = re.compile(r'GNOMAC startup: (\d+) modules built in (\d+) ms, longest block (\d+) ms')


def parse(text):
    """-> {metric: value} from the log text. The last value of a metric wins (a probe may write it again)."""
    metrics = {name: float(value) for name, value in PERF.findall(text)}
    found = STARTUP.findall(text)
    if found:
        modules, built, longest = found[-1]
        metrics.update({'startup_modules': float(modules), 'startup_ms': float(built), 'startup_longest_block_ms': float(longest)})
    return metrics


def evaluate(limits, metrics):
    """-> [{name, value, max, min, ok, note}] for every limited metric, then every measure that has no limit."""
    rows = []
    for name, rule in limits.items():
        value = metrics.get(name)
        high = rule.get('max')
        low = rule.get('min')
        if value is None:
            rows.append({'name': name, 'value': None, 'max': high, 'min': low, 'ok': False, 'note': 'NOT MEASURED'})
            continue
        ok = (high is None or value <= high) and (low is None or value >= low)
        note = '' if ok else (f'over {high}' if high is not None and value > high else f'under {low}')
        rows.append({'name': name, 'value': value, 'max': high, 'min': low, 'ok': ok, 'note': note})
    for name, value in metrics.items():
        if name not in limits:
            rows.append({'name': name, 'value': value, 'max': None, 'min': None, 'ok': True, 'note': 'no limit'})
    return rows


def render(rows, limits):
    lines = []
    for row in rows:
        unit = limits.get(row['name'], {}).get('unit', '')
        value = 'n/a' if row['value'] is None else f"{row['value']:g}"
        bound = f"max {row['max']:g}" if row['max'] is not None else (f"min {row['min']:g}" if row['min'] is not None else '')
        lines.append(f"{'ok  ' if row['ok'] else 'FAIL'} {row['name']:<28} {value:>8} {unit:<6} {bound:<10} {row['note']}".rstrip())
    return '\n'.join(lines)


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    text = open(argv[0], errors='replace').read()
    limits = json.load(open(argv[1]))['limits']
    rows = evaluate(limits, parse(text))
    print(render(rows, limits))
    return 0 if all(row['ok'] for row in rows) else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
