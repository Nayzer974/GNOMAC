// Reads the machine's own numbers (/proc, /sys, the file system) and gives them
// to the node widgets as one snapshot, sampled AT MOST once every 1.9 s however
// many widgets ask: the cost is a few small file reads, and only while a widget
// that shows them exists. The parsing is lib/sysinfo.js (pure, tested). A value
// the machine does not give (no AMD GPU file, no temperature sensor) is null:
// the widgets then show "—", never an invented number.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {busiestInterface, countListening, cpuPercent, firewallState, formatUptime, memPercent, netRates, parseBattery, parseCpuStat, parseDefaultGateway, parseMeminfo,
    parseNetDev, parseNmcliActive, parseOsRelease, parsePing, parseProcStat, parseUptime, topProcesses, vpnInterfaces} from './sysinfo.js';

const decoder = new TextDecoder();

export function readText(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? decoder.decode(bytes) : '';
    } catch {
        return '';
    }
}

const number = path => {
    const t = readText(path).trim();
    return t === '' || Number.isNaN(Number(t)) ? null : Number(t);
};

function listDir(path) {
    const names = [];
    try {
        const dir = GLib.Dir.open(path, 0);
        let name;
        while ((name = dir.read_name()) !== null)
            names.push(name);
    } catch {
        // No such folder.
    }
    return names;
}

// The amdgpu card (an AMD iGPU included): the first /sys/class/drm/card<N> that
// has a gpu_busy_percent file; null with another vendor's driver.
function findGpu() {
    for (const name of listDir('/sys/class/drm').filter(n => /^card\d+$/.test(n)).sort()) {
        const dir = `/sys/class/drm/${name}/device`;
        if (GLib.file_test(`${dir}/gpu_busy_percent`, GLib.FileTest.EXISTS)) {
            const hwmon = listDir(`${dir}/hwmon`).find(n => n.startsWith('hwmon'));
            return {dir, temp: hwmon ? `${dir}/hwmon/${hwmon}/temp1_input` : null};
        }
    }
    return null;
}

// The processor's temperature sensor (k10temp on AMD, coretemp on Intel).
function findCpuTemp() {
    for (const name of listDir('/sys/class/hwmon')) {
        const sensor = readText(`/sys/class/hwmon/${name}/name`).trim();
        if (['k10temp', 'coretemp', 'zenpower'].includes(sensor))
            return `/sys/class/hwmon/${name}/temp1_input`;
    }
    return null;
}

// The first battery of the machine (/sys/class/power_supply/BAT*), or null.
function findBattery() {
    const name = listDir('/sys/class/power_supply').sort().find(n => /^BAT\d+$/.test(n));
    return name ? `/sys/class/power_supply/${name}` : null;
}

// The firewall services asked: `systemctl is-active` answers, once, then again
// every 30 s (an asynchronous process: the shell never waits for it).
const FIREWALLS = ['firewalld.service', 'ufw.service', 'nftables.service'];

// How often the dearer readings are redone, in seconds: one file per process (463 on
// a desktop: 10 ms), the listening sockets (1.4 ms), a reading in general. The nodes
// that show them refresh at about these paces, so reading faster only burns CPU.
const PROCESS_EVERY = 4.9;
const SOCKETS_EVERY = 4.9;
const SNAPSHOT_EVERY = 1.9;

class Sampler {
    constructor() {
        this.cores = GLib.get_num_processors();
        this.wantProcesses = 0;     // widgets that show the busiest processes
        this._t = 0;
        this._cpu = null;
        this._net = null;
        this._procs = null;
        this._gpu = undefined;
        this._cpuTemp = undefined;
        this.snapshot = null;
        this.netHistory = [];
        this.wantSecurity = 0;      // widgets that show the firewall and the VPN
        this.wantLink = 0;          // widgets that show the Wi-Fi name, the VPN names and the latency
        this._link = {ssid: '', vpn: [], latency: null, loss: null};
        this._linkAt = 0;
        this._battery = undefined;
        this._firewall = 'unknown';
        this._firewallAt = 0;
    }

    // The Wi-Fi name and the VPN names (nmcli), then the latency to the default
    // gateway (three pings): asynchronous, every 20 s, and only while something
    // shows them. Nothing here blocks the shell.
    _askLink(now) {
        if (now - this._linkAt < 20)
            return;
        this._linkAt = now;
        const run = (argv, done) => {
            try {
                const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
                proc.communicate_utf8_async(null, null, (p, result) => {
                    try {
                        done(p.communicate_utf8_finish(result)[1] ?? '');
                    } catch {
                        done('');
                    }
                });
            } catch {
                done('');
            }
        };
        run(['nmcli', '-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show', '--active'], out => {
            const r = parseNmcliActive(out);
            this._link = {...this._link, ssid: r.wifi, vpn: r.vpn};
        });
        const gateway = parseDefaultGateway(readText('/proc/net/route'));
        if (gateway) {
            run(['ping', '-c', '3', '-i', '0.2', '-W', '1', gateway], out => {
                const r = parsePing(out);
                this._link = {...this._link, latency: r?.avg ?? null, loss: r?.loss ?? null};
            });
        } else {
            this._link = {...this._link, latency: null, loss: null};
        }
    }

