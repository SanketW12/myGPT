/* eslint-disable jsx-a11y/media-has-caption */
/* eslint-disable react/react-in-jsx-scope */
import React, { useEffect, useRef, useLayoutEffect, useState } from 'react';
import { AreaScreenshot } from './AreaScreenshot';

import { useChat } from '../hooks/useChat';
import { useAudioRecording } from '../hooks/useAudioRecording';
import { useScreenshot } from '../hooks/useScreenshot';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useRealtimeConversation } from '../hooks/useRealtimeConversation';
import { useCaptionRoom } from '../hooks/useCaptionRoom';

import { MessageList } from './chat/MessageList';
import { InputArea } from './chat/InputArea';
import { ChatHeader } from './chat/ChatHeader';
import { ScreenshotModal } from './chat/ScreenshotModal';
import { ClientConfigPanel } from './chat/ClientConfigPanel';
import { SubtitleOverlay } from './chat/SubtitleOverlay';

export default function ChatUI() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastUserMessageRef = useRef<HTMLDivElement>(null);
  const [clientConfigOpen, setClientConfigOpen] = useState(false);
  const [captionsClosed, setCaptionsClosed] = useState(false);
  const captionRoom = useCaptionRoom();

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

  const lastUserIndex = messages.reduce(
    (lastIdx, msg, idx) => (msg.role === 'user' ? idx : lastIdx),
    -1
  );

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    if (lastUserIndex === -1) {
      container.scrollTop = 0;
      return;
    }

    const target = lastUserMessageRef.current;
    if (!target) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const paddingTop = parseFloat(window.getComputedStyle(container).paddingTop) || 0;
    container.scrollTop += targetRect.top - containerRect.top - paddingTop;
  }, [lastUserIndex]);

  useEffect(() => {
    if (!captionRoom.captionText) setCaptionsClosed(false);
  }, [captionRoom.captionText]);

  useEffect(() => {
    setCaptionsClosed(false);
  }, [captionRoom.roomId]);

  // Handler for cursor corner-drag resizing (reduce or expand window)
  const handleCornerResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    let prevX = e.screenX;
    let prevY = e.screenY;

    document.body.classList.add('resizing-window');

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.screenX - prevX;
      const deltaY = moveEvent.screenY - prevY;
      prevX = moveEvent.screenX;
      prevY = moveEvent.screenY;
      if (deltaX !== 0 || deltaY !== 0) {
        window?.Main?.resizeWindow?.(deltaX, deltaY);
      }
    };

    const handleMouseUp = () => {
      document.body.classList.remove('resizing-window');
      document.body.style.cursor = 'default';
      document.documentElement.style.cursor = 'default';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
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
        onOpenClientConfig={() => {
          setClientConfigOpen(true);
          void captionRoom.openNewRoom();
        }}
      />

      <MessageList
        messages={messages}
        loading={loading}
        lastUserIndex={lastUserIndex}
        scrollContainerRef={scrollContainerRef}
        lastUserMessageRef={lastUserMessageRef}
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

      {!captionsClosed && (
        <SubtitleOverlay
          text={captionRoom.captionText}
          phoneConnected={captionRoom.phoneConnected}
          onClose={() => setCaptionsClosed(true)}
        />
      )}

      <ClientConfigPanel
        open={clientConfigOpen}
        creating={captionRoom.creating}
        error={captionRoom.error}
        roomId={captionRoom.roomId}
        joinUrl={captionRoom.joinUrl}
        phoneConnected={captionRoom.phoneConnected}
        onClose={() => setClientConfigOpen(false)}
        onCreateRoom={() => {
          void captionRoom.openNewRoom();
        }}
      />

      {/* Interactive Bottom-Right Corner Resize Handle (Normal Arrow Cursor) */}
      <div
        className="undraggable absolute bottom-0 right-0 w-6 h-6 !cursor-default z-50 flex items-end justify-end p-1 text-gray-500 hover:text-white transition-colors select-none"
        style={{ WebkitAppRegion: 'no-drag', cursor: 'default' } as React.CSSProperties}
        onMouseDown={handleCornerResizeStart}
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
