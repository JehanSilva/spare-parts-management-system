import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  fetchCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  addVehicleToCustomer,
  deleteCustomerVehicle,
  updateCustomerVehicle,
  fetchCustomerHistory,
  fetchCustomerOpenBills,
  settleCustomerBills,
  undoCustomerPayment,
} from "../services/api";
import PaymentMethodPicker, { emptyPayment, paymentError, paymentPayload, pickMethodByKey } from "../components/PaymentMethodPicker";
import { paymentMethodText } from "../components/paymentMethod";
import NamePrefixSelect from "../components/forms/NamePrefixSelect";
import { customerDisplayName } from "../components/customerName";
import {
  User,
  Phone,
  Mail,
  MapPin,
  Car,
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  Gauge,
  Palette,
  History,
  Wrench,
  StickyNote,
  ArrowUpRight,
  ArrowUpDown,
  Fuel,
  Wallet,
  AlertCircle,
  Trophy,
  HandCoins,
  CheckCircle2,
} from "lucide-react";
import AlertComponent from "../components/AlertComponent";
import ConfirmModal from "../components/ConfirmModal";
import AvatarBadge from "../components/AvatarBadge";
import TruncatedChip from "../components/TruncatedChip";
import { caseOnChange, titleCaseName } from "../components/titleCase";
import { FUEL_TONE, FilterChips, Plate, StatCell, SummaryTile, agoText, amount, daysAgo, shortDate, statsOf } from "../components/RecordStats";

const formatLKR = (amount) =>
  new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);

const Field = ({ label, id, ...props }) => (
  <div>
    <label htmlFor={id} className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">
      {label}
    </label>
    <input
      id={id}
      {...props}
      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-0 focus:border-gray-900 focus:bg-white transition-colors disabled:text-gray-400"
    />
  </div>
);

