export const PAYMENT_MODES = [{ value: "CASH", label: "Cash" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "GPAY", label: "GPay" }, { value: "UPI", label: "UPI" }, { value: "NET_BANKING", label: "Net banking" }];
export function ledgerDateToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function amountToPaise(value) {
  const text = String(value).trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) throw new Error("Enter an amount with up to two decimal places");
  const [whole, fraction = ""] = text.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount > 999999999999) throw new Error("Amount is too large");
  return amount;
}
export const ledgerMoney = value => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format((value || 0) / 100);
export const ledgerDate = value => value ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value + "T00:00:00+05:30")) : "—";
export const balanceLabel = value => value > 0 ? "Outstanding" : value < 0 ? "Advance credit" : "Settled balance";

export function ledgerRows(rows) {
  let balance = 0, debit = 0, credit = 0;
  const items = [...rows].sort((a,b) => a.transaction_date.localeCompare(b.transaction_date) || (a.created_at || "").localeCompare(b.created_at || "") || a.id.localeCompare(b.id)).map(row => {
    const amount = ["posted", "confirmed"].includes(row.status) ? row.amount_paise : 0;
    const debit_paise = row.entry_type === "invoice" || row.direction === "debit" ? amount : 0;
    const credit_paise = row.entry_type === "payment" || row.direction === "credit" ? amount : 0;
    debit += debit_paise; credit += credit_paise; balance += debit_paise - credit_paise;
    return { ...row, debit_paise, credit_paise, balance_paise: balance };
  });
  const debits = items.filter(r => r.debit_paise), credits = items.filter(r => r.credit_paise);
  for (const row of [...debits, ...credits]) {
    row.remaining_paise = row.debit_paise + row.credit_paise;
    row.applications = [];
  }
  let i = 0, j = 0;
  while (i < debits.length && j < credits.length) {
    const d = debits[i], c = credits[j], amount = Math.min(d.remaining_paise, c.remaining_paise);
    for (const [row, other] of [[d,c], [c,d]]) {
      row.remaining_paise -= amount;
      row.applications.push({ reference: other.invoice_number || other.transaction_id || "Opening balance", date: other.transaction_date, amount_paise: amount });
    }
    if (!d.remaining_paise) i++;
    if (!c.remaining_paise) j++;
  }
  return { items: items.reverse(), summary: { debit_paise: debit, credit_paise: credit, balance_paise: balance,
    outstanding_paise: Math.max(0,balance), advance_paise: Math.max(0,-balance), pending_payments: rows.filter(r=>r.status === "pending").length } };
}
