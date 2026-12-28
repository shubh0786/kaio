import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Maximize2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { AskLanguage, MenuItem } from '../lib/menuAssistant';
import {
  ASK_LANGUAGES,
  getAskStrings,
  saveAskLanguage,
} from '../lib/askKaioI18n';
import { logUnanswered } from '../lib/askKaioLog';
import { useSheetA11y } from './useSheetA11y';
import {
  QUICK_FILTERS,
  allergenLabels,
  answerChatQuestion,
  approvedOnly,
  dietaryLabels,
  priceLabel,
  recognitionCtor,
  safeLoadMenu,
  type RecognitionLike,
} from '../lib/askChat';

/**
 * Ask Kaio floating chat — a revolving chat button that sits above the
 * bottom nav on manager and staff pages and opens a chat sheet over the
 * current screen, so staff can answer a customer's allergen/dietary
 * question without leaving what they were doing.
 *
 * Same rules as the full Ask page: approved menu items only, persistent
 * severe-allergy warning, multi-language, unanswered questions logged
 * for the owner. The full page (QR, unanswered panel, browsing) stays
 * at Records -> Ask Kaio; the expand button jumps there.
 */

interface ChatMessage {
  id: number;
  role: 'user' | 'kaio';
  text: string;
  matches?: MenuItem[];
  warning?: string;
}

let nextId = 1;