    _askFirewall(now) {
        if (now - this._firewallAt < 30)
            return;
        this._firewallAt = now;
        try {
            const proc = Gio.Subprocess.new(['systemctl', 'is-active', ...FIREWALLS], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            proc.communicate_utf8_async(null, null, (p, result) => {
                try {
                    const [, out] = p.communicate_utf8_finish(result);
                    this._firewall = firewallState((out ?? '').split('\n').map(l => l.trim()));
                } catch {
                    this._firewall = 'unknown';
                }
            });
        } catch {
            this._firewall = 'unknown';
        }
    }

    // Static facts, read once.
    get facts() {
        this._facts ??= {
            host: GLib.get_host_name(), user: GLib.get_user_name(),
            os: parseOsRelease(readText('/etc/os-release')),
            kernel: readText('/proc/sys/kernel/osrelease').trim(),
            cores: this.cores,
        };
        return this._facts;
    }

    get() {
        const now = GLib.get_monotonic_time() / 1e6;
        if (this.snapshot && now - this._t < SNAPSHOT_EVERY)
            return this.snapshot;
        const dt = this._t ? now - this._t : 0;
        this._t = now;

        const cpuNow = parseCpuStat(readText('/proc/stat'));
        const cpu = cpuPercent(this._cpu, cpuNow);
        this._cpu = cpuNow;

        const mem = parseMeminfo(readText('/proc/meminfo'));
        const netNow = parseNetDev(readText('/proc/net/dev'));
        const rates = netRates(this._net, netNow, dt);
        const iface = busiestInterface(netNow);
        this._net = netNow;
        if (rates) {
            this.netHistory.push(rates.rx + rates.tx);
            if (this.netHistory.length > 60)
                this.netHistory.shift();
        }

        // Reading one file per process is the dearest read there is: do it every few
        // seconds (the node shows it that often), not at every reading.
        let processes = [];
        if (this.wantProcesses > 0) {
            if (!this._procAt || now - this._procAt >= PROCESS_EVERY) {
                const next = new Map();
                for (const name of listDir('/proc')) {
                    if (!/^\d+$/.test(name))
                        continue;
                    const p = parseProcStat(readText(`/proc/${name}/stat`));
                    if (p)
                        next.set(p.pid, {name: p.name, ticks: p.ticks});
                }
                const delta = this._procCpu && cpuNow ? cpuNow.total - this._procCpu.total : 0;
                this._procTop = topProcesses(this._procs, next, delta, this.cores, 3);
                this._procs = next;
                this._procCpu = cpuNow;
                this._procAt = now;
            }
            processes = this._procTop ?? [];
        } else {
            this._procs = null;
            this._procAt = 0;
            this._procTop = null;
        }

        this._gpu ??= findGpu();
        let gpu = null;
        if (this._gpu) {
            const used = number(`${this._gpu.dir}/mem_info_vram_used`);
            const total = number(`${this._gpu.dir}/mem_info_vram_total`);
            const temp = this._gpu.temp ? number(this._gpu.temp) : null;
            gpu = {busy: number(`${this._gpu.dir}/gpu_busy_percent`), vramUsed: used, vramTotal: total, temp: temp === null ? null : temp / 1000};
        }
        if (this._cpuTemp === undefined)
            this._cpuTemp = findCpuTemp();
        const cpuTemp = this._cpuTemp ? number(this._cpuTemp) : null;

        let disk = null;
        try {
            const info = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
            const total = info.get_attribute_uint64('filesystem::size');
            const free = info.get_attribute_uint64('filesystem::free');
            disk = {total, used: total - free, pct: total > 0 ? Math.round(100 * (total - free) / total) : null};
        } catch {
            // The root is not readable: no disk reading.
        }

        if (this._battery === undefined)
            this._battery = findBattery();
        const battery = this._battery ? parseBattery(readText(`${this._battery}/capacity`), readText(`${this._battery}/status`)) : null;

        let security = null;
        if (this.wantSecurity > 0) {
            this._askFirewall(now);
            if (!this._listeningAt || now - this._listeningAt >= SOCKETS_EVERY) {
                this._listening = countListening(readText('/proc/net/tcp')) + countListening(readText('/proc/net/tcp6'));
                this._listeningAt = now;
            }
            security = {firewall: this._firewall, vpn: vpnInterfaces(readText('/proc/net/dev')), listening: this._listening};
        }

        if (this.wantLink > 0)
            this._askLink(now);

        const uptime = parseUptime(readText('/proc/uptime'));
        this.snapshot = {
            cpu, mem: mem ? {pct: memPercent(mem), total: mem.total, available: mem.available} : null,
            net: rates ? {...rates, iface} : null, netHistory: this.netHistory,
            battery, security, link: this._link, uptime, uptimeText: formatUptime(uptime), gpu, cpuTemp: cpuTemp === null ? null : cpuTemp / 1000, disk, processes,
        };
        return this.snapshot;
    }
}

export const sampler = new Sampler();