const CustomerModal = ({ customer, onClose, onSaved }) => {
  const isEdit = !!customer;
  const [form, setForm] = useState({
    name_prefix: customer?.name_prefix || "",
    name: customer?.name || "",
    phone: customer?.phone || "",
    email: customer?.email || "",
    address: customer?.address || "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setError("Customer name is required."); return; }
    setLoading(true);
    try {
      if (isEdit) { await updateCustomer(customer.id, form); }
      else { await createCustomer(form); }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.name?.[0] || "Failed to save customer.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        {/* Header — mirrors a customer card: avatar, muted meta line, bold title */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            {form.name.trim() ? (
              <AvatarBadge name={form.name} />
            ) : (
              <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center shrink-0">
                <User size={20} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs text-gray-400 font-medium">
                {isEdit ? "Editing customer" : "New customer"}
              </p>
              <h2 className="text-lg font-bold text-gray-900 truncate">
                {customerDisplayName(form) || (isEdit ? "Edit Customer" : "Add New Customer")}
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4">
          {error && <p className="text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-3">
            <div className="w-24 shrink-0">
              <label htmlFor="cust-prefix" className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">
                Title
              </label>
              <NamePrefixSelect
                value={form.name_prefix}
                onChange={(name_prefix) => setForm(p => ({ ...p, name_prefix }))}
                selectClassName="px-3 py-2.5 bg-gray-50 border-gray-200 rounded-xl"
              />
            </div>
            <div className="flex-1 min-w-0">
              <Field label="Full Name *" id="cust-name" value={form.name} onChange={caseOnChange(titleCaseName, name => setForm(p => ({ ...p, name })))} placeholder="e.g. John Doe" />
            </div>
          </div>
          <Field label="Phone" id="cust-phone" value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} placeholder="e.g. 077 123 4567" />
          <Field label="Email" id="cust-email" type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="e.g. john@email.com" />
          <div>
            <label htmlFor="cust-address" className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">Address</label>
            <textarea id="cust-address" value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} rows={2} placeholder="e.g. 42 Main Street, Colombo" className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-0 focus:border-gray-900 focus:bg-white transition-colors resize-none" />
          </div>
          <div className="border-t border-gray-100 mt-2 pt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 px-4 py-2.5 rounded-full transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="bg-gray-900 hover:bg-black disabled:bg-gray-400 text-white text-xs font-bold px-5 py-2.5 rounded-full transition-colors"
            >
              {loading ? "Saving..." : isEdit ? "Save changes" : "Add customer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// Shared Add/Edit Vehicle Modal
const VehicleModal = ({ customerId, vehicle, onClose, onSaved }) => {
  const isEdit = !!vehicle;
  const [form, setForm] = useState({
    vehicle_number: vehicle?.vehicle_number || "",
    make: vehicle?.make || "",
    model: vehicle?.model || "",
    year: vehicle?.year ? String(vehicle.year) : "",
    color: vehicle?.color || "",
    current_mileage: vehicle?.current_mileage ? String(vehicle.current_mileage) : "",
    notes: vehicle?.notes || "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.vehicle_number.trim()) { setError("Vehicle number is required."); return; }
    setLoading(true);
    const payload = {
      ...form,
      year: form.year ? parseInt(form.year) : null,
      current_mileage: form.current_mileage ? parseInt(form.current_mileage) : null,
    };
    try {
      if (isEdit) {
        await updateCustomerVehicle(vehicle.id, payload);
      } else {
        await addVehicleToCustomer(customerId, payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      const msg = err.response?.data?.vehicle_number?.[0] || err.response?.data?.non_field_errors?.[0] || `Failed to ${isEdit ? 'update' : 'add'} vehicle.`;
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-900 text-white">
          <h2 className="font-bold text-lg flex items-center gap-2"><Car size={18} /> {isEdit ? 'Edit Vehicle' : 'Add Vehicle'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/20 transition-colors"><X size={18} /></button>
        </div>
        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && <p className="text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}

          {/* Registration Number */}
          <Field
            label="Registration Number *"
            id="veh-num"
            value={form.vehicle_number}
            onChange={e => setForm(p => ({ ...p, vehicle_number: e.target.value.toUpperCase() }))}
            placeholder="e.g. ABC-1234"
          />

          {/* Make / Model / Year row */}
          <div className="grid grid-cols-3 gap-3">
            <Field label="Make" id="veh-make" value={form.make} onChange={e => setForm(p => ({ ...p, make: e.target.value }))} placeholder="Toyota" />
            <Field label="Model" id="veh-model" value={form.model} onChange={e => setForm(p => ({ ...p, model: e.target.value }))} placeholder="Corolla" />
            <Field label="Year" id="veh-year" type="number" value={form.year} onChange={e => setForm(p => ({ ...p, year: e.target.value }))} placeholder="2020" />
          </div>

          {/* Color / Mileage row */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Color" id="veh-color" value={form.color} onChange={e => setForm(p => ({ ...p, color: e.target.value }))} placeholder="e.g. Pearl White" />
            <Field label="Current Mileage (km)" id="veh-mileage" type="number" value={form.current_mileage} onChange={e => setForm(p => ({ ...p, current_mileage: e.target.value }))} placeholder="e.g. 45000" />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">Notes</label>
            <textarea
              value={form.notes}
              onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
              rows={2}
              placeholder="Optional notes about this vehicle"
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-0 focus:border-gray-900 focus:bg-white transition-colors resize-none"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold hover:bg-gray-50 transition-colors text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition-colors text-sm disabled:opacity-60">
              {loading ? (isEdit ? "Saving..." : "Adding...") : (isEdit ? "Save Changes" : "Add Vehicle")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// Purchase History Modal — every sale tied to this customer (Sale.customer FK),
// whether or not that sale had a vehicle attached. Mirrors VehicleHistoryModal
// in VehicleRegistryPage.js, but scoped by customer instead of by plate number.
const CustomerHistoryModal = ({ customer, onClose }) => {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!customer) return;
    setLoading(true);
    fetchCustomerHistory(customer.id)
      .then(setJobs)
      .catch(() => setJobs([]))
      .finally(() => setLoading(false));
  }, [customer]);

  if (!customer) return null;

  const formatDate = (d) =>
    new Date(d).toLocaleString("en-LK", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-900 text-white shrink-0">
          <h2 className="font-bold text-lg flex items-center gap-2"><History size={18} /> {customerDisplayName(customer)} — Purchase History</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/20 transition-colors"><X size={18} /></button>
        </div>
        <div className="p-6 overflow-y-auto space-y-4">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 bg-gray-100 rounded-xl animate-pulse" />)}
            </div>
          ) : jobs.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <ShoppingBag size={28} className="mx-auto mb-3 opacity-40" />
              <p className="font-semibold text-gray-500">No purchases yet</p>
              <p className="text-sm mt-1">Sales made for this customer in POS will show up here.</p>
            </div>
          ) : (
            jobs.map((job) => (
              <div key={job.id} className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-gray-700">{formatDate(job.created_at)}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${job.status === "CANCELLED" ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                      {job.status}
                    </span>
                    {job.vehicle_number ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                        <Car size={9} /> {job.vehicle_number}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold bg-amber-50 text-amber-600 px-2 py-0.5 rounded-full">No Vehicle</span>
                    )}
                    {job.mileage != null && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                        <Gauge size={9} /> {job.mileage.toLocaleString()} km
                      </span>
                    )}
                  </div>
                  <span className={`text-sm font-bold ${job.status === "CANCELLED" ? "text-gray-400 line-through" : "text-gray-900"}`}>
                    {formatLKR(job.total_amount)}
                  </span>
                </div>
                {job.notes && (
                  <div className="px-4 py-2 bg-amber-50 border-t border-amber-100 text-xs text-amber-800 italic flex items-start gap-1.5">
                    <StickyNote size={12} className="shrink-0 mt-0.5" /> {job.notes}
                  </div>
                )}
                <div className="px-4 py-3 space-y-1.5">
                  {job.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between text-xs">
                      <span className="text-gray-700 flex items-center gap-1.5 min-w-0">
                        {item.item_type === "LABOR" && <Wrench size={10} className="text-gray-400 shrink-0" />}
                        <TruncatedChip text={item.part_name} className="min-w-0" />
                        <span className="text-gray-400 shrink-0">x{item.quantity}</span>
                      </span>
                      <span className="font-semibold text-gray-800 shrink-0">{formatLKR(item.total_price)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const VEHICLES_SHOWN = 3;

const VehicleTile = ({ v, highlight, onEdit, onRemove, onOpen }) => {
  const s = statsOf(v);
  const title = [v.make, v.model].filter(Boolean).join(" ");
  return (
    <div className={`rounded-xl border bg-white p-3 transition-colors ${highlight ? "border-red-300 ring-2 ring-red-100" : "border-gray-200"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Plate number={v.vehicle_number} highlight={highlight} />
          <p className="mt-1.5 text-sm font-bold text-gray-800 flex items-baseline min-w-0">
            {title ? <TruncatedChip text={title} className="min-w-0" /> : <span className="text-gray-400 font-medium">Make / model not set</span>}
            {v.year && <span className="ml-1.5 font-semibold text-gray-500 shrink-0">{v.year}</span>}
          </p>
        </div>
        <div className="flex items-center shrink-0 -mr-1">
          <button onClick={onOpen} title="Open in Vehicles" className="p-1.5 rounded-lg text-gray-300 hover:text-gray-800 hover:bg-gray-100">
            <ArrowUpRight size={14} />
          </button>
          <button onClick={onEdit} title="Edit vehicle" className="p-1.5 rounded-lg text-gray-300 hover:text-blue-600 hover:bg-blue-50">
            <Pencil size={13} />
          </button>
          <button onClick={onRemove} title="Remove vehicle" className="p-1.5 rounded-lg text-gray-300 hover:text-red-600 hover:bg-red-50">
            <X size={14} />
          </button>
        </div>
      </div>

      {(v.fuel_type || v.color || v.current_mileage || v.chassis_number) && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {v.fuel_type && (
            <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md ${FUEL_TONE[v.fuel_type] || "bg-gray-100 text-gray-700"}`}>
              <Fuel size={11} /> {v.fuel_type}
            </span>
          )}
          {v.color && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700">
              <Palette size={11} className="text-gray-400" /> {v.color}
            </span>
          )}
          {v.current_mileage != null && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700"
              title={v.mileage_updated_at ? `Read ${shortDate(v.mileage_updated_at)}` : undefined}
            >
              <Gauge size={11} className="text-gray-400" /> {Number(v.current_mileage).toLocaleString()} km
              {v.mileage_updated_at && <span className="text-gray-400 font-medium">· {agoText(v.mileage_updated_at)}</span>}
            </span>
          )}
          {v.chassis_number && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-gray-50 text-gray-500" title="Chassis number">
              {v.chassis_number}
            </span>
          )}
        </div>
      )}

      <div className="mt-2 pt-2 border-t border-dashed border-gray-100 flex items-center justify-between gap-2 text-[11px]">
        {s.visits > 0 ? (
          <>
            <span className="text-gray-500">
              <span className="font-bold text-gray-800">{s.visits}</span> visit{s.visits === 1 ? "" : "s"} ·{" "}
              <span className="font-bold text-gray-800">{formatLKR(amount(s.spent))}</span>
            </span>
            <span className="text-gray-400 whitespace-nowrap">Last {agoText(s.last_visit)}</span>
          </>
        ) : (
          <span className="text-gray-400">No jobs on this vehicle yet</span>
        )}
      </div>
      {v.notes && <TruncatedChip text={v.notes} className="block mt-1.5 text-[11px] text-gray-500 italic" />}
    </div>
  );
};

// --- Settle many bills at once ---
// The money is spread over the customer's open bills oldest first: the oldest
// are settled in full and the next takes what's left as a part payment.
// Their advance (if used) is spent before the new money; whatever is left
// over is kept as advance for their next bills. Mirrors _plan_settlement in
// the backend, which redoes the split when it's saved.
const planSettlement = (bills, advance, cash) => {
  let adv = advance;
  let money = cash;
  const rows = [];
  for (const b of bills) {
    const due = amount(b.owed);
    const a = Math.min(adv, due);
    const c = Math.min(money, due - a);
    if (a <= 0 && c <= 0) break;
    adv -= a;
    money -= c;
    rows.push({ ...b, paying: a + c, fromAdvance: a, remaining: Math.max(due - a - c, 0) });
  }
  return { rows, advanceUsed: advance - adv, leftover: Math.max(money, 0) };
};

const billDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

const SettleBillsModal = ({ customer, onClose, onSaved }) => {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [cash, setCash] = useState("");
  const [useAdvance, setUseAdvance] = useState(true);
  const [payment, setPayment] = useState(emptyPayment);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const [undoTarget, setUndoTarget] = useState(null);

  const load = useCallback(() => {
    fetchCustomerOpenBills(customer.id)
      .then(setData)
      .catch(() => setLoadError("Couldn't load this customer's bills."));
  }, [customer.id]);
  useEffect(load, [load]);

  const money = (n) => `LKR ${(Math.round(amount(n) * 100) / 100).toLocaleString("en-LK")}`;
  const advanceBalance = amount(data?.advance_balance);
  const owed = amount(data?.owed);
  const cashValue = Math.max(parseFloat(cash) || 0, 0);
  const advance = useAdvance ? advanceBalance : 0;
  const plan = data ? planSettlement(data.bills, advance, cashValue) : { rows: [], advanceUsed: 0, leftover: 0 };
  const applied = plan.rows.reduce((n, r) => n + r.paying, 0);
  const settled = plan.rows.filter((r) => r.remaining <= 0.001).length;
  const partial = plan.rows.find((r) => r.remaining > 0.001);
  const canSave = cashValue > 0 || plan.advanceUsed > 0;

  const save = async () => {
    if (!canSave) return setProblem("Enter the amount the customer paid.");
    if (cashValue > 0) {
      const p = paymentError(payment);
      if (p) return setProblem(p);
    }
    setSaving(true);
    try {
      const result = await settleCustomerBills(customer.id, {
        amount: cashValue,
        use_advance: useAdvance && advanceBalance > 0,
        note: note.trim(),
        ...(cashValue > 0 ? paymentPayload(payment) : {}),
      });
      setDone(result);
      onSaved();
    } catch (err) {
      setProblem(err.response?.data?.error || "Couldn't record the payment.");
    } finally {
      setSaving(false);
    }
  };

  const undo = async () => {
    setSaving(true);
    try {
      await undoCustomerPayment(undoTarget.id);
      setUndoTarget(null);
      setData(null);
      load();
      onSaved();
    } catch (err) {
      setProblem(err.response?.data?.error || "Couldn't undo that payment.");
      setUndoTarget(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") return onClose();
        if (!done && cashValue > 0) pickMethodByKey(e, (next) => { setPayment(next); setProblem(""); }, payment);
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="bg-green-700 p-4 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <HandCoins size={20} />
            <h3 className="font-bold text-lg truncate">Settle bills — {customerDisplayName(customer)}</h3>
          </div>
          <button onClick={onClose} className="hover:bg-green-600 p-1 rounded-full"><X size={20} /></button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto text-left">
          {loadError ? (
            <p className="text-sm font-semibold text-red-600">{loadError}</p>
          ) : !data ? (
            <p className="text-sm text-gray-400">Loading bills…</p>
          ) : done ? (
            <div className="text-center py-4 space-y-3">
              <CheckCircle2 size={44} className="mx-auto text-green-600" />
              <p className="text-lg font-bold text-gray-900">{money(done.applied)} put against {done.bills.length} bill{done.bills.length === 1 ? "" : "s"}</p>
              <p className="text-sm text-gray-600">
                {done.settled_count} settled in full
                {done.bills.length > done.settled_count && ", 1 part-paid"}.
                {" "}Still owed: <span className="font-bold">{money(amount(done.owed) - amount(done.applied))}</span>
              </p>
              {amount(done.advance_added) > 0 && (
                <p className="text-sm font-semibold text-emerald-700">{money(done.advance_added)} kept as advance for their next bills.</p>
              )}
              <button onClick={onClose} className="mt-2 px-6 py-2.5 bg-green-600 text-white rounded-xl font-bold hover:bg-green-700">Done</button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="rounded-xl bg-red-50 border border-red-100 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-red-600">Owes</p>
                  <p className="text-lg font-extrabold text-red-800">{money(owed)}</p>
                  <p className="text-[11px] text-red-600">{data.bills.length} open bill{data.bills.length === 1 ? "" : "s"}</p>
                </div>
                {advanceBalance > 0 && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Advance</p>
                    <p className="text-lg font-extrabold text-emerald-800">{money(advanceBalance)}</p>
                    <p className="text-[11px] text-emerald-700">Paid earlier, not yet used</p>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5 block">Amount the customer paid</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  autoFocus
                  value={cash}
                  onChange={(e) => { setCash(e.target.value); setProblem(""); }}
                  placeholder={owed > 0 ? `e.g. ${Math.round(owed).toLocaleString("en-LK")}` : "0"}
                  className="w-full px-4 py-3 text-lg font-bold border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-green-500"
                />
                {advanceBalance > 0 && (
                  <label className="mt-2 flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input type="checkbox" checked={useAdvance} onChange={(e) => setUseAdvance(e.target.checked)} className="accent-green-600 w-4 h-4" />
                    Use their {money(advanceBalance)} advance first
                  </label>
                )}
              </div>

              {plan.rows.length > 0 && (
                <div className="rounded-xl border border-gray-200 overflow-hidden">
                  <div className="px-3 py-2 bg-gray-50 text-xs font-semibold text-gray-600 flex flex-wrap gap-x-3">
                    <span>Oldest bills first</span>
                    <span className="text-green-700">{settled} settled</span>
                    {partial && <span className="text-blue-700">1 part-paid ({money(partial.remaining)} left on it)</span>}
                    <span className="ml-auto">Still owed after: <span className="font-bold text-gray-900">{money(owed - applied)}</span></span>
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-xs sm:text-sm">
                      <thead className="text-[10px] uppercase tracking-wider text-gray-400 sticky top-0 bg-white">
                        <tr>
                          <th className="text-left px-3 py-1.5">Bill</th>
                          <th className="text-right px-3 py-1.5">Owed</th>
                          <th className="text-right px-3 py-1.5">Paying</th>
                          <th className="text-right px-3 py-1.5">After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {plan.rows.map((r) => (
                          <tr key={r.sale_id}>
                            <td className="px-3 py-1.5">
                              <span className="font-semibold text-gray-800">{billDate(r.date)}</span>
                              <span className="text-gray-400 font-mono ml-1.5">#{r.invoice.toLowerCase()}</span>
                              {r.vehicle_number && <span className="text-gray-500 ml-1.5">{r.vehicle_number}</span>}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-gray-600">{money(r.owed)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums font-bold">{money(r.paying)}</td>
                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                              {r.remaining <= 0.001 ? (
                                <span className="text-green-700 font-bold">Settled</span>
                              ) : (
                                <span className="text-blue-700 font-bold">{money(r.remaining)} left</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {plan.leftover > 0 && (
                    <div className="px-3 py-2 bg-emerald-50 text-sm text-emerald-800 font-semibold border-t border-emerald-100">
                      {money(plan.leftover)} more than they owe — kept as advance for their next bills.
                    </div>
                  )}
                </div>
              )}

              {cashValue > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Paid by</p>
                  <PaymentMethodPicker value={payment} accent="green" onChange={(next) => { setPayment(next); setProblem(""); }} />
                </div>
              )}

              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
              />

              {problem && <p className="text-sm font-semibold text-red-600">{problem}</p>}

              <div className="flex gap-3">
                <button onClick={onClose} className="flex-1 py-2.5 border border-gray-300 rounded-xl font-bold text-gray-600 hover:bg-gray-50">Cancel</button>
                <button
                  onClick={save}
                  disabled={saving || !canSave}
                  className="flex-1 py-2.5 bg-green-600 text-white rounded-xl font-bold hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <HandCoins size={16} /> {saving ? "Saving…" : cashValue > 0 ? `Record ${money(cashValue)}` : "Apply advance"}
                </button>
              </div>

              {data.recent_payments.length > 0 && (
                <div className="pt-2 border-t border-gray-100">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">Earlier lump payments</p>
                  <div className="space-y-1">
                    {data.recent_payments.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-baseline gap-x-2 text-xs text-gray-700">
                        <span className="text-gray-500 w-24 shrink-0">{billDate(p.received_at)}</span>
                        <span className="font-bold tabular-nums">{money(p.amount)}</span>
                        <span>{paymentMethodText(p) || (amount(p.amount) > 0 ? "Not recorded" : "From advance")}</span>
                        <span className="text-gray-400">
                          · {p.bills} bill{p.bills === 1 ? "" : "s"}
                          {amount(p.advance_added) > 0 && ` · ${money(p.advance_added)} to advance`}
                        </span>
                        {undoTarget?.id === p.id ? (
                          <span className="ml-auto flex gap-2">
                            <button onClick={undo} disabled={saving} className="font-bold text-red-600 hover:underline">Confirm undo</button>
                            <button onClick={() => setUndoTarget(null)} className="font-bold text-gray-500 hover:underline">Keep</button>
                          </span>
                        ) : (
                          <button onClick={() => setUndoTarget(p)} className="ml-auto font-bold text-gray-500 underline underline-offset-2 hover:text-red-600">
                            Undo
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// --- What the customer owes, bill by bill, adding up to the Owes figure ---
// Each open bill: its total, less what's been paid and anything written off,
// is what's still owed on it. Oldest first — the order Settle pays them in.
const OwedBreakdown = ({ customer, owed, onOpenBill, onSettle }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetchCustomerOpenBills(customer.id).then(setData).catch(() => setError("Couldn't load the bills."));
  }, [customer.id, owed]);

  if (error) return <p className="px-4 sm:px-5 py-3 text-xs font-semibold text-red-600">{error}</p>;
  if (!data) return <p className="px-4 sm:px-5 py-3 text-xs text-gray-400">Loading bills…</p>;

  const bills = data.bills;
  const sum = (key) => bills.reduce((n, b) => n + amount(b[key]), 0);
  const anyWrittenOff = bills.some((b) => amount(b.written_off) > 0);
  const advance = amount(data.advance_balance);
  const money = (n) => formatLKR(amount(n));
  const cell = "px-2 py-1.5 text-right tabular-nums whitespace-nowrap";

  return (
    <div className="px-4 sm:px-5 py-3 bg-red-50/40 border-b border-red-100">
      <p className="text-[11px] font-bold uppercase tracking-wider text-red-700 mb-2">
        How {money(owed)} is owed · {bills.length} open bill{bills.length === 1 ? "" : "s"}, oldest first
      </p>
      <div className="overflow-x-auto rounded-xl border border-red-100 bg-white">
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-gray-400 bg-gray-50">
            <tr>
              <th className="px-2 py-1.5 text-left">Bill</th>
              <th className={cell}>Total</th>
              <th className={cell}>Paid</th>
              {anyWrittenOff && <th className={cell}>Written off</th>}
              <th className={cell}>Owes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {bills.map((b) => (
              <tr
                key={b.sale_id}
                onClick={() => onOpenBill(b)}
                title={b.credit_note ? `Note: ${b.credit_note}` : "Open this bill in Sales History"}
                className="cursor-pointer hover:bg-amber-50"
              >
                <td className="px-2 py-1.5">
                  <span className="font-semibold text-gray-800 whitespace-nowrap">{billDate(b.date)}</span>
                  <span className="text-gray-400 font-mono ml-1.5">#{b.invoice.toLowerCase()}</span>
                  {b.vehicle_number && <span className="text-gray-500 ml-1.5 whitespace-nowrap">{b.vehicle_number}</span>}
                  {b.payment_status === "PARTIAL" && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[9px] font-bold uppercase">Part-paid</span>
                  )}
                </td>
                <td className={`${cell} text-gray-600`}>{money(b.total)}</td>
                <td className={`${cell} ${amount(b.paid) > 0 ? "text-blue-700" : "text-gray-300"}`}>
                  {amount(b.paid) > 0 ? `− ${money(b.paid)}` : "—"}
                </td>
                {anyWrittenOff && (
                  <td className={`${cell} ${amount(b.written_off) > 0 ? "text-amber-700" : "text-gray-300"}`}>
                    {amount(b.written_off) > 0 ? `− ${money(b.written_off)}` : "—"}
                  </td>
                )}
                <td className={`${cell} font-bold text-red-700`}>{money(b.owed)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-bold">
            <tr>
              <td className="px-2 py-1.5 text-gray-700">Total</td>
              <td className={`${cell} text-gray-700`}>{money(sum("total"))}</td>
              <td className={`${cell} text-blue-700`}>{sum("paid") > 0 ? `− ${money(sum("paid"))}` : "—"}</td>
              {anyWrittenOff && <td className={`${cell} text-amber-700`}>− {money(sum("written_off"))}</td>}
              <td className={`${cell} text-red-700`}>{money(sum("owed"))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
        <span>
          {money(sum("total"))} billed
          {sum("paid") > 0 && ` − ${money(sum("paid"))} paid`}
          {anyWrittenOff && ` − ${money(sum("written_off"))} written off`} = <span className="font-bold text-red-700">{money(sum("owed"))} owed</span>
        </span>
        {advance > 0 && <span className="text-emerald-700 font-semibold">· {money(advance)} advance waiting to be used</span>}
        <button onClick={onSettle} className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-600 hover:bg-green-700 text-white text-[11px] font-bold">
          <HandCoins size={12} /> Settle
        </button>
      </div>
    </div>
  );
};

const CustomerCard = ({ customer, onEdit, onDelete, onHistory, onRefresh, searchTerm }) => {
  const navigate = useNavigate();
  const [showAll, setShowAll] = useState(false);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [editVehicle, setEditVehicle] = useState(null);
  const [vehicleToDelete, setVehicleToDelete] = useState(null);
  const [settling, setSettling] = useState(false);
  const [showOwed, setShowOwed] = useState(false);
  const openBill = (b) =>
    navigate("/sales-history", {
      state: {
        search: String(b.sale_id).slice(0, 8),
        expand: b.sale_id,
        from: { label: "Customers", path: "/customers" },
        crumb: `#${b.invoice.toLowerCase()}`,
      },
    });

  const handleDeleteVehicle = async () => {
    if (!vehicleToDelete) return;
    try { await deleteCustomerVehicle(vehicleToDelete.id); onRefresh(); } catch {}
    setVehicleToDelete(null);
  };

  const s = statsOf(customer);
  const owed = amount(s.owed);
  const term = searchTerm.trim().toLowerCase();
  const vehicles = [...(customer.vehicles || [])].sort((a, b) => {
    // A searched plate first, then the most recently serviced.
    const am = term && a.vehicle_number?.toLowerCase().includes(term) ? 1 : 0;
    const bm = term && b.vehicle_number?.toLowerCase().includes(term) ? 1 : 0;
    if (am !== bm) return bm - am;
    return new Date(b.stats?.last_visit || 0) - new Date(a.stats?.last_visit || 0);
  });
  const shown = showAll ? vehicles : vehicles.slice(0, VEHICLES_SHOWN);
  const lastDays = daysAgo(s.last_visit);

  return (
    <>
      {settling && <SettleBillsModal customer={customer} onClose={() => setSettling(false)} onSaved={onRefresh} />}
      {showAddVehicle && <VehicleModal customerId={customer.id} onClose={() => setShowAddVehicle(false)} onSaved={onRefresh} />}
      {editVehicle && <VehicleModal vehicle={editVehicle} onClose={() => setEditVehicle(null)} onSaved={onRefresh} />}
      <ConfirmModal isOpen={!!vehicleToDelete} title="Remove Vehicle?" message={`Remove ${vehicleToDelete?.vehicle_number} from ${customerDisplayName(customer)}?`} onConfirm={handleDeleteVehicle} onCancel={() => setVehicleToDelete(null)} />

      <div className={`bg-white rounded-2xl border shadow-sm hover:shadow-lg transition-shadow overflow-hidden flex flex-col ${owed > 0 ? "border-red-200" : "border-gray-100"}`}>
        {/* Identity */}
        <div className="p-4 sm:p-5 flex items-start gap-3">
          <AvatarBadge name={customer.name} />
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <TruncatedChip text={customerDisplayName(customer)} className="block text-lg font-bold text-gray-900 leading-snug" />
                <p className="text-[11px] text-gray-400 font-medium">
                  {s.first_visit ? `Customer since ${shortDate(s.first_visit)}` : `Added ${shortDate(customer.created_at)}`}
                  {lastDays !== null && lastDays > 180 && <span className="ml-1.5 text-amber-600 font-semibold">· Not seen for {agoText(s.last_visit).replace(" ago", "")}</span>}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => onHistory(customer)} title="Purchase history" className="p-1.5 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded-full transition-colors">
                  <History size={15} />
                </button>
                <button onClick={() => onEdit(customer)} title="Edit customer" className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-full transition-colors">
                  <Pencil size={14} />
                </button>
                <button onClick={() => onDelete(customer)} title="Delete customer" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 mt-2">
              {customer.phone && (
                <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-2.5 py-1 rounded-lg transition-colors">
                  <Phone size={12} className="shrink-0 text-gray-400" /> {customer.phone}
                </a>
              )}
              {customer.email && (
                <a href={`mailto:${customer.email}`} title={customer.email} className="inline-flex items-center gap-1.5 max-w-full bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-2.5 py-1 rounded-lg transition-colors">
                  <Mail size={12} className="shrink-0 text-gray-400" /> <TruncatedChip text={customer.email} />
                </a>
              )}
              {customer.address && (
                <span title={customer.address} className="inline-flex items-center gap-1.5 max-w-full bg-gray-100 text-gray-700 text-xs font-medium px-2.5 py-1 rounded-lg">
                  <MapPin size={12} className="shrink-0 text-gray-400" /> <TruncatedChip text={customer.address} />
                </span>
              )}
              {!customer.phone && !customer.email && !customer.address && (
                <span className="text-xs text-gray-400 italic">No contact details</span>
              )}
            </div>
          </div>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-4 divide-x divide-gray-100 border-y border-gray-100 bg-gray-50/60">
          <StatCell label="Visits" value={s.visits} />
          <StatCell label="Spent" value={formatLKR(amount(s.spent))} sub={s.visits ? `avg ${formatLKR(amount(s.spent) / s.visits)}` : null} />
          <StatCell label="Last visit" value={agoText(s.last_visit)} sub={s.last_visit ? shortDate(s.last_visit) : null} />
          <div className="min-w-0 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Owes</p>
            {owed > 0 ? (
              <button
                onClick={() => setShowOwed((v) => !v)}
                title="See the bills this adds up from"
                className="flex items-center gap-0.5 max-w-full text-sm font-extrabold text-red-700 hover:text-red-800"
              >
                <span className="truncate">{formatLKR(owed)}</span>
                {showOwed ? <ChevronUp size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
              </button>
            ) : (
              <TruncatedChip text="Nothing" className="block text-sm font-extrabold text-emerald-700" />
            )}
            {amount(customer.advance_balance) > 0 && (
              <TruncatedChip text={`Advance ${formatLKR(amount(customer.advance_balance))}`} className="block text-[10px] font-semibold text-emerald-700" />
            )}
            {owed > 0 && (
              <button
                onClick={() => setSettling(true)}
                title="Record one payment across several bills, oldest first"
                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-600 hover:bg-green-700 text-white text-[10px] font-bold"
              >
                <HandCoins size={11} /> Settle
              </button>
            )}
          </div>
        </div>

        {showOwed && owed > 0 && (
          <OwedBreakdown customer={customer} owed={owed} onOpenBill={openBill} onSettle={() => setSettling(true)} />
        )}

        {/* Vehicles */}
        <div className="p-4 sm:p-5 flex-1 bg-white">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
              <Car size={13} /> Vehicles · {vehicles.length}
            </span>
            <button onClick={() => setShowAddVehicle(true)} className="flex items-center gap-1 text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded-full transition-colors">
              <Plus size={13} /> Add vehicle
            </button>
          </div>
          {vehicles.length === 0 ? (
            <button
              onClick={() => setShowAddVehicle(true)}
              className="w-full text-xs text-gray-400 text-center py-4 border border-dashed border-gray-200 rounded-xl hover:border-gray-300 hover:text-gray-600"
            >
              No vehicles registered yet — add one
            </button>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {shown.map((v) => (
                <VehicleTile
                  key={v.id}
                  v={v}
                  highlight={!!term && v.vehicle_number?.toLowerCase().includes(term)}
                  onEdit={() => setEditVehicle(v)}
                  onRemove={() => setVehicleToDelete(v)}
                  onOpen={() => navigate("/vehicles", { state: { search: v.vehicle_number } })}
                />
              ))}
            </div>
          )}
          {vehicles.length > VEHICLES_SHOWN && (
            <button onClick={() => setShowAll((p) => !p)} className="mt-2.5 w-full flex items-center justify-center gap-1 text-xs font-bold text-gray-500 hover:text-gray-800">
              {showAll ? <>Show fewer <ChevronUp size={13} /></> : <>Show all {vehicles.length} vehicles <ChevronDown size={13} /></>}
            </button>
          )}
        </div>
      </div>
    </>
  );
};

const SORTS = [
  { id: "recent", label: "Last visit", fn: (a, b) => new Date(statsOf(b).last_visit || 0) - new Date(statsOf(a).last_visit || 0) },
  { id: "spent", label: "Top spenders", fn: (a, b) => amount(statsOf(b).spent) - amount(statsOf(a).spent) },
  { id: "visits", label: "Most visits", fn: (a, b) => statsOf(b).visits - statsOf(a).visits },
  { id: "name", label: "Name A–Z", fn: (a, b) => (a.name || "").localeCompare(b.name || "") },
];
const FILTERS = [
  { id: "all", label: "All", test: () => true },
  { id: "owes", label: "Owes money", test: (c) => amount(statsOf(c).owed) > 0 },
  { id: "noVehicle", label: "No vehicle", test: (c) => !c.vehicles?.length },
  { id: "inactive", label: "Not seen 6+ months", test: (c) => statsOf(c).visits > 0 && daysAgo(statsOf(c).last_visit) > 180 },
];

const CustomerPage = () => {
  // Arriving from elsewhere (the POS "View Customer Details" button) with a
  // customer to show: the page has no per-customer route, so the search box is
  // seeded and the list filters down to them — same as VehicleRegistryPage.
  const location = useLocation();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(location.state?.search || "");
  const [sortId, setSortId] = useState("recent");
  const [filterId, setFilterId] = useState("all");
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });
  const [showAddModal, setShowAddModal] = useState(false);
  const [editCustomer, setEditCustomer] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [historyCustomer, setHistoryCustomer] = useState(null);

  // Arriving again on this page (e.g. the "Customers" breadcrumb while it's
  // filtered to one customer) takes the new visit's search, or clears it.
  const firstVisit = useRef(true);
  useEffect(() => {
    if (firstVisit.current) {
      firstVisit.current = false;
      return;
    }
    setSearchTerm(location.state?.search || "");
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchCustomers(searchTerm);
      setCustomers(data);
    } catch {
      setAlertInfo({ type: "error", message: "Failed to load customers." });
    } finally {
      setLoading(false);
    }
  }, [searchTerm]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCustomer(deleteTarget.id);
      setAlertInfo({ type: "success", message: `${deleteTarget.name} deleted.` });
      load();
    } catch {
      setAlertInfo({ type: "error", message: "Failed to delete customer." });
    }
    setDeleteTarget(null);
  };

  const summary = useMemo(() => {
    const vehicleCount = customers.reduce((a, c) => a + (c.vehicles?.length || 0), 0);
    const spent = customers.reduce((a, c) => a + amount(statsOf(c).spent), 0);
    const owing = customers.filter((c) => amount(statsOf(c).owed) > 0);
    const owed = owing.reduce((a, c) => a + amount(statsOf(c).owed), 0);
    const active = customers.filter((c) => {
      const d = daysAgo(statsOf(c).last_visit);
      return d !== null && d <= 90;
    }).length;
    const top = customers.reduce((best, c) => (amount(statsOf(c).spent) > amount(statsOf(best)?.spent) ? c : best), null);
    return { vehicleCount, spent, owing: owing.length, owed, active, top };
  }, [customers]);

  const sort = SORTS.find((x) => x.id === sortId) || SORTS[0];
  const filter = FILTERS.find((x) => x.id === filterId) || FILTERS[0];
  const visible = useMemo(() => customers.filter(filter.test).sort(sort.fn), [customers, filter, sort]);

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      {alertInfo.message && <AlertComponent type={alertInfo.type} message={alertInfo.message} onClose={() => setAlertInfo({ type: "", message: "" })} />}
      {showAddModal && <CustomerModal onClose={() => setShowAddModal(false)} onSaved={load} />}
      {editCustomer && <CustomerModal customer={editCustomer} onClose={() => setEditCustomer(null)} onSaved={load} />}
      {historyCustomer && <CustomerHistoryModal customer={historyCustomer} onClose={() => setHistoryCustomer(null)} />}
      <ConfirmModal isOpen={!!deleteTarget} title="Delete Customer?" message={`This will permanently delete ${customerDisplayName(deleteTarget)} and all their vehicles. This cannot be undone.`} onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <div className="p-2 bg-red-50 rounded-xl"><User size={22} className="text-red-600" /></div>
            Customers
          </h1>
          <p className="text-sm text-gray-500 mt-1 ml-1">Customer records, their vehicles and what they've spent</p>
        </div>
        <button id="add-customer-btn" onClick={() => setShowAddModal(true)} className="flex items-center gap-2 bg-gray-900 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-800 active:scale-95 transition-all shadow-md">
          <Plus size={16} /> Add Customer
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <SummaryTile icon={User} label="Customers" value={customers.length} sub={`${summary.active} visited in the last 90 days`} tone="bg-red-50 text-red-600" />
        <SummaryTile
          icon={Car}
          label="Vehicles"
          value={summary.vehicleCount}
          sub={`${customers.filter((c) => c.vehicles?.length).length} customers with a vehicle`}
          tone="bg-blue-50 text-blue-600"
        />
        <SummaryTile icon={Wallet} label="Total spent" value={formatLKR(summary.spent)} sub="All completed sales" tone="bg-emerald-50 text-emerald-600" />
        <SummaryTile
          icon={AlertCircle}
          label="Owed to you"
          value={formatLKR(summary.owed)}
          sub={summary.owing ? `${summary.owing} customer${summary.owing === 1 ? "" : "s"} · tap to show` : "Nobody owes anything"}
          tone="bg-amber-50 text-amber-600"
          onClick={summary.owing ? () => setFilterId(filterId === "owes" ? "all" : "owes") : undefined}
          active={filterId === "owes"}
        />
        <SummaryTile
          icon={Trophy}
          label="Top customer"
          value={summary.top && amount(statsOf(summary.top).spent) > 0 ? customerDisplayName(summary.top) : "—"}
          sub={summary.top && amount(statsOf(summary.top).spent) > 0 ? formatLKR(amount(statsOf(summary.top).spent)) : "No sales yet"}
          tone="bg-purple-50 text-purple-600"
        />
      </div>

      <div className="flex flex-col md:flex-row gap-3 mb-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 text-gray-400" size={18} />
          <input id="customer-search" type="text" placeholder="Search by name, phone or vehicle number..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm" />
        </div>
        <label className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 shadow-sm text-sm">
          <ArrowUpDown size={15} className="text-gray-400" />
          <span className="text-gray-500 whitespace-nowrap">Sort</span>
          <select value={sortId} onChange={(e) => setSortId(e.target.value)} className="py-2.5 bg-transparent font-semibold text-gray-800 outline-none">
            {SORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
      </div>
      <div className="mb-5">
        <FilterChips filters={FILTERS} items={customers} value={filterId} onChange={setFilterId} />
      </div>

      {loading && customers.length === 0 ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="bg-white rounded-2xl border border-gray-200 p-5 animate-pulse h-56" />)}</div>
      ) : visible.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4"><User size={32} className="opacity-40" /></div>
          <p className="text-lg font-semibold text-gray-500">No customers found</p>
          <p className="text-sm mt-1">
            {customers.length ? "Nobody matches this filter." : "Add your first customer using the button above"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {visible.map((c) => (
            <CustomerCard
              key={c.id}
              customer={c}
              onEdit={setEditCustomer}
              onDelete={setDeleteTarget}
              onHistory={setHistoryCustomer}
              onRefresh={load}
              searchTerm={searchTerm}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default CustomerPage;
