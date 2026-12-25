import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface SubtitleOverlayProps {
  text: string;
  phoneConnected: boolean;
  onClose: () => void;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({ text, phoneConnected, onClose }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [text]);

  if (!text && !phoneConnected) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
      <div className="undraggable pointer-events-auto relative max-w-[92%] rounded-xl bg-black/80 px-4 py-2 text-center shadow-lg backdrop-blur-sm">
        {text ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="absolute right-1.5 top-1.5 rounded-md p-1 text-gray-300 hover:bg-white/10 hover:text-white"
              title="Close captions"
              aria-label="Close captions"
            >
              <X size={14} />
            </button>
            <div
              ref={scrollRef}
              className="max-h-[3lh] overflow-y-auto pr-6 text-left text-[17px] font-medium leading-[1.4] text-white"
            >
              {text}
            </div>
          </>
        ) : (
          <p className="text-xs text-gray-300">Phone connected — speak to see captions</p>
        )}
      </div>
    </div>
  );
};
