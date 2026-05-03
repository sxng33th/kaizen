"use client";

import { useState, useRef, useEffect } from "react";
import styles from "./page.module.css";

interface Source { path: string; type: string; score: number; snippet: string; }
interface Message {
  role: "user" | "ai";
  content: string;
  sources?: Source[];
  timestamp: Date;
}

const STARTER_PROMPTS = [
  "What changes should I make to my current meal plan?",
  "Which meals gave me the most energy this week?",
  "Am I hitting my protein targets?",
  "Suggest a high-protein breakfast I can prep quickly.",
  "Analyze my weekly nutrition trends.",
];

export default function InsightsPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const ask = async (query: string) => {
    if (!query.trim() || loading) return;
    setInput("");
    setLoading(true);

    setMessages((prev) => [...prev, {
      role: "user", content: query, timestamp: new Date()
    }]);

    try {
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = await res.json();
      setMessages((prev) => [...prev, {
        role: "ai",
        content: data.analysis ?? data.error ?? "No response",
        sources: data.sources,
        timestamp: new Date(),
      }]);
    } catch {
      setMessages((prev) => [...prev, {
        role: "ai",
        content: "Failed to connect to the AI. Please try again.",
        timestamp: new Date(),
      }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.insightsPage}>
      <div className="page-header">
        <div className="page-title-block">
          <h1>✨ AI Insights</h1>
          <p className="page-subtitle">Ask questions about your nutrition data</p>
        </div>
      </div>

      <div className={styles.chatContainer}>
        {/* Empty state */}
        {messages.length === 0 && (
          <div className={styles.startState}>
            <div className={styles.startIcon}>✨</div>
            <h3>Ask about your diet</h3>
            <p>I have access to all your meal plans, recipes, and food logs.<br />Ask me anything about your nutrition.</p>
            <div className={styles.starters}>
              {STARTER_PROMPTS.map((p) => (
                <button key={p} className={styles.starter} onClick={() => ask(p)}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Messages */}
        <div className={styles.messages}>
          {messages.map((msg, i) => (
            <div key={i} className={`${styles.message} ${styles[msg.role]} animate-fade-in-up`}>
              <div className={styles.messageAvatar}>
                {msg.role === "user" ? "👤" : "✨"}
              </div>
              <div className={styles.messageBubble}>
                <div className={styles.messageContent}>
                  {msg.content.split("\n").map((line, j) => (
                    <p key={j}>{line}</p>
                  ))}
                </div>
                {msg.sources && msg.sources.length > 0 && (
                  <div className={styles.sources}>
                    <div className={styles.sourcesLabel}>Sources from your data:</div>
                    <div className={styles.sourcesList}>
                      {msg.sources.slice(0, 3).map((s, j) => (
                        <div key={j} className={styles.source}>
                          <span className={styles.sourceType}>{s.type}</span>
                          <span className={styles.sourcePath}>{s.path.split("/").pop()}</span>
                          <span className={styles.sourceScore}>{Math.round(s.score * 1000) / 1000}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className={styles.messageTime}>
                  {msg.timestamp.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className={`${styles.message} ${styles.ai}`}>
              <div className={styles.messageAvatar}>✨</div>
              <div className={styles.messageBubble}>
                <div className={styles.thinkingDots}>
                  <span /><span /><span />
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className={styles.inputArea}>
          <div className={styles.inputRow}>
            <input
              id="insights-input"
              className={`form-input ${styles.chatInput}`}
              placeholder="Ask about your nutrition, meal plans, or request analysis…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input); } }}
              disabled={loading}
            />
            <button
              id="insights-send-btn"
              className="btn btn-primary"
              onClick={() => ask(input)}
              disabled={loading || !input.trim()}
            >
              {loading ? <span className="spinner" /> : "→"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
