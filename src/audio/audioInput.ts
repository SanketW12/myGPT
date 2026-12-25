export type AudioSourceMode = 'mic' | 'speaker' | 'mix';

export const AUDIO_SOURCE_OPTIONS: { value: AudioSourceMode; label: string }[] = [
  { value: 'mix', label: 'Mix (mic + speaker)' },
  { value: 'speaker', label: 'Speaker only' },
  { value: 'mic', label: 'Mic only' }
];

const STORAGE_KEY = 'audioSourceMode';

export const loadAudioSourceMode = (): AudioSourceMode => {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === 'mic' || saved === 'speaker' || saved === 'mix' ? saved : 'mic';
};

export const saveAudioSourceMode = (mode: AudioSourceMode) => {
  localStorage.setItem(STORAGE_KEY, mode);
};

const AUTO_START_STORAGE_KEY = 'autoStartVoice';

export const loadAutoStartVoice = () => localStorage.getItem(AUTO_START_STORAGE_KEY) === 'true';

export const saveAutoStartVoice = (enabled: boolean) => {
  localStorage.setItem(AUTO_START_STORAGE_KEY, String(enabled));
};

export interface AudioInput {
  streams: MediaStream[];
  stop: () => void;
}

const stopStream = (stream: MediaStream) => {
  stream.getTracks().forEach((track) => track.stop());
};

/**
 * System audio via getDisplayMedia; the main process answers with a screen
 * source plus `audio: 'loopback'`. Chromium requires a video track, so it is
 * dropped immediately.
 */
const getSpeakerStream = async (): Promise<MediaStream> => {
  const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  display.getVideoTracks().forEach((track) => {
    track.stop();
    display.removeTrack(track);
  });

  const [audioTrack] = display.getAudioTracks();
  // macOS hands back an already-ended track (no error) when the
  // "System Audio Recording" permission is missing or denied.
  if (!audioTrack || audioTrack.readyState === 'ended') {
    stopStream(display);
    throw new Error(
      'Speaker audio unavailable. Allow "System Audio Recording" for this app (or for the terminal running it in dev) in System Settings → Privacy & Security.'
    );
  }
  return display;
};

export const openAudioInput = async (
  mode: AudioSourceMode,
  micConstraints: MediaTrackConstraints = {}
): Promise<AudioInput> => {
  const streams: MediaStream[] = [];
  const stop = () => streams.forEach(stopStream);

  try {
    if (mode === 'mic' || mode === 'mix') {
      streams.push(await navigator.mediaDevices.getUserMedia({ audio: micConstraints }));
    }
    if (mode === 'speaker' || mode === 'mix') {
      streams.push(await getSpeakerStream());
    }
  } catch (err) {
    stop();
    throw err;
  }

  return { streams, stop };
};

/** Collapse several input streams into one, for consumers like MediaRecorder. */
export const mixToSingleStream = (input: AudioInput): AudioInput => {
  if (input.streams.length === 1) return input;

  const ctx = new AudioContext();
  const destination = ctx.createMediaStreamDestination();
  input.streams.forEach((stream) => ctx.createMediaStreamSource(stream).connect(destination));

  return {
    streams: [destination.stream],
    stop: () => {
      input.stop();
      void ctx.close();
    }
  };
};
