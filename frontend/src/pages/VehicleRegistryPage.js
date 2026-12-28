import React, { useState, useEffect, useCallback, useMemo } from "react";
import { shopToday } from "../services/clock";
import { createPortal } from "react-dom";
import { useNavigate, useLocation } from "react-router-dom";
import {
  fetchCustomerVehicles,
  createCustomerVehicle,
  updateCustomerVehicle,
  deleteCustomerVehicle,
  fetchVehicleHistory,
  fetchVehicleEstimates,
  fetchVehicleInspections,
} from "../services/api";
import VehicleServiceRecordDocument from "../components/VehicleServiceRecordDocument";
import { documentFileName, printWithTitle } from "../components/billingVehicle";
import {
  Car,
  Phone,
  Mail,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  Gauge,
  Palette,
  UserPlus,
  UserCheck,
  Link2Off,
  History,
  Wrench,
  StickyNote,
  ClipboardList,
  Building2,
  Printer,
  ChevronRight,
  Fuel,
  Hash,
  Wallet,
  AlertCircle,
  ArrowUpDown,
} from "lucide-react";
import AlertComponent from "../components/AlertComponent";
import { customerDisplayName } from "../components/customerName";
import ConfirmModal from "../components/ConfirmModal";
import CustomerLinkPicker from "../components/CustomerLinkPicker";
import AvatarBadge from "../components/AvatarBadge";
import TruncatedChip from "../components/TruncatedChip";
import { FUEL_TYPES } from "../components/inspectionSchema";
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

