import React from "react";
import { Sheet, Letterhead } from "./ReportDocument";
import { INSPECTION_CATEGORIES } from "./inspectionSchema";
import { customerDisplayName } from "./customerName";
import { businessName } from "./business";
import { useSettings } from "../context/SettingsContext";

/**
 * Vehicle Service Record — an A4 printout for the vehicle's owner, listing
 * every completed job (and inspection) on the plate in date order, with the
 * mileage at each visit and what was done and charged. Printed through
 * window.print() like the other documents; uses the .report-doc sheet
 * geometry from ReportDocument / index.css.
 *
 * `jobs` are SaleSerializer rows (cancelled ones already filtered out by the
 * caller), `inspections` are VehicleInspectionSerializer rows. Shop cost
 * (unit_cost) is deliberately never shown — this goes to the customer.
 */

const num = (v) => parseFloat(v || 0) || 0;
const money = (v) =>
  `Rs ${num(v).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const km = (v) => (v != null && v !== "" ? `${Number(v).toLocaleString()} km` : "—");
const dateLabel = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const isoLabel = (iso) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
const invoiceNo = (sale) => String(sale.id || "").substring(0, 8).toUpperCase();

const Fact = ({ label, value }) => (
  <div>
    <div className="text-[8.5px] font-bold uppercase tracking-wider text-gray-500">{label}</div>
    <div className="font-semibold text-gray-900 mt-0.5">{value || "—"}</div>
  </div>
);

const Kpi = ({ label, value, sub }) => (
  <div className="border border-gray-200 rounded-md px-3 py-2 break-inside-avoid">
    <div className="text-[8.5px] font-bold uppercase tracking-wider text-gray-500">{label}</div>
    <div className="text-[15px] font-black mt-0.5 text-gray-900">{value}</div>
    {sub && <div className="text-[9px] text-gray-500 mt-0.5 leading-tight">{sub}</div>}
  </div>
);

const JobEntry = ({ job }) => {
  const parts = job.items.filter((i) => i.item_type !== "LABOR");
  const labour = job.items.filter((i) => i.item_type === "LABOR");
  const rows = (items) =>
    items.map((item) => (
      <tr key={item.id} className="border-b border-gray-100 align-top">
        <td className="py-1 pr-2">
          {item.part_name || item.description}
          {item.warranty_period_months > 0 && (
            <span className="ml-1.5 text-[9px] text-green-700 font-semibold">
              {item.warranty_period_months} mo warranty
            </span>
          )}
        </td>
        <td className="py-1 pr-2 text-gray-500 font-mono text-[9.5px]">
          {item.item_type === "LABOR"
            ? "Labour"
            : item.item_type === "OUTSIDE"
              ? "—"
              : [item.part_number, item.part_brand].filter(Boolean).join(" · ")}
        </td>
        <td className="py-1 pr-2 text-right">{item.quantity}</td>
        <td className="py-1 pr-2 text-right">{money(item.unit_price)}</td>
        <td className="py-1 text-right font-semibold">{money(item.total_price)}</td>
      </tr>
    ));

  return (
    <div className="mt-4 border border-gray-300 rounded-md overflow-hidden">
      <div className="flex justify-between items-center gap-4 px-3 py-1.5 bg-gray-100 border-b border-gray-300 break-inside-avoid">
        <div className="flex items-center gap-4">
          <span className="font-bold text-[11.5px]">{dateLabel(job.created_at)}</span>
          <span className="text-gray-600">Invoice #{invoiceNo(job)}</span>
          <span className="font-semibold">Mileage: {km(job.mileage)}</span>
        </div>
        <span className="font-bold text-[11.5px]">{money(job.total_amount)}</span>
      </div>
      <div className="px-3 py-1.5">
        <table className="w-full">
          <thead>
            <tr className="text-[8.5px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
              <th className="text-left font-bold py-1 pr-2">Item / Work done</th>
              <th className="text-left font-bold py-1 pr-2 w-[26%]">Part no. / Brand</th>
              <th className="text-right font-bold py-1 pr-2 w-[6%]">Qty</th>
              <th className="text-right font-bold py-1 pr-2 w-[14%]">Unit price</th>
              <th className="text-right font-bold py-1 w-[14%]">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows(parts)}
            {rows(labour)}
          </tbody>
        </table>
        {job.notes && (
          <p className="mt-1.5 text-[10px] text-gray-700 italic break-inside-avoid">
            <span className="not-italic font-bold text-gray-500 uppercase text-[8.5px] tracking-wider mr-1.5">Notes</span>
            {job.notes}
          </p>
        )}
      </div>
    </div>
  );
};

const InspectionEntry = ({ inspection }) => {
  const recommendations = INSPECTION_CATEGORIES.map((cat) => [
    cat.title,
    (inspection.recommendations?.[cat.key] || "").trim(),
  ]).filter(([, text]) => text);
  const rating = num(inspection.overall_rating);

  return (
    <div className="mt-4 border border-blue-200 rounded-md overflow-hidden break-inside-avoid">
      <div className="flex justify-between items-center gap-4 px-3 py-1.5 bg-blue-50 border-b border-blue-200">
        <div className="flex items-center gap-4">
          <span className="font-bold text-[11.5px]">{dateLabel(inspection.date || inspection.created_at)}</span>
          <span className="text-blue-800 font-semibold">Vehicle Inspection #{inspection.inspection_number}</span>
          <span className="font-semibold">Mileage: {km(inspection.mileage)}</span>
        </div>
        {rating > 0 && <span className="font-bold text-[11.5px]">Overall {rating.toFixed(0)}%</span>}
      </div>
      <div className="px-3 py-1.5 space-y-1">
        {inspection.inspector_name && (
          <p className="text-gray-600">Inspected by {inspection.inspector_name}</p>
        )}
        {recommendations.length > 0 ? (
          recommendations.map(([title, text]) => (
            <p key={title}>
              <span className="font-bold">{title}:</span> {text}
            </p>
          ))
        ) : (
          <p className="text-gray-500 italic">No recommendations recorded.</p>
        )}
      </div>
    </div>
  );
};

const VehicleServiceRecordDocument = ({ vehicle, jobs = [], inspections = [], from, to }) => {
  const { business } = useSettings();
  const owner = vehicle.customer_details;
  const makeModel = [vehicle.make, vehicle.model].filter(Boolean).join(" ");

  // One timeline, oldest first — read like a service log book.
  const entries = [
    ...jobs.map((job) => ({ kind: "job", at: new Date(job.created_at), job })),
    ...inspections.map((inspection) => ({
      kind: "inspection",
      at: new Date(inspection.date ? `${inspection.date}T${inspection.time || "00:00"}` : inspection.created_at),
      inspection,
    })),
  ].sort((a, b) => a.at - b.at);

  const totalSpent = jobs.reduce((sum, job) => sum + num(job.total_amount), 0);
  const readings = entries
    .map((e) => (e.kind === "job" ? e.job.mileage : e.inspection.mileage))
    .filter((m) => m != null);
  const covered = readings.length > 1 ? Math.max(...readings) - Math.min(...readings) : null;

  const period =
    from || to
      ? `${from ? isoLabel(from) : "First visit"} – ${to ? isoLabel(to) : "Today"}`
      : "Full service history";

  return (
    <Sheet>
      <Letterhead title="Vehicle Service Record" period={period} />

      <div className="grid grid-cols-4 gap-x-6 gap-y-2.5 border border-gray-200 rounded-md px-4 py-3">
        <div>
          <div className="text-[8.5px] font-bold uppercase tracking-wider text-gray-500">Reg. Number</div>
          <div className="inline-block mt-0.5 px-2 py-0.5 border-2 border-gray-900 rounded font-black tracking-wider text-[13px]">
            {vehicle.vehicle_number}
          </div>
        </div>
        <Fact label="Make / Model" value={makeModel} />
        <Fact label="Year" value={vehicle.year} />
        <Fact label="Colour" value={vehicle.color} />
        <Fact label="Fuel" value={vehicle.fuel_type} />
        <Fact label="Chassis Number" value={vehicle.chassis_number} />
        <Fact
          label="Current Mileage"
          value={
            vehicle.current_mileage != null
              ? `${km(vehicle.current_mileage)}${vehicle.mileage_updated_at ? ` (${dateLabel(vehicle.mileage_updated_at)})` : ""}`
              : "—"
          }
        />
        <Fact
          label="Owner"
          value={owner ? [customerDisplayName(owner), owner.phone].filter(Boolean).join(" · ") : "—"}
        />
      </div>

      <div className="grid grid-cols-4 gap-2 mt-4">
        <Kpi label="Service visits" value={jobs.length} />
        <Kpi label="Inspections" value={inspections.length} />
        <Kpi label="Total spent" value={money(totalSpent)} />
        <Kpi
          label="Distance covered"
          value={covered != null ? km(covered) : "—"}
          sub={readings.length > 1 ? `${km(Math.min(...readings))} → ${km(Math.max(...readings))}` : "Needs two mileage readings"}
        />
      </div>

      <h3 className="mt-5 text-[12px] font-bold uppercase tracking-wider text-gray-800 border-b border-gray-300 pb-1">
        Service History
      </h3>
      {entries.length === 0 ? (
        <p className="mt-3 text-gray-500 italic">No services recorded for this period.</p>
      ) : (
        entries.map((e) =>
          e.kind === "job" ? (
            <JobEntry key={`j-${e.job.id}`} job={e.job} />
          ) : (
            <InspectionEntry key={`i-${e.inspection.id}`} inspection={e.inspection} />
          )
        )
      )}

      {jobs.length > 0 && (
        <div className="mt-4 flex justify-end break-inside-avoid">
          <div className="border-t-2 border-gray-900 pt-1.5 text-right">
            <span className="text-gray-600 mr-3">Total for {jobs.length} visit{jobs.length === 1 ? "" : "s"}</span>
            <span className="text-[13px] font-black">{money(totalSpent)}</span>
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-[9.5px] text-gray-500">
        {business.thank_you_note || `Thank you for servicing your vehicle with ${businessName(business)}.`}
      </p>
    </Sheet>
  );
};

export default VehicleServiceRecordDocument;
