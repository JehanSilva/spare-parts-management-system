import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Plus,
  Trash2,
  Save,
  Printer,
  Loader2,
  Package,
  ShoppingBag,
  User,
  UserCheck,
  X,
  Car,
  FileText,
  MessageCircle,
  ShoppingCart,
  Eye,
  RotateCcw,
  AlertTriangle,
  Landmark,
} from "lucide-react";
import {
  fetchQuotation,
  createQuotation,
  updateQuotation,
  quotationToPos,
  lookupVehicle,
} from "../services/api";
import { useParts } from "../context/PartsContext";
import { useSettings } from "../context/SettingsContext";
import QuotationDocument, { QUOTATION_STATUS, quotationLineTotal } from "../components/QuotationDocument";
import CustomerLinkPicker from "../components/CustomerLinkPicker";
import { customerDisplayName } from "../components/customerName";
import { caseOnChange, sentenceCase, titleCaseName } from "../components/titleCase";
import { documentFileName, printWithTitle } from "../components/billingVehicle";
import AlertComponent from "../components/AlertComponent";
import ConfirmModal from "../components/ConfirmModal";
import LeavePrompt from "../components/LeavePrompt";
import NoImagePreview from "../components/NoImagePreview";
import useUnsavedChangesPrompt from "../hooks/useUnsavedChangesPrompt";
import { shopToday } from "../services/clock";
import { businessLine, businessName } from "../components/business";

// Same text as DEFAULT_QUOTATION_TERMS in inventory/models.py — keep in step.
export const DEFAULT_TERMS = [
  "Prices are in Sri Lankan Rupees and valid until the date shown.",
  "Prices and availability may change after the validity date.",
  'Items marked "to order" are subject to supplier availability.',
  "Warranty applies only to items where it is stated, against manufacturing defects.",
].join("\n");

const AVAILABILITY_OPTIONS = ["In stock", "1–2 days", "3–5 days", "1 week", "To order"];
const VALIDITY_PRESETS = [7, 14, 30];

const num = (v) => parseFloat(v || 0) || 0;
const lkr = (v) => `Rs ${num(v).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const addDays = (iso, days) => {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + (parseInt(days, 10) || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const niceDate = (iso) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
const lineKey = () => `l_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const blankQuotation = () => ({
  id: null,
  quotation_number: "",
  customer: null,
  customerDetails: null,
  customer_name: "",
  customer_phone: "",
  customer_address: "",
  vehicle_number: "",
  make_model: "",
  date: shopToday(),
  validity_days: 14,
  status: "DRAFT",
  discount: "",
  notes: "",
  terms: DEFAULT_TERMS,
  show_bank_details: false,
  items: [],
});

const fromRecord = (r) => ({
  id: r.id,
  quotation_number: r.quotation_number,
  customer: r.customer,
  customerDetails: null,
  customer_name: r.customer_name || "",
  customer_phone: r.customer_phone || "",
  customer_address: r.customer_address || "",
  vehicle_number: r.vehicle_number || "",
  make_model: r.make_model || "",
  date: r.date,
  validity_days: r.validity_days,
  status: r.status,
  discount: num(r.discount) ? String(num(r.discount)) : "",
  notes: r.notes || "",
  terms: r.terms || "",
  show_bank_details: !!r.show_bank_details,
  items: (r.items || []).map((i) => ({
    key: lineKey(),
    part: i.part,
    description: i.description,
    part_number: i.part_number || "",
    brand: i.brand || "",
    quantity: String(i.quantity),
    unit_price: String(num(i.unit_price)),
    discount: num(i.discount) ? String(num(i.discount)) : "",
    unit_cost: i.unit_cost != null ? String(num(i.unit_cost)) : "",
    warranty_months: i.warranty_months ? String(i.warranty_months) : "",
    availability: i.availability || "",
  })),
});

