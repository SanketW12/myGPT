import { useCallback, useEffect, useRef, useState } from 'react';

interface UseRealtimeConversationProps {
  instructions: string;
  onUserTranscript: (text: string) => void;
  onUserTranscriptDelta?: (delta: string) => void;
  onSpeechStopped?: () => void;
  onAssistantDelta: (delta: string) => void;
  onAssistantTurnStart: () => void;
  onAssistantTurnEnd?: () => void;
}

const SAMPLE_RATE = 24000;
// GA Realtime model
const REALTIME_MODEL = 'gpt-realtime-2.1';
// Audio processor buffer size (~85ms @ 24kHz)
const PROCESSOR_BUFFER_SIZE = 2048;

// Device classification regexes for strict system-output-only capture (never microphone)
const LOOPBACK_DEVICE_REGEX = /blackhole|loopback|soundflower|stereo mix|vb-audio|cable output|virtual audio/i;
const MICROPHONE_DEVICE_REGEX =
  /\b(mic|microphone|built-in|internal|array|communications|telephony|macbook|airpods|headset|earbuds|webcam|iphone|hands-free)\b/i;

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

/**
 * Linear resampler so PCM sent to the Realtime API is always at SAMPLE_RATE (24kHz)
 * even if the OS audio hardware forces 44.1kHz or 48kHz on the AudioContext.
 */
