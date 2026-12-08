import { Redis } from "ioredis";
import type { PostizReceipt } from "@sector/connectors";

export interface DeliveryStore {
  get(key: string): Promise<{ state: "pending" | "complete"; receipts?: PostizReceipt[] } | null>;
  claim(key: string): Promise<boolean>;
  complete(key: string, receipts: PostizReceipt[]): Promise<void>;
}

// Redis already runs with AOF + noeviction. Do not expire or automatically retry an
// uncertain external write: a timeout can mean Postiz created the draft. Ops must
// reconcile pending keys against Postiz before removing a key or retrying it.
export function redisDeliveryStore(): DeliveryStore {
  async function using<T>(run: (redis: Redis) => Promise<T>): Promise<T> {
    const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { lazyConnect: true, connectTimeout: 2000, commandTimeout: 3000, maxRetriesPerRequest: 0, retryStrategy: () => null });
    redis.on("error", () => undefined);
    try { await redis.connect(); return await run(redis); } finally { redis.disconnect(); }
  }
  const name = (key: string) => `sector:postiz-draft:${key}`;
  return {
    get: (key) => using(async (redis) => { const value = await redis.get(name(key)); return value ? JSON.parse(value) : null; }),
    claim: (key) => using(async (redis) => (await redis.set(name(key), JSON.stringify({ state: "pending" }), "NX")) === "OK"),
    complete: (key, receipts) => using(async (redis) => { await redis.set(name(key), JSON.stringify({ state: "complete", receipts })); }),
  };
}
