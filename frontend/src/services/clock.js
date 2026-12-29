import axios from "axios";
import API from "./api";

/**
 * The shop's clock: the server's time, in the shop's time zone (the
 * backend's TIME_ZONE, Asia/Colombo by default), whatever the device's own
 * clock or time zone says.
 *
 * The offset between this device and the server is measured against
 * /server-time/ at start-up, every 10 minutes and whenever the tab comes back
 * into view, and kept in localStorage so the next load starts from it. Use
 * these helpers instead of `new Date()` for anything that is "now" or
 * "today" — default dates, the sale date, report ranges, timestamps.
 *
 * Elapsed-time measurements (debounces, "fetched 5 minutes ago") don't need
 * this: they're differences on the same device clock, which cancel out.
 */
const TZ_KEY = "shop_time_zone";
const validZone = (zone) => {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
// Learnt from /server-time/ and remembered, so a reload starts in the right zone.
export let SHOP_TZ = validZone(localStorage.getItem(TZ_KEY)) ? localStorage.getItem(TZ_KEY) : "Asia/Colombo";

const OFFSET_KEY = "clock_offset_ms";
const RESYNC_MS = 10 * 60 * 1000;

let offset = Number(localStorage.getItem(OFFSET_KEY)) || 0;

/** Measure the device→server offset once. Resolves to the offset in ms. */
export const syncClock = async () => {
  const sentAt = Date.now();
  // Plain axios, not the API instance: no auth header (an expired token would
  // get a 401 even on this public endpoint) and no forced logout.
  const { data } = await axios.get(`${API.defaults.baseURL}/server-time/`, { timeout: 8000 });
  const receivedAt = Date.now();
  if (validZone(data?.timezone) && data.timezone !== SHOP_TZ) {
    SHOP_TZ = data.timezone;
    localStorage.setItem(TZ_KEY, SHOP_TZ);
    PARTS_FORMAT = makePartsFormat();
  }
  const server = Date.parse(data?.now);
  if (Number.isNaN(server)) return offset;
  // The server read its clock roughly halfway through the round trip.
  offset = Math.round(server - (sentAt + receivedAt) / 2);
  localStorage.setItem(OFFSET_KEY, String(offset));
  return offset;
};

let started = false;
/**
 * Start syncing. Resolves after the first sync, or after `waitMs` if the
 * server is slow (the app then runs on the last known offset meanwhile).
 */
export const startClockSync = (waitMs = 4000) => {
  if (!started) {
    started = true;
    const resync = () => syncClock().catch(() => {});
    setInterval(resync, RESYNC_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") resync();
    });
  }
  return Promise.race([
    syncClock().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, waitMs)),
  ]);
};

/** Milliseconds since the epoch, by the server's clock. */
export const nowMs = () => Date.now() + offset;

/** The current instant as a Date (for toISOString / timestamps sent to the API). */
export const serverNow = () => new Date(nowMs());

function makePartsFormat() {
  return new Intl.DateTimeFormat("en-CA", {
  timeZone: SHOP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  });
}
let PARTS_FORMAT = makePartsFormat();

/** Shop wall-clock parts of an instant (default: now). */
export const shopParts = (date = serverNow()) => {
  const parts = {};
  PARTS_FORMAT.formatToParts(date).forEach(({ type, value }) => {
    if (type !== "literal") parts[type] = Number(value);
  });
  return parts; // { year, month (1-12), day, hour, minute, second }
};

const pad = (n) => String(n).padStart(2, "0");

/** Today's date in the shop as "YYYY-MM-DD". */
export const shopToday = (date = serverNow()) => {
  const p = shopParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

/** The time in the shop as "HH:MM" (24h). */
export const shopTime = (date = serverNow()) => {
  const p = shopParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};

/**
 * The shop's current wall-clock time as a Date whose *local* fields
 * (getFullYear, getDate, getHours, toLocaleDateString…) read as the time in
 * the shop. A drop-in for `new Date()` in code that does calendar maths or
 * formats "now" with the local getters. Don't send its toISOString() to the
 * server — use serverNow() for instants.
 */
export const shopNowLocal = () => {
  const p = shopParts();
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};
