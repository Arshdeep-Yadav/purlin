import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type SignupFields = { name: string; email: string; password: string; workspaceName: string };

/** Returns a human-readable error, or null when the signup is valid. */
export function validateSignup(input: SignupFields): string | null {
  if (!input.name.trim()) return 'Your name is required.';
  if (input.name.trim().length > 80) return 'Your name must be 80 characters or fewer.';
  if (!EMAIL.test(input.email.trim())) return 'Enter a valid email address.';
  if (input.password.length < 8) return 'Use at least 8 characters for your password.';
  if (input.password.length > 200) return 'Password is too long.';
  if (!input.workspaceName.trim()) return 'Workspace name is required.';
  return null;
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  try {
    const expected = Buffer.from(hash, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** In-memory brute-force brake: five failures per email starts a short cooldown. */
export class LoginThrottle {
  private readonly failures = new Map<string, { count: number; until: number }>();

  check(email: string, now = Date.now()): string | null {
    const entry = this.failures.get(email);
    if (entry && entry.until > now) {
      const seconds = Math.ceil((entry.until - now) / 1000);
      return `Too many attempts. Try again in ${seconds}s.`;
    }
    return null;
  }

  failed(email: string, now = Date.now()): void {
    const entry = this.failures.get(email);
    const count = (entry?.count ?? 0) + 1;
    this.failures.set(email, { count, until: count >= 5 ? now + 30_000 : 0 });
  }

  succeeded(email: string): void {
    this.failures.delete(email);
  }
}
