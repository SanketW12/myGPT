import { doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { captionClientUrl, captionDb } from './firebase';

export interface CaptionRoom {
  token: string;
  createdAt: number;
  status: 'waiting' | 'connected' | 'listening';
  clientConnected: boolean;
  partial: string;
  final: string;
  updatedAt: number;
  audioBase64?: string;
  audioMime?: string;
  audioSeq?: number;
  transcriptSeq?: number;
  captionError?: string;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomString = (length: number, alphabet: string) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
};

export const createCaptionRoom = async () => {
  if (!captionDb) {
    throw new Error('Caption relay is not configured. Add the Firebase values to .env.');
  }

  const roomId = randomString(8, ROOM_ALPHABET);
  const token = randomString(24, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
  const now = Date.now();

  await setDoc(doc(captionDb, 'rooms', roomId), {
    token,
    createdAt: now,
    status: 'waiting',
    clientConnected: false,
    partial: '',
    final: '',
    updatedAt: now
  } satisfies CaptionRoom);

  const joinUrl = `${captionClientUrl}/?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`;
  return { roomId, token, joinUrl };
};

export const subscribeCaptionRoom = (
  roomId: string,
  onChange: (room: CaptionRoom | null) => void,
  onError: (message: string) => void
): Unsubscribe => {
  if (!captionDb) {
    onError('Caption relay is not configured.');
    return () => undefined;
  }

  return onSnapshot(
    doc(captionDb, 'rooms', roomId),
    (snapshot) => {
      onChange(snapshot.exists() ? (snapshot.data() as CaptionRoom) : null);
    },
    (error) => onError(error.message)
  );
};
