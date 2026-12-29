import {apiFetch} from '@/lib/api-client';

const DISCOVERY_COOLDOWN_MS = 60_000;
const inFlight = new Map<string, {promise: Promise<DiscoveryResult>; maxPages: number}>();
const completedAt = new Map<string, number>();

export interface DiscoveryResult {
  verified: boolean;
  discovered: number;
  truncated: boolean;
}

export async function runRelationshipDiscovery(
  identityKey: string,
  options: {force?: boolean; maxPages?: number} = {},
): Promise<DiscoveryResult> {
  const {force = false, maxPages = 1} = options;
  if (!identityKey) return {verified: false, discovered: 0, truncated: false};

  const existing = inFlight.get(identityKey);
  if (existing) {
    const result = await existing.promise;
    if (force) return runRelationshipDiscovery(identityKey, {force: true, maxPages});
    if (!result.truncated || maxPages <= existing.maxPages) return result;
    return runRelationshipDiscovery(identityKey, {maxPages: maxPages - existing.maxPages});
  }

  const lastDone = completedAt.get(identityKey);
  if (!force && lastDone !== undefined && Date.now() - lastDone < DISCOVERY_COOLDOWN_MS) {
    return {verified: true, discovered: 0, truncated: false};
  }

  const task = (async (): Promise<DiscoveryResult> => {
    let totalDiscovered = 0;
    let verified = false;
    let truncated = false;
    for (let page = 0; page < maxPages; page++) {
      const response = await apiFetch('/api/relationship-links', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'discover'}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Pending connections could not be refreshed.');
      }
      verified = !!data.verified;
      totalDiscovered += Number(data.discovered || 0);
      truncated = !!data.truncated;
      if (!truncated) break;
    }
    if (verified && !truncated) completedAt.set(identityKey, Date.now());
    return {verified, discovered: totalDiscovered, truncated};
  })().finally(() => {
    if (inFlight.get(identityKey)?.promise === task) inFlight.delete(identityKey);
  });

  inFlight.set(identityKey, {promise: task, maxPages});
  return task;
}

export function clearRelationshipDiscovery(identityKey?: string) {
  if (identityKey) {
    inFlight.delete(identityKey);
    completedAt.delete(identityKey);
  } else {
    inFlight.clear();
    completedAt.clear();
  }
}
