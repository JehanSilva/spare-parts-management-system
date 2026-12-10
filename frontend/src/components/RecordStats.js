import React from "react";
import { shopNowLocal } from "../services/clock";
import TruncatedChip from "./TruncatedChip";

/**
 * Small stat pieces shared by the Customers and Vehicles pages: the visits /
 * spent / last-visit figures the list endpoints return as `stats`, a number
 * plate badge, and the summary tiles across the top of each page.
 */

export const amount = (v) => parseFloat(v || 0) || 0;

const DAY_MS = 24 * 60 * 60 * 1000;
export const daysAgo = (iso) => (iso ? Math.floor((shopNowLocal() - new Date(iso)) / DAY_MS) : null);

export const agoText = (iso) => {
  const d = daysAgo(iso);
  if (d === null) return "Never";
  if (d <= 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 30) return `${d} days ago`;
  if (d < 365) return `${Math.floor(d / 30)} mo ago`;
  return `${Math.floor(d / 365)} yr ago`;
};

export const shortDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

// A record's sale stats, or zeros when the endpoint didn't send any.
export const statsOf = (x) =>
  x?.stats || { visits: x?.total_sales || 0, spent: 0, owed: 0, last_visit: null, first_visit: null, km_per_month: null };

export const FUEL_TONE = {
  Petrol: "bg-orange-50 text-orange-700",
  Diesel: "bg-slate-100 text-slate-700",
  Hybrid: "bg-emerald-50 text-emerald-700",
  "Plug-in Hybrid": "bg-emerald-50 text-emerald-700",
  Electric: "bg-sky-50 text-sky-700",
};

// Number plate, styled like one so it's the first thing the eye finds.
export const Plate = ({ number, highlight, large }) => (
  <span
    className={`inline-flex items-center rounded-md border-2 font-mono font-black tracking-wider ${
      large ? "px-3 py-1 text-lg" : "px-2.5 py-1 text-sm"
    } ${highlight ? "border-red-500 bg-red-50 text-red-800" : "border-gray-800 bg-amber-50 text-gray-900"}`}
  >
    {number}
  </span>
);

export const StatCell = ({ label, value, sub, tone = "text-gray-900" }) => (
  <div className="min-w-0 px-3 py-2.5">
    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{label}</p>
    <TruncatedChip text={value} className={`block text-sm font-extrabold ${tone}`} />
    {sub && <TruncatedChip text={sub} className="block text-[10px] text-gray-400" />}
  </div>
);

export const SummaryTile = ({ icon: Icon, label, value, sub, tone = "bg-gray-100 text-gray-600", onClick, active }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!onClick}
    className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors ${
      onClick ? "hover:border-gray-300 cursor-pointer" : "cursor-default"
    } ${active ? "border-gray-900 ring-1 ring-gray-900" : "border-gray-200"}`}
  >
    <div className="flex items-center gap-2 mb-2">
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${tone}`}>
        <Icon size={15} />
      </span>
      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{label}</p>
    </div>
    <TruncatedChip text={value} className="block text-2xl font-extrabold text-gray-900" />
    {sub && <TruncatedChip text={sub} className="block text-xs text-gray-500 mt-0.5" />}
  </button>
);

// Filter chips with a live count each.
export const FilterChips = ({ filters, items, value, onChange }) => (
  <div className="flex flex-wrap gap-2">
    {filters.map((x) => {
      const count = items.filter(x.test).length;
      const on = value === x.id;
      return (
        <button
          key={x.id}
          onClick={() => onChange(x.id)}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
            on ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
          }`}
        >
          {x.label} <span className={on ? "text-white/70" : "text-gray-400"}>{count}</span>
        </button>
      );
    })}
  </div>
);
