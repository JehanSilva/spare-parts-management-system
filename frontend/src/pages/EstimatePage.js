import React, { useState, useRef, useEffect, useCallback } from "react";
import { documentFileName, printWithTitle } from "../components/billingVehicle";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import EstimateDocument, {
  ESTIMATE_SECTIONS,
  rowTotal,
  sectionTotal,
  estimateTotal,
  isPendingQuotation,
  hasPendingQuotation,
  toEstimatePayload,
  fromEstimateRecord,
} from "../components/EstimateDocument";
import AlertComponent from "../components/AlertComponent";
import { invoiceBankRows } from "../components/bankDetails";
import { useSettings } from "../context/SettingsContext";
import LeavePrompt from "../components/LeavePrompt";
import ConfirmModal from "../components/ConfirmModal";
import { caseOnChange, sentenceCase, titleCaseName } from "../components/titleCase";
import useUnsavedChangesPrompt from "../hooks/useUnsavedChangesPrompt";
import { fetchEstimate, createEstimate, updateEstimate, lookupVehicle } from "../services/api";
import { customerDisplayName } from "../components/customerName";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Printer,
  FileText,
  Car,
  Building2,
  Eye,
  EyeOff,
  ClipboardList,
  Save,
  Loader2,
  Clock,
  Link2,
  UserCheck,
  PlusCircle,
  StickyNote,
  Landmark,
  User,
  GripVertical,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { shopToday } from "../services/clock";

const formatAmount = (amount) =>
  new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    amount || 0
  );

// JSON with sorted keys, so two estimates holding the same values compare equal
// however their objects were put together (the API returns JSON keys reordered).
const stableShape = (value) => {
  if (Array.isArray(value)) return value.map(stableShape);
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => ({ ...acc, [key]: stableShape(value[key]) }), {});
  }
  return value;
};
const fingerprint = (estimate) => JSON.stringify(stableShape(estimate));

const emptyRow = () => ({ description: "", hours: "", rate: "", quotationPending: false });

const blankSections = () =>
  ESTIMATE_SECTIONS.reduce((acc, s) => ({ ...acc, [s.key]: [emptyRow()] }), {});

