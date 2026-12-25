/* eslint-disable jsx-a11y/media-has-caption */
/* eslint-disable react/react-in-jsx-scope */
import React, { useRef, useEffect, useState } from 'react';
import { AreaScreenshot } from './AreaScreenshot';
import {
  AudioSourceMode,
  loadAudioSourceMode,
  loadAutoStartVoice,
  saveAudioSourceMode,
  saveAutoStartVoice
} from '../audio/audioInput';

import { useChat } from '../hooks/useChat';
import { useAudioRecording } from '../hooks/useAudioRecording';
import { useScreenshot } from '../hooks/useScreenshot';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useRealtimeConversation } from '../hooks/useRealtimeConversation';

import { MessageList } from './chat/MessageList';
import { InputArea } from './chat/InputArea';
import { ChatHeader } from './chat/ChatHeader';
import { ScreenshotModal } from './chat/ScreenshotModal';
import { ClientConfigPanel } from './chat/ClientConfigPanel';
import { SubtitleOverlay } from './chat/SubtitleOverlay';
import { useCaptionRoom } from '../hooks/useCaptionRoom';

export default function ChatUI() {
  const [audioSource, setAudioSource] = useState<AudioSourceMode>(loadAudioSourceMode);
  const [autoStartVoice, setAutoStartVoice] = useState(loadAutoStartVoice);
  // Screenshots wait here until the user sends them, optionally with typed context
  const [attachments, setAttachments] = useState<string[]>([]);
  const [clientConfigOpen, setClientConfigOpen] = useState(false);
  const [captionsClosed, setCaptionsClosed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRoom = useCaptionRoom();

  const {
    messages,
    input,
    setInput,
    loading,
    useMemory,
    setUseMemory,
    handleSend,
    stopGeneration,
    clearChat,
    systemPrompt,
    beginRealtimeUserTurn,
    appendRealtimeUserDelta,
    setRealtimeUserTranscript,
    markRealtimeThinking,
    appendRealtimeAssistantDelta,
    finishRealtimeAssistantTurn
  } = useChat();

  const {
    isRecording: isRecordingSystem,
    isInitializing,
    startRecording: startSystemRecording,
    stopRecording: stopSystemRecording
  } = useAudioRecording({
    audioSource,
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
    toggleListening
  } = useRealtimeConversation({
    instructions: systemPrompt,
    audioSource,
    autoStart: autoStartVoice,
    onUserTurnStart: beginRealtimeUserTurn,
    onUserTranscriptDelta: appendRealtimeUserDelta,
    onUserTranscript: setRealtimeUserTranscript,
    onSpeechStopped: markRealtimeThinking,
    onAssistantDelta: appendRealtimeAssistantDelta,
    onAssistantTurnEnd: finishRealtimeAssistantTurn
  });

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
      setAttachments((prev) => [...prev, dataUrl]);
      inputRef.current?.focus();
    }
  });

  const sendWithAttachments = () => {
    if (!input.trim() && attachments.length === 0) return;
    const images = attachments;
    setAttachments([]);
    void handleSend(undefined, images);
  };

  useKeyboardShortcuts({
    isRecording: isRecordingSystem,
    isInitializing,
    isProcessingScreenshot,
    isAreaCaptureMode,
    isRealtime,
    onStartRecording: startSystemRecording,
    onStopRecording: stopSystemRecording,
    onTakeScreenshot: takeScreenshot,
    onEnterAreaCaptureMode: () => setIsAreaCaptureMode(true),
    onStartRealtime: startRealtime,
    onToggleListening: toggleListening
  });

  const changeAudioSource = (mode: AudioSourceMode) => {
    setAudioSource(mode);
    saveAudioSourceMode(mode);
  };

  const changeAutoStartVoice = (enabled: boolean) => {
    setAutoStartVoice(enabled);
    saveAutoStartVoice(enabled);
  };

  useEffect(() => {
    if (!captionRoom.captionText) setCaptionsClosed(false);
  }, [captionRoom.captionText]);

  useEffect(() => {
    setCaptionsClosed(false);
  }, [captionRoom.roomId]);

  // A live Realtime session keeps its streams, so reconnect it on the new source
  const isRealtimeRef = useRef(isRealtime);
  isRealtimeRef.current = isRealtime;
  const previousAudioSourceRef = useRef(audioSource);
  useEffect(() => {
    if (previousAudioSourceRef.current === audioSource) return;
    previousAudioSourceRef.current = audioSource;
    if (isRealtimeRef.current) {
      stopRealtime();
      void startRealtime();
    }
  }, [audioSource, startRealtime, stopRealtime]);

  return (
    <div className="relative flex flex-col h-screen w-full bg-gray-900/50 text-white font-sans antialiased overflow-hidden">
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
        useMemory={useMemory}
        setUseMemory={setUseMemory}
        clearChat={clearChat}
        audioSource={audioSource}
        setAudioSource={changeAudioSource}
        autoStartVoice={autoStartVoice}
        setAutoStartVoice={changeAutoStartVoice}
        onOpenClientConfig={() => {
          setClientConfigOpen(true);
          void captionRoom.openNewRoom();
        }}
      />

      <MessageList
        messages={messages}
        loading={loading}
      />

      <InputArea
        input={input}
        setInput={setInput}
        handleSend={sendWithAttachments}
        inputRef={inputRef}
        attachments={attachments}
        removeAttachment={(index) => setAttachments((prev) => prev.filter((_, i) => i !== index))}
        loading={loading}
        stopGeneration={stopGeneration}
        isRecording={isRecordingSystem}
        startRecording={startSystemRecording}
        stopRecording={stopSystemRecording}
        isRealtime={isRealtime}
        isListening={isListening}
        realtimeStatus={realtimeStatus}
        startRealtime={startRealtime}
        stopRealtime={stopRealtime}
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
    </div>
  );
}
