import React from "react";
import { BusinessLogo, addressOneLine, businessName } from "./business";
import { useSettings } from "../context/SettingsContext";
import { shopNowLocal } from "../services/clock";

/**
 * Printable A4 Daily and Monthly reports (Daily Report page → Download PDF).
 * Laid out for paper rather than copied from the screen: letterhead, a row
 * of key figures, a profit statement, then the detail tables. Charts are drawn
 * as plain bars in table cells, which print crisply where SVG charts don't.
 * Same sheet geometry as the A4 invoice / purchase order (see .report-doc in
 * index.css: the printed page supplies the margins).
 */

// ─── Formatting ───────────────────────────────────────────────────────────────
const num = (v) => parseFloat(v || 0) || 0;
const money = (v) =>
  `Rs ${num(v).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedMoney = (v) => (num(v) < 0 ? `− ${money(-num(v))}` : money(v));
const pct = (v) => `${num(v).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const fromISO = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const dayLabel = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) =>
  fromISO(iso).toLocaleDateString("en-GB", opts);
const generatedAt = () =>
  shopNowLocal().toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

const PAYMENT_LABEL = { PAID: "Paid", PARTIAL: "Partial", CREDIT: "Credit" };
const SALARY_LABEL = { PAID: "Paid", CALCULATED: "Calculated", ESTIMATED: "Estimated" };

// ─── Building blocks ──────────────────────────────────────────────────────────
export const Sheet = ({ children }) => (
  <div
    className="report-doc bg-white text-black mx-auto text-[10.5px] leading-snug"
    style={{ width: "210mm", minHeight: "297mm", padding: "12mm", fontFamily: "Helvetica, Arial, sans-serif" }}
  >
    {children}
  </div>
);

export const Letterhead = ({ title, period, inProgress }) => {
  const { business } = useSettings();
  return (
  <div className="border-b-2 border-red-600 pb-3 mb-4">
    <div className="flex justify-between items-start gap-6">
      <div className="flex items-center gap-3">
        <BusinessLogo business={business} className="w-24 h-auto max-h-20 object-contain" />
        <div className="leading-relaxed text-gray-700">
          <div className="font-bold text-gray-900 text-[12px]">{businessName(business)}</div>
          {addressOneLine(business) && <div>{addressOneLine(business)}</div>}
          {business.phone && <div>{business.phone}</div>}
        </div>
      </div>
      <div className="text-right">
        <div className="text-[22px] font-bold tracking-tight leading-none">{title}</div>
        <div className="text-[13px] font-semibold text-gray-800 mt-1.5">{period}</div>
        <div className="text-gray-500 mt-1">Generated {generatedAt()}</div>
        {inProgress && (
          <div className="inline-block mt-1.5 px-2 py-0.5 rounded border border-amber-400 bg-amber-50 text-amber-800 font-bold text-[9.5px] uppercase tracking-wide">
            {inProgress}
          </div>
        )}
      </div>
    </div>
  </div>
  );
};

// One key figure. `tone` colours the value only, so the row stays calm.
const Kpi = ({ label, value, sub, tone = "text-gray-900" }) => (
  <div className="border border-gray-200 rounded-md px-3 py-2 break-inside-avoid">
    <div className="text-[8.5px] font-bold uppercase tracking-wider text-gray-500">{label}</div>
    <div className={`text-[15px] font-black mt-0.5 ${tone}`}>{value}</div>
    {sub && <div className="text-[9px] text-gray-500 mt-0.5 leading-tight">{sub}</div>}
  </div>
);

const Section = ({ title, aside, children, className = "" }) => (
  <section className={`mt-5 ${className}`}>
    <h3 className="flex items-baseline justify-between gap-3 text-[11.5px] font-bold uppercase tracking-wider text-gray-900 border-b border-gray-300 pb-1 mb-2">
      <span>{title}</span>
      {aside && <span className="text-[9.5px] font-semibold normal-case tracking-normal text-gray-500">{aside}</span>}
    </h3>
    {children}
  </section>
);

