import { useEffect, useRef } from 'react';
import type { GlobalShortcutAction } from '../types/electron';

interface UseKeyboardShortcutsProps {
  isRecording: boolean;
  isInitializing: boolean;
  isProcessingScreenshot: boolean;
  isAreaCaptureMode: boolean;
  isRealtime: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onTakeScreenshot: () => void;
  onEnterAreaCaptureMode: () => void;
  onStartRealtime: () => void;
  onToggleListening: () => void;
}

const LOCAL_KEY_ACTIONS: Record<string, GlobalShortcutAction> = {
  k: 'start-recording',
  p: 'stop-recording',
  ' ': 'toggle-realtime',
  q: 'full-screenshot',
  s: 'area-screenshot'
};

/**
 * Plain keys (K, P, Space, Q, S, arrows) work while the window is focused.
 * Control+Alt+<key> versions are registered globally in the main process.
 */
export const useKeyboardShortcuts = (props: UseKeyboardShortcutsProps) => {
  // Global shortcuts subscribe once, so read the latest state through a ref
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const runAction = (action: GlobalShortcutAction, source: string) => {
      const {
        isRecording,
        isInitializing,
        isProcessingScreenshot,
        isAreaCaptureMode,
        isRealtime,
        onStartRecording,
        onStopRecording,
        onTakeScreenshot,
        onEnterAreaCaptureMode,
        onStartRealtime,
        onToggleListening
      } = propsRef.current;

      switch (action) {
        case 'start-recording':
          if (!isRecording && !isInitializing && !isRealtime) {
            console.log(`⌨️ [RENDERER] ${source} - Starting old mic`);
            onStartRecording();
          }
          break;
        case 'stop-recording':
          if (isRecording) {
            console.log(`⌨️ [RENDERER] ${source} - Stopping old mic`);
            onStopRecording();
          }
          break;
        // Realtime: starts a session, or toggles listening ON/OFF while active.
        // Full stop is mic-icon only.
        case 'toggle-realtime':
          if (isInitializing || isRecording) break;
          if (isRealtime) {
            console.log(`⌨️ [RENDERER] ${source} - Toggle listening`);
            onToggleListening();
          } else {
            console.log(`⌨️ [RENDERER] ${source} - Starting Realtime`);
            onStartRealtime();
          }
          break;
        case 'full-screenshot':
          if (!isProcessingScreenshot) {
            console.log(`⌨️ [RENDERER] ${source} - Taking screenshot`);
            onTakeScreenshot();
          }
          break;
        case 'area-screenshot':
          if (!isAreaCaptureMode && !isProcessingScreenshot) {
            console.log(`⌨️ [RENDERER] ${source} - Entering area capture mode`);
            onEnterAreaCaptureMode();
          }
          break;
        default:
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Window Movement (Arrow Keys)
      if (e.key.startsWith('Arrow')) {
        const direction = e.key.replace('Arrow', '').toLowerCase();
        if (window.Main?.handleDirection) {
          e.preventDefault();
          window.Main.handleDirection(direction);
        }
        return;
      }

      // Block letter shortcuts if typing
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName);
      if (isTyping) return;

      const action = LOCAL_KEY_ACTIONS[e.key.toLowerCase()];
      if (!action) return;
      if (action === 'toggle-realtime') e.preventDefault();
      runAction(action, `"${e.key === ' ' ? 'Space' : e.key.toUpperCase()}" pressed`);
    };

    window.addEventListener('keydown', handleKeyDown);
    const unsubscribeGlobal = window.Main?.onGlobalShortcut?.((action) => runAction(action, `Global shortcut ${action}`));

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unsubscribeGlobal?.();
    };
  }, []);
};
