// What the machine says about itself, as pure functions (no GNOME library:
// tools/test-sysinfo.mjs tests them with node). lib/sysread.js reads the files
// and calls these; the node widgets (lib/widgetNodes.js) draw the results.
// Every number here comes from /proc, /sys or the file system: nothing invented,
// and a missing file gives null, never a made-up value.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// /proc/stat first line -> {idle, total} in jiffies.
export function parseCpuStat(text) {
    const line = String(text).split('\n')[0] ?? '';
    if (!line.startsWith('cpu'))
        return null;
    const f = line.trim().split(/\s+/).slice(1).map(Number);
    if (f.length < 4 || f.some(Number.isNaN))
        return null;
    return {idle: f[3] + (f[4] ?? 0), total: f.slice(0, 8).reduce((a, b) => a + b, 0)};
}

// Busy share (0..100, integer) between two samples, or null without a baseline.
export function cpuPercent(prev, next) {
    if (!prev || !next)
        return null;
    const total = next.total - prev.total;
    const idle = next.idle - prev.idle;
    return total > 0 ? Math.round(clamp(100 * (total - idle) / total, 0, 100)) : null;
}

// /proc/meminfo -> bytes {total, available, swapTotal, swapFree}, or null.
export function parseMeminfo(text) {
    const kb = {};
    for (const m of String(text).matchAll(/^(\w+):\s+(\d+)/gm))
        kb[m[1]] = Number(m[2]) * 1024;
    if (!kb.MemTotal || kb.MemAvailable === undefined)
        return null;
    return {total: kb.MemTotal, available: kb.MemAvailable, swapTotal: kb.SwapTotal ?? 0, swapFree: kb.SwapFree ?? 0};
}

export const memPercent = mi => (mi && mi.total > 0 ? Math.round(clamp(100 * (mi.total - mi.available) / mi.total, 0, 100)) : null);

// Interfaces that are not the machine's own link to the network.
const VIRTUAL = /^(lo|docker|veth|br-|virbr|vnet|tun|tap|wg|zt|tailscale)/;

// /proc/net/dev -> {iface: {rx, tx}} in bytes, for the physical-looking ones.
export function parseNetDev(text) {
    const out = {};
    for (const line of String(text).split('\n').slice(2)) {
        const [name, rest] = line.split(':');
        if (!rest)
            continue;
        const iface = name.trim();
        const f = rest.trim().split(/\s+/).map(Number);
        if (f.length >= 9 && !f.some(Number.isNaN) && !VIRTUAL.test(iface))
            out[iface] = {rx: f[0], tx: f[8]};
    }
    return out;
}

// Bytes per second received and sent between two samples taken `seconds` apart.
export function netRates(prev, next, seconds) {
    if (!prev || !next || seconds <= 0)
        return null;
    let rx = 0;
    let tx = 0;
    for (const [iface, n] of Object.entries(next)) {
        const p = prev[iface];
        if (p) {
            rx += Math.max(0, n.rx - p.rx);
            tx += Math.max(0, n.tx - p.tx);
        }
    }
    return {rx: rx / seconds, tx: tx / seconds};
}

// The interface carrying the most traffic, or ''.
export function busiestInterface(net) {
    let best = '';
    let bytes = -1;
    for (const [iface, n] of Object.entries(net ?? {})) {
        if (n.rx + n.tx > bytes) {
            best = iface;
            bytes = n.rx + n.tx;
        }
    }
    return best;
}

export function parseUptime(text) {
    const s = parseFloat(String(text).split(' ')[0]);
    return Number.isFinite(s) ? Math.floor(s) : null;
}

// 5 h 18 min -> "05:18"; beyond a day -> "2J 05:18".
export function formatUptime(seconds) {
    if (seconds === null || seconds === undefined)
        return '—';
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const hm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return d > 0 ? `${d}J ${hm}` : hm;
}

export function parseOsRelease(text) {
    const m = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(String(text)) ?? /^NAME="?([^"\n]+)"?/m.exec(String(text));
    return m ? m[1] : '';
}

