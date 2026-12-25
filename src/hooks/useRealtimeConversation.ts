import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioInput, AudioSourceMode, openAudioInput } from '../audio/audioInput';

interface UseRealtimeConversationProps {
  instructions: string;
  audioSource: AudioSourceMode;
  // Standby: listen locally and open a Realtime session when speech is detected
  autoStart: boolean;
  // itemId / responseId come from the Realtime API so the UI can place each event
  onUserTurnStart: (itemId: string) => void;
  onUserTranscriptDelta: (itemId: string, delta: string) => void;
  onUserTranscript: (itemId: string, text: string) => void;
  onSpeechStopped?: () => void;
  onAssistantDelta: (responseId: string, delta: string) => void;
  onAssistantTurnEnd: (responseId: string, cancelled: boolean) => void;
}

const SAMPLE_RATE = 24000;
// GA Realtime model (beta preview models / OpenAI-Beta header are retired)
const REALTIME_MODEL = 'gpt-realtime-2.1';
// Smaller buffer = audio reaches the server sooner (~85ms @ 24kHz)
const PROCESSOR_BUFFER_SIZE = 2048;
const CHUNK_MS = (PROCESSOR_BUFFER_SIZE / SAMPLE_RATE) * 1000;

// Audio kept while not streaming, replayed once the socket opens so the
// words spoken during connect (~0.5–1s) aren't lost
const PRE_ROLL_CHUNKS = Math.ceil(3000 / CHUNK_MS);
// Local voice detection for standby: speech = RMS above max(floor, noise × ratio)
// for ~250ms straight
const MIN_VOICE_RMS = 0.015;
const NOISE_RATIO = 3;
const VOICE_TRIGGER_CHUNKS = Math.ceil(250 / CHUNK_MS);
// Auto-started sessions close after this much silence, back to free local standby
const AUTO_IDLE_MS = 60_000;
const STANDBY_STATUS = 'Standby — starts when someone speaks';

const rms = (samples: Float32Array) => {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
};

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const floatTo16BitPCM = (input: Float32Array) => {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  let offset = 0;

  for (let i = 0; i < input.length; i += 1, offset += 2) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return buffer;
};

const buildRealtimeInstructions = (instructions: string) => `${instructions.trim()}

Live session: the input is audio from a live interview, and questions may be spoken by the interviewer. Reply in text only, in the format above.`;

// Latency-tuned session: silence-based VAD + text-only output.
// gpt-realtime answers from the audio itself; the transcript is only for display.
const buildGaSessionUpdate = (instructions: string) => ({
  type: 'session.update',
  session: {
    type: 'realtime',
    model: REALTIME_MODEL,
    output_modalities: ['text'],
    instructions: buildRealtimeInstructions(instructions),
    audio: {
      input: {
        format: {
          type: 'audio/pcm',
          rate: SAMPLE_RATE
        },
        // Skip noise_reduction — adds processing latency
        // Deprecated; OpenAI shuts it down on 2027-02-26 (successor: gpt-live-transcribe)
        transcription: {
          model: 'gpt-4o-mini-transcribe'
        },
        turn_detection: {
          // Ends the turn after 400ms of silence (~300ms sooner than semantic VAD).
          // If you keep talking, interrupt_response cancels and re-answers.
          type: 'server_vad',
          threshold: 0.5,
          prefix_padding_ms: 200,
          silence_duration_ms: 400,
          create_response: true,
          interrupt_response: true
        }
      }
    }
  }
});