// Add/Edit Vehicle Modal — no customer field at all; linking is a separate action.
const VehicleModal = ({ vehicle, onClose, onSaved }) => {
  const isEdit = !!vehicle;
  const [form, setForm] = useState({
    vehicle_number: vehicle?.vehicle_number || "",
    make: vehicle?.make || "",
    model: vehicle?.model || "",
    year: vehicle?.year ? String(vehicle.year) : "",
    color: vehicle?.color || "",
    chassis_number: vehicle?.chassis_number || "",
    fuel_type: vehicle?.fuel_type || "",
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
        await createCustomerVehicle(payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      const msg = err.response?.data?.vehicle_number?.[0] || err.response?.data?.non_field_errors?.[0] || `Failed to ${isEdit ? "update" : "add"} vehicle.`;
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        {/* Header — mirrors a vehicle card: avatar, muted meta line, bold title */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            {form.vehicle_number.trim() ? (
              <AvatarBadge name={form.vehicle_number} icon={Car} />
            ) : (
              <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center shrink-0">
                <Car size={20} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs text-gray-400 font-medium">
                {isEdit ? "Editing vehicle" : "New vehicle"}
              </p>
              <h2 className="text-lg font-bold text-gray-900 tracking-wide truncate">
                {form.vehicle_number.trim() || (isEdit ? "Edit Vehicle" : "Add Vehicle")}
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
        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && <p className="text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}

          <Field
            label="Registration Number *"
            id="reg-veh-num"
            value={form.vehicle_number}
            onChange={(e) => setForm((p) => ({ ...p, vehicle_number: e.target.value.toUpperCase() }))}
            placeholder="e.g. ABC-1234"
          />

          <div className="grid grid-cols-3 gap-3">
            <Field label="Make" id="reg-veh-make" value={form.make} onChange={(e) => setForm((p) => ({ ...p, make: e.target.value }))} placeholder="Toyota" />
            <Field label="Model" id="reg-veh-model" value={form.model} onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))} placeholder="Corolla" />
            <Field label="Year" id="reg-veh-year" type="number" value={form.year} onChange={(e) => setForm((p) => ({ ...p, year: e.target.value }))} placeholder="2020" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Color" id="reg-veh-color" value={form.color} onChange={(e) => setForm((p) => ({ ...p, color: e.target.value }))} placeholder="e.g. Pearl White" />
            <Field label="Current Mileage (km)" id="reg-veh-mileage" type="number" value={form.current_mileage} onChange={(e) => setForm((p) => ({ ...p, current_mileage: e.target.value }))} placeholder="e.g. 45000" />
          </div>

          {/* Attributes of the vehicle itself, shared with the inspection
              sheet — it reads them back and fills them in when it learns them. */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Chassis Number" id="reg-veh-chassis" value={form.chassis_number} onChange={(e) => setForm((p) => ({ ...p, chassis_number: e.target.value }))} placeholder="e.g. GP5-3074330" />
            <div>
              <label htmlFor="reg-veh-fuel" className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">
                Fuel Type
              </label>
              <select
                id="reg-veh-fuel"
                value={form.fuel_type}
                onChange={(e) => setForm((p) => ({ ...p, fuel_type: e.target.value }))}
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-0 focus:border-gray-900 focus:bg-white transition-colors"
              >
                <option value="">—</option>
                {FUEL_TYPES.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">Notes</label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              rows={2}
              placeholder="Optional notes about this vehicle"
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-0 focus:border-gray-900 focus:bg-white transition-colors resize-none"
            />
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
              className="flex items-center gap-1.5 bg-gray-900 hover:bg-black disabled:bg-gray-400 text-white text-xs font-bold px-5 py-2.5 rounded-full transition-colors"
            >
              {loading ? (isEdit ? "Saving..." : "Adding...") : isEdit ? "Save changes" : "Add vehicle"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// Link/Change/Unlink Customer Modal
const LinkCustomerModal = ({ vehicle, onClose, onSaved }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (customer) => {
    setLoading(true);
    setError("");
    try {
      await updateCustomerVehicle(vehicle.id, { customer: customer.id });
      onSaved();
      onClose();
    } catch {
      setError("Failed to link customer.");
    } finally {
      setLoading(false);
    }
  };

  const handleUnlink = async () => {
    setLoading(true);
    setError("");
    try {
      await updateCustomerVehicle(vehicle.id, { customer: null });
      onSaved();
      onClose();
    } catch {
      setError("Failed to unlink customer.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-900 text-white">
          <h2 className="font-bold text-lg flex items-center gap-2"><UserCheck size={18} /> {vehicle.vehicle_number}</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/20 transition-colors"><X size={18} /></button>
        </div>
        <div className="p-6 space-y-4">
          {error && <p className="text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}

          {vehicle.customer_details ? (
            <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-1">
              <p className="text-[10px] font-bold text-green-700 uppercase tracking-wider">Currently Linked</p>
              <p className="font-bold text-green-900">{customerDisplayName(vehicle.customer_details)}</p>
              {vehicle.customer_details.phone && <p className="text-sm text-green-700">{vehicle.customer_details.phone}</p>}
              {vehicle.customer_details.email && <p className="text-sm text-green-700">{vehicle.customer_details.email}</p>}
              <button
                onClick={handleUnlink}
                disabled={loading}
                className="w-full mt-2 py-2 text-sm font-bold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                <Link2Off size={14} /> {loading ? "Unlinking..." : "Unlink Customer"}
              </button>
            </div>
          ) : (
            <CustomerLinkPicker onSelect={handleSelect} onCancel={onClose} />
          )}
        </div>
      </div>
    </div>
  );
};

// Vehicle History Modal — two views of the same plate: the jobs (Sales)
// recorded against it, and the insurance estimates quoted for it.
const VehicleHistoryModal = ({ vehicle, onClose }) => {
  const navigate = useNavigate();
  const [tab, setTab] = useState("jobs");
  const [jobs, setJobs] = useState([]);
  const [estimates, setEstimates] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [loading, setLoading] = useState(true);
  // Service record printout: optional date range (YYYY-MM-DD, "" = open end).
  const [recordFrom, setRecordFrom] = useState("");
  const [recordTo, setRecordTo] = useState("");

  useEffect(() => {
    if (!vehicle) return;
    setLoading(true);
    Promise.all([
      fetchVehicleHistory(vehicle.id).catch(() => []),
      fetchVehicleEstimates(vehicle.id).catch(() => []),
      fetchVehicleInspections(vehicle.id).catch(() => []),
    ])
      .then(([jobsData, estimatesData, inspectionsData]) => {
        setJobs(jobsData);
        setEstimates(estimatesData);
        setInspections(Array.isArray(inspectionsData) ? inspectionsData : inspectionsData?.results || []);
      })
      .finally(() => setLoading(false));
  }, [vehicle]);

  if (!vehicle) return null;

  // What the service record prints: completed jobs and inspections whose
  // local calendar day falls inside the chosen range.
  const localDay = (d) => (d ? new Date(d).toLocaleDateString("en-CA") : "");
  const inRange = (day) => !!day && (!recordFrom || day >= recordFrom) && (!recordTo || day <= recordTo);
  const recordJobs = jobs.filter((j) => j.status !== "CANCELLED" && inRange(localDay(j.created_at)));
  const recordInspections = inspections.filter((i) => inRange(i.date || localDay(i.created_at)));
  const rangeInvalid = Boolean(recordFrom && recordTo && recordFrom > recordTo);
  // "KT-8352 Perodua Viva Elite - Service Record 2026-01-01 to 2026-12-29"
  const printRecord = () =>
    printWithTitle(
      documentFileName(
        [vehicle.vehicle_number, vehicle.make, vehicle.model].filter(Boolean).join(" "),
        "Service Record",
        recordFrom || recordTo ? `${recordFrom || "start"} to ${recordTo || shopToday()}` : ""
      )
    );

  const formatDate = (d) =>
    new Date(d).toLocaleString("en-LK", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const formatDay = (d) =>
    d ? new Date(d).toLocaleDateString("en-LK", { year: "numeric", month: "short", day: "numeric" }) : "—";

  const TabButton = ({ id, label, count }) => (
    <button
      onClick={() => setTab(id)}
      className={`px-4 py-2.5 text-sm font-bold border-b-2 transition-colors ${
        tab === id
          ? "border-gray-900 text-gray-900"
          : "border-transparent text-gray-400 hover:text-gray-600"
      }`}
    >
      {label} <span className="text-xs font-semibold">({count})</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-900 text-white shrink-0">
          <h2 className="font-bold text-lg flex items-center gap-2"><History size={18} /> {vehicle.vehicle_number} — History</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/20 transition-colors"><X size={18} /></button>
        </div>

        <div className="flex gap-1 px-6 border-b border-gray-100 shrink-0">
          <TabButton id="jobs" label="Jobs" count={jobs.length} />
          <TabButton id="estimates" label="Estimates" count={estimates.length} />
        </div>

        {/* Service record for the customer: pick a range (or leave blank for
            everything) and print / save as PDF. */}
        <div className="px-6 py-3 border-b border-gray-100 bg-gray-50 flex flex-wrap items-end gap-2 shrink-0">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
            From
            <input
              type="date"
              value={recordFrom}
              onChange={(e) => setRecordFrom(e.target.value)}
              className="block mt-0.5 px-2 py-1.5 text-sm font-normal normal-case tracking-normal text-gray-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
            />
          </label>
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
            To
            <input
              type="date"
              value={recordTo}
              onChange={(e) => setRecordTo(e.target.value)}
              className="block mt-0.5 px-2 py-1.5 text-sm font-normal normal-case tracking-normal text-gray-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
            />
          </label>
          {(recordFrom || recordTo) && (
            <button
              onClick={() => {
                setRecordFrom("");
                setRecordTo("");
              }}
              className="text-xs font-semibold text-gray-500 hover:text-gray-800 px-1 py-2"
            >
              Clear
            </button>
          )}
          <div className="ml-auto flex items-center gap-3">
            <span className={`text-[11px] ${rangeInvalid ? "text-red-600 font-semibold" : "text-gray-500"}`}>
              {rangeInvalid
                ? "From is after To"
                : `${recordJobs.length} job${recordJobs.length === 1 ? "" : "s"} · ${recordInspections.length} inspection${recordInspections.length === 1 ? "" : "s"}`}
            </span>
            <button
              onClick={printRecord}
              disabled={loading || rangeInvalid || recordJobs.length + recordInspections.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
            >
              <Printer size={14} /> Service Record
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 bg-gray-100 rounded-xl animate-pulse" />)}
            </div>
          ) : tab === "estimates" ? (
            estimates.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <ClipboardList size={28} className="mx-auto mb-3 opacity-40" />
                <p className="font-semibold text-gray-500">No estimates yet</p>
                <p className="text-sm mt-1">Estimates saved for this vehicle will show up here.</p>
              </div>
            ) : (
              estimates.map((estimate) => (
                <button
                  key={estimate.id}
                  onClick={() => {
                    onClose();
                    navigate(`/estimates/${estimate.id}`);
                  }}
                  className="w-full text-left border border-gray-200 rounded-xl px-4 py-3 hover:border-gray-900 hover:bg-gray-50 transition-colors flex items-center gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-gray-700">{formatDay(estimate.date)}</span>
                      <span className="text-[10px] font-bold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                        {estimate.estimate_number}
                      </span>
                      {estimate.is_supplementary && (
                        <span className="text-[10px] font-bold bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full">
                          Supplementary
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600 mt-1 flex items-center gap-1.5 min-w-0">
                      <Building2 size={11} className="text-gray-400 shrink-0" />
                      <TruncatedChip text={estimate.insurance_company} className="min-w-0" />
                    </p>
                  </div>
                  <span className="text-sm font-bold text-gray-900 shrink-0">
                    {formatLKR(estimate.total_amount)}
                  </span>
                  <ChevronRight size={16} className="text-gray-300 shrink-0" />
                </button>
              ))
            )
          ) : jobs.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <Wrench size={28} className="mx-auto mb-3 opacity-40" />
              <p className="font-semibold text-gray-500">No repair history yet</p>
              <p className="text-sm mt-1">Jobs completed for this vehicle in POS will show up here.</p>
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

      {/* The printout lives outside #root (the page itself is print:hidden),
          so only the record reaches the paper. */}
      {!loading &&
        !rangeInvalid &&
        createPortal(
          <div className="hidden print:block">
            <VehicleServiceRecordDocument
              vehicle={vehicle}
              jobs={recordJobs}
              inspections={recordInspections}
              from={recordFrom}
              to={recordTo}
            />
          </div>,
          document.body
        )}
    </div>
  );
};

const VehicleCard = ({ vehicle, onEdit, onDelete, onLink, onHistory, highlight }) => {
  const s = statsOf(vehicle);
  const owed = amount(s.owed);
  const owner = vehicle.customer_details;
  const title = [vehicle.make, vehicle.model].filter(Boolean).join(" ");
  const quiet = s.visits > 0 && daysAgo(s.last_visit) > 180;

  return (
    <div className={`bg-white rounded-2xl border shadow-sm hover:shadow-lg transition-shadow overflow-hidden flex flex-col ${owed > 0 ? "border-red-200" : "border-gray-100"}`}>
      {/* Identity */}
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Plate number={vehicle.vehicle_number} highlight={highlight} large />
            <h3 className="mt-2 text-base font-bold text-gray-900 flex items-baseline min-w-0">
              {title ? <TruncatedChip text={title} className="min-w-0" /> : <span className="text-gray-400 font-medium">Make / model not set</span>}
              {vehicle.year && <span className="ml-1.5 font-semibold text-gray-500 shrink-0">{vehicle.year}</span>}
            </h3>
            <p className="text-[11px] text-gray-400">
              {s.first_visit ? `First job ${shortDate(s.first_visit)}` : `Added ${shortDate(vehicle.created_at)}`}
              {quiet && <span className="ml-1.5 text-amber-600 font-semibold">· Not seen for {agoText(s.last_visit).replace(" ago", "")}</span>}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => onHistory(vehicle)} title="Service history" className="p-1.5 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded-full transition-colors">
              <History size={15} />
            </button>
            <button onClick={() => onEdit(vehicle)} title="Edit vehicle" className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-full transition-colors">
              <Pencil size={14} />
            </button>
            <button onClick={() => onDelete(vehicle)} title="Delete vehicle" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors">
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-3">
          {vehicle.fuel_type && (
            <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md ${FUEL_TONE[vehicle.fuel_type] || "bg-gray-100 text-gray-700"}`}>
              <Fuel size={11} /> {vehicle.fuel_type}
            </span>
          )}
          {vehicle.color && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700">
              <Palette size={11} className="text-gray-400" /> {vehicle.color}
            </span>
          )}
          {vehicle.current_mileage != null && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700"
              title={vehicle.mileage_updated_at ? `Read ${shortDate(vehicle.mileage_updated_at)}` : undefined}
            >
              <Gauge size={11} className="text-gray-400" /> {Number(vehicle.current_mileage).toLocaleString()} km
              {vehicle.mileage_updated_at && <span className="text-gray-400 font-medium">· {agoText(vehicle.mileage_updated_at)}</span>}
            </span>
          )}
          {vehicle.chassis_number && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-gray-50 text-gray-500" title="Chassis number">
              <Hash size={11} /> {vehicle.chassis_number}
            </span>
          )}
          {!vehicle.fuel_type && !vehicle.color && vehicle.current_mileage == null && !vehicle.chassis_number && (
            <button onClick={() => onEdit(vehicle)} className="text-[11px] text-gray-400 italic hover:text-gray-700">
              No fuel, colour or mileage recorded — add details
            </button>
          )}
        </div>
        {vehicle.notes && (
          <p className="mt-2 text-[11px] text-gray-500 italic flex items-start gap-1.5" title={vehicle.notes}>
            <StickyNote size={11} className="shrink-0 mt-0.5 text-gray-400" /> <TruncatedChip text={vehicle.notes} className="min-w-0" />
          </p>
        )}
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-4 divide-x divide-gray-100 border-y border-gray-100 bg-gray-50/60">
        <StatCell label="Jobs" value={s.visits} />
        <StatCell label="Spent" value={formatLKR(amount(s.spent))} sub={s.visits ? `avg ${formatLKR(amount(s.spent) / s.visits)}` : null} />
        <StatCell label="Last job" value={agoText(s.last_visit)} sub={s.last_visit ? shortDate(s.last_visit) : null} />
        <StatCell
          label={owed > 0 ? "Owes" : "Driven"}
          value={owed > 0 ? formatLKR(owed) : s.km_per_month ? `${Number(s.km_per_month).toLocaleString()} km` : "—"}
          sub={owed > 0 ? "on its jobs" : s.km_per_month ? "a month" : "needs 2 readings"}
          tone={owed > 0 ? "text-red-700" : "text-gray-900"}
        />
      </div>

      {/* Owner */}
      <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 mt-auto">
        <div className="min-w-0 flex items-center gap-2.5">
          {owner ? (
            <>
              <AvatarBadge name={owner.name} size="w-9 h-9" />
              <div className="min-w-0">
                <TruncatedChip text={customerDisplayName(owner)} className="block text-sm font-bold text-gray-900" />
                <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                  {owner.phone && (
                    <a href={`tel:${owner.phone}`} className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800">
                      <Phone size={10} /> {owner.phone}
                    </a>
                  )}
                  {owner.email && (
                    <span className="flex items-center gap-1 text-[11px] text-gray-500 min-w-0">
                      <Mail size={10} className="shrink-0" /> <TruncatedChip text={owner.email} />
                    </span>
                  )}
                  {owner.address && (
                    <span className="flex items-center gap-1 text-[11px] text-gray-500 min-w-0">
                      <MapPin size={10} className="shrink-0" /> <TruncatedChip text={owner.address} />
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div>
              <p className="text-sm font-semibold text-gray-400 flex items-center gap-1.5"><Link2Off size={13} /> No owner linked</p>
              <p className="text-[11px] text-gray-400">Optional</p>
            </div>
          )}
        </div>
        <button
          onClick={() => onLink(vehicle)}
          className="flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white text-xs font-bold px-3.5 py-2 rounded-full transition-colors shrink-0"
        >
          {owner ? <><UserCheck size={13} /> Change</> : <><UserPlus size={13} /> Link</>}
        </button>
      </div>
    </div>
  );
};

const SORTS = [
  { id: "recent", label: "Last job", fn: (a, b) => new Date(statsOf(b).last_visit || 0) - new Date(statsOf(a).last_visit || 0) },
  { id: "spent", label: "Most spent", fn: (a, b) => amount(statsOf(b).spent) - amount(statsOf(a).spent) },
  { id: "visits", label: "Most jobs", fn: (a, b) => statsOf(b).visits - statsOf(a).visits },
  { id: "mileage", label: "Highest mileage", fn: (a, b) => (b.current_mileage || 0) - (a.current_mileage || 0) },
  { id: "added", label: "Newest added", fn: (a, b) => new Date(b.created_at) - new Date(a.created_at) },
  { id: "plate", label: "Plate A–Z", fn: (a, b) => (a.vehicle_number || "").localeCompare(b.vehicle_number || "") },
];
const FILTERS = [
  { id: "all", label: "All", test: () => true },
  { id: "unlinked", label: "No owner", test: (v) => !v.customer_details },
  { id: "owes", label: "Owes money", test: (v) => amount(statsOf(v).owed) > 0 },
  { id: "never", label: "No jobs yet", test: (v) => statsOf(v).visits === 0 },
  { id: "inactive", label: "Not seen 6+ months", test: (v) => statsOf(v).visits > 0 && daysAgo(statsOf(v).last_visit) > 180 },
  { id: "incomplete", label: "Missing details", test: (v) => !v.make || !v.model || !v.fuel_type },
];

// Counted breakdown (make, fuel) with a bar per row.
const Breakdown = ({ title, rows, total, onPick, picked }) => (
  <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
    <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">{title}</p>
    {rows.length === 0 ? (
      <p className="text-xs text-gray-400">Nothing recorded yet.</p>
    ) : (
      <div className="space-y-1.5">
        {rows.map(([label, count]) => (
          <button
            key={label}
            type="button"
            onClick={() => onPick(picked === label ? "" : label)}
            className={`w-full text-left grid grid-cols-[minmax(0,7rem)_1fr_2rem] items-center gap-2 text-xs rounded-md px-1 py-0.5 ${picked === label ? "bg-gray-900 text-white" : "hover:bg-gray-50"}`}
            title={`Show only ${label}`}
          >
            <TruncatedChip text={label} className="font-semibold" />
            <span className={`h-2 rounded-full overflow-hidden ${picked === label ? "bg-white/20" : "bg-gray-100"}`}>
              <span className={`block h-full rounded-full ${picked === label ? "bg-white" : "bg-red-500"}`} style={{ width: `${(count / total) * 100}%` }} />
            </span>
            <span className={`text-right font-bold ${picked === label ? "" : "text-gray-600"}`}>{count}</span>
          </button>
        ))}
      </div>
    )}
  </div>
);

const countBy = (items, keyOf, limit = 6) => {
  const map = new Map();
  items.forEach((x) => {
    const k = keyOf(x);
    if (k) map.set(k, (map.get(k) || 0) + 1);
  });
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
};

const VehicleRegistryPage = () => {
  const location = useLocation();
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(location.state?.search || "");
  const [sortId, setSortId] = useState("recent");
  const [filterId, setFilterId] = useState("all");
  const [makeFilter, setMakeFilter] = useState("");
  const [fuelFilter, setFuelFilter] = useState("");
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });
  const [showAddModal, setShowAddModal] = useState(false);
  const [editVehicle, setEditVehicle] = useState(null);
  const [linkVehicle, setLinkVehicle] = useState(null);
  const [historyVehicle, setHistoryVehicle] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchCustomerVehicles(searchTerm);
      setVehicles(data);
    } catch {
      setAlertInfo({ type: "error", message: "Failed to load vehicles." });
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
      await deleteCustomerVehicle(deleteTarget.id);
      setAlertInfo({ type: "success", message: `${deleteTarget.vehicle_number} deleted.` });
      load();
    } catch {
      setAlertInfo({ type: "error", message: "Failed to delete vehicle." });
    }
    setDeleteTarget(null);
  };

  const summary = useMemo(() => {
    const linked = vehicles.filter((v) => v.customer_details).length;
    const recent = vehicles.filter((v) => {
      const d = daysAgo(statsOf(v).last_visit);
      return d !== null && d <= 30;
    }).length;
    const spent = vehicles.reduce((a, v) => a + amount(statsOf(v).spent), 0);
    const jobs = vehicles.reduce((a, v) => a + statsOf(v).visits, 0);
    const owing = vehicles.filter((v) => amount(statsOf(v).owed) > 0);
    const owed = owing.reduce((a, v) => a + amount(statsOf(v).owed), 0);
    const kms = vehicles.map((v) => statsOf(v).km_per_month).filter(Boolean);
    const avgKm = kms.length ? Math.round(kms.reduce((a, k) => a + k, 0) / kms.length) : null;
    return { linked, recent, spent, jobs, owing: owing.length, owed, avgKm, kmCount: kms.length };
  }, [vehicles]);

  const makes = useMemo(() => countBy(vehicles, (v) => (v.make || "").trim()), [vehicles]);
  const fuels = useMemo(() => countBy(vehicles, (v) => v.fuel_type), [vehicles]);

  const sort = SORTS.find((x) => x.id === sortId) || SORTS[0];
  const filter = FILTERS.find((x) => x.id === filterId) || FILTERS[0];
  const visible = useMemo(
    () =>
      vehicles
        .filter(filter.test)
        .filter((v) => !makeFilter || (v.make || "").trim() === makeFilter)
        .filter((v) => !fuelFilter || v.fuel_type === fuelFilter)
        .sort(sort.fn),
    [vehicles, filter, sort, makeFilter, fuelFilter]
  );
  const term = searchTerm.trim().toLowerCase();

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6 print:hidden">
      {alertInfo.message && <AlertComponent type={alertInfo.type} message={alertInfo.message} onClose={() => setAlertInfo({ type: "", message: "" })} />}
      {showAddModal && <VehicleModal onClose={() => setShowAddModal(false)} onSaved={load} />}
      {editVehicle && <VehicleModal vehicle={editVehicle} onClose={() => setEditVehicle(null)} onSaved={load} />}
      {linkVehicle && <LinkCustomerModal vehicle={linkVehicle} onClose={() => setLinkVehicle(null)} onSaved={load} />}
      {historyVehicle && <VehicleHistoryModal vehicle={historyVehicle} onClose={() => setHistoryVehicle(null)} />}
      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Delete Vehicle?"
        message={`This will permanently delete ${deleteTarget?.vehicle_number} from the registry. This cannot be undone.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <div className="p-2 bg-red-50 rounded-xl"><Car size={22} className="text-red-600" /></div>
            Vehicles
          </h1>
          <p className="text-sm text-gray-500 mt-1 ml-1">Registered vehicles, their jobs, mileage and owners</p>
        </div>
        <button onClick={() => setShowAddModal(true)} className="flex items-center gap-2 bg-gray-900 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-800 active:scale-95 transition-all shadow-md">
          <Plus size={16} /> Add Vehicle
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
        <SummaryTile
          icon={Car}
          label="Vehicles"
          value={vehicles.length}
          sub={`${summary.linked} with an owner · ${vehicles.length - summary.linked} without`}
          tone="bg-red-50 text-red-600"
        />
        <SummaryTile icon={Wrench} label="In last 30 days" value={summary.recent} sub="vehicles with a job" tone="bg-blue-50 text-blue-600" />
        <SummaryTile
          icon={Wallet}
          label="Total spent"
          value={formatLKR(summary.spent)}
          sub={summary.jobs ? `${summary.jobs} jobs · avg ${formatLKR(summary.spent / summary.jobs)}` : "No jobs yet"}
          tone="bg-emerald-50 text-emerald-600"
        />
        <SummaryTile
          icon={AlertCircle}
          label="Owed on jobs"
          value={formatLKR(summary.owed)}
          sub={summary.owing ? `${summary.owing} vehicle${summary.owing === 1 ? "" : "s"} · tap to show` : "Nothing outstanding"}
          tone="bg-amber-50 text-amber-600"
          onClick={summary.owing ? () => setFilterId(filterId === "owes" ? "all" : "owes") : undefined}
          active={filterId === "owes"}
        />
        <SummaryTile
          icon={Gauge}
          label="Avg driven"
          value={summary.avgKm ? `${summary.avgKm.toLocaleString()} km` : "—"}
          sub={summary.avgKm ? `a month · from ${summary.kmCount} vehicle${summary.kmCount === 1 ? "" : "s"}` : "Record mileage at jobs"}
          tone="bg-purple-50 text-purple-600"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
        <Breakdown title="Top makes" rows={makes} total={vehicles.length || 1} onPick={setMakeFilter} picked={makeFilter} />
        <Breakdown title="Fuel type" rows={fuels} total={vehicles.length || 1} onPick={setFuelFilter} picked={fuelFilter} />
      </div>

      <div className="flex flex-col md:flex-row gap-3 mb-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search by plate, make, model, or customer..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm"
          />
        </div>
        <label className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 shadow-sm text-sm">
          <ArrowUpDown size={15} className="text-gray-400" />
          <span className="text-gray-500 whitespace-nowrap">Sort</span>
          <select value={sortId} onChange={(e) => setSortId(e.target.value)} className="py-2.5 bg-transparent font-semibold text-gray-800 outline-none">
            {SORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <FilterChips filters={FILTERS} items={vehicles} value={filterId} onChange={setFilterId} />
        {(makeFilter || fuelFilter) && (
          <button
            onClick={() => { setMakeFilter(""); setFuelFilter(""); }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
          >
            {[makeFilter, fuelFilter].filter(Boolean).join(" · ")} <X size={12} />
          </button>
        )}
      </div>

      {loading && vehicles.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="bg-white rounded-2xl border border-gray-200 p-5 animate-pulse h-64" />)}</div>
      ) : visible.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4"><Car size={32} className="opacity-40" /></div>
          <p className="text-lg font-semibold text-gray-500">No vehicles found</p>
          <p className="text-sm mt-1">{vehicles.length ? "Nothing matches these filters." : "Add your first vehicle using the button above"}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {visible.map((v) => (
            <VehicleCard
              key={v.id}
              vehicle={v}
              onEdit={setEditVehicle}
              onDelete={setDeleteTarget}
              onLink={setLinkVehicle}
              onHistory={setHistoryVehicle}
              highlight={!!term && v.vehicle_number?.toLowerCase().includes(term)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default VehicleRegistryPage;
