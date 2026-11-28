import { DatabaseSync } from 'node:sqlite';

/**
 * Minimal better-sqlite3-shaped facade over Node's built-in `node:sqlite`.
 * Removes the native module from the Electron package (ADR-015).
 */
export class Sqlite {
  private readonly raw: DatabaseSync;

  constructor(file: string) {
    this.raw = new DatabaseSync(file);
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  pragma(expression: string): unknown {
    if (expression.includes('=')) {
      this.raw.exec(`PRAGMA ${expression}`);
      return undefined;
    }
    return this.raw.prepare(`PRAGMA ${expression}`).get();
  }

  prepare(sql: string) {
    const statement = this.raw.prepare(sql);
    const named = new Set([...sql.matchAll(/@([A-Za-z0-9_]+)/g)].map((match) => match[1]!));
    const args = (values: unknown[]): unknown[] => (values.length === 1 && typeof values[0] === 'object' && values[0] !== null
      ? [Object.fromEntries(Object.entries(values[0] as Record<string, unknown>)
        .filter(([key]) => named.has(key.replace(/^[@:$]/, '')))
        .map(([key, value]) => [key.replace(/^[@:$]/, ''), value]))]
      : values);
    return {
      run: (...values: unknown[]) => statement.run(...(args(values) as never[])),
      get: (...values: unknown[]) => statement.get(...(args(values) as never[])),
      all: (...values: unknown[]) => statement.all(...(args(values) as never[])),
    };
  }

  transaction<T>(fn: () => T): () => T {
    return () => {
      this.raw.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        this.raw.exec('COMMIT');
        return result;
      } catch (error) {
        this.raw.exec('ROLLBACK');
        throw error;
      }
    };
  }

  close(): void {
    this.raw.close();
  }
}
