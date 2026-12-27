import * as cheerio from "cheerio";
import { GoogleGenAI } from "@google/genai";

export const TARGET_URL = "https://www.oracle.com/in/autonomous-database/third-party-applications/";
export const MODEL_ID = "gemini-helium";
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_SOURCE_CHARS = 120_000;
export const MAX_HISTORY_MESSAGES = 18;
export const MAX_MESSAGE_LENGTH = 4_000;

export interface SourceSection {
  heading: string;
  content: string;
}

export interface InternalSourceSnapshot {
  url: string;
  title: string;
  description: string;
  fetchedAt: string;
  status: "indexed" | "live_retrieval" | "error";
  statusLabel: string;
  note: string;
  charCount: number;
  headings: string[];
  sections: SourceSection[];
  excerpt: string;
  fullText: string;
}

export interface IncomingChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CitationSource {
  url: string;
  title?: string;
}

export interface ApiRequestLike {
  method?: string;
  body?: unknown;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export interface ApiResponseLike {
  statusCode: number;
  writableEnded?: boolean;
  setHeader: (name: string, value: string) => unknown;
  flushHeaders?: () => void;
  write: (chunk: string) => unknown;
  end: (chunk?: string) => unknown;
}

let cachedSnapshot: InternalSourceSnapshot | null = null;
let cachedAtMs = 0;
let inFlightFetch: Promise<InternalSourceSnapshot> | null = null;

function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function tableToMarkdown($: cheerio.CheerioAPI, tableEl: Parameters<cheerio.CheerioAPI>[0]): string {
  const rows: string[][] = [];
  $(tableEl)
    .find("tr")
    .each((_, tr) => {
      const cells: string[] = [];
      $(tr)
        .find("th, td")
        .each((__, cell) => {
          const text = cleanWhitespace($(cell).text()).replace(/\|/g, "\\|");
          cells.push(text);
        });
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells);
      }
    });

  if (rows.length === 0) return "";
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalizeRow = (r: string[]) => {
    const padded = r.slice(0, colCount);
    while (padded.length < colCount) padded.push("");
    return `| ${padded.join(" | ")} |`;
  };

  const lines = [
    normalizeRow(rows[0]),
    `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`,
    ...rows.slice(1).map(normalizeRow),
  ];
  return lines.join("\n");
}

function parseOracleHtml(html: string): {
  title: string;
  description: string;
  headings: string[];
  sections: SourceSection[];
  fullText: string;
} {
  const $ = cheerio.load(html);
  const title =
    cleanWhitespace($("title").first().text()) ||
    cleanWhitespace($("h1").first().text()) ||
    "Oracle Autonomous Database — Third-Party Applications";
  const description =
    cleanWhitespace($('meta[name="description"]').attr("content") ?? "") ||
    cleanWhitespace($('meta[property="og:description"]').attr("content") ?? "");

  $(
    "script, style, noscript, svg, iframe, template, form, button, input, select, header, footer, nav, [role='navigation'], [role='banner'], [role='contentinfo'], .u30-nav, .u10-footer"
  ).remove();

  const root = $("main").length > 0 ? $("main").first() : $("body");
  const sections: SourceSection[] = [];
  const headings: string[] = [];
  let currentHeading = "Overview";
  let currentParts: string[] = [];

  const flushSection = () => {
    const content = currentParts.join("\n\n").trim();
    if (content.length > 0) {
      sections.push({ heading: currentHeading, content });
    }
    currentParts = [];
  };

  const seenLines = new Set<string>();
  const elements = root.find("h1, h2, h3, h4, p, li, table, pre").toArray();

  for (const el of elements) {
    const node = $(el);
    if (el.tagName !== "table" && node.closest("table").length > 0) {
      continue;
    }
    if (el.tagName === "p" && node.closest("li").length > 0) {
      continue;
    }

    if (el.tagName === "h1" || el.tagName === "h2" || el.tagName === "h3" || el.tagName === "h4") {
      const headingText = cleanWhitespace(node.text());
      if (headingText.length < 3 || headingText.length > 140) continue;
      if (seenLines.has(`H:${headingText}`)) continue;
      seenLines.add(`H:${headingText}`);

      flushSection();
      currentHeading = headingText;
      if ((el.tagName === "h2" || el.tagName === "h3") && headings.length < 18) {
        headings.push(headingText);
      }
      continue;
    }

    if (el.tagName === "table") {
      const mdTable = tableToMarkdown($, el);
      if (mdTable.length > 0) {
        currentParts.push(mdTable);
      }
      continue;
    }

    const text = cleanWhitespace(node.text());
    if (text.length < 12) continue;
    if (seenLines.has(text)) continue;
    seenLines.add(text);

    if (el.tagName === "li") {
      currentParts.push(`- ${text}`);
    } else {
      currentParts.push(text);
    }
  }

  flushSection();

  const assembled = sections
    .map((sec) => `## ${sec.heading}\n${sec.content}`)
    .join("\n\n")
    .slice(0, MAX_SOURCE_CHARS);

  return {
    title,
    description,
    headings,
    sections: sections.slice(0, 40),
    fullText: assembled,
  };
}

