import React, { useEffect, useRef } from "react";
import { Banknote, CreditCard, Landmark, ScrollText } from "lucide-react";
import { shopToday } from "../services/clock";

// How money was paid: the four method buttons plus the details each needs.
// Used at POS checkout and when settling a credit sale in Sales History.
// The value is { method, reference, chequeNumber, chequeBank, chequeDate };
// start from emptyPayment() and check with paymentError() before sending
// paymentPayload() to the API.
export const PAYMENT_METHODS = [
  { id: "CASH", label: "Cash", icon: Banknote, key: "1" },
  { id: "CARD", label: "Card", icon: CreditCard, key: "2" },
  { id: "BANK_TRANSFER", label: "Bank Transfer", icon: Landmark, key: "3" },
  { id: "CHEQUE", label: "Cheque", icon: ScrollText, key: "4" },
];

export const emptyPayment = () => ({
  method: "CASH",
  reference: "",
  chequeNumber: "",
  chequeBank: "",
  chequeDate: shopToday(),
});

export const paymentError = (p) => {
  if (!p.method) return "Choose how it was paid.";
  if (p.method === "CHEQUE") {
    if (!p.chequeNumber.trim()) return "Enter the cheque number.";
    if (!p.chequeBank.trim()) return "Enter the bank the cheque is drawn on.";
    if (!p.chequeDate) return "Enter the date written on the cheque.";
  }
  return "";
};

export const paymentPayload = (p) => ({
  payment_method: p.method,
  ...(p.method === "CARD" || p.method === "BANK_TRANSFER" ? { payment_reference: p.reference.trim() } : {}),
  ...(p.method === "CHEQUE"
    ? { cheque_number: p.chequeNumber.trim(), cheque_bank: p.chequeBank.trim(), cheque_date: p.chequeDate }
    : {}),
});

// Keys 1–4 pick a method when focus isn't in a text field. Spread
// onKeyDown={(e) => pickMethodByKey(e, set)} on the surrounding modal.
export const pickMethodByKey = (e, onChange, value) => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return false;
  const hit = PAYMENT_METHODS.find((m) => m.key === e.key);
  if (!hit) return false;
  e.preventDefault();
  onChange({ ...value, method: hit.id });
  return true;
};

const inputCls =
  "w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[16px] md:text-sm focus:ring-2 focus:ring-red-500 outline-none bg-white";

const PaymentMethodPicker = ({ value, onChange, accent = "red" }) => {
  const chequeNumberRef = useRef(null);
  const set = (patch) => onChange({ ...value, ...patch });
  const activeCls =
    accent === "green" ? "border-green-600 bg-green-50 text-green-700" : "border-red-600 bg-red-50 text-red-700";
  const activeIcon = accent === "green" ? "text-green-600" : "text-red-600";

  useEffect(() => {
    if (value.method === "CHEQUE") setTimeout(() => chequeNumberRef.current?.focus(), 0);
  }, [value.method]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {PAYMENT_METHODS.map((m) => {
          const Icon = m.icon;
          const active = value.method === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => set({ method: m.id })}
              className={`relative flex items-center gap-2.5 px-3 py-3 rounded-xl border-2 text-left font-bold text-sm transition-colors ${
                active ? activeCls : "border-gray-200 text-gray-700 hover:bg-gray-50"
              }`}
            >
              <Icon size={20} className={active ? activeIcon : "text-gray-400"} />
              {m.label}
              <span className="hidden md:inline absolute top-1 right-2 text-[10px] font-mono text-gray-300">{m.key}</span>
            </button>
          );
        })}
      </div>

      {(value.method === "CARD" || value.method === "BANK_TRANSFER") && (
        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">
            {value.method === "CARD" ? "Approval code / last 4 digits" : "Transfer reference"}{" "}
            <span className="font-normal text-gray-400">— optional</span>
          </label>
          <input className={inputCls} value={value.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={100} />
        </div>
      )}

      {value.method === "CHEQUE" && (
        <div className="space-y-3 rounded-xl bg-gray-50 border border-gray-200 p-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Cheque number *</label>
              <input
                ref={chequeNumberRef}
                className={`${inputCls} font-mono`}
                value={value.chequeNumber}
                onChange={(e) => set({ chequeNumber: e.target.value })}
                maxLength={30}
                inputMode="numeric"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Cheque date *</label>
              <input type="date" className={inputCls} value={value.chequeDate} onChange={(e) => set({ chequeDate: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Bank &amp; branch *</label>
            <input
              className={inputCls}
              value={value.chequeBank}
              onChange={(e) => set({ chequeBank: e.target.value })}
              placeholder="e.g. BOC Kandy"
              maxLength={100}
            />
          </div>
          {value.chequeDate && value.chequeDate > shopToday() && (
            <p className="text-xs font-semibold text-amber-700">Post-dated cheque — dated {value.chequeDate}.</p>
          )}
        </div>
      )}
    </div>
  );
};

export default PaymentMethodPicker;