// A statement line ("Revenue ........ Rs x"). `strong` for subtotals.
const Line = ({ label, value, strong, minus, tone, note, indent }) => (
  <tr className={strong ? "border-t border-gray-400" : ""}>
    <td className={`py-1 pr-2 ${indent ? "pl-4 text-[9.5px] text-gray-500" : strong ? "font-bold text-gray-900" : "text-gray-700"}`}>
      {minus && <span className="text-gray-400 mr-1">less</span>}
      {label}
      {note && <span className="block text-[9px] text-gray-500 font-normal">{note}</span>}
    </td>
    <td className={`py-1 text-right whitespace-nowrap ${strong ? "font-black" : "font-semibold"} ${tone || "text-gray-900"}`}>
      {minus ? `− ${money(value)}` : signedMoney(value)}
    </td>
  </tr>
);

const profitTone = (v) => (num(v) >= 0 ? "text-emerald-700" : "text-red-700");

// Horizontal bar for in-table charts.
const Bar = ({ value, max, color = "#dc2626" }) => (
  <div className="h-2 bg-gray-100 rounded-sm overflow-hidden">
    <div className="h-full rounded-sm" style={{ width: `${max > 0 ? Math.max(0, (num(value) / max) * 100) : 0}%`, background: color }} />
  </div>
);

const Th = ({ children, right, center, className = "" }) => (
  <th className={`py-1.5 px-2 font-bold ${right ? "text-right" : center ? "text-center" : "text-left"} ${className}`}>{children}</th>
);
const TableHead = ({ children }) => (
  <thead>
    <tr className="bg-gray-900 text-white text-[8.5px] uppercase tracking-wider">{children}</tr>
  </thead>
);

const Notes = ({ children }) => (
  <p className="mt-6 pt-2 border-t border-gray-200 text-[8.5px] text-gray-500 leading-relaxed">{children}</p>
);

const Empty = ({ children }) => (
  <p className="py-3 text-center text-gray-500 italic border border-dashed border-gray-300 rounded">{children}</p>
);

// ─── Daily ────────────────────────────────────────────────────────────────────
// What sold today, merged across sales: parts by part number, labour by description.
const topItems = (sales, limit = 8) => {
  const map = new Map();
  sales.forEach((s) =>
    s.items.forEach((it) => {
      const key =
        it.item_type === "LABOR" ? `L:${it.part_name}` : it.item_type === "OUTSIDE" ? `O:${it.part_name.toLowerCase()}` : `P:${it.part_number}`;
      const number = it.item_type === "LABOR" ? "Repair / Labour" : it.item_type === "OUTSIDE" ? "Unregistered part" : it.part_number;
      const row = map.get(key) || { name: it.part_name, number, qty: 0, revenue: 0, profit: 0 };
      row.qty += it.quantity;
      row.revenue += num(it.total_price);
      row.profit += num(it.profit);
      map.set(key, row);
    })
  );
  return [...map.values()].sort((a, b) => b.revenue - a.revenue).slice(0, limit);
};

