import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSettings, BILLING_METHODS } from "../context/SettingsContext";
import {
  fetchChequeBanks,
  createChequeBank,
  updateChequeBank,
  deleteChequeBank,
  uploadSignature,
  deleteSignature,
  setSignatureEnabled,
  updateBusinessProfile,
  uploadBusinessLogo,
  deleteBusinessLogo,
} from "../services/api";
import { BusinessContactBlock, BusinessLogo, EMPTY_BUSINESS } from "../components/business";
import { apiErrorMessage } from "../components/apiErrorMessage";
import ConfirmModal from "../components/ConfirmModal";
import {
  Settings,
  Landmark,
  Plus,
  Edit2,
  Trash2,
  Loader2,
  Receipt as ReceiptIcon,
  FileSpreadsheet,
  Check,
  ArrowLeft,
  Info,
  Upload,
  PenLine,
  Building2,
  Image as ImageIcon,
  Save,
} from "lucide-react";

// --- One selectable choice within a setting ---
const OptionChoice = ({ active, title, desc, icon: Icon, onSelect }) => (
  <button
    type="button"
    onClick={onSelect}
    className={`relative flex-1 text-left p-5 rounded-2xl border-2 transition-all duration-200 ${
      active
        ? "border-red-600 bg-red-50/60 shadow-sm"
        : "border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm"
    }`}
  >
    {active && (
      <span className="absolute top-4 right-4 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center">
        <Check size={14} strokeWidth={3} />
      </span>
    )}
    <div
      className={`w-11 h-11 rounded-xl flex items-center justify-center mb-3 ${
        active ? "bg-red-600 text-white" : "bg-gray-100 text-gray-500"
      }`}
    >
      <Icon size={22} />
    </div>
    <h4 className={`font-bold text-lg ${active ? "text-red-800" : "text-gray-800"}`}>{title}</h4>
    <p className="mt-1 text-sm text-gray-500 leading-relaxed pr-6">{desc}</p>
  </button>
);

// --- A titled group of related settings; future settings get their own ---
const SettingGroup = ({ title, desc, children }) => (
  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-6">
    <div className="mb-4">
      <h3 className="font-bold text-gray-800 text-lg">{title}</h3>
      {desc && <p className="text-sm text-gray-500 mt-1">{desc}</p>}
    </div>
    {children}
  </div>
);

// --- Bank accounts the business writes cheques from (shared by everyone, saved on the server) ---
const EMPTY_ACCOUNT = {
  name: "", bank_code: "", branch: "", branch_code: "", account_name: "", account_number: "", notes: "",
};

const fieldCls =
  "w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none";
const fieldLabel = "block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1";

const AccountForm = ({ initial, busy, submitLabel, onSubmit, onCancel }) => {
  const [form, setForm] = useState({ ...EMPTY_ACCOUNT, ...initial });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const field = (key, label, placeholder) => (
    <div>
      <label className={fieldLabel}>{label}</label>
      <input className={fieldCls} value={form[key] ?? ""} onChange={set(key)} placeholder={placeholder} />
    </div>
  );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (form.name.trim() && (await onSubmit(form))) setForm({ ...EMPTY_ACCOUNT });
      }}
      className="rounded-2xl border border-gray-200 bg-gray-50/60 p-4"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className={fieldLabel}>Bank name <span className="text-red-600">*</span></label>
          <input className={fieldCls} value={form.name} onChange={set("name")} placeholder="e.g. Commercial Bank" />
        </div>
        {field("bank_code", "Bank code", "e.g. 7056")}
        {field("branch", "Branch", "e.g. Colombo")}
        {field("branch_code", "Branch code", "e.g. 123")}
        {field("account_name", "Account name", "Name the account is held under")}
        {field("account_number", "Account number", "")}
        <div className="sm:col-span-2">
          <label className={fieldLabel}>Notes</label>
          <textarea rows={2} className={fieldCls} value={form.notes ?? ""} onChange={set("notes")} />
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-100">
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={busy || !form.name.trim()}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white font-bold hover:bg-red-800 disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} {submitLabel}
        </button>
      </div>
    </form>
  );
};

const accountDetails = (b) =>
  [
    b.branch && `${b.branch} branch`,
    b.bank_code && `Bank ${b.bank_code}`,
    b.branch_code && `Branch ${b.branch_code}`,
    b.account_name,
    b.account_number && `A/C ${b.account_number}`,
  ].filter(Boolean).join(" · ");

