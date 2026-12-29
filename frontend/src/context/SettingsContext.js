import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { fetchBusinessProfile, fetchChequeBanks, fetchSignature } from "../services/api";
import { EMPTY_BUSINESS, appName } from "../components/business";

// App-wide preferences that are per-device rather than per-account, kept in
// localStorage so a reload (or the auto-logout) doesn't reset them. Currently
// just the billing method: whether a completed sale is documented as an 80mm
// thermal RECEIPT or a full A4 INVOICE.
const STORAGE_KEY = "billing_method";
// The key this used before the app went white-label; read once and moved.
const LEGACY_STORAGE_KEY = "nss_billing_method";
if (localStorage.getItem(STORAGE_KEY) == null && localStorage.getItem(LEGACY_STORAGE_KEY) != null) {
  localStorage.setItem(STORAGE_KEY, localStorage.getItem(LEGACY_STORAGE_KEY));
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}
// The business profile, cached so the first paint (and a print made while
// offline) already shows the right name and logo.
const BUSINESS_KEY = "shop_profile";
const readCachedBusiness = () => {
  try {
    return { ...EMPTY_BUSINESS, ...(JSON.parse(localStorage.getItem(BUSINESS_KEY)) || {}) };
  } catch {
    return EMPTY_BUSINESS;
  }
};
export const BILLING_METHODS = { RECEIPT: "RECEIPT", INVOICE: "INVOICE" };

// --- Favicon: the logo on a white disc, the way the navbar shows it. A logo
// is usually a coloured mark on a transparent background, which disappears
// against a dark tab bar; the disc keeps it readable in any browser theme. ---
const FAVICON_KEY = "shop_favicon_v2";
const readFaviconCache = (src) => {
  try {
    const cached = JSON.parse(localStorage.getItem(FAVICON_KEY));
    return cached?.src === src ? cached.icon : null;
  } catch {
    return null;
  }
};
const setFavicon = (href) => {
  document.querySelectorAll("link[rel~='icon']").forEach((link) => link.remove());
  const link = document.createElement("link");
  link.rel = "icon";
  link.href = href;
  document.head.appendChild(link);
};
// The part of an image that's actually drawn: transparent and near-white
// margins trimmed away. Logos usually carry generous empty space, which at
// favicon size would shrink the mark to a speck.
const inkBounds = (img) => {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const ink = data[i + 3] > 24 && !(data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240);
      if (ink) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w, h }; // nothing found: use it whole
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
};

// Draws the logo, trimmed to its ink and scaled to fill most of the disc,
// centred on a white circle, and returns it as a PNG data URL.
const makeBadgeIcon = (src, size = 128) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const ink = inkBounds(img);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.fill();
        // A wide mark fits the circle's width at 84%; a squarer one is held
        // to 70% so its corners stay inside the circle.
        const ratio = ink.w / ink.h;
        const box = size * (ratio >= 2 ? 0.84 : ratio >= 1.3 ? 0.78 : 0.7);
        const scale = Math.min(box / ink.w, box / ink.h);
        const w = ink.w * scale;
        const h = ink.h * scale;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, ink.x, ink.y, ink.w, ink.h, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        reject(err); // a tainted canvas can't be read or exported
      }
    };
    img.onerror = reject;
    img.src = src;
  });

const SettingsContext = createContext(null);