const resampleToTargetRate = (input: Float32Array, sourceRate: number, targetRate: number): Float32Array => {
  if (sourceRate === targetRate || sourceRate <= 0) {
    return input;
  }
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(low + 1, input.length - 1);
    const frac = srcPos - low;
    output[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return output;
};

// Single-word filler tokens, interjections, and passive acknowledgements
const SINGLE_FILLER_TOKENS = new Set([
  'ok',
  'okk',
  'okkk',
  'okay',
  'mkay',
  'mmkay',
  'k',
  'kk',
  'hmm',
  'hmmm',
  'hmmmm',
  'hm',
  'mhm',
  'mm',
  'uh',
  'um',
  'uhh',
  'umm',
  'ummm',
  'ah',
  'ahh',
  'er',
  'erm',
  'yeah',
  'yep',
  'yup',
  'yea',
  'ya',
  'right',
  'alright',
  'sure',
  'oh',
  'ooh',
  'huh',
  'whoa',
  'wow',
  'ha',
  'haha',
  'hehe',
  'hello',
  'hi',
  'hey',
  'bye',
  'goodbye',
  'thanks',
  'thank',
  'test',
  'testing',
  'yes',
  'no',
  'nope',
  'nah',
  'cool',
  'nice',
  'great',
  'good',
  'fine',
  'true',
  'exactly',
  'indeed',
  'correct',
  'gotcha',
  'what',
  'wait',
  'sorry',
  'pardon',
  'perfect',
  'awesome',
  'wonderful',
  'fantastic',
  'interesting',
  'understood',
  'noted',
  'welcome',
  'please'
]);

// Matches elongated filler interjections like "okkkk", "hmmmm", "uhhhh", "yeahhh"
const ELONGATED_FILLER_REGEX =
  /^(o+k+(a+y+)?|h+m+|m+h*m+|u+[hm]+|a+h+|o+h+|e+r+m*|y+e+a*h*|y+e+p+|y+u+p+|h+u+h+|w+o+w+|h+a+(h+a+)*)$/;

const isFillerToken = (token: string): boolean =>
  SINGLE_FILLER_TOKENS.has(token) || ELONGATED_FILLER_REGEX.test(token);

// Multi-word standalone acknowledgements or conversational noise without a question
const ISOLATED_FILLER_PHRASES = new Set([
  'all right',
  'uh huh',
  'uh-huh',
  'mm hmm',
  'mm-hmm',
  'uh oh',
  'uh-oh',
  'thank you',
  'thanks a lot',
  'got it',
  'i see',
  'makes sense',
  'that makes sense',
  'sounds good',
  'fair enough',
  'okay cool',
  'okay great',
  'okay sure',
  'yeah sure',
  'yeah yeah',
  'okay okay',
  'ok ok',
  'okk okk',
  'right right',
  'one second',
  'one moment',
  'hold on',
  'just a second',
  'just a moment',
  'let me see',
  'let me think',
  'wait a second',
  'wait a minute',
  'give me a second',
  'okay so',
  'alright so',
  'good question',
  'excuse me',
  'come again',
  'say again',
  'say that again',
  'can you repeat',
  'can you hear me',
  'are you there',
  'am i audible',
  'good morning',
  'good afternoon',
  'good evening',
  'how are you',
  'how are you doing',
  'i am good',
  'i am fine',
  'doing good',
  'doing well',
  'nice to meet you',
  'nice meeting you',
  'thank you so much',
  'thanks so much',
  'thank you very much',
  'you are welcome',
  'youre welcome',
  'no problem',
  'no worries',
  'thats fine',
  'that is fine',
  'sounds great',
  'looks good',
  'go ahead',
  'please go ahead',
  'take your time',
  'lets start',
  'let us start',
  'lets begin',
  'let us begin',
  'can you see my screen',
  'is my screen visible',
  'am i visible',
  'you are on mute',
  'youre on mute',
  'you are muted',
  'youre muted',
  'you know',
  'i mean'
]);

const WHISPER_HALLUCINATION_REGEX =
  /\b(thanks for watching|thank you for watching|please subscribe|like and subscribe|subscribe to|subtitles by|captions by|amara\.org|translated by|see you next time|bye bye|blank audio|inaudible|unintelligible|music playing)\b/i;

const TECHNICAL_QUERY_KEYWORDS = new Set([
  'explain',
  'clarify',
  'elaborate',
  'reconcile',
  'docker',
  'kubernetes',
  'typescript',
  'javascript',
  'react',
  'redux',
  'nextjs',
  'python',
  'fastapi',
  'django',
  'flask',
  'pydantic',
  'asyncio',
  'pytest',
  'pytorch',
  'llm',
  'rag',
  'genai',
  'embeddings',
  'langchain',
  'langgraph',
  'transformers',
  'openai',
  'architecture',
  'hydrate',
  'memoize',
  'debounce',
  'throttle',
  'closures',
  'promises',
  'concurrency',
  'goroutines',
  'native',
  'expo',
  'flatlist',
  'sectionlist',
  'scrollview',
  'stylesheet',
  'flexbox',
  'reanimated',
  'hermes',
  'metro',
  'asyncstorage',
  'navigation',
  'webview',
  'ios',
  'android',
  'fabric',
  'turbomodules',
  'jsi',
  'pressable',
  'gesture',
  'deeplink'
]);

const INCOMPLETE_TRAILING_WORDS = new Set([
  'and',
  'or',
  'but',
  'so',
  'because',
  'since',
  'although',
  'though',
  'while',
  'whereas',
  'if',
  'unless',
  'until',
  'when',
  'whenever',
  'where',
  'which',
  'that',
  'who',
  'whom',
  'whose',
  'what',
  'how',
  'why',
  'to',
  'for',
  'of',
  'in',
  'on',
  'at',
  'with',
  'from',
  'by',
  'about',
  'as',
  'into',
  'onto',
  'upon',
  'between',
  'among',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'the',
  'a',
  'an',
  'this',
  'these',
  'those',
  'my',
  'your',
  'our',
  'their',
  'his',
  'her',
  'its',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'am',
  'can',
  'could',
  'would',
  'should',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'like',
  'such',
  'versus',
  'vs',
  'regarding',
  'without',
  'using',
  'whether',
  'explain',
  'describe',
  'tell',
  'give',
  'show',
  'walk',
  'compare',
  'difference',
  'mean',
  'means',
  'called',
  'named',
  'me',
  'us',
  'something',
  'anything',
  'scenario',
  'situation',
  'example',
  'suppose',
  'imagine',
  'assume'
]);

const QUESTION_OR_COMMAND_STARTER_REGEX =
  /^(how|what|why|when|where|which|who|whom|can you|could you|would you|will you|do you|did you|have you|are there|is there|explain|describe|compare|tell me|walk me through|give me|write|implement|design|optimize|debug|difference between)\b/i;

const SETUP_CLAUSE_STARTER_REGEX =
  /^(suppose|imagine|assume|let's say|lets say|say you|if you|when you|given|consider|in a scenario|in case|so basically|okay so|alright so)\b/i;

const EMBEDDED_QUESTION_REGEX =
  /\b(how|what|why|when|where|which|explain|describe|would you|could you|can you|do you|tell me|walk me)\b/i;

/**
 * Evaluates whether a transcript represents clear, meaningful speech from the primary speaker,
 * or if it is merely background noise, acoustic artifacts, or isolated filler reactions (e.g., "OK", "Hmm", "Umm").
 */
const isMeaningfulPrimarySpeech = (text: string): boolean => {
  if (!text) return false;
  const clean = text.trim();
  if (clean.length < 2) return false;

  // Filter out transcription hallucination tags like [Music], [Laughter], [Applause], (Clears throat), etc.
  if (/^(\[[^\]]+\]|\([^)]+\)|\*+[^*]+\*+)$/i.test(clean)) {
    return false;
  }

  // Filter out common Whisper silence/noise hallucinations
  if (WHISPER_HALLUCINATION_REGEX.test(clean)) {
    return false;
  }

  // Must contain alphabetic speech content and mostly standard English/ASCII characters (reject static/garbled noise)
  if (!/[a-zA-Z]/.test(clean)) {
    return false;
  }
  const nonSpaceChars = clean.replace(/\s+/g, '');
  const asciiSpeechChars = nonSpaceChars.match(/[a-zA-Z0-9.,?!'"():;/-]/g)?.length ?? 0;
  if (nonSpaceChars.length > 0 && asciiSpeechChars / nonSpaceChars.length < 0.6) {
    return false;
  }

  const normalized = clean
    .toLowerCase()
    .replace(/^[^\w]+|[^\w]+$/g, '')
    .replace(/\s+/g, ' ');

  if (!normalized || isFillerToken(normalized) || ISOLATED_FILLER_PHRASES.has(normalized)) {
    return false;
  }

  // Tokenize words; discard if every token in the utterance is a filler/acknowledgement (e.g., "Okk, hmm, what?")
  const words = clean.split(/\s+/).filter((w) => w.length > 0);
  const cleanedTokens = words.map((w) => w.toLowerCase().replace(/^[^\w-]+|[^\w-]+$/g, '')).filter(Boolean);
  if (cleanedTokens.length === 0) {
    return false;
  }
  if (cleanedTokens.every((token) => isFillerToken(token))) {
    return false;
  }

  // Single non-filler word is only accepted if it is a clear technical keyword or query command
  if (cleanedTokens.length === 1) {
    return TECHNICAL_QUERY_KEYWORDS.has(cleanedTokens[0]);
  }

  return true;
};

/**
 * Determines how long (in ms) to wait after server VAD silence + transcription completion
 * before concluding the interviewer has finished their complete sentence/question.
 */
const evaluateQuestionCompletionWaitMs = (text: string): number => {
  const clean = text.trim();
  if (!clean) return 2400;

  // Trailing comma, semicolon, colon, dash, or ellipsis strongly indicates continuation
  if (/[,;:\-—]$|\.\.\.$/.test(clean)) {
    return 3000;
  }

  const words = clean.split(/\s+/).filter(Boolean);
  const lastWord = (words[words.length - 1] || '').toLowerCase().replace(/^[^\w]+|[^\w]+$/g, '');

  // If sentence ends on a dangling conjunction/preposition/auxiliary/article/prompt verb, wait patiently for continuation
  if (INCOMPLETE_TRAILING_WORDS.has(lastWord)) {
    return 3000;
  }

  // Scenario/setup starter without a question asked yet (e.g., "Suppose you have a React app...")
  if (SETUP_CLAUSE_STARTER_REGEX.test(clean) && !clean.endsWith('?') && !EMBEDDED_QUESTION_REGEX.test(clean)) {
    return 3000;
  }

  // Short fragments without question mark are very likely mid-thought
  if (words.length <= 5 && !clean.endsWith('?')) {
    return 2800;
  }

  // Very short question ending with '?' (wait in case they add a follow-up qualifier)
  if (clean.endsWith('?') && words.length <= 5) {
    return 1800;
  }

  // Complete question ending with '?' (1500ms on top of 1500ms VAD silence = ~3.0s total silence)
  if (clean.endsWith('?')) {
    return 1500;
  }

  // Clear question/command starter without trailing '?'
  if (QUESTION_OR_COMMAND_STARTER_REGEX.test(clean) && words.length >= 6) {
    return 1800;
  }

  // Declarative context statement: wait patiently for the interviewer to finish their full scenario/question
  return 2400;
};

const isSubstantiveQuestionOrPrompt = (text: string): boolean => {
  if (!isMeaningfulPrimarySpeech(text)) return false;
  const clean = text.trim();
  const tokens = clean
    .split(/\s+/)
    .map((w) => w.toLowerCase().replace(/^[^\w-]+|[^\w-]+$/g, ''))
    .filter(Boolean);

  if (tokens.length >= 4) return true;
  if (clean.endsWith('?') && tokens.length >= 2) return true;
  if (QUESTION_OR_COMMAND_STARTER_REGEX.test(clean) && tokens.length >= 2) return true;
  if (tokens.some((t) => TECHNICAL_QUERY_KEYWORDS.has(t))) return true;
  return false;
};

const normalizeUtteranceForDedup = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isDuplicateRecentUtterance = (
  candidate: string,
  lastSubmitted: { text: string; timestamp: number } | null
): boolean => {
  if (!lastSubmitted || Date.now() - lastSubmitted.timestamp > 30000) {
    return false;
  }
  const normCandidate = normalizeUtteranceForDedup(candidate);
  const normPrev = normalizeUtteranceForDedup(lastSubmitted.text);
  if (!normCandidate || !normPrev) return false;
  if (normCandidate === normPrev) return true;
  if (normPrev.length >= 8 && normPrev.includes(normCandidate)) return true;
  if (normCandidate.length >= 8 && normCandidate.includes(normPrev)) {
    const extraWords = normCandidate.split(' ').length - normPrev.split(' ').length;
    if (extraWords <= 3) return true;
  }

  // Token-overlap guard: catch near-identical repeats or echoed fragments of the just-answered question
  const candWords = normCandidate.split(' ').filter((w) => w.length > 2);
  const prevWords = new Set(normPrev.split(' ').filter((w) => w.length > 2));
  if (candWords.length >= 2 && prevWords.size >= 2) {
    let overlap = 0;
    for (const w of candWords) {
      if (prevWords.has(w)) overlap += 1;
    }
    if (overlap / Math.max(candWords.length, prevWords.size) >= 0.7) {
      return true;
    }
  }
  return false;
};

const appendUniqueTranscript = (existing: string, incoming: string): string => {
  const prev = existing.trim();
  const next = incoming.trim();
  if (!prev) return next;
  if (!next) return prev;

  const normPrev = normalizeUtteranceForDedup(prev);
  const normNext = normalizeUtteranceForDedup(next);
  if (!normNext) return prev;
  if (normPrev === normNext) return prev;
  if (normNext.length >= 8 && (normPrev.endsWith(normNext) || normPrev.includes(normNext))) {
    return prev;
  }
  return `${prev} ${next}`;
};

// Build instructions for live voice listening focusing exclusively on the interviewer's system audio
const buildRealtimeInstructions = (instructions: string) => {
  return `${instructions.trim()}

### PRIMARY SPEAKER AUDIO FILTERING & INTERACTION RULES:
- You are receiving system output audio exclusively (the interviewer's voice).
- Focus EXCLUSIVELY on the interviewer's clear and meaningful human speech.
- STRICTLY IGNORE background noise, environmental sounds, side conversations, room murmurs, and secondary speakers.
- STRICTLY IGNORE isolated filler words, acknowledgments, or brief reactions such as "OK", "Okk", "Okay", "Hmm", "What?", "Wait what?", "Sorry?", "Pardon?", "Uh", "Um", "Yeah", "Right", "Ah", "Sure", "Got it", "Makes sense", or random ambient sounds when they are not part of a coherent question or substantive technical discussion.
- Only respond when the primary speaker has expressed a clear, complete question, prompt, or technical statement.
- Reply with TEXT ONLY (no audio output).
- Always cover both React.js and React Native wherever the concept is applicable, and follow the mandatory 4-part response structure: 1. Direct Answer, 2. React.js, 3. React Native, and 4. Key Differences. Do NOT include examples, code snippets, or a Best Practices section unless the interviewer explicitly asks for code or an example.`;
};

/**
 * Configure Realtime session:
 * - near_field noise reduction preserves clean digital system loopback vocal audio without clipping softer voices on Windows.
 * - Server VAD with threshold 0.45 and 1800ms silence duration keeps complete multi-clause questions together on Windows/macOS.
 * - create_response: false -> Client-side question completion engine triggers response.create ONLY ONCE after the complete question finishes.
 * - interrupt_response: false -> Prevents premature interruption.
 */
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
        noise_reduction: {
          type: 'near_field'
        },
        transcription: {
          model: 'gpt-4o-mini-transcribe',
          language: 'en'
        },
        turn_detection: {
          type: 'server_vad',
          threshold: 0.45,
          prefix_padding_ms: 400,
          silence_duration_ms: 2000,
          create_response: false,
          interrupt_response: false
        }
      }
    }
  }
});

