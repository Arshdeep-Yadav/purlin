import { describe, expect, it } from 'vitest';
import { hashPassword, LoginThrottle, validateSignup, verifyPassword } from './auth.js';

const good = { name: 'Ada', email: 'ada@example.com', password: 'correct horse', workspaceName: 'Analytical' };

describe('local account auth', () => {
  it('hashes and verifies a password without storing it', () => {
    const { hash, salt } = hashPassword(good.password);
    expect(hash).not.toContain(good.password);
    expect(verifyPassword(good.password, hash, salt)).toBe(true);
    expect(verifyPassword('wrong password', hash, salt)).toBe(false);
  });

  it('rejects weak signup fields', () => {
    expect(validateSignup(good)).toBeNull();
    expect(validateSignup({ ...good, name: ' ' })).toMatch(/name/i);
    expect(validateSignup({ ...good, email: 'nope' })).toMatch(/email/i);
    expect(validateSignup({ ...good, password: 'short' })).toMatch(/8/);
  });

  it('brakes repeated failed logins', () => {
    const throttle = new LoginThrottle();
    const now = 1_000;
    for (let i = 0; i < 5; i += 1) throttle.failed(good.email, now);
    expect(throttle.check(good.email, now + 1)).toMatch(/Too many/);
    expect(throttle.check(good.email, now + 31_000)).toBeNull();
  });
});
