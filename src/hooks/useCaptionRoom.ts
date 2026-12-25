import { useCallback, useEffect, useRef, useState } from 'react';
import { createCaptionRoom, subscribeCaptionRoom, type CaptionRoom } from '../captions/rooms';
import { isCaptionRelayConfigured } from '../captions/firebase';

export const useCaptionRoom = () => {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState('');
  const [room, setRoom] = useState<CaptionRoom | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const stopListening = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
  }, []);

  const openNewRoom = useCallback(async () => {
    setCreating(true);
    setError('');
    try {
      const created = await createCaptionRoom();
      stopListening();
      setRoomId(created.roomId);
      setJoinUrl(created.joinUrl);
      setRoom(null);
      unsubscribeRef.current = subscribeCaptionRoom(
        created.roomId,
        (next) => setRoom(next),
        (message) => setError(message)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create a caption room.');
    } finally {
      setCreating(false);
    }
  }, [stopListening]);

  useEffect(() => () => stopListening(), [stopListening]);

  const captionText = (room?.final || room?.partial || '').trim();
  const phoneConnected = Boolean(room?.clientConnected);

  return {
    configured: isCaptionRelayConfigured,
    roomId,
    joinUrl,
    room,
    creating,
    error: error || room?.captionError || '',
    captionText,
    phoneConnected,
    openNewRoom
  };
};
