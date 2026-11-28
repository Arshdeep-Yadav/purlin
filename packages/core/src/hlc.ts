export interface Hlc {
  wallMs: number;
  counter: number;
  deviceId: string;
}

export function nowHlc(deviceId: string, previous?: Hlc, now = Date.now()): Hlc {
  const wallMs = Math.max(now, previous?.wallMs ?? 0);
  const counter = wallMs === previous?.wallMs ? previous.counter + 1 : 0;
  return { wallMs, counter, deviceId };
}

export function compareHlc(a: Hlc, b: Hlc): number {
  if (a.wallMs !== b.wallMs) return a.wallMs - b.wallMs;
  if (a.counter !== b.counter) return a.counter - b.counter;
  return a.deviceId.localeCompare(b.deviceId);
}

export function serializeHlc(h: Hlc): string {
  const wall = h.wallMs.toString(16).padStart(12, '0');
  const counter = h.counter.toString(16).padStart(6, '0');
  return `${wall}-${counter}-${h.deviceId}`;
}

export function parseHlc(value: string): Hlc {
  const [wall = '0', counter = '0', ...device] = value.split('-');
  return { wallMs: parseInt(wall, 16), counter: parseInt(counter, 16), deviceId: device.join('-') };
}