const BankAccounts = () => {
  const { refreshInvoiceAccounts } = useSettings();
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    try {
      setBanks(await fetchChequeBanks());
      // Invoices and estimates read the chosen accounts from settings.
      refreshInvoiceAccounts();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load the bank accounts."));
    } finally {
      setLoading(false);
    }
  }, [refreshInvoiceAccounts]);

  useEffect(() => { load(); }, [load]);

  // Any number of accounts can be on invoices; each prints on its own line.
  const toggleInvoice = async (bank) => {
    setError("");
    setBanks((list) => list.map((b) => (b.id === bank.id ? { ...b, show_on_invoice: !bank.show_on_invoice } : b)));
    try {
      await updateChequeBank(bank.id, { show_on_invoice: !bank.show_on_invoice });
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not change the invoice setting."));
      await load();
    }
  };

  // Returns true when saved, so the form knows to clear.
  const save = async (form, id) => {
    setBusy(true);
    setError("");
    try {
      if (id) await updateChequeBank(id, form);
      else await createChequeBank(form);
      setEditingId(null);
      setAdding(false);
      await load();
      return true;
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save the bank account."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const bank = confirmDelete;
    setConfirmDelete(null);
    setError("");
    try {
      await deleteChequeBank(bank.id);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not remove the bank account."));
    }
  };

  return (
    <>
      <ConfirmModal
        isOpen={!!confirmDelete}
        title={`Remove ${confirmDelete?.label}?`}
        message="It won't be offered for new cheques. Cheques already written from it keep their bank."
        confirmLabel="Remove"
        tone="danger"
        onConfirm={remove}
        onCancel={() => setConfirmDelete(null)}
      />
      {loading ? (
        <p className="text-sm text-gray-400 flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Loading…</p>
      ) : (
        <div className="space-y-2">
          {banks.length === 0 && !adding && (
            <p className="text-sm text-gray-500 bg-gray-50 rounded-xl p-4">No bank accounts added yet.</p>
          )}
          {banks.map((b) =>
            editingId === b.id ? (
              <AccountForm
                key={b.id}
                initial={b}
                busy={busy}
                submitLabel="Save"
                onSubmit={(form) => save(form, b.id)}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div key={b.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-gray-200">
                <Landmark size={18} className="text-gray-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-800 truncate">{b.name}</p>
                  {accountDetails(b) && <p className="text-xs text-gray-500 truncate">{accountDetails(b)}</p>}
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {b.book_count} cheque book{b.book_count === 1 ? "" : "s"}
                    {b.book_count > 0 && ` · ${b.leaves_left} lea${b.leaves_left === 1 ? "f" : "ves"} left`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleInvoice(b)}
                  role="switch"
                  aria-checked={b.show_on_invoice}
                  className={`shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                    b.show_on_invoice
                      ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                      : "bg-white border-gray-200 text-gray-500 hover:bg-gray-50"
                  }`}
                  title={b.show_on_invoice ? "Printed on invoices and estimates. Click to stop." : "Print this account on invoices and estimates"}
                >
                  <span className={`relative inline-block w-7 h-4 rounded-full transition-colors ${b.show_on_invoice ? "bg-emerald-500" : "bg-gray-300"}`}>
                    <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${b.show_on_invoice ? "left-3.5" : "left-0.5"}`} />
                  </span>
                  <span className="hidden sm:inline">On invoices</span>
                  <span className="sm:hidden">Invoice</span>
                </button>
                <button onClick={() => setEditingId(b.id)} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title="Edit">
                  <Edit2 size={15} />
                </button>
                <button onClick={() => setConfirmDelete(b)} className="p-1.5 rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600" title="Remove">
                  <Trash2 size={15} />
                </button>
              </div>
            )
          )}
        </div>
      )}

      <div className="mt-4">
        {adding ? (
          <AccountForm busy={busy} submitLabel="Add bank account" onSubmit={(form) => save(form)} onCancel={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            onClick={() => { setAdding(true); setEditingId(null); }}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white font-bold hover:bg-red-800"
          >
            <Plus size={16} /> Add bank account
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm font-semibold text-red-600 whitespace-pre-line">{error}</p>}
    </>
  );
};

// --- Authorised signature printed on documents (shared, stored on Cloudinary) ---
const AuthorisedSignature = () => {
  const { signature, setSignature } = useSettings();
  const signatureUrl = signature.url;
  const fromServer = (data) => setSignature({ url: data.url || null, enabled: data.enabled !== false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const inputRef = React.useRef(null);

  const onPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so picking the same file again still fires
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError("Choose a PNG, JPG or WEBP image.");
    if (file.size > 5 * 1024 * 1024) return setError("The image is too large (5 MB max).");
    setError("");
    setBusy(true);
    try {
      fromServer(await uploadSignature(file));
    } catch (err) {
      setError(apiErrorMessage(err, "Could not upload the signature."));
    } finally {
      setBusy(false);
    }
  };

  const onToggle = async () => {
    setError("");
    setBusy(true);
    try {
      fromServer(await setSignatureEnabled(!signature.enabled));
    } catch (err) {
      setError(apiErrorMessage(err, "Could not change the setting."));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async () => {
    setConfirmRemove(false);
    setBusy(true);
    try {
      fromServer(await deleteSignature());
    } catch (err) {
      setError(apiErrorMessage(err, "Could not remove the signature."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
      <ConfirmModal
        isOpen={confirmRemove}
        title="Remove the signature?"
        message="Documents will print a blank signature line until a new one is uploaded."
        onConfirm={onRemove}
        onCancel={() => setConfirmRemove(false)}
      />
      {/* Checkerboard-free white box: what it will look like on paper. */}
      <div className="w-full sm:w-72 h-32 shrink-0 rounded-xl border-2 border-dashed border-gray-200 bg-white flex items-center justify-center p-3">
        {busy ? (
          <Loader2 size={22} className="animate-spin text-gray-400" />
        ) : signatureUrl ? (
          <img
            src={signatureUrl}
            alt="Authorised signature"
            className={`max-h-full max-w-full object-contain transition-opacity ${signature.enabled ? "" : "opacity-30 grayscale"}`}
          />
        ) : (
          <div className="text-center text-gray-400">
            <PenLine size={22} className="mx-auto mb-1" />
            <p className="text-xs font-semibold">No signature uploaded</p>
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-sm text-gray-600">
          Use a PNG with a transparent or white background for the cleanest print. It is printed on estimates,
          vehicle inspection reports and quotations.
        </p>
        {signatureUrl && (
          <button
            type="button"
            onClick={onToggle}
            disabled={busy}
            role="switch"
            aria-checked={signature.enabled}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-bold transition-colors disabled:opacity-60 ${
              signature.enabled
                ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                : "bg-white border-gray-200 text-gray-500 hover:bg-gray-50"
            }`}
            title={signature.enabled ? "Printed on documents. Click to stop." : "Print the signature on documents"}
          >
            <span className={`relative inline-block w-8 h-[18px] rounded-full transition-colors ${signature.enabled ? "bg-emerald-500" : "bg-gray-300"}`}>
              <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-all ${signature.enabled ? "left-4" : "left-0.5"}`} />
            </span>
            {signature.enabled ? "On documents" : "Off — documents print a blank line to sign"}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPick} />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-bold hover:bg-gray-800 disabled:opacity-60"
          >
            <Upload size={15} /> {signatureUrl ? "Replace signature" : "Upload signature"}
          </button>
          {signatureUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-60"
            >
              <Trash2 size={15} /> Remove
            </button>
          )}
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      </div>
    </div>
  );
};

// --- Business profile: who this deployment belongs to (name, address, logo,
// invoice fine print). Every letterhead, receipt and message reads it, so the
// same code serves any business. Saved on the server for everyone. ---
const PROFILE_FIELDS = [
  { key: "business_name", label: "Business name", placeholder: "e.g. Perera Auto Engineers", hint: "As printed on invoices, quotations and estimates." },
  { key: "app_name", label: "App / shop name", placeholder: "e.g. Perera Auto Spares", hint: "Shown in the menu bar, login screen and on receipts." },
  { key: "short_name", label: "Short name", placeholder: "e.g. PAE", hint: "Initials under the logo and in report file names." },
  { key: "phone", label: "Phone", placeholder: "e.g. +94 71 234 5678" },
  { key: "address_line1", label: "Address line 1", placeholder: "e.g. No. 12, Main Street" },
  { key: "address_line2", label: "Address line 2", placeholder: "e.g. Kollupitiya" },
  { key: "city", label: "Town, country", placeholder: "e.g. Colombo, Sri Lanka" },
  { key: "email", label: "Email", placeholder: "e.g. info@example.lk" },
  { key: "website", label: "Website", placeholder: "e.g. www.example.lk" },
  { key: "registration_no", label: "Registration / VAT no.", placeholder: "Optional", hint: "Printed under the address when set." },
];

const pickProfile = (b) =>
  Object.fromEntries(
    [...PROFILE_FIELDS.map((f) => f.key), "tagline", "invoice_terms", "thank_you_note", "inspection_number_start"].map((k) => [
      k,
      b?.[k] ?? (k === "inspection_number_start" ? 0 : ""),
    ])
  );

const BusinessProfile = () => {
  const { business, setBusiness } = useSettings();
  const [form, setForm] = useState(() => pickProfile(business));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const inputRef = React.useRef(null);

  // Follow the server copy until the user starts typing.
  useEffect(() => {
    if (!dirty) setForm(pickProfile(business));
  }, [business, dirty]);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setDirty(true);
    setSaved(false);
  };

  const onSave = async (e) => {
    e.preventDefault();
    if (!form.business_name.trim()) return setError("Enter the business name.");
    setError("");
    setBusy(true);
    try {
      setBusiness(await updateBusinessProfile({ ...form, inspection_number_start: Number(form.inspection_number_start) || 0 }));
      setDirty(false);
      setSaved(true);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save the business profile."));
    } finally {
      setBusy(false);
    }
  };

  const onPickLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError("Choose a PNG, JPG or WEBP image.");
    if (file.size > 5 * 1024 * 1024) return setError("The image is too large (5 MB max).");
    setError("");
    setLogoBusy(true);
    try {
      setBusiness(await uploadBusinessLogo(file));
    } catch (err) {
      setError(apiErrorMessage(err, "Could not upload the logo."));
    } finally {
      setLogoBusy(false);
    }
  };

  const onRemoveLogo = async () => {
    setConfirmRemove(false);
    setLogoBusy(true);
    try {
      setBusiness(await deleteBusinessLogo());
    } catch (err) {
      setError(apiErrorMessage(err, "Could not remove the logo."));
    } finally {
      setLogoBusy(false);
    }
  };

  // The preview shows what's typed, with the saved logo.
  const preview = { ...EMPTY_BUSINESS, ...business, ...form };

  return (
    <form onSubmit={onSave} className="space-y-6">
      <ConfirmModal
        isOpen={confirmRemove}
        title="Remove the logo?"
        message="Documents will print the business name without a logo until a new one is uploaded."
        onConfirm={onRemoveLogo}
        onCancel={() => setConfirmRemove(false)}
      />

      {/* Logo */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
        <div className="w-full sm:w-72 h-32 shrink-0 rounded-xl border-2 border-dashed border-gray-200 bg-white flex items-center justify-center p-3">
          {logoBusy ? (
            <Loader2 size={22} className="animate-spin text-gray-400" />
          ) : business.logo_url ? (
            <img src={business.logo_url} alt="Business logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <div className="text-center text-gray-400">
              <ImageIcon size={22} className="mx-auto mb-1" />
              <p className="text-xs font-semibold">No logo uploaded</p>
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <p className="text-sm text-gray-600">
            Printed on every invoice, receipt, quotation, estimate and report, and shown in the menu bar and browser tab.
            A wide PNG with a transparent background prints best.
          </p>
          <div className="flex flex-wrap gap-2">
            <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickLogo} />
            <button
              type="button"
              disabled={logoBusy}
              onClick={() => inputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-bold hover:bg-gray-800 disabled:opacity-60"
            >
              <Upload size={15} /> {business.logo_url ? "Replace logo" : "Upload logo"}
            </button>
            {business.logo_url && (
              <button
                type="button"
                disabled={logoBusy}
                onClick={() => setConfirmRemove(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-60"
              >
                <Trash2 size={15} /> Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {PROFILE_FIELDS.map((f) => (
          <div key={f.key}>
            <label className={fieldLabel} htmlFor={`bp-${f.key}`}>{f.label}</label>
            <input id={`bp-${f.key}`} className={fieldCls} value={form[f.key]} onChange={set(f.key)} placeholder={f.placeholder} />
            {f.hint && <p className="text-[11px] text-gray-400 mt-1">{f.hint}</p>}
          </div>
        ))}
      </div>

      <div>
        <label className={fieldLabel} htmlFor="bp-tagline">Services line</label>
        <textarea id="bp-tagline" rows={2} className={fieldCls} value={form.tagline} onChange={set("tagline")} placeholder="e.g. Engine repairs, servicing and sales of all kinds of motor spare parts" />
        <p className="text-[11px] text-gray-400 mt-1">Printed under the name on estimates and inspection reports.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <label className={fieldLabel} htmlFor="bp-terms">Invoice terms</label>
          <textarea id="bp-terms" rows={5} className={fieldCls} value={form.invoice_terms} onChange={set("invoice_terms")} placeholder={"One per line, e.g.\nThanks for your business.\nNo refunds on electrical parts."} />
          <p className="text-[11px] text-gray-400 mt-1">The fine print at the foot of every invoice, one term per line.</p>
        </div>
        <div className="space-y-4">
          <div>
            <label className={fieldLabel} htmlFor="bp-thanks">Thank-you line</label>
            <input id="bp-thanks" className={fieldCls} value={form.thank_you_note} onChange={set("thank_you_note")} placeholder="e.g. Thank you for servicing your vehicle with us." />
            <p className="text-[11px] text-gray-400 mt-1">Closes the vehicle service record.</p>
          </div>
          <div>
            <label className={fieldLabel} htmlFor="bp-insp">Inspection numbers continue from</label>
            <input id="bp-insp" type="number" min="0" step="1" className={fieldCls} value={form.inspection_number_start} onChange={set("inspection_number_start")} />
            <p className="text-[11px] text-gray-400 mt-1">The last number in a paper inspection book, if you had one. Leave 0 to start at 00001.</p>
          </div>
        </div>
      </div>

      {/* Live preview of the A4 letterhead block */}
      <div>
        <p className={fieldLabel}>Letterhead preview</p>
        <div className="rounded-xl border border-gray-200 bg-white p-5 flex items-start gap-5 text-[12px] text-gray-800 leading-relaxed">
          <BusinessLogo business={preview} className="w-28 h-auto max-h-24 object-contain" />
          <BusinessContactBlock business={preview} />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy || !dirty}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-700 text-white text-sm font-bold hover:bg-red-800 disabled:opacity-50"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save business profile
        </button>
        {saved && !dirty && (
          <span className="flex items-center gap-1 text-sm font-semibold text-emerald-700">
            <Check size={15} /> Saved
          </span>
        )}
        {error && <span className="text-sm font-semibold text-red-600">{error}</span>}
      </div>
    </form>
  );
};

const OptionsPage = () => {
  const { billingMethod, setBillingMethod } = useSettings();

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="p-4 md:p-8 max-w-5xl mx-auto w-full">
        {/* Header */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-red-700 transition-colors mb-6"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </Link>

        <div className="flex items-center gap-3 mb-8">
          <div className="p-2.5 bg-gray-200 rounded-xl text-gray-700">
            <Settings size={26} />
          </div>
          <div>
            <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">Options</h1>
            <p className="text-gray-500 mt-0.5">Configure how the system behaves.</p>
          </div>
        </div>

        {/* --- Business profile --- */}
        <SettingGroup
          title={
            <span className="flex items-center gap-2">
              <Building2 size={18} className="text-gray-500" /> Business Profile
            </span>
          }
          desc="Your business's name, address, phone and logo, printed on every document and shown throughout the system. Saved for everyone using the system."
        >
          <BusinessProfile />
        </SettingGroup>

        {/* --- Billing --- */}
        <SettingGroup
          title="Billing Method"
          desc="Choose the document generated when a sale is completed — printed, shared to WhatsApp, and reprinted from Sales History."
        >
          <div className="flex flex-col sm:flex-row gap-4">
            <OptionChoice
              active={billingMethod === BILLING_METHODS.RECEIPT}
              onSelect={() => setBillingMethod(BILLING_METHODS.RECEIPT)}
              title="Receipt"
              icon={ReceiptIcon}
              desc="Compact 80mm thermal slip. Best for walk-in counter sales."
            />
            <OptionChoice
              active={billingMethod === BILLING_METHODS.INVOICE}
              onSelect={() => setBillingMethod(BILLING_METHODS.INVOICE)}
              title="Invoice"
              icon={FileSpreadsheet}
              desc="Full A4 invoice with bill-to details, balance due and signature lines."
            />
          </div>
        </SettingGroup>

        {/* --- Bank accounts --- */}
        <SettingGroup
          title="Bank Accounts"
          desc="Your business bank accounts. Switch on “On invoices” for the account(s) customers should pay into — each one switched on is printed on invoices and on estimates that include bank details. They're also the choices for a cheque's bank in Supplier Payments, where cheque books are tracked against them. Saved for everyone using the system."
        >
          <BankAccounts />
        </SettingGroup>

        {/* --- Authorised signature --- */}
        <SettingGroup
          title="Authorised Signature"
          desc="The signature printed on documents. Uploaded once and saved for everyone using the system."
        >
          <AuthorisedSignature />
        </SettingGroup>

        <div className="flex items-start gap-3 text-sm text-gray-500 bg-white border border-gray-100 rounded-2xl p-5">
          <Info size={18} className="shrink-0 mt-0.5 text-gray-400" />
          <p>
            The billing method saves instantly and applies to this device. Other tabs open on this device update
            automatically.
          </p>
        </div>
      </div>
    </div>
  );
};

export default OptionsPage;