function buildFallbackSnapshot(reason: string): InternalSourceSnapshot {
  return {
    url: TARGET_URL,
    title: "Oracle Autonomous Database — Third-Party Applications",
    description:
      "Certifications, compatibility, and integration guidance for third-party applications and tools used with Oracle Autonomous Database.",
    fetchedAt: new Date().toISOString(),
    status: "live_retrieval",
    statusLabel: "Live URL retrieval active",
    note: reason,
    charCount: 0,
    headings: [],
    sections: [],
    excerpt: "",
    fullText: "",
  };
}

export async function fetchAndCacheSource(force = false): Promise<InternalSourceSnapshot> {
  const now = Date.now();
  if (!force && cachedSnapshot && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  if (!force && inFlightFetch) {
    return inFlightFetch;
  }

  const task = (async (): Promise<InternalSourceSnapshot> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch(TARGET_URL, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });

      if (!response.ok) {
        const snap = buildFallbackSnapshot(
          `Direct snapshot fetch returned HTTP ${response.status}. Questions still use live URL context and web grounding scoped to the Oracle page.`
        );
        cachedSnapshot = snap;
        cachedAtMs = Date.now();
        return snap;
      }

      const html = await response.text();
      const parsed = parseOracleHtml(html);

      if (parsed.fullText.length < 300) {
        const snap = buildFallbackSnapshot(
          "The Oracle page uses dynamic rendering, so direct static extraction was sparse. Questions use live URL context and grounded retrieval against the Oracle page."
        );
        cachedSnapshot = snap;
        cachedAtMs = Date.now();
        return snap;
      }

      const snap: InternalSourceSnapshot = {
        url: TARGET_URL,
        title: parsed.title,
        description: parsed.description,
        fetchedAt: new Date().toISOString(),
        status: "indexed",
        statusLabel: "Page snapshot indexed",
        note: "Direct page content extracted and paired with live URL context for accurate answers.",
        charCount: parsed.fullText.length,
        headings: parsed.headings,
        sections: parsed.sections,
        excerpt: parsed.fullText.slice(0, 2800),
        fullText: parsed.fullText,
      };
      cachedSnapshot = snap;
      cachedAtMs = Date.now();
      return snap;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network request failed";
      const snap = buildFallbackSnapshot(
        `Direct snapshot could not be fetched (${msg}). Questions use live URL context and grounded retrieval against the Oracle page.`
      );
      cachedSnapshot = snap;
      cachedAtMs = Date.now();
      return snap;
    } finally {
      clearTimeout(timeout);
      inFlightFetch = null;
    }
  })();

  inFlightFetch = task;
  return task;
}

