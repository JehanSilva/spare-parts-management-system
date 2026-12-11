import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, Plus, Search, Trash2, Copy, Car, Phone, Clock, CheckCircle2, ShoppingCart, ArrowUpDown } from "lucide-react";
import { fetchQuotations, deleteQuotation, createQuotation } from "../services/api";
import { QUOTATION_STATUS } from "../components/QuotationDocument";
import { FilterChips, SummaryTile } from "../components/RecordStats";
import TruncatedChip from "../components/TruncatedChip";
import AlertComponent from "../components/AlertComponent";
import ConfirmModal from "../components/ConfirmModal";
import { shopToday } from "../services/clock";

const num = (v) => parseFloat(v || 0) || 0;
const lkr = (v) => `Rs ${num(v).toLocaleString("en-LK", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const shortDate = (iso) =>
  iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
const isOpen = (q) => q.status === "DRAFT" || q.status === "SENT";
const daysLeft = (q) => {
  if (!q.valid_until) return null;
  const ms = new Date(`${q.valid_until}T00:00:00`) - new Date(`${shopToday()}T00:00:00`);
  return Math.round(ms / 86400000);
};

const FILTERS = [
  { id: "all", label: "All", test: () => true },
  { id: "open", label: "Waiting on customer", test: (q) => isOpen(q) && !q.is_expired },
  { id: "expiring", label: "Expiring in 3 days", test: (q) => isOpen(q) && !q.is_expired && daysLeft(q) <= 3 },
  { id: "expired", label: "Expired", test: (q) => q.is_expired },
  { id: "accepted", label: "Accepted", test: (q) => q.status === "ACCEPTED" },
  { id: "sold", label: "Sold", test: (q) => q.status === "CONVERTED" },
  { id: "declined", label: "Declined", test: (q) => q.status === "DECLINED" },
];
const SORTS = [
  { id: "newest", label: "Newest", fn: (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at)) },
  { id: "value", label: "Highest value", fn: (a, b) => num(b.total_amount) - num(a.total_amount) },
  { id: "expiry", label: "Expiring soonest", fn: (a, b) => String(a.valid_until).localeCompare(String(b.valid_until)) },
];

const QuotationListPage = () => {
  const navigate = useNavigate();
  const [quotations, setQuotations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterId, setFilterId] = useState("all");
  const [sortId, setSortId] = useState("newest");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [alertInfo, setAlertInfo] = useState({ type: "", message: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setQuotations(await fetchQuotations(search));
    } catch {
      setAlertInfo({ type: "error", message: "Failed to load quotations." });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  const summary = useMemo(() => {
    const open = quotations.filter((q) => isOpen(q) && !q.is_expired);
    const decided = quotations.filter((q) => ["ACCEPTED", "CONVERTED", "DECLINED"].includes(q.status) || q.is_expired);
    const won = quotations.filter((q) => ["ACCEPTED", "CONVERTED"].includes(q.status));
    const month = shopToday().slice(0, 7);
    const thisMonth = quotations.filter((q) => String(q.date).startsWith(month));
    return {
      openCount: open.length,
      openValue: open.reduce((s, q) => s + num(q.total_amount), 0),
      winRate: decided.length ? Math.round((won.length / decided.length) * 100) : null,
      wonValue: won.reduce((s, q) => s + num(q.total_amount), 0),
      monthCount: thisMonth.length,
      monthValue: thisMonth.reduce((s, q) => s + num(q.total_amount), 0),
      expiring: open.filter((q) => daysLeft(q) <= 3).length,
    };
  }, [quotations]);

  const filter = FILTERS.find((f) => f.id === filterId) || FILTERS[0];
  const sort = SORTS.find((s) => s.id === sortId) || SORTS[0];
  const visible = useMemo(() => quotations.filter(filter.test).sort(sort.fn), [quotations, filter, sort]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteQuotation(deleteTarget.id);
      setAlertInfo({ type: "success", message: `${deleteTarget.quotation_number} deleted.` });
      load();
    } catch {
      setAlertInfo({ type: "error", message: "Failed to delete the quotation." });
    }
    setDeleteTarget(null);
  };

  // A fresh copy dated today — for re-quoting a customer after one expires.
  const duplicate = async (q) => {
    try {
      const copy = await createQuotation({
        customer: q.customer,
        customer_name: q.customer_name,
        customer_phone: q.customer_phone,
        customer_address: q.customer_address,
        vehicle_number: q.vehicle_number,
        make_model: q.make_model,
        date: shopToday(),
        validity_days: q.validity_days,
        discount: q.discount,
        notes: q.notes,
        terms: q.terms,
        show_bank_details: q.show_bank_details,
        items: q.items.map(({ id, line_total, current_stock, current_price, current_cost, ...rest }) => rest),
      });
      navigate(`/quotations/${copy.id}`);
    } catch (err) {
      setAlertInfo({ type: "error", message: err.response?.data?.error || "Couldn't copy the quotation." });
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      {alertInfo.message && <AlertComponent type={alertInfo.type} message={alertInfo.message} onClose={() => setAlertInfo({ type: "", message: "" })} />}
      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Delete quotation?"
        message={`${deleteTarget?.quotation_number} will be deleted. Its number won't be reused.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <div className="p-2 bg-red-50 rounded-xl"><FileText size={22} className="text-red-600" /></div>
            Quotations
          </h1>
          <p className="text-sm text-gray-500 mt-1 ml-1">Price quotes for spare parts, to give to customers before they buy</p>
        </div>
        <Link to="/quotations/new" className="flex items-center gap-2 bg-gray-900 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-800 shadow-md">
          <Plus size={16} /> New quotation
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <SummaryTile
          icon={Clock}
          label="Waiting on customer"
          value={summary.openCount}
          sub={`${lkr(summary.openValue)} quoted${summary.expiring ? ` · ${summary.expiring} expiring soon` : ""}`}
          tone="bg-blue-50 text-blue-600"
          onClick={() => setFilterId(filterId === "open" ? "all" : "open")}
          active={filterId === "open"}
        />
        <SummaryTile
          icon={CheckCircle2}
          label="Accepted rate"
          value={summary.winRate === null ? "—" : `${summary.winRate}%`}
          sub="of quotes that got an answer or expired"
          tone="bg-emerald-50 text-emerald-600"
        />
        <SummaryTile
          icon={ShoppingCart}
          label="Won"
          value={lkr(summary.wonValue)}
          sub="accepted or sold"
          tone="bg-purple-50 text-purple-600"
          onClick={() => setFilterId(filterId === "sold" ? "all" : "sold")}
          active={filterId === "sold"}
        />
        <SummaryTile icon={FileText} label="This month" value={summary.monthCount} sub={`${lkr(summary.monthValue)} quoted`} tone="bg-red-50 text-red-600" />
      </div>

      <div className="flex flex-col md:flex-row gap-3 mb-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 text-gray-400" size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by number, customer, phone, vehicle or part…"
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm"
          />
        </div>
        <label className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 shadow-sm text-sm">
          <ArrowUpDown size={15} className="text-gray-400" />
          <span className="text-gray-500">Sort</span>
          <select value={sortId} onChange={(e) => setSortId(e.target.value)} className="py-2.5 bg-transparent font-semibold text-gray-800 outline-none">
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      </div>
      <div className="mb-5">
        <FilterChips filters={FILTERS} items={quotations} value={filterId} onChange={setFilterId} />
      </div>

      {loading && quotations.length === 0 ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 bg-white rounded-2xl border border-gray-200 animate-pulse" />)}</div>
      ) : visible.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4"><FileText size={32} className="opacity-40" /></div>
          <p className="text-lg font-semibold text-gray-500">No quotations found</p>
          <p className="text-sm mt-1">{quotations.length ? "Nothing matches this filter." : "Create your first quotation with the button above."}</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden divide-y divide-gray-100">
          {visible.map((q) => {
            const status = QUOTATION_STATUS[q.status] || QUOTATION_STATUS.DRAFT;
            const left = daysLeft(q);
            const itemNames = q.items.map((i) => i.description).join(", ");
            return (
              <div
                key={q.id}
                onClick={() => navigate(`/quotations/${q.id}`)}
                className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 px-4 py-3 hover:bg-gray-50 cursor-pointer"
              >
                <div className="md:w-36 shrink-0">
                  <p className="font-mono font-bold text-gray-900">{q.quotation_number}</p>
                  <p className="text-xs text-gray-500">{shortDate(q.date)}</p>
                </div>
                <div className="flex-1 min-w-0">
                  <TruncatedChip text={q.customer_name || "—"} className="block font-bold text-gray-900" />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500">
                    {q.customer_phone && <span className="flex items-center gap-1"><Phone size={11} /> {q.customer_phone}</span>}
                    {q.vehicle_number && <span className="flex items-center gap-1 font-mono"><Car size={11} /> {q.vehicle_number}</span>}
                    <span className="min-w-0 flex-1"><TruncatedChip text={`${q.items.length} item${q.items.length === 1 ? "" : "s"}: ${itemNames}`} className="block" /></span>
                  </div>
                </div>
                <div className="flex items-center gap-3 md:w-80 shrink-0 justify-between md:justify-end">
                  <div className="text-left md:text-right">
                    <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full ${q.is_expired ? "bg-gray-200 text-gray-600" : status.cls}`}>
                      {q.is_expired ? "Expired" : status.label}
                    </span>
                    {isOpen(q) && !q.is_expired && left !== null && (
                      <p className={`text-[11px] mt-0.5 ${left <= 3 ? "text-amber-700 font-semibold" : "text-gray-400"}`}>
                        {left === 0 ? "Expires today" : `${left} day${left === 1 ? "" : "s"} left`}
                      </p>
                    )}
                  </div>
                  <p className="text-base font-extrabold text-gray-900 w-28 text-right">{lkr(q.total_amount)}</p>
                  <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => duplicate(q)} title="Copy as a new quotation dated today" className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-lg">
                      <Copy size={15} />
                    </button>
                    <button onClick={() => setDeleteTarget(q)} title="Delete" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default QuotationListPage;
