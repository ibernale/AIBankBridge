import { useState, useRef, useEffect } from 'react'
import { Bot, Send, Check, X, ArrowUp } from 'lucide-react'

interface ChatMessage {
  id: string
  role: 'user' | 'ai' | 'system'
  content: string
  suggestion?: {
    id: string
    description: string
    status: 'pending' | 'accepted' | 'rejected'
  }
  timestamp: Date
}

interface AIChatPanelProps {
  messages: ChatMessage[]
  onSendMessage: (text: string) => void
  onAcceptSuggestion: (suggestionId: string) => void
  onRejectSuggestion: (suggestionId: string) => void
  isThinking: boolean
  agentProgress?: { phase: string; progress: number; message: string }
  streamingTokens?: string
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function AIChatPanel({
  messages,
  onSendMessage,
  onAcceptSuggestion,
  onRejectSuggestion,
  isThinking,
  agentProgress,
  streamingTokens,
}: AIChatPanelProps) {
  const [input, setInput] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const messagesContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isThinking])

  const handleSubmit = () => {
    const trimmed = input.trim()
    if (!trimmed || isThinking) return
    onSendMessage(trimmed)
    setInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  return (
    <div className="flex h-full flex-col bg-slate-900">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-slate-700 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-700">
          <Bot className="h-5 w-5 text-slate-300" />
        </div>
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-100">AI Assistant</h2>
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              isThinking ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
            }`}
          />
        </div>
      </div>

      {/* Messages area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
      >
        {messages.map((message) => {
          if (message.role === 'system') {
            return (
              <div
                key={message.id}
                className="flex justify-center animate-fade-in"
              >
                <div className="text-center">
                  <p className="text-xs text-slate-500">{message.content}</p>
                  <p className="mt-0.5 text-[10px] text-slate-600">
                    {formatTime(message.timestamp)}
                  </p>
                </div>
              </div>
            )
          }

          if (message.role === 'user') {
            return (
              <div
                key={message.id}
                className="flex justify-end animate-fade-in"
              >
                <div className="max-w-[80%]">
                  <div className="rounded-lg rounded-br-sm bg-blue-600 px-3.5 py-2.5 text-sm text-white">
                    {message.content}
                  </div>
                  <p className="mt-1 text-right text-[10px] text-slate-500">
                    {formatTime(message.timestamp)}
                  </p>
                </div>
              </div>
            )
          }

          // AI message
          return (
            <div
              key={message.id}
              className="flex justify-start animate-fade-in"
            >
              <div className="max-w-[85%]">
                <div className="rounded-lg rounded-bl-sm bg-slate-700 px-3.5 py-2.5 text-sm text-slate-200">
                  {message.content}
                </div>

                {/* Suggestion card */}
                {message.suggestion && message.suggestion.status === 'pending' && (
                  <div className="mt-2 rounded-md border-l-2 border-amber-400 bg-slate-800 p-3 ring-1 ring-amber-400/30">
                    <p className="text-xs text-slate-300">
                      {message.suggestion.description}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => onAcceptSuggestion(message.suggestion!.id)}
                        className="flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-emerald-400 bg-emerald-400/10 hover:bg-emerald-400/20 transition-colors"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </button>
                      <button
                        onClick={() => onRejectSuggestion(message.suggestion!.id)}
                        className="flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-red-400 bg-red-400/10 hover:bg-red-400/20 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                )}

                {message.suggestion && message.suggestion.status === 'accepted' && (
                  <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
                    <Check className="h-3 w-3" />
                    Accepted
                  </div>
                )}

                {message.suggestion && message.suggestion.status === 'rejected' && (
                  <div className="mt-2 rounded-md border-l-2 border-slate-600 bg-slate-800/50 p-3 opacity-50">
                    <p className="text-xs text-slate-500 line-through">
                      {message.suggestion.description}
                    </p>
                  </div>
                )}

                <p className="mt-1 text-[10px] text-slate-500">
                  {formatTime(message.timestamp)}
                </p>
              </div>
            </div>
          )
        })}

        {/* Thinking / progress indicator */}
        {isThinking && (
          <div className="flex justify-start animate-fade-in">
            <div className="max-w-[85%] space-y-2">
              <div className="flex items-center gap-2 rounded-lg bg-slate-700/50 px-3.5 py-2.5">
                <div className="flex gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                </div>
                <span className="text-xs text-slate-400">
                  {agentProgress ? `${agentProgress.phase} (${agentProgress.progress}%)` : 'AI is analyzing...'}
                </span>
              </div>
              {agentProgress && agentProgress.progress > 0 && (
                <div className="px-1">
                  <div className="w-full bg-slate-700 rounded-full h-1">
                    <div className="h-1 rounded-full bg-blue-500 transition-all" style={{ width: `${agentProgress.progress}%` }} />
                  </div>
                  {agentProgress.message && (
                    <p className="text-[10px] text-slate-500 mt-0.5">{agentProgress.message}</p>
                  )}
                </div>
              )}
              {streamingTokens && (
                <div className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-400 font-mono whitespace-pre-wrap max-h-24 overflow-y-auto">
                  {streamingTokens}
                </div>
              )}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="border-t border-slate-700 bg-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask the AI to modify mappings..."
            disabled={isThinking}
            className="flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-200 placeholder-slate-500 outline-none transition-colors focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            onClick={handleSubmit}
            disabled={isThinking || !input.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Inline styles for fade-in animation */}
      <style>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(6px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-fade-in {
          animation: fadeIn 0.25s ease-out;
        }
      `}</style>
    </div>
  )
}