const toPayload = (q) => ({
  customer: q.customer || null,
  customer_name: q.customer_name.trim(),
  customer_phone: q.customer_phone.trim(),
  customer_address: q.customer_address.trim(),
  vehicle_number: q.vehicle_number.trim().toUpperCase(),
  make_model: q.make_model.trim(),
  date: q.date,
  validity_days: parseInt(q.validity_days, 10) || 0,
  status: q.status,
  discount: num(q.discount),
  notes: q.notes,
  terms: q.terms,
  show_bank_details: q.show_bank_details,
  items: q.items.map((i) => ({
    part: i.part || null,
    description: i.description.trim(),
    part_number: i.part_number.trim(),
    brand: i.brand.trim(),
    quantity: parseInt(i.quantity, 10) || 0,
    unit_price: num(i.unit_price),
    discount: num(i.discount),
    unit_cost: i.part ? null : i.unit_cost === "" ? null : num(i.unit_cost),
    warranty_months: parseInt(i.warranty_months, 10) || 0,
    availability: i.availability.trim(),
  })),
});

// What the document prints from — the editor's state in the API's shape.
const toDocument = (q) => ({
  ...toPayload(q),
  quotation_number: q.quotation_number,
  valid_until: addDays(q.date, q.validity_days),
});

const fingerprint = (q) => JSON.stringify(toPayload(q));

const inputCls =
  "w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900";
const cellCls =
  "w-full px-2 py-1.5 bg-white border border-gray-200 rounded-md text-sm focus:outline-none focus:border-gray-900";
const labelCls = "block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1";