/**
 * Capture system/speaker output audio ONLY via OS loopback.
 * Strictly disables microphone input and NEVER falls back to any microphone device.
 */
const captureSystemOutputAudioStream = async (): Promise<MediaStream> => {
  // 1. Primary: Native system audio loopback via getDisplayMedia (handled by Electron setDisplayMediaRequestHandler).
  // IMPORTANT: On Electron 30 / macOS, `audio: true` MUST be passed without echoCancellation/channelCount
  // constraint overrides or applyConstraints(), otherwise Chromium's loopback audio callback stalls at 0 frames.
  if (navigator.mediaDevices?.getDisplayMedia) {
    let displayStream: MediaStream | null = null;
    try {
      console.log('🔊 [Realtime] Requesting system output audio loopback via getDisplayMedia...');
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });

      // Immediately stop and discard video tracks so no screen video is captured or processed
      displayStream.getVideoTracks().forEach((track) => {
        track.stop();
      });

      const audioTracks = displayStream
        .getAudioTracks()
        .filter((track) => track.readyState === 'live' && !MICROPHONE_DEVICE_REGEX.test(track.label || ''));

      if (audioTracks.length > 0) {
        const primaryTrack = audioTracks[0];
        console.log('🔊 [Realtime] System output loopback active:', primaryTrack.label || 'System Audio Loopback');
        return new MediaStream([primaryTrack]);
      }

      // Clean up any unusable tracks if display media yielded no valid loopback audio track
      displayStream.getAudioTracks().forEach((track) => track.stop());
      console.warn('⚠️ [Realtime] getDisplayMedia returned no valid system loopback audio track');
    } catch (err) {
      displayStream?.getTracks().forEach((track) => track.stop());
      console.warn('⚠️ [Realtime] getDisplayMedia loopback capture failed:', err);
    }
  }

  // 2. Fallback: Dedicated virtual system audio loopback device ONLY (never microphone)
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    const loopbackDevice = audioInputs.find(
      (d) => LOOPBACK_DEVICE_REGEX.test(d.label) && !MICROPHONE_DEVICE_REGEX.test(d.label)
    );

    if (loopbackDevice) {
      console.log(`🔊 [Realtime] Using virtual system loopback device: ${loopbackDevice.label}`);
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: loopbackDevice.deviceId },
          channelCount: 1,
          sampleRate: SAMPLE_RATE,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
    }
  } catch (err) {
    console.warn('⚠️ [Realtime] Virtual loopback device enumeration failed:', err);
  }

  throw new Error(
    'System output audio loopback unavailable. Grant Screen & System Audio permission or install a virtual loopback driver (e.g., BlackHole).'
  );
};

