// lib/sysinfo.js: what the machine says about itself, parsed (pure functions).
// Run: node tools/test-sysinfo.mjs
import {parseDefaultGateway, parseNmcliActive, parsePing, busiestInterface, countListening, cpuPercent, dayOfYear, firewallState, hexMatrix, parseBattery, vpnInterfaces, formatBytes, formatRate, formatUptime, litCells, memPercent, netRates, parseCpuStat, parseMeminfo, parseNetDev,
    parseOsRelease, parseProcStat, parseUptime, sparkline, topProcesses} from '../extension/gnomac@nayzer974.github.io/lib/sysinfo.js';

let failed = 0;
const check = (label, ok, detail = '') => {
    if (!ok)
        failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
};

const a = parseCpuStat('cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4');
const b = parseCpuStat('cpu  200 0 100 850 50 0 0 0 0 0');
check('cpu: parsed, idle includes iowait', a.total === 1000 && a.idle === 850, JSON.stringify(a));
check('cpu: 150 busy of 200 jiffies is 75 %', cpuPercent(a, b) === 75, String(cpuPercent(a, b)));
check('cpu: no baseline or no time gives null, not 0', cpuPercent(null, b) === null && cpuPercent(a, a) === null && parseCpuStat('nonsense') === null);

const mi = parseMeminfo('MemTotal:       32000000 kB\nMemFree:  1000 kB\nMemAvailable:   12000000 kB\nSwapTotal: 4000 kB\nSwapFree: 4000 kB\n');
check('meminfo: bytes, and the used share', mi.total === 32000000 * 1024 && memPercent(mi) === 63, String(memPercent(mi)));
check('meminfo: missing lines give null', parseMeminfo('MemTotal: 5 kB') === null && memPercent(null) === null);

const dev = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 5000 10 0 0 0 0 0 0 5000 10 0 0 0 0 0 0
 wlan0: 1000000 100 0 0 0 0 0 0 200000 80 0 0 0 0 0 0
  tun0: 999 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0
docker0: 5 1 0 0 0 0 0 0 5 1 0 0 0 0 0 0
`;
const n1 = parseNetDev(dev);
check('net: only the physical-looking interfaces', Object.keys(n1).join() === 'wlan0' && n1.wlan0.rx === 1000000 && n1.wlan0.tx === 200000, JSON.stringify(n1));
const n2 = {wlan0: {rx: 3000000, tx: 400000}};
const r = netRates(n1, n2, 2);
check('net: bytes per second between two samples', r.rx === 1000000 && r.tx === 100000, JSON.stringify(r));
check('net: a counter that went back (reconnect) is 0, not negative', netRates(n2, n1, 1).rx === 0 && netRates(null, n1, 1) === null && netRates(n1, n2, 0) === null);
check('net: the busiest interface', busiestInterface({a: {rx: 1, tx: 1}, b: {rx: 50, tx: 3}}) === 'b' && busiestInterface({}) === '');

check('uptime: seconds, then 05:18 and 2J 05:18', parseUptime('19080.55 100000.1') === 19080 && formatUptime(19080) === '05:18' && formatUptime(2 * 86400 + 19080) === '2J 05:18' && formatUptime(null) === '—');
check('os-release: the pretty name', parseOsRelease('NAME="CachyOS Linux"\nPRETTY_NAME="CachyOS"\n') === 'CachyOS' && parseOsRelease('NAME=Arch\n') === 'Arch' && parseOsRelease('') === '');
check('rates read like the network does', formatRate(0) === '0 B/S' && formatRate(1536) === '1.5 KB/S' && formatRate(14.8e6) === '14.8 MB/S' && formatRate(250e6) === '250 MB/S' && formatRate(null) === '—');
check('sizes in decimal French units', formatBytes(182e9) === '182 GO' && formatBytes(1.5e9) === '1.5 GO' && formatBytes(999) === '999 O' && formatBytes(undefined) === '—');

check('process stat: a name with spaces and parentheses', (() => {
    const p = parseProcStat('4242 (Web Content (2)) S 1 4242 4242 0 -1 4194560 100 0 0 0 150 50 0 0 20 0 5 0 100 1000 100');
    return p.pid === 4242 && p.name === 'Web Content (2)' && p.ticks === 200;
})());
check('process stat: garbage gives null', parseProcStat('x') === null && parseProcStat('1 (a) S') === null);
const prev = new Map([[1, {name: 'firefox', ticks: 100}], [2, {name: 'nmap', ticks: 10}], [3, {name: 'firefox', ticks: 50}], [4, {name: 'idle', ticks: 5}]]);
const next = new Map([[1, {name: 'firefox', ticks: 160}], [2, {name: 'nmap', ticks: 40}], [3, {name: 'firefox', ticks: 70}], [4, {name: 'idle', ticks: 5}], [5, {name: 'new', ticks: 999}]]);
const top = topProcesses(prev, next, 800, 8, 3);
check('processes: share of the whole machine, same names added, a new process ignored, sorted', JSON.stringify(top) === '[{"name":"firefox","pct":10},{"name":"nmap","pct":4},{"name":"idle","pct":0}]', JSON.stringify(top));
check('processes: no time elapsed gives nothing', topProcesses(prev, next, 0, 8).length === 0 && topProcesses(null, next, 10, 8).length === 0);

check('cells: proportional, at least 1 when not zero, none for nothing', litCells(0.5, 20) === 10 && litCells(0.01, 20) === 1 && litCells(0, 20) === 0 && litCells(null, 20) === 0 && litCells(2, 20) === 20);
check('sparkline: normalised, the last values only', JSON.stringify(sparkline([1, 2, 4], 2)) === '[0.5,1]' && sparkline([], 5).length === 0);

const tcp = `  sl  local_address rem_address   st tx_queue
   0: 0100007F:0277 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0
   1: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0
   2: 0100007F:C350 0100007F:1F90 01 00000000:00000000 00:00000000 00000000  1000
