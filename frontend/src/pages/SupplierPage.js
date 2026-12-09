import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  fetchSuppliers,
  deleteSupplier,
  createSupplier,
  updateSupplier,
  fetchSupplierBalances,
  fetchPartSupplierComparison,
} from "../services/api";
import AddSupplierForm from "../components/forms/AddSupplierForm";
import AlertComponent from "../components/AlertComponent";
import ConfirmModal from "../components/ConfirmModal"; // <--- 1. Import Modal
import AvatarBadge from "../components/AvatarBadge";
import CopyButton from "../components/CopyButton";
import {
  Truck,
  Plus,
  Phone,
  Mail,
  MapPin,
  User,
  Search,
  Edit2,
  Trash2,
  XCircle,
  Landmark,
  Receipt,
  Package,
  Trophy,
  TrendingDown,
  Clock,
  ChevronDown,
} from "lucide-react";

// Payment details, shown only once something is on file — suppliers paid in cash
// keep the card exactly as it was.
const BankDetails = ({ supplier }) => {
  const account = supplier.bank_account_number || "";
  const bankLine = [supplier.bank_name, supplier.bank_branch].filter(Boolean).join(" · ");

  if (!bankLine && !account && !supplier.bank_account_name) return null;

  return (
    <div className="bg-gray-50 rounded-xl px-3 py-2 mt-2">
      <div className="flex items-center gap-2">
        <Landmark size={13} className="text-gray-400 shrink-0" />
        <span className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
          Bank Details
        </span>
      </div>

      <div className="pl-5 mt-1">
        {bankLine && (
          <p title={bankLine} className="text-xs text-gray-500 truncate">{bankLine}</p>
        )}

        {account && (
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-sm font-semibold text-gray-800 truncate">{account}</span>
            <CopyButton text={account} label="account number" size={12} />
          </div>
        )}

        {supplier.bank_account_name && (
          <p title={supplier.bank_account_name} className="text-xs text-gray-500 truncate">
            {supplier.bank_account_name}
          </p>
        )}
      </div>
    </div>
  );
};

const formatOwed = (amount) =>
  `Rs ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(parseFloat(amount) || 0)}`;

