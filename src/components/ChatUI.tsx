/* eslint-disable jsx-a11y/media-has-caption */
/* eslint-disable react/react-in-jsx-scope */
import React, { useRef, useEffect } from 'react';
import { AreaScreenshot } from './AreaScreenshot';

import { useChat } from '../hooks/useChat';
import { useAudioRecording } from '../hooks/useAudioRecording';
import { useScreenshot } from '../hooks/useScreenshot';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useRealtimeConversation } from '../hooks/useRealtimeConversation';

import { MessageList } from './chat/MessageList';
import { InputArea } from './chat/InputArea';
import { ChatHeader } from './chat/ChatHeader';
import { ScreenshotModal } from './chat/ScreenshotModal';

export default function ChatUI() {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const {
    messages,
    input,
    setInput,
    attachedImage,
    setAttachedImage,
    loading,
    useAssistantAPI,
    setUseAssistantAPI,
    handleSend,
    handleSendImage,
    stopGeneration,
    clearChat,
    systemPrompt,
    addRealtimeUserMessage,
    appendRealtimeUserDelta,
    markRealtimeThinking,
    beginRealtimeAssistantTurn,
    appendRealtimeAssistantDelta,
    finishRealtimeAssistantTurn
  } = useChat();

  const {
    isRecording: isRecordingSystem,
    isInitializing,
    isTranscribing,
    startRecording: startSystemRecording,
    stopRecording: stopSystemRecording,
    cancelRecording: cancelSystemRecording
  } = useAudioRecording({
    onTranscriptionComplete: (text) => {
      handleSend(text);
    }
  });

  const {
    isActive: isRealtime,
    isListening,
    statusText: realtimeStatus,
    start: startRealtime,
    stop: stopRealtime,
    toggle: toggleRealtime
  } = useRealtimeConversation({
    instructions: systemPrompt,
    onUserTranscript: addRealtimeUserMessage,
    onUserTranscriptDelta: appendRealtimeUserDelta,
    onSpeechStopped: markRealtimeThinking,
    onAssistantTurnStart: beginRealtimeAssistantTurn,
    onAssistantDelta: appendRealtimeAssistantDelta,
    onAssistantTurnEnd: finishRealtimeAssistantTurn
  });

  const isRealtimeModeActive = isRealtime || isListening;

  const handleStartRealtime = () => {
    if (isRecordingSystem) {
      cancelSystemRecording();
    }
    void startRealtime();
  };

  const handleToggleRealtime = () => {
    if (!isRealtimeModeActive && isRecordingSystem) {
      cancelSystemRecording();
    }
    toggleRealtime();
  };

  const {
    isProcessing: isProcessingScreenshot,
    isAreaCaptureMode,
    setIsAreaCaptureMode,
    screenshotDataUrl,
    takeFullScreenScreenshot: takeScreenshot,
    downloadScreenshot,
    closeScreenshotModal,
    handleAreaCapture
  } = useScreenshot({
    onImageCaptured: (dataUrl) => {
      setAttachedImage(dataUrl);
    }
  });

  useKeyboardShortcuts({
    isRecording: isRecordingSystem,
    isInitializing,
    isProcessingScreenshot,
    isAreaCaptureMode,
    isRealtime: isRealtimeModeActive,
    onStartRecording: startSystemRecording,
    onStopRecording: stopSystemRecording,
    onTakeScreenshot: takeScreenshot,
    onEnterAreaCaptureMode: () => setIsAreaCaptureMode(true),
    onStartRealtime: handleStartRealtime,
    onStopRealtime: stopRealtime,
    onToggleRealtime: handleToggleRealtime
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const resizeStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startScreenX: number;
    startScreenY: number;
    startWidth: number;
    startHeight: number;
    latestScreenX: number;
    latestScreenY: number;
    rafId: number | null;
  }>({
    active: false,
    pointerId: null,
    startScreenX: 0,
    startScreenY: 0,
    startWidth: 0,
    startHeight: 0,
    latestScreenX: 0,
    latestScreenY: 0,
    rafId: null
  });

  const flushCornerResize = () => {
    const state = resizeStateRef.current;
    if (!state.active) return;

    const targetWidth = Math.max(320, Math.round(state.startWidth + (state.latestScreenX - state.startScreenX)));
    const targetHeight = Math.max(350, Math.round(state.startHeight + (state.latestScreenY - state.startScreenY)));
    window?.Main?.setWindowSize?.(targetWidth, targetHeight);
  };

  useEffect(() => {
    return () => {
      if (resizeStateRef.current.rafId !== null) {
        cancelAnimationFrame(resizeStateRef.current.rafId);
      }
      document.body.classList.remove('resizing-window');
    };
  }, []);

  // Handler for cursor corner-drag resizing (reduce or expand window)
  const handleCornerResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const handleEl = e.currentTarget;
    try {
      handleEl.setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture is unavailable
    }

    const state = resizeStateRef.current;
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }

    state.active = true;
    state.pointerId = e.pointerId;
    state.startScreenX = e.screenX;
    state.startScreenY = e.screenY;
    state.latestScreenX = e.screenX;
    state.latestScreenY = e.screenY;
    state.startWidth = window.innerWidth;
    state.startHeight = window.innerHeight;

    document.body.classList.add('resizing-window');

    // Reconcile initial dimensions with actual Electron window bounds (DIPs)
    window?.Main?.getWindowBounds?.()
      .then((bounds) => {
        if (resizeStateRef.current.active && bounds?.width && bounds?.height) {
          resizeStateRef.current.startWidth = bounds.width;
          resizeStateRef.current.startHeight = bounds.height;
        }
      })
      .catch(() => {
        // ignore
      });
  };

  const handleCornerResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = resizeStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    state.latestScreenX = e.screenX;
    state.latestScreenY = e.screenY;

    if (state.rafId === null) {
      state.rafId = requestAnimationFrame(() => {
        resizeStateRef.current.rafId = null;
        flushCornerResize();
      });
    }
  };

  const handleCornerResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = resizeStateRef.current;
    if (!state.active || (state.pointerId !== null && state.pointerId !== e.pointerId)) return;

    state.latestScreenX = e.screenX;
    state.latestScreenY = e.screenY;

    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.latestScreenX !== state.startScreenX || state.latestScreenY !== state.startScreenY) {
      flushCornerResize();
    }

    state.active = false;
    state.pointerId = null;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    document.body.classList.remove('resizing-window');
    document.body.style.cursor = 'default';
    document.documentElement.style.cursor = 'default';
  };

  return (
    <div
      className="flex flex-col h-screen w-full bg-gray-900/50 text-white font-sans antialiased overflow-hidden relative cursor-default !cursor-default"
      style={{ cursor: 'default' }}
    >
      {isAreaCaptureMode && (
        <AreaScreenshot
          onCapture={(blob) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const dataUrl = reader.result as string;
              handleAreaCapture(dataUrl);
            };
            reader.readAsDataURL(blob);
          }}
          onCancel={() => {
            setIsAreaCaptureMode(false);
          }}
        />
      )}

      <ScreenshotModal
        screenshotDataUrl={screenshotDataUrl}
        onClose={closeScreenshotModal}
        onDownload={downloadScreenshot}
      />

      <ChatHeader
        messageCount={messages.length}
        useAssistantAPI={useAssistantAPI}
        setUseAssistantAPI={setUseAssistantAPI}
        clearChat={clearChat}
      />

      <MessageList
        messages={messages}
        loading={loading}
        messagesEndRef={messagesEndRef}
      />

      <InputArea
        input={input}
        setInput={setInput}
        attachedImage={attachedImage}
        onRemoveAttachment={() => setAttachedImage(null)}
        handleSend={() => handleSend()}
        loading={loading}
        stopGeneration={stopGeneration}
        isRecording={isRecordingSystem}
        isTranscribing={isTranscribing}
        startRecording={startSystemRecording}
        stopRecording={stopSystemRecording}
        isRealtime={isRealtime}
        isListening={isListening}
        realtimeStatus={realtimeStatus}
        startRealtime={handleStartRealtime}
        stopRealtime={stopRealtime}
        toggleRealtime={handleToggleRealtime}
        isProcessingScreenshot={isProcessingScreenshot}
        isAreaCaptureMode={isAreaCaptureMode}
        onEnterAreaCaptureMode={() => setIsAreaCaptureMode(true)}
      />

      {/* Interactive Bottom-Right Corner Resize Handle (Normal Arrow Cursor) */}
      <div
        className="undraggable absolute bottom-0 right-0 w-7 h-7 !cursor-default z-50 flex items-end justify-end p-1.5 bg-white/[0.01] text-gray-500 hover:text-white transition-colors select-none touch-none"
        style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
        onPointerDown={handleCornerResizeStart}
        onPointerMove={handleCornerResizeMove}
        onPointerUp={handleCornerResizeEnd}
        onPointerCancel={handleCornerResizeEnd}
        onLostPointerCapture={handleCornerResizeEnd}
      >
        <svg
          className="w-3.5 h-3.5 opacity-60 hover:opacity-100 pointer-events-none"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <line x1="14" y1="6" x2="6" y2="14" strokeLinecap="round" />
          <line x1="14" y1="10" x2="10" y2="14" strokeLinecap="round" />
          <line x1="14" y1="14" x2="14" y2="14" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}
