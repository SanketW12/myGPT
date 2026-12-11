import { useState, useRef, useEffect, useCallback } from 'react';
import OpenAI from 'openai';
import { REACT_NATIVE_DEVELOPER_PROMPT } from '../prompts/reactNativeDeveloper';

const DEFAULT_TEMPERATURE = Number(import.meta.env.VITE_TEMPERATURE || 0.2);
const CHAT_MODEL = import.meta.env.VITE_MODEL || 'gpt-4o-mini';

// Reusable OpenAI client instance for persistent connection reuse & minimal latency
const openaiClient = new OpenAI({
  apiKey: import.meta.env.VITE_API_KEY,
  dangerouslyAllowBrowser: true
});

interface Message {
  role: string;
  content: string;
  image?: string;
}

export const useChat = () => {
  const systemPrompt =
    import.meta.env.VITE_SYSTEM_PROMPT || REACT_NATIVE_DEVELOPER_PROMPT;

  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem('chatMessages');
    return saved ? JSON.parse(saved) : [];
  });
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [useAssistantAPI, setUseAssistantAPI] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const assistantPreviousResponseIdRef = useRef<string | null>(null);
  const realtimeAssistantActiveRef = useRef(false);
  const realtimeUserStreamingRef = useRef(false);

  useEffect(() => {
    localStorage.setItem('chatMessages', JSON.stringify(messages));
  }, [messages]);

  const clearChat = useCallback(() => {
    setMessages([]);
    localStorage.removeItem('chatMessages');
    assistantPreviousResponseIdRef.current = null;
    setAttachedImage(null);
  }, []);

  const stopGeneration = useCallback(() => {
    console.log('🛑 Stopping generation...');
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  }, []);

  const handleSendImage = useCallback(
    async (imageDataUrl: string, customText?: string) => {
      setLoading(true);

      const userText = (customText !== undefined ? customText : input).trim();
      const userMessage: Message = { role: 'user', content: userText, image: imageDataUrl };
      setMessages((prev) => [...prev, userMessage]);
      setInput('');
      setAttachedImage(null);

      try {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const promptText =
          userText ||
          'Provide the exact short, simple, natural spoken answer the candidate can read directly to an interviewer—covering the important technical points in easy-to-understand conversational English without memorizing or rephrasing. If the image is asking about code or is a coding/debugging problem, provide clean working code along with a brief spoken explanation; if it is a conceptual question, do NOT output code blocks. Answer ONLY what is asked from a React Native perspective without forcing "In React Native..." at the start when not needed (mention React.js only if unavailable in React Native or explicitly asked), and stay strictly within the image context.';

        const contentPayload: any[] = [
          {
            type: 'input_text',
            text: promptText
          },
          { type: 'input_image', image_url: imageDataUrl, detail: 'auto' }
        ];

        const stream = await openaiClient.responses.create(
          {
            model: CHAT_MODEL,
            max_output_tokens: 1600,
            temperature: DEFAULT_TEMPERATURE,
            stream: true,
            instructions: systemPrompt,
            previous_response_id: useAssistantAPI ? (assistantPreviousResponseIdRef.current || undefined) : undefined,
            input: [
              {
                role: 'user',
                content: contentPayload
              }
            ]
          },
          { signal: controller.signal }
        );

        let assistantMessage = '';
        let isFirstChunk = true;
        for await (const chunk of stream) {
          if (chunk.type === 'response.created' && chunk.response?.id) {
            assistantPreviousResponseIdRef.current = chunk.response.id;
          }

          const content = chunk.type === 'response.output_text.delta' ? chunk.delta : '';
          if (content) {
            if (isFirstChunk) {
              setLoading(false);
              isFirstChunk = false;
            }
            assistantMessage += content;
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg && lastMsg.role === 'assistant') {
                const updated = [...prev];
                updated[updated.length - 1] = { role: 'assistant', content: assistantMessage };
                return updated;
              } else {
                return [...prev, { role: 'assistant', content: assistantMessage }];
              }
            });
          }
        }
      } catch (error) {
        console.error('❌ Error sending image to OpenAI:', error);
        setMessages((prev) => [...prev, { role: 'assistant', content: 'Error: Unable to process image with OpenAI.' }]);
      } finally {
        setLoading(false);
      }
    },
    [input, systemPrompt, useAssistantAPI]
  );

  // Responses API logic (fast streaming text flow)
  const handleSendWithResponses = async (text: string) => {
    try {
      setLoading(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const stream = await openaiClient.responses.create(
        {
          model: CHAT_MODEL,
          stream: true,
          max_output_tokens: 1600,
          temperature: DEFAULT_TEMPERATURE,
          instructions: systemPrompt,
          input: [
            {
              role: 'user',
              content: [
                {
                  type: 'input_text',
                  text
                }
              ]
            }
          ]
        },
        { signal: controller.signal }
      );

      let assistantMessage = '';
      let isFirstChunk = true;
      for await (const chunk of stream) {
        const content = chunk.type === 'response.output_text.delta' ? chunk.delta : '';
        if (content) {
          if (isFirstChunk) {
            setLoading(false);
            isFirstChunk = false;
          }
          assistantMessage += content;
          setMessages((prev) => {
            const lastMsg = prev[prev.length - 1];
            if (lastMsg && lastMsg.role === 'assistant') {
              const updated = [...prev];
              updated[updated.length - 1] = { role: 'assistant', content: assistantMessage };
              return updated;
            } else {
              return [...prev, { role: 'assistant', content: assistantMessage }];
            }
          });
        }
      }
      setLoading(false);
    } catch (error) {
      console.error('Error in Responses API:', error);
      setLoading(false);
    }
  };

  // Conversation-style assistant flow using Responses API chaining.
  const handleSendWithConversationAPI = async (text: string) => {
    try {
      setLoading(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const stream = await openaiClient.responses.create(
        {
          model: CHAT_MODEL,
          stream: true,
          max_output_tokens: 1600,
          temperature: DEFAULT_TEMPERATURE,
          instructions: systemPrompt,
          previous_response_id: assistantPreviousResponseIdRef.current || undefined,
          input: text
        },
        { signal: controller.signal }
      );

      let assistantMessage = '';
      let isFirstChunk = true;
      for await (const chunk of stream) {
        if (chunk.type === 'response.created') {
          assistantPreviousResponseIdRef.current = chunk.response.id;
        }

        const content = chunk.type === 'response.output_text.delta' ? chunk.delta : '';
        if (content) {
          if (isFirstChunk) {
            setLoading(false);
            isFirstChunk = false;
          }
          assistantMessage += content;
          setMessages((prev) => {
            const lastMsg = prev[prev.length - 1];
            if (lastMsg && lastMsg.role === 'assistant') {
              const updated = [...prev];
              updated[updated.length - 1] = { role: 'assistant', content: assistantMessage };
              return updated;
            }
            return [...prev, { role: 'assistant', content: assistantMessage }];
          });
        }
      }
      setLoading(false);
    } catch (error) {
      console.error('Error in Conversation API flow:', error);
      setLoading(false);
    }
  };

  const addRealtimeUserMessage = useCallback((content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    realtimeUserStreamingRef.current = false;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last?.role === 'user' && last.content.trim() === trimmed) {
        return prev;
      }
      return [...prev, { role: 'user', content: trimmed }];
    });
  }, []);

  const appendRealtimeUserDelta = useCallback((delta: string) => {
    if (!delta) return;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last?.role === 'user' && !realtimeAssistantActiveRef.current) {
        return [...prev.slice(0, -1), { ...last, content: last.content + delta }];
      }
      realtimeUserStreamingRef.current = true;
      return [...prev, { role: 'user', content: delta }];
    });
  }, []);

  const markRealtimeThinking = useCallback(() => {
    setLoading(true);
  }, []);

  const beginRealtimeAssistantTurn = useCallback(() => {
    realtimeAssistantActiveRef.current = false;
    realtimeUserStreamingRef.current = false;
  }, []);

  const appendRealtimeAssistantDelta = useCallback((delta: string) => {
    if (!delta) return;
    setLoading(false);
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last?.role === 'assistant' && realtimeAssistantActiveRef.current) {
        return [...prev.slice(0, -1), { ...last, content: last.content + delta }];
      }
      realtimeAssistantActiveRef.current = true;
      return [...prev, { role: 'assistant', content: delta }];
    });
  }, []);

  const finishRealtimeAssistantTurn = useCallback(() => {
    setLoading(false);
    realtimeAssistantActiveRef.current = false;
    realtimeUserStreamingRef.current = false;
  }, []);

  const isSendingRef = useRef(false);

  const handleSend = useCallback(
    async (text?: string, imageAttachment?: string) => {
      const messageText = (text !== undefined ? text : input).trim();
      const imageToSend = imageAttachment !== undefined ? imageAttachment : attachedImage;

      // If both text and image are empty, do nothing
      if (!messageText && !imageToSend) return;

      // If a request is already running, abort it immediately so the new request is processed with zero delay
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      // Guard against concurrent double-entry while setting up
      if (isSendingRef.current) return;
      isSendingRef.current = true;

      try {
        if (imageToSend) {
          await handleSendImage(imageToSend, messageText);
          return;
        }

        setMessages((prev) => [...prev, { role: 'user', content: messageText }]);
        setInput('');
        if (useAssistantAPI) {
          await handleSendWithConversationAPI(messageText);
        } else {
          await handleSendWithResponses(messageText);
        }
      } finally {
        isSendingRef.current = false;
      }
    },
    [input, attachedImage, useAssistantAPI, handleSendImage, handleSendWithConversationAPI, handleSendWithResponses]
  );

  return {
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
  };
};
