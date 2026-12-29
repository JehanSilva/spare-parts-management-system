import React from "react";

/**
 * The business this deployment belongs to: everything a letterhead, receipt
 * or message says about the shop comes from here, never from the code. The
 * profile is edited in Options -> Business Profile and served by
 * /settings/business/ (see SettingsContext, which loads it and passes it
 * around as `business`).
 *
 * REACT_APP_SHOP_NAME is only the build-time stand-in shown before the
 * profile has ever loaded on this device.
 */
const FALLBACK_NAME = process.env.REACT_APP_SHOP_NAME || "Your Business";

export const EMPTY_BUSINESS = {
  business_name: "",
  short_name: "",
  app_name: "",
  tagline: "",
  address_line1: "",
  address_line2: "",
  city: "",
  phone: "",
  email: "",
  website: "",
  registration_no: "",
  invoice_terms: "",
  thank_you_note: "",
  logo_url: null,
};

/** The registered/trading name for documents. */
export const businessName = (b) => b?.business_name || b?.app_name || FALLBACK_NAME;

/** The app/shop name for the navbar, login screen and receipts. */
export const appName = (b) => b?.app_name || b?.business_name || FALLBACK_NAME;

/** The short mark (e.g. initials). Falls back to the first word of the name. */
export const shortName = (b) => b?.short_name || appName(b).split(/\s+/)[0];

/** Street lines then town, blanks left out. */
export const addressLines = (b) => [b?.address_line1, b?.address_line2, b?.city].filter(Boolean);

/**
 * The address as two lines for A4 letterheads: the street lines run together,
 * then the town.
 */
export const addressTwoLines = (b) => {
  const street = [b?.address_line1, b?.address_line2].filter(Boolean).join(", ");
  return [street, b?.city].filter(Boolean);
};

/** The whole address on one line. */
export const addressOneLine = (b) => addressLines(b).join(", ");

/** "Name, address · phone" for plain text (WhatsApp, print windows, footers). */
export const businessLine = (b) => {
  const where = [businessName(b), addressOneLine(b)].filter(Boolean).join(", ");
  return [where, b?.phone].filter(Boolean).join(" · ");
};

/** The invoice fine print as a list of terms. */
export const invoiceTerms = (b) =>
  String(b?.invoice_terms || "")
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);

/**
 * The uploaded logo, or nothing: with no logo a document simply prints the
 * name. `fallback` renders in its place when there's no logo (e.g. initials).
 */
export const BusinessLogo = ({ business, className = "", style, alt, fallback = null }) => {
  if (!business?.logo_url) return fallback;
  return (
    <img
      src={business.logo_url}
      alt={alt ?? businessName(business)}
      className={className}
      style={style}
      // Cloudinary serves CORS headers; this lets html2canvas (WhatsApp /
      // download as image) draw the logo instead of tainting the canvas.
      crossOrigin="anonymous"
    />
  );
};

/** A square badge with the short name, for places that need a mark but have no logo. */
export const BusinessMark = ({ business, className = "" }) => (
  <span className={`inline-flex items-center justify-center font-black tracking-tight ${className}`}>
    {shortName(business).slice(0, 4).toUpperCase()}
  </span>
);

/**
 * The name-and-address block of the A4 letterheads (invoice, quotation,
 * purchase order): bold name, street, town, phone, then email and
 * registration number when set.
 */
export const BusinessContactBlock = ({ business, className = "", nameClassName = "font-bold text-gray-900" }) => (
  <div className={className}>
    <div className={nameClassName}>{businessName(business)}</div>
    {addressTwoLines(business).map((line) => (
      <div key={line}>{line}</div>
    ))}
    {business?.phone && <div>{business.phone}</div>}
    {business?.email && <div>{business.email}</div>}
    {business?.registration_no && <div>Reg. No. {business.registration_no}</div>}
  </div>
);

/**
 * The centred "trade" letterhead of the estimate and the inspection report:
 * logo with the short mark under it, the name in capitals, the services
 * tagline, then the address left and phone/email right over a rule.
 */
export const TradeLetterhead = ({ business }) => {
  const street = [business?.address_line1, business?.address_line2].filter(Boolean);
  return (
    <>
      <div className="flex items-start gap-4">
        <div className="shrink-0 text-center" style={{ width: "92px" }}>
          {/* Width-only sizing — html2canvas ignores object-fit and would
              stretch a wide mark to fill a fixed box. */}
          <BusinessLogo business={business} alt="" className="w-[84px] h-auto mx-auto" />
          <div className="font-black tracking-[0.15em] text-[12px] -mt-1">{shortName(business)}</div>
        </div>
        <div className="flex-1 text-center">
          <h1
            className="font-black tracking-[0.08em] leading-none text-[25px] uppercase"
            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
          >
            {businessName(business)}
          </h1>
          {business?.tagline && (
            <p className="mt-1.5 text-[9.5px] leading-tight text-gray-900">{business.tagline}</p>
          )}
        </div>
      </div>

      <div className="flex justify-between items-start mt-2 font-bold text-[10.5px]">
        <div className="leading-snug">
          {street.length > 0 && <div>{street.join(", ")},</div>}
          {business?.city && <div>{business.city}</div>}
        </div>
        <div className="leading-snug">
          {business?.phone && (
            <div className="flex gap-2">
              <span className="w-16">Mobile</span>
              <span>: {business.phone}</span>
            </div>
          )}
          {business?.email && (
            <div className="flex gap-2">
              <span className="w-16">Email</span>
              <span>: {business.email}</span>
            </div>
          )}
        </div>
      </div>

      <div className="border-b-2 border-black mt-1.5" />
    </>
  );
};
