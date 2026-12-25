import React, { useState } from 'react';
import { Settings } from 'lucide-react';
import { AUDIO_SOURCE_OPTIONS, AudioSourceMode } from '../../audio/audioInput';

interface ChatHeaderProps {
    messageCount: number;
    useMemory: boolean;
    setUseMemory: (use: boolean) => void;
    clearChat: () => void;
    audioSource: AudioSourceMode;
    setAudioSource: (mode: AudioSourceMode) => void;
    autoStartVoice: boolean;
    setAutoStartVoice: (enabled: boolean) => void;
    onOpenClientConfig: () => void;
}

export const ChatHeader: React.FC<ChatHeaderProps> = ({
    messageCount,
    useMemory,
    setUseMemory,
    clearChat,
    audioSource,
    setAudioSource,
    autoStartVoice,
    setAutoStartVoice,
    onOpenClientConfig
}) => {
    const [showSettings, setShowSettings] = useState(false);

    return (
        <div className="p-3 border-b border-gray-700/50 bg-gray-800/40 flex justify-between items-center backdrop-blur-md sticky top-0 z-10">
            <div className="flex items-center gap-3">
                <button
                    onClick={() => setUseMemory(!useMemory)}
                    title={useMemory ? 'Follow-ups use earlier messages as context' : 'Each question is answered on its own (fastest)'}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-2 shadow-sm ${useMemory
                        ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-900/20'
                        : 'bg-green-600 hover:bg-green-700 text-white shadow-green-900/20'
                        }`}
                >
                    <span className="w-2 h-2 bg-white rounded-full animate-pulse"></span>
                    {useMemory ? '🧠 Memory (remembers chat)' : '⚡ Fast (no memory)'}
                </button>
            </div>

            <div className="flex items-center gap-2">
                {messageCount > 0 && (
                    <button
                        onClick={clearChat}
                        className="px-3 py-1 text-sm bg-red-600/10 hover:bg-red-600 text-red-500 hover:text-white border border-red-600/50 rounded-lg transition-all duration-200 font-medium"
                    >
                        Clear Chat
                    </button>
                )}

                <div className="relative">
                    <button
                        onClick={() => setShowSettings(!showSettings)}
                        className={`p-1.5 rounded-lg transition-colors ${showSettings ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-700/60'}`}
                        title="Settings"
                    >
                        <Settings size={18} />
                    </button>

                    {showSettings && (
                        <div className="absolute right-0 mt-2 w-64 p-3 rounded-xl bg-gray-900/95 border border-gray-700 shadow-xl z-20">
                            <label htmlFor="audio-source" className="block text-xs font-semibold text-gray-400 mb-1.5">
                                Audio input
                            </label>
                            <select
                                id="audio-source"
                                value={audioSource}
                                onChange={(e) => setAudioSource(e.target.value as AudioSourceMode)}
                                className="w-full bg-gray-800 text-white text-sm rounded-lg border border-gray-700 px-2 py-1.5 outline-none focus:border-blue-500"
                            >
                                {AUDIO_SOURCE_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                            <p className="mt-2 text-[11px] leading-snug text-gray-500">
                                Speaker captures system audio (the other side of a call). Applies to the realtime mic and K/P recording.
                            </p>

                            <label className="mt-3 pt-3 border-t border-gray-700/70 flex items-start gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={autoStartVoice}
                                    onChange={(e) => setAutoStartVoice(e.target.checked)}
                                    className="mt-0.5 accent-blue-500"
                                />
                                <span>
                                    <span className="block text-sm text-white">Auto-start on voice</span>
                                    <span className="block text-[11px] leading-snug text-gray-500">
                                        Listens on the audio input above and starts voice mode when someone speaks. Nothing is sent until then; goes back to standby after 60s of silence.
                                    </span>
                                </span>
                            </label>

                            <button
                                type="button"
                                onClick={() => {
                                    setShowSettings(false);
                                    onOpenClientConfig();
                                }}
                                className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
                            >
                                Client config
                            </button>
                            <p className="mt-2 text-[11px] leading-snug text-gray-500">
                                Creates a new room and QR. Scan it with the phone client to send live captions here.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