export const DailyReportDocument = ({ r }) => {
  const sales = r.sales || [];
  const hours = (r.chart_data || []).filter((h) => h.sales > 0 || num(h.revenue) > 0);
  const maxHour = Math.max(0, ...hours.map((h) => num(h.revenue)));
  const items = topItems(sales);
  const maxItem = Math.max(0, ...items.map((i) => i.revenue));
  const byStatus = sales.reduce((acc, s) => ({ ...acc, [s.payment_status]: (acc[s.payment_status] || 0) + 1 }), {});
  const owed = num(r.balance_due);
  const profit = num(r.today_profit);

  let comparison = "No earlier sales to compare against yet.";
  if (r.avg_daily_revenue !== null && r.avg_daily_revenue !== undefined) {
    const change = r.percentage_change;
    comparison =
      change === null || change === undefined
        ? `An average day brings in ${money(r.avg_daily_revenue)}.`
        : `${change >= 0 ? "Up" : "Down"} ${pct(Math.abs(change))} on an average day (${money(r.avg_daily_revenue)}).`;
  }

  return (
    <Sheet>
      <Letterhead
        title="DAILY REPORT"
        period={dayLabel(r.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        inProgress={r.is_today ? "Day in progress — figures so far" : null}
      />

      <div className="grid grid-cols-3 gap-2">
        <Kpi
          label="Sales"
          value={r.today_sales_count}
          sub={`${r.today_sales_count ? `Average ${money(r.average_sale)}` : "No completed sales"}${r.cancelled_count ? ` · ${r.cancelled_count} cancelled` : ""}`}
        />
        <Kpi label="Revenue" value={money(r.today_revenue)} sub={`Parts ${money(r.parts_revenue)} · Labour ${money(r.labor_revenue)}`} />
        <Kpi
          label={profit >= 0 ? "Gross profit" : "Gross loss"}
          value={signedMoney(profit)}
          tone={profitTone(profit)}
          sub={`Parts ${signedMoney(r.parts_profit)} · Labour ${signedMoney(r.labor_profit)} · Margin ${pct(r.margin_percentage)}`}
        />
        <Kpi label="Cost of parts sold" value={money(r.total_investment)} sub={`${plural(r.units_sold, "part unit")} sold`} />
        <Kpi label="Collected" value={money(r.collected)} sub={r.today_sales_count ? (owed > 0 ? "Part of today's sales" : "All of today's sales") : "—"} />
        <Kpi label="Still owed" value={money(owed)} tone={owed > 0 ? "text-red-700" : "text-gray-900"} sub={`${owed > 0 ? "Credit & partial sales" : "Nothing outstanding"}${num(r.written_off_today) > 0 ? ` · ${money(r.written_off_today)} written off today` : ""}`} />
      </div>

      <div className="grid grid-cols-2 gap-5">
        <Section title="Profit summary">
          <table className="w-full">
            <tbody>
              <Line label="Parts sales" value={r.parts_revenue} />
              <Line label="Labour / repairs" value={r.labor_revenue} />
              <Line label="Revenue" value={r.today_revenue} strong note={num(r.discount_total) > 0 ? `After ${money(r.discount_total)} of discounts` : null} />
              <Line label="Cost of parts sold" value={r.total_investment} minus />
              {num(r.labor_cost) > 0 && <Line label="Outside repair costs" value={r.labor_cost} minus />}
              <Line label={profit >= 0 ? "Gross profit" : "Gross loss"} value={profit} strong tone={profitTone(profit)} />
              <Line label="of which from parts" value={r.parts_profit} tone="text-gray-600" indent />
              <Line label="of which from labour" value={r.labor_profit} tone="text-gray-600" indent />
            </tbody>
          </table>
        </Section>

        <Section title="Payments & performance">
          <table className="w-full">
            <tbody>
              <tr><td className="py-1 text-gray-700">Paid in full</td><td className="py-1 text-right font-semibold">{plural(byStatus.PAID || 0, "sale")}</td></tr>
              <tr><td className="py-1 text-gray-700">Part paid</td><td className="py-1 text-right font-semibold">{plural(byStatus.PARTIAL || 0, "sale")}</td></tr>
              <tr><td className="py-1 text-gray-700">On credit</td><td className="py-1 text-right font-semibold">{plural(byStatus.CREDIT || 0, "sale")}</td></tr>
              <Line label="Collected" value={r.collected} strong />
              {owed > 0 && <Line label="Still owed" value={owed} tone="text-red-700" />}
            </tbody>
          </table>
          <p className="mt-2 px-2 py-1.5 rounded bg-gray-50 border border-gray-200 text-gray-700">{comparison}</p>
        </Section>
      </div>

      {hours.length > 0 && (
        <Section title="Sales by hour" aside={`Busiest: ${hours.reduce((a, b) => (num(b.revenue) > num(a.revenue) ? b : a)).hour}`}>
          <table className="w-full border-collapse">
            <TableHead>
              <Th className="w-20">Hour</Th>
              <Th center className="w-14">Sales</Th>
              <Th />
              <Th right className="w-28">Revenue</Th>
              <Th right className="w-28">Profit</Th>
            </TableHead>
            <tbody>
              {hours.map((h) => (
                <tr key={h.hour} className="border-b border-gray-100">
                  <td className="py-1 px-2 font-semibold">{h.hour}</td>
                  <td className="py-1 px-2 text-center">{h.sales}</td>
                  <td className="py-1 px-2"><Bar value={h.revenue} max={maxHour} /></td>
                  <td className="py-1 px-2 text-right">{money(h.revenue)}</td>
                  <td className={`py-1 px-2 text-right font-semibold ${profitTone(h.profit)}`}>{signedMoney(h.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {items.length > 0 && (
        <Section title="Top items" aside="By revenue">
          <table className="w-full border-collapse">
            <TableHead>
              <Th className="w-6">#</Th>
              <Th>Item</Th>
              <Th center className="w-12">Qty</Th>
              <Th className="w-32">Share</Th>
              <Th right className="w-28">Revenue</Th>
              <Th right className="w-28">Profit</Th>
            </TableHead>
            <tbody>
              {items.map((it, i) => (
                <tr key={`${it.name}-${it.number}`} className="border-b border-gray-100">
                  <td className="py-1 px-2 text-gray-400">{i + 1}</td>
                  <td className="py-1 px-2">
                    <span className="font-semibold text-gray-900">{it.name}</span>
                    <span className="ml-1.5 font-mono text-[9px] text-gray-500">{it.number}</span>
                  </td>
                  <td className="py-1 px-2 text-center">{it.qty}</td>
                  <td className="py-1 px-2"><Bar value={it.revenue} max={maxItem} color="#111827" /></td>
                  <td className="py-1 px-2 text-right">{money(it.revenue)}</td>
                  <td className={`py-1 px-2 text-right font-semibold ${profitTone(it.profit)}`}>{signedMoney(it.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title="Sales detail" aside={plural(sales.length, "sale")}>
        {sales.length === 0 ? (
          <Empty>{r.is_today ? "No sales yet today." : "No sales on this day."}</Empty>
        ) : (
          <table className="w-full border-collapse">
            <TableHead>
              <Th>Item</Th>
              <Th center className="w-10">Qty</Th>
              <Th right className="w-24">Unit price</Th>
              <Th right className="w-20">Discount</Th>
              <Th right className="w-24">Total</Th>
              <Th right className="w-24">Profit</Th>
            </TableHead>
            {sales.map((s) => (
              <tbody key={s.id} className="break-inside-avoid">
                <tr className="bg-gray-100 border-t border-gray-300">
                  <td colSpan={6} className="py-1 px-2">
                    <span className="font-mono font-bold mr-2">{s.time}</span>
                    {s.vehicle_number && <span className="font-bold mr-2">{s.vehicle_number}</span>}
                    <span className="text-gray-700 mr-2">{s.customer_name || "Walk-in"}</span>
                    <span className={`font-bold text-[9px] uppercase ${s.payment_status === "PAID" ? "text-emerald-700" : "text-red-700"}`}>
                      {PAYMENT_LABEL[s.payment_status] || s.payment_status}
                      {num(s.balance_due) > 0 && ` · ${money(s.balance_due)} due`}
                    </span>
                    <span className="float-right font-black">{money(s.total_amount)}</span>
                  </td>
                </tr>
                {s.items.map((it, i) => (
                  <tr key={i} className="border-b border-gray-100">
                    <td className="py-1 px-2 pl-4">
                      <span className="text-gray-900">{it.part_name}</span>
                      <span className="ml-1.5 font-mono text-[9px] text-gray-500">{it.item_type === "LABOR" ? "Labour" : it.item_type === "OUTSIDE" ? "Unregistered part" : it.part_number}</span>
                      {it.price_raised && <span className="ml-1.5 text-[9px] font-bold text-amber-700">price raised from {num(it.list_price).toLocaleString()}</span>}
                    </td>
                    <td className="py-1 px-2 text-center">{it.quantity}</td>
                    <td className="py-1 px-2 text-right">{money(it.unit_price)}</td>
                    <td className="py-1 px-2 text-right text-red-700">{num(it.discount_total) > 0 ? `− ${money(it.discount_total)}` : "—"}</td>
                    <td className="py-1 px-2 text-right font-semibold">{money(it.total_price)}</td>
                    <td className={`py-1 px-2 text-right ${profitTone(it.profit)}`}>{signedMoney(it.profit)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot className="break-inside-avoid">
              <tr className="border-t-2 border-gray-900">
                <td colSpan={4} className="py-1.5 px-2 text-right font-bold uppercase text-[9px] tracking-wider">Total revenue</td>
                <td className="py-1.5 px-2 text-right font-black">{money(r.today_revenue)}</td>
                <td className={`py-1.5 px-2 text-right font-black ${profitTone(profit)}`}>{signedMoney(profit)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </Section>

      <Notes>
        Profit uses each part's cost at the time it was sold; labour has no cost of its own beyond any outside repair cost recorded on the
        job. Cancelled sales are excluded. "Still owed" is the unpaid balance of this day's credit and part-paid sales as of when this
        report was generated.
      </Notes>
    </Sheet>
  );
};

// ─── Monthly ──────────────────────────────────────────────────────────────────
export const MonthlyReportDocument = ({ r, monthLabel, today }) => {
  const profit = num(r.today_profit);
  const afterSalaries = num(r.profit_after_salaries);
  const hasCheques = num(r.cheque_cost) > 0;
  const hasWriteOffs = num(r.written_off) > 0;
  const bottomLine = hasWriteOffs ? num(r.profit_after_write_offs) : hasCheques ? num(r.profit_after_cheques) : afterSalaries;
  // "Profit after salaries", "… salaries & cheques", "… salaries, cheques & write-offs".
  const deducted = ["salaries", hasCheques && "cheques", hasWriteOffs && "write-offs"].filter(Boolean);
  const bottomLabel = `Profit after ${deducted.length > 1 ? `${deducted.slice(0, -1).join(", ")} & ${deducted[deducted.length - 1]}` : deducted[0]}`;
  const bottomMargin = hasWriteOffs ? r.profit_after_write_offs_margin : hasCheques ? r.profit_after_cheques_margin : r.profit_after_salaries_margin;
  // Only days that traded are listed; the quiet ones are counted underneath,
  // so a slow month doesn't print a page of dashes.
  const elapsed = (r.daily || []).filter((d) => d.date <= today);
  const days = elapsed.filter((d) => d.sales > 0 || num(d.balance_due) > 0);
  const quietDays = elapsed.length - days.length;
  const maxDay = Math.max(0, ...days.map((d) => num(d.revenue)));
  const salaries = r.salary_breakdown || [];
  const cheques = r.cheque_breakdown || [];
  const prev = r.previous || {};
  const prevName = prev.month ? new Date(prev.year, prev.month - 1, 1).toLocaleDateString("en-GB", { month: "long" }) : "last month";
  const owed = num(r.balance_due);
  const estimated = r.salary_source === "estimate" || r.salary_source === "mixed";
  const labour = num(r.labor_revenue);
  const change = (v) =>
    v === null || v === undefined ? "—" : `${v >= 0 ? "▲" : "▼"} ${pct(Math.abs(v))}`;

  return (
    <Sheet>
      <Letterhead title="MONTHLY REPORT" period={monthLabel} inProgress={r.is_current_month ? "Month in progress — figures so far" : null} />

      <div className="grid grid-cols-3 gap-2">
        <Kpi
          label="Sales"
          value={r.today_sales_count}
          sub={r.days_with_sales ? `${plural(r.days_with_sales, "trading day")} · ${money(r.average_per_trading_day)}/day` : "No completed sales"}
        />
        <Kpi label="Revenue" value={money(r.today_revenue)} sub={`Parts ${money(r.parts_revenue)} · Labour ${money(r.labor_revenue)}`} />
        <Kpi
          label={profit >= 0 ? "Gross profit" : "Gross loss"}
          value={signedMoney(profit)}
          tone={profitTone(profit)}
          sub={`Parts ${signedMoney(r.parts_profit)} · Labour ${signedMoney(r.labor_profit)} · Margin ${pct(r.margin_percentage)}`}
        />
        <Kpi label="Cost of parts sold" value={money(r.total_investment)} sub={`${plural(r.units_sold, "part unit")} sold`} />
        <Kpi label="Collected" value={money(r.collected)} tone="text-gray-900" sub={owed > 0 ? `${money(owed)} still owed` : "Nothing outstanding"} />
        <Kpi
          label={bottomLabel}
          value={signedMoney(bottomLine)}
          tone={profitTone(bottomLine)}
          sub={`${pct(bottomMargin)} of revenue`}
        />
      </div>

      <div className="grid grid-cols-2 gap-5">
        <Section title="Profit statement">
          <table className="w-full">
            <tbody>
              <Line label="Parts sales" value={r.parts_revenue} />
              <Line label="Labour / repairs" value={r.labor_revenue} />
              <Line label="Revenue" value={r.today_revenue} strong />
              <Line label="Cost of parts sold" value={r.total_investment} minus />
              {num(r.labor_cost) > 0 && <Line label="Outside repair costs" value={r.labor_cost} minus />}
              <Line label={profit >= 0 ? "Gross profit" : "Gross loss"} value={profit} strong tone={profitTone(profit)} />
              <Line label="of which from parts" value={r.parts_profit} tone="text-gray-600" indent />
              <Line label="of which from labour" value={r.labor_profit} tone="text-gray-600" indent />
              <Line label="Salaries (incl. EPF/ETF)" value={r.salary_cost} minus note={estimated ? "Partly estimated from attendance" : null} />
              <Line label="Profit after salaries" value={afterSalaries} strong tone={profitTone(afterSalaries)} />
              {hasCheques && (
                <>
                  <Line
                    label="Supplier cheques from profit"
                    value={r.cheques_from_profit}
                    minus
                    note={`${money(r.cheque_cost)} due; ${money(r.cheques_from_parts_cost)} covered by cost of parts sold`}
                  />
                  <Line label="Profit after cheques" value={r.profit_after_cheques} strong tone={profitTone(r.profit_after_cheques)} />
                </>
              )}
              {hasWriteOffs && (
                <>
                  <Line
                    label="Customer balances written off"
                    value={r.written_off}
                    minus
                    note={`${plural(r.written_off_count, "write-off")} this month (disputes / bad debts)`}
                  />
                  <Line label="Profit after write-offs" value={r.profit_after_write_offs} strong tone={profitTone(r.profit_after_write_offs)} />
                </>
              )}
            </tbody>
          </table>
        </Section>

        <Section title={`Compared with ${prevName}`}>
          {prev.revenue === null || prev.revenue === undefined ? (
            <p className="text-gray-600">No earlier sales to compare against yet.</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-[8.5px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                  <th className="py-1 text-left font-bold" />
                  <th className="py-1 text-right font-bold">{prev.partial ? `${prevName} 1–${prev.through_day}` : prevName}</th>
                  <th className="py-1 text-right font-bold">This month</th>
                  <th className="py-1 text-right font-bold">Change</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-gray-100">
                  <td className="py-1 text-gray-700">Revenue</td>
                  <td className="py-1 text-right">{money(prev.revenue)}</td>
                  <td className="py-1 text-right font-semibold">{money(r.today_revenue)}</td>
                  <td className={`py-1 text-right font-bold ${num(prev.revenue_change) >= 0 ? "text-emerald-700" : "text-red-700"}`}>{change(prev.revenue_change)}</td>
                </tr>
                <tr className="border-b border-gray-100">
                  <td className="py-1 text-gray-700">Gross profit</td>
                  <td className="py-1 text-right">{signedMoney(prev.profit)}</td>
                  <td className="py-1 text-right font-semibold">{signedMoney(profit)}</td>
                  <td className={`py-1 text-right font-bold ${num(prev.profit_change) >= 0 ? "text-emerald-700" : "text-red-700"}`}>{change(prev.profit_change)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {prev.partial && <p className="mt-1 text-[9px] text-gray-500">Compared over the same days, as the month is still running.</p>}
          <table className="w-full mt-3">
            <tbody>
              {r.best_day && (
                <tr>
                  <td className="py-1 text-gray-700">Best day</td>
                  <td className="py-1 text-right font-semibold">{dayLabel(r.best_day.date)} · {money(r.best_day.revenue)}</td>
                </tr>
              )}
              <tr>
                <td className="py-1 text-gray-700">Discounts given</td>
                <td className="py-1 text-right font-semibold">{money(r.discount_total)}</td>
              </tr>
              {r.cancelled_count > 0 && (
                <tr>
                  <td className="py-1 text-gray-700">Cancelled sales</td>
                  <td className="py-1 text-right font-semibold">{r.cancelled_count}</td>
                </tr>
              )}
            </tbody>
          </table>
        </Section>
      </div>

      <Section
        title="Day by day"
        aside={`${plural(days.length, "trading day")}${quietDays ? ` · ${plural(quietDays, "day")} with no sales` : ""}${r.best_day ? " · ★ best day" : ""}`}
      >
        <table className="w-full border-collapse report-compact">
          <TableHead>
            <Th className="w-24">Date</Th>
            <Th center className="w-12">Sales</Th>
            <Th />
            <Th right className="w-24">Revenue</Th>
            <Th right className="w-24">Profit</Th>
            <Th right className="w-24">Collected</Th>
            <Th right className="w-20">Owed</Th>
          </TableHead>
          <tbody>
            {days.map((d) => {
              const quiet = d.sales === 0;
              return (
                <tr key={d.date} className={`border-b border-gray-100 ${quiet ? "text-gray-400" : ""}`}>
                  <td className="py-0.5 px-2 whitespace-nowrap">
                    {dayLabel(d.date)}
                    {r.best_day && r.best_day.date === d.date && <span className="ml-1 text-amber-600">★</span>}
                  </td>
                  <td className="py-0.5 px-2 text-center">{quiet ? "—" : d.sales}</td>
                  <td className="py-0.5 px-2">{!quiet && <Bar value={d.revenue} max={maxDay} />}</td>
                  <td className="py-0.5 px-2 text-right">{quiet ? "—" : money(d.revenue)}</td>
                  <td className={`py-0.5 px-2 text-right ${quiet ? "" : profitTone(d.profit)}`}>{quiet ? "—" : signedMoney(d.profit)}</td>
                  <td className="py-0.5 px-2 text-right">{quiet ? "—" : money(d.collected)}</td>
                  <td className={`py-0.5 px-2 text-right ${num(d.balance_due) > 0 ? "text-red-700 font-semibold" : ""}`}>
                    {num(d.balance_due) > 0 ? money(d.balance_due) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="break-inside-avoid">
            <tr className="border-t-2 border-gray-900 font-bold">
              <td className="py-1.5 px-2 uppercase text-[9px] tracking-wider">Month total</td>
              <td className="py-1.5 px-2 text-center">{r.today_sales_count}</td>
              <td />
              <td className="py-1.5 px-2 text-right">{money(r.today_revenue)}</td>
              <td className={`py-1.5 px-2 text-right ${profitTone(profit)}`}>{signedMoney(profit)}</td>
              <td className="py-1.5 px-2 text-right">{money(r.collected)}</td>
              <td className={`py-1.5 px-2 text-right ${owed > 0 ? "text-red-700" : ""}`}>{owed > 0 ? money(owed) : "—"}</td>
            </tr>
          </tfoot>
        </table>
      </Section>

      <Section title="Top selling parts">
        {r.top_parts && r.top_parts.length > 0 ? (
          <table className="w-full border-collapse">
            <TableHead>
              <Th className="w-6">#</Th>
              <Th>Part</Th>
              <Th center className="w-12">Qty</Th>
              <Th right className="w-28">Revenue</Th>
              <Th right className="w-28">Profit</Th>
            </TableHead>
            <tbody>
              {r.top_parts.map((p, i) => (
                <tr key={p.part_id || `outside-${p.part_name}`} className="border-b border-gray-100">
                  <td className="py-1 px-2 text-gray-400">{i + 1}</td>
                  <td className="py-1 px-2">
                    <span className="font-semibold text-gray-900">{p.part_name}</span>
                    <span className="ml-1.5 font-mono text-[9px] text-gray-500">{p.part_number}</span>
                  </td>
                  <td className="py-1 px-2 text-center">{p.quantity}</td>
                  <td className="py-1 px-2 text-right">{money(p.revenue)}</td>
                  <td className={`py-1 px-2 text-right font-semibold ${profitTone(p.profit)}`}>{signedMoney(p.profit)}</td>
                </tr>
              ))}
              {labour > 0 && (
                <tr className="border-t border-gray-300">
                  <td />
                  <td className="py-1 px-2 font-semibold text-gray-900">Repair / Labour (all jobs)</td>
                  <td className="py-1 px-2 text-center text-gray-400">—</td>
                  <td className="py-1 px-2 text-right">{money(labour)}</td>
                  <td className="py-1 px-2 text-right font-semibold text-emerald-700">{money(labour - num(r.labor_cost))}</td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <Empty>No parts sold {r.is_current_month ? "yet this month" : "in this month"}.</Empty>
        )}
      </Section>

      <div className="grid grid-cols-2 gap-5">
        <Section title="Salaries" aside={money(r.salary_cost)}>
          {salaries.length ? (
            <table className="w-full border-collapse">
              <TableHead>
                <Th>Employee</Th>
                <Th className="w-20">Status</Th>
                <Th right className="w-24">Cost</Th>
              </TableHead>
              <tbody>
                {salaries.map((s) => (
                  <tr key={s.employee} className="border-b border-gray-100">
                    <td className="py-1 px-2">
                      <span className="font-semibold text-gray-900">{s.name}</span>
                      {s.role && <span className="block text-[9px] text-gray-500">{s.role}</span>}
                    </td>
                    <td className="py-1 px-2 text-[9px] font-bold uppercase text-gray-600">{SALARY_LABEL[s.source] || s.source}</td>
                    <td className="py-1 px-2 text-right">
                      {money(s.cost)}
                      {num(s.employer_contributions) > 0 && (
                        <span className="block text-[9px] text-gray-500">incl. {money(s.employer_contributions)} EPF/ETF</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No employees on the payroll this month.</Empty>
          )}
        </Section>

        <Section title="Supplier cheques & payments" aside={hasCheques ? money(r.cheque_cost) : null}>
          {cheques.length ? (
            <table className="w-full border-collapse">
              <TableHead>
                <Th>Supplier</Th>
                <Th className="w-20">Date</Th>
                <Th right className="w-24">Amount</Th>
              </TableHead>
              <tbody>
                {cheques.map((c) => (
                  <tr key={c.id} className="border-b border-gray-100">
                    <td className="py-1 px-2">
                      <span className="font-semibold text-gray-900">{c.supplier_name}</span>
                      <span className="block text-[9px] text-gray-500">
                        {c.method === "CASH" ? "Cash" : `Cheque #${c.cheque_number}`} · {String(c.status).toLowerCase()}
                        {c.invoice_numbers && c.invoice_numbers.length > 0 && ` · ${c.invoice_numbers.join(", ")}`}
                      </span>
                    </td>
                    <td className="py-1 px-2 whitespace-nowrap">{c.cheque_date ? dayLabel(String(c.cheque_date).slice(0, 10), { day: "numeric", month: "short" }) : "—"}</td>
                    <td className="py-1 px-2 text-right">{money(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No supplier cheques dated this month.</Empty>
          )}
        </Section>
      </div>

      <Notes>
        Profit uses each part's cost at the time it was sold. Cancelled sales are excluded. Salaries are each employee's gross pay plus the
        shop's 12% EPF and 3% ETF — from Payroll where it has been calculated, otherwise estimated from attendance
        {r.is_current_month ? " assuming the rest of the month is worked" : ""}; salary advances aren't an extra cost. Supplier cheques dated
        this month are paid first from the cost of parts sold this month, and only the excess comes out of profit.
      </Notes>
    </Sheet>
  );
};
