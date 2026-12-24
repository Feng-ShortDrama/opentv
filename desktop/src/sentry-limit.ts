import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Fault } from '../../shared/desktop-fault.ts';
import { persist, readRecord } from './sentry-session.ts';

const limit = 12;
const today = () => Math.floor(Date.now() / 86_400_000);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0 ? n : 0;

export function errorLimit(dir: string) {
  const file = join(dir, 'error-limit.json');
  let state: { day: number; seen: string[]; suppressed: number; attempts: number } | undefined;
  function current() {
    const day = today();
    if (state?.day === day) return state;
    const saved = state ?? readRecord(file);
    const same = saved?.day === day;
    state = {
      day, suppressed: count(saved?.suppressed),
      seen: same && Array.isArray(saved.seen)
        ? saved.seen.slice(0, limit).filter((id: unknown) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)) : [],
      attempts: same ? count(saved.attempts) : 0,
    };
    return state;
  }
  function suppress() {
    const data = current();
    data.suppressed = Math.min(Number.MAX_SAFE_INTEGER, data.suppressed + 1);
    persist(file, data);
  }
  return {
    admit(role: string, reason: string, fault: Fault) {
      const data = current();
      const id = createHash('sha256').update(JSON.stringify([role, reason, fault.name, fault.locations])).digest('hex').slice(0, 32);
      if (data.seen.length >= limit || data.seen.includes(id)) return suppress();
      const skipped = data.suppressed;
      data.seen.push(id);
      data.suppressed = 0;
      persist(file, data);
      return skipped;
    },
    // Include offline replay and retries in a separate wire ceiling.
    attempt() {
      const data = current();
      if (data.attempts >= limit * 2) {
        suppress();
        return false;
      }
      data.attempts++;
      persist(file, data);
      return true;
    },
    forget() {
      state = undefined;
      persist(file, null);
    },
  };
}