// --- One editable task group (Removing & Refitting, Repair, Paint, ...) ---
const SectionEditor = ({ section, rows, onChange }) => {
  // Replacing items are counted per unit; the labour sections are timed.
  const isQty = section.unitLabel === "Qty";

  const updateRow = (index, field, value) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, [field]: value } : r)));

  // Marking a line pending drops whatever rate was typed: the line is quoted at
  // nothing until the supplier comes back, and a stale figure sitting behind a
  // disabled field would reappear if the flag were cleared again.
  const togglePending = (index, pending) =>
    onChange(
      rows.map((r, i) =>
        i === index ? { ...r, quotationPending: pending, rate: pending ? "" : r.rate } : r
      )
    );

  // Reordering: arrows move a row one place; the grip drags it anywhere in
  // its section. The printed estimate lists rows in this order.
  const [dragFrom, setDragFrom] = useState(null);
  const [dragOver, setDragOver] = useState(null);
  const moveRow = (from, to) => {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next);
  };
  const endDrag = () => {
    setDragFrom(null);
    setDragOver(null);
  };

  const addRow = () => onChange([...rows, emptyRow()]);
  const removeRow = (index) =>
    onChange(rows.length === 1 ? [emptyRow()] : rows.filter((_, i) => i !== index));

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden mb-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 sm:px-5 py-3 bg-gray-50 border-b border-gray-100">
        <h3 className="font-bold text-gray-800 uppercase tracking-wide text-sm whitespace-nowrap">{section.title}</h3>
        <div className="flex items-center gap-2 ml-auto">
          {rows.some(isPendingQuotation) && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold uppercase tracking-wide">
              <Clock size={10} /> Quotation pending
            </span>
          )}
          <span className="text-sm font-bold text-gray-700 whitespace-nowrap">
            LKR {formatAmount(sectionTotal(rows))}
          </span>
        </div>
      </div>

      <div className="p-4">
        {/* Column captions — mirrored by the printed document */}
        <div className="hidden lg:flex gap-2 pb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
          {rows.length > 1 && <span className="w-6 -mr-1" />}
          <span className="flex-1">{isQty ? "Item" : "Task"} Description</span>
          <span className="w-20 text-right">{section.unitLabel}</span>
          <span className="w-28 text-right">Rate</span>
          <span className="w-28 text-right">Total</span>
          <span className="w-8" />
        </div>

        {rows.map((row, index) => (
          <div
            key={index}
            data-task-row
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              if (dragOver !== index) setDragOver(index);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) moveRow(dragFrom, index);
              endDrag();
            }}
            className={`flex gap-2 mb-4 lg:mb-2 border-b lg:border-0 border-gray-100 pb-3 lg:pb-0 last:border-0 last:pb-0 rounded-lg transition-colors ${
              dragFrom === index ? "opacity-40" : ""
            } ${dragOver === index && dragFrom !== null && dragFrom !== index ? "bg-red-50 ring-2 ring-red-200" : ""}`}
          >
            {rows.length > 1 && (
              <div className="w-6 -mr-1 hidden lg:flex flex-col items-center shrink-0 text-gray-300">
                <button
                  type="button"
                  onClick={() => moveRow(index, index - 1)}
                  disabled={index === 0}
                  className="p-0.5 hover:text-gray-700 disabled:opacity-0"
                  title="Move up"
                >
                  <ChevronUp size={14} />
                </button>
                <span
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(index);
                    e.dataTransfer.effectAllowed = "move";
                    const rowEl = e.currentTarget.closest("[data-task-row]");
                    if (rowEl) e.dataTransfer.setDragImage(rowEl, 16, 16);
                  }}
                  onDragEnd={endDrag}
                  className="cursor-grab active:cursor-grabbing hover:text-gray-600"
                  title="Drag to reorder"
                >
                  <GripVertical size={14} />
                </span>
                <button
                  type="button"
                  onClick={() => moveRow(index, index + 1)}
                  disabled={index === rows.length - 1}
                  className="p-0.5 hover:text-gray-700 disabled:opacity-0"
                  title="Move down"
                >
                  <ChevronDown size={14} />
                </button>
              </div>
            )}
          <div className="flex-1 min-w-0 flex flex-col lg:flex-row lg:items-start gap-2">
            <div className="flex-1">
              <span className="text-[10px] font-bold uppercase text-gray-400 block lg:hidden mb-1">
                {isQty ? "Item" : "Task"} Description
              </span>
              <input
                value={row.description}
                onChange={caseOnChange(sentenceCase, (v) => updateRow(index, "description", v))}
                placeholder={isQty ? `Item ${index + 1} description` : `Task ${index + 1} description`}
                className="w-full p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
              />
              {/* Parts often can't be priced until the spare-part seller quotes
                  them — the line still belongs on the estimate, just without a
                  figure. */}
              {section.allowPending && (
                <label
                  className={`mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer select-none ${
                    isPendingQuotation(row) ? "text-amber-600" : "text-gray-400 hover:text-gray-600"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isPendingQuotation(row)}
                    onChange={(e) => togglePending(index, e.target.checked)}
                    className="rounded border-gray-300 text-amber-500 focus:ring-amber-400"
                  />
                  <Clock size={12} className="shrink-0" />
                  Quotation pending — price not known yet
                </label>
              )}
            </div>
            {/* Grid while stacked on small screens; from lg it switches to a
                flex row whose widths match the caption row above it exactly —
                a grid here would space the fields evenly and slide every
                caption off its own field. */}
            <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end w-full lg:flex lg:w-auto">
              {/* Phones: the reorder arrows live in this row; from lg they're
                  in the column on the left with the drag grip. */}
              <div className="lg:w-20">
                <span className="text-[10px] font-bold uppercase text-gray-400 block lg:hidden mb-1 truncate">
                  {section.unitLabel}
                </span>
                <input
                  value={row.hours}
                  onChange={(e) => updateRow(index, "hours", e.target.value)}
                  inputMode="decimal"
                  placeholder={isQty ? "1" : "—"}
                  title={
                    isQty
                      ? "Quantity — the line total is rate × qty"
                      : "Hours — the line total is rate × hours. Leave blank to quote a flat amount"
                  }
                  className="w-full p-2 border border-gray-300 rounded-lg text-sm text-right focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>
              <div className="lg:w-28">
                <span className="text-[10px] font-bold uppercase text-gray-400 block lg:hidden mb-1">
                  Rate
                </span>
                <input
                  value={isPendingQuotation(row) ? "" : row.rate}
                  onChange={(e) => updateRow(index, "rate", e.target.value)}
                  disabled={isPendingQuotation(row)}
                  inputMode="decimal"
                  placeholder={isPendingQuotation(row) ? "Pending" : "0.00"}
                  title={
                    isPendingQuotation(row)
                      ? "Waiting on the supplier's quotation — untick to price this item"
                      : undefined
                  }
                  className="w-full p-2 border border-gray-300 rounded-lg text-sm text-right focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none disabled:bg-amber-50 disabled:border-amber-200 disabled:placeholder-amber-500 disabled:cursor-not-allowed"
                />
              </div>
              {/* Calculated, never typed into — styled as a read-only value
                  rather than another input box so it isn't mistaken for one. */}
              <div className="lg:w-28">
                <span className="text-[10px] font-bold uppercase text-gray-400 block lg:hidden mb-1">
                  Total
                </span>
                <div
                  title={
                    isPendingQuotation(row)
                      ? "Left out of the totals until the supplier quotes this item"
                      : "Calculated automatically from rate and quantity"
                  }
                  className={`w-full p-2 text-sm text-right font-bold rounded-lg border border-dashed truncate ${
                    isPendingQuotation(row)
                      ? "text-amber-600 bg-amber-50 border-amber-300"
                      : "text-gray-900 bg-gray-100 border-gray-300"
                  }`}
                >
                  {isPendingQuotation(row) ? "Pending" : formatAmount(rowTotal(row))}
                </div>
              </div>
              <div className="lg:w-8 flex justify-center items-center pb-1">
                {rows.length > 1 && (
                  <div className="flex lg:hidden items-center text-gray-400">
                    <button
                      type="button"
                      onClick={() => moveRow(index, index - 1)}
                      disabled={index === 0}
                      className="p-1.5 hover:text-gray-700 disabled:opacity-25"
                      title="Move up"
                    >
                      <ChevronUp size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveRow(index, index + 1)}
                      disabled={index === rows.length - 1}
                      className="p-1.5 hover:text-gray-700 disabled:opacity-25"
                      title="Move down"
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>
                )}
                <button
                  onClick={() => removeRow(index)}
                  className="p-2 text-gray-400 hover:text-red-600 transition-colors"
                  title={isQty ? "Remove item" : "Remove task"}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          </div>
          </div>
        ))}

        <button
          onClick={addRow}
          className="mt-2 flex items-center gap-1.5 text-sm font-bold text-red-700 hover:text-red-800 transition-colors"
        >
          <Plus size={16} /> Add {isQty ? "item" : "task"}
        </button>
      </div>
    </div>
  );
};

// Tells the user, while they type the plate, whether this estimate will attach
// to a vehicle already on file or register a new one when saved.
const VehicleLookupStatus = ({ lookup }) => {
  if (lookup.status === "idle") return null;

  if (lookup.status === "searching") {
    return (
      <p className="mt-1.5 text-xs text-gray-400 flex items-center gap-1.5">
        <Loader2 size={12} className="animate-spin" /> Checking the vehicle registry...
      </p>
    );
  }

  if (lookup.status === "not_found") {
    return (
      <p className="mt-1.5 text-xs text-amber-600 flex items-center gap-1.5">
        <PlusCircle size={12} className="shrink-0" />
        New vehicle — it'll be added to the registry when you save.
      </p>
    );
  }

  const owner = lookup.vehicle?.customer_details;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="inline-flex items-center gap-1.5 font-semibold text-green-700">
        <Link2 size={12} className="shrink-0" /> Linked to a registered vehicle
      </span>
      {owner && (
        <span className="inline-flex items-center gap-1.5 text-gray-500">
          <UserCheck size={12} className="shrink-0 text-gray-400" /> {customerDisplayName(owner)}
        </span>
      )}
    </div>
  );
};

const EstimatePage = () => {
  const { invoiceAccounts } = useSettings();
  const bankAccounts = invoiceBankRows(invoiceAccounts);
  // Present on /estimates/:id (editing a saved estimate), absent on
  // /estimates/new (building a fresh one).
  const { id } = useParams();
  const navigate = useNavigate();
  // /estimates/new?supplementary=<id>: a supplementary estimate under that one.
  const [searchParams] = useSearchParams();
  const supplementaryOf = id ? null : searchParams.get("supplementary");

  const today = shopToday();
  const blankEstimate = useCallback(
    () => ({
      date: today,
      insuranceCompany: "",
      addressedTo: "INSURANCE",
      clientName: "",
      clientAddress: "",
      vehicleNumber: "",
      makeModel: "",
      mileage: "",
      firstRegisteredDate: "",
      registrationNumber: "",
      chassisNumber: "",
      validityDays: 30,
      ownerName: "",
      ownerPhone: "",
      ownerAddress: "",
      notes: "",
      showBankDetails: false,
      sections: blankSections(),
    }),
    [today]
  );

  const [estimate, setEstimate] = useState(blankEstimate);
  // The id of the record this form is bound to. Set once a new estimate has
  // been saved, so a second Save updates it instead of creating a duplicate.
  const [savedId, setSavedId] = useState(id || null);
  const [estimateNumber, setEstimateNumber] = useState("");
  // Supplementary estimates already written under this (main) estimate.
  const [supplementaries, setSupplementaries] = useState([]);
  const [loading, setLoading] = useState(Boolean(id || supplementaryOf));
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  // The preview sheet (794px A4) shrinks to fit its box — 0.62 on a desktop,
  // smaller on a phone so the whole page width stays visible.
  const previewBoxRef = useRef(null);
  const [previewZoom, setPreviewZoom] = useState(0.62);
  useEffect(() => {
    const box = previewBoxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const fit = () => {
      const style = getComputedStyle(box);
      const inner = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setPreviewZoom(Math.min(0.62, Math.max(0.2, inner / 794)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [showPreview, loading]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });
  const documentRef = useRef(null);
  // Which record the form currently holds (null = a blank, unsaved one).
  const loadedIdRef = useRef(null);

  // Unsaved-changes tracking: the form is dirty when it no longer matches what
  // was last loaded or saved. Read through refs so the navigation blocker sees
  // the current state at the moment someone tries to leave.
  const estimateRef = useRef(estimate);
  estimateRef.current = estimate;
  const savedFingerprintRef = useRef(null);
  if (savedFingerprintRef.current === null) savedFingerprintRef.current = fingerprint(estimate);
  const isDirty = useCallback(
    () => fingerprint(estimateRef.current) !== savedFingerprintRef.current,
    []
  );
  const leaveBlocker = useUnsavedChangesPrompt(isDirty);

  // Registry lookup for the plate being typed, mirroring POSPage.
  const [vehicleLookup, setVehicleLookup] = useState({ status: "idle", vehicle: null });
  const lookupRequestRef = useRef(0);
  // The plate the user typed, and whose registry make/model we may therefore
  // pull in. Loading a saved estimate leaves this null, so a stored Make &
  // Model is never overwritten behind the user's back.
  const autoFillPlateRef = useRef(null);

  useEffect(() => {
    const current = id || null;
    // A new supplementary: start from the main estimate's claim details, but
    // none of its lines — those are already on the original sheet.
    if (!current && supplementaryOf) {
      if (!loadedIdRef.current && estimateRef.current.parentId === supplementaryOf) {
        setLoading(false);
        return;
      }
      let cancelled = false;
      setLoading(true);
      fetchEstimate(supplementaryOf)
        .then((parent) => {
          if (cancelled) return;
          if (parent.parent) {
            setAlertInfo({ type: "error", message: "A supplementary estimate can only be added to a main estimate." });
            navigate(`/estimates/${parent.id}`, { replace: true });
            return;
          }
          const fresh = {
            ...fromEstimateRecord(parent),
            date: today,
            notes: "",
            sections: blankSections(),
            parentId: parent.id,
            parentNumber: parent.estimate_number || "",
            parentDate: parent.date || "",
            isSupplementary: true,
          };
          loadedIdRef.current = null;
          savedFingerprintRef.current = fingerprint(fresh);
          setEstimate(fresh);
          setSavedId(null);
          setEstimateNumber("");
          setSupplementaries([]);
        })
        .catch(() => {
          if (!cancelled) navigate("/estimates", { replace: true });
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    // On /estimates/new, a form still holding a supplementary's details
    // (arrived from /estimates/new?supplementary=…) has to be reset too.
    if (current === loadedIdRef.current && (current || !estimateRef.current.parentId)) {
      // The form already holds this record — this fires after saving a new
      // estimate redirects to its own URL. Refetching would swap the form out
      // for a loading skeleton, which would also blank the print copy.
      setLoading(false);
      return;
    }
    if (!current) {
      // Navigating from an existing estimate back to /estimates/new.
      loadedIdRef.current = null;
      const blank = blankEstimate();
      savedFingerprintRef.current = fingerprint(blank);
      setEstimate(blank);
      setSavedId(null);
      setEstimateNumber("");
      setSupplementaries([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchEstimate(current)
      .then((record) => {
        if (cancelled) return;
        loadedIdRef.current = record.id;
        const loaded = fromEstimateRecord(record);
        savedFingerprintRef.current = fingerprint(loaded);
        setEstimate(loaded);
        setEstimateNumber(record.estimate_number || "");
        setSupplementaries(record.supplementaries || []);
        setSavedId(record.id);
      })
      .catch(() => {
        if (!cancelled) navigate("/estimates", { replace: true });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, supplementaryOf, navigate, blankEstimate, today]);

  const setField = (field, value) => setEstimate((prev) => ({ ...prev, [field]: value }));
  // Switching to a customer addressee starts from the vehicle owner's details,
  // without overwriting anything already typed.
  const setAddressedTo = (mode) =>
    setEstimate((prev) => ({
      ...prev,
      addressedTo: mode,
      ...(mode === "CUSTOMER"
        ? {
            clientName: prev.clientName.trim() ? prev.clientName : prev.ownerName,
            clientAddress: prev.clientAddress.trim() ? prev.clientAddress : prev.ownerAddress,
          }
        : {}),
    }));

  // Look the plate up in the vehicle registry as it's typed, so the form can
  // say whether this estimate will attach to a vehicle already on file and
  // fill in its make & model.
  const vehicleNumber = estimate.vehicleNumber;
  useEffect(() => {
    const plate = vehicleNumber.trim();
    // Invalidate any request already in flight: cancelling the timer below only
    // stops ones that haven't fired, and a slow response for an older plate
    // must not clobber the current state.
    const requestId = ++lookupRequestRef.current;

    if (plate.length < 3) {
      setVehicleLookup({ status: "idle", vehicle: null });
      return;
    }

    setVehicleLookup({ status: "searching", vehicle: null });
    const timer = setTimeout(async () => {
      try {
        const result = await lookupVehicle(plate);
        if (lookupRequestRef.current !== requestId) return; // superseded by a newer edit
        if (!result.found) {
          setVehicleLookup({ status: "not_found", vehicle: null });
          return;
        }
        setVehicleLookup({ status: "found", vehicle: result.vehicle });

        const registryMakeModel = [result.vehicle.make, result.vehicle.model]
          .filter(Boolean)
          .join(" ");
        const owner = result.vehicle.customer_details;
        // Only for a plate the user just typed — see autoFillPlateRef.
        if (autoFillPlateRef.current === plate) {
          setEstimate((prev) => ({
            ...prev,
            ...(registryMakeModel ? { makeModel: registryMakeModel } : {}),
            // The registry fills the blanks only. Anything already typed was
            // typed deliberately for this estimate and is left alone.
            ...(owner?.name && !prev.ownerName.trim()
              ? { ownerName: customerDisplayName(owner) }
              : {}),
            ...(owner?.phone && !prev.ownerPhone.trim() ? { ownerPhone: owner.phone } : {}),
            ...(owner?.address && !prev.ownerAddress.trim()
              ? { ownerAddress: owner.address }
              : {}),
          }));
        }
      } catch {
        if (lookupRequestRef.current === requestId) {
          setVehicleLookup({ status: "idle", vehicle: null });
        }
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [vehicleNumber]);

  const handleVehicleNumberChange = (value) => {
    const plate = value.toUpperCase();
    // The user is choosing this plate, so its registry details are welcome.
    autoFillPlateRef.current = plate.trim();
    setField("vehicleNumber", plate);
  };
  const setSection = (key, rows) =>
    setEstimate((prev) => ({ ...prev, sections: { ...prev.sections, [key]: rows } }));

  // Blank rows are placeholders in the editor — they must not reach the page.
  const printableEstimate = {
    ...estimate,
    sections: ESTIMATE_SECTIONS.reduce((acc, s) => {
      const rows = (estimate.sections[s.key] || []).filter(
        (r) => r.description.trim() || parseFloat(r.rate) > 0 || isPendingQuotation(r)
      );
      return { ...acc, [s.key]: rows };
    }, {}),
  };

  const hasAnyTask = ESTIMATE_SECTIONS.some((s) => printableEstimate.sections[s.key].length > 0);
  const pendingQuotation = hasPendingQuotation(estimate.sections);

  // Every claim detail is optional — an estimate is often written before the
  // plate or insurer is known. It can be saved as soon as it has either a
  // plate (a placeholder for the car, priced later) or a task line.
  const hasPlate = Boolean(estimate.vehicleNumber.trim());
  const validate = () => {
    if (!hasAnyTask && !hasPlate) return "Add a vehicle number or at least one task first.";
    return null;
  };

  /**
   * Persist the estimate, creating it on first save and updating it after.
   * Only the filtered rows are stored — blank placeholder rows are editor
   * scaffolding and must not reach the database. Returns the saved record, or
   * null if validation or the request failed.
   *
   * `rebindUrl: false` keeps a new estimate on /estimates/new instead of moving
   * to its own URL — used when saving on the way out, where the pending
   * navigation is about to take the user elsewhere anyway.
   */
  const handleSave = async ({ rebindUrl = true } = {}) => {
    const error = validate();
    if (error) {
      setAlertInfo({ type: "error", message: error });
      return null;
    }

    // What this save covers. Anything typed while the request is in flight
    // still counts as unsaved afterwards.
    const savedSnapshot = estimate;
    setSaving(true);
    try {
      const payload = toEstimatePayload(printableEstimate);
      const record = savedId
        ? await updateEstimate(savedId, payload)
        : await createEstimate(payload);

      setEstimateNumber(record.estimate_number || "");
      setSupplementaries(record.supplementaries || []);
      // Before the URL change below, so the blocker doesn't hold it back.
      savedFingerprintRef.current = fingerprint(savedSnapshot);
      if (!savedId) {
        setSavedId(record.id);
        // Bind the form to the new record so the next save updates it. The ref
        // is set first so the URL change doesn't trigger a pointless refetch.
        loadedIdRef.current = record.id;
        if (rebindUrl) navigate(`/estimates/${record.id}`, { replace: true });
      }
      setAlertInfo({
        type: "success",
        message: `${record.parent ? "Supplementary estimate" : "Estimate"} ${record.estimate_number || ""} saved.`.replace("  ", " "),
      });
      return record;
    } catch (err) {
      setAlertInfo({
        type: "error",
        message: err.response?.data?.error || "Could not save the estimate. Please try again.",
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Generating always saves first, so nothing printed is ever left unrecorded.
  const handlePrint = async () => {
    // Saving needs only a plate, but a printed estimate with no lines on it
    // would have nothing to price.
    if (!hasAnyTask) {
      setAlertInfo({ type: "error", message: "Add at least one task before generating the estimate." });
      return;
    }
    const record = await handleSave();
    if (!record) return;
    // Plain window.print() + print:/print:hidden classes, matching how the POS
    // and Sales History pages print their documents. The title names the PDF:
    // "KT-8352 Perodua Viva - Estimate EST-0002" (or "Supplementary Estimate").
    const vehicle = [record.vehicle_number, record.make_model].filter(Boolean).join(" ");
    printWithTitle(
      documentFileName(
        vehicle || record.owner_name || record.client_name,
        record.parent ? "Supplementary Estimate" : "Estimate",
        record.estimate_number
      )
    );
  };

  const handleReset = () => {
    // Clearing a saved estimate must not blank the stored record — start a new
    // one instead, which the /estimates/new effect resets the form for.
    if (savedId) {
      navigate("/estimates/new");
      return;
    }
    // Ask first: one stray click would otherwise wipe every typed line.
    setConfirmClear(true);
  };

  // Clear Form keeps the vehicle — the usual reason to clear is starting the
  // job over for the same car, and re-typing its plate and papers is the
  // tedious part. Everything else goes back to a blank estimate.
  const clearForm = () => {
    const cleared = {
      ...blankEstimate(),
      vehicleNumber: estimate.vehicleNumber,
      makeModel: estimate.makeModel,
      mileage: estimate.mileage,
      firstRegisteredDate: estimate.firstRegisteredDate,
      registrationNumber: estimate.registrationNumber,
      chassisNumber: estimate.chassisNumber,
      // Clearing an unsaved supplementary keeps it a supplementary.
      parentId: estimate.parentId,
      parentNumber: estimate.parentNumber,
      parentDate: estimate.parentDate,
      isSupplementary: estimate.isSupplementary,
    };
    // Measured against a blank estimate, not the cleared form: a kept plate is
    // enough to save, so leaving without saving it should still ask.
    savedFingerprintRef.current = fingerprint(blankEstimate());
    setEstimate(cleared);
    setConfirmClear(false);
    setAlertInfo({ type: "success", message: "Estimate cleared. Vehicle details kept." });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-4 md:p-8">
        <div className="max-w-6xl mx-auto w-full space-y-5">
          <div className="h-8 w-64 bg-gray-200 rounded-lg animate-pulse" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-40 bg-gray-100 rounded-2xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-gray-50 print:hidden">
        <div className="p-4 md:p-8 max-w-6xl mx-auto w-full">
          <ConfirmModal
            isOpen={confirmClear}
            title="Clear this estimate?"
            message="All tasks, claim and owner details will be removed. The vehicle number and vehicle details will be kept."
            confirmLabel="Yes, Clear It"
            onConfirm={clearForm}
            onCancel={() => setConfirmClear(false)}
          />

          <LeavePrompt
            open={leaveBlocker.state === "blocked"}
            saving={saving}
            itemLabel="estimate"
            onStay={() => leaveBlocker.reset()}
            onDiscard={() => leaveBlocker.proceed()}
            onSave={async () => {
              const record = await handleSave({ rebindUrl: false });
              if (record) {
                leaveBlocker.proceed();
              } else {
                // Stay on the page so the save error (e.g. no tasks yet) is
                // visible instead of hidden behind this dialog.
                leaveBlocker.reset();
              }
            }}
          />

          {alertInfo.message && (
            <AlertComponent
              type={alertInfo.type}
              message={alertInfo.message}
              onClose={() => setAlertInfo({ type: "", message: "" })}
            />
          )}

          <Link
            to="/estimates"
            className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-red-700 transition-colors mb-6"
          >
            <ArrowLeft size={16} /> Back to Estimates
          </Link>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-red-100 rounded-xl text-red-700">
                <ClipboardList size={26} />
              </div>
              <div>
                <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">
                  {savedId ? "Edit" : "New"} {estimate.isSupplementary ? "Supplementary Estimate" : "Estimate"}
                  {estimateNumber && (
                    <span className="ml-3 align-middle text-sm font-bold text-gray-400 tracking-normal">
                      {estimateNumber}
                    </span>
                  )}
                </h1>
                {estimate.isSupplementary && estimate.parentId && (
                  <p className="mt-1 text-sm font-semibold text-violet-700">
                    Supplementary to{" "}
                    <Link to={`/estimates/${estimate.parentId}`} className="underline hover:text-violet-900">
                      {estimate.parentNumber || "the original estimate"}
                    </Link>
                    {" "}— add only the extra work; the original lines stay on that estimate.
                  </p>
                )}
                <p className="text-gray-500 mt-0.5">
                  Build a repair estimate for an insurance claim or a customer on the NSS Auto Engineers letterhead.
                </p>
              </div>
            </div>

            {/* Two columns on a phone with the primary action spanning both —
                three buttons across one narrow row wrapped every long label
                onto a second line and left the heights uneven. From sm: up it
                is the plain row it has always been. */}
            <div className="grid grid-cols-2 gap-2.5 w-full sm:flex sm:w-auto sm:gap-3">
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="sm:flex-none justify-center whitespace-nowrap px-4 py-2.5 bg-white border border-gray-300 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-50 transition flex items-center gap-2"
              >
                {showPreview ? <EyeOff size={16} /> : <Eye size={16} />}
                <span>{showPreview ? "Hide" : "Show"} preview</span>
              </button>
              <button
                onClick={() => handleSave()}
                disabled={saving}
                className="sm:flex-none justify-center whitespace-nowrap px-4 py-2.5 bg-white border border-gray-300 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-50 transition flex items-center gap-2 disabled:opacity-60"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                <span>Save</span>
              </button>
              <button
                onClick={handlePrint}
                disabled={saving}
                className="col-span-2 sm:col-span-1 sm:flex-none justify-center whitespace-nowrap px-4 sm:px-5 py-2.5 bg-red-700 text-white rounded-xl font-bold text-sm hover:bg-red-800 transition shadow-lg shadow-red-200 flex items-center gap-2 disabled:opacity-60"
              >
                <Printer size={16} /> <span>Generate Estimate</span>
              </button>
            </div>
          </div>

          {/* Supplementary estimates belong to a saved main estimate. */}
          {savedId && !estimate.isSupplementary && (
            <div className="bg-violet-50 border border-violet-200 rounded-2xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-violet-900 text-sm">Supplementary estimates</p>
                {supplementaries.length === 0 ? (
                  <p className="text-xs text-violet-700 mt-0.5">
                    Found more work after sending this estimate? Add it on a supplementary estimate.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2 mt-1.5">
                    {supplementaries.map((sup) => (
                      <Link
                        key={sup.id}
                        to={`/estimates/${sup.id}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-violet-200 text-xs font-bold text-violet-800 hover:border-violet-400"
                      >
                        {sup.estimate_number}
                        <span className="font-semibold text-gray-500">LKR {formatAmount(sup.total_amount)}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              <button
                onClick={() => navigate(`/estimates/new?supplementary=${savedId}`)}
                className="shrink-0 justify-center whitespace-nowrap px-4 py-2.5 bg-violet-700 text-white rounded-xl font-bold text-sm hover:bg-violet-800 transition flex items-center gap-2"
              >
                <Plus size={16} /> Add Supplementary
              </button>
            </div>
          )}

          {/* ── CLAIM DETAILS ─────────────────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-6">
            <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
              <FileText size={18} className="text-red-700" /> Claim Details
            </h2>
            <p className="text-xs text-gray-400 mb-4">
              All optional — anything left blank is simply left off the printed estimate.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Estimate Date
                </label>
                <input
                  type="date"
                  value={estimate.date}
                  onChange={(e) => setField("date", e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 mb-1.5 sm:mb-1">
                  <label className="block text-sm font-semibold text-gray-700">Address to</label>
                  <div className="grid grid-cols-2 sm:inline-flex rounded-lg border border-gray-300 bg-gray-50 p-0.5 text-xs font-bold">
                    {[
                      ["INSURANCE", "Insurance company", Building2],
                      ["CUSTOMER", "Customer", User],
                    ].map(([mode, label, Icon]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setAddressedTo(mode)}
                        className={`flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-md whitespace-nowrap transition ${
                          estimate.addressedTo === mode
                            ? "bg-white text-red-700 shadow-sm"
                            : "text-gray-500 hover:text-gray-700"
                        }`}
                      >
                        <Icon size={12} /> {label}
                      </button>
                    ))}
                  </div>
                </div>
                {estimate.addressedTo === "CUSTOMER" ? (
                  <div className="space-y-2">
                    <input
                      value={estimate.clientName}
                      onChange={caseOnChange(titleCaseName, (v) => setField("clientName", v))}
                      placeholder="Customer name, e.g. Nimal Perera"
                      className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                    />
                    <textarea
                      value={estimate.clientAddress}
                      onChange={caseOnChange(sentenceCase, (v) => setField("clientAddress", v))}
                      rows={2}
                      placeholder="Address (optional)"
                      className="w-full p-2.5 border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                    />
                  </div>
                ) : (
                  <input
                    value={estimate.insuranceCompany}
                    onChange={caseOnChange(titleCaseName, (v) => setField("insuranceCompany", v))}
                    placeholder="e.g. Amana Takaful Insurance"
                    className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                  />
                )}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  <Car size={14} className="inline mr-1 -mt-0.5 text-gray-400" />
                  Vehicle Number
                </label>
                <input
                  value={estimate.vehicleNumber}
                  onChange={(e) => handleVehicleNumberChange(e.target.value)}
                  placeholder="e.g. DEA-0778"
                  className="w-full p-2.5 border border-gray-300 rounded-lg font-mono focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
                <VehicleLookupStatus lookup={vehicleLookup} />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Make &amp; Model</label>
                <input
                  value={estimate.makeModel}
                  onChange={caseOnChange(titleCaseName, (v) => setField("makeModel", v))}
                  placeholder="e.g. TATA Ace"
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
                <p className="mt-1.5 text-xs text-gray-400">
                  Filled in from the vehicle registry — edit it for this estimate if it's wrong.
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Registration Number
                </label>
                <input
                  value={estimate.registrationNumber}
                  onChange={(e) => setField("registrationNumber", e.target.value)}
                  placeholder="As on the registration certificate"
                  className="w-full p-2.5 border border-gray-300 rounded-lg font-mono focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Chassis Number</label>
                <input
                  value={estimate.chassisNumber}
                  onChange={(e) => setField("chassisNumber", e.target.value)}
                  placeholder="e.g. NZE141-6012345"
                  className="w-full p-2.5 border border-gray-300 rounded-lg font-mono focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  First Registered Date
                </label>
                <input
                  type="date"
                  value={estimate.firstRegisteredDate}
                  onChange={(e) => setField("firstRegisteredDate", e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Mileage</label>
                <input
                  value={estimate.mileage}
                  onChange={(e) => setField("mileage", e.target.value)}
                  placeholder="e.g. 85,000 km"
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Valid For (days)
                </label>
                <input
                  value={estimate.validityDays}
                  onChange={(e) => setField("validityDays", e.target.value)}
                  inputMode="numeric"
                  className="w-full md:w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* ── VEHICLE OWNER ─────────────────────────────────────────── */}
          {/* Filled in from the vehicle registry when the plate is on file —
              see the lookup effect, which only ever fills blanks. */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-6">
            <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
              <UserCheck size={18} className="text-red-700" /> Vehicle Owner
            </h2>
            <p className="text-xs text-gray-400 mb-4">
              Optional. Filled in from the vehicle registry when the plate is already on file.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Owner Name</label>
                <input
                  value={estimate.ownerName}
                  onChange={caseOnChange(titleCaseName, (v) => setField("ownerName", v))}
                  placeholder="e.g. Jehan Silva"
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Phone</label>
                <input
                  value={estimate.ownerPhone}
                  onChange={(e) => setField("ownerPhone", e.target.value)}
                  placeholder="e.g. 071 618 8187"
                  className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-gray-700 mb-1">Address</label>
                <textarea
                  value={estimate.ownerAddress}
                  onChange={caseOnChange(sentenceCase, (v) => setField("ownerAddress", v))}
                  rows={2}
                  placeholder="e.g. No. 272, Negombo Road, Ja-ela"
                  className="w-full p-2.5 border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* ── TASK SECTIONS ─────────────────────────────────────────── */}
          {ESTIMATE_SECTIONS.map((section) => (
            <SectionEditor
              key={section.key}
              section={section}
              rows={estimate.sections[section.key]}
              onChange={(rows) => setSection(section.key, rows)}
            />
          ))}

          {/* ── NOTES ─────────────────────────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-6">
            <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
              <StickyNote size={18} className="text-red-700" /> Notes
            </h2>
            <p className="text-xs text-gray-400 mb-4">
              Optional — printed below the total. E.g. a message to the insurer, or a request for a
              50% advance before work starts.
            </p>
            <textarea
              value={estimate.notes}
              onChange={caseOnChange(sentenceCase, (v) => setField("notes", v))}
              rows={4}
              placeholder="e.g. Kindly release 50% of the estimated amount as an advance to commence the repairs."
              className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
            />
            <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer select-none w-fit">
              <input
                type="checkbox"
                checked={estimate.showBankDetails}
                onChange={(e) => setField("showBankDetails", e.target.checked)}
                className="rounded border-gray-300 text-red-600 focus:ring-red-500"
              />
              <Landmark size={14} className="text-gray-400" />
              Add bank account details for payment
            </label>
            {estimate.showBankDetails && (
              <div className="mt-1 ml-6 text-xs text-gray-400 space-y-0.5">
                {bankAccounts.length ? (
                  bankAccounts.map((rows, a) => <p key={a}>{rows.map(([, value]) => value).join(" · ")}</p>)
                ) : (
                  <p className="text-amber-600">No account is set to show. Choose one in Options → Bank Accounts.</p>
                )}
              </div>
            )}
          </div>

          {/* ── TOTAL ─────────────────────────────────────────────────── */}
          {/* Pending items carry no price, so the figure is only the repairs
              quoted so far — say so here and on the printed estimate rather
              than letting it read as the final bill. */}
          <div className="bg-gray-900 text-white rounded-2xl px-5 sm:px-6 py-5 mb-8">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4">
              <span className="font-bold uppercase tracking-wide text-sm sm:text-base text-white/80 sm:text-white">
                {pendingQuotation ? "Estimate Total (priced work)" : "Estimate Total"}
              </span>
              <span className="text-2xl font-black whitespace-nowrap">
                LKR {formatAmount(estimateTotal(estimate.sections))}
              </span>
            </div>
            {pendingQuotation && (
              <p className="mt-3 pt-3 border-t border-white/15 text-xs text-amber-300 flex items-start gap-1.5">
                <Clock size={13} className="shrink-0 mt-0.5" />
                This is the total of the other repairs — the part quotation is still pending, so the
                final amount will rise once the supplier quotes it.
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 mb-10">
            <button
              onClick={() => handleSave()}
              disabled={saving}
              className="w-full sm:w-auto justify-center px-5 py-3 bg-gray-900 text-white rounded-xl font-bold text-sm hover:bg-black transition flex items-center gap-2 disabled:opacity-60"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              <span>{savedId ? "Save Changes" : "Save Estimate"}</span>
            </button>
            <button
              onClick={handlePrint}
              disabled={saving}
              className="w-full sm:w-auto justify-center px-5 py-3 bg-red-700 text-white rounded-xl font-bold text-sm hover:bg-red-800 transition shadow-lg shadow-red-200 flex items-center gap-2 disabled:opacity-60"
            >
              <Printer size={16} /> <span>Generate Estimate</span>
            </button>
            <button
              onClick={handleReset}
              className="w-full sm:w-auto justify-center px-5 py-3 bg-white border border-gray-300 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-50 transition"
            >
              {savedId ? "Start a New Estimate" : "Clear Form"}
            </button>
          </div>

          {/* ── LIVE PREVIEW ──────────────────────────────────────────── */}
          {showPreview && (
            <div className="mb-10">
              <h2 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                <Eye size={18} className="text-red-700" /> Preview
              </h2>
              <div ref={previewBoxRef} className="bg-gray-200 rounded-2xl p-3 sm:p-4 overflow-x-auto">
                {/* The A4 sheet is 794px wide. `zoom` rather than a transform
                    so the shrunken sheet still occupies its real height in the
                    layout — an estimate can run past one page. */}
                <div className="mx-auto shadow-xl bg-white w-fit" style={{ zoom: previewZoom }}>
                  <EstimateDocument estimate={printableEstimate} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print copy — hidden on screen, the only thing window.print() emits. */}
      <div className="hidden print:block">
        <EstimateDocument ref={documentRef} estimate={printableEstimate} />
      </div>
    </>
  );
};

export default EstimatePage;
