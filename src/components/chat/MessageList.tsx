import React, { memo, useLayoutEffect, useRef } from 'react';
import MarkdownPreview from '@uiw/react-markdown-preview';
import TypeLoading from '../TypeLoading';

import type { Message } from '../../hooks/useChat';

interface MessageListProps {
    messages: Message[];
    loading: boolean;
}

// Within this distance of the bottom counts as "following the chat"
const FOLLOW_THRESHOLD_PX = 80;
// Space kept above an answer when following stops at its first line
const ANSWER_TOP_GAP_PX = 12;

export const MessageList: React.FC<MessageListProps> = memo(({ messages, loading }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const followRef = useRef(true);
    const programmaticTopRef = useRef<number | null>(null);
    const messageCountRef = useRef(messages.length);

    const handleScroll = () => {
        const el = containerRef.current;
        if (!el) return;
        // Ignore the scroll event caused by our own scrollTop write
        if (programmaticTopRef.current !== null && Math.abs(el.scrollTop - programmaticTopRef.current) < 2) {
            programmaticTopRef.current = null;
            return;
        }
        programmaticTopRef.current = null;
        followRef.current = el.scrollHeight - el.clientHeight - el.scrollTop < FOLLOW_THRESHOLD_PX;
    };

    useLayoutEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        // A new question or answer re-enables following, even if the user had scrolled up
        if (messages.length > messageCountRef.current) followRef.current = true;
        messageCountRef.current = messages.length;
        if (!followRef.current) return;

        let target = el.scrollHeight - el.clientHeight;
        // Never scroll the start of the streaming answer out of view
        const last = messages[messages.length - 1];
        const nodes = el.querySelectorAll<HTMLElement>(':scope > [data-role]');
        const lastNode = nodes[nodes.length - 1];
        if (last && last.role !== 'user' && lastNode?.dataset.role === 'assistant') {
            const answerTop = lastNode.offsetTop - ANSWER_TOP_GAP_PX;
            // Once the user has scrolled past the first line themselves, follow to the bottom
            if (answerTop >= el.scrollTop) target = Math.min(target, answerTop);
        }
        if (target <= el.scrollTop) return;

        programmaticTopRef.current = target;
        el.scrollTop = target;
    }, [messages, loading]);

    return (
        <div
            ref={containerRef}
            onScroll={handleScroll}
            className="relative flex-1 overflow-y-auto px-4 py-4 space-y-6 custom-scrollbar"
        >
            {messages.map((msg, idx) => (
                <div
                    key={msg.id ?? idx}
                    data-role={msg.role === 'user' ? 'user' : 'assistant'}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                    {[...(msg.image ? [msg.image] : []), ...(msg.images ?? [])].map((src, imageIdx) => (
                        <div key={imageIdx} className="mb-2 max-w-[85%]">
                            <img
                                src={src}
                                alt="User upload"
                                className="rounded-lg max-h-60 border border-gray-700 shadow-lg"
                            />
                        </div>
                    ))}
                    {(msg.role !== 'user' || msg.content) && <div
                        className={`max-w-[85%] rounded-2xl px-5 py-3.5 shadow-md backdrop-blur-sm ${msg.role === 'user'
                            ? 'bg-blue-600/70 text-white rounded-br-none'
                            : 'bg-gray-800/70 text-gray-100 border border-gray-700/50 rounded-bl-none'
                            }`}
                    >
                        {msg.role === 'user' ? (
                            <div className="text-[15px] leading-relaxed whitespace-pre-wrap font-medium">
                                {msg.content}
                            </div>
                        ) : (
                            <div className="markdown-container">
                                {/* 
                   If it's the last message and we are NOT loading anymore, 
                   or if it's not the last message, just show Markdown. 
                   If it IS the last message and we are loading, we might want streaming effect?
                   Actually the original code just updated 'content' via streaming, relying on React re-render.
                   Line 11 uses TypingEffect only if... wait let's check original.
                */}
                                <MarkdownPreview
                                    source={msg.content}
                                    style={{
                                        backgroundColor: 'transparent',
                                        color: 'inherit',
                                        fontSize: '15px',
                                        lineHeight: '1.6'
                                    }}
                                    wrapperElement={{
                                        "data-color-mode": "dark"
                                    }}
                                />
                            </div>
                        )}
                    </div>}
                </div>
            ))}

            {loading && (
                <div className="flex justify-start animate-fade-in">
                    <div className="bg-gray-800/70 rounded-2xl rounded-bl-none px-4 py-3 border border-gray-700/50 shadow-sm backdrop-blur-sm">
                        <TypeLoading />
                    </div>
                </div>
            )}
            <div className="h-4" />
        </div>
    );
});