`;
check('listening sockets: only state 0A', countListening(tcp) === 2 && countListening('') === 0 && countListening('header only') === 0);
check('vpn: tunnel interfaces only', JSON.stringify(vpnInterfaces(dev)) === '["tun0"]' && vpnInterfaces('').length === 0);
check('firewall: active if any, inactive if all answered no, unknown without answers', firewallState(['inactive', 'active']) === 'active' && firewallState(['inactive', 'inactive']) === 'inactive' &&
    firewallState([]) === 'unknown' && firewallState(['', undefined]) === 'unknown' && firewallState(null) === 'unknown');
check('battery: percentage and state, null without one', JSON.stringify(parseBattery('87\n', 'Discharging\n')) === '{"pct":87,"state":"discharging"}' &&
    parseBattery('100', 'Full').state === 'full' && parseBattery('5', 'Charging').state === 'charging' && parseBattery('50', 'Weird').state === 'unknown' &&
    parseBattery('', 'x') === null && parseBattery('150', 'Full').pct === 100);
check('matrix: stable for a seed, different between seeds, only the six codes', JSON.stringify(hexMatrix('abc', 20)) === JSON.stringify(hexMatrix('abc', 20)) &&
    JSON.stringify(hexMatrix('abc', 20)) !== JSON.stringify(hexMatrix('abd', 20)) && hexMatrix('x', 50).every(c => ['1C', '55', 'BD', 'E9', '7A', 'FF'].includes(c)) && hexMatrix('x', 7).length === 7);
check('day of the year, leap years', dayOfYear(new Date(2026, 10, 2)).day === 306 && dayOfYear(new Date(2026, 0, 1)).day === 1 && dayOfYear(new Date(2026, 5, 1)).days === 365 && dayOfYear(new Date(2024, 5, 1)).days === 366);

check('nmcli: the wifi name, the vpn names, a colon in a name', (() => {
    const r = parseNmcliActive('HOMEWIFI\\:5G:802-11-wireless:wlan0\nNL-07:vpn:wlan0\nlab:wireguard:wg0\nWired:802-3-ethernet:eth0\n');
    return r.wifi === 'HOMEWIFI:5G' && r.vpn.join() === 'NL-07,lab';
})() && parseNmcliActive('').wifi === '' && parseNmcliActive('garbage').vpn.length === 0);
check('default gateway from /proc/net/route', parseDefaultGateway('Iface\tDestination\tGateway\tFlags\nwlan0\t00000000\t0100A8C0\t0003\nwlan0\t0000A8C0\t00000000\t0001\n') === '192.168.0.1' &&
    parseDefaultGateway('Iface\tDestination\tGateway\nlo\t0000007F\t00000000\n') === '' && parseDefaultGateway('') === '');
check('ping summary: average and loss, null if it did not run', (() => {
    const out = '3 packets transmitted, 3 received, 0% packet loss, time 400ms\nrtt min/avg/max/mdev = 10.123/11.2/12.345/0.5 ms\n';
    const r = parsePing(out);
    return r.avg === 11 && r.loss === 0 && parsePing('3 packets transmitted, 0 received, 100% packet loss').avg === null && parsePing('ping: network is unreachable') === null;
})());

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall system information checks passed');
process.exit(failed ? 1 : 0);
