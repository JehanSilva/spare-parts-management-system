import React from "react";
import logo from "../assets/logo.png";
import { invoiceBankRows } from "./bankDetails";
import { useSettings } from "../context/SettingsContext";

/**
 * Printable A4 spare-parts quotation on the NSS Auto Engineers letterhead,
 * given to a customer before they buy. Shows each item with its part number,
 * brand, availability and warranty, the totals, validity, terms, and
 * optionally the bank details. Costs and margins are never printed.
 * Same sheet geometry as the invoice / purchase order (.quote-doc in index.css).
 */

const num = (v) => parseFloat(v || 0) || 0;
const money = (v) => num(v).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDate = (iso) =>
  iso
    ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    : "";

// Status labels and badge colours, shared by the list and the editor.
export const QUOTATION_STATUS = {
  DRAFT: { label: "Draft", cls: "bg-gray-100 text-gray-700" },
  SENT: { label: "Sent", cls: "bg-blue-100 text-blue-700" },
  ACCEPTED: { label: "Accepted", cls: "bg-emerald-100 text-emerald-700" },
  DECLINED: { label: "Declined", cls: "bg-red-100 text-red-700" },
  CONVERTED: { label: "Sold", cls: "bg-purple-100 text-purple-700" },
};

export const quotationLineTotal = (item) => Math.max(num(item.unit_price) - num(item.discount), 0) * (parseInt(item.quantity, 10) || 0);