export const useRealtimeConversation = ({
  instructions,
  audioSource,
  autoStart,
  onUserTurnStart,
  onUserTranscriptDelta,
  onUserTranscript,
  onSpeechStopped,
  onAssistantDelta,
  onAssistantTurnEnd
}: UseRealtimeConversationProps) => {
  const [isActive, setIsActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [statusText, setStatusText] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  // Socket that has received session.update and may receive audio
  const streamingWsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodesRef = useRef<MediaStreamAudioSourceNode[]>([]);
  const muteNodeRef = useRef<GainNode | null>(null);
  const audioInputRef = useRef<AudioInput | null>(null);
  const capturedSourceRef = useRef<AudioSourceMode | null>(null);
  const captureOpeningRef = useRef<Promise<void> | null>(null);
  const preRollRef = useRef<ArrayBuffer[]>([]);
  const voicedChunksRef = useRef(0);
  const noiseFloorRef = useRef(0.005);
  const lastSpeechAtRef = useRef(0);
  const armedRef = useRef(autoStart);
  const autoStartBlockedUntilRef = useRef(0);
  const respondingRef = useRef(false);
  const responseLockRef = useRef(false);
  const hasUnansweredSpeechRef = useRef(false);
  const lastSpaceAtRef = useRef(0);
  const isListeningRef = useRef(false);
  const wantActiveRef = useRef(false);
  const startingRef = useRef(false);

  const onUserTurnStartRef = useRef(onUserTurnStart);
  const onUserTranscriptRef = useRef(onUserTranscript);
  const onUserTranscriptDeltaRef = useRef(onUserTranscriptDelta);
  const onSpeechStoppedRef = useRef(onSpeechStopped);
  const onAssistantDeltaRef = useRef(onAssistantDelta);
  const onAssistantTurnEndRef = useRef(onAssistantTurnEnd);
  const instructionsRef = useRef(instructions);
  const audioSourceRef = useRef(audioSource);
  const startRef = useRef<(() => Promise<void>) | null>(null);

  onUserTurnStartRef.current = onUserTurnStart;
  onUserTranscriptRef.current = onUserTranscript;
  onUserTranscriptDeltaRef.current = onUserTranscriptDelta;
  onSpeechStoppedRef.current = onSpeechStopped;
  onAssistantDeltaRef.current = onAssistantDelta;
  onAssistantTurnEndRef.current = onAssistantTurnEnd;
  instructionsRef.current = instructions;
  audioSourceRef.current = audioSource;

  const ensureMicRunning = useCallback(async () => {
    const ctx = audioContextRef.current;
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
        console.log('🎤 Mic AudioContext resumed');
      } catch (err) {
        console.error('❌ Failed to resume mic AudioContext:', err);
      }
    }
  }, []);

  const teardownMedia = useCallback(() => {
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceNodesRef.current.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    });
    try {
      muteNodeRef.current?.disconnect();
    } catch {
      // ignore
    }

    audioInputRef.current?.stop();

    const captureContext = audioContextRef.current;
    audioContextRef.current = null;
    processorRef.current = null;
    sourceNodesRef.current = [];
    muteNodeRef.current = null;
    audioInputRef.current = null;
    capturedSourceRef.current = null;
    preRollRef.current = [];
    voicedChunksRef.current = 0;

    if (captureContext && captureContext.state !== 'closed') {
      void captureContext.close();
    }
  }, []);

  const setListening = useCallback((next: boolean, status?: string) => {
    isListeningRef.current = next;
    setIsListening(next);
    if (status !== undefined) {
      setStatusText(status);
    } else if (next) {
      setStatusText('Listening ON — Space = done speaking');
    } else {
      setStatusText('Listening OFF — Space = resume');
    }
  }, []);

  /** Close the Realtime socket only; the audio capture may stay open for standby */
  const closeConnection = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    streamingWsRef.current = null;
    respondingRef.current = false;
    responseLockRef.current = false;
    hasUnansweredSpeechRef.current = false;
    isListeningRef.current = false;
    startingRef.current = false;

    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      // A late onclose would clobber a newer session
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }

    setIsActive(false);
    setIsListening(false);
  }, []);

  const cleanup = useCallback(() => {
    closeConnection();
    teardownMedia();
  }, [closeConnection, teardownMedia]);

  /** End the session; in auto-start mode keep listening locally for the next speaker */
  const endSession = useCallback(
    (status = '') => {
      wantActiveRef.current = false;
      closeConnection();
      if (armedRef.current && audioInputRef.current) {
        preRollRef.current = [];
        voicedChunksRef.current = 0;
        setStatusText(status || STANDBY_STATUS);
      } else {
        teardownMedia();
        setStatusText(status);
      }
    },
    [closeConnection, teardownMedia]
  );

  /** Soft pause: listening OFF; generate only once per new utterance */
  const pauseListening = useCallback(() => {
    const ws = wsRef.current;
    if (!wantActiveRef.current || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (!isListeningRef.current) return;

    // Always turn listening off
    setListening(false, 'Listening OFF — Space = resume');
    onSpeechStoppedRef.current?.();

    // Already generating / already forced a response for this turn
    if (respondingRef.current || responseLockRef.current) {
      console.log('⌨️ Soft pause — listening OFF (skip duplicate generate)');
      setStatusText('Listening OFF — generating…');
      return;
    }

    // No new speech since last answer — don't regenerate the same thing
    if (!hasUnansweredSpeechRef.current) {
      console.log('⌨️ Soft pause — listening OFF (no new speech, skip generate)');
      setStatusText('Listening OFF — Space = resume');
      return;
    }

    console.log('⌨️ Soft pause — listening OFF + generate once');
    responseLockRef.current = true;
    hasUnansweredSpeechRef.current = false;
    setStatusText('Listening OFF — generating…');

    try {
      ws.send(JSON.stringify({ type: 'input_audio_buffer.commit' }));
    } catch (err) {
      console.warn('commit failed (may already be committed):', err);
    }

    try {
      ws.send(
        JSON.stringify({
          type: 'response.create',
          response: {
            output_modalities: ['text']
          }
        })
      );
    } catch (err) {
      console.error('response.create failed:', err);
      responseLockRef.current = false;
      setStatusText('Listening OFF — Space = resume');
    }
  }, [setListening]);

  /** Resume listening without ending the session */
  const resumeListening = useCallback(() => {
    if (!wantActiveRef.current || !wsRef.current) return;
    if (isListeningRef.current) return;
    if (respondingRef.current || responseLockRef.current) {
      setStatusText('Still generating… wait, then Space to resume');
      return;
    }

    console.log('⌨️ Resume — listening ON');
    // Fresh listen turn — wait for actual speech before Space can generate again
    hasUnansweredSpeechRef.current = false;
    setListening(true, 'Listening ON — speak, then Space');
  }, [setListening]);

  /** Space while session active: toggle listening on/off (debounced) */
  const toggleListening = useCallback(() => {
    if (!wantActiveRef.current) return;

    const now = Date.now();
    if (now - lastSpaceAtRef.current < 450) {
      return;
    }
    lastSpaceAtRef.current = now;

    if (isListeningRef.current) {
      pauseListening();
    } else {
      resumeListening();
    }
  }, [pauseListening, resumeListening]);

  const sendAudio = (ws: WebSocket, pcm: ArrayBuffer) => {
    try {
      ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: arrayBufferToBase64(pcm) }));
    } catch (err) {
      console.error('❌ Failed to append mic audio:', err);
    }
  };

  const detectVoice = (samples: Float32Array) => {
    const level = rms(samples);
    const threshold = Math.max(MIN_VOICE_RMS, noiseFloorRef.current * NOISE_RATIO);
    if (level > threshold) {
      voicedChunksRef.current += 1;
    } else {
      voicedChunksRef.current = 0;
      noiseFloorRef.current = noiseFloorRef.current * 0.95 + level * 0.05;
    }

    if (voicedChunksRef.current >= VOICE_TRIGGER_CHUNKS) {
      voicedChunksRef.current = 0;
      if (Date.now() < autoStartBlockedUntilRef.current) return;
      console.log(`🗣️ Voice detected (rms ${level.toFixed(3)}) — starting Realtime`);
      void startRef.current?.();
    }
  };

  const handleChunk = (channel: Float32Array) => {
    const samples = new Float32Array(channel.length);
    samples.set(channel);
    const pcm = floatTo16BitPCM(samples);

    const ws = streamingWsRef.current;
    if (wantActiveRef.current && ws && ws === wsRef.current && ws.readyState === WebSocket.OPEN) {
      // Listening OFF (Space soft-pause): do not stream audio
      if (isListeningRef.current) sendAudio(ws, pcm);
      return;
    }

    preRollRef.current.push(pcm);
    if (preRollRef.current.length > PRE_ROLL_CHUNKS) preRollRef.current.shift();

    if (armedRef.current && !wantActiveRef.current) detectVoice(samples);
  };

  /** Open (or reuse) audio capture for the selected source; it feeds standby and the session */
  const ensureCapture = useCallback(async (): Promise<void> => {
    if (captureOpeningRef.current) await captureOpeningRef.current;
    if (audioInputRef.current && capturedSourceRef.current === audioSourceRef.current) return;

    const opening = (async () => {
      teardownMedia();
      const source = audioSourceRef.current;
      const captureContext = new AudioContext({ sampleRate: SAMPLE_RATE });
      audioContextRef.current = captureContext;
      await captureContext.resume();

      let audioInput: AudioInput;
      try {
        audioInput = await openAudioInput(source, {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        });
      } catch (err) {
        if (audioContextRef.current === captureContext) audioContextRef.current = null;
        void captureContext.close();
        throw err;
      }
      audioInputRef.current = audioInput;
      capturedSourceRef.current = source;

      audioInput.streams.forEach((stream) => {
        const track = stream.getAudioTracks()[0];
        console.log('🎤 Audio track:', track?.label, track?.getSettings?.(), 'state:', track?.readyState);
      });

      const sources = audioInput.streams.map((stream) => captureContext.createMediaStreamSource(stream));
      const processor = captureContext.createScriptProcessor(PROCESSOR_BUFFER_SIZE, 1, 1);
      const mute = captureContext.createGain();
      mute.gain.value = 0;

      sourceNodesRef.current = sources;
      processorRef.current = processor;
      muteNodeRef.current = mute;

      // Multiple connections into one input are summed, which mixes mic + speaker
      sources.forEach((node) => node.connect(processor));
      // ScriptProcessor only runs while connected to destination
      processor.connect(mute);
      mute.connect(captureContext.destination);

      processor.onaudioprocess = (event) => {
        if (captureContext.state !== 'running') {
          void captureContext.resume();
          return;
        }
        handleChunk(event.inputBuffer.getChannelData(0));
      };

      audioInput.streams.forEach((stream) => {
        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            console.warn('🎤 Audio track ended unexpectedly:', track.label);
            wantActiveRef.current = false;
            cleanup();
            setStatusText('Audio input stopped — tap mic to restart');
          };
        });
      });
    })();

    captureOpeningRef.current = opening;
    try {
      await opening;
    } finally {
      if (captureOpeningRef.current === opening) captureOpeningRef.current = null;
    }
  }, [cleanup, teardownMedia]);

  const start = useCallback(async () => {
    if (wantActiveRef.current || startingRef.current || wsRef.current) return;
    startingRef.current = true;
    wantActiveRef.current = true;
    isListeningRef.current = true;
    responseLockRef.current = false;
    hasUnansweredSpeechRef.current = false;
    setIsListening(true);
    setStatusText('Connecting…');

    try {
      await ensureCapture();
      if (!wantActiveRef.current) {
        startingRef.current = false;
        return;
      }

      const apiKey = import.meta.env.VITE_API_KEY;
      if (!apiKey) {
        throw new Error('Missing VITE_API_KEY');
      }

      // GA WebSocket: do NOT send openai-beta.realtime-v1 (beta API is retired)
      const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${REALTIME_MODEL}`, [
        'realtime',
        `openai-insecure-api-key.${apiKey}`
      ]);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!wantActiveRef.current || wsRef.current !== ws) return;

        console.log('✅ Realtime GA WS connected (text-only output)');
        setIsActive(true);
        setListening(true, 'Listening ON — Space = done speaking');
        startingRef.current = false;
        lastSpeechAtRef.current = Date.now();

        ws.send(JSON.stringify(buildGaSessionUpdate(instructionsRef.current)));
        // Replay what was said while connecting, then stream live
        preRollRef.current.forEach((pcm) => sendAudio(ws, pcm));
        preRollRef.current = [];
        streamingWsRef.current = ws;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          switch (msg.type) {
            case 'session.created':
            case 'session.updated':
              console.log('📡', msg.type);
              break;
            case 'input_audio_buffer.committed':
              // Also covers turns committed with Space, which may skip speech_started
              if (msg.item_id) onUserTurnStartRef.current(msg.item_id);
              break;
            case 'conversation.item.input_audio_transcription.delta':
              if (msg.delta && msg.item_id) {
                lastSpeechAtRef.current = Date.now();
                if (isListeningRef.current) hasUnansweredSpeechRef.current = true;
                onUserTranscriptDeltaRef.current(msg.item_id, msg.delta);
              }
              break;
            case 'conversation.item.input_audio_transcription.completed':
            case 'conversation.item.input_audio_transcription.done':
              if (msg.item_id) onUserTranscriptRef.current(msg.item_id, msg.transcript || '');
              break;
            case 'conversation.item.input_audio_transcription.failed':
              if (msg.item_id) onUserTranscriptRef.current(msg.item_id, '');
              break;
            case 'input_audio_buffer.speech_stopped':
              lastSpeechAtRef.current = Date.now();
              if (!isListeningRef.current) break;
              setStatusText('Thinking…');
              onSpeechStoppedRef.current?.();
              break;
            case 'response.created':
              respondingRef.current = true;
              responseLockRef.current = true;
              hasUnansweredSpeechRef.current = false;
              setStatusText(isListeningRef.current ? 'Generating…' : 'Listening OFF — generating…');
              break;
            case 'response.output_text.delta':
              if (msg.delta && msg.response_id) {
                onAssistantDeltaRef.current(msg.response_id, msg.delta);
              }
              break;
            case 'input_audio_buffer.speech_started':
              lastSpeechAtRef.current = Date.now();
              if (!isListeningRef.current) break;
              if (msg.item_id) onUserTurnStartRef.current(msg.item_id);
              hasUnansweredSpeechRef.current = true;
              if (respondingRef.current) {
                respondingRef.current = false;
              }
              setStatusText('Listening ON — speak, then Space');
              break;
            case 'response.done':
            case 'response.cancelled': {
              respondingRef.current = false;
              responseLockRef.current = false;
              hasUnansweredSpeechRef.current = false;
              lastSpeechAtRef.current = Date.now();
              const responseId = msg.response?.id || msg.response_id;
              const cancelled = msg.type === 'response.cancelled' || msg.response?.status === 'cancelled';
              if (responseId) onAssistantTurnEndRef.current(responseId, cancelled);
              // Keep listening flag as-is (Space controls it). Don't auto-resume.
              setStatusText(
                isListeningRef.current ? 'Listening ON — speak, then Space' : 'Listening OFF — Space = resume'
              );
              break;
            }
            case 'error': {
              const errMsg = msg.error?.message || JSON.stringify(msg.error);
              console.error('❌ Realtime server error:', msg.error);
              const recoverable = /buffer|cancel|already|empty|too small|no active response/i.test(errMsg || '');
              if (!recoverable) {
                setStatusText(errMsg || 'Realtime error');
              }
              break;
            }
            default:
              break;
          }
        } catch (err) {
          console.error('Error parsing Realtime message', err);
        }
      };

      ws.onerror = (err) => {
        console.error('❌ Realtime WS error', err);
        setStatusText('Realtime connection error');
      };

      // Only unexpected closes reach here; intentional ones detach this handler first
      ws.onclose = (event) => {
        console.warn('🛑 Realtime WS closed', event.code, event.reason || '(no reason)');
        if (wsRef.current !== ws) return;
        endSession(`Disconnected (${event.code}). ${armedRef.current ? 'Back in standby.' : 'Tap mic to restart.'}`);
      };
    } catch (err) {
      console.error('❌ Failed to start Realtime conversation:', err);
      const message = err instanceof Error && err.message ? err.message : 'Could not start audio / Realtime';
      // Stay in standby if capture works, but don't retry on every noise
      autoStartBlockedUntilRef.current = Date.now() + 10_000;
      endSession(armedRef.current && audioInputRef.current ? `${message} — retrying on next voice` : message);
    }
  }, [endSession, ensureCapture, setListening]);
  startRef.current = start;

  const stop = useCallback(() => {
    // Don't instantly re-trigger standby if someone is still talking
    autoStartBlockedUntilRef.current = Date.now() + 3000;
    endSession();
  }, [endSession]);

  // Standby on/off and audio source changes. A running session is left alone;
  // its owner restarts it on source changes.
  useEffect(() => {
    armedRef.current = autoStart;
    if (wantActiveRef.current) return;

    if (!autoStart) {
      if (audioInputRef.current || captureOpeningRef.current) {
        teardownMedia();
        setStatusText('');
      }
      return;
    }

    ensureCapture()
      .then(() => {
        if (armedRef.current && !wantActiveRef.current) setStatusText(STANDBY_STATUS);
      })
      .catch((err) => {
        console.error('❌ Could not start standby listening:', err);
        setStatusText(err instanceof Error && err.message ? err.message : 'Could not start standby listening');
      });
  }, [autoStart, audioSource, ensureCapture, teardownMedia]);

  // Auto-started sessions shouldn't stream (and bill) silence forever
  useEffect(() => {
    if (!autoStart) return undefined;
    const timer = window.setInterval(() => {
      if (!wantActiveRef.current || !wsRef.current || respondingRef.current) return;
      if (Date.now() - lastSpeechAtRef.current > AUTO_IDLE_MS) {
        console.log('💤 No speech for a while — back to standby');
        endSession();
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoStart, endSession]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && (wantActiveRef.current || armedRef.current)) {
        void ensureMicRunning();
      }
    };
    const onFocus = () => {
      if (wantActiveRef.current || armedRef.current) {
        void ensureMicRunning();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [ensureMicRunning]);

  useEffect(() => {
    return () => {
      wantActiveRef.current = false;
      armedRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  return {
    isActive,
    isListening,
    statusText,
    start,
    stop,
    toggleListening
  };
};
