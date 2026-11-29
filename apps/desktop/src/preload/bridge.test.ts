import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CHANNEL_MAP, createBridge } from './bridge.js';

const interfaceStart = 'export interface PurlinApi {';
const shared = fs.readFileSync(path.resolve(import.meta.dirname, '../shared.ts'), 'utf8');
const from = shared.indexOf(interfaceStart) + interfaceStart.length;
const to = shared.indexOf('\n}', from);
const members = [...shared.slice(from, to).matchAll(/^ {2}([A-Za-z][A-Za-z0-9]*)[:(]/gm)].map((match) => match[1]!);
const special = new Set(['bootstrap', 'onPresentationSlide', 'onEgress']);
const invokeMethods = members.filter((name) => !special.has(name));

describe('createBridge', () => {
  it('maps every PurlinApi method except the two non-invoke special cases', () => {
    expect(members.length).toBeGreaterThan(60);
    expect([...special].every((name) => members.includes(name))).toBe(true);
    expect(Object.keys(CHANNEL_MAP).sort()).toEqual([...invokeMethods].sort());
  });

  it('uses one distinct, non-empty channel per method', () => {
    const channels = Object.values(CHANNEL_MAP);
    expect(channels.every((channel) => channel.length > 0)).toBe(true);
    expect(new Set(channels).size).toBe(channels.length);
  });

  it('forwards the mapped channel and the exact arguments to invoke', () => {
    const invoke = vi.fn(() => 'sentinel');
    const bridge = createBridge(invoke);
    const profile = { displayName: 'Ada', role: 'Builder', timezone: 'UTC', avatarIcon: 'fi-h', providerId: 'ollama' };

    expect(bridge.saveProfile?.(profile)).toBe('sentinel');
    expect(invoke).toHaveBeenCalledWith('profile:save', profile);
    invoke.mockClear();

    expect(bridge.linkRelation?.('a', 'b', 'blocks')).toBe('sentinel');
    expect(invoke).toHaveBeenCalledWith('relation:link', 'a', 'b', 'blocks');
  });

  it('keeps optional argument slots so invoke sees the same arity as before', () => {
    const invoke = vi.fn(() => null);
    const bridge = createBridge(invoke);

    bridge.presentationSlide?.(3);
    expect(invoke).toHaveBeenCalledWith('presentation:slide', 3, undefined);
    invoke.mockClear();

    bridge.agentActivity?.('i1');
    expect(invoke).toHaveBeenCalledWith('agent:activity', 'i1');
    invoke.mockClear();

    bridge.activity?.();
    expect(invoke).toHaveBeenCalledWith('activity:list', undefined);
    invoke.mockClear();

    bridge.memories?.();
    expect(invoke).toHaveBeenCalledWith('memory:list', undefined);
  });

  it('exposes only callable methods, so renderer optional chaining stays safe', () => {
    const bridge = createBridge(vi.fn());
    for (const name of invokeMethods) expect(typeof bridge[name]).toBe('function');
    expect(() => bridge.search?.('hello')).not.toThrow();
  });

  it('accepts a channel override map without dropping the remaining methods', () => {
    const invoke = vi.fn(() => 1);
    const bridge = createBridge(invoke, { recipes: 'recipe:list' });

    expect(Object.keys(bridge)).toHaveLength(invokeMethods.length);
    bridge.recipes?.();
    expect(invoke).toHaveBeenCalledWith('recipe:list');
  });
});
