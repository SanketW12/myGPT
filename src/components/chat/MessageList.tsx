import React, { memo } from 'react';
import MarkdownPreview from '@uiw/react-markdown-preview';
import TypingEffect from '../TypingEffect';
import TypeLoading from '../TypeLoading';

interface Message {
    role: string;
    content: string;
    image?: string;
}

interface MessageListProps {
    messages: Message[];
    loading: boolean;
    lastUserIndex: number;
    scrollContainerRef: React.RefObject<HTMLDivElement>;
    lastUserMessageRef: React.RefObject<HTMLDivElement>;
}

const renderMessage = (msg: Message, idx: number) => (
    <div
        key={idx}
        className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
    >
        {msg.image && (
            <div className="mb-2 max-w-[85%]">
                <img
                    src={msg.image}
                    alt="User upload"
                    className="rounded-lg max-h-60 border border-gray-700 shadow-lg"
                />
            </div>
        )}
        {(!msg.image || (msg.content && msg.content.trim().length > 0)) && (
            <div
                className={`max-w-[85%] rounded-2xl px-5 py-3.5 shadow-md backdrop-blur-sm ${msg.role === 'user'
                    ? 'bg-blue-600/70 text-white rounded-br-none'
                    : 'bg-gray-800/70 text-gray-100 border border-gray-700/50 rounded-bl-none'
                    }`}
            >
                {msg.role === 'user' ? (
                    <div className="text-[15px] leading-relaxed whitespace-pre-wrap font-medium cursor-default" style={{ cursor: 'default' }}>
                        {msg.content}
                    </div>
                ) : (
                    <div className="markdown-container cursor-default" style={{ cursor: 'default' }}>
                        <MarkdownPreview
                            source={msg.content}
                            style={{
                                backgroundColor: 'transparent',
                                color: 'inherit',
                                fontSize: '15px',
                                lineHeight: '1.6',
                                cursor: 'default'
                            }}
                            wrapperElement={{
                                "data-color-mode": "dark"
                            }}
                        />
                    </div>
                )}
            </div>
        )}
    </div>
);

const loadingIndicator = (
    <div className="flex justify-start animate-fade-in">
        <div className="bg-gray-800/70 rounded-2xl rounded-bl-none px-4 py-3 border border-gray-700/50 shadow-sm backdrop-blur-sm">
            <TypeLoading />
        </div>
    </div>
);

export const MessageList: React.FC<MessageListProps> = memo(({
    messages,
    loading,
    lastUserIndex,
    scrollContainerRef,
    lastUserMessageRef
}) => {
    const beforeMessages = lastUserIndex >= 0 ? messages.slice(0, lastUserIndex) : messages;
    const currentTurnMessages = lastUserIndex >= 0 ? messages.slice(lastUserIndex) : [];

    return (
        <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-6 custom-scrollbar"
            style={{ overflowAnchor: 'none' }}
        >
            {beforeMessages.map((msg, idx) => renderMessage(msg, idx))}

            {lastUserIndex >= 0 ? (
                <div
                    ref={lastUserMessageRef}
                    className="min-h-full flex flex-col gap-6"
                    style={{ overflowAnchor: 'none' }}
                >
                    {currentTurnMessages.map((msg, offset) => renderMessage(msg, lastUserIndex + offset))}
                    {loading && loadingIndicator}
                </div>
            ) : (
                loading && loadingIndicator
            )}
        </div>
    );
});
