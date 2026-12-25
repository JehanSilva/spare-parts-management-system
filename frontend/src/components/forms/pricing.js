// Price calculator maths shared by the Add Part form and Quick Restock, so
// both work out prices the same way.
//
//   Markup %            on the cost price      -> selling price = cost × (1 + m/100)
//   Supplier discount % off the selling price  -> cost price    = sell × (1 − d/100)
//   Max discount %      off the selling price  -> minimum price = sell × (1 − d/100)
//
// Supplier discount off the selling price is the same figure as the margin.

export const toPercentString = (n) => String(Number(n.toFixed(1)));

// Markup and supplier discount implied by a cost/selling price pair, as the
// strings the % boxes show ("" when there's nothing to work from).
export const pricesToPercents = (costValue, sellValue) => {
  const cost = parseFloat(costValue);
  const sell = parseFloat(sellValue);
  const valid = cost > 0 && sell > 0;
  return {
    markup: valid ? toPercentString(((sell - cost) / cost) * 100) : "",
    discount: valid ? toPercentString(((sell - cost) / sell) * 100) : "",
  };
};

// Max discount % implied by a selling price and minimum price ("" if none).
export const minPriceToPercent = (sellValue, minValue) => {
  const sell = parseFloat(sellValue);
  const min = parseFloat(minValue);
  return sell > 0 && minValue !== "" && minValue !== null && minValue !== undefined && !isNaN(min) && min <= sell
    ? toPercentString(((sell - min) / sell) * 100)
    : "";
};

export const sellFromMarkup = (cost, markup) => (cost * (1 + markup / 100)).toFixed(2);
// Selling price that leaves `margin`% of it as profit. "" when it can't
// (a 100%+ margin has no price).
export const sellFromMargin = (cost, margin) => (margin < 100 ? (cost / (1 - margin / 100)).toFixed(2) : "");
// Buy price that a selling price implies at a given markup / margin — the
// reverse of sellFromMarkup / sellFromMargin.
export const costFromMarkup = (sell, markup) => (markup > -100 ? (sell / (1 + markup / 100)).toFixed(2) : "");
export const costFromMargin = (sell, margin) => (sell * (1 - margin / 100)).toFixed(2);
export const costFromDiscount = (sell, discount) => (sell * (1 - discount / 100)).toFixed(2);
export const minFromMaxDiscount = (sell, discount) => (sell * (1 - Math.min(discount, 100) / 100)).toFixed(2);

// Keep only digits and one decimal point in a % box.
export const percentOnly = (value) => value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");

// "Profit LKR x · Markup y% · Margin z%" (or the loss) for a cost/sell pair.
export const profitSummary = (cost, sell, formatLKR) => {
  const profit = sell - cost;
  return profit < 0
    ? `Selling below cost — loss ${formatLKR(-profit)}`
    : `Profit ${formatLKR(profit)} · Markup ${toPercentString((profit / cost) * 100)}% · Margin ${toPercentString((profit / sell) * 100)}%`;
};