const SHOW_SIMPLIFIED_HIDDEN = false;
function MatchRow({ item, language }: { item: MenuItem; language: AskLanguage }) {
  const s = getAskStrings(language);
  const allergens = allergenLabels(item.allergens, language);
  const mayContain = allergenLabels(item.mayContain, language);
  const price = priceLabel(item);
  return (
    <div
      className="rounded-xl px-3 py-2"
      style={{ background: 'var(--kaio-surface-muted, var(--bg-content))' }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span
          className="min-w-0 text-sm font-bold leading-snug [overflow-wrap:anywhere]"
          style={{ color: 'var(--kaio-text, var(--text))' }}
        >
          {item.name}
        </span>
        {price && (
          <span className="shrink-0 text-sm font-bold" style={{ color: 'var(--kaio-primary-text)' }}>
            {price}
          </span>
        )}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {dietaryLabels(item, language).map((t) => (
          <span
            key={`d-${t}`}
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: 'var(--kaio-primary-soft)', color: 'var(--kaio-primary-text)' }}
          >
            {t}
          </span>
        ))}
        {allergens.map((a) => (
          <span
            key={`a-${a}`}
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' }}
          >
            {`${s.contains} ${a}`}
          </span>
        ))}
        {mayContain.map((a) => (
          <span
            key={`m-${a}`}
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
          >
            {`${s.mayContain} ${a}`}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function AskKaioChat({
  staffMode,
  hidden,
  onOpenFullPage,
}: {
  staffMode: boolean;
  /** Hide on the full Ask page, customer view and guided checks. */
  hidden: boolean;
  onOpenFullPage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [language, setLanguage] = useState<AskLanguage>('en');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const voiceSupported = useMemo(() => recognitionCtor() !== null, []);

  const s = getAskStrings(language);
  const approvedCount = useMemo(() => approvedOnly(items).length, [items]);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(() => {
    if (open) scrollToBottom();
  }, [open, messages, typing, scrollToBottom]);

  // Dialog behaviour: Escape, focus trap, return focus to the FAB
  // (which unmounts while the panel is open, hence returnFocusRef).
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const sheetProps = useSheetA11y<HTMLElement>(open, () => setOpen(false), {
    returnFocusRef: fabRef,
  });

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      try {
        recognitionRef.current?.stop();
      } catch {
        /* already stopped */
      }
    },
    [],
  );

  const openChat = () => {
    // Fresh approved menu every open — owner edits apply immediately.
    const menu = safeLoadMenu();
    setItems(menu);
    setLanguage('en');
    setOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 320);
  };

  const send = (rawQuestion: string, filterIds: string[], userLabel?: string) => {
    const q = rawQuestion.trim();
    if (!q && filterIds.length === 0) return;
    const label =
      userLabel ??
      (q ||
        QUICK_FILTERS.filter((f) => filterIds.includes(f.id))
          .map((f) => s.filters[f.id] ?? f.id)
          .join(' + '));
    setMessages((prev) => [...prev, { id: nextId++, role: 'user', text: label }]);
    setInput('');
    setTyping(true);
    const result = answerChatQuestion(items, q, filterIds, language);
    if (result?.logUnanswered) {
      try {
        logUnanswered(q);
      } catch {
        /* logging must never break the chat */
      }
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setTyping(false);
      if (!result) return;
      setMessages((prev) => [
        ...prev,
        {
          id: nextId++,
          role: 'kaio',
          text: result.answer,
          matches: result.matches.slice(0, 6),
          warning: result.warning,
        },
      ]);
    }, 380);
  };

  const toggleChip = (id: string) => {
    const next = activeIds.includes(id)
      ? activeIds.filter((x) => x !== id)
      : [...activeIds, id];
    setActiveIds(next);
    if (next.length > 0) send('', next);
  };

  const changeLanguage = (next: AskLanguage) => {
    setLanguage(next);
    saveAskLanguage(next);
  };

  const startListening = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setVoiceError('Voice needs Chrome/Android — type instead.');
      return;
    }
    setVoiceError('');
    const rec = new Ctor();
    rec.lang = ASK_LANGUAGES.find((l) => l.id === language)?.voiceLang ?? 'en-NZ';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalTranscript = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const text = e.results[i][0]?.transcript ?? '';
        if (e.results[i].isFinal) finalTranscript += text;
        else interim += text;
      }
      setInput((finalTranscript + interim).trim());
    };
    rec.onerror = (e) => {
      setListening(false);
      setVoiceError(
        e.error === 'not-allowed'
          ? 'Microphone blocked — allow mic access, or type instead.'
          : "Didn't catch that — try again.",
      );
    };
    rec.onend = () => {
      setListening(false);
      const spoken = finalTranscript.trim();
      if (spoken) send(spoken, activeIds);
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setVoiceError('Voice could not start — type instead.');
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      /* already stopped */
    }
    setListening(false);
  };

  if (hidden && !open) return null;

  return (
    <>
      {/* Revolving chat button — floats above the bottom nav */}
      {!open && (
        <button
          ref={fabRef}
          type="button"
          onClick={openChat}
          aria-label="Ask Kaio — menu chat"
          className={`ask-chat-fab no-print ${staffMode ? 'ask-chat-fab--staff' : ''}`}
        >
          <span className="ask-chat-fab-icon" aria-hidden>
            <Sparkles size={20} />
          </span>
          <span>Ask Kaio</span>
        </button>
      )}

      {open && (
        <>
          <div
            className="ask-chat-backdrop no-print"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <section
            {...sheetProps}
            aria-label="Ask Kaio menu chat"
            className={`ask-chat-panel no-print ${staffMode ? 'ask-chat-panel--staff' : ''}`}
          >
            {/* Header */}
            <header className="ask-chat-header">
              <div className="flex min-w-0 items-center gap-2">
                <span className="ask-chat-avatar" aria-hidden>
                  <Sparkles size={18} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-bold leading-tight text-white">
                    Ask Kaio
                  </p>
                  <p className="truncate text-[11px] leading-tight text-white/85">
                    {approvedCount > 0
                      ? `${approvedCount} approved menu item${approvedCount === 1 ? '' : 's'}`
                      : s.noApprovedStaff}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullPage();
                  }}
                  aria-label="Open full Ask Kaio page"
                  className="grid h-11 w-11 place-items-center rounded-full text-white/90"
                >
                  <Maximize2 size={18} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Ask Kaio chat"
                  className="grid h-11 w-11 place-items-center rounded-full text-white/90"
                >
                  <X size={20} aria-hidden />
                </button>
              </div>
            </header>

            {/* Language toggle hidden */}{SHOW_SIMPLIFIED_HIDDEN && (
            <div
              className="flex items-center gap-1.5 px-3 pt-2.5"
              role="group"
              aria-label="Language / Reo / Idioma / भाषा"
            >
              {ASK_LANGUAGES.map((option) => {
                const active = language === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    aria-label={option.label}
                    onClick={() => changeLanguage(option.id)}
                    className="inline-flex items-center rounded-full border px-3 text-xs font-semibold"
                    style={{
                      minHeight: 36,
                      background: active ? 'var(--kaio-primary)' : 'var(--kaio-surface, var(--bg-card))',
                      color: active ? '#ffffff' : 'var(--kaio-text, var(--text))',
                      borderColor: active ? 'var(--kaio-primary)' : 'var(--kaio-border, var(--border))',
                    }}
                  >
                    {option.short}
                  </button>
                );
              })}
            </div>

            )}
      {/* Persistent severe-allergy warning */}
            <div
              role="alert"
              className="mx-3 mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2"
              style={{
                background: 'var(--kaio-warning-bg)',
                color: 'var(--kaio-warning-text)',
                borderColor: 'var(--kaio-warning-text)',
              }}
            >
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
              <p className="text-xs font-bold leading-snug">{s.warningShort}</p>
            </div>

            {/* Conversation */}
            <div ref={scrollRef} className="ask-chat-scroll" aria-live="polite">
              <div className="ask-chat-bubble ask-chat-bubble--kaio">
                <p className="text-sm leading-relaxed">
                  {s.greeting} {s.subtitleStaff}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {s.examples.slice(0, 3).map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => send(example, activeIds)}
                      className="rounded-full px-3 text-xs font-semibold"
                      style={{
                        minHeight: 36,
                        background: 'var(--kaio-surface-muted, var(--bg-content))',
                        color: 'var(--kaio-primary-text)',
                      }}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>

              {messages.map((m) =>
                m.role === 'user' ? (
                  <div key={m.id} className="ask-chat-bubble ask-chat-bubble--user">
                    <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{m.text}</p>
                  </div>
                ) : (
                  <div key={m.id} className="ask-chat-bubble ask-chat-bubble--kaio">
                    <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{m.text}</p>
                    {m.matches && m.matches.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {m.matches.map((item) => (
                          <MatchRow key={item.id} item={item} language={language} />
                        ))}
                      </div>
                    )}
                    {m.warning && (
                      <p
                        className="mt-2 text-[11px] leading-relaxed"
                        style={{ color: 'var(--kaio-text-muted, var(--text-muted))' }}
                      >
                        {m.warning}
                      </p>
                    )}
                  </div>
                ),
              )}

              {typing && (
                <div className="ask-chat-bubble ask-chat-bubble--kaio ask-chat-typing" aria-label="Kaio is typing">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>

            {/* Filter chips */}
            <div
              className="ask-chat-chips"
              role="group"
              aria-label="Quick filters"
            >
              {QUICK_FILTERS.map((f) => {
                const active = activeIds.includes(f.id);
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleChip(f.id)}
                    className="shrink-0 rounded-full border px-3.5 text-[13px] font-semibold"
                    style={{
                      minHeight: 40,
                      background: active ? 'var(--kaio-primary)' : 'var(--kaio-surface, var(--bg-card))',
                      color: active ? '#ffffff' : 'var(--kaio-text, var(--text))',
                      borderColor: active ? 'var(--kaio-primary)' : 'var(--kaio-border, var(--border))',
                    }}
                  >
                    {s.filters[f.id] ?? f.id}
                  </button>
                );
              })}
            </div>

            {listening && (
              <p className="px-3 pt-1 text-xs font-semibold" style={{ color: 'var(--kaio-red)' }} aria-live="polite">
                {s.listening}
              </p>
            )}
            {voiceError && (
              <p className="px-3 pt-1 text-xs" role="alert" style={{ color: 'var(--kaio-red)' }}>
                {voiceError}
              </p>
            )}

            {/* Input */}
            <form
              className="ask-chat-inputrow"
              onSubmit={(e) => {
                e.preventDefault();
                send(input, activeIds);
              }}
            >
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={s.placeholder}
                aria-label="Ask a question about the menu"
                className="kinput min-w-0 flex-1"
                style={{ minHeight: 48, fontSize: 16, borderRadius: 999 }}
              />
              <button
                type="button"
                onClick={listening ? stopListening : startListening}
                aria-label={listening ? 'Stop listening' : 'Ask by voice'}
                aria-pressed={listening}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full border"
                style={{
                  background: listening ? 'var(--kaio-red)' : 'var(--kaio-primary-soft)',
                  color: listening ? '#ffffff' : 'var(--kaio-primary-text)',
                  borderColor: 'var(--kaio-border, var(--border))',
                  opacity: voiceSupported ? 1 : 0.55,
                }}
              >
                {listening ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
              </button>
              <button
                type="submit"
                disabled={!input.trim() && activeIds.length === 0}
                aria-label={s.ask}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-white disabled:opacity-40"
                style={{ background: 'var(--mock-grad, var(--kaio-primary))' }}
              >
                <Send size={20} aria-hidden />
              </button>
            </form>
          </section>
        </>
      )}
    </>
  );
}
