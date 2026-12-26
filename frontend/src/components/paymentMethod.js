// How a sale's checkout payment was made, as one short line for receipts,
// invoices and the sales list: "Cash", "Card · 4411",
// "Cheque #004512 · BOC Kandy · 30 Dec 2026". Empty when none was recorded
// (full credit sales, and sales from before the method was asked).
export const PAYMENT_METHOD_LABELS = {
  CASH: "Cash",
  CARD: "Card",
  BANK_TRANSFER: "Bank Transfer",
  CHEQUE: "Cheque",
};

const formatChequeDate = (iso) => {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

export const paymentMethodText = (sale) => {
  const method = sale?.payment_method;
  if (!method) return "";
  const label = PAYMENT_METHOD_LABELS[method] || method;
  if (method === "CHEQUE") {
    return [
      sale.cheque_number ? `${label} #${sale.cheque_number}` : label,
      sale.cheque_bank,
      formatChequeDate(sale.cheque_date),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return sale.payment_reference ? `${label} · ${sale.payment_reference}` : label;
};
