import React from 'react';

interface SubtitleOverlayProps {
  text: string;
  phoneConnected: boolean;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({ text, phoneConnected }) => {
  if (!text && !phoneConnected) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
      <div className="max-w-[92%] rounded-xl bg-black/80 px-4 py-2 text-center shadow-lg backdrop-blur-sm">
        {text ? (
          <p className="text-[17px] font-medium leading-snug text-white">{text}</p>
        ) : (
          <p className="text-xs text-gray-300">Phone connected — speak to see captions</p>
        )}
      </div>
    </div>
  );
};