// 1536 -> "1.5 KB/S", 14.8e6 -> "14.8 MB/S" (decimal units, like the network does).
export function formatRate(bytesPerSecond) {
    if (bytesPerSecond === null || bytesPerSecond === undefined)
        return '—';
    const units = ['B/S', 'KB/S', 'MB/S', 'GB/S'];
    let v = bytesPerSecond;
    let i = 0;
    while (v >= 1000 && i < units.length - 1) {
        v /= 1000;
        i++;
    }
    return `${v < 100 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

// Bytes as "182 GO" (French unit, decimal), whole numbers above 10.
export function formatBytes(bytes) {
    if (bytes === null || bytes === undefined)
        return '—';
    const units = ['O', 'KO', 'MO', 'GO', 'TO'];
    let v = bytes;
    let i = 0;
    while (v >= 1000 && i < units.length - 1) {
        v /= 1000;
        i++;
    }
    return `${v < 100 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

// /proc/<pid>/stat -> {pid, name, ticks} (utime + stime), robust to a name with spaces or ")".
export function parseProcStat(text) {
    const s = String(text);
    const open = s.indexOf('(');
    const close = s.lastIndexOf(')');
    if (open < 0 || close < open)
        return null;
    const f = s.slice(close + 2).split(' ');
    const utime = Number(f[11]);
    const stime = Number(f[12]);
    if (Number.isNaN(utime) || Number.isNaN(stime))
        return null;
    return {pid: Number(s.slice(0, open)), name: s.slice(open + 1, close), ticks: utime + stime};
}

// The `count` busiest processes between two samples (Map pid -> {name, ticks}),
// as a share of the WHOLE machine (the same scale as the CPU gauge: 100 means every
// core fully used), given the jiffies that elapsed on all cores together.
export function topProcesses(prev, next, totalDelta, cores, count = 3) {
    if (!prev || !next || totalDelta <= 0 || cores <= 0)
        return [];
    const out = [];
    for (const [pid, n] of next) {
        const p = prev.get(pid);
        if (p && p.name === n.name)
            out.push({name: n.name, pct: 100 * Math.max(0, n.ticks - p.ticks) / totalDelta});
    }
    // Several processes with the same name (browsers…) are one line.
    const byName = new Map();
    for (const o of out)
        byName.set(o.name, (byName.get(o.name) ?? 0) + o.pct);
    return [...byName.entries()].map(([name, pct]) => ({name, pct: Math.round(clamp(pct, 0, 100))})).sort((a, b) => b.pct - a.pct).slice(0, count);
}

// How many cells of `n` are lit for a 0..1 value (0 only for exactly 0).
export function litCells(value, n) {
    if (value === null || value === undefined || Number.isNaN(value))
        return 0;
    const v = clamp(value, 0, 1);
    return v === 0 ? 0 : Math.max(1, Math.round(v * n));
}

// Normalised bar heights (0..1) of a history of samples, for a sparkline.
export function sparkline(values, width) {
    const tail = values.slice(-width);
    const max = Math.max(1, ...tail);
    return tail.map(v => v / max);
}

// Sockets in the LISTEN state in /proc/net/tcp or /proc/net/tcp6 (state 0A).
export function countListening(text) {
    let n = 0;
    for (const line of String(text).split('\n').slice(1)) {
        const f = line.trim().split(/\s+/);
        if (f[3] === '0A')
            n++;
    }
    return n;
}

// The tunnel interfaces of a /proc/net/dev (a VPN): tun0, wg0, ppp0…
export function vpnInterfaces(text) {
    const out = [];
    for (const line of String(text).split('\n').slice(2)) {
        const name = line.split(':')[0]?.trim();
        if (name && /^(tun|tap|wg|ppp|ipsec|zt)/.test(name) && line.includes(':'))
            out.push(name);
    }
    return out;
}

// The state of the firewall from `systemctl is-active` answers for the usual
// services: 'active' when one is, 'inactive' when all answered and none is, or
// 'unknown' when nothing could be asked.
export function firewallState(answers) {
    const list = (answers ?? []).filter(a => typeof a === 'string' && a !== '');
    if (!list.length)
        return 'unknown';
    return list.some(a => a === 'active') ? 'active' : 'inactive';
}

// /sys/class/power_supply/BAT*: capacity (0..100) and status text -> {pct, state}
// with state 'charging', 'discharging', 'full' or 'unknown'; null without a battery.
export function parseBattery(capacity, status) {
    const pct = Number(String(capacity).trim());
    if (String(capacity).trim() === '' || Number.isNaN(pct))
        return null;
    const s = String(status).trim().toLowerCase();
    const state = s === 'charging' ? 'charging' : s === 'discharging' ? 'discharging' : s === 'full' ? 'full' : 'unknown';
    return {pct: Math.max(0, Math.min(100, Math.round(pct))), state};
}

// A stable list of hex pairs from a seed (the machine id): the same machine
// always draws the same matrix. A decoration, and it says so.
export function hexMatrix(seed, count) {
    const codes = ['1C', '55', 'BD', 'E9', '7A', 'FF'];
    let h = 2166136261;
    for (const c of String(seed))
        h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const out = [];
    for (let i = 0; i < count; i++) {
        h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
        h = (h + 0x9e3779b9) >>> 0;
        out.push(codes[h % codes.length]);
    }
    return out;
}

// Day of the year (1..366) and how many days the year has.
export function dayOfYear(date) {
    const start = new Date(date.getFullYear(), 0, 0);
    const day = Math.floor((date - start) / 86400000);
    const year = date.getFullYear();
    return {day, days: (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365};
}

// `nmcli -t -f NAME,TYPE,DEVICE connection show --active` -> {wifi, vpn: [names]}.
// In the terse format a colon inside a name is written "\:".
export function parseNmcliActive(text) {
    const out = {wifi: '', vpn: []};
    for (const line of String(text).split('\n')) {
        const parts = line.split(/(?<!\\):/).map(p => p.replace(/\\:/g, ':'));
        if (parts.length < 2)
            continue;
        const [name, type] = parts;
        if (type === '802-11-wireless')
            out.wifi = name;
        else if (type === 'vpn' || type === 'wireguard' || type === 'tun')
            out.vpn.push(name);
    }
    return out;
}

// /proc/net/route -> the default gateway as "a.b.c.d", or ''.
export function parseDefaultGateway(text) {
    for (const line of String(text).split('\n').slice(1)) {
        const f = line.trim().split(/\s+/);
        if (f.length >= 3 && f[1] === '00000000' && /^[0-9A-Fa-f]{8}$/.test(f[2]) && f[2] !== '00000000') {
            const n = parseInt(f[2], 16);
            return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255].join('.');
        }
    }
    return '';
}

// The summary of `ping -c N`: {avg (ms), loss (%)}, or null when it did not run.
export function parsePing(text) {
    const s = String(text);
    const loss = /(\d+(?:\.\d+)?)% packet loss/.exec(s);
    const rtt = /rtt [^=]*= [\d.]+\/([\d.]+)\//.exec(s);
    if (!loss)
        return null;
    return {avg: rtt ? Math.round(Number(rtt[1])) : null, loss: Math.round(Number(loss[1]))};
}
