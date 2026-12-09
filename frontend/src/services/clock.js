import axios from "axios";
import API from "./api";

/**
 * The shop's clock: the server's time, in Sri Lanka time (Asia/Colombo,
 * GMT+5:30), whatever the device's own clock or time zone says.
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
export const SHOP_TZ = "Asia/Colombo";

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

const PARTS_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: SHOP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Sri Lanka wall-clock parts of an instant (default: now). */
export const shopParts = (date = serverNow()) => {
  const parts = {};
  PARTS_FORMAT.formatToParts(date).forEach(({ type, value }) => {
    if (type !== "literal") parts[type] = Number(value);
  });
  return parts; // { year, month (1-12), day, hour, minute, second }
};

const pad = (n) => String(n).padStart(2, "0");

/** Today's date in Sri Lanka as "YYYY-MM-DD". */
export const shopToday = (date = serverNow()) => {
  const p = shopParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

/** The time in Sri Lanka as "HH:MM" (24h). */
export const shopTime = (date = serverNow()) => {
  const p = shopParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};

/**
 * Sri Lanka's current wall-clock time as a Date whose *local* fields
 * (getFullYear, getDate, getHours, toLocaleDateString…) read as the time in
 * Sri Lanka. A drop-in for `new Date()` in code that does calendar maths or
 * formats "now" with the local getters. Don't send its toISOString() to the
 * server — use serverNow() for instants.
 */
export const shopNowLocal = () => {
  const p = shopParts();
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};