export const SettingsProvider = ({ children }) => {
  const [billingMethod, setBillingMethodState] = useState(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === BILLING_METHODS.INVOICE ? BILLING_METHODS.INVOICE : BILLING_METHODS.RECEIPT;
  });

  const setBillingMethod = useCallback((method) => {
    const next = method === BILLING_METHODS.INVOICE ? BILLING_METHODS.INVOICE : BILLING_METHODS.RECEIPT;
    setBillingMethodState(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);

  // Bank accounts switched on for invoices (Options -> Bank Accounts). Shared
  // by everyone, so it comes from the server, not localStorage. null until
  // loaded; only fetched once logged in.
  const [invoiceAccounts, setInvoiceAccounts] = useState(null);
  const refreshInvoiceAccounts = useCallback(async () => {
    if (!localStorage.getItem("access_token")) return;
    try {
      const banks = await fetchChequeBanks();
      setInvoiceAccounts(banks.filter((b) => b.show_on_invoice));
    } catch {
      // Keep whatever was showing; the fallback covers a first load failing.
    }
  }, []);
  useEffect(() => {
    refreshInvoiceAccounts();
    window.addEventListener("focus", refreshInvoiceAccounts);
    return () => window.removeEventListener("focus", refreshInvoiceAccounts);
  }, [refreshInvoiceAccounts]);

  // The authorised signature uploaded in Options (Cloudinary URL), printed on
  // estimates, inspection reports and quotations. null = none uploaded, so
  // documents print a blank line to sign by hand. `enabled` is the Options
  // switch: off keeps the image but leaves it off every document.
  const [signature, setSignature] = useState({ url: null, enabled: true });
  const refreshSignature = useCallback(async () => {
    if (!localStorage.getItem("access_token")) return;
    try {
      const data = await fetchSignature();
      setSignature({ url: data.url || null, enabled: data.enabled !== false });
    } catch {
      // Keep whatever was showing.
    }
  }, []);
  useEffect(() => {
    refreshSignature();
    window.addEventListener("focus", refreshSignature);
    return () => window.removeEventListener("focus", refreshSignature);
  }, [refreshSignature]);

  // Who this deployment belongs to (Options -> Business Profile): the name,
  // address and logo every document prints. Public, so it loads on the login
  // page too.
  const [business, setBusinessState] = useState(readCachedBusiness);
  const setBusiness = useCallback((data) => {
    const next = { ...EMPTY_BUSINESS, ...(data || {}) };
    setBusinessState(next);
    localStorage.setItem(BUSINESS_KEY, JSON.stringify(next));
  }, []);
  const refreshBusiness = useCallback(async () => {
    try {
      setBusiness(await fetchBusinessProfile());
    } catch {
      // Keep the cached copy.
    }
  }, [setBusiness]);
  useEffect(() => {
    refreshBusiness();
    window.addEventListener("focus", refreshBusiness);
    return () => window.removeEventListener("focus", refreshBusiness);
  }, [refreshBusiness]);

  // The tab title and favicon follow the profile.
  useEffect(() => {
    document.title = appName(business);
  }, [business]);
  useEffect(() => {
    if (!business.logo_url) return;
    let cancelled = false;
    // Use the last icon made from this logo straight away, then rebuild it.
    const cached = readFaviconCache(business.logo_url);
    if (cached) setFavicon(cached);
    makeBadgeIcon(business.logo_url)
      .then((dataUrl) => {
        if (cancelled) return;
        setFavicon(dataUrl);
        try {
          localStorage.setItem(FAVICON_KEY, JSON.stringify({ src: business.logo_url, icon: dataUrl }));
        } catch {
          // Storage full: the icon is simply rebuilt next load.
        }
      })
      // The image couldn't be drawn (e.g. no CORS headers): use it as it is.
      .catch(() => !cancelled && !cached && setFavicon(business.logo_url));
    return () => {
      cancelled = true;
    };
  }, [business.logo_url]);

  // Keep other open tabs in sync — the POS is often open alongside the
  // dashboard where the setting is changed.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY && e.newValue) setBillingMethodState(e.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <SettingsContext.Provider
      value={{
        billingMethod,
        setBillingMethod,
        invoiceAccounts,
        refreshInvoiceAccounts,
        business,
        setBusiness,
        refreshBusiness,
        // What documents print: the image only while it's switched on.
        signatureUrl: signature.enabled ? signature.url : null,
        signature,
        setSignature,
        isInvoice: billingMethod === BILLING_METHODS.INVOICE,
        // "Invoice" / "Receipt" — for buttons, filenames and messages that
        // should name whatever document the sale actually produces.
        documentLabel: billingMethod === BILLING_METHODS.INVOICE ? "Invoice" : "Receipt",
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within a SettingsProvider");
  return ctx;
};
