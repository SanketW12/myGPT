import React, { useState, useEffect } from 'react';
import { GripHorizontal, Minimize2, Maximize2, Minus, Settings, X } from 'lucide-react';

interface ChatHeaderProps {
    messageCount: number;
    useAssistantAPI: boolean;
    setUseAssistantAPI: (use: boolean) => void;
    clearChat: () => void;
    onOpenClientConfig: () => void;
}

export const ChatHeader: React.FC<ChatHeaderProps> = ({
    messageCount,
    useAssistantAPI,
    setUseAssistantAPI,
    clearChat,
    onOpenClientConfig
}) => {
    const [isCompact, setIsCompact] = useState(false);
    const [showSettings, setShowSettings] = useState(false);

    useEffect(() => {
        // Listen for window size changes from main process if available
        if (window?.Main?.on) {
            window.Main.on('window-size-changed', (data: { isCompact: boolean }) => {
                if (data && typeof data.isCompact === 'boolean') {
                    setIsCompact(data.isCompact);
                    document.body.style.cursor = 'default';
                    document.documentElement.style.cursor = 'default';
                }
            });
        }
    }, []);

    const handleToggleSize = () => {
        if (window?.Main?.toggleWindowSize) {
            window.Main.toggleWindowSize();
            setIsCompact((prev) => !prev);
            document.body.style.cursor = 'default';
            document.documentElement.style.cursor = 'default';
        }
    };

    const handleMinimize = () => {
        window?.Main?.Minimize?.();
    };

    const handleClose = () => {
        window?.Main?.Close?.();
    };

    // Programmatic cursor drag fallback handler for moving window with cursor
    const handleDragMouseDown = (e: React.MouseEvent) => {
        // Only trigger on primary (left) mouse button and ignore interactive elements
        if (e.button !== 0) return;
        if ((e.target as HTMLElement).closest('.undraggable')) return;

        let prevX = e.screenX;
        let prevY = e.screenY;

        const handleMouseMove = (moveEvent: MouseEvent) => {
            const deltaX = moveEvent.screenX - prevX;
            const deltaY = moveEvent.screenY - prevY;
            prevX = moveEvent.screenX;
            prevY = moveEvent.screenY;
            if (deltaX !== 0 || deltaY !== 0) {
                window?.Main?.dragWindow?.(deltaX, deltaY);
            }
        };

        const handleMouseUp = () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
    };

    return (
        <div
            onMouseDown={handleDragMouseDown}
            className="draggable px-3 py-2 border-b border-gray-700/50 bg-gray-800/80 flex justify-between items-center backdrop-blur-md sticky top-0 z-10 select-none cursor-default"
            style={{ WebkitAppRegion: 'drag', cursor: 'default' } as React.CSSProperties}
        >
            {/* Left section: Mode toggle & Clear button */}
            <div className="flex items-center gap-2 shrink-0">
                <button
                    onClick={() => setUseAssistantAPI(!useAssistantAPI)}
                    className={`undraggable px-2.5 py-1 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm cursor-default ${useAssistantAPI
                        ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-900/20'
                        : 'bg-green-600 hover:bg-green-700 text-white shadow-green-900/20'
                        }`}
                    style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                    aria-label="Toggle Assistant / Fast API mode"
                >
                    <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></span>
                    <span>{useAssistantAPI ? 'Assistant' : 'Fast'}</span>
                </button>

                {messageCount > 0 && (
                    <button
                        onClick={clearChat}
                        className="undraggable px-2 py-1 text-xs bg-red-600/10 hover:bg-red-600 text-red-500 hover:text-white border border-red-600/50 rounded-lg transition-colors duration-200 font-medium cursor-default"
                        style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                        aria-label="Clear conversation"
                    >
                        Clear
                    </button>
                )}
            </div>

            {/* Center section: Visual Drag Handle */}
            <div
                className="draggable flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-700/40 hover:bg-gray-700/70 text-gray-300 hover:text-white transition-colors text-xs font-medium tracking-wide mx-2 cursor-default select-none"
                style={{ WebkitAppRegion: 'drag', cursor: 'default' } as React.CSSProperties}
            >
                <GripHorizontal className="w-4 h-4 text-gray-300 pointer-events-none" />
                <span className="text-[11px] opacity-75 hidden sm:inline pointer-events-none">Drag Screen</span>
            </div>

            {/* Right section: Settings and Window Controls */}
            <div className="flex items-center gap-1 shrink-0">
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setShowSettings((open) => !open)}
                        className={`undraggable p-1.5 rounded-md transition-colors cursor-default ${showSettings ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-700/60'}`}
                        style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                        title="Settings"
                    >
                        <Settings className="w-3.5 h-3.5" />
                    </button>

                    {showSettings && (
                        <div
                            className="undraggable absolute right-0 mt-2 w-64 p-3 rounded-xl bg-gray-900/95 border border-gray-700 shadow-xl z-20"
                            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    setShowSettings(false);
                                    onOpenClientConfig();
                                }}
                                className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
                            >
                                Client config
                            </button>
                            <p className="mt-2 text-[11px] leading-snug text-gray-500">
                                Creates a new room and QR. Scan it with the phone client to send live captions here.
                            </p>
                        </div>
                    )}
                </div>

                {/* Reduce / Compact size toggle */}
                <button
                    onClick={handleToggleSize}
                    className="undraggable p-1.5 text-gray-400 hover:text-white hover:bg-gray-700/60 rounded-md transition-colors cursor-default"
                    style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                    aria-label={isCompact ? 'Restore standard size (700x700)' : 'Reduce window size (Compact mode)'}
                >
                    {isCompact ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                </button>

                {/* Minimize window */}
                <button
                    onClick={handleMinimize}
                    className="undraggable p-1.5 text-gray-400 hover:text-white hover:bg-gray-700/60 rounded-md transition-colors cursor-default"
                    style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                    aria-label="Minimize window"
                >
                    <Minus className="w-3.5 h-3.5" />
                </button>

                {/* Close window */}
                <button
                    onClick={handleClose}
                    className="undraggable p-1.5 text-gray-400 hover:text-white hover:bg-red-600/80 rounded-md transition-colors cursor-default"
                    style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
                    aria-label="Close window"
                >
                    <X className="w-3.5 h-3.5" />
                </button>
            </div>
        </div>
    );
};
