import { useCallback, useEffect, useRef, useState } from 'react';
import { createCaptionRoom, subscribeCaptionRoom, type CaptionRoom } from '../captions/rooms';
import { isCaptionRelayConfigured } from '../captions/firebase';
import { transcribeCaptionAudio } from '../captions/transcribe';

export const useCaptionRoom = () => {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState('');
  const [room, setRoom] = useState<CaptionRoom | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [audioCaption, setAudioCaption] = useState('');
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const lastAudioSeqRef = useRef(0);

  const stopListening = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
  }, []);

  const openNewRoom = useCallback(async () => {
    setCreating(true);
    setError('');
    setAudioCaption('');
    lastAudioSeqRef.current = 0;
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

  useEffect(() => {
    if (!room?.audioSeq || !room.audioBase64 || room.audioSeq === lastAudioSeqRef.current) return;
    lastAudioSeqRef.current = room.audioSeq;
    const mimeType = room.audioMime || 'audio/webm';
    void transcribeCaptionAudio(room.audioBase64, mimeType)
      .then((text) => {
        if (text) setAudioCaption(text);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Could not transcribe phone audio.');
      });
  }, [room]);

  const captionText = (room?.partial && room.partial !== 'Transcribing…' ? room.partial : '') || audioCaption || room?.final || '';
  const phoneConnected = Boolean(room?.clientConnected);

  return {
    configured: isCaptionRelayConfigured,
    roomId,
    joinUrl,
    room,
    creating,
    error,
    captionText: captionText.trim(),
    phoneConnected,
    openNewRoom
  };
};
