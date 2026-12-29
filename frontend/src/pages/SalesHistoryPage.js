import React, { useEffect, useRef, useState } from "react";
import { paymentMethodText } from "../components/paymentMethod";
import PaymentMethodPicker, { emptyPayment, paymentError, paymentPayload, pickMethodByKey } from "../components/PaymentMethodPicker";
import { useNavigate, useLocation } from "react-router-dom";
import { fetchSales, fetchParts, updateSale, cancelSale, reverseSale, markSaleAsPaid, writeOffSale, undoSaleWriteOff } from "../services/api";
import BillingDocument from "../components/BillingDocument";
import { getVehicleInfo, billingFileName, printWithTitle } from "../components/billingVehicle";
import WhatsAppShareFlow from "../components/WhatsAppShareFlow";
import { useSettings } from "../context/SettingsContext";
import AlertComponent from "../components/AlertComponent";
import { caseOnChange, titleCaseName } from "../components/titleCase";
import {
  Search,
  FileText,
  ChevronDown,
  ChevronUp,
  Calendar,
  User,
  Car,
  Printer,
  Hash,
  Tag,
  Edit2,
  XCircle,
  AlertCircle,
  Trash2,
  UserCheck,
  Wallet,
  CheckCircle,
  RotateCcw,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  X,
  Eraser,
} from "lucide-react";
import { shopToday } from "../services/clock";

// --- date range helpers (all in local "YYYY-MM-DD" / "YYYY-MM") ---
const isoDay = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthRange = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return { from: `${ym}-01`, to: isoDay(new Date(y, m, 0)) };
};
const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const monthName = (ym) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

// --- Edit Sale Modal Component ---
// The date is stored as a full timestamp; the picker only deals in days, so
// read it back in local time rather than slicing the UTC ISO string, which
// would show the previous day for anything billed after 5:30am Colombo time.
const toDateInput = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA") : "");

// Plate, with the registry make/model beneath it. A plate on its own doesn't
// say which car a past job was on, and Sale.vehicle_number is free text — an
// unregistered plate has no vehicle_details, so the second line drops out.
// Shared by the desktop row and the mobile card so the two can't drift.
const VehicleLines = ({ sale, subClassName = "text-[11px] text-gray-400" }) => {
  const { makeModel } = getVehicleInfo(sale);
  return (
    <span className="flex flex-col leading-tight text-left">
      {sale.vehicle_number}
      {makeModel && <span className={subClassName}>{makeModel}</span>}
    </span>
  );
};