// --- Part search: the whole catalogue is already in memory (PartsContext). ---
const PartSearch = ({ onPick, onCustom }) => {
  const { allParts } = useParts();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = useMemo(() => {
    if (!words.length) return [];
    return allParts
      .filter((p) => {
        const hay = `${p.name} ${p.part_number} ${p.brand || ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => (b.stock_qty > 0) - (a.stock_qty > 0))
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allParts, query]);

  const pick = (part) => {
    onPick(part);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="relative" ref={boxRef}>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                pick(results[0]);
              }
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Search parts by name, part number or brand to add…"
            className={`${inputCls} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => onCustom(query.trim())}
          className="shrink-0 flex items-center gap-1.5 px-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold hover:bg-amber-100"
          title="A part that isn't in the inventory — we'd order it in"
        >
          <ShoppingBag size={14} /> Other item
        </button>
      </div>
      {open && words.length > 0 && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
          {results.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                onCustom(query.trim());
                setQuery("");
                setOpen(false);
              }}
              className="w-full text-left px-4 py-3 text-sm text-gray-600 hover:bg-amber-50"
            >
              Not in the inventory — add <span className="font-bold text-gray-900">“{query.trim()}”</span> as an item to order in
            </button>
          ) : (
            results.map((p) => (
              <button
                type="button"
                key={p.id}
                onClick={() => pick(p)}
                className="w-full text-left px-3 py-2 flex items-center gap-3 hover:bg-gray-50 border-b border-gray-50 last:border-0"
              >
                {p.image ? (
                  <img src={p.image} alt="" className="w-9 h-9 rounded-md object-cover border border-gray-100 shrink-0" />
                ) : (
                  <div className="w-9 h-9 rounded-md overflow-hidden border border-gray-100 shrink-0">
                    <NoImagePreview caption={false} logoClassName="w-3/4" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                  <p className="text-[11px] text-gray-500 font-mono truncate">
                    {p.part_number}
                    {p.brand && <span className="font-sans"> · {p.brand}</span>}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold text-gray-900">{lkr(p.sell_price)}</p>
                  <p className={`text-[11px] font-semibold ${p.stock_qty > 0 ? "text-emerald-600" : "text-red-600"}`}>
                    {p.stock_qty > 0 ? `${p.stock_qty} in stock` : "Out of stock"}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

// --- One quoted line ---
const LineRow = ({ line, index, part, onChange, onRemove }) => {
  const set = (field) => (e) => onChange({ ...line, [field]: e.target.value });
  const qty = parseInt(line.quantity, 10) || 0;
  const net = Math.max(num(line.unit_price) - num(line.discount), 0);
  const cost = part ? num(part.buy_price) : line.unit_cost === "" ? null : num(line.unit_cost);
  const profit = cost === null ? null : (net - cost) * qty;
  const margin = cost === null || net <= 0 ? null : ((net - cost) / net) * 100;
  const short = part && qty > part.stock_qty;
  const overDiscount = num(line.discount) > num(line.unit_price);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-start gap-2">
        <span className="mt-2 w-5 text-xs font-bold text-gray-400 shrink-0">{index + 1}</span>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <input
                value={line.description}
                onChange={caseOnChange(titleCaseName, (v) => onChange({ ...line, description: v }))}
                placeholder="Item description"
                className={`${cellCls} font-semibold`}
              />
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                {part ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-gray-500">
                      <Package size={11} /> Inventory
                    </span>
                    <span className="text-[11px] font-mono text-gray-500">{line.part_number}</span>
                    {line.brand && <span className="text-[11px] text-gray-500">· {line.brand}</span>}
                    <span className={`text-[11px] font-semibold ${part.stock_qty > 0 ? "text-emerald-600" : "text-red-600"}`}>
                      · {part.stock_qty} in stock
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-700">
                      <ShoppingBag size={11} /> To order in
                    </span>
                    <input value={line.part_number} onChange={set("part_number")} placeholder="Part no." className="px-2 py-0.5 border border-gray-200 rounded text-[11px] font-mono w-28" />
                    <input value={line.brand} onChange={set("brand")} placeholder="Brand" className="px-2 py-0.5 border border-gray-200 rounded text-[11px] w-24" />
                  </>
                )}
              </div>
            </div>
            <button type="button" onClick={onRemove} className="p-1.5 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0" title="Remove line">
              <Trash2 size={15} />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-gray-400">Qty</span>
              <input type="number" min="1" value={line.quantity} onChange={set("quantity")} className={`${cellCls} ${short ? "border-amber-400 bg-amber-50" : ""}`} />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-gray-400">Unit price</span>
              <input type="number" min="0" step="0.01" value={line.unit_price} onChange={set("unit_price")} className={cellCls} />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-gray-400">Discount / unit</span>
              <input type="number" min="0" step="0.01" value={line.discount} onChange={set("discount")} placeholder="0" className={`${cellCls} ${overDiscount ? "border-red-400 bg-red-50" : ""}`} />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-gray-400">Availability</span>
              <input list="quote-availability" value={line.availability} onChange={set("availability")} placeholder="—" className={cellCls} />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-gray-400">Warranty (mo)</span>
              <input type="number" min="0" value={line.warranty_months} onChange={set("warranty_months")} placeholder="None" className={cellCls} />
            </label>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase text-gray-400">Amount</span>
              <p className="py-1.5 text-sm font-extrabold text-gray-900">{lkr(net * qty)}</p>
            </div>
          </div>

          {/* Internal — never printed */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] pt-1 border-t border-dashed border-gray-100">
            {!part && (
              <label className="flex items-center gap-1.5 text-gray-500">
                Our cost / unit
                <input type="number" min="0" step="0.01" value={line.unit_cost} onChange={set("unit_cost")} placeholder="—" className="w-24 px-2 py-0.5 border border-gray-200 rounded text-[11px]" />
              </label>
            )}
            {part && num(part.sell_price) !== num(line.unit_price) && (
              <span className="text-gray-500">
                Catalogue price {lkr(part.sell_price)}
                <button type="button" onClick={() => onChange({ ...line, unit_price: String(num(part.sell_price)) })} className="ml-1 font-semibold text-blue-600 hover:underline">
                  use
                </button>
              </span>
            )}
            {profit !== null ? (
              <span className={`font-semibold ${profit >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                {profit >= 0 ? "Profit" : "Loss"} {lkr(Math.abs(profit))}
                {margin !== null && ` · margin ${margin.toFixed(1)}%`}
              </span>
            ) : (
              <span className="text-gray-400">Enter our cost to see the profit</span>
            )}
            <span className="text-gray-300">· not printed</span>
            {short && (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                <AlertTriangle size={11} /> Only {part.stock_qty} in stock
              </span>
            )}
            {overDiscount && <span className="font-semibold text-red-600">Discount is more than the price</span>}
          </div>
        </div>
      </div>
    </div>
  );
};

const QuotationPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { allParts, invalidateParts } = useParts();
  const { invoiceAccounts, business } = useSettings();
  const [q, setQ] = useState(blankQuotation);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmPos, setConfirmPos] = useState(false);
  const [posWarnings, setPosWarnings] = useState(null);

  const qRef = useRef(q);
  qRef.current = q;
  const savedRef = useRef(fingerprint(q));
  const isDirty = useCallback(() => fingerprint(qRef.current) !== savedRef.current, []);
  const leaveBlocker = useUnsavedChangesPrompt(isDirty);

  const partsById = useMemo(() => {
    const map = {};
    allParts.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [allParts]);

  useEffect(() => {
    if (!id) {
      const blank = blankQuotation();
      setQ(blank);
      savedRef.current = fingerprint(blank);
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchQuotation(id)
      .then((record) => {
        const loaded = fromRecord(record);
        setQ(loaded);
        savedRef.current = fingerprint(loaded);
      })
      .catch(() => setAlertInfo({ type: "error", message: "Couldn't load this quotation." }))
      .finally(() => setLoading(false));
  }, [id]);

  const setField = (field, value) => setQ((prev) => ({ ...prev, [field]: value }));
  const setLine = (key, line) => setQ((prev) => ({ ...prev, items: prev.items.map((l) => (l.key === key ? line : l)) }));
  const removeLine = (key) => setQ((prev) => ({ ...prev, items: prev.items.filter((l) => l.key !== key) }));

  const addPart = (part) =>
    setQ((prev) => {
      const existing = prev.items.find((l) => l.part === part.id);
      if (existing) {
        return {
          ...prev,
          items: prev.items.map((l) => (l === existing ? { ...l, quantity: String((parseInt(l.quantity, 10) || 0) + 1) } : l)),
        };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            key: lineKey(),
            part: part.id,
            description: part.name,
            part_number: part.part_number || "",
            brand: part.brand || "",
            quantity: "1",
            unit_price: String(num(part.sell_price)),
            discount: "",
            unit_cost: "",
            warranty_months: "",
            availability: part.stock_qty > 0 ? "In stock" : "To order",
          },
        ],
      };
    });

  const addCustom = (description = "") =>
    setQ((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          key: lineKey(),
          part: null,
          description: titleCaseName(description),
          part_number: "",
          brand: "",
          quantity: "1",
          unit_price: "",
          discount: "",
          unit_cost: "",
          warranty_months: "",
          availability: "To order",
        },
      ],
    }));

  // Plate typed: fill the make/model and, if no customer is chosen yet, the owner.
  const lookupPlate = async () => {
    const plate = q.vehicle_number.trim();
    if (!plate) return;
    try {
      const result = await lookupVehicle(plate);
      if (!result.found) return;
      const v = result.vehicle;
      setQ((prev) => {
        const next = { ...prev };
        if (!prev.make_model) next.make_model = [v.make, v.model, v.year].filter(Boolean).join(" ");
        const owner = v.customer_details;
        if (owner && !prev.customer && !prev.customer_name) {
          next.customer = owner.id;
          next.customerDetails = owner;
          next.customer_name = customerDisplayName(owner);
          next.customer_phone = owner.phone || "";
          next.customer_address = owner.address || "";
        }
        return next;
      });
    } catch {
      // A failed lookup just means nothing is filled in.
    }
  };

  const linkCustomer = async (customer) => {
    setQ((prev) => ({
      ...prev,
      customer: customer.id,
      customerDetails: customer,
      customer_name: customerDisplayName(customer),
      customer_phone: customer.phone || prev.customer_phone,
      customer_address: customer.address || prev.customer_address,
    }));
    setPickerOpen(false);
  };

  const totals = useMemo(() => {
    const subtotal = q.items.reduce((s, l) => s + quotationLineTotal(l), 0);
    const total = Math.max(subtotal - num(q.discount), 0);
    let cost = 0;
    let costKnown = true;
    q.items.forEach((l) => {
      const part = l.part ? partsById[l.part] : null;
      const c = part ? num(part.buy_price) : l.unit_cost === "" ? null : num(l.unit_cost);
      if (c === null) costKnown = false;
      else cost += c * (parseInt(l.quantity, 10) || 0);
    });
    return { subtotal, total, profit: costKnown ? total - cost : null };
  }, [q.items, q.discount, partsById]);

  const problems = useMemo(() => {
    const list = [];
    if (!q.customer_name.trim()) list.push("Add the customer's name.");
    if (!q.items.length) list.push("Add at least one item.");
    q.items.forEach((l, i) => {
      if (!l.description.trim()) list.push(`Line ${i + 1} needs a description.`);
      if ((parseInt(l.quantity, 10) || 0) < 1) list.push(`Line ${i + 1}: quantity must be at least 1.`);
      if (num(l.discount) > num(l.unit_price)) list.push(`Line ${i + 1}: the discount is more than the price.`);
    });
    if (num(q.discount) > totals.subtotal) list.push("The overall discount is more than the subtotal.");
    return list;
  }, [q, totals.subtotal]);

  // Saves and returns the saved record (or null). A new quotation moves to its own URL.
  const save = async ({ quiet = false } = {}) => {
    if (problems.length) {
      setAlertInfo({ type: "error", message: problems[0] });
      return null;
    }
    setSaving(true);
    try {
      const payload = toPayload(q);
      const record = q.id ? await updateQuotation(q.id, payload) : await createQuotation(payload);
      const loaded = { ...fromRecord(record), customerDetails: q.customerDetails };
      // Keep the line keys stable so the inputs don't remount mid-edit.
      loaded.items = loaded.items.map((l, i) => ({ ...l, key: q.items[i]?.key || l.key }));
      setQ(loaded);
      savedRef.current = fingerprint(loaded);
      if (!q.id) navigate(`/quotations/${record.id}`, { replace: true });
      if (!quiet) setAlertInfo({ type: "success", message: `Quotation ${record.quotation_number} saved.` });
      return record;
    } catch (err) {
      setAlertInfo({ type: "error", message: err.response?.data?.error || "Couldn't save the quotation." });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const print = async () => {
    const record = await save({ quiet: true });
    if (!record) return;
    if (record.status === "DRAFT") {
      // Printing it is giving it to the customer.
      const sent = await updateQuotation(record.id, { status: "SENT" }).catch(() => null);
      if (sent) {
        setQ((prev) => ({ ...prev, status: "SENT" }));
        savedRef.current = fingerprint({ ...qRef.current, status: "SENT" });
      }
    }
    // "Mr. Perera - Quotation QT-0007": who it's for first, like the invoices.
    const who = record.customer_name || [record.vehicle_number, record.make_model].filter(Boolean).join(" ") || "Customer";
    setTimeout(() => printWithTitle(documentFileName(who, "Quotation", record.quotation_number)), 50);
  };

  const shareWhatsApp = async () => {
    const record = await save({ quiet: true });
    if (!record) return;
    const lines = record.items.map(
      (i) => `• ${i.description}${i.part_number ? ` (${i.part_number})` : ""} × ${i.quantity} — ${lkr(i.line_total)}${i.availability ? ` [${i.availability}]` : ""}`
    );
    const text = [
      `*${businessName(business)} — Quotation ${record.quotation_number}*`,
      record.vehicle_number ? `Vehicle: ${record.vehicle_number}${record.make_model ? ` (${record.make_model})` : ""}` : null,
      "",
      ...lines,
      "",
      num(record.discount) > 0 ? `Discount: − ${lkr(record.discount)}` : null,
      `*Total: ${lkr(record.total_amount)}*`,
      `Valid until ${niceDate(record.valid_until)}.`,
      "",
      businessLine(business),
    ]
      .filter((l) => l !== null)
      .join("\n");
    const digits = (record.customer_phone || "").replace(/\D/g, "");
    const phone = digits.startsWith("0") ? `94${digits.slice(1)}` : digits;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    if (record.status === "DRAFT") {
      await updateQuotation(record.id, { status: "SENT" }).catch(() => null);
      setQ((prev) => ({ ...prev, status: "SENT" }));
      savedRef.current = fingerprint({ ...qRef.current, status: "SENT" });
    }
  };

  const sendToPos = async () => {
    setConfirmPos(false);
    const record = await save({ quiet: true });
    if (!record) return;
    try {
      const result = await quotationToPos(record.id);
      savedRef.current = fingerprint({ ...qRef.current, status: "CONVERTED" });
      setQ((prev) => ({ ...prev, status: "CONVERTED" }));
      localStorage.setItem("pos_active_cart_id", result.cart.id);
      invalidateParts();
      if (result.warnings?.length) setPosWarnings(result.warnings);
      else navigate("/pos");
    } catch (err) {
      setAlertInfo({ type: "error", message: err.response?.data?.error || "Couldn't open it in the POS." });
    }
  };

  const validUntil = addDays(q.date, q.validity_days);
  const expired = ["DRAFT", "SENT"].includes(q.status) && validUntil && validUntil < shopToday();
  const status = QUOTATION_STATUS[q.status] || QUOTATION_STATUS.DRAFT;

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-6xl mx-auto space-y-4 animate-pulse">
          <div className="h-10 w-64 bg-gray-200 rounded" />
          <div className="h-64 bg-white rounded-2xl border border-gray-200" />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-gray-50 p-4 md:p-6 print:hidden">
        {alertInfo.message && <AlertComponent type={alertInfo.type} message={alertInfo.message} onClose={() => setAlertInfo({ type: "", message: "" })} />}
        <datalist id="quote-availability">
          {AVAILABILITY_OPTIONS.map((o) => <option key={o} value={o} />)}
        </datalist>

        <LeavePrompt
          open={leaveBlocker.state === "blocked"}
          saving={saving}
          itemLabel="quotation"
          onStay={() => leaveBlocker.reset()}
          onDiscard={() => leaveBlocker.proceed()}
          onSave={async () => {
            const record = await save({ quiet: true });
            if (record) leaveBlocker.proceed();
            else leaveBlocker.reset();
          }}
        />
        <ConfirmModal
          isOpen={confirmPos}
          title="Sell this quotation?"
          message="It opens in the POS as a new cart at the quoted prices, and the quotation is marked as sold. Stock is taken when you complete the sale there."
          confirmLabel="Open in POS"
          onConfirm={sendToPos}
          onCancel={() => setConfirmPos(false)}
        />

        {/* Header */}
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <Link to="/quotations" className="p-2 bg-white rounded-full text-gray-400 hover:text-gray-800 shadow-sm">
              <ArrowLeft size={22} />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
                {q.quotation_number ? `Quotation ${q.quotation_number}` : "New quotation"}
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${status.cls}`}>{status.label}</span>
                {expired && <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-gray-200 text-gray-600">Expired</span>}
              </h1>
              <p className="text-sm text-gray-500">Price quote for spare parts — nothing is taken from stock until it's sold.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setPreviewOpen(true)} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-50">
              <Eye size={16} /> Preview
            </button>
            <button onClick={shareWhatsApp} disabled={saving} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-green-600 text-white text-sm font-bold hover:bg-green-700 disabled:opacity-50">
              <MessageCircle size={16} /> WhatsApp
            </button>
            <button onClick={print} disabled={saving} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 text-white text-sm font-bold hover:bg-black disabled:opacity-50">
              <Printer size={16} /> Print / PDF
            </button>
            <button onClick={() => save()} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save
            </button>
          </div>
        </div>

        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          {/* Left: customer + items */}
          <div className="space-y-5">
            <section className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-gray-900 flex items-center gap-2"><User size={17} /> Customer</h2>
                {q.customer ? (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full">
                      <UserCheck size={12} /> Linked to customer record
                    </span>
                    <button onClick={() => setField("customer", null)} className="text-xs font-semibold text-gray-500 hover:text-red-600">Unlink</button>
                  </div>
                ) : (
                  <button onClick={() => setPickerOpen(true)} className="text-xs font-bold text-red-700 hover:text-red-800">
                    Choose existing customer
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Name *</label>
                  <input value={q.customer_name} onChange={caseOnChange(titleCaseName, (v) => setField("customer_name", v))} placeholder="Customer name" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Phone</label>
                  <input value={q.customer_phone} onChange={(e) => setField("customer_phone", e.target.value)} placeholder="07X XXX XXXX" className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Address</label>
                  <input value={q.customer_address} onChange={(e) => setField("customer_address", e.target.value)} placeholder="Optional" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}><Car size={11} className="inline -mt-0.5" /> Vehicle number</label>
                  <input
                    value={q.vehicle_number}
                    onChange={(e) => setField("vehicle_number", e.target.value.toUpperCase())}
                    onBlur={lookupPlate}
                    placeholder="Optional — e.g. CAB-1234"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Make / model</label>
                  <input value={q.make_model} onChange={caseOnChange(titleCaseName, (v) => setField("make_model", v))} placeholder="e.g. Toyota Aqua 2015" className={inputCls} />
                </div>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
              <h2 className="font-bold text-gray-900 flex items-center gap-2 mb-3">
                <FileText size={17} /> Items <span className="text-sm font-semibold text-gray-400">({q.items.length})</span>
              </h2>
              <PartSearch onPick={addPart} onCustom={addCustom} />
              <div className="mt-4 space-y-2.5">
                {q.items.length === 0 ? (
                  <div className="text-center py-10 border-2 border-dashed border-gray-200 rounded-xl text-gray-400">
                    <Package size={26} className="mx-auto mb-2 opacity-50" />
                    <p className="text-sm font-semibold text-gray-500">No items yet</p>
                    <p className="text-xs mt-0.5">Search the inventory above, or add an item you'd order in.</p>
                  </div>
                ) : (
                  q.items.map((line, i) => (
                    <LineRow
                      key={line.key}
                      line={line}
                      index={i}
                      part={line.part ? partsById[line.part] : null}
                      onChange={(next) => setLine(line.key, next)}
                      onRemove={() => removeLine(line.key)}
                    />
                  ))
                )}
              </div>
              {q.items.length > 0 && (
                <button onClick={() => addCustom("")} className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900">
                  <Plus size={15} /> Add another item to order in
                </button>
              )}
            </section>

            <section className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm space-y-3">
              <div>
                <label className={labelCls}>Notes for the customer</label>
                <textarea
                  rows={2}
                  value={q.notes}
                  onChange={caseOnChange(sentenceCase, (v) => setField("notes", v))}
                  placeholder="e.g. Genuine parts quoted. Fitting can be arranged on request."
                  className={inputCls}
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Terms &amp; conditions (one per line)</label>
                  {q.terms !== DEFAULT_TERMS && (
                    <button onClick={() => setField("terms", DEFAULT_TERMS)} className="text-[11px] font-semibold text-gray-500 hover:text-gray-900 flex items-center gap-1">
                      <RotateCcw size={11} /> Standard terms
                    </button>
                  )}
                </div>
                <textarea rows={4} value={q.terms} onChange={(e) => setField("terms", e.target.value)} className={`${inputCls} text-xs`} />
              </div>
            </section>
          </div>

          {/* Right: summary */}
          <aside className="space-y-4 lg:sticky lg:top-4">
            <section className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Date</label>
                  <input type="date" value={q.date} onChange={(e) => setField("date", e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Valid for (days)</label>
                  <input type="number" min="1" value={q.validity_days} onChange={(e) => setField("validity_days", e.target.value)} className={inputCls} />
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {VALIDITY_PRESETS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setField("validity_days", d)}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border ${Number(q.validity_days) === d ? "bg-gray-900 text-white border-gray-900" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}
                  >
                    {d} days
                  </button>
                ))}
              </div>
              <p className={`text-xs ${expired ? "text-red-600 font-semibold" : "text-gray-500"}`}>
                Valid until <span className="font-bold">{niceDate(validUntil)}</span>
                {expired && " — expired"}
              </p>
              <div>
                <label className={labelCls}>Status</label>
                <select value={q.status} onChange={(e) => setField("status", e.target.value)} className={inputCls}>
                  {Object.entries(QUOTATION_STATUS).map(([value, s]) => (
                    <option key={value} value={value}>{s.label}</option>
                  ))}
                </select>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="font-semibold">{lkr(totals.subtotal)}</span></div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-gray-500">Overall discount</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={q.discount}
                    onChange={(e) => setField("discount", e.target.value)}
                    placeholder="0"
                    className="w-32 px-2 py-1 border border-gray-200 rounded-md text-right text-sm"
                  />
                </div>
                <div className="flex justify-between pt-2 border-t-2 border-gray-900">
                  <span className="font-bold uppercase text-xs tracking-wider mt-1">Total</span>
                  <span className="text-xl font-black">{lkr(totals.total)}</span>
                </div>
              </div>
              <div className="mt-3 rounded-lg bg-gray-50 border border-gray-100 px-3 py-2 text-xs">
                {totals.profit === null ? (
                  <span className="text-gray-500">Profit shows once every item to order in has its cost.</span>
                ) : (
                  <span className={totals.profit >= 0 ? "text-emerald-700 font-semibold" : "text-red-700 font-semibold"}>
                    {totals.profit >= 0 ? "Profit" : "Loss"} {lkr(Math.abs(totals.profit))}
                    {totals.total > 0 && ` · margin ${((totals.profit / totals.total) * 100).toFixed(1)}%`}
                  </span>
                )}
                <span className="block text-gray-400 mt-0.5">For you only — not printed.</span>
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input type="checkbox" checked={q.show_bank_details} onChange={(e) => setField("show_bank_details", e.target.checked)} className="w-4 h-4 accent-red-600" />
                <Landmark size={14} className="text-gray-400" /> Print bank details
              </label>
            </section>

            <button
              onClick={() => setConfirmPos(true)}
              disabled={saving || q.status === "CONVERTED" || q.items.length === 0}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ShoppingCart size={18} /> {q.status === "CONVERTED" ? "Already sold" : "Customer accepted — sell in POS"}
            </button>
            {problems.length > 0 && q.items.length > 0 && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{problems[0]}</p>
            )}
          </aside>
        </div>

        {pickerOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => setPickerOpen(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-gray-900">Choose customer</h3>
                <button onClick={() => setPickerOpen(false)} className="p-1 rounded-full hover:bg-gray-100"><X size={18} /></button>
              </div>
              <CustomerLinkPicker onSelect={linkCustomer} onCancel={() => setPickerOpen(false)} />
            </div>
          </div>
        )}

        {previewOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm overflow-auto p-4" onClick={() => setPreviewOpen(false)}>
            <div className="mx-auto w-fit" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-end gap-2 mb-2">
                <button onClick={print} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-sm font-bold"><Printer size={15} /> Print / PDF</button>
                <button onClick={() => setPreviewOpen(false)} className="p-1.5 rounded-lg bg-white"><X size={18} /></button>
              </div>
              <div className="shadow-2xl">
                <QuotationDocument quotation={toDocument(q)} invoiceAccounts={invoiceAccounts} />
              </div>
            </div>
          </div>
        )}

        {posWarnings && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
              <div className="p-4 bg-amber-50 border-b border-amber-100 flex items-center gap-2 font-bold text-gray-900">
                <AlertTriangle size={18} className="text-amber-600" /> Check the cart before completing the sale
              </div>
              <ul className="px-6 py-4 space-y-1.5 text-sm text-gray-700 list-disc">
                {posWarnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
              <div className="px-6 pb-5 flex justify-end">
                <button onClick={() => navigate("/pos")} className="px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-bold">Open POS</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Print copy */}
      <div className="hidden print:block">
        <QuotationDocument quotation={toDocument(q)} invoiceAccounts={invoiceAccounts} />
      </div>
    </>
  );
};

export default QuotationPage;
