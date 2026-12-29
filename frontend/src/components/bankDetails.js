// The "pay to" bank details printed on invoices and on estimates that ask for
// payment. Which accounts appear is chosen in Options -> Bank Accounts
// ("Show on invoices"); see SettingsContext. Nothing is printed until they've
// loaded: no business's account is written into the code.

// A bank account from the API as [label, value] rows, blanks left out.
export const accountRows = (account) =>
  [
    ["Bank", account.name],
    ["Branch", account.branch],
    ["Account Name", account.account_name],
    ["Account No.", account.account_number],
  ].filter(([, value]) => value);

// The accounts to print, each as rows: the chosen ones (possibly none).
export const invoiceBankRows = (invoiceAccounts) =>
  (invoiceAccounts || []).map(accountRows).filter((rows) => rows.length);
