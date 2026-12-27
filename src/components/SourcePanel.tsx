import { useMemo, useState } from "react";
import { RefreshCw, ExternalLink, Search, ArrowUpRight, X } from "lucide-react";
import { SourceSnapshot } from "../types";

interface SourcePanelProps {
  source: SourceSnapshot | null;
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onAskTopic: (prompt: string) => void;
  onCloseMobile?: () => void;
  initialTab?: "overview" | "content";
}

const DEFAULT_TOPICS = [
  "Certified BI & analytics tools",
  "Compatibility with standard Oracle Database tools",
  "ETL and data integration platforms",
  "Connection methods & security wallets",
  "Supported deployment models",
];

function formatCheckedAt(iso?: string): string {
  if (!iso) return "Not checked yet";
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "Just now";
  }
}

export function SourcePanel({
  source,
  loading,
  refreshing,
  onRefresh,
  onAskTopic,
  onCloseMobile,
  initialTab = "overview",
}: SourcePanelProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "content">(initialTab);
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSections = useMemo(() => {
    if (!source?.sections?.length) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return source.sections;
    return source.sections.filter(
      (s) => s.heading.toLowerCase().includes(q) || s.content.toLowerCase().includes(q)
    );
  }, [source, searchQuery]);

  const topics =
    source?.headings && source.headings.length > 0 ? source.headings.slice(0, 8) : DEFAULT_TOPICS;

  const targetUrl =
    source?.url || "https://www.oracle.com/in/autonomous-database/third-party-applications/";

  return (
    <aside className="flex h-full flex-col bg-surface border-l border-line">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className={`relative pb-0.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "overview" ? "text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            Source Details
            {activeTab === "overview" && (
              <span className="absolute right-0 -bottom-[15px] left-0 h-[2px] bg-accent" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("content")}
            className={`relative pb-0.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "content" ? "text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            Page Content
            {activeTab === "content" && (
              <span className="absolute right-0 -bottom-[15px] left-0 h-[2px] bg-accent" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || loading}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-50 cursor-pointer"
            title="Refresh website snapshot"
            aria-label="Refresh website snapshot"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink lg:hidden cursor-pointer"
              aria-label="Close source panel"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === "overview" ? (
          <div className="space-y-6">
            <section>
              <h2 className="text-[15px] font-semibold leading-snug text-ink">
                {loading
                  ? "Checking Oracle documentation..."
                  : source?.title || "Oracle Autonomous Database — Third-Party Applications"}
              </h2>
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-start gap-1.5 font-mono text-[11.5px] leading-relaxed text-accent transition-colors hover:text-accent-hover break-all"
              >
                <span>{targetUrl}</span>
                <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              </a>

              <p className="mt-3 text-[13px] leading-relaxed text-ink-secondary">
                {source?.note ||
                  "Answers are grounded in this official Oracle Autonomous Database documentation page."}
              </p>

              <div className="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular-nums">
                <span>{loading ? "Loading" : source?.statusLabel || "Ready"}</span>
                {source?.fetchedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Checked {formatCheckedAt(source.fetchedAt)}</span>
                  </>
                )}
                {source && source.charCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{source.charCount.toLocaleString()} chars</span>
                  </>
                )}
              </div>
            </section>

            <div className="h-px bg-line" />

            <section>
              <h3 className="text-xs font-semibold text-ink-secondary">
                {source?.headings && source.headings.length > 0
                  ? "Sections on this page"
                  : "Explore topics"}
              </h3>
              <ul className="mt-2.5 divide-y divide-line">
                {topics.map((topic) => (
                  <li key={topic}>
                    <button
                      type="button"
                      onClick={() =>
                        onAskTopic(`What does the Oracle page say about ${topic}?`)
                      }
                      className="group flex w-full items-center justify-between gap-3 py-2.5 text-left text-[13px] leading-snug text-ink-secondary transition-colors hover:text-ink cursor-pointer"
                    >
                      <span className="min-w-0 flex-1">{topic}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <div className="h-px bg-line" />

            <section className="text-[12.5px] leading-relaxed text-ink-muted">
              <p>
                Every question you ask checks the Oracle page first. If a product or version is not
                mentioned on the page, the assistant will say so directly instead of guessing.
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-4">
            {source?.sections && source.sections.length > 0 ? (
              <>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter extracted text..."
                    className="w-full rounded-lg border border-line bg-canvas py-2 pr-3 pl-8 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                  />
                </div>

                {filteredSections.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-ink-muted">
                    No sections matched "{searchQuery}".
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {filteredSections.map((sec, idx) => (
                      <div key={`${sec.heading}-${idx}`} className="py-4 first:pt-1">
                        <h4 className="text-[13px] font-semibold text-ink">{sec.heading}</h4>
                        <pre className="mt-1.5 whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-ink-secondary">
                          {sec.content.slice(0, 1200)}
                          {sec.content.length > 1200 ? "…" : ""}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-3 py-4 text-[13px] leading-relaxed text-ink-secondary">
                <p>
                  {loading
                    ? "Fetching page content..."
                    : "A static HTML preview isn't available because Oracle serves this page dynamically or restricts direct automated downloads."}
                </p>
                {!loading && (
                  <p className="text-ink-muted">
                    Your chat questions still retrieve live details directly from the Oracle URL
                    during each response.
                  </p>
                )}
                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 pt-1 text-[13px] font-medium text-accent hover:text-accent-hover"
                >
                  Open original Oracle page
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
