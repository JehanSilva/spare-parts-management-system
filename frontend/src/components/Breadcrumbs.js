import React from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight, Home } from "lucide-react";
import { NAV_ITEMS, MORE_ITEMS } from "./Navbar";

// Where you are, under the navbar — only when that says more than the navbar
// already does. Shown in two cases:
//  1. a page reached from another one, e.g. Home › Sales › Customers › <name>;
//  2. a page inside a document builder, e.g. Home › Estimates › Edit estimate.
// A plain section page ("Home › Inventory") gets nothing: the navbar highlight
// and the page heading already say it.
// A page opened from another one (e.g. a customer long-pressed in Sales
// History) gets navigation state { from: { label, path }, crumb } and reads
// Home › Sales › Customers › <crumb>, so the way back is one click.
// Labels come from the navbar's own menus so the two never disagree.
// Not shown on Home (nothing to add) or POS, which fills the screen exactly
// below the navbar.
const HIDDEN = ["/", "/pos", "/login"];

// Sub-pages of the document builders.
const SINGULAR = { quotations: "quotation", estimates: "estimate", inspections: "inspection" };

const Breadcrumbs = () => {
  const { pathname, search, state } = useLocation();
  if (HIDDEN.includes(pathname)) return null;

  const [first, second] = pathname.split("/").filter(Boolean);
  const section = [...NAV_ITEMS, ...MORE_ITEMS].find((i) => i.path === `/${first}`);
  if (!section) return null;

  const from = state?.from?.path && state.from.path !== section.path ? state.from : null;
  if (!from && !second) return null;

  const crumbs = [
    { label: "Home", to: "/" },
    ...(from ? [{ label: from.label, to: from.path }] : []),
    { label: section.label, to: section.path },
    ...(state?.crumb && !second ? [{ label: state.crumb }] : []),
  ];
  if (second) {
    const noun = SINGULAR[first] || "item";
    const supplementary = new URLSearchParams(search).get("supplementary");
    crumbs.push({
      label: second === "new" ? (supplementary ? "New supplementary estimate" : `New ${noun}`) : `Edit ${noun}`,
    });
  }

  return (
    <nav aria-label="Breadcrumb" className="px-4 md:px-8 pt-3 md:pt-4 print:hidden">
      <ol className="flex flex-wrap items-center gap-1 text-xs md:text-sm text-gray-500">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={i} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight size={14} className="text-gray-300 shrink-0" />}
              {last ? (
                <span className="font-semibold text-gray-800 truncate" aria-current="page">{c.label}</span>
              ) : (
                <Link to={c.to} className="flex items-center gap-1 hover:text-red-700 transition-colors truncate">
                  {i === 0 && <Home size={13} className="shrink-0" />}
                  {c.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default Breadcrumbs;