const EditSaleModal = ({ isOpen, sale, onClose, onSave }) => {
  const [customerName, setCustomerName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [saleDate, setSaleDate] = useState("");

  useEffect(() => {
    if (sale) {
      setCustomerName(sale.customer_name);
      setVehicleNumber(sale.vehicle_number || "");
      setSaleDate(toDateInput(sale.created_at));
    }
  }, [sale]);

  if (!isOpen) return null;

  const todayISO = shopToday();
  // Only send the date when it actually changed: an unchanged field would
  // otherwise re-stamp the sale's time of day on every save.
  const dateChanged = sale && saleDate && saleDate !== toDateInput(sale.created_at);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-scale-in">
        <div className="bg-red-700 p-4 text-white flex justify-between items-center">
          <h3 className="font-bold text-lg">Edit Sale Details</h3>
          <button onClick={onClose} className="hover:bg-red-600 p-1 rounded-full"><XCircle size={20}/></button>
        </div>
        <div className="p-6 space-y-4 text-left">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Customer Name</label>
            <input 
              value={customerName}
              onChange={caseOnChange(titleCaseName, setCustomerName)}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
              placeholder="Enter customer name"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Vehicle Number</label>
            <input 
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 outline-none font-mono"
              placeholder="e.g. CAS-1234"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Sale Date</label>
            <input
              type="date"
              value={saleDate}
              max={todayISO}
              onChange={(e) => setSaleDate(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
            />
            <p className="text-xs text-gray-400 mt-1">
              {dateChanged
                ? "This sale will move to the new date — it leaves the old day's report and counts on the new one."
                : "The day this sale counts towards in the reports."}
            </p>
          </div>
          <div className="flex gap-3 pt-4">
            <button onClick={onClose} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50 transition">Cancel</button>
            <button 
              onClick={() => onSave({
                customer_name: customerName,
                vehicle_number: vehicleNumber,
                ...(dateChanged ? { created_at: saleDate } : {}),
              })}
              className="flex-1 py-2.5 bg-red-700 text-white rounded-xl font-bold hover:bg-red-800 transition shadow-lg shadow-red-200"
            >
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Cancel Sale Modal Component ---
const CancelSaleModal = ({ isOpen, sale, onClose, onConfirm }) => {
  const [reasonOption, setReasonOption] = useState("");
  const [otherReason, setOtherReason] = useState("");

  useEffect(() => {
    if (isOpen) {
      setReasonOption("");
      setOtherReason("");
    }
  }, [isOpen]);

  if (!isOpen || !sale) return null;

  const predefinedReasons = [
    "Customer Return / Exchange",
    "Billing Error / Incorrect Invoice",
    "Order Cancelled by Customer",
    "Duplicate Transaction",
  ];

  const handleConfirm = () => {
    const finalReason = reasonOption === "Other" ? otherReason.trim() : reasonOption;
    onConfirm(finalReason);
  };

  const isConfirmDisabled = 
    !reasonOption || 
    (reasonOption === "Other" && !otherReason.trim());

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-scale-in">
        <div className="bg-red-700 p-4 text-white flex justify-between items-center">
          <div className="flex items-center gap-2">
            <AlertCircle size={20} />
            <h3 className="font-bold text-lg">Cancel Sale</h3>
          </div>
          <button onClick={onClose} className="hover:bg-red-600 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>
        <div className="p-6 space-y-4 text-left">
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
            <p className="font-semibold mb-1">Warning: This action cannot be undone.</p>
            <p>Cancelling this sale will return all items back to inventory stock levels.</p>
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">
              Select Reason for Cancellation
            </label>
            <div className="space-y-2">
              {predefinedReasons.map((reason) => (
                <label
                  key={reason}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    reasonOption === reason
                      ? "border-red-600 bg-red-50 text-red-950 font-semibold"
                      : "border-gray-200 hover:bg-gray-50 text-gray-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelReason"
                    value={reason}
                    checked={reasonOption === reason}
                    onChange={(e) => setReasonOption(e.target.value)}
                    className="mt-1 text-red-600 focus:ring-red-500 border-gray-300"
                  />
                  <span>{reason}</span>
                </label>
              ))}
              <label
                className={`flex flex-col gap-2 p-3 rounded-xl border cursor-pointer transition ${
                  reasonOption === "Other"
                    ? "border-red-600 bg-red-50 text-red-950 font-semibold"
                    : "border-gray-200 hover:bg-gray-50 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="radio"
                    name="cancelReason"
                    value="Other"
                    checked={reasonOption === "Other"}
                    onChange={(e) => setReasonOption(e.target.value)}
                    className="mt-1 text-red-600 focus:ring-red-500 border-gray-300"
                  />
                  <span>Other (Write custom reason)</span>
                </div>
                {reasonOption === "Other" && (
                  <textarea
                    value={otherReason}
                    onChange={(e) => setOtherReason(e.target.value)}
                    className="w-full mt-1 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none text-gray-800 font-normal"
                    placeholder="Enter custom cancellation reason..."
                    rows={3}
                  />
                )}
              </label>
            </div>
          </div>
          <div className="flex gap-3 pt-4 border-t border-gray-100">
            <button
              onClick={onClose}
              className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50 transition"
            >
              Close
            </button>
            <button
              onClick={handleConfirm}
              disabled={isConfirmDisabled}
              className={`flex-1 py-2.5 rounded-xl font-bold text-white transition shadow-lg ${
                isConfirmDisabled
                  ? "bg-gray-300 cursor-not-allowed shadow-none"
                  : "bg-red-700 hover:bg-red-800 shadow-red-200"
              }`}
            >
              Confirm Cancellation
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Reverse Sale Modal Component ---
const ReverseSaleModal = ({ isOpen, sale, onClose, onConfirm, loading }) => {
  if (!isOpen || !sale) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-scale-in">
        <div className="bg-amber-600 p-4 text-white flex justify-between items-center">
          <div className="flex items-center gap-2">
            <RotateCcw size={20} />
            <h3 className="font-bold text-lg">Reverse Sale</h3>
          </div>
          <button onClick={onClose} className="hover:bg-amber-500 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>
        <div className="p-6 space-y-4 text-left">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
            <p className="font-semibold mb-1">This will remove the sale from history.</p>
            <p>
              Stock will be restored and this invoice for{" "}
              <span className="font-bold">{sale.customer_name}</span> will reopen as an
              editable repair in the POS page, where it can be corrected and completed again.
            </p>
          </div>
          <div className="flex gap-3 pt-2">
            <button onClick={onClose} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50 transition">
              Close
            </button>
            <button
              onClick={onConfirm}
              disabled={loading}
              className="flex-1 py-2.5 bg-amber-600 text-white rounded-xl font-bold hover:bg-amber-700 transition shadow-lg shadow-amber-200 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? "Reversing..." : (<><RotateCcw size={16} /> Reverse Sale</>)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- What a sale still owes: total, less money received and anything written off ---
const writtenOffOf = (sale) => parseFloat(sale?.written_off) || 0;
const dueOf = (sale) =>
  sale?.balance_due != null
    ? parseFloat(sale.balance_due) || 0
    : Math.max((parseFloat(sale?.total_amount) || 0) - (parseFloat(sale?.amount_paid) || 0) - writtenOffOf(sale), 0);

const WRITE_OFF_REASONS = [
  { key: "DISPUTE", label: "Dispute" },
  { key: "BAD_DEBT", label: "Uncollectible" },
  { key: "GOODWILL", label: "Goodwill" },
  { key: "OTHER", label: "Other" },
];
const writeOffReasonText = (key) =>
  key === "BAD_DEBT" ? "Uncollectible (bad debt)" : WRITE_OFF_REASONS.find((r) => r.key === key)?.label || "Written off";

// --- Payments received on a sale: at checkout, then each Mark as Received ---
// What was taken at checkout is amount_paid minus the later payments.
// Write-offs are listed with them (no money in) and can be undone.
const SalePaymentsBox = ({ sale, compact = false, onUndoWriteOff }) => {
  const entries = sale.payments || [];
  const later = entries.filter((p) => p.kind !== "WRITE_OFF");
  const laterTotal = later.reduce((n, p) => n + (parseFloat(p.amount) || 0), 0);
  const atCheckout = Math.max((parseFloat(sale.amount_paid) || 0) - laterTotal, 0);
  const rows = [];
  if (atCheckout > 0.005 && (paymentMethodText(sale) || entries.length)) {
    rows.push({ key: "checkout", when: "At checkout", amount: atCheckout, how: paymentMethodText(sale) || "Not recorded" });
  }
  entries.forEach((p) =>
    rows.push({
      key: p.id,
      entry: p,
      writeOff: p.kind === "WRITE_OFF",
      when: new Date(p.received_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
      amount: parseFloat(p.amount) || 0,
      how:
        p.kind === "WRITE_OFF"
          ? `Written off — ${writeOffReasonText(p.reason)}${p.note ? ` · ${p.note}` : ""}`
          : p.from_advance
          ? "From customer's advance"
          : `${paymentMethodText(p) || "Not recorded"}${
              p.lump_amount != null ? ` · part of a LKR ${Math.round(parseFloat(p.lump_amount)).toLocaleString()} payment` : ""
            }`,
    })
  );
  if (!rows.length) return null;
  // One checkout payment needs no date or amount; anything received later does.
  const detailed = rows.length > 1 || rows[0].key !== "checkout";
  const money = (n) => `LKR ${Math.round(n).toLocaleString()}`;
  return (
    <div className={`bg-gray-50 text-gray-800 border border-gray-200 rounded-xl mb-4 w-full ${compact ? "p-3.5 text-xs" : "p-4 text-sm"}`}>
      <span className={`font-bold block uppercase tracking-wider text-gray-500 mb-1.5 ${compact ? "text-[10px]" : "text-xs"}`}>
        {detailed ? (rows.some((r) => r.writeOff) ? "Payments & Adjustments" : "Payments Received") : "Paid By"}
      </span>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.key} className={`flex flex-wrap items-baseline gap-x-2 ${r.writeOff ? "text-amber-800" : ""}`}>
            {detailed && <span className={`w-24 shrink-0 ${r.writeOff ? "text-amber-600" : "text-gray-500"}`}>{r.when}</span>}
            {detailed && <span className={`font-bold tabular-nums ${r.writeOff ? "line-through decoration-amber-400" : ""}`}>{money(r.amount)}</span>}
            <span className="font-semibold">{r.how}</span>
            {r.writeOff && onUndoWriteOff && sale.status !== "CANCELLED" && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUndoWriteOff(sale, r.entry);
                }}
                className="ml-auto text-xs font-bold text-amber-700 underline underline-offset-2 hover:text-amber-900"
              >
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Mark Credit as Received Modal Component ---
const MarkPaidModal = ({ isOpen, sale, onClose, onConfirm, loading }) => {
  const [mode, setMode] = useState("full"); // "full" | "partial"
  const [partialAmount, setPartialAmount] = useState("");
  const [payment, setPayment] = useState(emptyPayment);
  const [paymentProblem, setPaymentProblem] = useState("");

  useEffect(() => {
    if (isOpen) {
      setMode("full");
      setPartialAmount("");
      setPayment(emptyPayment());
      setPaymentProblem("");
    }
  }, [isOpen]);

  if (!isOpen || !sale) return null;

  const formatLKR = (amount) =>
    new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);

  const dueAmount = dueOf(sale);
  const parsedPartial = parseFloat(partialAmount);
  const isPartialValid = partialAmount !== "" && !isNaN(parsedPartial) && parsedPartial > 0 && parsedPartial <= dueAmount;
  const canConfirm = mode === "full" || isPartialValid;

  const handleConfirmClick = () => {
    const problem = paymentError(payment);
    if (problem) return setPaymentProblem(problem);
    onConfirm(mode === "partial" ? parsedPartial : undefined, paymentPayload(payment));
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onKeyDown={(e) => {
        if (e.key === "Escape") return onClose();
        pickMethodByKey(e, (next) => { setPayment(next); setPaymentProblem(""); }, payment);
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto animate-scale-in">
        <div className="bg-green-700 p-4 text-white flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Wallet size={20} />
            <h3 className="font-bold text-lg">Settle Balance</h3>
          </div>
          <button onClick={onClose} className="hover:bg-green-600 p-1 rounded-full"><XCircle size={20} /></button>
        </div>
        <div className="p-6 space-y-4 text-left">
          <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm text-green-900">
            <p>
              <span className="font-bold">{sale.customer_name}</span> owes{" "}
              <span className="font-bold">{formatLKR(dueAmount)}</span> on this sale.
              {(sale.payment_status === "PARTIAL" || writtenOffOf(sale) > 0) && (
                <span className="block text-xs text-green-700 mt-1">
                  ({formatLKR(sale.amount_paid)} already received
                  {writtenOffOf(sale) > 0 && `, ${formatLKR(writtenOffOf(sale))} written off`} of {formatLKR(sale.total_amount)} total)
                </span>
              )}
            </p>
          </div>
          {sale.credit_note && (
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-800 italic">
              "{sale.credit_note}"
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("full")}
              className={`py-2 rounded-lg text-sm font-bold border transition-colors ${mode === "full" ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
            >
              Full Amount
            </button>
            <button
              type="button"
              onClick={() => setMode("partial")}
              className={`py-2 rounded-lg text-sm font-bold border transition-colors ${mode === "partial" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
            >
              Partial Amount
            </button>
          </div>

          {mode === "partial" && (
            <div>
              <label className="text-xs font-semibold text-blue-700 mb-1 block">Amount Received Now</label>
              <input
                type="number"
                min="0"
                step="0.01"
                autoFocus
                value={partialAmount}
                onChange={(e) => setPartialAmount(e.target.value)}
                placeholder={`Up to ${formatLKR(dueAmount)}`}
                className="w-full px-3 py-2 text-sm bg-blue-50 border border-blue-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400 placeholder-blue-300"
              />
              {partialAmount !== "" && !isPartialValid ? (
                <p className="text-xs text-red-600 mt-1">Enter an amount greater than 0 and up to {formatLKR(dueAmount)}.</p>
              ) : isPartialValid ? (
                <p className="text-xs text-blue-600 mt-1 font-medium">
                  Remaining balance after this payment: {formatLKR(dueAmount - parsedPartial)}
                </p>
              ) : null}
            </div>
          )}

          <div className="pt-1">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Paid by</p>
            <PaymentMethodPicker
              value={payment}
              accent="green"
              onChange={(next) => {
                setPayment(next);
                setPaymentProblem("");
              }}
            />
            {paymentProblem && <p className="text-sm font-semibold text-red-600 mt-2">{paymentProblem}</p>}
          </div>

          <div className="flex gap-3 pt-2">
            <button onClick={onClose} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50 transition">Cancel</button>
            <button
              onClick={handleConfirmClick}
              disabled={loading || !canConfirm}
              className="flex-1 py-2.5 bg-green-600 text-white rounded-xl font-bold hover:bg-green-700 transition shadow-lg shadow-green-200 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? "Saving..." : (<><CheckCircle size={16} /> {mode === "partial" ? "Record Payment" : "Mark as Received"}</>)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Write off what's owed (dispute / uncollectible), no money received ---
const WriteOffModal = ({ isOpen, sale, onClose, onConfirm, loading }) => {
  const [mode, setMode] = useState("full"); // "full" | "partial"
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (isOpen) {
      setMode("full");
      setAmount("");
      setReason("");
      setNote("");
      setProblem("");
    }
  }, [isOpen]);

  if (!isOpen || !sale) return null;

  const formatLKR = (n) =>
    new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
  const due = dueOf(sale);
  const parsed = parseFloat(amount);
  const amountOk = mode === "full" || (amount !== "" && !isNaN(parsed) && parsed > 0 && parsed <= due + 0.001);
  const writing = mode === "full" ? due : amountOk ? parsed : 0;

  const confirm = () => {
    if (!amountOk) return setProblem(`Enter an amount greater than 0 and up to ${formatLKR(due)}.`);
    if (!reason) return setProblem("Choose why it's being written off.");
    if (reason === "OTHER" && !note.trim()) return setProblem("Add a note saying why.");
    onConfirm({ amount: mode === "full" ? undefined : parsed, reason, note: note.trim() });
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto animate-scale-in">
        <div className="bg-gray-800 p-4 text-white flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Eraser size={20} />
            <h3 className="font-bold text-lg">Write Off Balance</h3>
          </div>
          <button onClick={onClose} className="hover:bg-gray-700 p-1 rounded-full"><XCircle size={20} /></button>
        </div>
        <div className="p-6 space-y-4 text-left">
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-sm text-gray-800">
            <span className="font-bold">{sale.customer_name}</span> owes{" "}
            <span className="font-bold">{formatLKR(due)}</span> on this sale.
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[["full", "Whole balance"], ["partial", "Part of it"]].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { setMode(key); setProblem(""); }}
                className={`py-2 rounded-lg text-sm font-bold border transition-colors ${mode === key ? "bg-gray-800 text-white border-gray-800" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "partial" && (
            <div>
              <label className="text-xs font-semibold text-gray-600 mb-1 block">Amount to write off</label>
              <input
                type="number"
                min="0"
                step="0.01"
                autoFocus
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setProblem(""); }}
                placeholder={`Up to ${formatLKR(due)}`}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
              />
              {amountOk && amount !== "" && (
                <p className="text-xs text-gray-600 mt-1 font-medium">Still owed afterwards: {formatLKR(Math.max(due - parsed, 0))}</p>
              )}
            </div>
          )}

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Reason</p>
            <div className="grid grid-cols-2 gap-2">
              {WRITE_OFF_REASONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => { setReason(r.key); setProblem(""); }}
                  className={`py-2 rounded-lg text-sm font-bold border transition-colors ${reason === r.key ? "bg-amber-50 text-amber-800 border-amber-400" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            value={note}
            onChange={(e) => { setNote(e.target.value); setProblem(""); }}
            rows={2}
            placeholder={reason === "OTHER" ? "Why it's being written off (required)" : "Note (optional) — e.g. agreed to drop the labour charge"}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
          />

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
            No money is recorded. {writing > 0 ? formatLKR(writing) : "The amount"} is counted as a loss in this month's report and
            shown on the invoice as written off. You can undo it later from this sale.
          </div>

          {problem && <p className="text-sm font-semibold text-red-600">{problem}</p>}

          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50 transition">Cancel</button>
            <button
              onClick={confirm}
              disabled={loading}
              className="flex-1 py-2.5 bg-gray-800 text-white rounded-xl font-bold hover:bg-gray-900 transition disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? "Saving..." : (<><Eraser size={16} /> Write Off</>)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Customer name that opens the customer's page on a long press ---
// A tap still does whatever the row does (expand it); holding for half a
// second opens Customers filtered to this customer instead. The page has no
// per-customer route, so it's seeded with their phone (or name), the same
// way the POS "View Customer Details" link does it.
const LONG_PRESS_MS = 500;
const CustomerNameLink = ({ sale, onOpen, children, className = "" }) => {
  const timer = useRef(null);
  const fired = useRef(false);
  const start = useRef(null);
  const linked = Boolean(sale.customer);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  const onPointerDown = (e) => {
    if (!linked || (e.pointerType === "mouse" && e.button !== 0)) return;
    fired.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    timer.current = setTimeout(() => {
      fired.current = true;
      if (navigator.vibrate) navigator.vibrate(15);
      onOpen(sale);
    }, LONG_PRESS_MS);
  };
  // Scrolling the list on a phone moves the finger — that's not a press.
  const onPointerMove = (e) => {
    if (!timer.current || !start.current) return;
    if (Math.abs(e.clientX - start.current.x) > 10 || Math.abs(e.clientY - start.current.y) > 10) cancel();
  };

  return (
    <span
      className={`${className} ${linked ? "select-none cursor-pointer" : ""}`}
      title={linked ? "Long-press to open this customer" : undefined}
      onPointerDown={onPointerDown}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onPointerMove={onPointerMove}
      // The long press already acted: swallow the click so the row doesn't expand too.
      onClickCapture={(e) => {
        if (fired.current) {
          e.stopPropagation();
          e.preventDefault();
          fired.current = false;
        }
      }}
      // No browser "copy / look up" menu on a held finger.
      onContextMenu={(e) => linked && e.preventDefault()}
    >
      {children}
    </span>
  );
};

const SalesHistoryPage = () => {
  const navigate = useNavigate();
  const openCustomer = (sale) =>
    navigate("/customers", {
      state: {
        search: (sale.customer_phone || sale.customer_name || "").trim(),
        // Lets the breadcrumbs read Home › Sales › Customers › <name>.
        from: { label: "Sales", path: "/sales-history" },
        crumb: sale.customer_name,
      },
    });
  // Billing method (Home → Options): "Receipt" or "Invoice".
  const { documentLabel } = useSettings();
  const [sales, setSales] = useState([]);
  const [parts, setParts] = useState([]);
  const [loading, setLoading] = useState(true);
  const location = useLocation();
  // Opened from a customer's owed bills: that bill, found and opened.
  const [searchTerm, setSearchTerm] = useState(location.state?.search || "");
  // Date range (inclusive). Empty ends are open; both empty = all time.
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("ALL"); // ALL | CREDIT
  const [expandedSaleId, setExpandedSaleId] = useState(location.state?.expand || null);
  // Navigated here again with a new bill to show (same page, new state).
  const seededKeyRef = useRef(location.key);
  useEffect(() => {
    if (seededKeyRef.current === location.key) return;
    seededKeyRef.current = location.key;
    if (location.state?.search) setSearchTerm(location.state.search);
    if (location.state?.expand) setExpandedSaleId(location.state.expand);
  }, [location.key, location.state]);
  const PAGE_SIZE = 30;
  const [shownCount, setShownCount] = useState(PAGE_SIZE);

  // --- Modal & Alert State ---
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [saleToEdit, setSaleToEdit] = useState(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [saleToCancel, setSaleToCancel] = useState(null);
  const [saleToReverse, setSaleToReverse] = useState(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [saleToMarkPaid, setSaleToMarkPaid] = useState(null);
  const [markPaidLoading, setMarkPaidLoading] = useState(false);
  const [saleToWriteOff, setSaleToWriteOff] = useState(null);
  const [writeOffToUndo, setWriteOffToUndo] = useState(null); // { sale, entry }
  const [writeOffLoading, setWriteOffLoading] = useState(false);
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });

  // --- Printing State ---
  // Plain window.print() + CSS (see the .receipt-print-only / print:hidden
  // classes below), rather than react-to-print's iframe-based approach —
  // iOS Safari doesn't reliably scope window.print() to an offscreen iframe's
  // content and falls back to printing the whole page instead of the receipt.
  const [selectedSaleForPrint, setSelectedSaleForPrint] = useState(null);

  // --- WhatsApp Sharing State (flow lives in WhatsAppShareFlow) ---
  const [saleToShare, setSaleToShare] = useState(null);

  useEffect(() => {
    if (!selectedSaleForPrint) return;
    // Let the Receipt content paint before invoking the print dialog.
    // Named after the vehicle so "Save as PDF" suggests a useful file name.
    const t = setTimeout(() => printWithTitle(billingFileName(selectedSaleForPrint, documentLabel)), 50);
    const handleAfterPrint = () => setSelectedSaleForPrint(null);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [selectedSaleForPrint, documentLabel]);

  // --- Enrich Sale Items with Part Numbers ---
  const getEnrichedSale = (sale) => {
    const enrichedItems = sale.items.map((item) => {
      const partId = item.part || item.part_id;
      const originalPart = parts.find((p) => p.id === partId);

      // Labor lines have no catalogue part at all, so they must not fall
      // through to "N/A"/"Unknown" — the serializer already aliases
      // part_name to the repair description for them.
      const isLabor = item.item_type === "LABOR";
      // Outside parts were bought in for the job — no catalogue part number.
      const isOutside = item.item_type === "OUTSIDE";

      return {
        ...item,
        part_number: originalPart ? originalPart.part_number : isLabor || isOutside ? "" : "N/A",
        part_name:
          item.part_name ||
          (originalPart ? originalPart.name : isLabor ? "Repair / Labour" : "Unknown"),
      };
    });
    return { ...sale, items: enrichedItems };
  };

  const printReceipt = (sale, e) => {
    e.stopPropagation();
    const enriched = getEnrichedSale(sale);
    setSelectedSaleForPrint(enriched);
  };

  const shareToWhatsApp = (sale, e) => {
    e.stopPropagation();
    // Same part-number enrichment the printed document gets.
    setSaleToShare(getEnrichedSale(sale));
  };

  // --- Load Data ---
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const [salesData, partsData] = await Promise.all([
          fetchSales(),
          fetchParts(),
        ]);
        setSales(salesData);
        setParts(partsData);
      } catch (error) {
        console.error("Failed to load data", error);
      }
      setLoading(false);
    };
    loadData();
  }, []);

  const toggleExpand = (id) => {
    setExpandedSaleId(expandedSaleId === id ? null : id);
  };

  const handleEditClick = (sale, e) => {
    e.stopPropagation();
    setSaleToEdit(sale);
    setIsEditModalOpen(true);
  };

  const handleUpdateSale = async (updatedData) => {
    try {
      const result = await updateSale(saleToEdit.id, updatedData);
      // Re-sorted, not just swapped in place: moving a sale's date moves where
      // it belongs in the newest-first list the server hands back.
      setSales(
        sales
          .map((s) => (s.id === result.id ? result : s))
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      );
      setIsEditModalOpen(false);
      setAlertInfo({ type: "success", message: "Sale updated successfully!" });
    } catch (error) {
      setAlertInfo({
        type: "error",
        message: error.response?.data?.error || "Failed to update sale.",
      });
    }
  };

  const handleCancelClick = (sale, e) => {
    e.stopPropagation();
    setSaleToCancel(sale);
    setShowCancelConfirm(true);
  };

  const getPartNumber = (partId) => {
    const p = parts.find((part) => part.id === partId);
    return p ? p.part_number : "";
  };

  const handleExecuteCancel = async (cancelReason) => {
    try {
      const result = await cancelSale(saleToCancel.id, { cancel_reason: cancelReason });
      setSales(sales.map(s => s.id === result.id ? result : s));
      setShowCancelConfirm(false);
      setAlertInfo({ type: "success", message: "Sale cancelled and stock restored!" });
    } catch (error) {
      setAlertInfo({ type: "error", message: "Failed to cancel sale." });
    }
  };

  const handleReverseClick = (sale, e) => {
    e.stopPropagation();
    setSaleToReverse(sale);
  };

  const handleExecuteReverse = async () => {
    setReverseLoading(true);
    try {
      const cart = await reverseSale(saleToReverse.id);
      setSales(sales.filter((s) => s.id !== saleToReverse.id));
      localStorage.setItem("pos_active_cart_id", cart.id);
      setSaleToReverse(null);
      navigate("/pos");
    } catch (error) {
      setAlertInfo({ type: "error", message: error.response?.data?.error || "Failed to reverse sale." });
    } finally {
      setReverseLoading(false);
    }
  };

  const handleMarkPaidClick = (sale, e) => {
    e.stopPropagation();
    setSaleToMarkPaid(sale);
  };

  const handleConfirmMarkPaid = async (amount, payment) => {
    setMarkPaidLoading(true);
    try {
      const result = await markSaleAsPaid(saleToMarkPaid.id, amount, payment);
      setSales(sales.map(s => s.id === result.id ? result : s));
      setSaleToMarkPaid(null);
      const stillDue = dueOf(result);
      setAlertInfo({
        type: "success",
        message: stillDue > 0
          ? `Partial payment recorded — ${formatLKR(stillDue)} still due.`
          : "Marked as received — credit settled!",
      });
    } catch (error) {
      setAlertInfo({ type: "error", message: error.response?.data?.error || "Failed to record payment." });
    } finally {
      setMarkPaidLoading(false);
    }
  };

  const handleConfirmWriteOff = async (body) => {
    setWriteOffLoading(true);
    try {
      const result = await writeOffSale(saleToWriteOff.id, body);
      setSales((prev) => prev.map((s) => (s.id === result.id ? result : s)));
      setSaleToWriteOff(null);
      const stillDue = dueOf(result);
      setAlertInfo({
        type: "success",
        message: stillDue > 0 ? `Written off — ${formatLKR(stillDue)} still owed.` : "Balance written off — sale closed.",
      });
    } catch (error) {
      setAlertInfo({ type: "error", message: error.response?.data?.error || "Failed to write off the balance." });
    } finally {
      setWriteOffLoading(false);
    }
  };

  const handleConfirmUndoWriteOff = async () => {
    const { sale, entry } = writeOffToUndo;
    setWriteOffLoading(true);
    try {
      const result = await undoSaleWriteOff(sale.id, entry.id);
      setSales((prev) => prev.map((s) => (s.id === result.id ? result : s)));
      setWriteOffToUndo(null);
      setAlertInfo({ type: "success", message: `Write-off undone — ${formatLKR(dueOf(result))} is owed again.` });
    } catch (error) {
      setAlertInfo({ type: "error", message: error.response?.data?.error || "Failed to undo the write-off." });
    } finally {
      setWriteOffLoading(false);
    }
  };

  const outstandingCreditSales = sales.filter((s) => s.payment_status === "CREDIT" || s.payment_status === "PARTIAL");
  const outstandingCreditTotal = outstandingCreditSales.reduce(
    (sum, s) => sum + dueOf(s),
    0
  );

  const filteredSales = sales.filter((sale) => {
    const searchLower = searchTerm.trim().toLowerCase();

    // Check if the sale matches the search term (Customer, Vehicle, ID, or Items)
    const matchSearch =
      !searchTerm.trim() ||
      sale.customer_name.toLowerCase().includes(searchLower) ||
      (sale.vehicle_number && sale.vehicle_number.toLowerCase().includes(searchLower)) ||
      (sale.cheque_number && sale.cheque_number.toLowerCase().includes(searchLower)) ||
      sale.id.includes(searchTerm.trim()) ||
      sale.items.some((item) => {
        const pName = (item.part_name || "").toLowerCase();
        const pNum = getPartNumber(item.part || item.part_id).toLowerCase();
        return pName.includes(searchLower) || pNum.includes(searchLower);
      });

    // Check if the sale matches the selected date
    // sale.created_at is typically "YYYY-MM-DDTHH:MM..."
    const day = String(sale.created_at).slice(0, 10);
    const matchDate = (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);

    const matchPayment = paymentFilter !== "CREDIT" || sale.payment_status === "CREDIT" || sale.payment_status === "PARTIAL";

    return matchSearch && matchDate && matchPayment;
  });

  // --- date range controls ---
  const todayISO = shopToday();
  const thisMonth = todayISO.slice(0, 7);
  // The month the range covers exactly, if it does (drives the month picker).
  const activeMonth =
    dateFrom && dateTo && dateFrom.slice(0, 7) === dateTo.slice(0, 7) &&
    monthRange(dateFrom.slice(0, 7)).from === dateFrom && monthRange(dateFrom.slice(0, 7)).to === dateTo
      ? dateFrom.slice(0, 7)
      : "";
  // Months to offer: every month from the oldest sale up to this one, newest first.
  const saleMonths = (() => {
    const oldest = sales.reduce((min, x) => {
      const m = String(x.created_at).slice(0, 7);
      return m && m < min ? m : min;
    }, thisMonth);
    const list = [];
    for (let m = thisMonth; m >= oldest && list.length < 120; m = shiftMonth(m, -1)) list.push(m);
    return list;
  })();
  const setRange = (from, to) => {
    setDateFrom(from);
    setDateTo(to);
  };
  const pickMonth = (ym) => (ym ? setRange(monthRange(ym).from, monthRange(ym).to) : setRange("", ""));
  const rangeSales = filteredSales.filter((x) => x.status !== "CANCELLED");
  // Long histories are shown a page at a time; any filter change starts over.
  const shownSales = filteredSales.slice(0, shownCount);
  const rangeTotal = rangeSales.reduce((n, x) => n + (parseFloat(x.total_amount) || 0), 0);
  // Credit Only view: what those sales came to, what's been paid against them
  // (part payments), and what's still owed — for the same date range.
  const rangePaid = rangeSales.reduce((n, x) => n + (parseFloat(x.amount_paid) || 0), 0);
  const rangeWrittenOff = rangeSales.reduce((n, x) => n + writtenOffOf(x), 0);
  const rangeDue = rangeSales.reduce((n, x) => n + dueOf(x), 0);
  const rangePartialCount = rangeSales.filter((x) => (parseFloat(x.amount_paid) || 0) > 0).length;
  useEffect(() => {
    setShownCount(PAGE_SIZE);
  }, [searchTerm, paymentFilter, dateFrom, dateTo]);

  const presetCls = (active) =>
    `px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition-colors ${
      active ? "bg-red-700 text-white border-red-700" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
    }`;

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleString("en-LK", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatLKR = (amount) => {
    return new Intl.NumberFormat("en-LK", {
      style: "currency",
      currency: "LKR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  };


  return (
    <>
    <div className="p-4 md:p-8 min-h-screen bg-gray-50 print:hidden">
      {alertInfo.message && (
        <AlertComponent 
          type={alertInfo.type} 
          message={alertInfo.message} 
          onClose={() => setAlertInfo({ type: "", message: "" })} 
        />
      )}

      <CancelSaleModal 
        isOpen={showCancelConfirm}
        sale={saleToCancel}
        onClose={() => setShowCancelConfirm(false)}
        onConfirm={handleExecuteCancel}
      />

      <EditSaleModal
        isOpen={isEditModalOpen}
        sale={saleToEdit}
        onClose={() => setIsEditModalOpen(false)}
        onSave={handleUpdateSale}
      />

      <ReverseSaleModal
        isOpen={!!saleToReverse}
        sale={saleToReverse}
        onClose={() => setSaleToReverse(null)}
        onConfirm={handleExecuteReverse}
        loading={reverseLoading}
      />

      <MarkPaidModal
        isOpen={!!saleToMarkPaid}
        sale={saleToMarkPaid}
        onClose={() => setSaleToMarkPaid(null)}
        onConfirm={handleConfirmMarkPaid}
        loading={markPaidLoading}
      />

      <WriteOffModal
        isOpen={!!saleToWriteOff}
        sale={saleToWriteOff}
        onClose={() => setSaleToWriteOff(null)}
        onConfirm={handleConfirmWriteOff}
        loading={writeOffLoading}
      />

      {writeOffToUndo && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onKeyDown={(e) => e.key === "Escape" && setWriteOffToUndo(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="font-bold text-lg text-gray-900">Undo this write-off?</h3>
            <p className="text-sm text-gray-600">
              {formatLKR(parseFloat(writeOffToUndo.entry.amount) || 0)} goes back onto what{" "}
              <span className="font-bold">{writeOffToUndo.sale.customer_name}</span> owes, and the sale reopens as credit.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setWriteOffToUndo(null)} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50">Keep it</button>
              <button
                autoFocus
                onClick={handleConfirmUndoWriteOff}
                disabled={writeOffLoading}
                className="flex-1 py-2.5 bg-amber-600 text-white rounded-xl font-bold hover:bg-amber-700 disabled:opacity-60"
              >
                {writeOffLoading ? "Undoing..." : "Undo write-off"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mb-6 md:mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-red-900 flex items-center gap-2">
          <FileText className="w-6 h-6 md:w-8 md:h-8" /> Sales History
        </h1>
        <p className="text-gray-600 mt-1 text-sm md:text-base">
          View past invoices and regenerate receipts.
        </p>
      </div>

      {/* Outstanding Credit Summary — informational only. The filter toggle
          lives solely in the always-visible Filters Area below so there's
          exactly one control for it, and it stays reachable even after
          every outstanding sale has been settled and this banner disappears. */}
      {outstandingCreditSales.length > 0 && (
        <div className="max-w-3xl w-full mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3">
          <div className="p-2 bg-amber-100 rounded-lg text-amber-700">
            <Wallet size={20} />
          </div>
          <div>
            <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">Outstanding Credit</p>
            <p className="text-lg font-extrabold text-amber-900">{formatLKR(outstandingCreditTotal)} <span className="text-xs font-medium text-amber-600">across {outstandingCreditSales.length} sale{outstandingCreditSales.length > 1 ? "s" : ""}</span></p>
          </div>
        </div>
      )}

      {/* Filters Area */}
      <div className="flex flex-row gap-2 md:gap-4 mb-4 md:mb-6 max-w-3xl w-full">
        {/* Search Bar */}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 text-gray-400" size={20} />
          <input
            type="text"
            placeholder="Search customer, vehicle, invoice, part..."
            className="w-full pl-10 pr-11 p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-2 focus:ring-red-500 outline-none text-[16px] md:text-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearchTerm("")}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              title="Clear search (Esc)"
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Payment Status Filter — always available (not tied to whether
            there's currently outstanding credit) so it can always be
            toggled back to "All Sales". */}
        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === "CREDIT" ? "ALL" : "CREDIT")}
          className={`shrink-0 px-3 md:px-4 py-3 rounded-lg text-sm font-bold border transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
            paymentFilter === "CREDIT"
              ? "bg-amber-600 text-white border-amber-600"
              : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
          }`}
        >
          <Wallet size={16} />
          <span className="hidden sm:inline">{paymentFilter === "CREDIT" ? "Credit Only" : "All Sales"}</span>
          <span className="sm:hidden">{paymentFilter === "CREDIT" ? "Credit" : "All"}</span>
        </button>
      </div>

      {/* Date range: month picker + from/to + quick presets */}
      <div className="mb-6 w-full bg-white border border-gray-200 rounded-xl shadow-sm p-3 md:p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        {/* Month selector */}
        <div className="flex items-center gap-1 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => pickMonth(shiftMonth(activeMonth || thisMonth, activeMonth ? -1 : 0))}
            className="p-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50"
            title="Previous month"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="relative flex-1 lg:flex-none">
            <Calendar size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <select
              value={activeMonth}
              onChange={(e) => pickMonth(e.target.value)}
              className="pl-9 pr-8 py-2 border border-gray-300 rounded-lg bg-white text-sm font-semibold text-gray-800 focus:ring-2 focus:ring-red-500 outline-none appearance-none w-full lg:w-auto lg:min-w-[11rem]"
            >
              <option value="">{dateFrom || dateTo ? "Custom range" : "All time"}</option>
              {saleMonths.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
          <button
            type="button"
            onClick={() => activeMonth && activeMonth < thisMonth && pickMonth(shiftMonth(activeMonth, 1))}
            disabled={!activeMonth || activeMonth >= thisMonth}
            className="p-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
            title="Next month"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* From / To */}
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
            className="flex-1 min-w-0 p-2 border border-gray-300 rounded-lg bg-white appearance-none text-[16px] md:text-sm text-gray-700 focus:ring-2 focus:ring-red-500 outline-none"
            title="From"
          />
          <span className="text-gray-400 text-sm">to</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
            className="flex-1 min-w-0 p-2 border border-gray-300 rounded-lg bg-white appearance-none text-[16px] md:text-sm text-gray-700 focus:ring-2 focus:ring-red-500 outline-none"
            title="To"
          />
          {(dateFrom || dateTo) && (
            <button onClick={() => setRange("", "")} className="text-gray-400 hover:text-red-500" title="Clear dates">
              <XCircle size={18} />
            </button>
          )}
        </div>

        {/* Presets */}
        <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-1.5">
          <button type="button" onClick={() => setRange(todayISO, todayISO)} className={presetCls(dateFrom === todayISO && dateTo === todayISO)}>Today</button>
          <button type="button" onClick={() => pickMonth(thisMonth)} className={presetCls(activeMonth === thisMonth)}>This month</button>
          <button type="button" onClick={() => pickMonth(shiftMonth(thisMonth, -1))} className={presetCls(activeMonth === shiftMonth(thisMonth, -1))}>Last month</button>
          <button type="button" onClick={() => setRange("", "")} className={presetCls(!dateFrom && !dateTo)}>All time</button>
        </div>

        {/* Range summary */}
        <div className="lg:ml-auto text-sm text-gray-600 whitespace-nowrap">
          <span className="font-bold text-gray-900">{rangeSales.length}</span> sale{rangeSales.length === 1 ? "" : "s"} ·{" "}
          <span className="font-bold text-green-700">{formatLKR(rangeTotal)}</span>
        </div>
      </div>

      {/* Credit Only: total / received / still due for the sales listed */}
      {paymentFilter === "CREDIT" && rangeSales.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 md:mb-6">
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Total of credit sales</p>
            <p className="text-xl font-extrabold text-gray-900 mt-1">{formatLKR(rangeTotal)}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {rangeSales.length} sale{rangeSales.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Received so far</p>
            <p className="text-xl font-extrabold text-blue-800 mt-1">{formatLKR(rangePaid)}</p>
            <p className="text-xs text-blue-600 mt-0.5">
              {rangePartialCount
                ? `Part payments on ${rangePartialCount} sale${rangePartialCount === 1 ? "" : "s"}`
                : "No part payments yet"}
            </p>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Remaining to be paid</p>
            <p className="text-xl font-extrabold text-amber-900 mt-1">{formatLKR(rangeDue)}</p>
            <p className="text-xs text-amber-600 mt-0.5">
              {rangeTotal > 0 ? `${Math.round((rangePaid / rangeTotal) * 100)}% collected` : ""}
              {rangeWrittenOff > 0 && ` · ${formatLKR(rangeWrittenOff)} written off`}
            </p>
          </div>
        </div>
      )}

      {/* --- CONTENT --- */}
      {loading ? (
        <div className="text-center py-20 text-gray-500">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-700 mx-auto mb-2"></div>
          Loading Records...
        </div>
      ) : filteredSales.length === 0 ? (
        <div className="p-8 text-center text-gray-400 bg-white rounded shadow">
          No sales found.
        </div>
      ) : (
        <>
          {/* =========================================
              MOBILE VIEW (Cards)
             ========================================= */}
          <div className="md:hidden space-y-4">
            {shownSales.map((sale) => (
              <div
                key={sale.id}
                className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden"
              >
                {/* Card Header */}
                <div
                  className="p-4 flex justify-between items-start cursor-pointer active:bg-gray-50"
                  onClick={() => toggleExpand(sale.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
                        #{sale.id.substring(0, 8)}
                      </span>
                      <span className="text-xs text-gray-400 flex items-center gap-1">
                        <Calendar size={10} /> {formatDate(sale.created_at)}
                      </span>
                    </div>
                    <h3 className="font-bold text-gray-800 text-lg truncate">
                      <CustomerNameLink sale={sale} onOpen={openCustomer}>
                        {sale.customer_name}
                      </CustomerNameLink>
                    </h3>
                    <div className="flex justify-between items-center mt-2">
                       <div className="flex flex-col gap-1">
                          <span className="text-sm text-gray-600 flex items-start gap-1">
                            <Car
                              size={14}
                              className={`mt-0.5 shrink-0 ${
                                sale.vehicle_number
                                  ? "text-orange-500"
                                  : "text-gray-300"
                              }`}
                            />
                            {sale.vehicle_number ? (
                              <VehicleLines sale={sale} subClassName="text-xs text-gray-400" />
                            ) : (
                              "No Vehicle"
                            )}
                          </span>
                          {sale.status === 'CANCELLED' && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold uppercase w-fit">
                                <XCircle size={10} /> Cancelled
                              </span>
                              <span className="text-[10px] text-gray-500 italic max-w-[200px] truncate" title={sale.cancel_reason || "Not specified"}>
                                ({sale.cancel_reason || "Not specified"})
                              </span>
                            </div>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'CREDIT' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold uppercase w-fit mt-1">
                              <UserCheck size={10} /> Credit — Pending
                            </span>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'PARTIAL' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold uppercase w-fit mt-1">
                              <Wallet size={10} /> Partial — Due {formatLKR(dueOf(sale))}
                            </span>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'PAID' && writtenOffOf(sale) > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-bold uppercase w-fit mt-1">
                              <Eraser size={10} /> Settled · {formatLKR(writtenOffOf(sale))} written off
                            </span>
                          )}
                       </div>
                      <span className={`text-lg font-bold whitespace-nowrap ml-2 ${sale.status === 'CANCELLED' ? 'text-gray-400 line-through' : sale.payment_status === 'CREDIT' ? 'text-amber-700' : sale.payment_status === 'PARTIAL' ? 'text-blue-700' : 'text-green-700'}`}>
                        {formatLKR(sale.total_amount)}
                      </span>
                    </div>
                  </div>
                  <div className="ml-3 mt-1 text-gray-400">
                    {expandedSaleId === sale.id ? (
                      <ChevronUp size={20} />
                    ) : (
                      <ChevronDown size={20} />
                    )}
                  </div>
                </div>

                {/* Expanded Details (Mobile) */}
                {expandedSaleId === sale.id && (
                  <div className="bg-gray-50 p-4 border-t border-gray-100 text-sm">
                    <div className="grid grid-cols-2 gap-3 mb-4">
                      <button
                        onClick={(e) => printReceipt(sale, e)}
                        disabled={sale.status === 'CANCELLED'}
                        className={`flex-1 py-2.5 rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 ${
                          sale.status === 'CANCELLED'
                          ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                          : 'bg-gray-800 text-white hover:bg-gray-900'
                        }`}
                        title={sale.status === 'CANCELLED' ? `Cannot print ${documentLabel.toLowerCase()} for cancelled sales` : `Print ${documentLabel}`}
                      >
                        <Printer size={16} /> {documentLabel}
                      </button>
                      <button
                        onClick={(e) => handleEditClick(sale, e)}
                        className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-gray-50 transition-all active:scale-95"
                      >
                        <Edit2 size={16} /> Edit
                      </button>
                    </div>

                    {sale.status !== 'CANCELLED' && (
                      <button
                        onClick={(e) => shareToWhatsApp(sale, e)}
                        className="w-full bg-emerald-600 text-white py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all active:scale-95 mb-3 font-bold shadow-sm"
                        title={`Share ${documentLabel.toLowerCase()} to WhatsApp`}
                      >
                        <MessageCircle size={16} /> Share to WhatsApp
                      </button>
                    )}

                    {sale.status !== 'CANCELLED' && (sale.payment_status === 'CREDIT' || sale.payment_status === 'PARTIAL') && (
                      <button
                        onClick={(e) => handleMarkPaidClick(sale, e)}
                        className="w-full bg-green-50 text-green-700 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-green-100 transition-all active:scale-95 mb-3 font-bold border border-green-200"
                      >
                        <Wallet size={16} /> Mark as Received
                      </button>
                    )}
                    {sale.status !== 'CANCELLED' && (sale.payment_status === 'CREDIT' || sale.payment_status === 'PARTIAL') && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setSaleToWriteOff(sale); }}
                        className="w-full bg-white text-gray-600 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-gray-50 transition-all active:scale-95 mb-3 font-bold border border-gray-200"
                      >
                        <Eraser size={16} /> Write Off Balance
                      </button>
                    )}

                    {sale.status !== 'CANCELLED' ? (
                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <button
                          onClick={(e) => handleReverseClick(sale, e)}
                          className="bg-amber-50 text-amber-700 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-amber-100 transition-all active:scale-95 font-bold border border-amber-100"
                        >
                          <RotateCcw size={16} /> Reverse
                        </button>
                        <button
                          onClick={(e) => handleCancelClick(sale, e)}
                          className="bg-red-50 text-red-600 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-red-100 transition-all active:scale-95 font-bold border border-red-100"
                        >
                          <Trash2 size={16} /> Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="bg-red-50 text-red-800 border border-red-100 rounded-xl p-3.5 mb-4 text-xs">
                        <span className="font-bold block uppercase tracking-wider text-[10px] text-red-700 mb-1">Reason for Cancellation</span>
                        <p className="italic font-medium">"{sale.cancel_reason || "Not specified"}"</p>
                      </div>
                    )}

                    <SalePaymentsBox sale={sale} compact onUndoWriteOff={(sl, entry) => setWriteOffToUndo({ sale: sl, entry })} />

                    {sale.payment_status === 'PARTIAL' && (
                      <div className="bg-blue-50 text-blue-800 border border-blue-100 rounded-xl p-3.5 mb-4 text-xs flex justify-between">
                        <span>
                          <span className="font-bold block uppercase tracking-wider text-[10px] text-blue-700 mb-1">Paid Now</span>
                          {formatLKR(sale.amount_paid)}
                        </span>
                        <span className="text-right">
                          <span className="font-bold block uppercase tracking-wider text-[10px] text-blue-700 mb-1">Balance Due</span>
                          {formatLKR(dueOf(sale))}
                        </span>
                      </div>
                    )}

                    {sale.credit_note && (
                      <div className="bg-amber-50 text-amber-800 border border-amber-100 rounded-xl p-3.5 mb-4 text-xs">
                        <span className="font-bold block uppercase tracking-wider text-[10px] text-amber-700 mb-1">
                          Credit Note {sale.payment_status === 'PAID' && '(Settled)'}
                        </span>
                        <p className="italic font-medium">"{sale.credit_note}"</p>
                      </div>
                    )}

                    {(sale.mileage != null || sale.notes) && (
                      <div className="bg-blue-50 text-blue-800 border border-blue-100 rounded-xl p-3.5 mb-4 text-xs space-y-1">
                        {sale.mileage != null && (
                          <p><span className="font-bold uppercase tracking-wider text-[10px] text-blue-700">Mileage:</span> {sale.mileage.toLocaleString()} km</p>
                        )}
                        {sale.notes && (
                          <p className="italic font-medium">"{sale.notes}"</p>
                        )}
                      </div>
                    )}

                    <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">
                      Purchased Items
                    </h4>
                    <div className="space-y-3">
                      {sale.items.map((item, idx) => {
                        const discount = parseFloat(item.discount || 0);
                        const originalPrice = parseFloat(item.unit_price);
                        const finalPrice = originalPrice - discount;
                        const lineTotal = finalPrice * item.quantity;

                        return (
                          <div
                            key={idx}
                            className="flex justify-between border-b border-gray-200 pb-2 last:border-0"
                          >
                            <div>
                              <p className="font-medium text-gray-700">
                                {item.part_name || "Unknown Part"}
                              </p>
                              {getPartNumber(item.part || item.part_id) && (
                                <p className="text-[10px] text-gray-500 font-mono flex items-center gap-1">
                                  <Hash size={10} />
                                  {getPartNumber(item.part || item.part_id)}
                                </p>
                              )}

                              {item.list_price != null &&
                                originalPrice > parseFloat(item.list_price) && (
                                  <span
                                    title="Unit price was raised above the catalog price for this sale"
                                    className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold"
                                  >
                                    ↑ Price raised from {formatLKR(parseFloat(item.list_price))}
                                  </span>
                                )}

                              {/* Price Calculation Display */}
                              <div className="text-xs text-gray-500 mt-0.5">
                                {item.quantity} x
                                {discount > 0 ? (
                                  <span className="ml-1">
                                    <span className="line-through text-gray-400 text-[10px] mr-1">
                                      {formatLKR(originalPrice)}
                                    </span>
                                    <span className="text-green-600 font-bold">
                                      {formatLKR(finalPrice)}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="ml-1">
                                    {formatLKR(originalPrice)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-right">
                              <p className="font-bold text-gray-800">
                                {formatLKR(lineTotal)}
                              </p>
                              {discount > 0 && (
                                <p className="text-[9px] text-red-500 flex items-center justify-end gap-0.5">
                                  <Tag size={8} /> -
                                  {formatLKR(discount * item.quantity)}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* =========================================
              DESKTOP VIEW (Table)
             ========================================= */}
          <div className="hidden md:block bg-white rounded-lg shadow overflow-hidden border border-gray-200">
            <table className="w-full text-left">
              <thead className="bg-gray-100 text-gray-700 uppercase text-xs font-bold">
                <tr>
                  <th className="p-4">Invoice ID</th>
                  <th className="p-4">Date</th>
                  <th className="p-4">Customer</th>
                  <th className="p-4">Vehicle</th>
                  <th className="p-4 text-right">Total Amount</th>
                  <th className="p-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shownSales.map((sale) => (
                  <React.Fragment key={sale.id}>
                    <tr
                      className={`hover:bg-red-50 transition cursor-pointer ${
                        expandedSaleId === sale.id ? "bg-red-50" : ""
                      }`}
                      onClick={() => toggleExpand(sale.id)}
                    >
                      <td className="p-4 font-mono text-xs text-gray-500">
                        #{sale.id.substring(0, 8)}
                      </td>
                      <td className="p-4 text-sm text-gray-600 flex items-center gap-2">
                        <Calendar size={14} className="text-gray-400" />
                        {formatDate(sale.created_at)}
                      </td>
                      <td className="p-4 font-bold text-gray-800">
                        <div className="flex items-center gap-2">
                          <User size={14} className="text-blue-500" />
                          <CustomerNameLink sale={sale} onOpen={openCustomer}>
                            {sale.customer_name}
                          </CustomerNameLink>
                        </div>
                      </td>
                      <td className="p-4 text-sm text-gray-600">
                        {sale.vehicle_number ? (
                          <span className="flex items-start gap-2">
                            <Car size={14} className="text-orange-500 mt-0.5 shrink-0" />
                            <VehicleLines sale={sale} />
                          </span>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex flex-col items-end">
                          <span className={`font-bold ${sale.status === 'CANCELLED' ? 'text-gray-400 line-through' : sale.payment_status === 'CREDIT' ? 'text-amber-700' : sale.payment_status === 'PARTIAL' ? 'text-blue-700' : 'text-green-700'}`}>
                            {formatLKR(sale.total_amount)}
                          </span>
                          {sale.status === 'CANCELLED' && (
                            <div className="flex flex-col items-end">
                              <span className="text-[9px] text-red-500 font-bold uppercase tracking-tighter">Cancelled</span>
                              <span className="text-[10px] text-gray-400 font-normal italic max-w-[150px] truncate" title={sale.cancel_reason || "Not specified"}>
                                ({sale.cancel_reason || "Not specified"})
                              </span>
                            </div>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'CREDIT' && (
                            <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[9px] font-bold uppercase">
                              <UserCheck size={9} /> Credit — Pending
                            </span>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'PARTIAL' && (
                            <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[9px] font-bold uppercase">
                              <Wallet size={9} /> Due {formatLKR(dueOf(sale))}
                            </span>
                          )}
                          {sale.status !== 'CANCELLED' && sale.payment_status === 'PAID' && writtenOffOf(sale) > 0 && (
                            <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[9px] font-bold uppercase">
                              <Eraser size={9} /> Settled · {formatLKR(writtenOffOf(sale))} written off
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-center text-gray-400">
                        <div className="flex justify-center items-center">
                          {/* Expansion Toggle Chevron */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpand(sale.id);
                            }}
                            className="p-2 hover:bg-gray-100 text-gray-500 rounded-lg transition"
                            title={expandedSaleId === sale.id ? "Hide Details" : "Show Details"}
                          >
                            <div className={`transition-transform duration-300 ${expandedSaleId === sale.id ? 'rotate-180' : ''}`}>
                              <ChevronDown size={20} />
                            </div>
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expanded Detail Row (Desktop) */}
                    {expandedSaleId === sale.id && (
                      <tr className="bg-gray-50">
                        <td
                          colSpan="6"
                          className="p-4 border-t border-gray-200 shadow-inner"
                        >
                          <div className="ml-4 pl-4 pr-4 border-l-2 border-red-300">
                            {/* Desktop Row Actions */}
                            <div className="flex flex-wrap gap-3 mb-6 bg-white border border-gray-200 rounded-2xl p-4 shadow-sm w-full">
                              <button
                                onClick={(e) => printReceipt(sale, e)}
                                disabled={sale.status === 'CANCELLED'}
                                className={`px-4 py-2 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95 ${
                                  sale.status === 'CANCELLED'
                                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed border border-transparent'
                                  : 'bg-slate-900 hover:bg-slate-800 text-white border border-transparent'
                                }`}
                                title={sale.status === 'CANCELLED' ? `Cannot print ${documentLabel.toLowerCase()} for cancelled sales` : `Print ${documentLabel}`}
                              >
                                <Printer size={15} />
                                <span>Print {documentLabel}</span>
                              </button>

                              {sale.status !== 'CANCELLED' && (
                                <button
                                  onClick={(e) => shareToWhatsApp(sale, e)}
                                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95"
                                >
                                  <MessageCircle size={15} />
                                  <span>Share on WhatsApp</span>
                                </button>
                              )}

                              <button
                                onClick={(e) => handleEditClick(sale, e)}
                                className="px-4 py-2 bg-white border border-blue-200 text-blue-600 hover:bg-blue-50 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95"
                              >
                                <Edit2 size={15} />
                                <span>Edit Sale</span>
                              </button>

                              {sale.status !== 'CANCELLED' && (sale.payment_status === 'CREDIT' || sale.payment_status === 'PARTIAL') && (
                                <button
                                  onClick={(e) => handleMarkPaidClick(sale, e)}
                                  className="px-4 py-2 bg-white border border-green-200 text-green-700 hover:bg-green-50 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95"
                                >
                                  <Wallet size={15} />
                                  <span>Mark as Received</span>
                                </button>
                              )}

                              {sale.status !== 'CANCELLED' && (sale.payment_status === 'CREDIT' || sale.payment_status === 'PARTIAL') && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setSaleToWriteOff(sale); }}
                                  className="px-4 py-2 bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95"
                                  title="Take some or all of what's owed off, with no money received"
                                >
                                  <Eraser size={15} />
                                  <span>Write Off</span>
                                </button>
                              )}

                              {sale.status !== 'CANCELLED' && (
                                <button
                                  onClick={(e) => handleReverseClick(sale, e)}
                                  className="px-4 py-2 bg-white border border-amber-200 text-amber-600 hover:bg-amber-50 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95"
                                >
                                  <RotateCcw size={15} />
                                  <span>Reverse & Redo</span>
                                </button>
                              )}

                              {sale.status !== 'CANCELLED' ? (
                                <button
                                  onClick={(e) => handleCancelClick(sale, e)}
                                  className="px-4 py-2 bg-white border border-red-200 text-red-600 hover:bg-red-50 rounded-xl flex items-center gap-2 text-xs font-bold transition shadow-sm hover:shadow active:scale-95 ml-auto"
                                >
                                  <Trash2 size={15} />
                                  <span>Cancel Sale</span>
                                </button>
                              ) : (
                                <div className="px-4 py-2 bg-gray-50 border border-gray-100 text-gray-400 rounded-xl flex items-center gap-2 text-xs font-bold cursor-not-allowed ml-auto">
                                  <Trash2 size={15} className="text-gray-300" />
                                  <span>Cancelled</span>
                                </div>
                              )}
                            </div>
                             {sale.status === 'CANCELLED' && (
                               <div className="bg-red-50 text-red-800 border border-red-100 rounded-xl p-4 mb-4 text-sm w-full">
                                 <span className="font-bold block uppercase tracking-wider text-xs text-red-700 mb-1">Reason for Cancellation</span>
                                 <p className="italic font-medium">"{sale.cancel_reason || "Not specified"}"</p>
                               </div>
                             )}
                             <SalePaymentsBox sale={sale} onUndoWriteOff={(sl, entry) => setWriteOffToUndo({ sale: sl, entry })} />
                             {sale.payment_status === 'PARTIAL' && (
                               <div className="bg-blue-50 text-blue-800 border border-blue-100 rounded-xl p-4 mb-4 text-sm w-full flex justify-between">
                                 <span>
                                   <span className="font-bold block uppercase tracking-wider text-xs text-blue-700 mb-1">Paid Now</span>
                                   {formatLKR(sale.amount_paid)}
                                 </span>
                                 <span className="text-right">
                                   <span className="font-bold block uppercase tracking-wider text-xs text-blue-700 mb-1">Balance Due</span>
                                   {formatLKR(dueOf(sale))}
                                 </span>
                               </div>
                             )}
                             {sale.credit_note && (
                               <div className="bg-amber-50 text-amber-800 border border-amber-100 rounded-xl p-4 mb-4 text-sm w-full">
                                 <span className="font-bold block uppercase tracking-wider text-xs text-amber-700 mb-1">
                                   Credit Note {sale.payment_status === 'PAID' && '(Settled)'}
                                 </span>
                                 <p className="italic font-medium">"{sale.credit_note}"</p>
                               </div>
                             )}
                             {(sale.mileage != null || sale.notes) && (
                               <div className="bg-blue-50 text-blue-800 border border-blue-100 rounded-xl p-4 mb-4 text-sm w-full space-y-1">
                                 {sale.mileage != null && (
                                   <p><span className="font-bold uppercase tracking-wider text-xs text-blue-700">Mileage:</span> {sale.mileage.toLocaleString()} km</p>
                                 )}
                                 {sale.notes && (
                                   <p className="italic font-medium">"{sale.notes}"</p>
                                 )}
                               </div>
                             )}
                            <h4 className="text-xs font-bold text-gray-500 uppercase mb-2">
                              Purchased Items
                            </h4>
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="text-gray-400 border-b border-gray-200">
                                  <th className="pb-2 text-left w-[35%]">
                                    Part Details
                                  </th>
                                  <th className="pb-2 text-center w-[10%]">
                                    Qty
                                  </th>
                                  <th className="pb-2 text-right w-[15%]">
                                    Original Price
                                  </th>
                                  <th className="pb-2 text-right w-[15%] text-red-500">
                                    Discount
                                  </th>
                                  <th className="pb-2 text-right w-[15%]">
                                    Final Price
                                  </th>
                                  <th className="pb-2 text-right w-[10%]">
                                    Total
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {sale.items.map((item, idx) => {
                                  const discount = parseFloat(
                                    item.discount || 0,
                                  );
                                  const originalPrice = parseFloat(
                                    item.unit_price,
                                  );
                                  const finalPrice = originalPrice - discount;
                                  const lineTotal = finalPrice * item.quantity;

                                  return (
                                    <tr
                                      key={idx}
                                      className="border-b border-gray-100 last:border-0"
                                    >
                                      <td className="py-2 text-gray-700 font-medium">
                                        <div>
                                          {item.part_name || "Unknown Part"}
                                        </div>
                                        <div className="text-[10px] text-gray-400 font-mono flex items-center gap-1">
                                          <Hash size={10} />
                                          {getPartNumber(
                                            item.part || item.part_id,
                                          )}
                                        </div>
                                        {item.list_price != null &&
                                          originalPrice > parseFloat(item.list_price) && (
                                            <span
                                              title="Unit price was raised above the catalog price for this sale"
                                              className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold"
                                            >
                                              ↑ Price raised from {formatLKR(parseFloat(item.list_price))}
                                            </span>
                                          )}
                                      </td>
                                      <td className="py-2 text-center">
                                        {item.quantity}
                                      </td>

                                      {/* --- FIXED: Original Price Column --- */}
                                      <td className="py-2 text-right text-gray-500">
                                        {discount > 0 ? (
                                          <span className="line-through text-xs mr-2">
                                            {formatLKR(originalPrice)}
                                          </span>
                                        ) : (
                                          /* Show normal price if no discount */
                                          <span>
                                            {formatLKR(originalPrice)}
                                          </span>
                                        )}
                                      </td>

                                      {/* Discount */}
                                      <td className="py-2 text-right text-red-500 font-medium">
                                        {discount > 0
                                          ? `-${formatLKR(discount)}`
                                          : "-"}
                                      </td>

                                      {/* Final Price */}
                                      <td className="py-2 text-right font-medium text-green-700">
                                        {formatLKR(finalPrice)}
                                      </td>

                                      {/* Line Total */}
                                      <td className="py-2 text-right font-bold text-gray-800">
                                        {formatLKR(lineTotal)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {shownCount < filteredSales.length && (
            <div className="mt-5 flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => setShownCount((n) => n + PAGE_SIZE)}
                className="w-full md:w-auto px-6 py-3 md:py-2.5 bg-white border border-gray-300 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 shadow-sm"
              >
                Show more
              </button>
              <span className="text-xs text-gray-400">
                Showing {shownSales.length} of {filteredSales.length}
              </span>
            </div>
          )}
        </>
      )}
    </div>

    <WhatsAppShareFlow
      sale={saleToShare}
      onClose={() => setSaleToShare(null)}
      onAlert={setAlertInfo}
    />

    {/* Receipt/Invoice (per Options → Billing Method) — invisible on screen,
        only rendered for window.print() */}
    <div className="hidden print:block">
      {selectedSaleForPrint && <BillingDocument sale={selectedSaleForPrint} />}
    </div>
    </>
  );
};

export default SalesHistoryPage;
