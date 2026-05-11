"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Role = "user" | "assistant";

export type ChatMessage = { role: Role; content: string };

const PRESETS = [
  { label: "Email draft", text: "Draft a short, warm professional email about: " },
  { label: "Class prep", text: "Help me prepare for class. Topic: " },
  { label: "Set reminder", text: "Turn this into a clear reminder I should not forget: " },
];

const AGENT_SESSION_STORAGE_KEY = "headstart_managed_agent_session";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderText, setReminderText] = useState("");
  const [reminderWhen, setReminderWhen] = useState("");
  const [reminderSaving, setReminderSaving] = useState(false);
  const [pushHint, setPushHint] = useState<string | null>(null);
  const [chatMode, setChatMode] = useState<"messages" | "managed_agent" | null>(null);
  const [promptSource, setPromptSource] = useState<
    "managed_agent" | "env" | "bundled" | null
  >(null);
  const agentSessionRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/chat-config");
        const data = (await res.json()) as {
          chatMode?: string;
          promptSource?: "managed_agent" | "env" | "bundled";
        };
        if (cancelled) return;
        setChatMode(data.chatMode === "managed_agent" ? "managed_agent" : "messages");
        setPromptSource(data.promptSource ?? "bundled");
      } catch {
        if (!cancelled) {
          setChatMode("messages");
          setPromptSource("bundled");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (chatMode !== "managed_agent" || typeof window === "undefined") return;
    try {
      const stored = localStorage.getItem(AGENT_SESSION_STORAGE_KEY);
      if (stored) {
        agentSessionRef.current = stored;
      }
    } catch {
      /* ignore */
    }
  }, [chatMode]);

  const lastAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return messages[i].content;
    }
    return "";
  }, [messages]);

  const sendMessages = useCallback(
    async (nextMessages: ChatMessage[]) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setStreaming(true);

      setMessages([...nextMessages, { role: "assistant", content: "" }]);

      try {
        const body: {
          messages: Array<{ role: string; content: string }>;
          sessionId?: string | null;
        } = {
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        };
        if (chatMode === "managed_agent") {
          body.sessionId = agentSessionRef.current;
        }

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ac.signal,
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error((err as { error?: string }).error || "Request failed");
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No response body");

        const decoder = new TextDecoder();
        let buffer = "";
        let assembled = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() || "";
          for (const chunk of chunks) {
            const line = chunk.trim();
            if (!line.startsWith("data: ")) continue;
            let payload: {
              t?: string;
              done?: boolean;
              sessionId?: string;
              error?: string;
              needsAction?: boolean;
              message?: string;
            };
            try {
              payload = JSON.parse(line.slice(6));
            } catch {
              continue;
            }
            if (payload.sessionId) {
              agentSessionRef.current = payload.sessionId;
              try {
                localStorage.setItem(AGENT_SESSION_STORAGE_KEY, payload.sessionId);
              } catch {
                /* ignore */
              }
            }
            if (payload.needsAction && payload.message) {
              setPushHint(payload.message);
            }
            if (payload.error) {
              assembled = assembled ? `${assembled}\n\n${payload.error}` : payload.error;
              setMessages((prev) => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last?.role === "assistant") {
                  copy[copy.length - 1] = { role: "assistant", content: assembled };
                }
                return copy;
              });
            }
            if (payload.t) {
              assembled += payload.t;
              setMessages((prev) => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last?.role === "assistant") {
                  copy[copy.length - 1] = { role: "assistant", content: assembled };
                }
                return copy;
              });
            }
          }
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        const msg = e instanceof Error ? e.message : "Something went wrong.";
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last?.role === "assistant" && !last.content) {
            copy[copy.length - 1] = {
              role: "assistant",
              content: `Sorry — ${msg}`,
            };
          } else {
            copy.push({ role: "assistant", content: `Sorry — ${msg}` });
          }
          return copy;
        });
      } finally {
        setStreaming(false);
      }
    },
    [chatMode],
  );

  async function onSend() {
    const text = input.trim();
    if (!text || streaming || chatMode === null) return;
    setInput("");
    const userTurn: ChatMessage[] = [...messages, { role: "user", content: text }];
    await sendMessages(userTurn);
  }

  function onNewChat() {
    abortRef.current?.abort();
    setMessages([]);
    setInput("");
    if (chatMode === "managed_agent") {
      agentSessionRef.current = null;
      try {
        localStorage.removeItem(AGENT_SESSION_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setPushHint("Could not copy — try selecting the text.");
      setTimeout(() => setPushHint(null), 4000);
    }
  }

  function openReminder() {
    const base = lastAssistant || input.trim();
    setReminderText(base);
    const d = new Date();
    d.setHours(d.getHours() + 1);
    d.setMinutes(0, 0, 0);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    setReminderWhen(local.toISOString().slice(0, 16));
    setReminderOpen(true);
  }

  async function saveReminder() {
    if (!reminderText.trim() || !reminderWhen) return;
    setReminderSaving(true);
    try {
      const fireAt = new Date(reminderWhen);
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: reminderText.trim(),
          fireAt: fireAt.toISOString(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Could not save");
      }
      setReminderOpen(false);
      setPushHint("Reminder saved.");
      setTimeout(() => setPushHint(null), 4000);
    } catch (e) {
      setPushHint(e instanceof Error ? e.message : "Could not save reminder.");
      setTimeout(() => setPushHint(null), 5000);
    } finally {
      setReminderSaving(false);
    }
  }

  async function enablePush() {
    try {
      if (!("serviceWorker" in navigator)) {
        setPushHint("This browser does not support installed reminders.");
        setTimeout(() => setPushHint(null), 5000);
        return;
      }

      const existingReg = await navigator.serviceWorker.getRegistration();
      if (!existingReg) {
        setPushHint(
          "Install the app first: run a production build (npm run build && npm start), or deploy—then open again.",
        );
        setTimeout(() => setPushHint(null), 8000);
        return;
      }

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setPushHint("Notifications were blocked. Enable them in browser settings.");
        setTimeout(() => setPushHint(null), 5000);
        return;
      }

      const vapidRes = await fetch("/api/push/vapid-public");
      if (!vapidRes.ok) {
        const err = await vapidRes.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Push not configured");
      }
      const { publicKey } = (await vapidRes.json()) as { publicKey: string };

      const reg = existingReg;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Invalid subscription");
      }

      const save = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        }),
      });

      if (!save.ok) {
        const err = await save.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Could not save subscription");
      }

      setPushHint("Notifications enabled for this device.");
      setTimeout(() => setPushHint(null), 4000);
    } catch (e) {
      setPushHint(e instanceof Error ? e.message : "Could not enable notifications.");
      setTimeout(() => setPushHint(null), 5000);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 dark:bg-zinc-950">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Headstart
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {chatMode === null || promptSource === null
              ? "Checking how Claude is connected…"
              : promptSource === "managed_agent"
                ? "Using your Anthropic Managed Agent (IDs from Vercel env)."
                : promptSource === "env"
                  ? "Using ANTHROPIC_SYSTEM_PROMPT from server env."
                  : "Using bundled Professor’s Assistant prompt (agentcontext-style; see SETUP.md)."}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-500">
            Private — only someone with the PIN can open this.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={enablePush}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-200 dark:hover:bg-indigo-900"
          >
            Enable reminders
          </button>
          <button
            type="button"
            onClick={onNewChat}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            New chat
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="rounded-lg px-3 py-2 text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-32 pt-6">
        <section
          className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
          aria-label="iPhone instructions"
        >
          <p className="font-medium">Using an iPhone?</p>
          <p className="mt-1">
            Tap{" "}
            <span className="font-semibold">Share → Add to Home Screen</span>, open the app from
            your home screen, then tap <span className="font-semibold">Enable reminders</span> so
            alerts can arrive when this browser tab is closed.
          </p>
        </section>

        {pushHint ? (
          <p className="mb-4 rounded-lg bg-indigo-100 px-3 py-2 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
            {pushHint}
          </p>
        ) : null}

        <div className="flex flex-col gap-4">
          {messages.length === 0 ? (
            <p className="text-center text-lg text-zinc-600 dark:text-zinc-400">
              Ask for drafts, class prep, or anything you want a head start on.
            </p>
          ) : null}

          {messages.map((m, i) => (
            <div
              key={`msg-${i}`}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-4 py-3 text-lg leading-relaxed shadow-sm ${
                  m.role === "user"
                    ? "bg-indigo-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
                }`}
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
                {m.role === "assistant" && m.content ? (
                  <button
                    type="button"
                    className="mt-3 text-sm font-medium text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                    onClick={() => copyText(m.content)}
                  >
                    Copy
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 border-t border-zinc-200 bg-white/95 px-4 py-4 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={streaming}
                className="rounded-full border border-zinc-300 bg-zinc-50 px-3 py-1.5 text-sm text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                onClick={() => setInput((prev) => (prev ? `${prev} ${p.text}` : p.text))}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              disabled={streaming || (!lastAssistant && !input.trim())}
              className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-900 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-100 dark:hover:bg-indigo-900"
              onClick={openReminder}
            >
              Turn into reminder
            </button>
          </div>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="msg">
              Message
            </label>
            <textarea
              id="msg"
              rows={2}
              placeholder="Type what you need…"
              className="min-h-[4.5rem] flex-1 resize-none rounded-xl border border-zinc-300 bg-white px-4 py-3 text-lg text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-50"
              value={input}
              disabled={streaming}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSend();
                }
              }}
            />
            <button
              type="button"
              onClick={onSend}
              disabled={streaming || chatMode === null || !input.trim()}
              className="shrink-0 self-end rounded-xl bg-indigo-600 px-5 py-3 text-lg font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {streaming ? "…" : chatMode === null ? "…" : "Send"}
            </button>
          </div>
        </div>
      </div>

      {reminderOpen ? (
        <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-zinc-900">
            <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
              Save reminder
            </h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              We will notify this device when it is time (after you enable reminders).
            </p>
            <label className="mt-4 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Reminder text
              <textarea
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-base dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-50"
                rows={4}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
              />
            </label>
            <label className="mt-3 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              When (your timezone)
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-base dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-50"
                value={reminderWhen}
                onChange={(e) => setReminderWhen(e.target.value)}
              />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg px-4 py-2 text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                onClick={() => setReminderOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reminderSaving || !reminderText.trim()}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                onClick={saveReminder}
              >
                {reminderSaving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
