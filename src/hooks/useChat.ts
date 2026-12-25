import { useState, useRef, useEffect, useCallback } from 'react';
import OpenAI from 'openai';
import type { ResponseInput } from 'openai/resources/responses/responses';
import { FULL_STACK_DEVELOPER_PROMPT } from '../prompts/fullStackDeveloper';

export interface Message {
  id?: string;
  role: string;
  content: string;
  // Older saved chats stored a single image
  image?: string;
  images?: string[];
}

const SPEAKING_PLACEHOLDER = '…';

let localIdCounter = 0;
const newLocalId = (prefix: string) => {
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}`;
};

// Lowest time-to-first-token text model; reasoning 'none' skips thinking time
const TEXT_MODEL = 'gpt-6-luna';
// Fast model tuned for visual reasoning, used for screenshots
const VISION_MODEL = 'gpt-6.1-terra';
const MAX_OUTPUT_TOKENS = 1000;
const CONVERSATION_STORAGE_KEY = 'conversationId';

const IMAGE_PROMPT =
  'This is question of coding or maybe a problem statement, please provide the solution or shortest explanation possible related to javascript, react.';

const openai = new OpenAI({ apiKey: import.meta.env.VITE_API_KEY, dangerouslyAllowBrowser: true });

export const useChat = () => {
  const systemPrompt =
    import.meta.env.VITE_SYSTEM_PROMPT || FULL_STACK_DEVELOPER_PROMPT;

  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem('chatMessages');
    return saved ? JSON.parse(saved) : [];
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [useMemory, setUseMemory] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const useMemoryRef = useRef(useMemory);
  useMemoryRef.current = useMemory;
  const conversationIdRef = useRef<string | null>(localStorage.getItem(CONVERSATION_STORAGE_KEY));

  // Messages are addressed by id: Realtime events for different turns interleave,
  // so "update the last message" puts text in the wrong bubble.
  const upsertMessage = useCallback((id: string, role: string, update: (content: string) => string) => {
    setMessages((prev) => {
      const index = prev.findIndex((m) => m.id === id);
      if (index === -1) return [...prev, { id, role, content: update('') }];
      const next = [...prev];
      next[index] = { ...next[index], content: update(next[index].content) };
      return next;
    });
  }, []);

  const removeMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  useEffect(() => {
    localStorage.setItem('chatMessages', JSON.stringify(messages));
  }, [messages]);

  const clearChat = useCallback(() => {
    setMessages([]);
    localStorage.removeItem('chatMessages');
    conversationIdRef.current = null;
    localStorage.removeItem(CONVERSATION_STORAGE_KEY);
  }, []);

  const stopGeneration = useCallback(() => {
    console.log('🛑 Stopping generation...');
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  }, []);

  // Memory mode keeps context server-side in a Conversation (successor to Assistants threads)
  const getConversationId = async () => {
    if (!conversationIdRef.current) {
      const conversation = await openai.conversations.create({});
      conversationIdRef.current = conversation.id;
      localStorage.setItem(CONVERSATION_STORAGE_KEY, conversation.id);
    }
    return conversationIdRef.current;
  };

  const streamResponse = async (model: string, responseInput: ResponseInput, errorMessage: string) => {
    setLoading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const conversation = useMemoryRef.current ? await getConversationId() : undefined;
      const stream = await openai.responses.create(
        {
          model,
          stream: true,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          reasoning: { effort: 'none' },
          temperature: 0,
          instructions: systemPrompt,
          conversation,
          input: responseInput
        },
        { signal: controller.signal }
      );

      const assistantId = newLocalId('assistant');
      for await (const chunk of stream) {
        if (chunk.type === 'response.output_text.delta' && chunk.delta) {
          const { delta } = chunk;
          upsertMessage(assistantId, 'assistant', (content) => content + delta);
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(`❌ ${errorMessage}:`, error);
      const detail = error instanceof Error ? ` (${error.message})` : '';
      setMessages((prev) => [...prev, { role: 'assistant', content: `Error: ${errorMessage}${detail}` }]);
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      setLoading(false);
    }
  };

  // Realtime: reserve the user's bubble as soon as speech starts, so it always
  // sits above the answer even though the transcript finishes later.
  const beginRealtimeUserTurn = useCallback(
    (itemId: string) => {
      upsertMessage(itemId, 'user', (content) => content || SPEAKING_PLACEHOLDER);
    },
    [upsertMessage]
  );

  const appendRealtimeUserDelta = useCallback(
    (itemId: string, delta: string) => {
      if (!delta) return;
      upsertMessage(itemId, 'user', (content) => (content === SPEAKING_PLACEHOLDER ? '' : content) + delta);
    },
    [upsertMessage]
  );

  const setRealtimeUserTranscript = useCallback(
    (itemId: string, transcript: string) => {
      const text = transcript.trim();
      if (!text) {
        removeMessage(itemId);
        return;
      }
      upsertMessage(itemId, 'user', () => text);
    },
    [upsertMessage, removeMessage]
  );

  const markRealtimeThinking = useCallback(() => {
    setLoading(true);
  }, []);

  const appendRealtimeAssistantDelta = useCallback(
    (responseId: string, delta: string) => {
      if (!delta) return;
      setLoading(false);
      upsertMessage(responseId, 'assistant', (content) => content + delta);
    },
    [upsertMessage]
  );

  // A cancelled answer was cut off because you kept talking; the re-answer replaces it
  const finishRealtimeAssistantTurn = useCallback(
    (responseId: string, cancelled: boolean) => {
      setLoading(false);
      if (cancelled) removeMessage(responseId);
    },
    [removeMessage]
  );

  const handleSend = useCallback(
    async (text?: string, images: string[] = []) => {
      const messageText = (text ?? input).trim();
      if (!messageText && images.length === 0) return;

      setMessages((prev) => [
        ...prev,
        { id: newLocalId('user'), role: 'user', content: messageText, ...(images.length ? { images } : {}) }
      ]);
      setInput('');

      if (images.length === 0) {
        await streamResponse(
          TEXT_MODEL,
          [{ role: 'user', content: messageText }],
          'Unable to get a response from OpenAI.'
        );
        return;
      }

      await streamResponse(
        VISION_MODEL,
        [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: messageText || IMAGE_PROMPT },
              ...images.map((image_url) => ({ type: 'input_image' as const, image_url, detail: 'auto' as const }))
            ]
          }
        ],
        'Unable to process image with OpenAI.'
      );
    },
    [input]
  );

  return {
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
  };
};
