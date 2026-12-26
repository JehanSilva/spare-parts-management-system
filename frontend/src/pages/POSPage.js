import React, { useState, useEffect, useRef, useMemo, memo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { createSale, fetchParts, fetchActiveCarts, syncActiveCarts, lookupVehicle, suggestVehicles, createCustomerVehicle, updateCustomerVehicle, fetchRepairSuggestions, createRepairService } from "../services/api";
import { useParts } from "../context/PartsContext";
import { useSettings } from "../context/SettingsContext";
import BillingDocument from "../components/BillingDocument";
import { billingFileName, printWithTitle } from "../components/billingVehicle";
import WhatsAppShareFlow from "../components/WhatsAppShareFlow";
import AlertComponent from "../components/AlertComponent";
import ConfirmModal from "../components/ConfirmModal";
import PartDetailsModal from "../components/PartDetailsModal";
import CopyButton from "../components/CopyButton";
import CustomerLinkPicker from "../components/CustomerLinkPicker";
import { customerDisplayName } from "../components/customerName";
import { caseOnChange, sentenceCase, titleCaseName } from "../components/titleCase";
import { costFromMargin, costFromMarkup, percentOnly, pricesToPercents, profitSummary, sellFromMargin, sellFromMarkup } from "../components/forms/pricing";
import {
  Search,
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  CheckCircle,
  Printer,
  Car,
  Package,
  AlertTriangle,
  ArrowLeft,
  ChevronUp,
  XCircle,
  Tag,
  RefreshCw,
  UserPlus,
  UserCheck,
  BadgeCheck,
  Loader2,
  Wallet,
  Wrench,
  Gauge,
  StickyNote,
  Pencil,
  ArrowUp,
  MessageCircle,
  CalendarDays,
  ArrowUpRight,
  X,
  User,
  Link2,
  ShoppingBag,
} from "lucide-react";
import PaymentMethodPicker, { emptyPayment, paymentError, paymentPayload, pickMethodByKey } from "../components/PaymentMethodPicker";
import { serverNow, shopNowLocal, shopToday } from "../services/clock";

// Plates are compared without spaces or dashes, so "KT8" matches "KT-8352".
const plateKey = (plate) => (plate || "").replace(/[\s-]/g, "").toUpperCase();

// Split a suggested plate into the part matching what was typed and the rest,
// so the typed prefix can be emphasised even when it skipped the dash.
const splitPlate = (plate, typed) => {
  let remaining = plateKey(typed).length;
  let i = 0;
  while (i < plate.length && remaining > 0) {
    if (!/[\s-]/.test(plate[i])) remaining -= 1;
    i += 1;
  }
  return [plate.slice(0, i), plate.slice(i)];
};

// How much a cashier may knock off one unit of this part, from the part's
// min_sell_price floor (set on the part form). Returns null when there's no
// limit to show — labor lines, or a part with the floor left blank.
const maxUnitDiscount = (item, livePart) => {
  if (!item || item.item_type === "LABOR") return null;
  // Cart lines are JSON snapshots persisted in ActiveCart, so they can predate
  // the part's current floor (or predate this feature entirely). When the live
  // catalogue row is to hand it wins outright — including when the floor has
  // since been cleared back to "no limit".
  const raw = livePart ? livePart.min_sell_price : item.min_sell_price;
  if (raw === null || raw === undefined || raw === "") return null;
  const floor = parseFloat(raw);
  if (isNaN(floor)) return null;
  const sell = parseFloat(item.sell_price) || 0;
  return Math.max(0, sell - floor);
};

// A discount is "over the limit" only past a cent, so 200 vs 199.999999 from
// the percent input doesn't light up as a violation.
const isOverDiscountLimit = (discount, limit) =>
  limit !== null && discount > limit + 0.01;

// The catalog price a part line was carted at. Lines carted before list_price
// existed fall back to their sell_price (they can't have been raised).
const cartLineListPrice = (item) =>
  parseFloat(item.list_price ?? item.sell_price) || 0;

// Click-to-edit unit price for a part line. Raise-only: the price can go up
// for this one sale, but never below the catalog price — lowering is what the
// discount box is for, so the min-price rules stay in one place.
const UnitPriceEditor = ({ item, onCommit, onReject }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const listPrice = cartLineListPrice(item);
  const unitPrice = parseFloat(item.sell_price) || 0;
  const raised = unitPrice > listPrice + 0.001;

  const start = () => {
    setDraft(String(unitPrice));
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const value = parseFloat(draft);
    if (draft.trim() === "" || isNaN(value) || value === unitPrice) return;
    if (value < listPrice) {
      onReject(
        `Price can't go below the catalog price (LKR ${listPrice.toLocaleString()}). Use the discount box to lower it.`
      );
      return;
    }
    onCommit(Math.round(value * 100) / 100);
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1 mt-0.5">
        <span className="text-[10px] font-bold text-gray-500">LKR</span>
        <input
          type="number"
          min={listPrice}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setDraft(String(unitPrice));
              setEditing(false);
            }
          }}
          className="w-20 h-6 px-1.5 border border-amber-400 rounded-md text-[11px] font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-amber-200"
        />
        <span className="text-[9px] text-gray-400">Enter to save · Esc to cancel</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 mt-0.5 flex-wrap">
      <button
        type="button"
        onClick={start}
        title="Raise the unit price for this sale only"
        className={`group flex items-center gap-1 text-[10px] font-semibold rounded px-1 -ml-1 transition-colors ${raised
          ? "text-amber-700 hover:bg-amber-50"
          : "text-gray-500 hover:text-gray-800 hover:bg-gray-100"
          }`}
      >
        Unit LKR {unitPrice.toLocaleString()}
        <Pencil size={10} className="opacity-50 group-hover:opacity-100" />
      </button>
      {raised && (
        <>
          <span
            title={`Catalog price is LKR ${listPrice.toLocaleString()}. Raised for this sale only.`}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold whitespace-nowrap"
          >
            <ArrowUp size={9} /> from {listPrice.toLocaleString()}
          </span>
          <button
            type="button"
            onClick={() => onCommit(listPrice)}
            className="text-[9px] text-gray-400 hover:text-gray-700 underline"
          >
            Reset
          </button>
        </>
      )}
    </div>
  );
};

// The row shape ActiveCart stores. Defined once because every path that
// persists a cart — the debounced sync, the first-cart bootstrap, and leaving
// the page — has to send exactly the same fields.
const toCartPayload = (cart) => ({
  id: cart.id,
  customer_name: cart.customerName,
  vehicle_number: cart.vehicleNumber,
  customer: cart.customerId || null,
  items: cart.items,
  mileage: cart.mileage ? parseInt(cart.mileage) : null,
  notes: cart.notes || "",
  sale_date: cart.saleDate || null,
  payment_mode: cart.paymentMode || "PAID",
  partial_amount_paid: cart.partialAmountPaid || "",
  credit_note: cart.creditNote || "",
  original_sale_id: cart.originalSaleId || null,
});

// A fresh repair tab. One factory rather than an object literal at each of
// the five places a blank cart is born (first load, the + button, discarding
// the last cart, and after a checkout) — every field a cart carries has to be
// present in all of them or the tabs drift apart.
// When a repair tab was opened — shown on the tab and in the cart header so a
// job left open for days is recognisable. The server's ActiveCart.created_at is
// the source of truth; a brand-new tab uses "now" until its first sync.
const dayDiff = (iso) => {
  const opened = new Date(iso);
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOf(shopNowLocal()) - startOf(opened)) / 86400000);
};
const openedAgo = (iso) => {
  if (!iso) return "";
  const days = dayDiff(iso);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
};
const openedFull = (iso) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        weekday: "short", day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      })
    : "";

// Today as YYYY-MM-DD in Sri Lanka by the server's clock — the format the
// Sale Date picker uses. A wrong device date must not back-date a sale.
const localToday = () => shopToday();

const makeEmptyCart = (id) => ({
  id,
  createdAt: serverNow().toISOString(),
  customerName: "",
  vehicleNumber: "",
  customerId: null,
  customerDetails: null,
  items: [],
  mileage: "",
  notes: "",
  // A new job is dated the day its tab was opened, so a bill finished days
  // later still lands on the day the work came in. Changeable in Payment.
  saleDate: localToday(),
  paymentMode: "PAID",
  partialAmountPaid: "",
  creditNote: "",
});

// The cart's own copy of the linked customer. The name is denormalized (the
// repair tabs and the checkout payload both read it without the customer
// object to hand), so the id rides along with it: it's what lets a later
// rename find this cart and repair the copy. Written as one unit, always, or
// the two drift apart.
const cartCustomerFields = (customer) => ({
  customerName: customerDisplayName(customer),
  customerId: customer.id,
});

// --- MEMOIZED PRODUCT ITEM COMPONENT ---
const ProductItem = memo(({ part, cartQty = 0, alternativeCount = 0, compatibleWith = null, onAddToCart, onShowDetails }) => {
  const [imgLoaded, setImgLoaded] = useState(false);
  const pressTimer = useRef(null);
  const isLongPress = useRef(false);

  const startPress = () => {
    isLongPress.current = false;
    pressTimer.current = setTimeout(() => {
      onShowDetails(part);
      isLongPress.current = true;
    }, 500); // 500ms for long press
  };

  const endPress = () => {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
    }
  };

  const handleClick = (e) => {
    if (isLongPress.current) {
      isLongPress.current = false;
      return;
    }
    onAddToCart(part);
  };

  const tileMaxDiscount = maxUnitDiscount(part);

  return (
    <div
      onClick={handleClick}
      onContextMenu={(e) => { e.preventDefault(); }} // Prevent mobile context menu on long press
      onMouseDown={startPress}
      onMouseUp={endPress}
      onMouseLeave={endPress}
      onTouchStart={startPress}
      onTouchEnd={endPress}
      onTouchMove={endPress}
      className={`bg-white rounded-xl shadow-sm hover:shadow-lg transition-all duration-200 flex flex-col relative group cursor-pointer active:scale-95 touch-manipulation border ${cartQty > 0 ? "border-red-300" : compatibleWith ? "border-violet-300 ring-1 ring-violet-200" : "border-gray-200"
        }`}
    >
      {/* Notification-style count of how many are already in the cart. Sits
          outside the image well's overflow clipping so it can overhang. */}
      {cartQty > 0 && (
        <span className="absolute -top-1.5 -right-1.5 z-20 min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-extrabold flex items-center justify-center shadow-md ring-2 ring-white pointer-events-none">
          {cartQty}
        </span>
      )}

      <div className="h-28 md:h-36 bg-white relative rounded-t-xl overflow-hidden">
        {part.image ? (
          <>
            {!imgLoaded && (
              <div className="absolute inset-0 bg-gray-200 animate-pulse z-0">
                <div className="h-full w-full flex items-center justify-center">
                  <Package size={24} className="text-gray-300 opacity-20" />
                </div>
              </div>
            )}
            <img
              src={part.image}
              alt={part.name}
              loading="lazy"
              decoding="async"
              onLoad={() => setImgLoaded(true)}
              className={`w-full h-full object-contain scale-110 bg-white transition-opacity duration-500 ${imgLoaded ? "opacity-100" : "opacity-0"
                }`}
            />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-300 bg-gray-50">
            <Package size={24} />
          </div>
        )}
        {/* Pulled into the search results as a compatible part. */}
        {compatibleWith && (
          <span
            title={`Compatible with ${compatibleWith.name} (${compatibleWith.part_number})`}
            className="absolute top-1.5 left-1.5 max-w-[calc(100%-0.75rem)] bg-violet-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm"
          >
            <Link2 size={10} className="shrink-0" />
            <span className="truncate">Compatible with {compatibleWith.part_number}</span>
          </span>
        )}
        {/* Out of stock, but a linked compatible part is on the shelf. */}
        {!compatibleWith && part.stock_qty <= 0 && alternativeCount > 0 && (
          <span
            title="Tap to see compatible parts that are in stock"
            className="absolute top-1.5 left-1.5 bg-violet-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm"
          >
            <Link2 size={10} /> {alternativeCount} alternative{alternativeCount === 1 ? "" : "s"}
          </span>
        )}
        <div className="absolute bottom-1.5 left-1.5">
          {part.stock_qty <= 0 ? (
            <span className="bg-red-600 text-white text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
              <AlertTriangle size={10} /> Out of Stock
            </span>
          ) : part.stock_qty < 2 ? (
            <span className="bg-orange-500 text-white text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
              <AlertTriangle size={10} /> Low ({part.stock_qty})
            </span>
          ) : (
            <span className="bg-white/90 backdrop-blur text-gray-700 text-[10px] font-bold px-2 py-0.5 rounded-full shadow-sm border border-gray-100">
              {part.stock_qty} available
            </span>
          )}
        </div>
      </div>
      <div className="p-2 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-start gap-0.5">
            <h3 className="font-bold text-gray-800 text-[11px] md:text-xs leading-snug line-clamp-2 min-w-0">
              {part.name}
            </h3>
            <CopyButton text={part.name} label="part name" size={11} />
          </div>
          <div className="flex items-center gap-0.5 mt-0.5 min-w-0">
            <p className="text-[10px] text-gray-400 font-mono truncate">
              {part.part_number}
            </p>
            <CopyButton text={part.part_number} label="part number" size={11} />
          </div>
        </div>
        <div className="mt-1.5 pt-1.5 border-t border-gray-50 flex items-center justify-between">
          <p className="text-[10px] text-gray-500 truncate">{part.brand}</p>
          <p className="text-xs font-bold text-red-600 shrink-0">
            {parseFloat(part.sell_price).toLocaleString()}
          </p>
        </div>
        {/* Discount headroom, so the cashier knows before adding the line. */}
        {tileMaxDiscount !== null && (
          <p
            title={`Lowest allowed price: LKR ${parseFloat(part.min_sell_price).toLocaleString()}`}
            className={`text-[9px] font-semibold mt-0.5 flex items-center gap-0.5 ${tileMaxDiscount > 0 ? "text-amber-600" : "text-gray-400"
              }`}
          >
            <Tag size={9} className="shrink-0" />
            {tileMaxDiscount > 0
              ? `Max −${tileMaxDiscount.toLocaleString()}`
              : "No discount"}
          </p>
        )}
      </div>
    </div>
  );
});

