import React from "react";
import logo from "../assets/logo.png";

// Stand-in for a part with no photo: the NSS logo, faded so it doesn't pass
// for a product image, with a "No image" caption. Fills its container.
const NoImagePreview = ({ className = "", logoClassName = "w-1/2 max-w-[140px]", caption = true }) => (
  <div className={`w-full h-full flex flex-col items-center justify-center gap-1 bg-gray-50 select-none ${className}`}>
    <img src={logo} alt="" draggable={false} className={`h-auto opacity-25 grayscale-[30%] ${logoClassName}`} />
    {caption && (
      <span className="text-[10px] md:text-xs font-semibold uppercase tracking-widest text-gray-400">
        No image
      </span>
    )}
  </div>
);

export default NoImagePreview;
