import React from "react";
import { ImageOff } from "lucide-react";
import { useSettings } from "../context/SettingsContext";

// Stand-in for a part with no photo: the business's logo, faded so it doesn't
// pass for a product image, with a "No image" caption. Fills its container.
// With no logo uploaded, a plain "no image" icon takes its place.
const NoImagePreview = ({ className = "", logoClassName = "w-1/2 max-w-[140px]", caption = true }) => {
  const { business } = useSettings();
  return (
    <div className={`w-full h-full flex flex-col items-center justify-center gap-1 bg-gray-50 select-none ${className}`}>
      {business.logo_url ? (
        <img src={business.logo_url} alt="" draggable={false} className={`h-auto opacity-25 grayscale-[30%] ${logoClassName}`} />
      ) : (
        <ImageOff className="w-1/3 max-w-[48px] h-auto text-gray-300" strokeWidth={1.5} />
      )}
      {caption && (
        <span className="text-[10px] md:text-xs font-semibold uppercase tracking-widest text-gray-400">
          No image
        </span>
      )}
    </div>
  );
};

export default NoImagePreview;
