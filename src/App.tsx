import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Square, PanelRight, ArrowUpRight, ExternalLink } from "lucide-react";
import { ChatMessage, CitationSource, SourceSnapshot } from "./types";
import { MessageItem } from "./components/MessageItem";
import { SourcePanel } from "./components/SourcePanel";

const TARGET_URL = "https://www.oracle.com/in/autonomous-database/third-party-applications/";

const STARTER_QUESTIONS = [
  {
    title: "Which BI and analytics tools are certified?",
    prompt: "Which BI and analytics tools are certified with Oracle Autonomous Database on this page?",
  },
  {
    title: "Do standard Oracle Database tools work?",
    prompt: "What does the page say about general compatibility with tools certified for standard Oracle Database?",
  },
  {
    title: "How do third-party apps connect securely?",
    prompt: "How do third-party applications connect to Oracle Autonomous Database?",
  },
  {
    title: "Summarize the full page overview",
    prompt: "Give me a clear summary of what the Oracle Autonomous Database Third-Party Applications page covers.",
  },
];

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [source, setSource] = useState<SourceSnapshot | null>(null);
  const [sourceLoading, setSourceLoading] = useState(true);
  const [sourceRefreshing, setSourceRefreshing] = useState(false);
  const [mobileSourceOpen, setMobileSourceOpen] = useState(false);
  const [desktopSourceOpen, setDesktopSourceOpen] = useState(true);
  const [sourceInitialTab, setSourceInitialTab] = useState<"overview" | "content">("overview");
  const [sourcePanelKey, setSourcePanelKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadSource = useCallback(async (refresh = false) => {
    if (refresh) {
      setSourceRefreshing(true);
    } else {
      setSourceLoading(true);
    }
    try {
      const endpoint = refresh ? "/api/source/refresh" : "/api/source";
      const res = await fetch(endpoint, { method: refresh ? "POST" : "GET" });
      if (res.ok) {
        const data = (await res.json()) as SourceSnapshot;
        setSource(data);
      }
    } catch {
      // Keep UI functional; chat endpoint also handles live URL retrieval
    } finally {
      setSourceLoading(false);
      setSourceRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSource(false);
  }, [loadSource]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isStreaming ? "auto" : "smooth" });
  }, [messages, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  };

  const resetChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setMessages([]);
    setInput("");
    textareaRef.current?.focus();
  };

  const sendMessage = useCallback(
    async (rawText: string, existingHistory?: ChatMessage[]) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;

      setMobileSourceOpen(false);
      setInput("");

      const baseHistory = existingHistory ?? messages;
      const userMsg: ChatMessage = {
        id: makeId(),
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };
      const assistantId = makeId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };

      const nextHistory = [...baseHistory, userMsg];
      setMessages([...nextHistory, assistantPlaceholder]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            messages: nextHistory
              .filter((m) => !m.error && m.content.trim().length > 0)
              .map((m) => ({ role: m.role, content: m.content })),
          }),
        });

        const contentType = res.headers.get("content-type") || "";
        if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
          let errMsg = "Unable to reach the assistant right now. Please try again.";
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) errMsg = errJson.error;
          } catch {
            // Use default message
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, isStreaming: false, error: errMsg } : m
            )
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const processBlock = (block: string) => {
          const lines = block.split("\n");
          let eventName = "message";
          const dataLines: string[] = [];

          for (const line of lines) {
            if (line.startsWith("event:")) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length === 0) return;
          const payloadRaw = dataLines.join("\n");
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(payloadRaw) as Record<string, unknown>;
          } catch {
            return;
          }

          if (eventName === "meta") {
            const mode = payload.groundingMode as "indexed" | "live_retrieval" | undefined;
            if (mode) {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, groundingMode: mode } : m))
              );
            }
          } else if (eventName === "delta" && typeof payload.text === "string") {
            const chunk = payload.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + chunk } : m
              )
            );
          } else if (eventName === "done") {
            const sources = Array.isArray(payload.sources)
              ? (payload.sources as CitationSource[])
              : undefined;
            const mode = payload.groundingMode as "indexed" | "live_retrieval" | undefined;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      isStreaming: false,
                      sources: sources ?? m.sources,
                      groundingMode: mode ?? m.groundingMode,
                    }
                  : m
              )
            );
          } else if (eventName === "error") {
            const errMessage =
              typeof payload.message === "string"
                ? payload.message
                : "Something went wrong while generating the answer.";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, isStreaming: false, error: errMessage }
                  : m
              )
            );
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const block = buffer.slice(0, sepIdx).trim();
            buffer = buffer.slice(sepIdx + 2);
            if (block) processBlock(block);
            sepIdx = buffer.indexOf("\n\n");
          }
        }

        if (buffer.trim()) {
          processBlock(buffer.trim());
        }

        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m))
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m))
          );
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  error: "Connection interrupted while reading the answer. Please try again.",
                }
              : m
          )
        );
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
      }
    },
    [isStreaming, messages]
  );

  const handleRetry = (failedAssistantId: string) => {
    const idx = messages.findIndex((m) => m.id === failedAssistantId);
    if (idx <= 0) return;
    const prevUser = messages[idx - 1];
    if (!prevUser || prevUser.role !== "user") return;
    const priorHistory = messages.slice(0, idx - 1);
    void sendMessage(prevUser.content, priorHistory);
  };

  const openSourceView = (tab: "overview" | "content") => {
    setSourceInitialTab(tab);
    setSourcePanelKey((k) => k + 1);
    if (window.innerWidth >= 1024) {
      setDesktopSourceOpen(true);
    } else {
      setMobileSourceOpen(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      {/* 3-Zone Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-line bg-canvas px-4 sm:px-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            resetChat();
          }}
          className="font-display text-[17px] font-semibold tracking-tight text-ink whitespace-nowrap shrink-0"
        >
          Oracle Docs Q&amp;A
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-ink-secondary">
          <button
            type="button"
            onClick={() => openSourceView("overview")}
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Source Details
          </button>
          <button
            type="button"
            onClick={() => openSourceView("content")}
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Page Content
          </button>
          <a
            href={TARGET_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-ink transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Oracle Page</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={resetChat}
            className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Chat
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Primary Chat Stage */}
        <main className="flex min-w-0 flex-1 flex-col bg-canvas">
          <div className="flex items-center justify-between border-b border-line/60 px-4 py-2 sm:px-6 lg:border-b-0">
            <p className="min-w-0 truncate text-xs text-ink-muted">
              Grounded in{" "}
              <a
                href={TARGET_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[11.5px] text-ink-secondary underline decoration-line-strong underline-offset-2 hover:text-accent hover:decoration-accent"
              >
                oracle.com/in/autonomous-database/third-party-applications
              </a>
            </p>
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setDesktopSourceOpen((v) => !v);
                } else {
                  setMobileSourceOpen(true);
                }
              }}
              className="ml-3 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Toggle source panel"
            >
              <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {desktopSourceOpen ? "Hide source" : "Show source"}
              </span>
            </button>
          </div>

          {/* Scrollable Thread or Welcome State */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6">
            {messages.length === 0 ? (
              <div className="mx-auto flex h-full max-w-2xl flex-col justify-center py-8 sm:py-12">
                <div className="mb-8">
                  <p className="text-xs font-medium text-accent">
                    Oracle Autonomous Database
                  </p>
                  <h1 className="mt-2.5 text-[clamp(1.75rem,3.4vw,2.5rem)] font-semibold leading-[1.15] tracking-tight text-ink [text-wrap:balance]">
                    Ask anything about third-party applications compatibility
                  </h1>
                  <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-ink-secondary">
                    Get concise, cited answers sourced directly from Oracle&apos;s Autonomous
                    Database third-party applications documentation page.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q.title}
                      type="button"
                      onClick={() => void sendMessage(q.prompt)}
                      className="group flex flex-col justify-between gap-3 rounded-xl border border-line bg-canvas p-4 text-left transition-colors hover:border-line-strong hover:bg-surface cursor-pointer"
                    >
                      <span className="text-[14px] font-medium leading-snug text-ink">
                        {q.title}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-ink-muted transition-colors group-hover:text-accent">
                        Ask question
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-8 py-6 pb-10">
                {messages.map((msg) => (
                  <MessageItem
                    key={msg.id}
                    message={msg}
                    onRetry={msg.error ? () => handleRetry(msg.id) : undefined}
                  />
                ))}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {/* Sticky Bottom Composer */}
          <div className="shrink-0 bg-canvas px-4 pt-2 pb-4 sm:px-6 sm:pb-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="mx-auto max-w-3xl"
            >
              <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-canvas px-3.5 py-2.5 transition-colors focus-within:border-accent">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={1}
                  placeholder="Ask a question about the Oracle page..."
                  aria-label="Ask a question about the Oracle page"
                  className="max-h-40 min-h-[26px] flex-1 resize-none bg-transparent py-1 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none"
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink text-white transition-colors hover:bg-ink/85 cursor-pointer"
                    aria-label="Stop generating"
                    title="Stop generating"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-hover disabled:bg-line disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer"
                    aria-label="Send message"
                    title="Send message"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="mt-2 text-center text-[11.5px] text-ink-muted">
                Answers are grounded in the linked Oracle page. Press Enter to send, Shift+Enter
                for a new line.
              </p>
            </form>
          </div>
        </main>

        {/* Desktop Source Reference Rail */}
        {desktopSourceOpen && (
          <div className="hidden w-[340px] shrink-0 lg:block xl:w-[370px]">
            <SourcePanel
              key={`desktop-${sourcePanelKey}`}
              source={source}
              loading={sourceLoading}
              refreshing={sourceRefreshing}
              onRefresh={() => void loadSource(true)}
              onAskTopic={(prompt) => void sendMessage(prompt)}
              initialTab={sourceInitialTab}
            />
          </div>
        )}

        {/* Mobile / Tablet Source Drawer */}
        {mobileSourceOpen && (
          <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSourceOpen(false)}
              className="fixed inset-0 bg-black/25"
              aria-label="Close source panel backdrop"
            />
            <div className="relative z-10 h-full w-full max-w-[360px] shadow-xl">
              <SourcePanel
                key={`mobile-${sourcePanelKey}`}
                source={source}
                loading={sourceLoading}
                refreshing={sourceRefreshing}
                onRefresh={() => void loadSource(true)}
                onAskTopic={(prompt) => void sendMessage(prompt)}
                onCloseMobile={() => setMobileSourceOpen(false)}
                initialTab={sourceInitialTab}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
