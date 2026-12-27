export type SourceStatus = "indexed" | "live_retrieval" | "error";

export interface SourceSection {
  heading: string;
  content: string;
}

export interface SourceSnapshot {
  url: string;
  title: string;
  description: string;
  fetchedAt: string;
  status: SourceStatus;
  statusLabel: string;
  note: string;
  charCount: number;
  headings: string[];
  sections: SourceSection[];
  excerpt: string;
}

export interface CitationSource {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  sources?: CitationSource[];
  groundingMode?: "indexed" | "live_retrieval";
  isStreaming?: boolean;
  error?: string;
}