export const useRealtimeConversation = ({
  instructions,
  onUserTranscript,
  onUserTranscriptDelta,
  onSpeechStopped,
  onAssistantDelta,
  onAssistantTurnStart,
  onAssistantTurnEnd
}: UseRealtimeConversationProps) => {
  const [isActive, setIsActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [statusText, setStatusText] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const muteNodeRef = useRef<GainNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Web Audio DSP filter nodes
  const highpassRef = useRef<BiquadFilterNode | null>(null);
  const lowpassRef = useRef<BiquadFilterNode | null>(null);
  const voicePresenceRef = useRef<BiquadFilterNode | null>(null);

  // Synchronized audio endpointing & sentence accumulation state
  const accumulatedUtteranceRef = useRef<string>('');
  const processedItemIdsRef = useRef<Set<string>>(new Set());
  const pendingTranscriptionIdsRef = useRef<Set<string>>(new Set());
  const itemDeltasRef = useRef<Map<string, string>>(new Map());
  const userUiFlushedForTurnRef = useRef<boolean>(false);
  const hasUnprocessedSpeechRef = useRef<boolean>(false);
  const isGeneratingResponseRef = useRef<boolean>(false);
  const awaitingResponseCreatedRef = useRef<boolean>(false);
  const speechActiveRef = useRef<boolean>(false);
  const loadingIndicatorActiveRef = useRef<boolean>(false);
  const endpointTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioPipelineAttachedRef = useRef<boolean>(false);
  const lastSubmittedUtteranceRef = useRef<{ text: string; timestamp: number } | null>(null);

  const wantActiveRef = useRef(false);
  const intentionalCloseRef = useRef(false);
  const startingRef = useRef(false);
  const audioChunkCountRef = useRef(0);

  const onUserTranscriptRef = useRef(onUserTranscript);
  const onUserTranscriptDeltaRef = useRef(onUserTranscriptDelta);
  const onSpeechStoppedRef = useRef(onSpeechStopped);
  const onAssistantDeltaRef = useRef(onAssistantDelta);
  const onAssistantTurnStartRef = useRef(onAssistantTurnStart);
  const onAssistantTurnEndRef = useRef(onAssistantTurnEnd);
  const instructionsRef = useRef(instructions);

  onUserTranscriptRef.current = onUserTranscript;
  onUserTranscriptDeltaRef.current = onUserTranscriptDelta;
  onSpeechStoppedRef.current = onSpeechStopped;
  onAssistantDeltaRef.current = onAssistantDelta;
  onAssistantTurnStartRef.current = onAssistantTurnStart;
  onAssistantTurnEndRef.current = onAssistantTurnEnd;
  instructionsRef.current = instructions;

  const ensureAudioRunning = useCallback(async () => {
    const ctx = audioContextRef.current;
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
        console.log('🔊 System AudioContext resumed');
      } catch (err) {
        console.error('❌ Failed to resume system AudioContext:', err);
      }
    }
  }, []);

  const teardownMedia = useCallback(() => {
    try {
      highpassRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      lowpassRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      voicePresenceRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      muteNodeRef.current?.disconnect();
    } catch {
      // ignore
    }

    streamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });

    const captureContext = audioContextRef.current;
    audioContextRef.current = null;
    highpassRef.current = null;
    lowpassRef.current = null;
    voicePresenceRef.current = null;
    processorRef.current = null;
    sourceNodeRef.current = null;
    muteNodeRef.current = null;
    streamRef.current = null;

    if (captureContext && captureContext.state !== 'closed') {
      void captureContext.close();
    }
  }, []);

  const cleanup = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    audioChunkCountRef.current = 0;
    startingRef.current = false;

    if (endpointTimerRef.current) {
      clearTimeout(endpointTimerRef.current);
      endpointTimerRef.current = null;
    }
    if (sessionFallbackTimerRef.current) {
      clearTimeout(sessionFallbackTimerRef.current);
      sessionFallbackTimerRef.current = null;
    }

    const hadPendingAssistantTurn = isGeneratingResponseRef.current || loadingIndicatorActiveRef.current;
    accumulatedUtteranceRef.current = '';
    processedItemIdsRef.current.clear();
    pendingTranscriptionIdsRef.current.clear();
    itemDeltasRef.current.clear();
    userUiFlushedForTurnRef.current = false;
    hasUnprocessedSpeechRef.current = false;
    isGeneratingResponseRef.current = false;
    awaitingResponseCreatedRef.current = false;
    speechActiveRef.current = false;
    loadingIndicatorActiveRef.current = false;
    audioPipelineAttachedRef.current = false;
    lastSubmittedUtteranceRef.current = null;

    if (hadPendingAssistantTurn) {
      onAssistantTurnEndRef.current?.();
    }

    teardownMedia();

    if (ws) {
      // Detach event listeners so closed sockets never fire into new sessions
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, 'Normal closure');
        }
      } catch {
        // ignore
      }
    }

    setIsActive(false);
    setIsListening(false);
  }, [teardownMedia]);

  /**
   * Trigger response generation for the verified, complete primary speaker question.
   * Synchronizes final user transcript to UI and dispatches response.create once speech has concluded.
   */
  const triggerResponseGeneration = useCallback(() => {
    const ws = wsRef.current;
    if (!wantActiveRef.current || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (!hasUnprocessedSpeechRef.current) return;
    if (isGeneratingResponseRef.current || awaitingResponseCreatedRef.current) return;
    if (speechActiveRef.current || pendingTranscriptionIdsRef.current.size > 0 || itemDeltasRef.current.size > 0) return;

    if (endpointTimerRef.current) {
      clearTimeout(endpointTimerRef.current);
      endpointTimerRef.current = null;
    }

    const sentenceToProcess = accumulatedUtteranceRef.current.trim();

    if (!isSubstantiveQuestionOrPrompt(sentenceToProcess)) {
      console.log('🔇 [Realtime Filter] Ignored non-meaningful speech / short fragment:', sentenceToProcess);
      accumulatedUtteranceRef.current = '';
      itemDeltasRef.current.clear();
      userUiFlushedForTurnRef.current = false;
      hasUnprocessedSpeechRef.current = false;
      setStatusText('Listening for primary speaker voice…');
      return;
    }

    if (isDuplicateRecentUtterance(sentenceToProcess, lastSubmittedUtteranceRef.current)) {
      console.log('🔇 [Realtime Dedup] Ignored duplicate/echo utterance:', sentenceToProcess);
      accumulatedUtteranceRef.current = '';
      itemDeltasRef.current.clear();
      userUiFlushedForTurnRef.current = false;
      hasUnprocessedSpeechRef.current = false;
      setStatusText('Listening for primary speaker voice…');
      return;
    }

    console.log('🚀 [Realtime Endpointing] Complete question captured, triggering single response:', sentenceToProcess);

    // Ensure the complete question text is synchronized to the chat UI before response begins
    onUserTranscriptRef.current(sentenceToProcess);
    lastSubmittedUtteranceRef.current = { text: sentenceToProcess, timestamp: Date.now() };

    isGeneratingResponseRef.current = true;
    awaitingResponseCreatedRef.current = true;
    loadingIndicatorActiveRef.current = true;
    hasUnprocessedSpeechRef.current = false;
    accumulatedUtteranceRef.current = '';
    itemDeltasRef.current.clear();
    userUiFlushedForTurnRef.current = false;

    setStatusText('Thinking & Generating…');
    onSpeechStoppedRef.current?.();

    try {
      // Clear any uncommitted trailing silence/audio buffer before requesting the single response
      ws.send(JSON.stringify({ type: 'input_audio_buffer.clear' }));
      ws.send(
        JSON.stringify({
          type: 'response.create',
          response: {
            output_modalities: ['text']
          }
        })
      );
    } catch (err) {
      console.error('❌ response.create failed:', err);
      isGeneratingResponseRef.current = false;
      awaitingResponseCreatedRef.current = false;
      loadingIndicatorActiveRef.current = false;
      onAssistantTurnEndRef.current?.();
      setStatusText('Listening for primary speaker voice…');
    }
  }, []);

  /**
   * Schedule intelligent question completion check:
   * Only schedules once VAD speech has stopped AND all pending transcriptions have finalized.
   */
  const scheduleEndpointCheck = useCallback(() => {
    if (endpointTimerRef.current) {
      clearTimeout(endpointTimerRef.current);
      endpointTimerRef.current = null;
    }

    if (
      isGeneratingResponseRef.current ||
      awaitingResponseCreatedRef.current ||
      speechActiveRef.current ||
      pendingTranscriptionIdsRef.current.size > 0 ||
      itemDeltasRef.current.size > 0 ||
      !hasUnprocessedSpeechRef.current
    ) {
      return;
    }

    const currentText = accumulatedUtteranceRef.current.trim();
    if (!isSubstantiveQuestionOrPrompt(currentText)) {
      console.log('🔇 [Realtime Endpointing] Discarding non-meaningful speech / short fragment:', currentText);
      accumulatedUtteranceRef.current = '';
      itemDeltasRef.current.clear();
      userUiFlushedForTurnRef.current = false;
      hasUnprocessedSpeechRef.current = false;
      setStatusText('Listening for primary speaker voice…');
      return;
    }

    const waitMs = evaluateQuestionCompletionWaitMs(currentText);
    setStatusText('Waiting for complete sentence…');

    endpointTimerRef.current = setTimeout(() => {
      endpointTimerRef.current = null;
      if (speechActiveRef.current || pendingTranscriptionIdsRef.current.size > 0 || itemDeltasRef.current.size > 0) {
        console.log('🗣️ [Realtime Endpointing] Speaker resumed or transcription pending, continuing to listen.');
        return;
      }
      triggerResponseGeneration();
    }, waitMs);
  }, [triggerResponseGeneration]);

  const attachPrimaryAudioPipeline = useCallback(
    (stream: MediaStream, captureContext: AudioContext, ws: WebSocket) => {
      const source = captureContext.createMediaStreamSource(stream);

      // 1. High-pass filter at 120Hz to eliminate 50/60Hz AC hum, fan rumble, and low-end Windows system noise
      const highpass = captureContext.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 120;
      highpass.Q.value = 0.707;
      highpassRef.current = highpass;

      // 2. Low-pass filter at 6500Hz to cut out high-frequency electrical hiss and static artifacts
      const lowpass = captureContext.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 6500;
      lowpass.Q.value = 0.707;
      lowpassRef.current = lowpass;

      // 3. Peaking voice-presence filter centered at 2.2kHz (+2.5dB) for vocal clarity
      const voicePresence = captureContext.createBiquadFilter();
      voicePresence.type = 'peaking';
      voicePresence.frequency.value = 2200;
      voicePresence.Q.value = 1.0;
      voicePresence.gain.value = 2.5;
      voicePresenceRef.current = voicePresence;

      const processor = captureContext.createScriptProcessor(PROCESSOR_BUFFER_SIZE, 1, 1);
      const mute = captureContext.createGain();
      mute.gain.value = 0;

      sourceNodeRef.current = source;
      processorRef.current = processor;
      muteNodeRef.current = mute;

      // Audio processing graph (no pre-gate compressor so quiet background noise is never boosted)
      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(voicePresence);
      voicePresence.connect(processor);
      processor.connect(mute);
      mute.connect(captureContext.destination);

      // Time-based adaptive noise gate with 2-frame onset confirmation and 1000ms hangover (consistent across 24kHz & 48kHz Windows WASAPI)
      const sampleRate = captureContext.sampleRate || SAMPLE_RATE;
      const frameDurationMs = (PROCESSOR_BUFFER_SIZE / sampleRate) * 1000;
      const HANGOVER_FRAMES = Math.max(12, Math.ceil(1000 / frameDurationMs));
      const ONSET_FRAMES_REQUIRED = 2;
      const MIN_GATE_RMS = 0.0009;
      let noiseFloor = 0.0005;
      let gateOpen = false;
      let hangoverRemaining = 0;
      let onsetFrames = 0;
      let preRollFrame: Float32Array | null = null;
      const targetSampleCount = Math.max(
        1,
        Math.round(PROCESSOR_BUFFER_SIZE * (SAMPLE_RATE / sampleRate))
      );
      const silentResampledBuffer = new Float32Array(targetSampleCount);

      const sendFrame = (frame: Float32Array, isSilent = false) => {
        const pcmInput = isSilent
          ? frame
          : resampleToTargetRate(frame, captureContext.sampleRate, SAMPLE_RATE);

        audioChunkCountRef.current += 1;

        try {
          ws.send(
            JSON.stringify({
              type: 'input_audio_buffer.append',
              audio: arrayBufferToBase64(floatTo16BitPCM(pcmInput))
            })
          );
        } catch (err) {
          console.error('❌ Failed to append audio:', err);
        }
      };

      processor.onaudioprocess = (event) => {
        if (!wantActiveRef.current) return;
        if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
        if (captureContext.state !== 'running') {
          void captureContext.resume();
          return;
        }

        const channel = event.inputBuffer.getChannelData(0);

        let sum = 0;
        for (let i = 0; i < channel.length; i += 1) {
          const sample = channel[i];
          sum += sample * sample;
        }
        const rms = Math.sqrt(sum / channel.length);

        if (!gateOpen) {
          noiseFloor = noiseFloor * 0.95 + Math.min(rms, 0.002) * 0.05;
        }
        const gateThreshold = Math.max(MIN_GATE_RMS, noiseFloor * 1.8);

        if (rms >= gateThreshold) {
          if (gateOpen) {
            hangoverRemaining = HANGOVER_FRAMES;
            sendFrame(channel);
          } else {
            onsetFrames += 1;
            if (onsetFrames >= ONSET_FRAMES_REQUIRED) {
              gateOpen = true;
              hangoverRemaining = HANGOVER_FRAMES;
              onsetFrames = 0;
              if (preRollFrame) {
                sendFrame(preRollFrame);
                preRollFrame = null;
              }
              sendFrame(channel);
            } else {
              preRollFrame = new Float32Array(channel);
              sendFrame(silentResampledBuffer, true);
            }
          }
          return;
        }

        onsetFrames = 0;
        preRollFrame = null;

        if (gateOpen && hangoverRemaining > 0) {
          hangoverRemaining -= 1;
          sendFrame(channel);
        } else if (gateOpen) {
          // Smooth fade-out transition frame so gate closure never produces click artifacts
          gateOpen = false;
          const faded = new Float32Array(channel.length);
          for (let i = 0; i < channel.length; i += 1) {
            faded[i] = channel[i] * (1 - i / channel.length);
          }
          sendFrame(faded);
        } else {
          sendFrame(silentResampledBuffer, true);
        }
      };

      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (!wantActiveRef.current) return;
          console.warn('🔊 System loopback audio track ended unexpectedly');
          setStatusText('System audio disconnected');
          wantActiveRef.current = false;
          cleanup();
        };
      });
    },
    [cleanup]
  );

  const start = useCallback(async () => {
    // If already active or starting, prevent duplicate concurrent starts
    if (wantActiveRef.current || startingRef.current) return;

    // Reset any lingering previous state/audio cleanly before starting fresh
    cleanup();

    startingRef.current = true;
    intentionalCloseRef.current = false;
    wantActiveRef.current = true;
    setIsListening(true);
    setStatusText('Activating system audio listening…');

    let stream: MediaStream | null = null;
    let captureContext: AudioContext | null = null;

    try {
      // Use native hardware sample rate (e.g. 48kHz on Windows WASAPI) to avoid Chromium resampling underruns;
      // resampleToTargetRate cleanly converts to 24kHz before sending to the Realtime API.
      captureContext = new AudioContext();
      audioContextRef.current = captureContext;
      await captureContext.resume();

      if (!wantActiveRef.current) {
        cleanup();
        return;
      }

      // Capture system output audio loopback ONLY (microphone completely excluded)
      stream = await captureSystemOutputAudioStream();

      if (!wantActiveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        cleanup();
        return;
      }

      streamRef.current = stream;

      const audioTrack = stream.getAudioTracks()[0];
      console.log('🔊 Connected system output audio track:', audioTrack?.label, 'state:', audioTrack?.readyState);

      const apiKey = import.meta.env.VITE_API_KEY;
      if (!apiKey) {
        throw new Error('Missing VITE_API_KEY');
      }

      const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${REALTIME_MODEL}`, [
        'realtime',
        `openai-insecure-api-key.${apiKey}`
      ]);
      wsRef.current = ws;

      const startAudioPipelineOnce = () => {
        if (audioPipelineAttachedRef.current) return;
        if (!wantActiveRef.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
        if (!captureContext || !stream) return;
        audioPipelineAttachedRef.current = true;
        if (sessionFallbackTimerRef.current) {
          clearTimeout(sessionFallbackTimerRef.current);
          sessionFallbackTimerRef.current = null;
        }
        attachPrimaryAudioPipeline(stream, captureContext, ws);
      };

      ws.onopen = () => {
        if (!wantActiveRef.current || !captureContext || !stream) return;

        console.log('✅ Realtime WS connected, configuring session before streaming audio...');
        setIsActive(true);
        setIsListening(true);
        setStatusText('Listening for primary speaker voice…');
        startingRef.current = false;

        // Send session.update FIRST so create_response: false is active before any audio arrives
        ws.send(JSON.stringify(buildGaSessionUpdate(instructionsRef.current)));
        sessionFallbackTimerRef.current = setTimeout(() => {
          startAudioPipelineOnce();
        }, 1500);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          switch (msg.type) {
            case 'session.created':
              console.log('📡 session.created');
              break;

            case 'session.updated':
              console.log('📡 session.updated (create_response: false confirmed)');
              startAudioPipelineOnce();
              break;

            case 'input_audio_buffer.speech_started': {
              console.log('🗣️ [Realtime VAD] Primary speaker speech started');
              speechActiveRef.current = true;
              if (msg.item_id) {
                pendingTranscriptionIdsRef.current.add(msg.item_id);
              }
              if (endpointTimerRef.current) {
                clearTimeout(endpointTimerRef.current);
                endpointTimerRef.current = null;
                console.log('⏳ [Realtime VAD] Cancelled endpoint timer — speaker resumed speaking');
              }
              if (!isGeneratingResponseRef.current) {
                setStatusText('Listening to primary speaker…');
              }
              break;
            }

            case 'input_audio_buffer.committed': {
              if (msg.item_id && !processedItemIdsRef.current.has(msg.item_id)) {
                pendingTranscriptionIdsRef.current.add(msg.item_id);
              }
              break;
            }

            case 'conversation.item.input_audio_transcription.delta': {
              if (msg.delta) {
                const rawDelta = msg.delta as string;
                if (/^\[.+\]$/.test(rawDelta.trim())) {
                  break;
                }

                const itemId = (msg.item_id as string) || '__default__';
                const nextItemDelta = (itemDeltasRef.current.get(itemId) || '') + rawDelta;
                itemDeltasRef.current.set(itemId, nextItemDelta);
                hasUnprocessedSpeechRef.current = true;

                if (endpointTimerRef.current) {
                  clearTimeout(endpointTimerRef.current);
                  endpointTimerRef.current = null;
                }

                // Buffer initial deltas until meaningful speech is confirmed so fillers ("OK", "Hmm") or echoes never leak into UI
                if (!isGeneratingResponseRef.current) {
                  const preview = appendUniqueTranscript(accumulatedUtteranceRef.current, nextItemDelta.trim());

                  if (
                    (userUiFlushedForTurnRef.current || isMeaningfulPrimarySpeech(preview)) &&
                    !isDuplicateRecentUtterance(preview, lastSubmittedUtteranceRef.current)
                  ) {
                    userUiFlushedForTurnRef.current = true;
                    onUserTranscriptRef.current(preview);
                  }
                }
              }
              break;
            }

            case 'conversation.item.input_audio_transcription.completed':
            case 'conversation.item.input_audio_transcription.done': {
              const itemId =
                (msg.item_id as string) || `__anon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
              pendingTranscriptionIdsRef.current.delete(itemId);
              itemDeltasRef.current.delete(itemId);

              const transcript = msg.transcript?.trim();
              if (transcript) {
                const isDuplicateOfLast = isDuplicateRecentUtterance(transcript, lastSubmittedUtteranceRef.current);
                if (!isMeaningfulPrimarySpeech(transcript) || isDuplicateOfLast) {
                  console.log(
                    isDuplicateOfLast
                      ? '🔇 [Realtime Dedup] Discarding duplicate/echoed transcript item:'
                      : '🔇 [Realtime Filter] Discarding isolated filler/noise transcript:',
                    transcript
                  );
                  // Remove discarded filler/duplicate audio item from server conversation so it never pollutes context
                  if (msg.item_id && ws.readyState === WebSocket.OPEN) {
                    try {
                      ws.send(JSON.stringify({ type: 'conversation.item.delete', item_id: msg.item_id }));
                    } catch {
                      // ignore
                    }
                  }

                  if (
                    !accumulatedUtteranceRef.current &&
                    !speechActiveRef.current &&
                    pendingTranscriptionIdsRef.current.size === 0 &&
                    !isGeneratingResponseRef.current
                  ) {
                    hasUnprocessedSpeechRef.current = false;
                    setStatusText('Listening for primary speaker voice…');
                  } else if (
                    accumulatedUtteranceRef.current &&
                    !speechActiveRef.current &&
                    pendingTranscriptionIdsRef.current.size === 0 &&
                    hasUnprocessedSpeechRef.current &&
                    !isGeneratingResponseRef.current
                  ) {
                    scheduleEndpointCheck();
                  }
                  break;
                }

                hasUnprocessedSpeechRef.current = true;
                if (!processedItemIdsRef.current.has(itemId)) {
                  processedItemIdsRef.current.add(itemId);
                  accumulatedUtteranceRef.current = appendUniqueTranscript(
                    accumulatedUtteranceRef.current,
                    transcript
                  );
                }

                if (!isGeneratingResponseRef.current && isMeaningfulPrimarySpeech(accumulatedUtteranceRef.current)) {
                  userUiFlushedForTurnRef.current = true;
                  onUserTranscriptRef.current(accumulatedUtteranceRef.current);
                }

                if (
                  !speechActiveRef.current &&
                  pendingTranscriptionIdsRef.current.size === 0 &&
                  hasUnprocessedSpeechRef.current &&
                  !isGeneratingResponseRef.current
                ) {
                  scheduleEndpointCheck();
                }
              } else if (
                !speechActiveRef.current &&
                pendingTranscriptionIdsRef.current.size === 0 &&
                hasUnprocessedSpeechRef.current &&
                !isGeneratingResponseRef.current
              ) {
                scheduleEndpointCheck();
              }
              break;
            }

            case 'conversation.item.input_audio_transcription.failed': {
              const itemId = (msg.item_id as string) || '__default__';
              pendingTranscriptionIdsRef.current.delete(itemId);
              itemDeltasRef.current.delete(itemId);
              console.warn('⚠️ [Realtime Transcription] Item transcription failed:', msg.error || itemId);

              if (
                accumulatedUtteranceRef.current &&
                !speechActiveRef.current &&
                pendingTranscriptionIdsRef.current.size === 0 &&
                hasUnprocessedSpeechRef.current &&
                !isGeneratingResponseRef.current
              ) {
                scheduleEndpointCheck();
              } else if (
                !speechActiveRef.current &&
                pendingTranscriptionIdsRef.current.size === 0 &&
                !isGeneratingResponseRef.current
              ) {
                setStatusText('Listening for primary speaker voice…');
              }
              break;
            }

            case 'input_audio_buffer.speech_stopped': {
              console.log('🤫 [Realtime VAD] Speech pause detected by VAD');
              speechActiveRef.current = false;
              if (msg.item_id && !processedItemIdsRef.current.has(msg.item_id)) {
                pendingTranscriptionIdsRef.current.add(msg.item_id);
              }

              if (pendingTranscriptionIdsRef.current.size > 0) {
                if (!isGeneratingResponseRef.current) {
                  setStatusText('Processing speech…');
                }
              } else if (hasUnprocessedSpeechRef.current && !isGeneratingResponseRef.current) {
                scheduleEndpointCheck();
              } else if (!isGeneratingResponseRef.current) {
                setStatusText('Listening for primary speaker voice…');
              }
              break;
            }

            case 'response.created':
              // Reject any unexpected server-auto-created response that we didn't trigger after sentence completion
              if (!awaitingResponseCreatedRef.current) {
                console.warn('🛑 [Realtime] Cancelling unrequested server response:', msg.response?.id);
                if (msg.response?.id && ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(JSON.stringify({ type: 'response.cancel', response_id: msg.response.id }));
                  } catch {
                    // ignore
                  }
                }
                break;
              }
              awaitingResponseCreatedRef.current = false;
              isGeneratingResponseRef.current = true;
              loadingIndicatorActiveRef.current = true;
              setStatusText('Thinking & Generating…');
              onAssistantTurnStartRef.current();
              break;

            case 'response.output_text.delta':
              if (!isGeneratingResponseRef.current) {
                break;
              }
              if (msg.delta) {
                loadingIndicatorActiveRef.current = false;
                onAssistantDeltaRef.current(msg.delta);
              }
              break;

            case 'response.done':
            case 'response.cancelled':
              if (!isGeneratingResponseRef.current && !awaitingResponseCreatedRef.current) {
                break;
              }
              console.log('✅ [Realtime] Response finished');
              awaitingResponseCreatedRef.current = false;
              isGeneratingResponseRef.current = false;
              loadingIndicatorActiveRef.current = false;
              onAssistantTurnEndRef.current?.();

              if (
                hasUnprocessedSpeechRef.current &&
                isSubstantiveQuestionOrPrompt(accumulatedUtteranceRef.current) &&
                !isDuplicateRecentUtterance(accumulatedUtteranceRef.current, lastSubmittedUtteranceRef.current)
              ) {
                userUiFlushedForTurnRef.current = true;
                onUserTranscriptRef.current(accumulatedUtteranceRef.current);
                if (!speechActiveRef.current && pendingTranscriptionIdsRef.current.size === 0) {
                  scheduleEndpointCheck();
                } else {
                  setStatusText('Listening to primary speaker…');
                }
              } else {
                accumulatedUtteranceRef.current = '';
                hasUnprocessedSpeechRef.current = false;
                userUiFlushedForTurnRef.current = false;
                setStatusText('Listening for primary speaker voice…');
              }
              break;

            case 'error': {
              const errMsg = msg.error?.message || JSON.stringify(msg.error);
              console.error('❌ Realtime server error:', msg.error);
              const recoverable = /buffer|cancel|already|empty|too small|no active response|item.*not found/i.test(
                errMsg || ''
              );
              if (!recoverable) {
                awaitingResponseCreatedRef.current = false;
                isGeneratingResponseRef.current = false;
                loadingIndicatorActiveRef.current = false;
                onAssistantTurnEndRef.current?.();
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

      ws.onclose = (event) => {
        console.warn('🛑 Realtime WS closed', event.code, event.reason || '(no reason)');
        // If this event belongs to an old/superseded WebSocket, ignore completely
        if (wsRef.current !== ws && wsRef.current !== null) {
          return;
        }

        wsRef.current = null;
        startingRef.current = false;
        audioPipelineAttachedRef.current = false;

        if (endpointTimerRef.current) {
          clearTimeout(endpointTimerRef.current);
          endpointTimerRef.current = null;
        }
        if (sessionFallbackTimerRef.current) {
          clearTimeout(sessionFallbackTimerRef.current);
          sessionFallbackTimerRef.current = null;
        }

        const wasIntentional = intentionalCloseRef.current;
        intentionalCloseRef.current = false;

        const hadPendingAssistantTurn =
          isGeneratingResponseRef.current || awaitingResponseCreatedRef.current || loadingIndicatorActiveRef.current;
        awaitingResponseCreatedRef.current = false;
        isGeneratingResponseRef.current = false;
        loadingIndicatorActiveRef.current = false;
        if (hadPendingAssistantTurn) {
          onAssistantTurnEndRef.current?.();
        }

        teardownMedia();
        setIsActive(false);
        setIsListening(false);

        // 1000 = Normal Closure, 1005 = No Status Received (clean local close). Neither is an error!
        const isCleanClose = event.code === 1000 || event.code === 1005;

        if (!wasIntentional && !isCleanClose && wantActiveRef.current) {
          wantActiveRef.current = false;
          setStatusText(`Disconnected (${event.code}). Click to restart.`);
        } else {
          wantActiveRef.current = false;
          setStatusText('');
        }
      };
    } catch (err: any) {
      console.error('❌ Failed to start Realtime system audio listening:', err);
      wantActiveRef.current = false;
      startingRef.current = false;
      setStatusText(err?.message || 'Could not start system audio listening');
      cleanup();
    }
  }, [attachPrimaryAudioPipeline, cleanup, scheduleEndpointCheck, teardownMedia]);

  const stop = useCallback(() => {
    wantActiveRef.current = false;
    startingRef.current = false;
    intentionalCloseRef.current = true;
    setStatusText('');
    cleanup();
  }, [cleanup]);

  const toggle = useCallback(() => {
    if (wantActiveRef.current || startingRef.current || isActive || isListening || wsRef.current) {
      stop();
    } else {
      void start();
    }
  }, [isActive, isListening, start, stop]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && wantActiveRef.current) {
        void ensureAudioRunning();
      }
    };
    const onFocus = () => {
      if (wantActiveRef.current) {
        void ensureAudioRunning();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [ensureAudioRunning]);

  useEffect(() => {
    return () => {
      wantActiveRef.current = false;
      intentionalCloseRef.current = true;
      cleanup();
    };
  }, [cleanup]);

  return {
    isActive,
    isListening,
    statusText,
    start,
    stop,
    toggle
  };
};
