import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A chip whose text is cut off with an ellipsis when too long. Hovering (or
 * focusing / tapping) a cut-off chip shows the full text in a tooltip above
 * it. The tooltip is portalled to <body> with position: fixed so scrolling
 * modals, overflow-hidden cards and transformed ancestors don't clip it.
 */
const TruncatedChip = ({ text, className = '' }) => {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);

  const show = () => {
    const el = ref.current;
    if (!el || el.scrollWidth <= el.clientWidth) return; // fits: nothing to preview
    const r = el.getBoundingClientRect();
    setTip({ left: r.left + r.width / 2, top: r.top });
  };
  const hide = () => setTip(null);

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        className={`truncate cursor-default outline-none ${className}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {text}
      </span>
      {tip && createPortal(
        <span
          role="tooltip"
          className="fixed z-[1000] pointer-events-none -translate-x-1/2 -translate-y-full -mt-1.5 max-w-xs whitespace-normal break-words rounded-md bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg"
          style={{ left: tip.left, top: tip.top }}
        >
          {text}
        </span>,
        document.body
      )}
    </>
  );
};

export default TruncatedChip;
