import type { PurlinDb } from '@purlin/db';

export type RemoteOp = {
  op_id: string;
  hlc: string;
  entity_type: string;
  entity_id: string;
  kind: string;
  payload_json: string;
  schema_ver: number;
  hub_seq: number;
};

export type SyncReport = {
  pushed: number;
  pulled: number;
  conflicts: number;
  hubSeq: number;
};

export interface FetchLike {
  (url: string, init: RequestInit): Promise<Response>;
}

export class SyncEngine {
  constructor(
    private readonly db: PurlinDb,
    private readonly hubUrl: string,
    private readonly token: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.token}`,
    };
  }

  async push(): Promise<number> {
    const ops = this.db.pendingOps();
    if (!ops.length) return this.db.lastHubSeq();
    const response = await this.fetchImpl(`${this.hubUrl}/v1/sync/push`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ ops }),
    });
    if (!response.ok) throw new Error(`hub push failed: ${response.status}`);
    const payload = await response.json() as { hubSeq: number };
    this.db.ackOutbox(ops.map((op) => op.op_id));
    return payload.hubSeq;
  }

  async pull(): Promise<{ pulled: number; conflicts: number; hubSeq: number }> {
    const since = this.db.lastHubSeq();
    const response = await this.fetchImpl(`${this.hubUrl}/v1/sync/pull?since=${since}&limit=500`, {
      headers: this.headers(),
    });
    if (!response.ok) throw new Error(`hub pull failed: ${response.status}`);
    const payload = await response.json() as { ops: RemoteOp[] };
    let conflicts = 0;
    let hubSeq = since;
    for (const op of payload.ops) {
      const applied = this.db.applyRemoteOp(op);
      if (applied.conflict) conflicts += 1;
      hubSeq = Math.max(hubSeq, op.hub_seq);
    }
    this.db.ackOps([], hubSeq);
    return { pulled: payload.ops.length, conflicts, hubSeq };
  }

  async sync(): Promise<SyncReport> {
    const pushedOps = this.db.pendingOps().length;
    const afterPush = await this.push();
    const pulled = await this.pull();
    return { pushed: pushedOps, ...pulled, hubSeq: afterPush || pulled.hubSeq };
  }
}