// Shown when an out-of-stock part is tapped and it has linked compatible
// parts: pick one to add instead. Out-of-stock alternatives are listed but
// can't be picked.
const AlternativesModal = ({ part, alternatives, cartQtyByPartId, onPick, onShowDetails, onClose }) => {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]">
        <div className="p-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-red-600 flex items-center gap-1">
              <AlertTriangle size={12} /> Out of stock
            </p>
            <h3 className="font-bold text-gray-900 leading-snug truncate">{part.name}</h3>
            <p className="text-xs text-gray-500 font-mono">{part.part_number}</p>
          </div>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700 rounded-full hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>

        <p className="px-4 pt-3 text-xs font-semibold text-gray-600 flex items-center gap-1.5">
          <Link2 size={13} className="text-violet-600" /> Compatible parts — tap one to add it instead
        </p>

        <div className="p-3 space-y-2 overflow-y-auto">
          {alternatives.map((alt) => {
            const inCart = cartQtyByPartId[alt.id] || 0;
            const available = alt.stock_qty - inCart;
            const canAdd = available > 0;
            return (
              <div
                key={alt.id}
                className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${canAdd ? "border-gray-200 hover:border-violet-400 hover:bg-violet-50/50" : "border-gray-100 bg-gray-50 opacity-60"
                  }`}
              >
                <button
                  type="button"
                  disabled={!canAdd}
                  onClick={() => onPick(alt)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left disabled:cursor-not-allowed"
                >
                  {alt.image ? (
                    <img src={alt.image} alt="" className="w-12 h-12 rounded-lg object-cover border border-gray-100 shrink-0" />
                  ) : (
                    <span className="w-12 h-12 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-300 shrink-0">
                      <Package size={18} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-gray-800 truncate">{alt.name}</span>
                    <span className="block text-[11px] text-gray-500 font-mono truncate">
                      {alt.part_number}
                      {alt.brand ? ` · ${alt.brand}` : ""}
                    </span>
                    <span
                      className={`inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${canAdd ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
                        }`}
                    >
                      {alt.stock_qty <= 0
                        ? "Out of stock"
                        : canAdd
                          ? `${available} available${inCart ? ` (${inCart} in cart)` : ""}`
                          : "All in cart"}
                    </span>
                  </span>
                  <span className="text-sm font-black text-red-600 shrink-0">
                    {parseFloat(alt.sell_price).toLocaleString()}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onShowDetails(alt)}
                  className="text-[10px] font-semibold text-gray-400 hover:text-gray-700 underline shrink-0"
                >
                  Details
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// --- VEHICLE / CUSTOMER LOOKUP MODAL ---
const VehicleCustomerModal = ({
  isOpen,
  onClose,
  vehicleNumber,
  onVehicleNumberChange,
  vehicleLookupStatus,
  linkedVehicle,
  linkedCustomer,
  vehicleLabel,
  vehicleForm,
  setVehicleForm,
  vehicleSaving,
  onSaveVehicle,
  linkPickerOpen,
  setLinkPickerOpen,
  onCustomerSelected,
  vehicleChoiceCustomer,
  onVehicleChosenForCustomer,
  onCustomerWithoutVehicle,
  onCancelVehicleChoice,
  onUnlinkCustomer,
  unlinkingCustomer,
  onOpenVehiclePage,
  onOpenCustomerPage,
  vehicleNumberInputRef,
  mileage,
  onMileageChange,
  notes,
  onNotesChange,
}) => {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);

  // Registered plates starting with what's being typed — a pick-list under the
  // Vehicle No. box. Fetched only for typing (not when a plate is picked), and
  // a request counter drops a slow reply to an older query.
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const suggestTimer = useRef(null);
  const suggestRequest = useRef(0);

  useEffect(() => {
    if (isOpen) {
      setDetailsExpanded(false);
      setConfirmUnlinkOpen(false);
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [isOpen]);

  useEffect(() => () => clearTimeout(suggestTimer.current), []);

  const handlePlateTyped = (value) => {
    onVehicleNumberChange(value);
    clearTimeout(suggestTimer.current);
    const requestId = ++suggestRequest.current;
    if (plateKey(value).length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    suggestTimer.current = setTimeout(async () => {
      try {
        const results = await suggestVehicles(value);
        if (suggestRequest.current !== requestId) return;
        setSuggestions(results);
        setHighlight(-1);
        setShowSuggestions(true);
      } catch {
        if (suggestRequest.current === requestId) setSuggestions([]);
      }
    }, 250);
  };

  const pickSuggestion = (vehicle) => {
    ++suggestRequest.current; // ignore any reply still in flight
    clearTimeout(suggestTimer.current);
    setShowSuggestions(false);
    setSuggestions([]);
    onVehicleNumberChange(vehicle.vehicle_number, { immediate: true });
  };

  // Nothing to offer when the only match is the plate already typed — the
  // green "found" state says that already.
  const listVisible =
    showSuggestions &&
    suggestions.length > 0 &&
    !(suggestions.length === 1 && plateKey(suggestions[0].vehicle_number) === plateKey(vehicleNumber));

  const handlePlateKeyDown = (e) => {
    if (!listVisible) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (h + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h <= 0 ? suggestions.length - 1 : h - 1));
    } else if (e.key === "Enter" && highlight >= 0) {
      e.preventDefault();
      pickSuggestion(suggestions[highlight]);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setShowSuggestions(false);
    }
  };

  if (!isOpen) return null;

  const vehicleDetails = [
    linkedVehicle?.year && { label: "Year", value: linkedVehicle.year },
    linkedVehicle?.color && { label: "Color", value: linkedVehicle.color },
    linkedVehicle?.current_mileage != null && { label: "Mileage", value: `${linkedVehicle.current_mileage.toLocaleString()} km` },
  ].filter(Boolean);

  // Last reading on record for this plate, as the mileage box's hint — so the
  // new figure can be typed against it ("Last: 1,750,000 km on 12 Dec 2026").
  const lastMileagePlaceholder =
    linkedVehicle?.current_mileage != null
      ? `Last: ${linkedVehicle.current_mileage.toLocaleString()} km` +
        (linkedVehicle.mileage_updated_at
          ? ` on ${new Date(linkedVehicle.mileage_updated_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`
          : "")
      : "Current mileage (km), e.g. 45000";

  return (
    <>
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gray-900 p-4 text-white flex justify-between items-center shrink-0">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <Car size={20} /> Vehicle & Customer
          </h3>
          <button onClick={onClose} className="hover:bg-white/10 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {/* 1. Who the job is for — plate and customer share a panel because
              either one can be the way in: type a plate and the owner resolves,
              or pick a customer and choose from their vehicles. */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2.5">
            {/* 1a. Vehicle Number with smart lookup — always the first, primary action */}
            <div>
              <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                Vehicle No.
              </label>
              <div className="relative">
                <Car size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  ref={vehicleNumberInputRef}
                  value={vehicleNumber}
                  onChange={(e) => handlePlateTyped(e.target.value)}
                  onKeyDown={handlePlateKeyDown}
                  onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
                  // Rows keep focus on mousedown, so this only fires when
                  // leaving for somewhere else.
                  onBlur={() => setShowSuggestions(false)}
                  autoComplete="off"
                  role="combobox"
                  aria-controls="pos-plate-suggestions"
                  aria-expanded={listVisible}
                  aria-autocomplete="list"
                  className={`w-full pl-7 pr-7 py-2 bg-white border rounded-lg focus:bg-white outline-none text-sm transition-all ${vehicleLookupStatus === "found"
                      ? "border-green-400 focus:ring-1 focus:ring-green-400"
                      : vehicleLookupStatus === "not_found"
                        ? "border-amber-400 focus:ring-1 focus:ring-amber-400"
                        : "border-gray-200 focus:border-red-500 focus:ring-1 focus:ring-red-500"
                    }`}
                  placeholder="Plate number..."
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2">
                  {vehicleLookupStatus === "searching" && <Loader2 size={13} className="text-gray-400 animate-spin" />}
                  {vehicleLookupStatus === "found" && <BadgeCheck size={14} className="text-green-500" />}
                  {vehicleLookupStatus === "not_found" && <UserPlus size={13} className="text-amber-500" />}
                </div>

                {listVisible && (
                  <ul
                    id="pos-plate-suggestions"
                    role="listbox"
                    className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-64 overflow-y-auto py-1"
                  >
                    {suggestions.map((v, i) => {
                      const [matched, rest] = splitPlate(v.vehicle_number, vehicleNumber);
                      const makeModel = [v.make, v.model].filter(Boolean).join(" ");
                      return (
                        <li
                          key={v.id}
                          role="option"
                          aria-selected={i === highlight}
                          // preventDefault keeps focus in the input, so its
                          // blur doesn't close the list before the click lands.
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pickSuggestion(v)}
                          onMouseEnter={() => setHighlight(i)}
                          className={`px-3 py-2 cursor-pointer ${i === highlight ? "bg-red-50" : "hover:bg-gray-50"}`}
                        >
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono text-sm text-gray-900 shrink-0">
                              <span className="font-extrabold">{matched}</span>
                              <span className="font-semibold text-gray-600">{rest}</span>
                            </span>
                            {makeModel && <span className="text-xs text-gray-500 truncate">{makeModel}</span>}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] mt-0.5">
                            <User size={11} className="text-gray-400 shrink-0" />
                            {v.owner_name ? (
                              <span className="text-gray-600 truncate">{v.owner_name}</span>
                            ) : (
                              <span className="text-gray-400 italic">No owner linked</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>


            {/* 1b. Vehicle state — save as standalone master data, no customer required */}
            {vehicleLookupStatus === "not_found" && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                <p className="text-[11px] text-amber-700 font-medium">Vehicle not registered yet</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Make (e.g. Toyota)"
                    value={vehicleForm.make}
                    onChange={(e) => setVehicleForm((p) => ({ ...p, make: e.target.value }))}
                    className="w-1/2 px-2.5 py-2 text-sm bg-white border border-amber-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                  <input
                    type="text"
                    placeholder="Model (e.g. Corolla)"
                    value={vehicleForm.model}
                    onChange={(e) => setVehicleForm((p) => ({ ...p, model: e.target.value }))}
                    className="w-1/2 px-2.5 py-2 text-sm bg-white border border-amber-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                </div>
                <button
                  onClick={onSaveVehicle}
                  disabled={vehicleSaving}
                  className="w-full py-1.5 text-xs font-bold text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-60"
                >
                  {vehicleSaving ? "Saving..." : "Save Vehicle"}
                </button>
              </div>
            )}

            {vehicleLookupStatus === "found" && linkedVehicle && (
              <div className="bg-green-50 border border-green-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDetailsExpanded((v) => !v)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left"
                >
                  <Car size={12} className="text-green-600 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-green-800 truncate">
                      {[vehicleNumber, vehicleLabel].filter(Boolean).join(" · ")}
                    </p>
                    {vehicleDetails.length > 0 && (
                      <p className="text-[10px] text-green-600 truncate">
                        {vehicleDetails.map((d) => `${d.label}: ${d.value}`).join(" · ")}
                      </p>
                    )}
                  </div>
                  <ChevronUp size={12} className={`text-green-500 shrink-0 transition-transform ${detailsExpanded ? "" : "-rotate-90"}`} />
                </button>

                {detailsExpanded && (
                  <div className="px-2.5 pb-2.5 pt-1.5 border-t border-green-200 space-y-1">
                    {linkedVehicle?.notes && (
                      <div className="text-[11px]">
                        <span className="text-green-600 block">Notes</span>
                        <span className="font-medium text-green-900">{linkedVehicle.notes}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onVehicleNumberChange("")}
                      className="w-full mt-1.5 py-1.5 text-[11px] font-bold text-green-700 bg-white border border-green-300 rounded-lg hover:bg-green-100"
                    >
                      Change Vehicle
                    </button>
                    {/* Everything else this vehicle needs — editing its
                        details, its service history, changing the owner —
                        lives on the Vehicles page. */}
                    <button
                      type="button"
                      onClick={onOpenVehiclePage}
                      className="w-full py-1.5 text-[11px] font-bold text-green-700 bg-white border border-green-300 rounded-lg hover:bg-green-100 flex items-center justify-center gap-1"
                    >
                      View Vehicle Details <ArrowUpRight size={12} />
                    </button>
                  </div>
                )}
              </div>
            )}


            <div>
              <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                Customer (optional)
              </label>
              {/* 1c. Link Customer — always optional, and independent of whether a
                  vehicle is entered at all (works for a "customer only" sale too).
                  Once linked, the only action is Unlink — to pick a different
                  customer, unlink first, which reopens the search/create picker. */}
              {linkedCustomer && !linkPickerOpen ? (
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider mb-0.5">Linked Customer</p>
                      <p className="text-xs font-bold text-blue-900 truncate">{customerDisplayName(linkedCustomer)}</p>
                      {(linkedCustomer.phone || linkedCustomer.email) && (
                        <p className="text-[10px] text-blue-600 truncate">
                          {[linkedCustomer.phone, linkedCustomer.email].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      {linkedCustomer.address && (
                        <p className="text-[10px] text-blue-600 truncate">{linkedCustomer.address}</p>
                      )}
                    </div>
                    <button
                      onClick={() => setConfirmUnlinkOpen(true)}
                      disabled={unlinkingCustomer}
                      className="shrink-0 px-2.5 py-1 text-[10px] font-bold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60"
                    >
                      {unlinkingCustomer ? "..." : "Unlink"}
                    </button>
                  </div>
                  {/* Their other vehicles, contact details and purchase
                      history all live on the Customers page. */}
                  <button
                    type="button"
                    onClick={onOpenCustomerPage}
                    className="w-full mt-2 py-1.5 text-[11px] font-bold text-blue-700 bg-white border border-blue-300 rounded-lg hover:bg-blue-100 flex items-center justify-center gap-1"
                  >
                    View Customer Details <ArrowUpRight size={12} />
                  </button>
                </div>
              ) : vehicleChoiceCustomer ? (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider truncate">
                      {vehicleChoiceCustomer.name}
                    </p>
                    <p className="text-[10px] font-bold text-blue-500 uppercase tracking-wider shrink-0">
                      Which vehicle?
                    </p>
                  </div>

                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {vehicleChoiceCustomer.vehicles.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onVehicleChosenForCustomer(vehicleChoiceCustomer, v)}
                        className="w-full flex items-center gap-2.5 bg-white border border-blue-200 rounded-lg px-2.5 py-2 text-left hover:border-blue-400 hover:bg-blue-50/60 transition-colors"
                      >
                        <span className="w-8 h-8 shrink-0 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                          <Car size={14} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-gray-800 tracking-wide truncate">
                            {v.vehicle_number}
                          </span>
                          {[v.make, v.model, v.year].filter(Boolean).length > 0 && (
                            <span className="block text-[10px] text-gray-500 font-medium truncate">
                              {[v.make, v.model, v.year].filter(Boolean).join(" ")}
                            </span>
                          )}
                        </span>
                        {v.current_mileage != null && (
                          <span className="shrink-0 flex items-center gap-1 text-[10px] text-gray-500">
                            <Gauge size={10} />
                            {v.current_mileage.toLocaleString()} km
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onCustomerWithoutVehicle(vehicleChoiceCustomer)}
                      className="flex-1 py-1.5 text-[10px] font-bold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50"
                    >
                      No specific vehicle
                    </button>
                    <button
                      type="button"
                      onClick={onCancelVehicleChoice}
                      className="px-3 py-1.5 text-[10px] font-bold text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
                    >
                      Back
                    </button>
                  </div>
                </div>
              ) : linkPickerOpen ? (
                <CustomerLinkPicker onSelect={onCustomerSelected} onCancel={() => setLinkPickerOpen(false)} />
              ) : (
                <button
                  type="button"
                  onClick={() => setLinkPickerOpen(true)}
                  className="w-full flex items-center justify-center gap-1.5 text-xs font-bold text-gray-500 hover:text-blue-600 bg-white hover:bg-blue-50 border border-dashed border-gray-300 hover:border-blue-300 rounded-xl py-2.5 transition-colors"
                >
                  <UserPlus size={13} /> Link a customer
                </button>
              )}
            </div>
          </div>

          {/* 2. Job Details — mileage/notes for THIS repair, both optional
              ("if available"), independent of vehicle/customer link status */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Job Details (optional)</p>
            <div className="relative">
              <Gauge size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="number"
                min="0"
                value={mileage}
                onChange={(e) => onMileageChange(e.target.value)}
                placeholder={lastMileagePlaceholder}
                className="w-full pl-7 pr-2.5 py-2 text-sm bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-red-400"
              />
            </div>
            <div className="relative">
              <StickyNote size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
              <textarea
                value={notes}
                onChange={(e) => onNotesChange(e.target.value)}
                rows={2}
                placeholder="Notes about this repair, e.g. Replaced brake pads, checked alignment"
                className="w-full pl-7 pr-2.5 py-2 text-sm bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-red-400 resize-none"
              />
            </div>
          </div>

        </div>
      </div>
    </div>

    <ConfirmModal
      isOpen={confirmUnlinkOpen}
      title="Unlink Customer?"
      message={`Remove ${linkedCustomer?.name || "this customer"} from this vehicle/job?`}
      onConfirm={() => { setConfirmUnlinkOpen(false); onUnlinkCustomer(); }}
      onCancel={() => setConfirmUnlinkOpen(false)}
      confirmLabel="Unlink"
    />
    </>
  );
};

// --- PAYMENT MODE MODAL ---
const PaymentModal = ({
  isOpen,
  onClose,
  paymentMode,
  setPaymentMode,
  partialAmountPaid,
  setPartialAmountPaid,
  creditNote,
  setCreditNote,
  saleDate,
  setSaleDate,
  totalAmount,
  isCredit,
  partialAmountInputRef,
}) => {
  if (!isOpen) return null;

  // A sale can be dated back to a job finished earlier, but never forward.
  const todayISO = localToday();

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gray-900 p-4 text-white flex justify-between items-center shrink-0">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <Wallet size={20} /> Payment
          </h3>
          <button onClick={onClose} className="hover:bg-white/10 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => { setPaymentMode("PAID"); onClose(); }}
              className={`py-2 rounded-lg text-[11px] font-bold border transition-colors ${paymentMode === "PAID" ? "bg-red-600 text-white border-red-600" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
            >
              Full Payment
            </button>
            <button
              type="button"
              onClick={() => setPaymentMode("PARTIAL")}
              className={`py-2 rounded-lg text-[11px] font-bold border transition-colors ${paymentMode === "PARTIAL" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
            >
              Partial
            </button>
            <button
              type="button"
              onClick={() => setPaymentMode("CREDIT")}
              className={`py-2 rounded-lg text-[11px] font-bold border transition-colors ${paymentMode === "CREDIT" ? "bg-amber-500 text-white border-amber-500" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
            >
              Full Credit
            </button>
          </div>

          {paymentMode === "PARTIAL" && (
            <div>
              <label className="text-[11px] font-semibold text-blue-700 mb-1 block">Amount Received Now</label>
              <input
                ref={partialAmountInputRef}
                type="number"
                min="0"
                step="0.01"
                value={partialAmountPaid}
                onChange={(e) => setPartialAmountPaid(e.target.value)}
                placeholder="e.g. 5000"
                className="w-full px-2.5 py-2 text-sm bg-blue-50 border border-blue-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400 placeholder-blue-300"
              />
              <p className="text-[11px] text-blue-600 mt-1 font-medium">
                Balance on credit: LKR{" "}
                {Math.max(totalAmount - (parseFloat(partialAmountPaid) || 0), 0).toLocaleString()}
              </p>
            </div>
          )}

          {isCredit && (
            <textarea
              value={creditNote}
              onChange={(e) => setCreditNote(e.target.value)}
              placeholder="Credit note (optional) — e.g. will pay balance by Friday"
              rows={2}
              className="w-full px-2.5 py-2 text-xs bg-amber-50 border border-amber-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-400 resize-none placeholder-amber-400/70"
            />
          )}

          {/* Backdating, for a job finished days ago and only being billed
              now. Blank means today, which is the normal case — the whole sale
              moves with this date, daily report included. */}
          <div className="pt-1 border-t border-gray-100">
            <label className="text-[11px] font-semibold text-gray-600 mb-1 flex items-center gap-1.5">
              <CalendarDays size={12} className="text-gray-400" /> Sale Date
            </label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={saleDate}
                max={todayISO}
                onChange={(e) => setSaleDate(e.target.value)}
                className="flex-1 px-2.5 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400"
              />
              {saleDate !== todayISO && (
                <button
                  type="button"
                  onClick={() => setSaleDate(todayISO)}
                  className="px-2.5 py-2 text-[11px] font-bold text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
                  title="Back to today"
                >
                  Today
                </button>
              )}
            </div>
            <p className="text-[11px] text-gray-400 mt-1">
              {!saleDate
                ? "Leave blank to record this sale now."
                : saleDate === todayISO
                  ? "This bill will be recorded today."
                  : "This bill will be recorded \u2014 and reported \u2014 on the date above."}
            </p>
          </div>

          {paymentMode !== "PAID" && (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 text-xs font-bold text-white bg-gray-800 rounded-lg hover:bg-gray-900"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// --- UNREGISTERED (OUTSIDE) PART MODAL ---
// A part bought in for this one job and sold straight on: it never goes into
// stock, so it's typed here with what it cost and what it sells for. Counts
// as parts revenue and profit in the reports, not labour. Stored as
// item_type "OUTSIDE"; shown to users as an "unregistered part".
//
// Typing either price never changes the other one — it only refreshes the
// markup/margin readout. Only typing a markup or margin moves a price, and
// the toggle decides which: the selling price (from the buy price) or the
// buy price (from the selling price).
// --- Payment method, asked at Complete Sale whenever money is taken now ---
// (full payment, or the part paid up front on a partial sale). Cash is
// preselected so the everyday sale is just Enter. The picker itself is shared
// with Sales History's Mark as Received.
const PaymentMethodModal = ({ isOpen, amount, partial, busy, onCancel, onConfirm }) => {
  const [payment, setPayment] = useState(emptyPayment);
  const [error, setError] = useState("");
  const confirmRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setPayment(emptyPayment());
    setError("");
    setTimeout(() => confirmRef.current?.focus(), 0);
  }, [isOpen]);

  if (!isOpen) return null;

  const change = (next) => {
    setPayment(next);
    setError("");
  };
  const submit = () => {
    if (busy) return;
    const problem = paymentError(payment);
    if (problem) return setError(problem);
    onConfirm(paymentPayload(payment));
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape") return onCancel();
    if (pickMethodByKey(e, change, payment)) return;
    if (e.key === "Enter" && e.target.tagName === "INPUT") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onKeyDown={onKeyDown}>
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 pt-5 pb-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-extrabold text-gray-900">How is it being paid?</h3>
            <p className="text-sm text-gray-500 mt-0.5">
              {partial ? "Paid now (partial): " : "Amount: "}
              <span className="font-bold text-gray-900">{formatMoney(amount)}</span>
            </p>
          </div>
          <button onClick={onCancel} className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <PaymentMethodPicker value={payment} onChange={change} />
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        </div>

        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onCancel} className="px-4 py-3 rounded-xl font-bold text-gray-600 bg-gray-100 hover:bg-gray-200">
            Back
          </button>
          <button
            ref={confirmRef}
            onClick={submit}
            disabled={busy}
            className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle size={18} />}
            Complete Sale
          </button>
        </div>
      </div>
    </div>
  );
};

const OutsidePartModal = ({ isOpen, onClose, onSave, editItem }) => {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [cost, setCost] = useState("");
  const [sell, setSell] = useState("");
  const [markup, setMarkup] = useState("");
  const [margin, setMargin] = useState("");
  const [warranty, setWarranty] = useState("");
  const [error, setError] = useState("");
  // Which price a typed markup/margin sets: "SELL" or "COST".
  const [pctTarget, setPctTarget] = useState("SELL");

  useEffect(() => {
    if (!isOpen) return;
    const costText = editItem ? String(editItem.buy_price ?? "") : "";
    const sellText = editItem ? String(editItem.sell_price ?? "") : "";
    setName(editItem?.name || "");
    setQuantity(String(editItem?.quantity || 1));
    setCost(costText);
    setSell(sellText);
    const pct = pricesToPercents(costText, sellText);
    setMarkup(pct.markup);
    setMargin(pct.discount);
    setWarranty(editItem?.warranty ? String(editItem.warranty) : "");
    setError("");
  }, [isOpen, editItem]);

  if (!isOpen) return null;

  const costNum = parseFloat(cost) || 0;
  const sellNum = parseFloat(sell) || 0;
  const qtyNum = parseInt(quantity, 10) || 0;

  // A typed price only refreshes the % readout; it never touches the other price.
  const refreshPercents = (costValue, sellValue) => {
    const pct = pricesToPercents(costValue, sellValue);
    setMarkup(pct.markup);
    setMargin(pct.discount);
  };
  const onCost = (value) => {
    setCost(value);
    refreshPercents(value, sell);
  };
  const onSell = (value) => {
    setSell(value);
    refreshPercents(cost, value);
  };

  // A typed % sets whichever price the toggle points at, from the other one.
  const setsSell = pctTarget === "SELL";
  const basePrice = setsSell ? costNum : sellNum;
  const applyPercent = (m, kind) => {
    if (!(basePrice > 0) || isNaN(m)) return null;
    if (setsSell) {
      const next = kind === "markup" ? sellFromMarkup(costNum, m) : sellFromMargin(costNum, m);
      if (!next) return null;
      setSell(next);
      return pricesToPercents(cost, next);
    }
    const next = kind === "markup" ? costFromMarkup(sellNum, m) : costFromMargin(sellNum, m);
    if (!next) return null;
    setCost(next);
    return pricesToPercents(next, sell);
  };
  const onMarkup = (raw) => {
    const value = percentOnly(raw);
    setMarkup(value);
    const pct = applyPercent(parseFloat(value), "markup");
    if (pct) setMargin(pct.discount);
  };
  const onMargin = (raw) => {
    const value = percentOnly(raw);
    setMargin(value);
    const pct = applyPercent(parseFloat(value), "margin");
    if (pct) setMarkup(pct.markup);
  };

  const save = () => {
    if (!name.trim()) return setError("Enter the part name.");
    if (qtyNum < 1) return setError("Quantity must be at least 1.");
    if (cost === "" || costNum < 0) return setError("Enter what the part cost you.");
    if (!(sellNum > 0)) return setError("Enter the selling price.");
    onSave(
      {
        name: name.trim(),
        quantity: qtyNum,
        buy_price: costNum,
        sell_price: sellNum,
        warranty: parseInt(warranty, 10) || 0,
      },
      editItem?.id
    );
  };

  const input = "w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-amber-500 focus:ring-2 focus:ring-amber-100 outline-none text-sm";
  const label = "block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1";
  const lkrText = (v) => `LKR ${formatMoney(v)}`;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gray-900 p-4 text-white flex justify-between items-center shrink-0">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <ShoppingBag size={20} /> {editItem ? "Edit Unregistered Part" : "Add Unregistered Part"}
          </h3>
          <button onClick={onClose} className="hover:bg-white/10 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>

        <form
          className="p-4 space-y-3 overflow-y-auto custom-scrollbar"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p className="text-xs text-gray-500 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            A part bought in for this job and not kept in stock. It isn't added to the inventory, and it counts as
            parts sales and profit.
          </p>

          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <div>
              <label className={label}>Part name *</label>
              <input
                autoFocus
                value={name}
                onChange={caseOnChange(titleCaseName, setName)}
                placeholder="e.g. Alternator"
                className={input}
              />
            </div>
            <div>
              <label className={label}>Qty</label>
              <input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={input} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={label}>Buy price (each) *</label>
              <input type="number" min="0" step="0.01" value={cost} onChange={(e) => onCost(e.target.value)} placeholder="0.00" className={input} />
            </div>
            <div>
              <label className={label}>Selling price (each) *</label>
              <input type="number" min="0" step="0.01" value={sell} onChange={(e) => onSell(e.target.value)} placeholder="0.00" className={input} />
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                Work out the {setsSell ? "selling" : "buy"} price
              </p>
              <div className="flex bg-white border border-gray-200 rounded-lg p-0.5" title="Which price a markup or margin changes">
                {[
                  { key: "SELL", label: "Selling price" },
                  { key: "COST", label: "Buy price" },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPctTarget(opt.key)}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${pctTarget === opt.key ? "bg-amber-600 text-white" : "text-gray-500 hover:text-gray-800"}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Markup", value: markup, onChange: onMarkup, title: "Profit as a % of the buy price (↑/↓ to adjust, Shift for 10)" },
                { label: "Margin", value: margin, onChange: onMargin, title: "Profit as a % of the selling price (↑/↓ to adjust, Shift for 10)" },
              ].map((box) => (
                <label key={box.label} className="flex items-center gap-2" title={box.title}>
                  <span className="text-[11px] font-semibold text-gray-500 w-12 shrink-0">{box.label}</span>
                  <span className="flex items-center flex-1 bg-white border border-gray-200 rounded-lg px-2 focus-within:border-amber-500">
                    <input
                      inputMode="decimal"
                      value={box.value}
                      onChange={(e) => box.onChange(e.target.value)}
                      // ↑ / ↓ nudge the % by 1 (Shift: by 10), never below 0.
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                        e.preventDefault();
                        const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
                        const next = Math.max(0, Number(((parseFloat(box.value) || 0) + step).toFixed(1)));
                        box.onChange(String(next));
                      }}
                      placeholder="0"
                      className="w-full py-1.5 text-sm outline-none bg-transparent"
                    />
                    <span className="text-xs font-bold text-gray-400">%</span>
                  </span>
                </label>
              ))}
            </div>
            <p className={`text-[11px] ${!(basePrice > 0) && (markup || margin) ? "text-amber-700" : "text-gray-500"}`}>
              {!(basePrice > 0) && (markup || margin)
                ? `Enter the ${setsSell ? "buy" : "selling"} price first`
                : costNum > 0 && sellNum > 0
                  ? profitSummary(costNum, sellNum, lkrText) + (qtyNum > 1 ? ` each · ${lkrText((sellNum - costNum) * qtyNum)} on ${qtyNum}` : "")
                  : setsSell
                    ? "Type a markup or margin to set the selling price from the buy price."
                    : "Type a markup or margin to set the buy price from the selling price."}
            </p>
          </div>

          <div>
            <label className={label}>Warranty (months)</label>
            <input type="number" min="0" value={warranty} onChange={(e) => setWarranty(e.target.value)} placeholder="None" className={input} />
          </div>

          {error && <p className="text-xs font-semibold text-red-600">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50">
              Cancel
            </button>
            <button type="submit" className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold">
              {editItem ? "Save" : "Add to cart"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// --- REPAIR / LABOR ITEM MODAL ---
// Doubles as the "add" and "edit" form for a labor line item — editItem
// (when passed) seeds the fields and onAdd is called with the same id back
// so the caller can tell an edit from a fresh add.
//
// Prices for the same job are typed from memory and drift between bills, so the
// description field recalls what has been charged before: a dropdown of past
// descriptions with their price history, and the last few actual bills beneath
// the price. Suggestions are fetched once per open (cheap, and always fresh —
// a repair billed two minutes ago is already in the list) and filtered
// client-side, so typing never waits on the network.

// Same case/whitespace-insensitive key the backend groups on — see
// normalize_repair_description in inventory/models.py.
const normalizeRepairDescription = (text) =>
  (text || "").trim().toLowerCase().split(/\s+/).join(" ");

// Search over the repair lines already in the cart: every typed word must
// appear somewhere in the description, so "brake pad" finds "Front brake pads".
const queryWords = (query) => normalizeRepairDescription(query).split(" ").filter(Boolean);
const matchesRepairQuery = (text, words) => {
  const hay = normalizeRepairDescription(text);
  return words.every((w) => hay.includes(w));
};

// Wraps the matched words of `text` in a highlight, for the filtered cart list.
const highlightMatch = (text, words) => {
  if (!words.length || !text) return text;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = String(text).split(new RegExp(`(${escaped.join("|")})`, "gi"));
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-yellow-200 text-gray-900 rounded px-0.5">{part}</mark>
    ) : (
      part
    )
  );
};

const formatMoney = (value) =>
  Number(value || 0).toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatBillDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const LaborItemModal = ({ isOpen, onClose, onAdd, editItem, vehicleNumber, initialDescription = "" }) => {
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  // What the shop paid for this job (outside part, sublet work). Optional;
  // it only reduces profit and never appears on the bill.
  const [cost, setCost] = useState("");
  // Add the repair now and fill in the price later; the sale can't be
  // completed until every pending price is entered.
  const [pricePending, setPricePending] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [savingService, setSavingService] = useState(false);
  const [serviceError, setServiceError] = useState("");
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setDescription(editItem ? editItem.name : initialDescription);
      setPrice(editItem && !editItem.price_pending ? String(editItem.sell_price) : "");
      setCost(editItem && Number(editItem.cost) > 0 ? String(editItem.cost) : "");
      setPricePending(!!editItem?.price_pending);
      setShowDropdown(false);
      setServiceError("");
    }
    // initialDescription only seeds a fresh open; it isn't tracked while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editItem]);

  // Refetch on every open so a repair billed moments ago is already suggestible.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setSuggestionsLoading(true);
    fetchRepairSuggestions(vehicleNumber)
      .then((data) => {
        if (!cancelled) setSuggestions(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        // Price recall is a convenience — losing it must not block billing.
        console.error("[POS] Failed to load repair price history:", err);
        if (!cancelled) setSuggestions([]);
      })
      .finally(() => {
        if (!cancelled) setSuggestionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, vehicleNumber]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Same keyword-AND matching the part search uses, so "bear repl" finds
  // "Bearing replacement".
  const filteredSuggestions = useMemo(() => {
    const term = description.trim().toLowerCase();
    if (!term) return suggestions;
    const keywords = term.split(/\s+/);
    return suggestions.filter((s) => {
      const haystack = s.description.toLowerCase();
      return keywords.every((k) => haystack.includes(k));
    });
  }, [suggestions, description]);

  // The bill history shown under the price belongs to whatever is typed right
  // now, matched on the normalised key rather than the exact characters.
  const matchedSuggestion = useMemo(() => {
    const key = normalizeRepairDescription(description);
    if (!key) return null;
    return (
      suggestions.find((s) => normalizeRepairDescription(s.description) === key) || null
    );
  }, [suggestions, description]);

  if (!isOpen) return null;

  const costValue = parseFloat(cost) || 0;
  const canAdd =
    description.trim().length > 0 && (pricePending || parseFloat(price) > 0) && costValue >= 0;
  const isEdit = !!editItem;
  const lineProfit = (parseFloat(price) || 0) - costValue;

  const handleAdd = () => {
    if (!canAdd) return;
    onAdd(description.trim(), pricePending ? 0 : price, costValue, editItem ? editItem.id : null, pricePending);
  };

  const applySuggestion = (suggestion) => {
    setDescription(suggestion.description);
    // The catalog is the authority on what a job costs; history only records
    // what happened to be charged.
    setPrice(String(suggestion.catalog_price ?? suggestion.last_price));
    setShowDropdown(false);
  };

  // Promote what's typed into the priced catalog, so it is suggested at this
  // price from now on even before it is billed again.
  const handleSaveAsService = async () => {
    setSavingService(true);
    setServiceError("");
    try {
      const created = await createRepairService({
        name: description.trim(),
        default_price: parseFloat(price),
      });
      setSuggestions((prev) => {
        const key = normalizeRepairDescription(created.name);
        const next = prev.map((s) =>
          normalizeRepairDescription(s.description) === key
            ? { ...s, is_catalog: true, catalog_price: created.default_price, description: created.name }
            : s
        );
        return next.some((s) => normalizeRepairDescription(s.description) === key)
          ? next
          : [
              {
                description: created.name,
                last_price: created.default_price,
                min_price: created.default_price,
                max_price: created.default_price,
                times_billed: 0,
                last_billed_at: null,
                recent: [],
                is_catalog: true,
                catalog_price: created.default_price,
              },
              ...next,
            ];
      });
    } catch (err) {
      console.error("[POS] Failed to save repair service:", err);
      setServiceError(
        err.response?.data?.error || "Could not save this as a service. The repair can still be billed."
      );
    } finally {
      setSavingService(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gray-900 p-4 text-white flex justify-between items-center shrink-0">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <Wrench size={20} /> {isEdit ? "Edit Repair / Labor" : "Add Repair / Labor"}
          </h3>
          <button onClick={onClose} className="hover:bg-white/10 p-1 rounded-full">
            <XCircle size={20} />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto custom-scrollbar">
          <div className="relative" ref={dropdownRef}>
            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
              Description *
            </label>
            <input
              type="text"
              autoFocus
              value={description}
              // Sentence case as it's typed — the same rule as estimate lines.
              onChange={caseOnChange(sentenceCase, (value) => {
                setDescription(value);
                setShowDropdown(true);
              })}
              onFocus={() => setShowDropdown(true)}
              placeholder="e.g. Brake pad replacement labor"
              className="w-full px-2.5 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:bg-white outline-none focus:ring-1 focus:ring-blue-400"
            />

            {showDropdown && (suggestionsLoading || filteredSuggestions.length > 0) && (
              <div className="absolute z-10 w-full bg-white border border-gray-200 rounded-xl mt-1 max-h-56 overflow-y-auto shadow-xl custom-scrollbar animate-fade-in-up">
                {suggestionsLoading ? (
                  <div className="p-4 text-gray-400 text-center text-sm flex items-center justify-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Loading past charges…
                  </div>
                ) : (
                  filteredSuggestions.map((s) => {
                    const thisVehicle = s.recent.find((r) => r.is_this_vehicle);
                    const range =
                      s.min_price === s.max_price
                        ? formatMoney(s.last_price)
                        : `${formatMoney(s.min_price)}–${formatMoney(s.max_price)}`;
                    return (
                      <button
                        key={s.description}
                        type="button"
                        onClick={() => applySuggestion(s)}
                        className="w-full text-left px-3 py-2 border-b border-gray-50 last:border-b-0 hover:bg-blue-50 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-[13px] text-gray-800 leading-snug">
                            {s.description}
                          </span>
                          {s.is_catalog && (
                            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide bg-blue-100 text-blue-700 border border-blue-200 rounded-full px-1.5 py-0.5">
                              Service
                            </span>
                          )}
                          {thisVehicle && (
                            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide bg-amber-100 text-amber-700 border border-amber-200 rounded-full px-1.5 py-0.5">
                              ★ this vehicle {formatMoney(thisVehicle.unit_price)}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-500 mt-0.5">
                          last {formatMoney(s.last_price)} · usual {range} · billed{" "}
                          {s.times_billed}×
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
              Price (LKR) *
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={pricePending ? "" : price}
              onChange={(e) => setPrice(e.target.value)}
              disabled={pricePending}
              placeholder={pricePending ? "Price to be added later" : "e.g. 3500"}
              className="w-full px-2.5 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:bg-white outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
            />
            <label className="mt-2 flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={pricePending}
                onChange={(e) => setPricePending(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-amber-500"
              />
              <span className="text-[11px] leading-snug">
                <span className="font-bold text-gray-700">Price pending — add the amount later</span>
                {pricePending && (
                  <span className="block text-amber-700">
                    The sale can't be completed until a price is entered.
                  </span>
                )}
              </span>
            </label>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
              Our cost (LKR) <span className="normal-case font-medium text-gray-400">— optional</span>
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="0"
              className="w-full px-2.5 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:bg-white outline-none focus:ring-1 focus:ring-blue-400"
            />
            <p className="mt-1 text-[10px] text-gray-500 leading-snug">
              What we paid for this job, e.g. an outside part or sublet work. Not shown on the bill.
            </p>
            {!pricePending && costValue > 0 && parseFloat(price) > 0 && (
              <p
                className={`mt-1.5 text-[11px] font-bold rounded-lg px-2 py-1 ${
                  lineProfit >= 0 ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
                }`}
              >
                {lineProfit >= 0
                  ? `Profit: LKR ${formatMoney(lineProfit)}`
                  : `Below cost: LKR ${formatMoney(-lineProfit)} loss`}
              </p>
            )}
          </div>

          {matchedSuggestion && (
            <div className="bg-gray-50 border border-gray-200 rounded-xl p-2.5">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Previously charged
              </p>
              <div className="space-y-1">
                {matchedSuggestion.recent.map((r, i) => (
                  <div
                    key={`${r.date}-${i}`}
                    className={`flex items-center gap-2 text-[11px] rounded-lg px-1.5 py-1 ${
                      r.is_this_vehicle
                        ? "bg-amber-50 border border-amber-200 text-amber-900 font-bold"
                        : "text-gray-600"
                    }`}
                  >
                    <span className="w-3 shrink-0 text-amber-500">
                      {r.is_this_vehicle ? "★" : ""}
                    </span>
                    <span className="w-20 shrink-0 tabular-nums">
                      {formatBillDate(r.date)}
                    </span>
                    <span className="flex-1 truncate font-mono text-[10px]">
                      {r.vehicle_number || "—"}
                    </span>
                    <span className="tabular-nums">{formatMoney(r.unit_price)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {serviceError && (
            <p className="text-[11px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
              {serviceError}
            </p>
          )}

          {canAdd && !pricePending && !matchedSuggestion?.is_catalog && (
            <button
              type="button"
              onClick={handleSaveAsService}
              disabled={savingService}
              className="w-full py-2 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              {savingService ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <BadgeCheck size={12} /> Save as a standard service at{" "}
                  {formatMoney(price)}
                </>
              )}
            </button>
          )}

          <button
            onClick={handleAdd}
            disabled={!canAdd}
            className="w-full py-2.5 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50"
          >
            {isEdit ? "Save Changes" : pricePending ? "Add to Cart — price pending" : "Add to Cart"}
          </button>
        </div>
      </div>
    </div>
  );
};

const POSPage = () => {
  const navigate = useNavigate();
  // ── Parts cache ──────────────────────────────────────────────────────────
  const { allParts, partsLoading, invalidateParts, alternativesFor, withCompatibleParts } = useParts();
  // Billing method (Home → Options): "Receipt" or "Invoice".
  const { documentLabel } = useSettings();
  const [selectedPart, setSelectedPart] = useState(null);
  // Out-of-stock part whose compatible alternatives are being offered.
  const [alternativesPart, setAlternativesPart] = useState(null);

  const [carts, setCarts] = useState([]);
  const [activeCartId, setActiveCartId] = useState("");
  const [cartsLoading, setCartsLoading] = useState(true);
  const isInitialLoadCompleted = useRef(false);
  const syncTimer = useRef(null);
  const tabStripRef = useRef(null);

  // Load carts from database on mount
  useEffect(() => {
    const loadCarts = async () => {
      setCartsLoading(true);
      try {
        const data = await fetchActiveCarts();
        const mapped = data.map((c) => ({
          id: c.id,
          customerName: c.customer_name,
          vehicleNumber: c.vehicle_number,
          customerId: c.customer || null,
          customerDetails: c.customer_details || null,
          items: c.items,
          mileage: c.mileage != null ? String(c.mileage) : "",
          notes: c.notes || "",
          saleDate: c.sale_date || "",
          paymentMode: c.payment_mode || "PAID",
          partialAmountPaid: c.partial_amount_paid || "",
          creditNote: c.credit_note || "",
          originalSaleId: c.original_sale_id || null,
          createdAt: c.created_at || null,
        }));

        if (mapped.length > 0) {
          setCarts(mapped);

          // Set active cart id
          const savedActiveId = localStorage.getItem("pos_active_cart_id");
          if (savedActiveId && mapped.some((c) => c.id === savedActiveId)) {
            setActiveCartId(savedActiveId);
          } else {
            setActiveCartId(mapped[0].id);
          }
        } else {
          // Initialize with a single default cart
          const newId = "cart_" + Date.now();
          const initialCarts = [makeEmptyCart(newId)];
          setCarts(initialCarts);
          setActiveCartId(newId);

          // Sync this initial cart to the backend immediately
          await syncActiveCarts(initialCarts.map(toCartPayload));
        }
        // Only mark load as complete on success to prevent sync of empty state on failure
        isInitialLoadCompleted.current = true;
      } catch (error) {
        console.error("Failed to load active carts", error);
        setAlertInfo({ type: "error", message: "Failed to load ongoing repairs from database." });
      } finally {
        setCartsLoading(false);
      }
    };
    loadCarts();
  }, []);

  // Debounced sync to backend
  useEffect(() => {
    if (!isInitialLoadCompleted.current || cartsLoading) {
      return;
    }

    if (syncTimer.current) {
      clearTimeout(syncTimer.current);
    }

    syncTimer.current = setTimeout(async () => {
      try {
        await syncActiveCarts(carts.map(toCartPayload));
      } catch (error) {
        console.error("Failed to sync carts to database", error);
      }
    }, 500); // 500ms debounce

    return () => {
      if (syncTimer.current) {
        clearTimeout(syncTimer.current);
      }
    };
  }, [carts, cartsLoading]);

  // Pull latest active carts from database
  const refreshCarts = async () => {
    setCartsLoading(true);
    try {
      const data = await fetchActiveCarts();
      const mapped = data.map((c) => ({
        id: c.id,
        customerName: c.customer_name,
        vehicleNumber: c.vehicle_number,
        customerId: c.customer || null,
        customerDetails: c.customer_details || null,
        items: c.items,
        mileage: c.mileage != null ? String(c.mileage) : "",
        notes: c.notes || "",
        saleDate: c.sale_date || "",
        paymentMode: c.payment_mode || "PAID",
        partialAmountPaid: c.partial_amount_paid || "",
        creditNote: c.credit_note || "",
        originalSaleId: c.original_sale_id || null,
        createdAt: c.created_at || null,
      }));
      if (mapped.length > 0) {
        setCarts(mapped);
        if (!activeCartId || !mapped.some((c) => c.id === activeCartId)) {
          setActiveCartId(mapped[0].id);
        }
        setAlertInfo({ type: "success", message: "Repairs synced with database." });
      } else {
        const newId = "cart_" + Date.now();
        const initialCarts = [makeEmptyCart(newId)];
        setCarts(initialCarts);
        setActiveCartId(newId);
        await syncActiveCarts(initialCarts.map(toCartPayload));
      }
      // Only mark load as complete on success to prevent sync of empty state on failure
      isInitialLoadCompleted.current = true;
    } catch (error) {
      console.error("Failed to sync repairs", error);
      setAlertInfo({ type: "error", message: "Failed to sync repairs with database." });
    } finally {
      setCartsLoading(false);
    }
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [mobileView, setMobileView] = useState("products");
  const [visibleCount, setVisibleCount] = useState(20);

  const [cartToDelete, setCartToDelete] = useState(null);
  const [laborModalOpen, setLaborModalOpen] = useState(false);
  const [editingLaborItem, setEditingLaborItem] = useState(null);
  const [outsideModalOpen, setOutsideModalOpen] = useState(false);
  const [editingOutsideItem, setEditingOutsideItem] = useState(null);
  // Which half of the cart the panel is showing — parts sold vs. repairs done.
  // Purely a view filter; the cart itself stays one list, so totals, the
  // ActiveCart sync and checkout are untouched by it.
  const [cartTab, setCartTab] = useState("PARTS");
  // Search within the repair lines already added (view filter only).
  const [laborSearchOpen, setLaborSearchOpen] = useState(false);
  const [laborQuery, setLaborQuery] = useState("");
  const [laborPrefill, setLaborPrefill] = useState("");
  const closeLaborSearch = () => {
    setLaborSearchOpen(false);
    setLaborQuery("");
  };
  useEffect(() => {
    setLaborSearchOpen(false);
    setLaborQuery("");
  }, [activeCartId]);
  const [showNoCustomerConfirm, setShowNoCustomerConfirm] = useState(false);
  const [itemToRemove, setItemToRemove] = useState(null);
  const [showMileageWarning, setShowMileageWarning] = useState(false);
  const [mileageOverrideConfirmed, setMileageOverrideConfirmed] = useState(false);

  // Derived active cart states
  const activeCart = useMemo(() => {
    return (
      carts.find((c) => c.id === activeCartId) ||
      carts[0] || makeEmptyCart("default")
    );
  }, [carts, activeCartId]);

  // Switching repair tabs starts you on Parts again — carrying the previous
  // job's Repairs view over would open the next cart on an empty list.
  useEffect(() => {
    setCartTab("PARTS");
  }, [activeCartId]);

  const cart = activeCart.items;
  const customerName = activeCart.customerName;
  const vehicleNumber = activeCart.vehicleNumber;
  const mileage = activeCart.mileage || "";
  const notes = activeCart.notes || "";
  // Blank = record the sale now; a YYYY-MM-DD backdates the whole sale. Like
  // mileage and notes it belongs to the job card, so it survives leaving the
  // page and switching repair tabs instead of resetting to today.
  const saleDate = activeCart.saleDate || "";
  // How this job is being paid for. Per cart for the same reason the date is:
  // a half-entered partial payment on one repair tab must still be there after
  // a detour through another tab (or a page reload), not silently reset to
  // Full Payment.
  const paymentMode = activeCart.paymentMode || "PAID";
  const creditNote = activeCart.creditNote || "";
  const partialAmountPaid = activeCart.partialAmountPaid || "";

  // Every per-cart field is written through here, so each edit lands on the
  // active tab only and trips the debounced sync.
  const updateActiveCart = (fields) =>
    setCarts((prev) => prev.map((c) => (c.id === activeCartId ? { ...c, ...fields } : c)));

  // Persist active cart selection locally
  useEffect(() => {
    if (activeCartId) {
      localStorage.setItem("pos_active_cart_id", activeCartId);
    }
  }, [activeCartId]);

  const [loading, setLoading] = useState(false);
  const [saleSuccess, setSaleSuccess] = useState(null);

  // Alerts
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });
  const [showConfirm, setShowConfirm] = useState(false);

  // --- Vehicle Lookup State ---
  // linkedVehicle is the full CustomerVehicle registry object (including a
  // nested customer_details, which may be null) — vehicle and customer are
  // independent master data, so a vehicle can exist/be used without ever
  // being linked to a customer. selectedCustomer covers the "customer only,
  // no vehicle" sale path, where there's nothing to attach a link to.
  const [vehicleLookupStatus, setVehicleLookupStatus] = useState("idle"); // idle | searching | found | not_found
  const [linkedVehicle, setLinkedVehicle] = useState(null);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const linkedCustomer = linkedVehicle?.customer_details || selectedCustomer;
  // A cart can be linked to a customer with no vehicle at all (a walk-in
  // bringing parts, or a job whose plate isn't known yet). That's a complete
  // link, so the cart summary has to read as linked rather than as missing
  // something — the vehicle branches below all key off the plate.
  const customerOnlyLink = !vehicleNumber.trim() && Boolean(linkedCustomer);
  const [vehicleForm, setVehicleForm] = useState({ make: "", model: "" });
  const [vehicleSaving, setVehicleSaving] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  // Set when a customer is picked before any plate is known — holds them while
  // the modal asks which of their vehicles this job is for.
  const [vehicleChoiceCustomer, setVehicleChoiceCustomer] = useState(null);
  const [unlinkingCustomer, setUnlinkingCustomer] = useState(false);
  const vehicleLookupTimer = useRef(null);
  // Bumped on every lookup kicked off (typing or tab switch) so a slower,
  // now-superseded in-flight request can detect it's stale and no-op instead
  // of overwriting newer state when it eventually resolves.
  const vehicleLookupRequestRef = useRef(0);
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [focusVehicleOnOpen, setFocusVehicleOnOpen] = useState(false);
  const vehicleNumberInputRef = useRef(null);

  // Cache of vehicle_number -> { make, model } (or null if unregistered) so
  // the "Active Repairs" tab bar can show make/model for every repair tab,
  // not just the currently active one.
  const [vehicleInfoByNumber, setVehicleInfoByNumber] = useState({});

  // Same plate already on another open tab: { cartId, plate, matches } while
  // the "already has an open job" prompt is up. cartsRef lets the delayed plate
  // check see the current tabs; dismissedDupRef remembers "open another job"
  // per cart + plate so it isn't asked twice.
  const [dupPlatePrompt, setDupPlatePrompt] = useState(null);
  const cartsRef = useRef(carts);
  cartsRef.current = carts;
  const dismissedDupRef = useRef(new Set());

  const checkDuplicatePlate = (cartId, plate) => {
    const key = plateKey(plate);
    if (key.length < 3 || dismissedDupRef.current.has(`${cartId}:${key}`)) return;
    const matches = cartsRef.current.filter((c) => c.id !== cartId && plateKey(c.vehicleNumber) === key);
    if (matches.length > 0) setDupPlatePrompt({ cartId, plate, matches });
  };
  const cacheVehicleInfo = useCallback((veh, vehicle) => {
    const key = (veh || "").trim().toUpperCase();
    if (!key) return;
    setVehicleInfoByNumber((prev) => ({
      ...prev,
      [key]: { make: vehicle?.make || "", model: vehicle?.model || "" },
    }));
  }, []);

  // --- Payment Mode: PAID (full) | PARTIAL (part now, part on credit) | CREDIT (pay later) ---
  // Read off the active cart above; these write back to it.
  const setPaymentMode = (value) => updateActiveCart({ paymentMode: value });
  const setCreditNote = (value) => updateActiveCart({ creditNote: value });
  const setPartialAmountPaid = (value) => updateActiveCart({ partialAmountPaid: value });
  const isCredit = paymentMode !== "PAID";
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [focusPartialOnOpen, setFocusPartialOnOpen] = useState(false);
  const partialAmountInputRef = useRef(null);

  // Plain window.print() + CSS (see the print:hidden / print:block classes
  // in the success screen below), rather than react-to-print's iframe-based
  // approach — iOS Safari doesn't reliably scope window.print() to an
  // offscreen iframe's content and falls back to printing the whole page.
  // The page title becomes the suggested PDF name: plate, make/model and invoice no.
  const handlePrint = () => printWithTitle(billingFileName(saleSuccess, documentLabel));

  // ── Share receipt/invoice to WhatsApp ──────────────────────────────────
  // The flow itself (option chooser, phone entry, rasterising) lives in the
  // shared WhatsAppShareFlow, which Sales History reuses.
  const [saleToShare, setSaleToShare] = useState(null);
  const [whatsappSharing, setWhatsappSharing] = useState(false);


  // ── Client-side search — instant, zero network calls ──────────────────
  const filteredParts = useMemo(() => {
    if (!searchTerm.trim()) return allParts;
    const keywords = searchTerm.trim().toLowerCase().split(/\s+/);
    return allParts.filter((p) =>
      keywords.every((keyword) =>
        p.name?.toLowerCase().includes(keyword) ||
        p.part_number?.toLowerCase().includes(keyword) ||
        p.description?.toLowerCase().includes(keyword) ||
        p.brand?.toLowerCase().includes(keyword) ||
        p.compatible_vehicles?.some(
          (v) =>
            typeof v === "object" &&
            (
              (v.make?.toLowerCase() || "").includes(keyword) ||
              (v.model?.toLowerCase() || "").includes(keyword) ||
              String(v.year || "").includes(keyword)
            )
        )
      )
    );
  }, [allParts, searchTerm]);

  // Reset visible count when search term changes
  useEffect(() => {
    setVisibleCount(20);
  }, [searchTerm]);

  // 2.5 Multi-Cart Actions
  const handleAddNewCart = () => {
    const newId = "cart_" + Date.now();
    const newCart = makeEmptyCart(newId);
    // Newest first, right beside the + button — the tab strip scrolls, and the
    // repair you just opened is the one you're about to work in.
    setCarts((prev) => [newCart, ...prev]);
    setActiveCartId(newId);
    tabStripRef.current?.scrollTo({ left: 0, behavior: "smooth" });
    setAlertInfo({ type: "success", message: "New repair cart created." });
  };

  const handleDeleteCart = (cartId) => {
    const targetCart = carts.find((c) => c.id === cartId);
    if (!targetCart) return;

    if (targetCart.items.length > 0) {
      setCartToDelete(cartId);
    } else {
      executeDeleteCart(cartId);
    }
  };

  const executeDeleteCart = (cartId) => {
    setCarts((prev) => {
      const remaining = prev.filter((c) => c.id !== cartId);
      if (remaining.length === 0) {
        const newId = "cart_" + Date.now();
        setActiveCartId(newId);
        return [makeEmptyCart(newId)];
      }
      if (activeCartId === cartId) {
        setActiveCartId(remaining[0].id);
      }
      return remaining;
    });
    setCartToDelete(null);
    setAlertInfo({ type: "success", message: "Repair cart discarded." });
  };

  // Mileage/notes are per-job details — optional, entered "if available",
  // and scoped to whichever repair cart is currently active.
  const handleMileageChange = (value) => {
    updateActiveCart({ mileage: value });
    setMileageOverrideConfirmed(false);
  };
  const handleNotesChange = (value) => {
    updateActiveCart({ notes: value });
  };
  const setSaleDate = (value) => {
    updateActiveCart({ saleDate: value || "" });
  };

  // `immediate` skips the typing debounce — used when a plate is picked from
  // the suggestion list, where there's nothing left to wait for.
  const handleVehicleNumberChange = (veh, { immediate = false } = {}) => {
    const upperVeh = veh.toUpperCase();
    // Editing the plate invalidates whatever vehicle/customer was previously
    // linked to it, so clear the cart's customerName along with the lookup
    // state below — otherwise a stale name lingers after switching to an
    // unregistered/different plate.
    setCarts((prev) =>
      prev.map((c) =>
        c.id === activeCartId ? { ...c, vehicleNumber: upperVeh, customerName: "", customerId: null } : c
      )
    );
    // Reset lookup state
    setLinkedVehicle(null);
    setSelectedCustomer(null);
    setLinkPickerOpen(false);
    setVehicleChoiceCustomer(null);
    setMileageOverrideConfirmed(false);
    setVehicleForm({ make: "", model: "" });
    setVehicleLookupStatus("idle");

    // Debounce vehicle number lookup
    if (vehicleLookupTimer.current) clearTimeout(vehicleLookupTimer.current);
    // Invalidate any lookup already in flight for a previous plate number —
    // cancelling the timer above only stops ones that hadn't fired yet; this
    // guards against a slower request resolving after a newer edit and
    // clobbering the current (correct) state with stale results.
    const requestId = ++vehicleLookupRequestRef.current;
    const cartIdAtEdit = activeCartId;
    if (upperVeh.length >= 3) {
      setVehicleLookupStatus("searching");
      vehicleLookupTimer.current = setTimeout(async () => {
        // Once the plate has settled, warn if another tab already has it.
        if (vehicleLookupRequestRef.current === requestId) checkDuplicatePlate(cartIdAtEdit, upperVeh);
        try {
          const result = await lookupVehicle(upperVeh);
          if (vehicleLookupRequestRef.current !== requestId) return; // superseded by a newer edit
          if (result.found) {
            setLinkedVehicle(result.vehicle);
            cacheVehicleInfo(upperVeh, result.vehicle);
            setVehicleLookupStatus("found");
            // Auto-fill customer name if this vehicle already has a linked customer
            if (result.vehicle.customer_details) {
              setCarts((prev) =>
                prev.map((c) =>
                  c.id === activeCartId
                    ? { ...c, ...cartCustomerFields(result.vehicle.customer_details) }
                    : c
                )
              );
            }
          } else {
            setVehicleLookupStatus("not_found");
          }
        } catch {
          if (vehicleLookupRequestRef.current === requestId) setVehicleLookupStatus("idle");
        }
      }, immediate ? 0 : 600);
    }
  };

  // Register the current (unregistered) plate as a new standalone vehicle —
  // independent master data, no customer required. Linking one is a
  // separate, optional step (see handleCustomerSelected below).
  const handleSaveVehicle = async () => {
    setVehicleSaving(true);
    try {
      const payload = { vehicle_number: vehicleNumber.trim() };
      if (vehicleForm.make.trim()) payload.make = vehicleForm.make.trim();
      if (vehicleForm.model.trim()) payload.model = vehicleForm.model.trim();
      const newVehicle = await createCustomerVehicle(payload);
      setLinkedVehicle(newVehicle);
      cacheVehicleInfo(vehicleNumber, newVehicle);
      setVehicleLookupStatus("found");
      setAlertInfo({ type: "success", message: `${newVehicle.vehicle_number} added to the vehicle registry!` });
    } catch (err) {
      setAlertInfo({ type: "error", message: err.response?.data?.vehicle_number?.[0] || "Failed to save vehicle." });
    } finally {
      setVehicleSaving(false);
    }
  };

  // Leave POS for this vehicle's entry in the registry, where it can be
  // edited, re-linked or its history read. The Vehicles page has no per-vehicle
  // route — it seeds its search box from router state, the same way
  // CustomerPage opens one — and a single match renders the full card.
  const handleOpenVehiclePage = async () => {
    const plate = (linkedVehicle?.vehicle_number || vehicleNumber).trim();
    if (!plate) return;
    setVehicleModalOpen(false);
    // Cart changes sync on a 500ms debounce whose timer this unmount would
    // cancel, so a mileage or note typed seconds ago has to be flushed first.
    try {
      await syncActiveCarts(carts.map(toCartPayload));
    } catch (error) {
      console.error("Failed to sync carts before leaving POS", error);
    }
    navigate("/vehicles", { state: { search: plate } });
  };

  // The customer's own page, for their other vehicles, contact details and
  // purchase history. Searched by phone where there is one — it identifies a
  // person far better than a name — and by the bare name otherwise, never the
  // display name, since the stored name carries no honorific to match against.
  const handleOpenCustomerPage = async () => {
    const term = (linkedCustomer?.phone || linkedCustomer?.name || "").trim();
    if (!term) return;
    setVehicleModalOpen(false);
    try {
      await syncActiveCarts(carts.map(toCartPayload));
    } catch (error) {
      console.error("Failed to sync carts before leaving POS", error);
    }
    navigate("/customers", { state: { search: term, from: { label: "POS", path: "/pos" } } });
  };

  // Link (or, if there's no vehicle yet, simply select) a customer — chosen
  // via the shared CustomerLinkPicker, which handles searching existing
  // customers or creating a new one.
  const handleCustomerSelected = async (customer) => {
    try {
      if (linkedVehicle) {
        setLinkedVehicle(await updateCustomerVehicle(linkedVehicle.id, { customer: customer.id }));
        setCarts((prev) =>
          prev.map((c) => (c.id === activeCartId ? { ...c, ...cartCustomerFields(customer) } : c))
        );
      } else if (customer.vehicles?.length) {
        // Known customer, no plate yet — ask which of their vehicles this job
        // is for rather than guessing. Their vehicles already came down with
        // the customer search, so this costs no extra request.
        setVehicleChoiceCustomer(customer);
        return;
      } else {
        // Customer-only path (no vehicle): stamp the real id + details onto
        // the cart itself so this link survives a tab switch or reload —
        // selectedCustomer alone is transient state.
        setSelectedCustomer(customer);
        setCarts((prev) =>
          prev.map((c) =>
            c.id === activeCartId
              ? { ...c, ...cartCustomerFields(customer), customerDetails: customer }
              : c
          )
        );
      }
      setLinkPickerOpen(false);
    } catch {
      setAlertInfo({ type: "error", message: "Failed to link customer." });
    }
  };

  // A vehicle picked out of the customer's own list. It arrives from
  // CustomerSerializer.vehicles, which is the same shape lookupVehicle returns
  // and already carries customer_details — so linkedCustomer lights up from it
  // with no extra request, and no PATCH, since the FK already exists.
  const handleVehicleChosenForCustomer = (customer, vehicle) => {
    const plate = (vehicle.vehicle_number || "").toUpperCase();
    setLinkedVehicle(vehicle);
    setVehicleLookupStatus("found");
    cacheVehicleInfo(plate, vehicle);
    setSelectedCustomer(null);
    setCarts((prev) =>
      prev.map((c) =>
        c.id === activeCartId ? { ...c, vehicleNumber: plate, ...cartCustomerFields(customer) } : c
      )
    );
    setVehicleChoiceCustomer(null);
    setLinkPickerOpen(false);
  };

  // "No specific vehicle" — fall through to the customer-only path, the only
  // branch that persists a customer without a plate.
  const handleCustomerWithoutVehicle = (customer) => {
    setSelectedCustomer(customer);
    setCarts((prev) =>
      prev.map((c) =>
        c.id === activeCartId
          ? { ...c, ...cartCustomerFields(customer), customerDetails: customer }
          : c
      )
    );
    setVehicleChoiceCustomer(null);
    setLinkPickerOpen(false);
  };

  const handleUnlinkCustomer = async () => {
    setUnlinkingCustomer(true);
    try {
      if (linkedVehicle) {
        setLinkedVehicle(await updateCustomerVehicle(linkedVehicle.id, { customer: null }));
        setCarts((prev) =>
          prev.map((c) => (c.id === activeCartId ? { ...c, customerName: "", customerId: null } : c))
        );
      } else {
        setSelectedCustomer(null);
        setCarts((prev) =>
          prev.map((c) =>
            c.id === activeCartId ? { ...c, customerName: "", customerId: null, customerDetails: null } : c
          )
        );
      }
    } catch {
      setAlertInfo({ type: "error", message: "Failed to unlink customer." });
    } finally {
      setUnlinkingCustomer(false);
    }
  };

  // Re-resolve the vehicle/customer link for whichever cart becomes active
  // (each cart keeps its own vehicleNumber, but the lookup result was only
  // ever held in this shared state, so switching tabs used to wipe it).
  useEffect(() => {
    setVehicleModalOpen(false);
    setLinkPickerOpen(false);
    setVehicleChoiceCustomer(null);
    setVehicleForm({ make: "", model: "" });
    // Nothing to reset for the date, payment mode, partial amount or credit
    // note — they're the cart's own, so switching to a tab has to show that
    // tab's values rather than clearing them. Only the modal itself closes.
    setPaymentModalOpen(false);

    setLinkedVehicle(null);
    // Restore a customer-only link (no vehicle) from the cart itself — this
    // is what makes that link survive a tab switch or a full page reload,
    // instead of only ever living in this transient state.
    setSelectedCustomer(activeCart.customerDetails || null);
    setMileageOverrideConfirmed(false);
    if (vehicleLookupTimer.current) clearTimeout(vehicleLookupTimer.current);
    // Invalidate any lookup still in flight from before the switch (e.g. one
    // kicked off by typing on the previous cart) so its stale result can't
    // bleed into whichever cart is now displayed.
    const requestId = ++vehicleLookupRequestRef.current;

    const veh = vehicleNumber.trim().toUpperCase();
    if (veh.length >= 3) {
      setVehicleLookupStatus("searching");
      lookupVehicle(veh)
        .then((result) => {
          if (vehicleLookupRequestRef.current !== requestId) return;
          if (result.found) {
            setLinkedVehicle(result.vehicle);
            cacheVehicleInfo(veh, result.vehicle);
            setVehicleLookupStatus("found");
            // The lookup is the freshest view of who owns this vehicle, so it
            // also settles the cart's stored copy — otherwise a customer
            // renamed while this page was open keeps the old name on the
            // repair tab, and the debounced sync writes it back over the row
            // the server already corrected.
            const owner = result.vehicle.customer_details;
            if (owner) {
              const fresh = cartCustomerFields(owner);
              setCarts((prev) =>
                prev.map((c) =>
                  c.id === activeCartId &&
                  (c.customerName !== fresh.customerName || c.customerId !== fresh.customerId)
                    ? { ...c, ...fresh }
                    : c
                )
              );
            }
          } else {
            setVehicleLookupStatus("not_found");
          }
        })
        .catch(() => {
          if (vehicleLookupRequestRef.current === requestId) setVehicleLookupStatus("idle");
        });
    } else {
      setVehicleLookupStatus("idle");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCartId]);

  // Resolve make/model for every repair tab's vehicle number (not just the
  // active one) so the "Active Repairs" bar can show it for all tabs.
  const cartVehicleNumbers = carts.map((c) => (c.vehicleNumber || "").trim().toUpperCase()).join("|");
  useEffect(() => {
    let ignore = false;
    const numbers = Array.from(new Set(cartVehicleNumbers.split("|").filter((v) => v.length >= 3)));
    const missing = numbers.filter((v) => !(v in vehicleInfoByNumber));
    missing.forEach((veh) => {
      lookupVehicle(veh)
        .then((result) => {
          if (ignore) return;
          setVehicleInfoByNumber((prev) =>
            veh in prev ? prev : { ...prev, [veh]: result.found ? { make: result.vehicle?.make || "", model: result.vehicle?.model || "" } : null }
          );
        })
        .catch(() => {
          if (!ignore) {
            setVehicleInfoByNumber((prev) => (veh in prev ? prev : { ...prev, [veh]: null }));
          }
        });
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartVehicleNumbers]);

  // Focus the Vehicle No. field once the modal opens in response to the
  // Complete Sale required-field guard (see handleCheckout).
  useEffect(() => {
    if (vehicleModalOpen && focusVehicleOnOpen) {
      const t = setTimeout(() => vehicleNumberInputRef.current?.focus(), 50);
      setFocusVehicleOnOpen(false);
      return () => clearTimeout(t);
    }
  }, [vehicleModalOpen, focusVehicleOnOpen]);

  // Focus the partial-amount field once the Payment modal opens in response
  // to the Complete Sale required-field guard (see handleCheckout).
  useEffect(() => {
    if (paymentModalOpen && focusPartialOnOpen) {
      const t = setTimeout(() => partialAmountInputRef.current?.focus(), 50);
      setFocusPartialOnOpen(false);
      return () => clearTimeout(t);
    }
  }, [paymentModalOpen, focusPartialOnOpen]);

  // 3. Add to Cart
  const addToCart = useCallback((part) => {
    setCarts((prevCarts) => {
      return prevCarts.map((c) => {
        if (c.id !== activeCartId) return c;

        const prevCart = c.items;
        const existingItem = prevCart.find((item) => item.id === part.id);

        let newItems;
        if (existingItem) {
          if (existingItem.quantity + 1 > part.stock_qty) {
            setAlertInfo({
              type: "error",
              message: `Not enough stock! Only ${part.stock_qty} available.`,
            });
            return c;
          }
          newItems = prevCart.map((item) =>
            item.id === part.id ? { ...item, quantity: item.quantity + 1 } : item
          );
        } else {
          if (part.stock_qty < 1) {
            setAlertInfo({ type: "error", message: "Item is Out of Stock!" });
            return c;
          }
          newItems = [
            {
              ...part,
              list_price: part.sell_price,
              quantity: 1,
              discountAmount: 0,
              discountPercentInput: "",
            },
            ...prevCart,
          ];
        }
        return { ...c, items: newItems };
      });
    });
    // Keep the panel on the half the cashier just added to.
    setCartTab("PARTS");
  }, [activeCartId]);

  // Tapping a tile: an out-of-stock part with an in-stock compatible part
  // offers the alternatives instead of just the "Out of Stock" error.
  const handleTileClick = useCallback(
    (part) => {
      if (part.stock_qty < 1 && alternativesFor(part).some((a) => a.stock_qty > 0)) {
        setAlternativesPart(part);
        return;
      }
      addToCart(part);
    },
    [alternativesFor, addToCart]
  );

  // 3.5 Add (or edit) a Repair/Labor line item — priced by hand, not tied to
  // the Part catalog or stock. Shaped with the same field names (name/
  // sell_price/quantity/discountAmount/discountPercentInput) a Part-spread
  // cart item already has, so quantity/discount handling and totals work
  // unchanged. When editItemId is set (editing an existing line via the
  // pencil button) the item is updated in place instead of prepended.
  const handleAddLaborItem = (description, price, cost, editItemId, pricePending = false) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;

        if (editItemId) {
          const newItems = c.items.map((item) => {
            if (item.id !== editItemId) return item;
            const newPrice = parseFloat(price) || 0;
            let discountAmount = item.discountAmount || 0;
            if (discountAmount > newPrice) discountAmount = newPrice;
            return {
              ...item,
              name: description,
              sell_price: newPrice,
              cost: parseFloat(cost) || 0,
              price_pending: !!pricePending,
              discountAmount,
            };
          });
          return { ...c, items: newItems };
        }

        const newItem = {
          // Random suffix, not just the clock: adding several repairs by
          // clicking suggestions in quick succession can land two in the same
          // millisecond, and a duplicate id silently merges the cart rows.
          id: `labor_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          item_type: "LABOR",
          name: description,
          sell_price: parseFloat(price) || 0,
          cost: parseFloat(cost) || 0,
          price_pending: !!pricePending,
          quantity: 1,
          discountAmount: 0,
          discountPercentInput: "",
        };
        return { ...c, items: [newItem, ...c.items] };
      })
    );
    setLaborModalOpen(false);
    setEditingLaborItem(null);
    setLaborPrefill("");
    closeLaborSearch();
    // Show the line that was just added/edited rather than leaving the
    // cashier on the Parts tab wondering whether it registered.
    setCartTab("LABOR");
  };

  // Add or edit an outside part (bought in for this job, not stocked).
  const handleSaveOutsidePart = (fields, editItemId) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;
        if (editItemId) {
          return {
            ...c,
            items: c.items.map((item) => {
              if (item.id !== editItemId) return item;
              const discountAmount = Math.min(parseFloat(item.discountAmount) || 0, fields.sell_price);
              return { ...item, ...fields, discountAmount, discountPercentInput: undefined };
            }),
          };
        }
        const newItem = {
          id: `outside_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          item_type: "OUTSIDE",
          ...fields,
          discountAmount: 0,
          discountPercentInput: "",
        };
        return { ...c, items: [newItem, ...c.items] };
      })
    );
    setOutsideModalOpen(false);
    setEditingOutsideItem(null);
    setCartTab("PARTS");
  };

  const handleOpenEditLabor = (item) => {
    setEditingLaborItem(item);
    setLaborModalOpen(true);
  };

  // 4. Remove from Cart
  const removeFromCart = (id) => {
    setCarts((prev) =>
      prev.map((c) =>
        c.id === activeCartId
          ? { ...c, items: c.items.filter((item) => item.id !== id) }
          : c
      )
    );
  };

  const handleConfirmRemoveItem = () => {
    if (itemToRemove) removeFromCart(itemToRemove.id);
    setItemToRemove(null);
  };

  // 5. Update Quantity
  const updateQuantity = (id, delta) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;

        const newItems = c.items.map((item) => {
          if (item.id === id) {
            const newQty = item.quantity + delta;
            if (item.item_type !== "OUTSIDE" && newQty > item.stock_qty) {
              setAlertInfo({
                type: "error",
                message: `Max stock is ${item.stock_qty}`,
              });
              return item;
            }
            return newQty > 0 ? { ...item, quantity: newQty } : item;
          }
          return item;
        });
        return { ...c, items: newItems };
      })
    );
  };

  // 5.5 Update Discount Amount
  const updateDiscountAmount = (id, amountStr) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;

        const newItems = c.items.map((item) => {
          if (item.id === id) {
            if (amountStr === "") {
              return {
                ...item,
                discountAmount: 0,
                discountPercentInput: "",
              };
            }

            let amount = parseFloat(amountStr);
            if (isNaN(amount)) amount = 0;
            if (amount < 0) amount = 0;

            const sellPrice = parseFloat(item.sell_price || 0);
            if (amount > sellPrice) amount = sellPrice;

            const percent = sellPrice > 0 ? (amount / sellPrice) * 100 : 0;

            return {
              ...item,
              discountAmount: amount,
              discountPercentInput: parseFloat(percent.toFixed(2)).toString(),
            };
          }
          return item;
        });
        return { ...c, items: newItems };
      })
    );
  };

  // 5.54 Refresh a part line from the inventory: picks up a price (or cost /
  // minimum price) changed after the part was carted. Quantity is kept; a
  // rupee discount is kept (capped at the new price) and its % recalculated.
  // A price raised by hand for this sale is replaced by the catalog price.
  const [refreshingLineId, setRefreshingLineId] = useState(null);
  const latestPartById = useMemo(() => {
    const map = new Map();
    allParts.forEach((p) => map.set(p.id, p));
    return map;
  }, [allParts]);
  const refreshCartLine = async (item) => {
    setRefreshingLineId(item.id);
    let fresh = null;
    try {
      // Straight from the server, so a change made on another device counts too.
      const found = await fetchParts({ search: item.part_number });
      fresh = (Array.isArray(found) ? found : found?.results || []).find((p) => p.id === item.id) || null;
    } catch {
      fresh = latestPartById.get(item.id) || null;
    }
    setRefreshingLineId(null);
    if (!fresh) {
      setAlertInfo({ type: "error", message: `${item.name} is no longer in the inventory.` });
      return;
    }
    const oldPrice = parseFloat(item.sell_price) || 0;
    const newPrice = parseFloat(fresh.sell_price) || 0;
    setCarts((prev) =>
      prev.map((c) => {
        if (!c.items.some((i) => i.id === item.id && i.item_type !== "LABOR" && i.item_type !== "OUTSIDE")) return c;
        return {
          ...c,
          items: c.items.map((line) => {
            if (line.id !== item.id || line.item_type === "LABOR" || line.item_type === "OUTSIDE") return line;
            const discountAmount = Math.min(parseFloat(line.discountAmount) || 0, newPrice);
            return {
              ...line,
              ...fresh,
              list_price: fresh.sell_price,
              quantity: line.quantity,
              discountAmount,
              discountPercentInput:
                discountAmount > 0 && newPrice > 0
                  ? parseFloat(((discountAmount / newPrice) * 100).toFixed(2)).toString()
                  : "",
            };
          }),
        };
      })
    );
    invalidateParts();
    const stockNote =
      item.quantity > fresh.stock_qty ? ` Only ${fresh.stock_qty} in stock now.` : "";
    setAlertInfo(
      oldPrice === newPrice
        ? { type: "success", message: `${item.name} is already at the latest price (LKR ${newPrice.toLocaleString()}).${stockNote}` }
        : {
            type: "success",
            message: `${item.name} updated: LKR ${oldPrice.toLocaleString()} → LKR ${newPrice.toLocaleString()}.${stockNote}`,
          }
    );
  };

  // 5.55 Raise a part line's unit price for this sale only. The catalog
  // price is kept on the line as list_price; an existing rupee discount is
  // kept and its percent recalculated against the new price.
  const updateUnitPrice = (id, newPrice) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;
        const newItems = c.items.map((item) => {
          if (item.id !== id) return item;
          const listPrice = cartLineListPrice(item);
          const price = Math.max(newPrice, listPrice);
          let discountAmount = parseFloat(item.discountAmount) || 0;
          if (discountAmount > price) discountAmount = price;
          return {
            ...item,
            list_price: item.list_price ?? item.sell_price,
            sell_price: price,
            discountAmount,
            discountPercentInput:
              discountAmount > 0 && price > 0
                ? parseFloat(((discountAmount / price) * 100).toFixed(2)).toString()
                : "",
          };
        });
        return { ...c, items: newItems };
      })
    );
  };

  // 5.6 Update Discount Percent
  const updateDiscountPercent = (id, percentStr) => {
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCartId) return c;

        const newItems = c.items.map((item) => {
          if (item.id === id) {
            if (percentStr === "") {
              return {
                ...item,
                discountAmount: 0,
                discountPercentInput: "",
              };
            }

            let percent = parseFloat(percentStr);
            if (isNaN(percent)) percent = 0;
            if (percent < 0) percent = 0;
            if (percent > 100) percent = 100;

            const sellPrice = parseFloat(item.sell_price || 0);
            let amount = (percent / 100) * sellPrice;
            amount = Math.round(amount * 100) / 100;

            return {
              ...item,
              discountAmount: amount,
              discountPercentInput: percentStr,
            };
          }
          return item;
        });
        return { ...c, items: newItems };
      })
    );
  };

  const handleClearCartRequest = () => {
    if (cart.length === 0) return;
    setShowConfirm(true);
  };

  const executeClearCart = () => {
    // A cleared tab is a fresh job, so it gets a fresh id — the server then
    // stamps a new creation date instead of keeping the old job's.
    const newId = "cart_" + Date.now();
    setCarts((prev) =>
      prev.map((c) =>
        c.id === activeCartId
          ? {
              ...c,
              id: newId,
              createdAt: serverNow().toISOString(),
              customerName: "",
              vehicleNumber: "",
              items: [],
              mileage: "",
              notes: "",
              saleDate: localToday(),
            }
          : c
      )
    );
    setActiveCartId(newId);
    setShowConfirm(false);
    setAlertInfo({ type: "success", message: "Cart cleared successfully." });
  };

  // 6. Calculate Totals (Visual Only) - Memoized
  // How many of each part are already in the active cart, so every product
  // card can show its own count badge without scanning the cart per card.
  const cartQtyByPartId = useMemo(() => {
    const map = {};
    cart.forEach((item) => {
      map[item.id] = (map[item.id] || 0) + item.quantity;
    });
    return map;
  }, [cart]);

  const totalAmount = useMemo(() => {
    return cart.reduce((sum, item) => {
      const originalPrice = parseFloat(item.sell_price) || 0;
      const discountVal = parseFloat(item.discountAmount) || 0;
      const finalPrice = originalPrice - discountVal;
      return sum + finalPrice * item.quantity;
    }, 0);
  }, [cart]);

  // A partial payment splits the bill in two, and the footer shows both
  // halves. Clamped to the bill so a mid-typed amount can't render a negative
  // balance or a "paid" figure larger than the sale.
  const paidNowAmount = Math.min(Math.max(parseFloat(partialAmountPaid) || 0, 0), totalAmount);
  const partialBalanceDue = totalAmount - paidNowAmount;

  const totalItems = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.quantity, 0);
  }, [cart]);

  // The two halves the cart panel tabs between. Line order within each is the
  // cart's own (newest first), so switching tabs never reshuffles anything.
  const partLines = useMemo(
    () => cart.filter((item) => item.item_type !== "LABOR"),
    [cart]
  );
  const laborLines = useMemo(
    () => cart.filter((item) => item.item_type === "LABOR"),
    [cart]
  );
  // Repairs added with "price pending" — they block checkout until priced.
  const pendingPriceLines = useMemo(
    () => laborLines.filter((item) => item.price_pending),
    [laborLines]
  );
  const laborWords = useMemo(() => queryWords(laborQuery), [laborQuery]);
  const filteredLaborLines = useMemo(
    () => (laborWords.length ? laborLines.filter((item) => matchesRepairQuery(item.name, laborWords)) : laborLines),
    [laborLines, laborWords]
  );
  const laborFiltering = cartTab === "LABOR" && laborWords.length > 0;
  const visibleCartLines = cartTab === "LABOR" ? filteredLaborLines : partLines;

  const sectionTotal = useCallback(
    (lines) =>
      lines.reduce((sum, item) => {
        const originalPrice = parseFloat(item.sell_price) || 0;
        const discountVal = parseFloat(item.discountAmount) || 0;
        return sum + (originalPrice - discountVal) * item.quantity;
      }, 0),
    []
  );

  // Live catalogue rows keyed by part id, so a cart line's discount allowance
  // reflects the part's current minimum selling price rather than whatever was
  // snapshotted into the cart.
  const partsById = useMemo(() => {
    const map = {};
    allParts.forEach((p) => { map[p.id] = p; });
    return map;
  }, [allParts]);

  const cartLineMaxDiscount = useCallback(
    (item) => maxUnitDiscount(item, partsById[item.id]),
    [partsById]
  );

  // Lines discounted past the part's minimum selling price. Surfaced above the
  // checkout button as a warning — the sale still goes through, so a manager
  // can approve a deeper cut without anything being unblocked first.
  const overLimitLines = useMemo(
    () =>
      cart.filter((item) =>
        isOverDiscountLimit(parseFloat(item.discountAmount) || 0, cartLineMaxDiscount(item))
      ),
    [cart, cartLineMaxDiscount]
  );

  const vehicleLabel = useMemo(
    () => [linkedVehicle?.make, linkedVehicle?.model].filter(Boolean).join(" "),
    [linkedVehicle]
  );

  // 7. Checkout Logic (The Critical Part)
  // Entry point for the "Complete Sale" button. A cart with no vehicle or
  // customer linked (e.g. a walk-in bringing in just parts) is allowed to
  // check out — we just confirm that's intentional first, rather than
  // blocking it outright.
  const handleCheckout = () => {
    if (cart.length === 0) {
      setAlertInfo({
        type: "error",
        message: "Cart is empty. Add items first.",
      });
      return;
    }
    if (pendingPriceLines.length > 0) {
      setCartTab("LABOR");
      setAlertInfo({
        type: "error",
        message: `${pendingPriceLines.length} ${pendingPriceLines.length === 1 ? "repair still needs" : "repairs still need"} a price before the sale can be completed: ${pendingPriceLines.map((i) => i.name).join(", ")}.`,
      });
      return;
    }
    const enteredMileage = mileage ? parseInt(mileage, 10) : null;
    const lastMileage = linkedVehicle?.current_mileage;
    if (
      !mileageOverrideConfirmed &&
      enteredMileage != null &&
      lastMileage != null &&
      enteredMileage < lastMileage
    ) {
      setShowMileageWarning(true);
      return;
    }
    if (!customerName) {
      setShowNoCustomerConfirm(true);
      return;
    }
    proceedCheckout();
  };

  const handleConfirmMileageWarning = () => {
    setShowMileageWarning(false);
    setMileageOverrideConfirmed(true);
    if (!customerName) {
      setShowNoCustomerConfirm(true);
    } else {
      proceedCheckout(true);
    }
  };

  const handleConfirmNoCustomerCheckout = () => {
    setShowNoCustomerConfirm(false);
    proceedCheckout(mileageOverrideConfirmed);
  };

  // Payment method prompt: proceedCheckout validates and, when money is taken
  // now, opens it; submitSale sends the sale with the chosen method.
  const [methodPrompt, setMethodPrompt] = useState(null); // { forceMileageUpdate, amount, partial }

  const proceedCheckout = (forceMileageUpdate = false) => {
    let partialPaidNow = 0;
    if (paymentMode === "PARTIAL") {
      partialPaidNow = parseFloat(partialAmountPaid);
      if (!partialAmountPaid || isNaN(partialPaidNow) || partialPaidNow <= 0 || partialPaidNow >= totalAmount) {
        setAlertInfo({
          type: "error",
          message: "Enter a valid amount received now — greater than 0 and less than the total.",
        });
        setPaymentModalOpen(true);
        setFocusPartialOnOpen(true);
        return;
      }
    }

    if (paymentMode === "CREDIT") {
      submitSale(forceMileageUpdate, {});
      return;
    }
    setMethodPrompt({
      forceMileageUpdate,
      amount: paymentMode === "PARTIAL" ? partialPaidNow : totalAmount,
      partial: paymentMode === "PARTIAL",
    });
  };

  const submitSale = async (forceMileageUpdate, paymentInfo) => {
    const partialPaidNow = paymentMode === "PARTIAL" ? parseFloat(partialAmountPaid) : 0;
    setLoading(true);

    const fallbackCustomerName = vehicleLabel || vehicleNumber || "Walk-in Customer";

    const salePayload = {
      // The cart's copy of the name can predate a rename; the linked customer
      // record is who they are now, and that's what gets printed.
      customer_name: linkedCustomer
        ? customerDisplayName(linkedCustomer)
        : customerName || fallbackCustomerName,
      vehicle_number: vehicleNumber,
      mileage: mileage ? parseInt(mileage) : null,
      force_mileage_update: forceMileageUpdate,
      notes: notes.trim(),
      ...(linkedCustomer ? { customer: linkedCustomer.id } : {}),
      payment_status: paymentMode,
      ...(saleDate ? { created_at: saleDate } : {}),
      ...(isCredit ? { credit_note: creditNote.trim() } : {}),
      ...(paymentMode === "PARTIAL" ? { amount_paid: partialPaidNow } : {}),
      ...paymentInfo,
      // A reversed sale being redone keeps its invoice number.
      ...(activeCart.originalSaleId ? { original_sale_id: activeCart.originalSaleId } : {}),
      items: cart.map((item) => {
        const originalPrice = parseFloat(item.sell_price) || 0;
        const discountAmount = parseFloat(item.discountAmount) || 0;

        if (item.item_type === "LABOR") {
          return {
            item_type: "LABOR",
            description: item.name,
            quantity: parseInt(item.quantity),
            unit_price: originalPrice,
            unit_cost: parseFloat(item.cost) || 0,
            price_pending: !!item.price_pending,
            discount: discountAmount,
          };
        }

        if (item.item_type === "OUTSIDE") {
          return {
            item_type: "OUTSIDE",
            description: item.name,
            quantity: parseInt(item.quantity),
            unit_price: originalPrice,
            unit_cost: parseFloat(item.buy_price) || 0,
            discount: discountAmount,
            warranty: item.warranty || 0,
          };
        }

        return {
          item_type: "PART",
          part_id: item.id,
          quantity: parseInt(item.quantity),
          unit_price: originalPrice,
          list_price: cartLineListPrice(item),
          discount: discountAmount,
          warranty: item.warranty || 0,
        };
      }),
    };

    console.log("🚀 Sending Sale Payload:", salePayload);

    try {
      const result = await createSale(salePayload);
      setMethodPrompt(null);

      const enrichedItems = result.items.map((saleItem) => {
        const partId = saleItem.part || saleItem.part_id;
        const originalPart = allParts.find((p) => p.id === partId);
        return {
          ...saleItem,
          part_number: originalPart ? originalPart.part_number : "",
          part_name: originalPart
            ? originalPart.name
            : saleItem.part_name || "Unknown",
        };
      });

      // Capture the customer's phone now — linkedCustomer is about to be reset
      // to the next active cart's customer as soon as activeCartId changes below.
      const enrichedSale = { ...result, items: enrichedItems, customer_phone: linkedCustomer?.phone || result.customer_phone || null };
      setSaleSuccess(enrichedSale);

      setCarts((prev) => {
        const remaining = prev.filter((c) => c.id !== activeCartId);
        if (remaining.length === 0) {
          const newId = "cart_" + Date.now();
          setActiveCartId(newId);
          return [makeEmptyCart(newId)];
        } else {
          setActiveCartId(remaining[0].id);
          return remaining;
        }
      });

      // Invalidate cache so stock levels update across all pages
      invalidateParts();

      setAlertInfo({
        type: "success",
        message:
          paymentMode === "CREDIT"
            ? "Sale completed and recorded as Credit (Pay Later)."
            : paymentMode === "PARTIAL"
              ? "Sale completed with a partial payment. Balance recorded as due."
              : "Sale completed successfully!",
      });
    } catch (error) {
      console.error("Sale Error:", error);
      setMethodPrompt(null);
      const serverMessage =
        error.response?.data?.error || "Connection to server failed.";
      setAlertInfo({ type: "error", message: `Sale Failed: ${serverMessage}` });
    }
    setLoading(false);
  };

  // --- MAIN LAYOUT DATA ---
  // While searching, each match is followed by its compatible parts, shown
  // as such on the tile.
  const partEntries = useMemo(
    () =>
      searchTerm.trim()
        ? withCompatibleParts(filteredParts)
        : filteredParts.map((part) => ({ part, compatibleWith: null })),
    [filteredParts, searchTerm, withCompatibleParts]
  );

  const visibleParts = useMemo(() => {
    return partEntries.slice(0, visibleCount);
  }, [partEntries, visibleCount]);

  // --- MAIN LAYOUT & SUCCESS SCREEN ---
  const successDue = saleSuccess
    ? parseFloat(saleSuccess.total_amount) - parseFloat(saleSuccess.amount_paid || 0)
    : 0;

  // Repair tabs live inside the products column so the cart panel can run
  // the full height of the screen; on mobile (where the two panels are
  // swapped views rather than side by side) it stays above both.
  const activeRepairsBar = (
        <div className="bg-white border-b border-gray-200 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 z-30 shadow-sm shrink-0">
          <div className="flex items-center gap-2">
            <div className="bg-red-50 text-red-600 p-1.5 rounded-lg">
              <Car size={20} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-gray-800 text-sm tracking-tight leading-none">Active Repairs</h1>
                <button
                  onClick={refreshCarts}
                  disabled={cartsLoading}
                  className="text-gray-400 hover:text-red-600 p-0.5 rounded-full hover:bg-gray-100 transition-colors"
                  title="Sync Repairs with Database"
                >
                  <RefreshCw size={12} className={cartsLoading ? "animate-spin" : ""} />
                </button>
              </div>
              <span className="text-[10px] text-gray-400 font-semibold">{carts.length} ongoing repair{carts.length > 1 ? 's' : ''}</span>
            </div>
          </div>

          {/* Scrollable Cart Tabs */}
          <div
            ref={tabStripRef}
            className="flex items-center gap-2 overflow-x-auto scrollbar-none flex-1 max-w-full sm:max-w-[75%] md:max-w-[80%] pb-1 sm:pb-0"
          >
            {/* Add New Cart Button — leads the strip, so new repairs land beside it */}
            <button
              onClick={handleAddNewCart}
              className="flex items-center justify-center p-2 rounded-xl border border-dashed border-gray-300 hover:border-gray-500 text-gray-500 hover:text-gray-700 bg-gray-50 hover:bg-gray-100 active:scale-95 transition-all shrink-0 w-8 h-8"
              title="Add New Cart/Repair"
            >
              <Plus size={16} />
            </button>

            {carts.map((c, index) => {
              const isActive = c.id === activeCartId;
              const displayName = c.vehicleNumber
                ? c.vehicleNumber
                // Counted from the far end: the list is newest-first, so the
                // oldest repair keeps the number it was given.
                : (c.customerName ? c.customerName : `Repair ${carts.length - index}`);
              const cartVehicleInfo = c.vehicleNumber
                ? vehicleInfoByNumber[c.vehicleNumber.trim().toUpperCase()]
                : null;
              const subText = c.vehicleNumber && cartVehicleInfo
                ? [cartVehicleInfo.make, cartVehicleInfo.model].filter(Boolean).join(" ")
                : "";

              return (
                <div
                  key={c.id}
                  onClick={() => setActiveCartId(c.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border-2 transition-all duration-200 shrink-0 cursor-pointer select-none relative group ${isActive
                      ? "bg-red-50 border-red-500 text-red-700 shadow-sm"
                      : "bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 hover:border-gray-300"
                    }`}
                >
                  <Car size={13} className={isActive ? "text-red-500" : "text-gray-400"} />
                  <div className="flex flex-col text-left">
                    <span className="text-xs font-bold whitespace-nowrap leading-none">
                      {displayName}
                    </span>
                    {(subText || c.createdAt) && (
                      <span
                        className="text-[9px] text-gray-400 font-medium whitespace-nowrap leading-none mt-1"
                        title={c.createdAt ? `Job opened ${openedFull(c.createdAt)}` : undefined}
                      >
                        {subText}
                        {subText && c.createdAt && " · "}
                        {c.createdAt && (
                          // Left open more than a day — worth a second look.
                          <span className={dayDiff(c.createdAt) >= 2 ? "text-amber-600 font-bold" : ""}>
                            {openedAgo(c.createdAt)}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {c.items.length > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold leading-none ${isActive ? "bg-red-200 text-red-800" : "bg-gray-200 text-gray-700"
                      }`}>
                      {c.items.length}
                    </span>
                  )}
                  {/* Delete Cart button - show only if we have more than 1 cart */}
                  {carts.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCart(c.id);
                      }}
                      className="text-gray-400 hover:text-red-600 p-0.5 rounded-full hover:bg-gray-200 transition-colors ml-1 shrink-0"
                      title="Delete Cart"
                    >
                      <XCircle size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
  );

  // The sale's controls (vehicle/customer, payment, total and
  // Complete Sale). On desktop (`wide`) they sit in a bar under the product
  // grid so the cart panel is left entirely to the item list; on mobile they
  // stay at the bottom of the cart view, where the products aren't visible.
  const renderCartActions = (wide) => {
    const vehicleButton = (
              <button
                type="button"
                onClick={() => setVehicleModalOpen(true)}
                className={`w-full h-full flex items-center gap-2 rounded-lg px-2.5 py-2 border text-left transition-colors ${vehicleLookupStatus === "found"
                    ? linkedCustomer ? "bg-green-50 border-green-200 hover:bg-green-100" : "bg-gray-50 border-gray-200 hover:bg-gray-100"
                    : vehicleLookupStatus === "not_found"
                      ? "bg-red-50 border-red-200 hover:bg-red-100"
                      : vehicleNumber.trim()
                        ? "bg-gray-50 border-gray-200 hover:bg-gray-100"
                        : customerOnlyLink
                          ? "bg-green-50 border-green-200 hover:bg-green-100"
                          : "bg-red-50 border-red-200 hover:bg-red-100"
                  }`}
              >
                <Car
                  size={14}
                  className={
                    vehicleLookupStatus === "found"
                      ? linkedCustomer ? "text-green-600 shrink-0" : "text-gray-400 shrink-0"
                      : vehicleLookupStatus === "not_found"
                        ? "text-red-500 shrink-0"
                        : vehicleNumber.trim()
                          ? "text-gray-400 shrink-0"
                          : customerOnlyLink
                            ? "text-green-600 shrink-0"
                            : "text-red-500 shrink-0"
                  }
                />
                <div className="flex-1 min-w-0">
                  {vehicleLookupStatus === "found" ? (
                    <>
                      <p className={`text-xs font-bold truncate ${linkedCustomer ? "text-green-800" : "text-gray-700"}`}>
                        {[vehicleNumber, vehicleLabel].filter(Boolean).join(" · ")}
                      </p>
                      <p className={`text-[10px] truncate ${linkedCustomer ? "text-green-600" : "text-gray-400"}`}>
                        {linkedCustomer
                          ? [customerDisplayName(linkedCustomer), linkedCustomer.phone].filter(Boolean).join(" · ")
                          : "No customer linked"}
                      </p>
                    </>
                  ) : vehicleLookupStatus === "not_found" ? (
                    <>
                      <p className="text-xs font-bold text-red-700 truncate">{vehicleNumber}</p>
                      <p className="text-[10px] text-red-500 truncate">Not registered — tap to add</p>
                    </>
                  ) : vehicleNumber.trim() ? (
                    <>
                      <p className="text-xs font-bold text-gray-700 truncate">{vehicleNumber}</p>
                      <p className="text-[10px] text-gray-400 truncate">
                        {vehicleLookupStatus === "searching" ? "Searching..." : "No customer linked"}
                      </p>
                    </>
                  ) : customerOnlyLink ? (
                    <>
                      <p className="text-xs font-bold text-green-800 truncate">
                        {customerDisplayName(linkedCustomer)}
                      </p>
                      <p className="text-[10px] text-green-600 truncate">
                        {[linkedCustomer.phone, "No vehicle — tap to add"].filter(Boolean).join(" · ")}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-bold text-red-600">
                      + Add Vehicle / Customer <span className="font-normal text-red-400">(Required)</span>
                    </p>
                  )}
                </div>
                {linkedCustomer && (vehicleLookupStatus === "found" || customerOnlyLink) && (
                  <span className="text-[9px] font-bold text-green-600 bg-green-100 px-1.5 py-0.5 rounded-full shrink-0">Linked</span>
                )}
                <ChevronUp size={13} className="text-gray-400 -rotate-90 shrink-0" />
              </button>
    );
    const paymentButton = (
              <button
                type="button"
                onClick={() => setPaymentModalOpen(true)}
                className={`w-full h-full flex items-center gap-2 rounded-lg px-2.5 py-2 border text-left transition-colors ${paymentMode === "PAID"
                    ? "bg-gray-50 border-gray-200 hover:bg-gray-100"
                    : paymentMode === "PARTIAL"
                      ? "bg-blue-50 border-blue-200 hover:bg-blue-100"
                      : "bg-amber-50 border-amber-200 hover:bg-amber-100"
                  }`}
              >
                <Wallet size={14} className={isCredit ? "text-amber-600 shrink-0" : "text-gray-400 shrink-0"} />
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-bold truncate ${paymentMode === "PAID" ? "text-gray-700" : paymentMode === "PARTIAL" ? "text-blue-800" : "text-amber-800"}`}>
                    {paymentMode === "PAID" ? "Full Payment" : paymentMode === "PARTIAL" ? "Partial Payment" : "Full Credit"}
                  </p>
                  <p className={`text-[10px] truncate ${paymentMode === "PAID" ? "text-gray-400" : paymentMode === "PARTIAL" ? "text-blue-600" : "text-amber-600"}`}>
                    {paymentMode === "PARTIAL"
                      ? `LKR ${partialBalanceDue.toLocaleString()} due`
                      : paymentMode === "CREDIT"
                        ? (creditNote.trim() || "No note added")
                        : "Pay in full at checkout"}
                  </p>
                </div>
                {/* A backdate is easy to set and then forget, and it decides
                    which day's report this bill lands in — so it stays visible
                    on the summary, not just inside the modal. */}
                {/* Today's date is the default, not a backdate — only flag
                    a different day. */}
                {saleDate && saleDate !== localToday() && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-900 text-white text-[10px] font-bold">
                    <CalendarDays size={10} />
                    {new Date(`${saleDate}T00:00:00`).toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                )}
                <ChevronUp size={13} className="text-gray-400 -rotate-90 shrink-0" />
              </button>
    );
    const warnings = (
      <>
              {overLimitLines.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                  <AlertTriangle size={14} className="text-red-500 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-snug text-red-700">
                    <span className="font-bold">
                      {overLimitLines.length} {overLimitLines.length === 1 ? "item is" : "items are"} discounted below the minimum price
                    </span>
                    {" — "}
                    {overLimitLines.map((i) => i.name).join(", ")}. You can still complete the sale.
                  </p>
                </div>
              )}
              {pendingPriceLines.length > 0 && (
                <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <p>
                    <span className="font-bold">
                      {pendingPriceLines.length} {pendingPriceLines.length === 1 ? "repair needs" : "repairs need"} a price
                    </span>
                    {" — "}
                    {pendingPriceLines.map((i) => i.name).join(", ")}
                  </p>
                </div>
              )}
      </>
    );
    const checkoutButton = (
              <button
                onClick={handleCheckout}
                disabled={loading || cart.length === 0}
                className={`${wide ? "shrink-0 min-w-[16rem] px-8" : "w-full"} py-3.5 rounded-xl text-white font-bold text-lg shadow-lg transition-all flex justify-center items-center gap-2
                  ${loading
                    ? "bg-gray-300 cursor-not-allowed shadow-none"
                    : paymentMode === "CREDIT"
                      ? "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 active:scale-[0.98] shadow-amber-200"
                      : paymentMode === "PARTIAL"
                        ? "bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 active:scale-[0.98] shadow-blue-200"
                        : "bg-gradient-to-r from-red-600 to-red-700 hover:from-red-500 hover:to-red-600 active:scale-[0.98] shadow-red-200"
                  }`}
              >
                {loading ? (
                  <span className="flex items-center gap-2"><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Processing...</span>
                ) : paymentMode === "CREDIT" ? (
                  <>Complete Sale (Credit) <UserCheck size={20} /></>
                ) : paymentMode === "PARTIAL" ? (
                  <>Complete Sale (Partial) <Wallet size={20} /></>
                ) : (
                  <>Complete Sale <CheckCircle size={20} /></>
                )}
              </button>
    );

    if (wide) {
      return (
        <div className="shrink-0 bg-white border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-20 p-3 space-y-2">
          <div className="flex flex-wrap items-stretch gap-2">
            <div className="flex-1 min-w-[14rem]">{vehicleButton}</div>
            <div className="flex-1 min-w-[14rem]">{paymentButton}</div>
          </div>

          {warnings}

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
            <div className="min-w-0">
              {/* A partial payment turns the headline figure into the
                  balance, so the total and amount received lead into it. */}
              {paymentMode === "PARTIAL" && (
                <p className="text-[11px] font-medium text-gray-500 truncate">
                  Total <span className="font-bold text-gray-700">LKR {totalAmount.toLocaleString()}</span>
                  {" · "}Paid Now <span className="font-bold text-blue-700">− LKR {paidNowAmount.toLocaleString()}</span>
                </p>
              )}
              <div className="flex items-baseline gap-3">
                <span className="text-sm font-medium text-gray-500">
                  {paymentMode === "PAID" ? "Total Amount" : paymentMode === "PARTIAL" ? "Balance Due" : "Amount Due"}
                </span>
                {(
                <span className="text-2xl font-bold text-gray-900 tracking-tight">
                  <span className="text-base text-gray-400 font-normal mr-1">LKR</span>
                  {(paymentMode === "PARTIAL" ? partialBalanceDue : totalAmount).toLocaleString()}
                </span>
              )}
              </div>
            </div>
            {checkoutButton}
          </div>
        </div>
      );
    }

    return (
      <div className="shrink-0 bg-white border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-30 flex flex-col">
        <div className="p-3 pb-2">{vehicleButton}</div>
        <div className="px-3 pt-2 pb-3 border-t border-gray-100">
          <div className="mb-2">{paymentButton}</div>
              {paymentMode === "PARTIAL" && (
                <div className="mb-2 pb-2 flex justify-between items-center gap-2 text-xs border-b border-dashed border-gray-200">
                  <span className="font-medium text-gray-500 truncate">
                    Total <span className="font-bold text-gray-700">LKR {totalAmount.toLocaleString()}</span>
                  </span>
                  <span className="font-medium text-gray-500 truncate">
                    Paid Now <span className="font-bold text-blue-700">− LKR {paidNowAmount.toLocaleString()}</span>
                  </span>
                </div>
              )}
              <div className="flex justify-between items-end mb-2.5">
                <span className="text-sm font-medium text-gray-500">
                  {paymentMode === "PAID" ? "Total Amount" : paymentMode === "PARTIAL" ? "Balance Due" : "Amount Due"}
                </span>
                <div className="text-right">
                  <span className="text-2xl font-bold text-gray-900 tracking-tight">
                    <span className="text-base text-gray-400 font-normal mr-1">LKR</span>
                    {(paymentMode === "PARTIAL" ? partialBalanceDue : totalAmount).toLocaleString()}
                  </span>
                </div>
              </div>
          {(overLimitLines.length > 0 || pendingPriceLines.length > 0) && (
            <div className="mb-2.5 space-y-2">{warnings}</div>
          )}
          {checkoutButton}
        </div>
      </div>
    );
  };

  return saleSuccess ? (
    <>
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50/50 p-4 animate-fade-in backdrop-blur-sm print:hidden">
      <div className="bg-white rounded-[2rem] shadow-2xl shadow-gray-200/50 p-8 md:p-10 max-w-lg w-full text-center relative overflow-hidden">

        {/* Success Icon */}
        <div className={`w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 animate-bounce-slow ring-8 ${saleSuccess.payment_status === "CREDIT" ? "bg-amber-50 ring-amber-50/50" : saleSuccess.payment_status === "PARTIAL" ? "bg-blue-50 ring-blue-50/50" : "bg-green-50 ring-green-50/50"
          }`}>
          {saleSuccess.payment_status === "CREDIT" ? (
            <UserCheck className="text-amber-500 w-12 h-12" strokeWidth={3} />
          ) : saleSuccess.payment_status === "PARTIAL" ? (
            <Wallet className="text-blue-500 w-12 h-12" strokeWidth={3} />
          ) : (
            <CheckCircle className="text-green-500 w-12 h-12" strokeWidth={3} />
          )}
        </div>

        <h1 className="text-3xl md:text-4xl font-extrabold text-gray-800 mb-2 tracking-tight">
          {saleSuccess.payment_status === "CREDIT" ? "Sale Recorded on Credit" : saleSuccess.payment_status === "PARTIAL" ? "Partial Payment Recorded" : "Payment Successful!"}
        </h1>
        <p className="text-gray-400 mb-8 font-medium">
          Transaction ID <span className="text-gray-600 font-mono">#{saleSuccess.id.substring(0, 8)}</span>
        </p>

        {/* Receipt Summary - Softened */}
        <div className="bg-gray-50/80 rounded-2xl p-6 mb-8 text-left space-y-4">
          <div className="flex justify-between items-center pb-4 border-b border-gray-100 border-dashed">
            <span className="text-gray-400 text-sm font-medium uppercase tracking-wide">
              {saleSuccess.payment_status === "PAID" ? "Total Paid" : "Amount Due"}
            </span>
            <span className="text-2xl font-black text-gray-800">
              LKR {(saleSuccess.payment_status === "PAID" ? parseFloat(saleSuccess.total_amount) : successDue).toLocaleString()}
            </span>
          </div>
          {saleSuccess.payment_status === "PARTIAL" && (
            <div className="flex justify-between items-center text-sm -mt-2">
              <span className="text-gray-500">Received Now</span>
              <span className="font-bold text-blue-700">LKR {parseFloat(saleSuccess.amount_paid).toLocaleString()} / {parseFloat(saleSuccess.total_amount).toLocaleString()}</span>
            </div>
          )}
          <div className="space-y-2 pt-2">
            <div className="flex justify-between items-center text-sm">
              <span className="text-gray-500">Customer</span>
              <span className="font-bold text-gray-700">{saleSuccess.customer_name}</span>
            </div>
            {saleSuccess.vehicle_number && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-500">Vehicle</span>
                <span className="font-bold text-gray-700 flex items-center gap-1.5"><Car size={14} className="text-gray-400" />{saleSuccess.vehicle_number}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-sm">
              <span className="text-gray-500">Items</span>
              <span className="font-bold text-gray-700">{saleSuccess.items.length} purchased</span>
            </div>
            {saleSuccess.payment_status === "CREDIT" && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-500">Payment</span>
                <span className="font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full text-xs">Credit (Pay Later)</span>
              </div>
            )}
            {saleSuccess.payment_status === "PARTIAL" && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-500">Payment</span>
                <span className="font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full text-xs">Partial — Balance on Credit</span>
              </div>
            )}
            {saleSuccess.payment_status !== "PAID" && saleSuccess.credit_note && (
              <div className="text-xs text-gray-500 italic bg-amber-50/60 border border-amber-100 rounded-lg px-2.5 py-1.5 mt-1">
                "{saleSuccess.credit_note}"
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              onClick={handlePrint}
              className="flex-1 bg-slate-900 text-white px-5 py-3.5 rounded-xl shadow-md shadow-slate-100 hover:shadow-lg hover:bg-slate-800 hover:translate-y-[-1px] active:translate-y-0 flex items-center justify-center gap-2 font-bold text-sm transition-all duration-200 whitespace-nowrap"
            >
              <Printer size={18} /> {documentLabel}
            </button>
            <button
              onClick={() => setSaleToShare(saleSuccess)}
              disabled={whatsappSharing}
              className="flex-1 bg-emerald-600 text-white px-5 py-3.5 rounded-xl shadow-md shadow-emerald-100 hover:shadow-lg hover:bg-emerald-500 hover:translate-y-[-1px] active:translate-y-0 flex items-center justify-center gap-2 font-bold text-sm transition-all duration-200 disabled:opacity-60 whitespace-nowrap"
            >
              <MessageCircle size={18} /> {whatsappSharing ? "Preparing..." : "Share to WhatsApp"}
            </button>
          </div>
          <button
            onClick={() => setSaleSuccess(null)}
            className="w-full bg-red-600 text-white px-5 py-3.5 rounded-xl shadow-md shadow-red-100 hover:shadow-lg hover:bg-red-700 hover:translate-y-[-1px] active:translate-y-0 font-bold flex items-center justify-center gap-2 transition-all duration-200"
          >
            <Plus size={18} /> New Sale
          </button>
        </div>
      </div>
    </div>

    <WhatsAppShareFlow
      sale={saleToShare}
      onClose={() => setSaleToShare(null)}
      onAlert={setAlertInfo}
      onSharingChange={setWhatsappSharing}
    />

    {/* Receipt/Invoice (per Options → Billing Method) — rendered off-screen
        and only positioned normally for print. */}
    <div className="fixed top-0 -left-[9999px] print:static print:left-auto">
      <BillingDocument sale={saleSuccess} />
    </div>
    </>
  ) : (
    <div className="flex flex-col h-[calc(100vh-64px)] bg-gray-100 overflow-hidden relative">
      <PartDetailsModal
        part={selectedPart}
        onClose={() => setSelectedPart(null)}
        // Carts are kept on the server, so leaving POS loses nothing; the
        // breadcrumbs on Inventory lead straight back.
        onViewInInventory={(part) =>
          navigate("/inventory", {
            state: { search: part.part_number || part.name, from: { label: "POS", path: "/pos" }, crumb: part.name },
          })
        }
      />
      {alternativesPart && (
        <AlternativesModal
          part={alternativesPart}
          alternatives={alternativesFor(alternativesPart)}
          cartQtyByPartId={cartQtyByPartId}
          onPick={(alt) => {
            addToCart(alt);
            setAlternativesPart(null);
          }}
          onShowDetails={(alt) => {
            setAlternativesPart(null);
            setSelectedPart(alt);
          }}
          onClose={() => setAlternativesPart(null)}
        />
      )}
      {alertInfo.message && (
        <AlertComponent
          type={alertInfo.type}
          message={alertInfo.message}
          onClose={() => setAlertInfo({ type: "", message: "" })}
        />
      )}

      <PaymentMethodModal
        isOpen={!!methodPrompt}
        amount={methodPrompt?.amount || 0}
        partial={!!methodPrompt?.partial}
        busy={loading}
        onCancel={() => !loading && setMethodPrompt(null)}
        onConfirm={(info) => submitSale(methodPrompt.forceMileageUpdate, info)}
      />

      <ConfirmModal
        isOpen={showConfirm}
        title="Clear Cart?"
        message="Are you sure you want to clear the entire cart?"
        onConfirm={executeClearCart}
        onCancel={() => setShowConfirm(false)}
      />

      <ConfirmModal
        isOpen={!!cartToDelete}
        title="Discard Repair Cart?"
        message="Are you sure you want to discard this repair cart? All items added will be lost."
        onConfirm={() => executeDeleteCart(cartToDelete)}
        onCancel={() => setCartToDelete(null)}
      />

      <ConfirmModal
        isOpen={!!itemToRemove}
        title="Remove Item?"
        message={`Remove "${itemToRemove?.name || "this item"}" from the cart?`}
        onConfirm={handleConfirmRemoveItem}
        onCancel={() => setItemToRemove(null)}
        confirmLabel="Remove Item"
      />

      <ConfirmModal
        isOpen={showMileageWarning}
        title="Mileage Lower Than Last Recorded"
        message={
          `The entered mileage (${mileage ? parseInt(mileage, 10).toLocaleString() : ""} km) is less than ` +
          `the last recorded mileage for this vehicle (${linkedVehicle?.current_mileage?.toLocaleString() || ""} km). ` +
          `Continue anyway?`
        }
        onConfirm={handleConfirmMileageWarning}
        onCancel={() => setShowMileageWarning(false)}
        confirmLabel="Continue Anyway"
      />

      <ConfirmModal
        isOpen={showNoCustomerConfirm}
        title={vehicleNumber ? "No Customer Linked" : "No Vehicle or Customer Linked"}
        message={
          vehicleNumber
            ? "This sale has no customer attached. Continue anyway?"
            : "This sale has no vehicle or customer attached. Continue anyway?"
        }
        onConfirm={handleConfirmNoCustomerCheckout}
        onCancel={() => setShowNoCustomerConfirm(false)}
        confirmLabel="Continue Anyway"
        tone="info"
      />

      {dupPlatePrompt && (() => {
        const existing = dupPlatePrompt.matches[0]; // carts are newest-first
        const info = vehicleInfoByNumber[existing.vehicleNumber.trim().toUpperCase()];
        const makeModel = info ? [info.make, info.model].filter(Boolean).join(" ") : "";
        const itemCount = existing.items.length;
        const others = dupPlatePrompt.matches.length - 1;

        const goToExisting = () => {
          // Drop the new tab's pending registry lookup so its reply can't land
          // on the tab being switched to.
          clearTimeout(vehicleLookupTimer.current);
          ++vehicleLookupRequestRef.current;
          const current = cartsRef.current.find((c) => c.id === dupPlatePrompt.cartId);
          if (current && current.items.length === 0) {
            // Opened just for this vehicle — don't leave an empty tab behind.
            setCarts((prev) => prev.filter((c) => c.id !== dupPlatePrompt.cartId));
          } else {
            handleVehicleNumberChange("");
          }
          setActiveCartId(existing.id);
          setVehicleModalOpen(false);
          setDupPlatePrompt(null);
        };
        const openAnother = () => {
          dismissedDupRef.current.add(`${dupPlatePrompt.cartId}:${plateKey(dupPlatePrompt.plate)}`);
          setDupPlatePrompt(null);
        };

        return (
          <div className="fixed inset-0 z-[10001] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
              <div className="p-4 border-b border-amber-100 bg-amber-50 flex items-center gap-3">
                <div className="p-2 rounded-full bg-amber-100 text-amber-600">
                  <AlertTriangle size={20} />
                </div>
                <h3 className="font-bold text-gray-900">
                  <span className="font-mono">{dupPlatePrompt.plate}</span> already has an open job
                </h3>
                <button
                  onClick={() => setDupPlatePrompt(null)}
                  className="ml-auto text-gray-400 hover:text-gray-600"
                  title="Close"
                >
                  <XCircle size={20} />
                </button>
              </div>
              <div className="px-5 py-4 text-sm text-gray-600 space-y-2">
                <p>This vehicle is already being worked on in another repair tab:</p>
                <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                  <Car size={14} className="text-gray-400 shrink-0" />
                  <span className="font-mono font-bold text-gray-900">{existing.vehicleNumber}</span>
                  {makeModel && <span className="text-gray-500 truncate">· {makeModel}</span>}
                  <span className="ml-auto text-xs text-gray-500 shrink-0">
                    {itemCount} item{itemCount === 1 ? "" : "s"}
                  </span>
                </div>
                {others > 0 && <p className="text-xs text-gray-400">(and {others} more tab{others === 1 ? "" : "s"})</p>}
                <p>Go to that job, or open another one for the same vehicle?</p>
              </div>
              <div className="px-5 pb-5 flex flex-col sm:flex-row gap-2 sm:justify-end">
                <button
                  onClick={openAnother}
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-white border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  Open another job
                </button>
                <button
                  onClick={goToExisting}
                  className="px-4 py-2 text-sm font-bold rounded-xl bg-gray-900 text-white hover:bg-black"
                  autoFocus
                >
                  Go to existing job
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <VehicleCustomerModal
        isOpen={vehicleModalOpen}
        onClose={() => setVehicleModalOpen(false)}
        vehicleNumber={vehicleNumber}
        onVehicleNumberChange={handleVehicleNumberChange}
        vehicleLookupStatus={vehicleLookupStatus}
        linkedVehicle={linkedVehicle}
        linkedCustomer={linkedCustomer}
        vehicleLabel={vehicleLabel}
        vehicleForm={vehicleForm}
        setVehicleForm={setVehicleForm}
        vehicleSaving={vehicleSaving}
        onSaveVehicle={handleSaveVehicle}
        linkPickerOpen={linkPickerOpen}
        setLinkPickerOpen={setLinkPickerOpen}
        onCustomerSelected={handleCustomerSelected}
        vehicleChoiceCustomer={vehicleChoiceCustomer}
        onVehicleChosenForCustomer={handleVehicleChosenForCustomer}
        onCustomerWithoutVehicle={handleCustomerWithoutVehicle}
        onCancelVehicleChoice={() => setVehicleChoiceCustomer(null)}
        onUnlinkCustomer={handleUnlinkCustomer}
        unlinkingCustomer={unlinkingCustomer}
        onOpenVehiclePage={handleOpenVehiclePage}
        onOpenCustomerPage={handleOpenCustomerPage}
        vehicleNumberInputRef={vehicleNumberInputRef}
        mileage={mileage}
        onMileageChange={handleMileageChange}
        notes={notes}
        onNotesChange={handleNotesChange}
      />

      <PaymentModal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        paymentMode={paymentMode}
        setPaymentMode={setPaymentMode}
        partialAmountPaid={partialAmountPaid}
        setPartialAmountPaid={setPartialAmountPaid}
        creditNote={creditNote}
        setCreditNote={setCreditNote}
        saleDate={saleDate}
        setSaleDate={setSaleDate}
        totalAmount={totalAmount}
        isCredit={isCredit}
        partialAmountInputRef={partialAmountInputRef}
      />

      <OutsidePartModal
        isOpen={outsideModalOpen}
        onClose={() => {
          setOutsideModalOpen(false);
          setEditingOutsideItem(null);
        }}
        onSave={handleSaveOutsidePart}
        editItem={editingOutsideItem}
      />

      <LaborItemModal
        isOpen={laborModalOpen}
        onClose={() => {
          setLaborModalOpen(false);
          setEditingLaborItem(null);
          setLaborPrefill("");
        }}
        onAdd={handleAddLaborItem}
        editItem={editingLaborItem}
        initialDescription={laborPrefill}
        vehicleNumber={vehicleNumber}
      />

      {/* Mobile: products and cart are alternating views, so the repair tabs
          sit above both and stay reachable from either. */}
      <div className="md:hidden shrink-0">{activeRepairsBar}</div>

      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* LEFT SIDE: PRODUCT LIST */}
        <div
          className={`w-full md:w-3/5 flex flex-col h-full bg-gray-50 transition-all duration-300 ${mobileView === "cart" ? "hidden md:flex" : "flex"
            }`}
        >
          {/* Desktop: inside this column only, so the cart panel beside it
              starts at the top of the screen. */}
          <div className="hidden md:block shrink-0">{activeRepairsBar}</div>

          <div className="p-3 bg-white shadow-sm z-10">
            <div className="relative">
              <Search className="absolute left-3 top-3 text-gray-400" size={20} />
              <input
                type="text"
                placeholder="Search part name, number, brand..."
                className="w-full pl-10 pr-11 p-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white transition-colors focus:ring-2 focus:ring-red-500 outline-none text-base md:text-sm"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  title="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-200 rounded-full transition-colors"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 pb-24 md:pb-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2.5">
              {partsLoading ? (
                /* Skeleton Loader Grid */
                Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="bg-white border border-gray-100 rounded-xl p-0 overflow-hidden shadow-sm animate-pulse">
                    <div className="h-20 md:h-24 bg-gray-200"></div>
                    <div className="p-2 space-y-2">
                      <div className="h-4 bg-gray-200 rounded w-3/4"></div>
                      <div className="h-3 bg-gray-200 rounded w-1/2"></div>
                      <div className="flex justify-between pt-2">
                        <div className="h-3 bg-gray-200 rounded w-1/3"></div>
                        <div className="h-4 bg-gray-200 rounded w-1/4"></div>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                visibleParts.map(({ part, compatibleWith }) => (
                  <ProductItem
                    key={part.id}
                    part={part}
                    compatibleWith={compatibleWith}
                    cartQty={cartQtyByPartId[part.id] || 0}
                    alternativeCount={
                      part.stock_qty <= 0
                        ? alternativesFor(part).filter((a) => a.stock_qty > 0).length
                        : 0
                    }
                    onAddToCart={handleTileClick}
                    onShowDetails={setSelectedPart}
                  />
                ))
              )}
            </div>

            {/* Load More Button */}
            {visibleCount < partEntries.length && (
              <div className="mt-6 flex flex-col items-center justify-center pb-8">
                <p className="text-xs text-gray-400 mb-2 font-medium">
                  Showing {visibleCount} of {partEntries.length} parts
                </p>
                <button
                  onClick={() => setVisibleCount((prev) => prev + 20)}
                  className="group relative bg-white border-2 border-red-50 text-red-600 font-bold py-2.5 px-8 rounded-full hover:bg-red-50 hover:border-red-100 active:scale-95 transition-all shadow-sm hover:shadow-md flex items-center gap-2"
                >
                  <span>Load More Parts</span>
                  <span className="bg-red-100 text-red-700 text-xs px-2 py-0.5 rounded-full font-extrabold group-hover:bg-red-200 transition-colors">
                    +{partEntries.length - visibleCount}
                  </span>
                  <ChevronUp className="rotate-180 w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Desktop: the sale's controls live under the product grid. */}
          <div className="hidden md:block">{renderCartActions(true)}</div>
        </div>

        {/* RIGHT SIDE: CART */}
        <div
          className={`w-full md:w-2/5 bg-white border-l border-gray-200 flex flex-col h-full shadow-xl z-20 
          ${mobileView === "products" ? "hidden md:flex" : "flex"}
      `}
        >
          {/* Mobile Header for Cart View */}
          <div className="md:hidden p-3 bg-white border-b border-gray-100 flex items-center justify-between">
            <button
              onClick={() => setMobileView("products")}
              className="flex items-center gap-1 text-gray-600 font-medium active:bg-gray-100 px-2 py-1 rounded"
            >
              <ArrowLeft size={18} /> Back to Products
            </button>
            <h2 className="font-bold text-gray-800">Your Cart</h2>
            <div className="w-8"></div> {/* Spacer */}
          </div>

          <div className="hidden md:flex p-4 bg-gray-900 text-white shadow-md z-10 justify-between items-center">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <ShoppingCart className="w-5 h-5" /> Current Sale
              </h2>
              {activeCart.createdAt && (
                <p className="text-[11px] text-gray-400 mt-0.5 flex items-center gap-1">
                  <CalendarDays size={11} className="shrink-0" />
                  Job opened {openedFull(activeCart.createdAt)}
                  <span className={dayDiff(activeCart.createdAt) >= 2 ? "text-amber-400 font-semibold" : ""}>
                    ({openedAgo(activeCart.createdAt)})
                  </span>
                </p>
              )}
            </div>
            {cart.length > 0 && (
              <button
                onClick={handleClearCartRequest}
                className="text-xs bg-red-600 hover:bg-red-500 text-white px-2.5 py-1.5 rounded-full flex items-center gap-1 transition"
              >
                <Trash2 size={12} /> Clear
              </button>
            )}
          </div>

          {activeCart.originalSaleId && (
            <div className="shrink-0 px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] font-semibold text-amber-800 flex items-center gap-1.5">
              <RefreshCw size={12} className="shrink-0" />
              Redoing invoice #{String(activeCart.originalSaleId).slice(0, 8)} — it keeps this number when completed
            </div>
          )}

          {/* PARTS / REPAIRS TABS — browser-style, so the active tab merges
              into the list beneath it and the cart reads as two separate
              sheets rather than one mixed list. This is a view filter only:
              `cart` stays a single list for totals, sync and checkout. */}
          <div className="shrink-0 flex items-end gap-1 px-3 pt-2.5 bg-white border-b border-gray-200">
            {[
              { key: "PARTS", label: "Parts", Icon: Package, lines: partLines },
              { key: "LABOR", label: "Repairs & Labor", Icon: Wrench, lines: laborLines },
            ].map(({ key, label, Icon, lines }) => {
              const isActive = cartTab === key;
              const isLabor = key === "LABOR";
              return (
                <button
                  key={key}
                  onClick={() => setCartTab(key)}
                  className={`-mb-px flex items-center gap-1.5 px-3 pt-1.5 pb-2 rounded-t-lg border border-b-0 text-[11px] font-bold transition-colors ${isActive
                      ? `bg-gray-50/50 border-gray-200 ${isLabor ? "text-blue-700" : "text-gray-800"}`
                      : "bg-gray-100 border-transparent text-gray-400 hover:bg-gray-200/70 hover:text-gray-600"
                    }`}
                >
                  <Icon size={12} className={isActive && isLabor ? "text-blue-500" : ""} />
                  <span className="whitespace-nowrap">{label}</span>
                  {lines.length > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold leading-none ${isActive
                        ? isLabor ? "bg-blue-100 text-blue-700" : "bg-gray-800 text-white"
                        : "bg-gray-300 text-gray-600"
                      }`}>
                      {lines.length}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Running total for whichever half is open — the figure a cashier
                is asked for ("how much is the labour?") without doing the
                arithmetic off the grand total. */}
            {(cartTab === "LABOR" ? laborLines : partLines).length > 0 && (
              <span className="ml-auto pb-2 text-[10px] font-bold text-gray-400 whitespace-nowrap">
                LKR {sectionTotal(cartTab === "LABOR" ? laborLines : partLines).toLocaleString()}
              </span>
            )}
          </div>

          {cartTab === "PARTS" && (
            <div className="shrink-0 px-3 pt-3 bg-gray-50/50">
              <button
                onClick={() => {
                  setEditingOutsideItem(null);
                  setOutsideModalOpen(true);
                }}
                className="w-full flex items-center justify-center gap-1.5 text-xs font-bold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-200 hover:border-amber-300 rounded-xl py-2 transition-colors"
                title="A part bought in for this job that isn't kept in stock"
              >
                <ShoppingBag size={13} /> Add unregistered part
              </button>
            </div>
          )}

          {cartTab === "LABOR" && (
            <div className="shrink-0 px-3 pt-3 bg-gray-50/50">
              {laborSearchOpen ? (
                <div className="flex items-center gap-1.5 bg-white border border-blue-300 rounded-xl px-2.5 py-1.5 ring-1 ring-blue-100">
                  <Search size={14} className="text-blue-500 shrink-0" />
                  <input
                    autoFocus
                    value={laborQuery}
                    onChange={(e) => setLaborQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && closeLaborSearch()}
                    placeholder="Search added repairs…"
                    className="flex-1 min-w-0 text-xs bg-transparent outline-none text-gray-800"
                  />
                  <button
                    onClick={closeLaborSearch}
                    className="text-gray-400 hover:text-gray-700 p-0.5 rounded-full shrink-0"
                    title="Close search (Esc)"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setLaborModalOpen(true)}
                    className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-dashed border-blue-200 hover:border-blue-300 rounded-xl py-2 transition-colors"
                  >
                    <Wrench size={13} /> Add Repair / Labor
                  </button>
                  {laborLines.length > 0 && (
                    <button
                      onClick={() => setLaborSearchOpen(true)}
                      className="shrink-0 w-9 flex items-center justify-center text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
                      title="Search the repairs already added"
                    >
                      <Search size={14} />
                    </button>
                  )}
                </div>
              )}
              {laborFiltering && filteredLaborLines.length > 0 && (
                <p className="mt-1.5 text-[10px] font-bold text-green-700">
                  ✓ Already added · {filteredLaborLines.length} of {laborLines.length} repair{laborLines.length === 1 ? "" : "s"} match
                </p>
              )}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 bg-gray-50/50">
            {cart.length === 0 && cartTab === "PARTS" ? (
              <div className="text-center text-gray-400 mt-20 flex flex-col items-center">
                <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                  <ShoppingCart size={32} className="opacity-40" />
                </div>
                <p className="text-lg font-semibold text-gray-500">Cart is empty</p>
                <p className="text-sm">Select items to start a sale</p>
              </div>
            ) : laborFiltering && visibleCartLines.length === 0 ? (
              <div className="text-center text-gray-400 mt-10 flex flex-col items-center gap-2 px-4">
                <Search size={22} className="opacity-40" />
                <p className="text-sm font-semibold text-gray-600">
                  Not added yet: <span className="text-gray-900">“{laborQuery.trim()}”</span>
                </p>
                <p className="text-xs">None of the {laborLines.length} repairs on this job match.</p>
                <button
                  onClick={() => {
                    setLaborPrefill(laborQuery.trim());
                    setLaborModalOpen(true);
                  }}
                  className="mt-1 flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl px-3 py-1.5"
                >
                  <Wrench size={12} /> Add “{laborQuery.trim()}”
                </button>
              </div>
            ) : visibleCartLines.length === 0 ? (
              // This half is empty but the sale isn't (or the Add button is
              // already sitting right above) — say so quietly rather than
              // repeating the full "cart is empty" panel.
              <div className="text-center text-gray-400 mt-12 flex flex-col items-center gap-2">
                {cartTab === "LABOR" ? (
                  <>
                    <Wrench size={22} className="opacity-40" />
                    <p className="text-sm font-semibold text-gray-500">No repairs or labour added</p>
                    <p className="text-xs">Use the button above to add one</p>
                  </>
                ) : (
                  <>
                    <Package size={22} className="opacity-40" />
                    <p className="text-sm font-semibold text-gray-500">No parts added</p>
                    <p className="text-xs">Pick parts from the catalogue on the left</p>
                  </>
                )}
              </div>
            ) : (
              visibleCartLines.map((item) => {
                const original = parseFloat(item.sell_price) || 0;
                const discountVal = parseFloat(item.discountAmount) || 0;
                const final = original - discountVal;
                // Same arithmetic as totalAmount, so the lines add up to the total.
                const lineTotal = final * item.quantity;

                // Calculate remaining unit profitability based on buy_price
                const buyPrice = parseFloat(item.buy_price || 0);
                const currentProfit = final - buyPrice;
                const currentMargin = final > 0 ? ((currentProfit / final) * 100).toFixed(1) : "0.0";
                const currentMarkup = buyPrice > 0 ? ((currentProfit / buyPrice) * 100).toFixed(1) : "0.0";

                let profitColorClass = "bg-green-50 text-green-700 border-green-100";
                let profitText = `Margin: ${currentMargin}% • Markup: ${currentMarkup}%`;
                // Abbreviated for the inline badge; the spelled-out figures stay
                // in its tooltip. Colour carries the profit/loss signal.
                let profitShort = `Mgn ${currentMargin}% · Mkp ${currentMarkup}%`;

                if (currentProfit === 0) {
                  profitColorClass = "bg-amber-50 text-amber-700 border-amber-100";
                  profitText = "Break Even (0%)";
                  profitShort = "Break Even";
                } else if (currentProfit < 0) {
                  profitColorClass = "bg-red-50 text-red-700 border-red-200 animate-pulse font-bold";
                  profitText = `Loss — Margin: ${currentMargin}% • Markup: ${currentMarkup}%`;
                  profitShort = `Mgn ${currentMargin}% · Mkp ${currentMarkup}%`;
                }

                const percentValue = item.discountPercentInput !== undefined
                  ? item.discountPercentInput
                  : (item.discountAmount ? parseFloat(((item.discountAmount / original) * 100).toFixed(2)).toString() : '');

                // Discount allowance from the part's minimum selling price.
                // Advisory only — an over-limit line is flagged, never blocked.
                const maxDiscount = cartLineMaxDiscount(item);
                const overLimit = isOverDiscountLimit(discountVal, maxDiscount);
                const floorPrice = partsById[item.id]?.min_sell_price ?? item.min_sell_price;
                const discountBoxClass = overLimit
                  ? 'border-red-400 bg-red-50'
                  : item.discountAmount > 0
                    ? 'border-amber-400 bg-amber-50'
                    : 'border-gray-200 bg-white';
                const discountLabelClass = overLimit
                  ? 'text-red-500'
                  : item.discountAmount > 0
                    ? 'text-amber-500'
                    : 'text-gray-400';

                return (
                  <div
                    key={item.id}
                    className="flex flex-col bg-white p-2.5 rounded-xl shadow-sm border border-gray-200"
                  >
                    {/* Row 1: thumbnail, title, remove */}
                    <div className="flex items-start gap-2.5">
                      {item.item_type === "LABOR" ? (
                        <div className="w-11 h-11 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0 text-blue-500">
                          <Wrench size={18} />
                        </div>
                      ) : item.item_type === "OUTSIDE" ? (
                        <div className="w-11 h-11 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0 text-amber-600">
                          <ShoppingBag size={18} />
                        </div>
                      ) : item.image ? (
                        <img
                          src={item.image}
                          alt=""
                          loading="lazy"
                          className="w-11 h-11 rounded-lg object-cover border border-gray-100 bg-gray-50 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0 text-gray-300">
                          <Package size={18} />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-[13px] text-gray-800 leading-snug line-clamp-2">
                          {laborFiltering && item.item_type === "LABOR" ? highlightMatch(item.name, laborWords) : item.name}
                        </h4>
                        {item.item_type === "LABOR" ? (
                          <>
                            <p className="text-[10px] text-blue-600 font-bold uppercase tracking-wide flex items-center gap-1">
                              <Wrench size={10} /> Repair / Labor
                            </p>
                            {item.price_pending && (
                              <button
                                onClick={() => handleOpenEditLabor(item)}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-bold hover:bg-amber-200"
                                title="Enter the price for this repair"
                              >
                                <AlertTriangle size={10} /> Price pending · Set price
                              </button>
                            )}
                            {Number(item.cost) > 0 && (() => {
                              const qty = parseInt(item.quantity) || 1;
                              const profit =
                                ((parseFloat(item.sell_price) || 0) - (parseFloat(item.discountAmount) || 0) - Number(item.cost)) * qty;
                              return (
                                <p className="text-[10px] text-gray-500 tabular-nums">
                                  Cost {formatMoney(Number(item.cost) * qty)} ·{" "}
                                  <span className={profit >= 0 ? "text-green-600 font-semibold" : "text-red-600 font-semibold"}>
                                    profit {formatMoney(profit)}
                                  </span>
                                </p>
                              );
                            })()}
                          </>
                        ) : item.item_type === "OUTSIDE" ? (
                          <p className="text-[10px] text-amber-700 font-bold uppercase tracking-wide flex items-center gap-1">
                            <ShoppingBag size={10} /> Unregistered part · cost {formatMoney(item.buy_price)}
                            {item.warranty > 0 && <span className="normal-case font-semibold text-gray-500">· {item.warranty} mo warranty</span>}
                          </p>
                        ) : (
                          <div className="flex items-center gap-0.5 min-w-0 text-[10px] text-gray-500 font-mono">
                            <span className="truncate">{item.part_number}</span>
                            <CopyButton text={item.part_number} label="part number" size={11} />
                            {item.brand && <span className="truncate">• {item.brand}</span>}
                          </div>
                        )}
                        {item.item_type !== "LABOR" && item.item_type !== "OUTSIDE" && (
                          <UnitPriceEditor
                            item={item}
                            onCommit={(price) => updateUnitPrice(item.id, price)}
                            onReject={(message) => setAlertInfo({ type: "error", message })}
                          />
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {item.item_type === "LABOR" && (
                          <button
                            onClick={() => handleOpenEditLabor(item)}
                            className="text-gray-300 hover:text-blue-500 p-1 hover:bg-blue-50 rounded-full transition-colors"
                            title="Edit description/price"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {item.item_type === "OUTSIDE" && (
                          <button
                            onClick={() => {
                              setEditingOutsideItem(item);
                              setOutsideModalOpen(true);
                            }}
                            className="text-gray-300 hover:text-amber-600 p-1 hover:bg-amber-50 rounded-full transition-colors"
                            title="Edit name/prices"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {item.item_type !== "LABOR" && item.item_type !== "OUTSIDE" && (() => {
                          // Amber when the inventory already shows a different price.
                          const latest = latestPartById.get(item.id);
                          const stale = latest && (parseFloat(latest.sell_price) || 0) !== cartLineListPrice(item);
                          const busy = refreshingLineId === item.id;
                          return (
                            <button
                              onClick={() => refreshCartLine(item)}
                              disabled={busy}
                              className={`p-1 rounded-full transition-colors ${
                                stale
                                  ? "text-amber-600 bg-amber-50 hover:bg-amber-100"
                                  : "text-gray-300 hover:text-blue-600 hover:bg-blue-50"
                              }`}
                              title={
                                stale
                                  ? `Price changed in inventory (now LKR ${(parseFloat(latest.sell_price) || 0).toLocaleString()}) — click to update`
                                  : "Refresh price from inventory"
                              }
                            >
                              <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
                            </button>
                          );
                        })()}
                        <button
                          onClick={() => setItemToRemove(item)}
                          className="text-gray-300 hover:text-red-500 p-1 hover:bg-red-50 rounded-full transition-colors"
                        >
                          <XCircle size={16} />
                        </button>
                      </div>
                    </div>

                    {/* Row 2: quantity, discount, profitability and line price on
                        one line. Wraps on a narrow cart panel rather than
                        overflowing. */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-dashed border-gray-100">
                      {/* Quantity */}
                      <div className="flex items-center bg-gray-100 rounded-lg h-7 shrink-0">
                        <button
                          onClick={() => updateQuantity(item.id, -1)}
                          className="w-7 h-full flex items-center justify-center hover:text-red-600 active:bg-gray-200 rounded-l-lg transition-colors"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="w-6 text-center text-[13px] font-bold">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => updateQuantity(item.id, 1)}
                          className="w-7 h-full flex items-center justify-center hover:text-green-600 active:bg-gray-200 rounded-r-lg transition-colors"
                        >
                          <Plus size={13} />
                        </button>
                      </div>

                      <Tag size={11} className="text-gray-400 shrink-0" />

                      {/* Discount — rupee */}
                      <div className={`flex items-center border rounded-lg h-7 px-1.5 gap-1 shrink-0 transition-all ${discountBoxClass}`}>
                        <span className={`text-[9px] font-bold ${discountLabelClass}`}>LKR</span>
                        <input
                          type="number"
                          min="0"
                          placeholder="0"
                          title="Discount amount"
                          value={item.discountAmount === 0 ? '' : item.discountAmount}
                          onChange={(e) => updateDiscountAmount(item.id, e.target.value)}
                          className="w-11 text-center bg-transparent outline-none text-[11px] font-semibold text-gray-700 placeholder-gray-300"
                        />
                      </div>

                      {/* Discount — percent */}
                      <div className={`flex items-center border rounded-lg h-7 px-1.5 gap-0.5 shrink-0 transition-all ${discountBoxClass}`}>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          placeholder="0"
                          title="Discount percent"
                          value={percentValue}
                          onChange={(e) => updateDiscountPercent(item.id, e.target.value)}
                          className="w-8 text-center bg-transparent outline-none text-[11px] font-semibold text-gray-700 placeholder-gray-300"
                        />
                        <span className={`text-[9px] font-bold ${discountLabelClass}`}>%</span>
                      </div>

                      {/* Discount allowance — the figure the cashier would
                          otherwise have to remember per part. */}
                      {maxDiscount !== null && (
                        <span
                          title={
                            overLimit
                              ? `Over the allowed discount by LKR ${(discountVal - maxDiscount).toLocaleString()} per unit. Lowest allowed price is LKR ${parseFloat(floorPrice).toLocaleString()}.`
                              : `Lowest allowed price is LKR ${parseFloat(floorPrice).toLocaleString()} — up to LKR ${maxDiscount.toLocaleString()} off per unit.`
                          }
                          className={`px-1.5 py-0.5 rounded font-bold text-[9px] border tracking-tight whitespace-nowrap shrink-0 ${overLimit
                            ? 'bg-red-50 text-red-700 border-red-200 animate-pulse'
                            : 'bg-sky-50 text-sky-700 border-sky-100'
                            }`}
                        >
                          {overLimit
                            ? `Over by ${(discountVal - maxDiscount).toLocaleString()}`
                            : `Max −${maxDiscount.toLocaleString()}`}
                        </span>
                      )}

                      {/* Profitability — not meaningful for labor (no buy_price/cost) */}
                      {item.item_type !== "LABOR" && (
                        <span
                          title={profitText}
                          className={`px-1.5 py-0.5 rounded font-medium text-[9px] border tracking-tight whitespace-nowrap shrink-0 ${profitColorClass}`}
                        >
                          {profitShort}
                        </span>
                      )}

                      {/* Line price: the bold figure is the line total (unit ×
                          qty, matching the cart total), with the unit price
                          spelled out above it whenever more than one is added. */}
                      <div className="ml-auto text-right leading-tight shrink-0">
                        {item.discountAmount > 0 && (
                          <p className="text-[10px] text-gray-400 line-through">
                            {(original * item.quantity).toLocaleString()}
                          </p>
                        )}
                        {item.quantity > 1 && (
                          <p className="text-[10px] text-gray-500 whitespace-nowrap">
                            {item.quantity} × {final.toLocaleString()}
                          </p>
                        )}
                        <p className={`font-bold text-[13px] ${item.discountAmount > 0 ? "text-amber-600" : "text-gray-800"}`}>
                          LKR {lineTotal.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="md:hidden">{renderCartActions(false)}</div>
        </div>

      </div>

      {/* MOBILE FLOATING BAR */}
      {mobileView === "products" && (
        <div className="md:hidden fixed bottom-0 left-0 w-full bg-white/90 backdrop-blur-md border-t border-gray-200 p-3 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] z-40 pb-safe">
          <div className="flex gap-3">
            <div className="flex-1 flex flex-col justify-center px-2">
              <span className="text-xs text-gray-500 font-medium">{totalItems} items</span>
              <span className="text-lg font-bold text-gray-900">LKR {totalAmount.toLocaleString()}</span>
            </div>
            <button
              onClick={() => setMobileView("cart")}
              className="flex-1 bg-gray-900 text-white px-4 py-3 rounded-xl font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              View Cart <ChevronUp size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default POSPage;
