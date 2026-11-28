import { err, ok, type DomainError, type Result } from '@purlin/core';
import type { HubDevice } from '../shared';

/** HTTP seam for the hub's already-existing pair and device-list endpoints. */
export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;
export type HubError = DomainError;
export type HubResult<T> = Result<T, HubError>;
export type PairPayload = { token: string; deviceId: string };

const baseUrl = (url: string): string => url.replace(/\/+$/, '');
const failureMessage = (caught: unknown): string =>
  caught instanceof Error ? caught.message : String(caught);

export async function pairWithHub(
  fetchImpl: FetchImpl,
  url: string,
  code: string,
  name: string,
): Promise<HubResult<PairPayload>> {
  try {
    const response = await fetchImpl(`${baseUrl(url)}/v1/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name }),
    });
    if (response.status === 401) {
      return err({ code: 'INVALID_CODE', message: 'Pairing code is invalid or expired. Ask the hub for a new code.' });
    }
    if (!response.ok) {
      return err({ code: 'PAIR_FAILED', message: `hub pairing failed: ${response.status}` });
    }
    const payload = await response.json() as Partial<PairPayload>;
    if (typeof payload.token !== 'string' || !payload.token
      || typeof payload.deviceId !== 'string' || !payload.deviceId) {
      return err({ code: 'BAD_RESPONSE', message: 'Hub returned an invalid pairing response' });
    }
    return ok({ token: payload.token, deviceId: payload.deviceId });
  } catch (caught) {
    return err({ code: 'NETWORK_ERROR', message: `Cannot reach hub: ${failureMessage(caught)}` });
  }
}

function isHubDevice(value: unknown): value is HubDevice {
  if (!value || typeof value !== 'object') return false;
  const device = value as { id?: unknown; name?: unknown; revokedAt?: unknown };
  return typeof device.id === 'string' && typeof device.name === 'string'
    && (device.revokedAt === null || typeof device.revokedAt === 'number');
}

export async function listHubDevices(
  fetchImpl: FetchImpl,
  url: string,
  token: string,
): Promise<HubResult<HubDevice[]>> {
  try {
    const response = await fetchImpl(`${baseUrl(url)}/v1/devices`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      return err({ code: 'UNAUTHORIZED', message: 'Hub rejected the stored pairing token' });
    }
    if (!response.ok) {
      return err({ code: 'DEVICES_FAILED', message: `hub device list failed: ${response.status}` });
    }
    const payload = await response.json() as { devices?: unknown };
    if (!Array.isArray(payload.devices)) {
      return err({ code: 'BAD_RESPONSE', message: 'Hub returned an invalid device list' });
    }
    return ok(payload.devices.filter(isHubDevice));
  } catch (caught) {
    return err({ code: 'NETWORK_ERROR', message: `Cannot reach hub: ${failureMessage(caught)}` });
  }
}
