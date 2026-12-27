import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownAnswerProps {
  content: string;
  isStreaming?: boolean;
}

export function MarkdownAnswer({ content, isStreaming }: MarkdownAnswerProps) {
  return (
    <div className="prose-answer break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-words"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="my-4 w-full overflow-x-auto rounded-lg border border-line">
              <table className="!my-0">{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
      {isStreaming && <span className="stream-cursor" aria-label="Streaming response" />}
    </div>
  );
}
