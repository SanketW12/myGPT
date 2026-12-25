import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { X } from 'lucide-react';

interface ClientConfigPanelProps {
  open: boolean;
  creating: boolean;
  error: string;
  roomId: string | null;
  joinUrl: string;
  phoneConnected: boolean;
  onClose: () => void;
  onCreateRoom: () => void;
}

export const ClientConfigPanel: React.FC<ClientConfigPanelProps> = ({
  open,
  creating,
  error,
  roomId,
  joinUrl,
  phoneConnected,
  onClose,
  onCreateRoom
}) => {
  if (!open) return null;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-gray-700 bg-gray-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Client config</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-white"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        <p className="mb-3 text-xs leading-relaxed text-gray-400">
          Scan this QR with your phone. The client joins this room and sends live captions here.
        </p>

        {creating && <p className="py-10 text-center text-sm text-gray-300">Creating a new room…</p>}

        {!creating && joinUrl && (
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-xl bg-white p-3">
              <QRCodeSVG value={joinUrl} size={196} />
            </div>
            <p className="text-xs font-semibold tracking-[0.2em] text-white">{roomId}</p>
            <p className="break-all text-center text-[11px] leading-snug text-gray-500">{joinUrl}</p>
            <p className={`text-xs font-medium ${phoneConnected ? 'text-green-400' : 'text-amber-400'}`}>
              {phoneConnected ? 'Phone connected' : 'Waiting for phone…'}
            </p>
          </div>
        )}

        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}

        <button
          type="button"
          onClick={onCreateRoom}
          disabled={creating}
          className="mt-4 w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {joinUrl ? 'Generate new room' : 'Create room'}
        </button>
      </div>
    </div>
  );
};
