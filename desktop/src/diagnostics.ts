import { randomInt } from 'node:crypto';
import { lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function incidentId() {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
  return group() + '-' + group();
}

export function dumps(dir: string, errors: string[] = [], depth = 2) {
  const list: Array<{ file: string; size: number; time: number }> = [];
  try {
    if (!lstatSync(dir).isDirectory()) throw new Error();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && depth) list.push(...dumps(file, errors, depth - 1));
      if (!entry.isFile() || !entry.name.endsWith('.dmp')) continue;
      try {
        const stat = lstatSync(file);
        if (stat.isFile()) list.push({ file, size: stat.size, time: stat.mtimeMs });
      } catch { errors.push('dump_unreadable'); }
    }
  } catch { errors.push('crashpad_unavailable'); }
  return list.sort((a, b) => b.time - a.time).slice(0, 30);
}

export function gpuSnapshot(features: object, basic: unknown) {
  const devices = (basic as { gpuDevice?: unknown[] })?.gpuDevice;
  return {
    features: Object.fromEntries(Object.entries(features).filter(([key, value]) =>
      /^[a-z_0-9]{1,48}$/.test(key) && typeof value === 'string' && /^[a-z_]{1,48}$/.test(value))),
    devices: Array.isArray(devices) ? devices.slice(0, 8).map(device => {
      const d = device as Record<string, unknown>;
      return { active: d?.active === true, vendorId: Number(d?.vendorId), deviceId: Number(d?.deviceId),
        driverVersion: typeof d?.driverVersion === 'string' && /^[\d.]{1,40}$/.test(d.driverVersion) ? d.driverVersion : undefined };
    }) : [],
  };
}
