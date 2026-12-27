import { useState } from "react";
import { Check, Copy, RotateCcw, ExternalLink, AlertCircle } from "lucide-react";
import { ChatMessage } from "../types";
import { MarkdownAnswer } from "./MarkdownAnswer";

interface MessageItemProps {
  message: ChatMessage;
  onRetry?: () => void;
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function getHostname(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function MessageItem({ message, onRetry }: MessageItemProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl bg-[#f3f4f6] px-4 py-3 text-[15px] leading-relaxed text-ink sm:max-w-[78%]">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  const timeLabel = formatTime(message.timestamp);
  const sources = message.sources ?? [];

  return (
    <article className="w-full">
      <div className="mb-2 flex items-center gap-2 text-xs text-ink-muted">
        <span className="font-medium text-ink-secondary">Assistant</span>
        {timeLabel && (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{timeLabel}</span>
          </>
        )}
        {message.groundingMode === "live_retrieval" && !message.error && (
          <>
            <span aria-hidden="true">·</span>
            <span>Live URL retrieval</span>
          </>
        )}
      </div>

      {message.error ? (
        <div className="rounded-lg border border-[#f2c8c2] bg-accent-soft px-4 py-3 text-sm text-[#8e2a1d]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="leading-relaxed">{message.error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-accent underline underline-offset-2 transition-colors hover:text-accent-hover cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
              )}
            </div>
          </div>
        </div>
      ) : message.content.length === 0 && message.isStreaming ? (
        <div className="py-1.5">
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <span>Reading Oracle documentation</span>
            <span className="stream-cursor" aria-hidden="true" />
          </div>
        </div>
      ) : (
        <MarkdownAnswer content={message.content} isStreaming={message.isStreaming} />
      )}

      {!message.isStreaming && !message.error && message.content.length > 0 && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line/70 pt-2.5 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            {sources.slice(0, 3).map((src, idx) => (
              <a
                key={`${src.url}-${idx}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-ink-secondary transition-colors hover:text-accent max-w-[260px]"
                title={src.url}
              >
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {src.title && src.title.length < 40 ? src.title : getHostname(src.url)}
                </span>
              </a>
            ))}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-ink-muted transition-colors hover:text-ink cursor-pointer whitespace-nowrap shrink-0"
              aria-label="Copy answer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