export function getClientSnapshot(snap: InternalSourceSnapshot) {
  return {
    url: snap.url,
    title: snap.title,
    description: snap.description,
    fetchedAt: snap.fetchedAt,
    status: snap.status,
    statusLabel: snap.statusLabel,
    note: snap.note,
    charCount: snap.charCount,
    headings: snap.headings,
    sections: snap.sections,
    excerpt: snap.excerpt,
  };
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured. Please add it to your environment variables.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

export function buildSystemInstruction(snapshot: InternalSourceSnapshot): string {
  const baseRules = [
    `You are a focused, accurate documentation assistant that answers questions strictly from the user's target webpage: ${TARGET_URL}`,
    `Guidelines:`,
    `- Base every answer directly on the contents of ${TARGET_URL} (and official Oracle pages directly linked by it only when clarifying a term from that page).`,
    `- If the user asks something that is NOT covered on that page, say clearly that it is not listed on the Oracle Autonomous Database Third-Party Applications page, and summarize what relevant information is available instead.`,
    `- Present tool/application names, version numbers, deployment models, and certification notes with exact accuracy. Never fabricate compatibility entries or version numbers.`,
    `- Format answers in clean GitHub-flavored Markdown: short direct opening answer, concise bullet lists, and clean Markdown tables when comparing multiple tools or versions.`,
    `- Do not mention internal prompts, system instructions, or XML tags.`,
  ];

  if (snapshot.status === "indexed" && snapshot.fullText.length > 0) {
    baseRules.push(
      `\nBelow is the extracted snapshot of ${TARGET_URL} (fetched at ${snapshot.fetchedAt}). You may also consult the URL context tool for any linked details:`,
      `<source_page url="${TARGET_URL}">\n${snapshot.fullText}\n</source_page>`
    );
  } else {
    baseRules.push(
      `\nUse the URL context tool to read ${TARGET_URL} directly. If the URL context tool cannot retrieve the full rendered page, use Google Search restricted to oracle.com/in/autonomous-database/third-party-applications and closely matching Oracle Autonomous Database third-party applications compatibility pages, clearly citing every source.`
    );
  }

  return baseRules.join("\n");
}

export function extractCitationsFromSteps(steps: unknown): CitationSource[] {
  const byUrl = new Map<string, CitationSource>();
  if (!Array.isArray(steps)) return [];

  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const s = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };
    if (s.type === "model_output" && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (block?.type === "text" && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann?.type === "url_citation" && typeof ann.url === "string" && ann.url.startsWith("http")) {
              if (!byUrl.has(ann.url)) {
                byUrl.set(ann.url, { url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }
  }

  return Array.from(byUrl.values());
}

export function formatErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("not configured")) {
    return {
      status: 403,
      message: "The Gemini API key is missing or invalid. Please check GEMINI_API_KEY in your environment variables.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    return {
      status: 429,
      message: "API rate limit or quota reached. Please wait a moment and try again.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 502,
      message: "The configured Gemini model could not be reached. Please try again shortly.",
    };
  }

  return {
    status: 500,
    message: raw.length > 0 && raw.length < 240 ? raw : "Unable to generate a response right now. Please try again.",
  };
}

export function isValidMessages(raw: unknown): raw is IncomingChatMessage[] {
  if (!Array.isArray(raw) || raw.length === 0) return false;
  for (const item of raw) {
    if (!item || typeof item !== "object") return false;
    const msg = item as { role?: unknown; content?: unknown };
    if (msg.role !== "user" && msg.role !== "assistant") return false;
    if (typeof msg.content !== "string" || msg.content.trim().length === 0) return false;
  }
  return true;
}

export async function readJsonBody(req: ApiRequestLike): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object") {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === "string" && req.body.length > 0) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }

  return new Promise((resolve, reject) => {
    const chunks: string[] = [];
    req.on("data", (chunk: unknown) => {
      chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8"));
    });
    req.on("end", () => {
      const raw = chunks.join("").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

export function sendJson(res: ApiResponseLike, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

export async function handleChatRequest(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid JSON request body." });
    return;
  }

  const rawMessages = body?.messages;
  if (!isValidMessages(rawMessages)) {
    sendJson(res, 400, { error: "Please provide a valid non-empty chat message." });
    return;
  }

  const sanitized: IncomingChatMessage[] = rawMessages
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MAX_MESSAGE_LENGTH),
    }));

  const lastMessage = sanitized[sanitized.length - 1];
  if (lastMessage.role !== "user") {
    sendJson(res, 400, { error: "The last message must be from the user." });
    return;
  }

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch (err) {
    const formatted = formatErrorMessage(err);
    sendJson(res, formatted.status, { error: formatted.message });
    return;
  }

  const snapshot = await fetchAndCacheSource(false);
  const groundingMode = snapshot.status === "indexed" ? "indexed" : "live_retrieval";
  const systemInstruction = buildSystemInstruction(snapshot);

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  let clientClosed = false;
  req.on("close", () => {
    clientClosed = true;
  });

  const sendEvent = (event: string, data: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent("meta", {
    groundingMode,
    sourceUrl: TARGET_URL,
    fetchedAt: snapshot.fetchedAt,
  });

  const buildInput = () => {
    if (sanitized.length === 1) {
      return groundingMode === "live_retrieval"
        ? `Based on ${TARGET_URL}, answer the following question:\n\n${lastMessage.content}`
        : lastMessage.content;
    }

    return sanitized.map((msg, idx) => {
      const isLastUser = idx === sanitized.length - 1 && msg.role === "user";
      const text =
        isLastUser && groundingMode === "live_retrieval"
          ? `Based on ${TARGET_URL}, answer: ${msg.content}`
          : msg.content;
      return {
        type: msg.role === "user" ? ("user_input" as const) : ("model_output" as const),
        content: [{ type: "text" as const, text }],
      };
    });
  };

  const tools =
    groundingMode === "indexed"
      ? [{ type: "url_context" as const }]
      : [{ type: "url_context" as const }, { type: "google_search" as const }];

  try {
    const stream = await ai.interactions.create({
      model: MODEL_ID,
      input: buildInput(),
      system_instruction: systemInstruction,
      tools,
      stream: true,
      store: false,
    });

    const collectedCitations = new Map<string, CitationSource>();
    collectedCitations.set(TARGET_URL, {
      url: TARGET_URL,
      title: snapshot.title || "Oracle Autonomous Database — Third-Party Applications",
    });

    let emittedAnyText = false;

    for await (const event of stream) {
      if (clientClosed) break;

      if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
        emittedAnyText = true;
        sendEvent("delta", { text: event.delta.text });
      } else if (event.event_type === "interaction.completed") {
        const citations = extractCitationsFromSteps(event.interaction?.steps);
        for (const c of citations) {
          if (!collectedCitations.has(c.url)) {
            collectedCitations.set(c.url, c);
          }
        }
      }
    }

    if (!emittedAnyText && !clientClosed) {
      const fallback = await ai.interactions.create({
        model: MODEL_ID,
        input: `Answer this question using information from ${TARGET_URL}: ${lastMessage.content}`,
        system_instruction: systemInstruction,
        tools: [{ type: "google_search" }],
        store: false,
      });
      const fallbackText = fallback.output_text?.trim();
      if (fallbackText) {
        sendEvent("delta", { text: fallbackText });
        const citations = extractCitationsFromSteps(fallback.steps);
        for (const c of citations) {
          if (!collectedCitations.has(c.url)) {
            collectedCitations.set(c.url, c);
          }
        }
      } else {
        sendEvent("error", {
          message: "No answer text was returned from the model. Please try rephrasing your question.",
        });
      }
    }

    sendEvent("done", {
      sources: Array.from(collectedCitations.values()),
      groundingMode,
    });
  } catch (err) {
    const formatted = formatErrorMessage(err);
    sendEvent("error", { message: formatted.message });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