// What we owe the supplier on their invoices; links to the Supplier Payments page.
const OwedStrip = ({ supplier, balance }) => {
  if (!balance || !balance.invoice_count) return null;
  const owed = parseFloat(balance.outstanding) || 0;
  const overdue = parseFloat(balance.overdue_amount) || 0;
  return (
    <Link
      to={`/supplier-payments?tab=invoices&supplier=${supplier.id}`}
      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 mt-2 border transition-colors ${overdue > 0
        ? "bg-red-50 border-red-200 hover:bg-red-100"
        : owed > 0
          ? "bg-amber-50 border-amber-200 hover:bg-amber-100"
          : "bg-green-50 border-green-200 hover:bg-green-100"
        }`}
      title="See invoices and cheques"
    >
      <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-gray-500">
        <Receipt size={13} /> {owed > 0 ? "We owe" : "All paid"}
      </span>
      <span className="text-right">
        {owed > 0 && <span className="block text-sm font-black text-gray-900">{formatOwed(owed)}</span>}
        {overdue > 0 && <span className="block text-[11px] font-bold text-red-600">{formatOwed(overdue)} overdue</span>}
      </span>
    </Link>
  );
};

// --- Supplier card ---
const SupplierCard = ({ supplier, balance, onEdit, onDelete }) => {
  const contacts = supplier.contacts || [];
  const phoneCount = contacts.reduce((n, c) => n + (c.phones ? c.phones.length : 0), 0);

  // The Call button uses the number marked as default in the edit form, falling
  // back to the first one on file if none is set (or if it was since removed).
  const chosen = supplier.primary_phone;
  const defaultOwner = chosen
    ? contacts.find((c) => (c.phones || []).includes(chosen))
    : null;
  const primaryContact = defaultOwner
    || contacts.find((c) => c.phones && c.phones.length > 0)
    || contacts[0];
  const primaryPhone = defaultOwner ? chosen : primaryContact?.phones?.[0] || "";

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-xl transition-shadow duration-300 p-5 flex flex-col">
      {/* Header: avatar + actions */}
      <div className="flex items-start justify-between gap-3">
        <AvatarBadge name={supplier.name} />

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => onEdit(supplier)}
            className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-full transition-colors"
            title="Edit Details"
          >
            Edit <Edit2 size={12} />
          </button>
          <button
            onClick={() => onDelete(supplier.id)}
            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
            title="Delete Supplier"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Identity */}
      <p className="text-xs text-gray-400 font-medium mt-4">
        {contacts.length > 0
          ? `${contacts.length} contact${contacts.length > 1 ? "s" : ""}`
          : "No contacts"}
        {phoneCount > 0 && ` · ${phoneCount} number${phoneCount > 1 ? "s" : ""}`}
      </p>
      <div className="flex items-start gap-1 mt-0.5">
        <h2 className="text-lg font-bold text-gray-900 leading-snug line-clamp-2 min-w-0">
          {supplier.name}
        </h2>
        <CopyButton text={supplier.name} label="supplier name" size={14} />
      </div>

      {/* Chips */}
      <div className="flex flex-wrap gap-2 mt-3">
        {supplier.email ? (
          <a
            href={`mailto:${supplier.email}`}
            title={supplier.email}
            className="inline-flex items-center gap-1.5 max-w-full bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-2.5 py-1 rounded-lg transition-colors"
          >
            <Mail size={12} className="shrink-0 text-gray-400" />
            <span className="truncate">{supplier.email}</span>
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 bg-gray-50 text-gray-400 text-xs font-medium px-2.5 py-1 rounded-lg italic">
            <Mail size={12} className="shrink-0" /> No email
          </span>
        )}

        {supplier.address && (
          <span
            title={supplier.address}
            className="inline-flex items-center gap-1.5 max-w-full bg-gray-100 text-gray-700 text-xs font-medium px-2.5 py-1 rounded-lg"
          >
            <MapPin size={12} className="shrink-0 text-gray-400" />
            <span className="truncate">{supplier.address}</span>
          </span>
        )}
      </div>

      {/* Contacts */}
      <div className="mt-4 space-y-2 flex-1">
        {contacts.length > 0 ? (
          contacts.map((contact, cIdx) => (
            <div key={cIdx} className="bg-gray-50 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2">
                <User size={13} className="text-gray-400 shrink-0" />
                <span className="text-sm font-semibold text-gray-800 truncate">
                  {contact.name || "Unnamed Contact"}
                </span>
              </div>
              {contact.phones && contact.phones.length > 0 ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 mt-1">
                  {contact.phones.map((ph, pIdx) => (
                    <span key={pIdx} className="inline-flex items-center">
                      <a
                        href={`tel:${ph}`}
                        className={`text-xs hover:text-red-600 hover:underline ${ph === primaryPhone ? "text-gray-800 font-semibold" : "text-gray-500"
                          }`}
                      >
                        {ph}
                        {ph === primaryPhone && phoneCount > 1 && (
                          <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wide text-gray-400 no-underline">
                            Default
                          </span>
                        )}
                      </a>
                      <CopyButton text={ph} label="number" size={12} />
                    </span>
                  ))}
                </div>
              ) : (
                <div className="pl-5 mt-1 text-xs text-gray-400 italic">No phone numbers</div>
              )}
            </div>
          ))
        ) : (
          <div className="bg-gray-50 rounded-xl px-3 py-2 text-sm text-gray-400 italic">
            No contact persons
          </div>
        )}
      </div>

      <BankDetails supplier={supplier} />
      <OwedStrip supplier={supplier} balance={balance} />

      {/* Footer: primary number + call action */}
      <div className="border-t border-gray-100 mt-4 pt-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {primaryPhone ? (
            <>
              <div className="flex items-center gap-1">
                <p className="text-lg font-bold text-gray-900 leading-none truncate">{primaryPhone}</p>
                <CopyButton text={primaryPhone} label="number" size={14} />
              </div>
              <p className="text-[11px] text-gray-400 mt-1 truncate">
                {primaryContact?.name || "Primary contact"}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-gray-400 leading-none">No number on file</p>
              <p className="text-[11px] text-gray-400 mt-1">Add one via Edit</p>
            </>
          )}
        </div>

        {primaryPhone ? (
          <a
            href={`tel:${primaryPhone}`}
            className="flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white text-xs font-bold px-4 py-2.5 rounded-full transition-colors shrink-0"
          >
            <Phone size={13} /> Call
          </a>
        ) : (
          <button
            onClick={() => onEdit(supplier)}
            className="flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white text-xs font-bold px-4 py-2.5 rounded-full transition-colors shrink-0"
          >
            <Plus size={13} /> Contact
          </button>
        )}
      </div>
    </div>
  );
};

// --- "By part" search: which suppliers supply parts matching a name, compared ---
const formatDay = (iso) =>
  iso
    ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "";

const partLabel = (p) => [p.part_name || p.name, p.brand].filter(Boolean).join(" · ");

// A price with the part/brand it was for — names are mixed across brands.
const PricePoint = ({ point, strong }) =>
  point ? (
    <div>
      <p className={`${strong ? "font-black text-gray-900" : "font-semibold text-gray-800"} whitespace-nowrap`}>
        {formatOwed(point.price)}
      </p>
      <p className="text-[11px] text-gray-500 truncate max-w-[180px]" title={partLabel(point)}>
        {partLabel(point)} · {formatDay(point.date)}
      </p>
    </div>
  ) : (
    <span className="text-gray-400">—</span>
  );

const HighlightCard = ({ icon: Icon, tone, label, row, children }) => (
  <div className={`rounded-2xl border p-4 ${tone}`}>
    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest opacity-80">
      <Icon size={14} /> {label}
    </p>
    {row ? (
      <>
        <p className="mt-1.5 text-lg font-black text-gray-900 truncate" title={row.name}>{row.name}</p>
        <div className="text-sm text-gray-700">{children}</div>
      </>
    ) : (
      <p className="mt-1.5 text-sm text-gray-500 italic">No data yet</p>
    )}
  </div>
);

const RowBadges = ({ row, highlights }) => (
  <div className="flex flex-wrap gap-1 mt-1">
    {highlights.most_supplied === row.id && (
      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">Most supplied</span>
    )}
    {highlights.cheapest_ever === row.id && (
      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-green-100 text-green-700">Cheapest ever</span>
    )}
    {highlights.cheapest_latest === row.id && (
      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">Cheapest last price</span>
    )}
    {row.current_for.length > 0 && (
      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-100 text-violet-700">
        Current supplier{row.current_for.length > 1 ? ` (${row.current_for.length} parts)` : ""}
      </span>
    )}
  </div>
);

// Per-part numbers for one supplier.
const PartBreakdown = ({ parts }) =>
  parts.length === 0 ? (
    <p className="text-sm text-gray-500 italic">Set as the current supplier, but no restocks recorded yet.</p>
  ) : (
    <div className="space-y-2">
      {parts.map((p) => (
        <div key={p.part_id} className="grid grid-cols-2 md:grid-cols-5 gap-2 items-start bg-white rounded-lg border border-gray-200 p-3 text-sm">
          <div className="col-span-2 md:col-span-1 min-w-0">
            <p className="font-semibold text-gray-800 truncate" title={p.name}>{p.name}</p>
            <p className="text-[11px] text-gray-500 truncate">{[p.brand, p.part_number].filter(Boolean).join(" · ")}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Units</p>
            <p className="font-semibold">{p.units_supplied}{p.units_returned > 0 && <span className="text-xs text-red-500"> (−{p.units_returned} ret.)</span>}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Lowest</p>
            <p className="font-semibold">{p.lowest_price ? formatOwed(p.lowest_price.price) : "—"}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Last</p>
            <p className="font-semibold">{p.latest_price ? formatOwed(p.latest_price.price) : "—"}</p>
            {p.latest_price && <p className="text-[11px] text-gray-500">{formatDay(p.latest_price.date)}</p>}
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Avg</p>
            <p className="font-semibold">{p.avg_price ? formatOwed(p.avg_price) : "—"}</p>
          </div>
        </div>
      ))}
    </div>
  );

const PartSupplierComparison = ({ query, onOpenSupplier }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) {
      setData(null);
      setLoading(false);
      return undefined;
    }
    let stale = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const result = await fetchPartSupplierComparison(q);
        if (!stale) { setData(result); setError(""); setExpanded(null); }
      } catch (err) {
        if (!stale) setError("Couldn't load the supplier comparison.");
      }
      if (!stale) setLoading(false);
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [q]);

  if (q.length < 2) {
    return (
      <div className="text-center py-12 bg-white rounded-2xl border border-gray-100 shadow-sm">
        <Package size={44} className="mx-auto text-gray-300 mb-2" />
        <p className="text-gray-500">Type a part name or number to see who supplies it and compare prices.</p>
      </div>
    );
  }
  if (error) return <p className="text-red-600 bg-red-50 border border-red-200 rounded-lg p-4">{error}</p>;
  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-500">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-700 mb-2"></div>
        <p>Comparing suppliers...</p>
      </div>
    );
  }

  const { parts, suppliers, highlights } = data;
  const byId = Object.fromEntries(suppliers.filter((r) => r.id !== null).map((r) => [r.id, r]));
  const most = byId[highlights.most_supplied];
  const cheapest = byId[highlights.cheapest_ever];
  const cheapestNow = byId[highlights.cheapest_latest];
  const maxUnits = Math.max(1, ...suppliers.map((r) => r.units_supplied));
  const rowKey = (r) => (r.id === null ? "unknown" : r.id);
  const toggle = (r) => setExpanded((cur) => (cur === rowKey(r) ? null : rowKey(r)));

  const supplierName = (row) =>
    row.id === null ? (
      <span className="font-bold text-gray-500 italic">{row.name}</span>
    ) : (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onOpenSupplier(row.name); }}
        className="font-bold text-gray-900 hover:text-red-700 hover:underline text-left"
        title="Show in the supplier directory"
      >
        {row.name}
      </button>
    );

  return (
    <div className={`space-y-5 transition-opacity ${loading ? "opacity-60" : ""}`}>
      {/* Matched parts */}
      <div>
        <p className="text-sm text-gray-600 mb-2">
          {parts.length === 0
            ? <>No parts match "<b>{q}</b>".</>
            : <><b>{parts.length}</b> part{parts.length === 1 ? "" : "s"} match "<b>{q}</b>"</>}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {parts.slice(0, 12).map((p) => (
            <span key={p.id} className="text-xs bg-white border border-gray-200 text-gray-700 px-2 py-1 rounded-md">
              {p.name}
              {p.brand && <span className="text-gray-500"> · {p.brand}</span>}
              <span className="text-gray-400"> · {p.part_number}</span>
            </span>
          ))}
          {parts.length > 12 && <span className="text-xs text-gray-500 px-2 py-1">+{parts.length - 12} more</span>}
        </div>
      </div>

      {parts.length > 0 && suppliers.length === 0 && (
        <div className="text-center py-10 bg-white rounded-2xl border border-gray-100 shadow-sm">
          <Truck size={44} className="mx-auto text-gray-300 mb-2" />
          <p className="text-gray-500">No supplier or restock history for these parts yet.</p>
        </div>
      )}

      {suppliers.length > 0 && (
        <>
          {/* Highlights */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <HighlightCard icon={Trophy} tone="bg-blue-50 border-blue-200 text-blue-800" label="Most supplied" row={most}>
              {most && <><b>{most.units_supplied}</b> units over {most.deliveries} deliver{most.deliveries === 1 ? "y" : "ies"} · {formatOwed(most.total_spent)}</>}
            </HighlightCard>
            <HighlightCard icon={TrendingDown} tone="bg-green-50 border-green-200 text-green-800" label="Cheapest price ever" row={cheapest}>
              {cheapest && <PricePoint point={cheapest.lowest_price} strong />}
            </HighlightCard>
            <HighlightCard icon={Clock} tone="bg-emerald-50 border-emerald-200 text-emerald-800" label="Cheapest last price" row={cheapestNow}>
              {cheapestNow && <PricePoint point={cheapestNow.latest_price} strong />}
            </HighlightCard>
          </div>

          {/* Desktop table */}
          <div className="hidden md:block bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500">
                <tr>
                  <th className="text-left font-bold px-4 py-3">Supplier</th>
                  <th className="text-left font-bold px-4 py-3 w-48">Units supplied</th>
                  <th className="text-right font-bold px-4 py-3">Deliveries</th>
                  <th className="text-left font-bold px-4 py-3">Lowest price</th>
                  <th className="text-left font-bold px-4 py-3">Last price</th>
                  <th className="text-right font-bold px-4 py-3">Avg price</th>
                  <th className="text-right font-bold px-4 py-3">Total spent</th>
                  <th className="w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {suppliers.map((row) => {
                  const open = expanded === rowKey(row);
                  return (
                    <React.Fragment key={rowKey(row)}>
                      <tr className="hover:bg-gray-50 cursor-pointer align-top" onClick={() => toggle(row)}>
                        <td className="px-4 py-3">
                          {supplierName(row)}
                          <RowBadges row={row} highlights={highlights} />
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-gray-900">
                            {row.units_supplied}
                            {row.units_returned > 0 && <span className="text-xs font-semibold text-red-500"> (−{row.units_returned} returned)</span>}
                          </p>
                          <div className="h-1.5 bg-gray-100 rounded-full mt-1.5">
                            <div className="h-1.5 bg-blue-500 rounded-full" style={{ width: `${(row.units_supplied / maxUnits) * 100}%` }} />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">{row.deliveries}</td>
                        <td className="px-4 py-3"><PricePoint point={row.lowest_price} /></td>
                        <td className="px-4 py-3"><PricePoint point={row.latest_price} /></td>
                        <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{row.avg_price ? formatOwed(row.avg_price) : "—"}</td>
                        <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{formatOwed(row.total_spent)}</td>
                        <td className="px-2 py-3 text-gray-400">
                          <ChevronDown size={18} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={8} className="bg-gray-50 px-4 py-3">
                            <PartBreakdown parts={row.parts} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {suppliers.map((row) => {
              const open = expanded === rowKey(row);
              return (
                <div key={rowKey(row)} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4" onClick={() => toggle(row)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {supplierName(row)}
                      <RowBadges row={row} highlights={highlights} />
                    </div>
                    <ChevronDown size={18} className={`text-gray-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                  </div>
                  <div className="mt-3">
                    <p className="text-sm">
                      <b>{row.units_supplied}</b> units · {row.deliveries} deliver{row.deliveries === 1 ? "y" : "ies"}
                      {row.units_returned > 0 && <span className="text-red-500"> · −{row.units_returned} returned</span>}
                    </p>
                    <div className="h-1.5 bg-gray-100 rounded-full mt-1.5">
                      <div className="h-1.5 bg-blue-500 rounded-full" style={{ width: `${(row.units_supplied / maxUnits) * 100}%` }} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 mt-3 text-sm">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400">Lowest price</p>
                      <PricePoint point={row.lowest_price} />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400">Last price</p>
                      <PricePoint point={row.latest_price} />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400">Avg price</p>
                      <p className="font-semibold">{row.avg_price ? formatOwed(row.avg_price) : "—"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400">Total spent</p>
                      <p className="font-semibold">{formatOwed(row.total_spent)}</p>
                    </div>
                  </div>
                  {open && (
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <PartBreakdown parts={row.parts} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-gray-400">
            Units are net of returns. Fully returned batches are left out of prices. Tap a supplier to see each part.
          </p>
        </>
      )}
    </div>
  );
};

const SupplierPage = () => {
  const location = useLocation();
  const [suppliers, setSuppliers] = useState([]);
  const [balances, setBalances] = useState({});
  const [loading, setLoading] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState(location.state?.search || "");
  // "suppliers" searches the directory; "part" compares suppliers of a part.
  const [searchMode, setSearchMode] = useState("suppliers");
  const [partQuery, setPartQuery] = useState("");

  // UI States
  const [showForm, setShowForm] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);

  // Alert State
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });

  // Delete Modal State
  const [deleteId, setDeleteId] = useState(null); // <--- 2. New State for Delete ID

  // --- 1. Load Data ---
  const loadSuppliers = async () => {
    setLoading(true);
    try {
      const [data, owed] = await Promise.all([
        fetchSuppliers(),
        fetchSupplierBalances().catch(() => []),
      ]);
      setSuppliers(data);
      setBalances(Object.fromEntries(owed.map((b) => [b.supplier, b])));
    } catch (error) {
      console.error("Failed to load suppliers", error);
      setAlertInfo({ type: "error", message: "Failed to load supplier list." });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  // --- 2. Action Handlers ---

  const handleEdit = (supplier) => {
    setEditingSupplier(supplier);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Step 3a: Open the Modal
  const confirmDelete = (id) => {
    setDeleteId(id); // Set the ID to trigger the modal opening
  };

  // Step 3b: Actually Execute Delete (Called by Modal)
  const executeDelete = async () => {
    if (!deleteId) return;

    // Close modal immediately or wait for success (your choice)
    const idToDelete = deleteId;
    setDeleteId(null); // Close modal

    try {
      await deleteSupplier(idToDelete);
      setAlertInfo({
        type: "success",
        message: "Supplier deleted successfully!",
      });
      loadSuppliers();
    } catch (error) {
      setAlertInfo({
        type: "error",
        message:
          error.response?.data?.error ||
          "Failed to delete. Ensure they are not linked to existing parts.",
      });
    }
  };

  const handleFormClose = () => {
    setShowForm(false);
    setEditingSupplier(null);
  };

  const handleFormSubmit = async (formData) => {
    setSaveLoading(true);
    setAlertInfo({ type: "", message: "" });
    try {
      if (editingSupplier) {
        await updateSupplier(editingSupplier.id, formData);
        setAlertInfo({
          type: "success",
          message: "Supplier Updated Successfully!",
        });
      } else {
        await createSupplier(formData);
        setAlertInfo({
          type: "success",
          message: "Supplier Added Successfully!",
        });
      }
      loadSuppliers();
      handleFormClose();
    } catch (error) {
      console.error("Save Error:", error);
      if (error.response && error.response.data) {
        const errorData = error.response.data;
        const errorMessages = Object.values(errorData).flat().join("\n");
        setAlertInfo({
          type: "error",
          message: `Failed to save:\n${errorMessages}`,
        });
      } else {
        setAlertInfo({
          type: "error",
          message: "Network error. Please check your connection.",
        });
      }
    } finally {
      setSaveLoading(false);
    }
  };

  // --- 4. Client-side Search ---
  const filteredSuppliers = suppliers.filter((s) => {
    const searchLower = searchTerm.trim().toLowerCase();
    const matchesName = s.name.toLowerCase().includes(searchLower);
    const matchesContacts = s.contacts && s.contacts.some(
      (c) =>
        (c.name && c.name.toLowerCase().includes(searchLower)) ||
        (c.phones && c.phones.some((p) => p.includes(searchTerm.trim())))
    );
    // Also findable by bank/account, so a payment can be traced back to a supplier.
    const matchesBank =
      (s.bank_name && s.bank_name.toLowerCase().includes(searchLower)) ||
      (s.bank_account_number && s.bank_account_number.toLowerCase().includes(searchLower));
    return matchesName || matchesContacts || matchesBank;
  });

  return (
    <div className="p-4 md:p-8 min-h-screen bg-gray-50 relative">
      {/* --- CONFIRMATION MODAL --- */}
      <ConfirmModal
        isOpen={!!deleteId} // Open if deleteId is not null
        title="Delete Supplier?"
        message="Are you sure you want to remove this supplier? This action cannot be undone."
        onConfirm={executeDelete}
        onCancel={() => setDeleteId(null)}
      />

      {/* --- TOAST ALERT --- */}
      {alertInfo.message && (
        <AlertComponent
          type={alertInfo.type}
          message={alertInfo.message}
          onClose={() => setAlertInfo({ type: "", message: "" })}
        />
      )}

      {/* --- HEADER --- */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-red-900 flex items-center gap-2">
            <Truck className="w-6 h-6 md:w-8 md:h-8" /> Supplier Directory
          </h1>
          <p className="text-gray-600 text-sm mt-1">
            Manage your parts distributors and contacts.
          </p>
        </div>

        <button
          onClick={() => {
            if (showForm) handleFormClose();
            else setShowForm(true);
          }}
          className={`w-full md:w-auto px-6 py-2.5 rounded-lg font-bold shadow transition flex items-center justify-center gap-2 text-white ${
            showForm
              ? "bg-gray-500 hover:bg-gray-600"
              : "bg-red-600 hover:bg-red-700"
          }`}
        >
          {showForm ? <XCircle size={20} /> : <Plus size={20} />}
          {showForm ? "Close Form" : "Add Supplier"}
        </button>
      </div>

      {/* --- FORM SECTION --- */}
      {showForm && (
        <div className="mb-8 animate-fade-in-down">
          <AddSupplierForm
            onSubmit={handleFormSubmit}
            onCancel={handleFormClose}
            editingSupplier={editingSupplier}
            isSaving={saveLoading}
          />
        </div>
      )}

      {/* --- SEARCH BAR --- */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 mb-6">
        <div className="relative w-full md:max-w-md">
          <Search className="absolute left-3 top-3 text-gray-400" size={20} />
          <input
            type="text"
            placeholder={
              searchMode === "part"
                ? "Search a part name or number..."
                : "Search by name, contact person or bank account..."
            }
            className="w-full pl-10 p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-2 focus:ring-red-500 focus:outline-none transition"
            value={searchMode === "part" ? partQuery : searchTerm}
            onChange={(e) =>
              searchMode === "part" ? setPartQuery(e.target.value) : setSearchTerm(e.target.value)
            }
          />
        </div>
        <div className="inline-flex self-start md:self-auto bg-gray-200 rounded-lg p-1 text-sm font-bold">
          {[
            ["suppliers", "Suppliers", Truck],
            ["part", "By part", Package],
          ].map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSearchMode(mode)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-md transition ${
                searchMode === mode ? "bg-white text-red-700 shadow-sm" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* --- SUPPLIERS GRID --- */}
      {searchMode === "part" ? (
        <PartSupplierComparison
          query={partQuery}
          onOpenSupplier={(name) => {
            setSearchTerm(name);
            setSearchMode("suppliers");
          }}
        />
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-500">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-700 mb-2"></div>
          <p>Loading Directory...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-6">
          {filteredSuppliers.length === 0 ? (
            <div className="col-span-full text-center py-10 bg-white rounded-lg shadow border border-gray-100">
              <Truck size={48} className="mx-auto text-gray-300 mb-2" />
              <p className="text-gray-500 italic">
                No suppliers found matching "{searchTerm}".
              </p>
            </div>
          ) : (
            filteredSuppliers.map((supplier) => (
              <SupplierCard
                key={supplier.id}
                supplier={supplier}
                balance={balances[supplier.id]}
                onEdit={handleEdit}
                onDelete={confirmDelete}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default SupplierPage;