const QuotationDocument = ({ quotation, invoiceAccounts }) => {
  // Signature uploaded in Options; without one the line is left blank to sign.
  const { signatureUrl } = useSettings();
  if (!quotation) return null;
  const {
    quotation_number, date, valid_until, customer_name, customer_phone, customer_address,
    vehicle_number, make_model, items = [], discount, notes, terms, show_bank_details,
  } = quotation;
  const subtotal = items.reduce((sum, item) => sum + quotationLineTotal(item), 0);
  const lineDiscounts = items.reduce((sum, item) => sum + num(item.discount) * (parseInt(item.quantity, 10) || 0), 0);
  const total = Math.max(subtotal - num(discount), 0);
  const showDiscountCol = items.some((i) => num(i.discount) > 0);
  const showWarrantyCol = items.some((i) => (parseInt(i.warranty_months, 10) || 0) > 0);
  const showAvailabilityCol = items.some((i) => (i.availability || "").trim());
  const bankAccounts = show_bank_details ? invoiceBankRows(invoiceAccounts) : [];
  const termLines = (terms || "").split("\n").map((t) => t.trim()).filter(Boolean);

  return (
    <div
      className="quote-doc bg-white text-black mx-auto text-[11px] leading-snug"
      style={{ width: "210mm", minHeight: "297mm", padding: "12mm", fontFamily: "Helvetica, Arial, sans-serif" }}
    >
      {/* Letterhead */}
      <div className="flex justify-between items-start">
        <img src={logo} alt="NSS Auto Engineers" className="w-28 h-auto" />
        <div className="text-right">
          <div className="text-3xl font-bold tracking-tight leading-none">QUOTATION</div>
          <div className="text-gray-500 mt-1.5">No. {quotation_number || "Draft"}</div>
        </div>
      </div>

      <div className="flex justify-between items-start mt-4 gap-6">
        <div className="text-gray-800 leading-relaxed">
          <div className="font-bold text-gray-900">NSS Auto Engineers</div>
          <div>No. 272 Thudella</div>
          <div>Ja-ela, Sri Lanka</div>
          <div>+94 71 618 8187</div>
        </div>
        <table className="text-right leading-relaxed">
          <tbody>
            <tr><td className="text-gray-600 pr-2">Date :</td><td>{longDate(date)}</td></tr>
            {valid_until && <tr><td className="text-gray-600 pr-2">Valid until :</td><td className="font-bold">{longDate(valid_until)}</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Customer & vehicle */}
      <div className="grid grid-cols-2 gap-6 mt-5">
        <div>
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">Quotation for</div>
          <div className="font-bold text-gray-900 text-[12px]">{customer_name || "—"}</div>
          {customer_phone && <div className="text-gray-700">{customer_phone}</div>}
          {customer_address && <div className="text-gray-700 whitespace-pre-line">{customer_address}</div>}
        </div>
        {(vehicle_number || make_model) && (
          <div>
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">Vehicle</div>
            {vehicle_number && <div className="font-bold text-gray-900 text-[12px]">{vehicle_number}</div>}
            {make_model && <div className="text-gray-700">{make_model}</div>}
          </div>
        )}
      </div>

      {/* Items */}
      <table className="w-full border-collapse mt-5">
        <thead>
          <tr className="bg-gray-900 text-white text-[9.5px] uppercase tracking-wider">
            <th className="py-2 px-2 text-left font-bold w-7">#</th>
            <th className="py-2 px-2 text-left font-bold">Item</th>
            {showAvailabilityCol && <th className="py-2 px-2 text-left font-bold">Availability</th>}
            {showWarrantyCol && <th className="py-2 px-2 text-center font-bold">Warranty</th>}
            <th className="py-2 px-2 text-center font-bold w-10">Qty</th>
            <th className="py-2 px-2 text-right font-bold">Unit price</th>
            {showDiscountCol && <th className="py-2 px-2 text-right font-bold">Discount</th>}
            <th className="py-2 px-2 text-right font-bold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <tr key={item.id || i} className="border-b border-gray-200 align-top">
              <td className="py-1.5 px-2 text-gray-500">{i + 1}</td>
              <td className="py-1.5 px-2">
                <div className="text-gray-900 font-semibold">{item.description}</div>
                {(item.part_number || item.brand) && (
                  <div className="text-[9.5px] text-gray-500">
                    {item.part_number && <span className="font-mono">{item.part_number}</span>}
                    {item.part_number && item.brand && " · "}
                    {item.brand}
                  </div>
                )}
              </td>
              {showAvailabilityCol && <td className="py-1.5 px-2 text-gray-700">{item.availability || "—"}</td>}
              {showWarrantyCol && (
                <td className="py-1.5 px-2 text-center text-gray-700">
                  {parseInt(item.warranty_months, 10) > 0 ? `${item.warranty_months} mo` : "—"}
                </td>
              )}
              <td className="py-1.5 px-2 text-center font-semibold">{item.quantity}</td>
              <td className="py-1.5 px-2 text-right">{money(item.unit_price)}</td>
              {showDiscountCol && (
                <td className="py-1.5 px-2 text-right text-gray-700">{num(item.discount) > 0 ? `− ${money(item.discount)}` : "—"}</td>
              )}
              <td className="py-1.5 px-2 text-right font-bold">{money(quotationLineTotal(item))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="flex justify-end mt-3 quote-totals">
        <table className="min-w-[70mm]">
          <tbody>
            <tr>
              <td className="py-1 pr-4 text-gray-600">Subtotal</td>
              <td className="py-1 text-right font-semibold">Rs {money(subtotal)}</td>
            </tr>
            {num(discount) > 0 && (
              <tr>
                <td className="py-1 pr-4 text-gray-600">Discount</td>
                <td className="py-1 text-right font-semibold">− Rs {money(discount)}</td>
              </tr>
            )}
            <tr className="border-t-2 border-gray-900">
              <td className="py-1.5 pr-4 font-bold uppercase text-[10px] tracking-wider">Total</td>
              <td className="py-1.5 text-right font-black text-[14px]">Rs {money(total)}</td>
            </tr>
            {lineDiscounts + num(discount) > 0 && (
              <tr>
                <td colSpan={2} className="pt-0.5 text-right text-[9.5px] text-gray-500">
                  You save Rs {money(lineDiscounts + num(discount))}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {notes && notes.trim() && (
        <div className="mt-5 quote-block">
          <div className="font-bold text-gray-900 mb-0.5">Notes</div>
          <p className="text-gray-700 whitespace-pre-wrap">{notes}</p>
        </div>
      )}

      {bankAccounts.length > 0 && (
        <div className="mt-4 quote-block text-gray-700">
          <div className="font-bold text-gray-900 mb-0.5">{bankAccounts.length > 1 ? "Bank details (any of)" : "Bank details"}</div>
          {bankAccounts.map((rows, a) => (
            <div key={a}>
              {rows.map(([label, value]) => (
                <span key={label} className="mr-3">
                  {label}: <span className={label === "Account No." ? "font-bold text-gray-900" : ""}>{value}</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {termLines.length > 0 && (
        <div className="mt-5 quote-block">
          <div className="font-bold text-gray-900 mb-0.5">Terms &amp; conditions</div>
          <ol className="list-decimal pl-4 text-[10px] text-gray-600 space-y-0.5">
            {termLines.map((t, i) => <li key={i}>{t}</li>)}
          </ol>
        </div>
      )}

      <div className="mt-10 flex justify-between items-end quote-block">
        <p className="text-[10px] text-gray-500 max-w-[60%]">
          Thank you for your enquiry. Please quote No. {quotation_number || "—"} when placing your order.
        </p>
        <div className="text-center">
          {signatureUrl && (
            <img src={signatureUrl} alt="" crossOrigin="anonymous" className="w-36 h-auto mx-auto mb-0.5" />
          )}
          <div className="w-48 border-t border-gray-400 pt-1 text-[10px] text-gray-600">Authorised signature</div>
        </div>
      </div>
    </div>
  );
};

export default QuotationDocument;
