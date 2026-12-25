"use strict";

const API_URL = "https://api.emergency-hamburg.com/public/servers";
const CACHE_TTL_MS = 30_000;
let cache = new Map();
let cacheList = [];
let refreshedAt = 0;
let lastError = null;
let inFlight = null;

function normalizeRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.servers)) return payload.servers;
  if (payload && Array.isArray(payload.data)) return payload.data;
  return [];
}

async function refresh(force = false) {
  if (!force && Date.now() - refreshedAt < CACHE_TTL_MS) return cacheList;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const response = await fetch(API_URL, {
        headers: { accept: "application/json", "user-agent": "EH-Roleplay/4.0" },
        signal: AbortSignal.timeout(8_000)
      });
      if (!response.ok) throw new Error(`EH-API antwortete mit HTTP ${response.status}`);
      const rows = normalizeRows(await response.json());
      const next = new Map();
      for (const row of rows) {
        if (!row || typeof row.privateServerId !== "string") continue;
        next.set(row.privateServerId.toLowerCase(), {
          privateServerId: row.privateServerId,
          serverName: String(row.serverName || "Unbenannter Ingame-Server").slice(0, 100),
          currentPlayers: Number.isFinite(Number(row.currentPlayers)) ? Number(row.currentPlayers) : null,
          maxPlayers: Number.isFinite(Number(row.maxPlayers)) ? Number(row.maxPlayers) : null,
          queueLength: Number.isFinite(Number(row.queueLength)) ? Number(row.queueLength) : 0,
          full: Boolean(row.full),
          ownerName: String(row.ownerName || "").slice(0, 80),
          ownerProfileUrl: typeof row.ownerProfileUrl === "string" && /^https:\/\//i.test(row.ownerProfileUrl) ? row.ownerProfileUrl.slice(0, 500) : null,
          tags: Array.isArray(row.tags) ? row.tags.filter(tag => typeof tag === "string").slice(0, 12).map(tag => tag.slice(0, 40)) : [],
          serverCreationTime: Number(row.serverCreationTime) || null,
          updatedAt: Date.now()
        });
      }
      cache = next;
      cacheList = [...next.values()];
      refreshedAt = Date.now();
      lastError = null;
      return cacheList;
    } catch (error) {
      lastError = String(error?.message || error).slice(0, 240);
      // Keep the last known snapshot during temporary API outages.
      return cacheList;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

function get(privateServerId) {
  if (!privateServerId) return null;
  return cache.get(String(privateServerId).toLowerCase()) || null;
}

function snapshot() { return cacheList.slice(); }
function getMeta() { return { refreshedAt, lastError, ageMs: refreshedAt ? Date.now() - refreshedAt : null }; }

module.exports = { API_URL, refresh, get, snapshot, getMeta };
