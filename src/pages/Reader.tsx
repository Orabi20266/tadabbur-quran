import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CircleAlert,
  ChevronLeft,
  Eye,
  EyeOff,
  Keyboard,
  ListChecks,
  Maximize2,
  Mic,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  Settings2,
  SkipForward,
  Sparkles,
  Square,
  Crosshair,
} from 'lucide-react';
import {
  endSession,
  getState,
  highlightLevel,
  recordEvent,
  removeMistake,
  restoreMistake,
  setLastRead,
  todayKey,
  uid,
  updateSettings,
  useApp,
} from '../lib/store';
import {
  arabicNumber,
  getSurah,
  normalizeArabic,
  surahs,
  wordsOf,
} from '../lib/quran';
import {
  QURAN_NORMS,
  QURAN_WORDS,
  TOTAL_MUSHAF_PAGES,
  ayahsOfPage,
  clampPage,
  firstAyahOfPage,
  pageAyahLabel,
  pageOf,
  pageWordOffset,
  segmentsOfPage,
  wordsOfPage,
} from '../lib/mushaf';
import { findJump, normalizeToken } from '../lib/align';
import type {
  DetectorWord,
  EventType,
  Session,
  SpeechEngine,
  WordStatus,
} from '../lib/types';
import { isPreamblePhrase, TranscriptTracker } from '../lib/tracker';
import type { TrackerMeta } from '../lib/tracker';
import { playMistakeSound, primeMistakeSound } from '../lib/sound';
import { muqattaahAt, spokenHint } from '../lib/muqattaat';
import { usePlatformSpeech } from '../lib/usePlatformSpeech';
import { readerColorVars } from '../lib/readerPrefs';
import { usePageFit } from '../lib/usePageFit';
import { ErrorColorControls } from '../components/ErrorColorControls';
import { Sheet } from '../components/Sheet';
import { WordSpan } from '../components/WordSpan';
import { WordHistoryPanel } from '../components/WordHistoryPanel';
import { MistakesList } from '../components/MistakesList';

/** A jump anchor is this many heard words (2 or 3), never a single word. */
const JUMP_WINDOW = 3;

interface Summary {
  words: number;
  ayahs: number;
  errors: number;
  minutes: number;
  sessionId: string;
}

export function Reader() {
  const { surah: surahParam } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const surah = Math.min(114, Math.max(1, Number(surahParam) || 1));
  const ayahParam = Math.min(
    getSurah(surah).total_verses,
    Math.max(1, Number(searchParams.get('ayah')) || 1),
  );
  // Every screen shows one complete standard mushaf page (1..604). Old links
  // carrying `?ayah=` simply resolve to the page containing that ayah.
  const page = searchParams.has('page')
    ? clampPage(Number(searchParams.get('page')))
    : pageOf(surah, ayahParam);

  const settings = useApp((s) => s.settings);
  const wordStats = useApp((s) => s.wordStats);
  const allMistakes = useApp((s) => s.mistakes);

  const [phase, setPhase] = useState<'read' | 'live'>('read');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lastSessionId, setLastSessionId] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [paused, setPaused] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, WordStatus>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [startIndex, setStartIndex] = useState(0);
  const [startWordKey, setStartWordKey] = useState<string | null>(null);
  const [mistakesOpen, setMistakesOpen] = useState(false);
  const [historyWord, setHistoryWord] = useState<string | null>(null);
  /** A hidden word chosen as a new tracking anchor; never shows its text. */
  const [seekWord, setSeekWord] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [engine, setEngine] = useState<SpeechEngine>(settings.speechEngine);
  const [startOpen, setStartOpen] = useState(false);
  const [startAyah, setStartAyah] = useState(`${firstAyahOfPage(page).surah}:${firstAyahOfPage(page).ayah}`);

  const segments = useMemo(() => segmentsOfPage(page), [page]);
  const pageAyahs = useMemo(() => ayahsOfPage(page), [page]);
  const pageWords = useMemo(() => wordsOfPage(page), [page]);
  const pageOffset = useMemo(() => pageWordOffset(page), [page]);
  const wordIndexByKey = useMemo(
    () => new Map(pageWords.map((w, i) => [w.key, i])),
    [pageWords],
  );
  const startWord = useMemo(
    () => (startWordKey ? pageWords.find((w) => w.key === startWordKey) : undefined),
    [pageWords, startWordKey],
  );
  const fitKey = `${page}|${phase}|${hidden}|${settings.hideAyahMarkers}|${startIndex}`;
  const { wrapRef, contentRef, fontSize: displayFontSize } = usePageFit(
    settings.autoFitPage,
    settings.fontSize,
    fitKey,
  );

  const swipeRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const onSwipeStart = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    // Don't hijack taps on interactive controls/words or while picking text.
    if (target?.closest('button, a, input, select, textarea, label, .word, .reader-tools')) return;
    swipeRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onSwipeEnd = (e: React.PointerEvent<HTMLElement>) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.id !== e.pointerId) return;
    if (phase === 'live') return; // avoid accidental page jumps during recitation
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    // Swipe left = next page, swipe right = previous page.
    if (dx < 0) goPage(page + 1);
    else goPage(page - 1);
  };
  const onSwipeCancel = () => {
    swipeRef.current = null;
  };
  const readerStyle: CSSProperties = readerColorVars(settings);

  const zoom = (delta: number) => {
    const base = settings.autoFitPage ? displayFontSize : settings.fontSize;
    updateSettings({
      autoFitPage: false,
      fontSize: Math.min(52, Math.max(14, base + delta)),
    });
  };

  // The sheet may only flag words the reader has already passed; a word still
  // waiting at the cursor has not been recited yet.
  const historyPosition = historyWord ? wordIndexByKey.get(historyWord) ?? -1 : -1;

  const pageWordsRef = useRef(pageWords);
  pageWordsRef.current = pageWords;
  const pageOffsetRef = useRef(pageOffset);
  pageOffsetRef.current = pageOffset;
  const viewRef = useRef({ page, hidden });
  viewRef.current = { page, hidden };
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;

  const trackerRef = useRef<TranscriptTracker | null>(null);
  const pausedRef = useRef(false);
  /** Words heard while the tracker is between pages, so recitation never drops. */
  const pendingTokensRef = useRef<string[]>([]);
  /** Last heard words, held to recognise a restart from another position. */
  const jumpBufferRef = useRef<{ raw: string; normalized: string }[]>([]);
  /** Auto-jump to where the reader begins is allowed only before tracking starts. */
  const jumpLockedRef = useRef(false);
  /** Word to land on when a jump replaces the current page's tracker. */
  const pendingSeekRef = useRef<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const goPage = useCallback(
    (next: number) => {
      const target = clampPage(next);
      const params = new URLSearchParams(searchParamsRef.current.toString());
      params.set('page', String(target));
      params.delete('ayah');
      params.delete('session');
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  /**
   * Look for the last two or three heard words anywhere in the Quran. Re-reading
   * an already-recited part or beginning from another word simply relocates the
   * cursor; nothing there is counted as a mistake.
   */
  const findJumpTarget = useCallback((buffer: { raw: string; normalized: string }[]) => {
    const tracker = trackerRef.current;
    if (!tracker) return null;
    const cursor = pageOffsetRef.current + tracker.getCursor();
    return findJump(
      buffer.map((entry) => entry.normalized),
      QURAN_NORMS,
      cursor,
    );
  }, []);

  const handleTokens = useCallback(
    (tokens: string[]) => {
      if (pausedRef.current || !sessionIdRef.current) return;
      for (let index = 0; index < tokens.length; index += 1) {
        const raw = tokens[index];
        const normalized = normalizeToken(raw);
        if (!normalized) continue;
        const buffer = jumpBufferRef.current;
        buffer.push({ raw, normalized });
        if (buffer.length > JUMP_WINDOW) buffer.shift();

        // Jump to the reader's starting position only before tracking begins.
        // Once reading is underway, keep the cursor stable so recitation continues.
        const canJump =
          !jumpLockedRef.current &&
          wordsRef.current === 0 &&
          Object.keys(statusesRef.current).length === 0;
        if (canJump && !isPreamblePhrase(buffer.map((entry) => entry.normalized))) {
          const jump = findJumpTarget(buffer);
          if (jump) {
            const used = buffer.slice(-jump.used);
            const target = QURAN_WORDS[jump.start];
            const currentPage = viewRef.current.page;
            if (target && target.page === currentPage) {
              const tracker = trackerRef.current;
              if (tracker?.seekTo(target.key)) {
                jumpLockedRef.current = true;
                // Re-feed the anchor words at their new place: they were really
                // recited, so they are revealed and counted, never blamed.
                tracker.feed(used.map((entry) => entry.raw));
                jumpBufferRef.current = [];
                showToast('انتقلنا إلى موضع تلاوتك — تابع');
                continue;
              }
            } else if (target) {
              // Another page: rebuild the tracker there and resume speaking.
              jumpLockedRef.current = true;
              jumpBufferRef.current = [];
              pageAdvanceRef.current = true;
              pendingSeekRef.current = target.key;
              pendingTokensRef.current = [
                ...used.map((entry) => entry.raw),
                ...tokens.slice(index + 1),
              ];
              sessionStartKeyRef.current = target.key;
              setStartIndex(0);
              setCursor(0);
              goPage(target.page);
              showToast(
                `انتقلنا إلى الصفحة ${arabicNumber(target.page)} — تابع التلاوة`,
              );
              return;
            }
          }
        } else if (!canJump) {
          // No more position jumps after reading has started.
          jumpLockedRef.current = true;
        }

        const tracker = trackerRef.current;
        if (!tracker || tracker.isDone()) pendingTokensRef.current.push(raw);
        else tracker.feed([raw]);
      }
    },
    [findJumpTarget, goPage, showToast],
  );

  const {
    status: speechStatus,
    supported: speechSupported,
    biasing: speechBiasing,
    start: startSpeech,
    stop: stopSpeech,
  } = usePlatformSpeech(handleTokens, 'ar-SA', {
    // The reader's position decides which words steer the engine; nothing here
    // can reveal or advance a word on its own.
    phrases: () => trackerRef.current?.biasPhrases(8) ?? [],
  });

  const engineRef = useRef<SpeechEngine>(settings.speechEngine);
  const sessionIdRef = useRef<string | null>(null);
  /** First word of the tracked range, kept across page advances. */
  const sessionStartKeyRef = useRef(pageWords[0]?.key ?? '1:1:0');
  /**
   * Set while the tracker is being rebuilt for the next page, so the effect
   * cleanup does not stop the microphone the reader is still speaking into.
   */
  const pageAdvanceRef = useRef(false);
  const startedAtRef = useRef(0);
  const errorsRef = useRef(0);
  const wordsRef = useRef(0);
  const ayahsRef = useRef(0);
  const statusesRef = useRef<Record<string, WordStatus>>({});
  const revealedRef = useRef<Record<string, boolean>>({});
  const ayahCountRef = useRef<Record<string, number>>({});
  const doneSetRef = useRef<Set<string>>(new Set());
  const autoStarted = useRef(false);
  const eventRef = useRef<
    (w: DetectorWord, t: EventType, meta?: TrackerMeta) => void
  >(() => {});
  const doneRef = useRef<() => void>(() => {});
  const finishRef = useRef<() => void>(() => {});

  const firstAyah = firstAyahOfPage(page);
  useEffect(() => {
    if (phase === 'read') {
      const key = startWordKey ? pageWords.find((w) => w.key === startWordKey) : null;
      setLastRead(key?.surah ?? firstAyah.surah, key?.ayah ?? firstAyah.ayah);
    }
  }, [phase, startWordKey, pageWords, firstAyah.surah, firstAyah.ayah]);

  const startSession = useCallback(
    (requested?: SpeechEngine, requestedStart?: string) => {
      if (sessionIdRef.current) return;
      const startKey =
        requestedStart ??
        startWordKey ??
        pageWordsRef.current[0]?.key ??
        '1:1:0';
      const chosen = requested ?? settings.speechEngine;
      // First live session: the reader chooses where to begin and how to be
      // tracked. Speech recognition may process audio in the cloud.
      if (!requested && !settings.speechConsent) {
        setStartAyah(`${firstAyah.surah}:${firstAyah.ayah}`);
        setStartOpen(true);
        return;
      }
      if (requested) {
        updateSettings({ speechEngine: requested, speechConsent: true });
      }
      // Unlock audio while we are still inside the user's gesture.
      primeMistakeSound();
      engineRef.current = chosen;
      setEngine(chosen);
      setStartOpen(false);
      stopSpeech();

      // Everything before the chosen word is outside the tracked range, so it
      // can never be marked as a skipped word or a mistake.
      const index = Math.max(
        0,
        pageWordsRef.current.findIndex((w) => w.key === startKey),
      );
      sessionStartKeyRef.current = pageWordsRef.current[index]?.key ?? startKey;
      setStartIndex(index);
      setCursor(index);

      const id = uid();
      sessionIdRef.current = id;
      setSessionId(id);
      startedAtRef.current = Date.now();
      errorsRef.current = 0;
      wordsRef.current = 0;
      ayahsRef.current = 0;
      revealedRef.current = {};
      ayahCountRef.current = {};
      doneSetRef.current = new Set();
      pendingTokensRef.current = [];
      setErrors(0);
      statusesRef.current = {};
      setStatuses({});
      setRevealed({});
      setSummary(null);
      jumpBufferRef.current = [];
      jumpLockedRef.current = false;
      pendingSeekRef.current = null;
      pausedRef.current = false;
      setPaused(false);
      setHidden(true);
      setLastSessionId(null);
      setPhase('live');
    },
    [firstAyah.ayah, firstAyah.surah, settings.speechConsent, settings.speechEngine, startWordKey, stopSpeech],
  );

  const finishSession = useCallback(() => {
    const id = sessionIdRef.current;
    if (!id) return;
    trackerRef.current = null;
    pendingTokensRef.current = [];
    stopSpeech();
    pausedRef.current = false;
    const endedAt = Date.now();
    const words = pageWordsRef.current;
    const startWord = words.find((w) => w.key === sessionStartKeyRef.current);
    const lastWord = words[words.length - 1];
    const sameSurah = startWord && lastWord && startWord.surah === lastWord.surah;
    const session: Session = {
      id,
      surah: lastWord?.surah ?? startWord?.surah ?? firstAyah.surah,
      fromAyah: sameSurah ? startWord.ayah : 1,
      toAyah: lastWord?.ayah ?? firstAyah.ayah,
      startedAt: startedAtRef.current,
      endedAt,
      hidden,
      wordsRevealed: wordsRef.current,
      ayahsRevealed: ayahsRef.current,
      mistakes: errorsRef.current,
    };
    endSession(session);
    setLastSessionId(id);
    setSummary({
      words: wordsRef.current,
      ayahs: ayahsRef.current,
      errors: errorsRef.current,
      minutes: Math.max(1, Math.round((endedAt - startedAtRef.current) / 60000)),
      sessionId: id,
    });
    sessionIdRef.current = null;
    setSessionId(null);
    setPhase('read');
    setPaused(false);
    setCursor(0);
    setStartWordKey(null);
    jumpBufferRef.current = [];
    jumpLockedRef.current = false;
    pendingSeekRef.current = null;
  }, [firstAyah.ayah, firstAyah.surah, hidden, stopSpeech]);

  finishRef.current = finishSession;

  const lastWordRef = useRef<DetectorWord | null>(null);

  const onDetectorEvent = useCallback(
    (word: DetectorWord, type: EventType, meta?: TrackerMeta) => {
      const text = wordsOf(word.surah, word.ayah)[word.index] ?? '';
      const prior = statusesRef.current[word.key] ?? 'neutral';
      // Tapping «حركة» twice must not count the same word twice.
      if (type === 'tashkeel' && prior === 'tashkeel') return;
      statusesRef.current = { ...statusesRef.current, [word.key]: type };
      setStatuses(statusesRef.current);

      // A mismatch never halts recitation: colour the word and play one tone.
      if (type === 'wrong' || type === 'tashkeel') playMistakeSound();

      // A word recited with a wrong vowel still counts as recited: it moves the
      // session forward, it just also records a mistake.
      const countedType = type === 'correct' || type === 'tashkeel';
      const firstCounted = countedType && !revealedRef.current[word.key];

      if (countedType) {
        revealedRef.current[word.key] = true;
        if (firstCounted) {
          wordsRef.current += 1;
          const ayahKey = `${word.surah}:${word.ayah}`;
          const seen = (ayahCountRef.current[ayahKey] ?? 0) + 1;
          ayahCountRef.current[ayahKey] = seen;
          if (
            seen === wordsOf(word.surah, word.ayah).length &&
            !doneSetRef.current.has(ayahKey)
          ) {
            doneSetRef.current.add(ayahKey);
            ayahsRef.current = doneSetRef.current.size;
            showToast(`أتممت الآية ${arabicNumber(word.ayah)}`);
          }
        }
        setRevealed((prev) => (prev[word.key] ? prev : { ...prev, [word.key]: true }));
      }
      // Correcting a wrong word to "harakat only" is not a second mistake.
      if (type !== 'correct' && prior !== 'wrong' && prior !== 'tashkeel') {
        errorsRef.current += 1;
        setErrors(errorsRef.current);
      }

      // Re-reading a word correctly resolves its active session mistake(s).
      const resolved =
        type === 'correct'
          ? getState().mistakes.filter(
              (m) =>
                !m.removed &&
                m.sessionId === sessionIdRef.current &&
                m.wordKey === word.key,
            ).length
          : 0;

      recordEvent({
        sessionId: sessionIdRef.current,
        surah: word.surah,
        ayah: word.ayah,
        wordIndex: word.index,
        wordKey: word.key,
        type,
        correctText: text,
        recitedText: meta?.recitedText,
        confidence: meta?.confidence,
      });

      if (resolved > 0) {
        errorsRef.current = Math.max(0, errorsRef.current - resolved);
        setErrors(errorsRef.current);
      }
    },
    [showToast],
  );

  doneRef.current = () => {
    if (!sessionIdRef.current) return;
    const currentPage = viewRef.current.page;
    // Finishing a full mushaf page continues straight to the next page while
    // the reader is still reciting; the session ends after page 604.
    if (currentPage < TOTAL_MUSHAF_PAGES) {
      const next = currentPage + 1;
      pageAdvanceRef.current = true;
      sessionStartKeyRef.current = pageWordsRef.current[0]?.key ?? sessionStartKeyRef.current;
      setStartIndex(0);
      setCursor(0);
      goPage(next);
      showToast(`انتهت الصفحة — تابع من الصفحة ${arabicNumber(next)}`);
      return;
    }
    finishRef.current();
  };

  // Tracker lifecycle for the live session: one tracker per full mushaf page.
  // The cursor advances only when the recogniser reports a word; time and
  // silence never move it.
  useEffect(() => {
    if (phase !== 'live' || !sessionId) return;
    const words = pageWords;
    const normalized = words.map((w) =>
      normalizeArabic(wordsOf(w.surah, w.ayah)[w.index] ?? ''),
    );
    const diacritized = words.map(
      (w) => wordsOf(w.surah, w.ayah)[w.index] ?? '',
    );
    const tracker = new TranscriptTracker({
      words,
      normalized,
      diacritized,
      detectMistakes: settings.detectMistakes,
      detectTashkeel: settings.detectTashkeel,
      // Mismatches are shown in red/amber with an alert tone; they never halt
      // the session, hold the cursor, or ask the reader to confirm.
      dontProgressUntilFixed: false,
      confirmMistakes: false,
      unknownTolerance: 2,
      onEvent: (w, t, meta) => eventRef.current(w, t, meta),
      onBlocked: () => {},
      onDone: () => doneRef.current(),
      onCursor: (i) => setCursor(i),
    });
    trackerRef.current = tracker;
    // Begin at the word the reader chose (or where a jump landed).
    tracker.seekTo(sessionStartKeyRef.current);
    const seekKey = pendingSeekRef.current;
    if (seekKey) {
      pendingSeekRef.current = null;
      tracker.seekTo(seekKey);
    }
    // A reader who recites through the page boundary already produced the first
    // tokens of this page while the previous tracker was finished; give them to
    // the new tracker now.
    if (pendingTokensRef.current.length) {
      const queued = pendingTokensRef.current;
      pendingTokensRef.current = [];
      tracker.feed(queued);
    }
    if (import.meta.env.DEV) {
      // Test hook for local verification only; stripped from production builds.
      (window as unknown as { __tadabbur?: TranscriptTracker }).__tadabbur =
        tracker;
    }
    if (engineRef.current === 'browser' && !pausedRef.current) startSpeech();
    return () => {
      trackerRef.current = null;
      if (import.meta.env.DEV) {
        delete (window as unknown as { __tadabbur?: TranscriptTracker }).__tadabbur;
      }
      // A page advance replaces the tracker but not the recitation: keep the
      // microphone running so the reader continues without a gap.
      if (!pageAdvanceRef.current) stopSpeech();
      pageAdvanceRef.current = false;
    };
    // Session options are captured when the session starts on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sessionId, page]);

  const wrappedEvent = useCallback(
    (w: DetectorWord, t: EventType, meta?: TrackerMeta) => {
      lastWordRef.current = w;
      onDetectorEvent(w, t, meta);
    },
    [onDetectorEvent],
  );
  eventRef.current = wrappedEvent;

  // Auto-start when arriving from the dashboard CTA.
  useEffect(() => {
    if (searchParams.get('session') === '1' && !autoStarted.current) {
      autoStarted.current = true;
      // The reader still chooses where to begin; the sheet opens on the ayah
      // carried by the link and can be changed before anything is tracked.
      setStartAyah(`${firstAyah.surah}:${firstAyah.ayah}`);
      setStartOpen(true);
    }
  }, [firstAyah.ayah, firstAyah.surah, searchParams]);

  useEffect(
    () => () => {
      trackerRef.current = null;
      stopSpeech();
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      // Leaving mid-session: keep the work instead of dropping it silently.
      const id = sessionIdRef.current;
      if (id && wordsRef.current > 0) {
        const view = viewRef.current;
        const words = pageWordsRef.current;
        const startWord = words.find((w) => w.key === sessionStartKeyRef.current);
        const last = words[words.length - 1];
        const sameSurah = startWord && last && startWord.surah === last.surah;
        sessionIdRef.current = null;
        endSession({
          id,
          surah: last?.surah ?? startWord?.surah ?? firstAyah.surah,
          fromAyah: sameSurah ? startWord.ayah : 1,
          toAyah: last?.ayah ?? firstAyah.ayah,
          startedAt: startedAtRef.current,
          endedAt: Date.now(),
          hidden: view.hidden,
          wordsRevealed: wordsRef.current,
          ayahsRevealed: ayahsRef.current,
          mistakes: errorsRef.current,
        });
      }
    },
    [],
  );

  const togglePause = () => {
    if (phase !== 'live') return;
    if (paused) {
      pausedRef.current = false;
      setPaused(false);
      if (engineRef.current === 'browser') startSpeech();
    } else {
      pausedRef.current = true;
      setPaused(true);
      stopSpeech();
    }
  };

  const peekNext = () => {
    if (phase !== 'live' || !sessionId) return;
    const position = trackerRef.current?.getCursor() ?? 0;
    let target: DetectorWord | undefined = pageWords[position];
    if (!target || revealed[target.key]) {
      target = pageWords.find((w) => !revealed[w.key]);
    }
    if (!target) return;
    peekWord(target);
  };

  const peekWord = (target: DetectorWord) => {
    const text = wordsOf(target.surah, target.ayah)[target.index] ?? '';
    statusesRef.current = { ...statusesRef.current, [target.key]: 'peek' };
    setStatuses(statusesRef.current);
    setRevealed((prev) => ({ ...prev, [target.key]: true }));
    errorsRef.current += 1;
    setErrors(errorsRef.current);
    recordEvent({
      sessionId: sessionIdRef.current,
      surah: target.surah,
      ayah: target.ayah,
      wordIndex: target.index,
      wordKey: target.key,
      type: 'peek',
      correctText: text,
    });
    showToast('نظرة خاطفة — تُحتسب في سجلك');
  };

  const peekAyah = () => {
    if (phase !== 'live') return;
    const current = lastWordRef.current?.ayah ?? firstAyah.ayah;
    const currentSurah = lastWordRef.current?.surah ?? firstAyah.surah;
    wordsOf(currentSurah, current).forEach((_, i) => {
      const key = `${currentSurah}:${current}:${i}`;
      if (revealed[key]) return;
      peekWord({ key, surah: currentSurah, ayah: current, index: i });
    });
  };

  const stepWord = () => {
    if (phase !== 'live' || paused) return;
    trackerRef.current?.step();
  };

  const markTashkeel = () => {
    if (phase !== 'live' || paused) return;
    const word = trackerRef.current?.markTashkeel() ?? null;
    if (!word) {
      showToast(
        cursor === 0
          ? 'لم تُقرأ كلمة بعد — اقرأ ثم سجّل حركة الكلمة'
          : 'الحركة مسجّلة على هذه الكلمة بالفعل',
      );
      return;
    }
    const text = wordsOf(word.surah, word.ayah)[word.index] ?? '';
    showToast(`حركة خاطئة على «${text}» — أعد تلاوتها صحيحة لتصحيحها`);
  };

  const markTashkeelWord = (key: string) => {
    if (phase !== 'live' || paused) return;
    const word = trackerRef.current?.markTashkeelAt(key) ?? null;
    if (!word) return;
    const text = wordsOf(word.surah, word.ayah)[word.index] ?? '';
    showToast(`حركة خاطئة على «${text}» — أعد تلاوتها صحيحة لتصحيحها`);
  };

  const resyncFrom = (key: string) => {
    if (phase !== 'live' || paused) return;
    if (!trackerRef.current?.seekTo(key)) return;
    setHistoryWord(null);
    setSeekWord(null);
    showToast('أعدنا المزامنة — تابع التلاوة من هذه الكلمة');
  };

  const openWord = (key: string, isHidden: boolean) => {
    if (phase !== 'live') {
      setStartWordKey(key);
      showToast('اخترت موضع البداية — اضغط «تلاوة من الذاكرة» للبدء منه');
      return;
    }
    if (isHidden) setSeekWord(key);
    else setHistoryWord(key);
  };

  const retryMic = () => startSpeech();

  const switchToManual = () => {
    engineRef.current = 'manual';
    setEngine('manual');
    updateSettings({ speechEngine: 'manual', speechConsent: true });
    stopSpeech();
  };

  const chooseEngine = (choice: SpeechEngine, startKey?: string) => {
    startSession(choice, startKey ?? startWordKey ?? undefined);
  };

  const openStart = () => {
    setStartAyah(`${firstAyah.surah}:${firstAyah.ayah}`);
    setStartOpen(true);
  };

  const flatWords = pageWords;
  const currentKey = phase === 'live' ? flatWords[cursor]?.key : undefined;
  const currentWord = phase === 'live' ? flatWords[cursor] : undefined;
  const lettersWord = currentWord
    ? muqattaahAt(currentWord.surah, currentWord.ayah, currentWord.index)
    : null;

  const closeHistory = () => setHistoryWord(null);

  const scopeMistakes = useMemo(() => {
    if (mistakesOpen) {
      const scope = sessionId ?? lastSessionId;
      if (scope) return allMistakes.filter((m) => m.sessionId === scope);
      return allMistakes;
    }
    if (summary) return allMistakes.filter((m) => m.sessionId === summary.sessionId);
    return [];
  }, [allMistakes, mistakesOpen, sessionId, lastSessionId, summary]);

  const today = todayKey();
  const todaySessions = useApp((s) => s.sessions).filter(
    (s) => new Date(s.startedAt).toISOString().slice(0, 10) === today,
  );

  const manualMode = engine === 'manual';
  const speechUnavailable =
    speechStatus === 'denied' ||
    speechStatus === 'unsupported' ||
    speechStatus === 'error';
  const micOff = !manualMode && speechUnavailable;

  let statusLabel: string;
  if (paused) statusLabel = 'متوقفة مؤقتاً';
  else if (manualMode) statusLabel = 'تتبّع يدوي';
  else if (speechStatus === 'starting' || speechStatus === 'idle')
    statusLabel = 'جارٍ تشغيل الصوت…';
  else if (speechStatus === 'listening') statusLabel = 'تستمع إلى تلاوتك…';
  else if (speechStatus === 'denied') statusLabel = 'إذن الميكروفون مرفوض';
  else statusLabel = 'التعرّف الصوتي غير متاح';

  const stepDisabled =
    paused ||
    (!manualMode && (speechStatus === 'starting' || speechStatus === 'listening'));

  return (
    <div className="reader-shell" style={readerStyle}>
      <header className="reader-head">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="رجوع">
          <ArrowRight size={20} />
        </button>
        <button className="reader-title" onClick={() => setNavOpen(true)}>
          <strong>{pageAyahLabel(page)}</strong>
          <small className="muted">
            الصفحة {arabicNumber(page)} من {arabicNumber(TOTAL_MUSHAF_PAGES)}
          </small>
        </button>
        <Link className="icon-btn" to="/settings" aria-label="الإعدادات">
          <Settings2 size={20} />
        </Link>
      </header>

      {phase === 'live' ? (
        <div
          className={`session-strip${micOff ? ' is-mic-off' : ''}${
            manualMode ? ' is-manual' : ''
          }`}
        >
          <span
            className={`live-dot${paused || manualMode ? ' is-paused' : ''}${
              micOff ? ' is-off' : ''
            }`}
            aria-hidden
          />
          <span>{statusLabel}</span>
          <span className="spacer" />
          {settings.detectTashkeel ? (
            <button
              className="chip-btn"
              onClick={markTashkeel}
              disabled={paused || cursor === 0}
              aria-label="تسجيل حركة خاطئة على آخر كلمة قرأتها"
              title="سجّل حركة خاطئة على آخر كلمة قرأتها — لا يتوقّف التتبّع"
            >
              <CircleAlert size={14} aria-hidden />
              حركة
            </button>
          ) : null}
          <span className="mono">{arabicNumber(errors)} خطأ</span>
          <button
            className="link-btn"
            onClick={() => setHidden((h) => !h)}
            aria-label={hidden ? 'إظهار الآيات' : 'إخفاء الآيات'}
          >
            {hidden ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        </div>
      ) : (
        <div className="page-nav">
          <button
            className="icon-btn"
            onClick={() => goPage(page - 1)}
            disabled={page <= 1}
            aria-label="الصفحة السابقة"
          >
            <ChevronLeft size={20} style={{ transform: 'scaleX(-1)' }} />
          </button>
          <span className="page-indicator">
            {startWord
              ? `البداية: ${wordsOf(startWord.surah, startWord.ayah)[startWord.index]}`
              : `صفحة ${arabicNumber(page)}`}
          </span>
          <button
            className="icon-btn"
            onClick={() => goPage(page + 1)}
            disabled={page >= TOTAL_MUSHAF_PAGES}
            aria-label="الصفحة التالية"
          >
            <ChevronLeft size={20} />
          </button>
        </div>
      )}

      <div className="reader-tools" aria-label="أدوات العرض">
        <button
          type="button"
          className="tool-btn"
          onClick={() => zoom(-2)}
          aria-label="تصغير الخط"
          title="تصغير الخط"
        >
          <Minus size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => zoom(2)}
          aria-label="تكبير الخط"
          title="تكبير الخط"
        >
          <Plus size={16} aria-hidden />
        </button>
        <button
          type="button"
          className={`tool-btn tool-wide${settings.autoFitPage ? ' is-on' : ''}`}
          onClick={() => updateSettings({ autoFitPage: !settings.autoFitPage })}
          aria-pressed={settings.autoFitPage}
          title="ملاءمة الصفحة كاملة لشاشة الهاتف"
        >
          <Maximize2 size={14} aria-hidden />
          ملاءمة
        </button>
        <button
          type="button"
          className="tool-btn tool-wide"
          onClick={() => setColorsOpen(true)}
          aria-label="ألوان الأخطاء والحركات"
          title="ألوان أخطاء الكلمات والحركات"
        >
          <Palette size={14} aria-hidden />
          الألوان
        </button>
        <span className="tool-size" aria-label="حجم الخط الحالي">
          {arabicNumber(displayFontSize)}
        </span>
      </div>

      {phase === 'live' && lettersWord ? (
        <div className="letters-hint" dir="rtl">
          <Sparkles size={14} aria-hidden />
          <span>
            الحروف المقطّعة — تُقرأ: <strong>{spokenHint(lettersWord)}</strong>
          </span>
        </div>
      ) : null}

      {phase === 'live' && micOff ? (
        <div className="mic-banner" role="alert">
          <span>
            {speechStatus === 'denied'
              ? 'لم نتمكن من الوصول إلى الميكروفون.'
              : 'التعرّف الصوتي غير متاح الآن.'}{' '}
            يمكنك المتابعة يدوياً.
          </span>
          <div className="banner-actions">
            <button className="btn btn-sm btn-secondary" onClick={retryMic}>
              إعادة المحاولة
            </button>
            <button className="btn btn-sm btn-primary" onClick={switchToManual}>
              يدوي
            </button>
          </div>
        </div>
      ) : null}

      <main
        className={`mushaf-wrap${settings.autoFitPage ? ' is-fitted' : ''}`}
        ref={wrapRef}
        onPointerDown={onSwipeStart}
        onPointerUp={onSwipeEnd}
        onPointerCancel={onSwipeCancel}
      >
        <article
          className={`mushaf${hidden && phase === 'live' ? ' is-hidden-mode' : ''}`}
          style={{ fontSize: `${displayFontSize}px` }}
          ref={contentRef}
          aria-label={`صفحة ${page} من المصحف`}
        >
          <header className="mushaf-page-head">
            <h2>{pageAyahLabel(page)}</h2>
            <small>صفحة {arabicNumber(page)}</small>
          </header>

          {segments.map(([s, from, to], segIndex) => {
            const prev = segIndex > 0 ? segments[segIndex - 1][0] : null;
            const newSurah = prev !== s;
            return (
              <Fragment key={`${s}:${from}`}>
                {newSurah && segments.length > 1 ? (
                  <h3 className="mushaf-surah-head">{getSurah(s).name}</h3>
                ) : null}
                {newSurah && s !== 1 && s !== 9 ? (
                  <p className="bismillah">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</p>
                ) : null}
                {Array.from({ length: to - from + 1 }, (_, i) => from + i).map(
                  (a) => (
                    <div className="ayah" id={`ayah-${s}-${a}`} key={`${s}:${a}`}>
                      {wordsOf(s, a).map((w, i) => {
                        const key = `${s}:${a}:${i}`;
                        const index = wordIndexByKey.get(key) ?? -1;
                        const status = statuses[key] ?? 'neutral';
                        const hist = settings.highlightHistory
                          ? highlightLevel(wordStats[key])
                          : 'none';
                        const isHidden =
                          phase === 'live' &&
                          hidden &&
                          index >= startIndex &&
                          !revealed[key] &&
                          status !== 'wrong' &&
                          status !== 'tashkeel';
                        return (
                          <Fragment key={key}>
                            <WordSpan
                              text={w}
                              status={status}
                              hidden={isHidden}
                              history={hist}
                              active={lastWordRef.current?.key === key}
                              current={currentKey === key}
                              interactive
                              seekable={phase === 'live' && !paused}
                              onOpen={() => openWord(key, isHidden)}
                            />{' '}
                          </Fragment>
                        );
                      })}
                      {settings.hideAyahMarkers && phase === 'live' ? null : (
                        <span className="ayah-marker" aria-label={`الآية ${a}`}>
                          {arabicNumber(a)}
                        </span>
                      )}
                    </div>
                  ),
                )}
              </Fragment>
            );
          })}
        </article>
      </main>

      <footer className={`reader-bar${phase === 'live' ? ' is-live' : ''}`}>
        {phase === 'read' ? (
          <>
            <button
              className="icon-btn"
              onClick={() => {
                setLastSessionId(null);
                setMistakesOpen(true);
              }}
              aria-label="سجل الأخطاء"
            >
              <ListChecks size={21} />
            </button>
            <button className="mic-btn" onClick={openStart}>
              <Mic size={26} aria-hidden />
              <span>تلاوة من الذاكرة</span>
            </button>
            <button
              className={`icon-btn${hidden ? ' is-on' : ''}`}
              onClick={() => setHidden((h) => !h)}
              aria-label={hidden ? 'إظهار الآيات' : 'إخفاء الآيات'}
            >
              {hidden ? <Eye size={21} /> : <EyeOff size={21} />}
            </button>
          </>
        ) : (
          <>
            <button
              className="icon-btn"
              onClick={() => setMistakesOpen(true)}
              aria-label={`الأخطاء ${errors}`}
            >
              <span className="counter">{arabicNumber(errors)}</span>
            </button>
            <button
              className="icon-btn"
              onClick={stepWord}
              disabled={stepDisabled}
              aria-label="الكلمة التالية يدوياً"
              title="الكلمة التالية يدوياً"
            >
              <SkipForward size={21} />
            </button>
            <button className="icon-btn" onClick={peekNext} aria-label="اكشف الكلمة التالية">
              <ChevronLeft size={22} />
            </button>
            <button className="icon-btn" onClick={peekAyah} aria-label="اكشف بقية الآية">
              <span className="peek-all">آية</span>
            </button>
            <button
              className="mic-btn is-live"
              onClick={togglePause}
              aria-label={paused ? 'متابعة' : 'إيقاف مؤقت'}
            >
              {paused ? <Play size={26} /> : <Pause size={26} />}
              <span>{paused ? 'متابعة' : 'إيقاف'}</span>
            </button>
            <button className="icon-btn danger" onClick={() => finishRef.current()} aria-label="إنهاء الجلسة">
              <Square size={19} />
            </button>
          </>
        )}
      </footer>

      {toast ? (
        <div className="toast" role="status">
          <Sparkles size={16} /> {toast}
        </div>
      ) : null}

      <Sheet
        open={startOpen}
        title="بدء جلسة حفظ"
        onClose={() => setStartOpen(false)}
      >
        <div className="consent">
          <div className="start-ayah">
            <span className="range-copy">
              <strong>ابدأ من الآية</strong>
              <small className="muted">أو اضغط أي كلمة في الصفحة لتبدأ منها</small>
            </span>
            <select
              value={startAyah}
              onChange={(e) => setStartAyah(e.target.value)}
              aria-label="آية بداية الجلسة"
            >
              {pageAyahs.map(({ surah: s, ayah: a }) => (
                <option key={`${s}:${a}`} value={`${s}:${a}`}>
                  {getSurah(s).name} · {arabicNumber(a)}
                </option>
              ))}
            </select>
          </div>
          {startWordKey ? (
            <p className="muted small">
              موضع البداية المختار: «
              {(() => {
                const w = pageWords.find((pw) => pw.key === startWordKey);
                return w ? wordsOf(w.surah, w.ayah)[w.index] : '';
              })()}
              »
            </p>
          ) : null}
          <p className="muted small">
            تتبع الصفحة كاملة، ويبدأ من الموضع الذي تختاره. إن بدأت من كلمة أخرى
            أو عدت لتعيد قراءة جزء مقروء، ينتقل التتبّع إليه بلا خطأ.
          </p>
          {!settings.speechConsent ? (
            <p>
              التتبّع الصوتي يستخدم محرّك التعرّف في متصفحك. قد يعالج المتصفح الصوت
              في خدمة سحابية تابعة لمزوّده؛{' '}
              <strong>تدبّر لا يسجّل صوتك ولا يخزّنه</strong>، ولا يحفظ إلا الكلمات
              التي تعرّف عليها.
            </p>
          ) : null}
          <p className="muted small">
            عند الاختلاف لا يتوقّف التتبّع: تتلوّن الكلمة ويُصدر تنبيه صوتي، ثم
            تتابع التلاوة.
          </p>
          {speechBiasing ? (
            <p className="muted small">
              نمرّر للمتصفح الكلمات القادمة من الصفحة فقط ليتعرّف على الألفاظ
              القرآنية؛ التوجيه لا يفتح كلمة ولا يحرّك المؤشّر.
            </p>
          ) : null}

          {(() => {
            const [s, a] = startAyah.split(':').map(Number);
            const startKey =
              pageWords.find((w) => w.surah === s && w.ayah === a)?.key ??
              startWordKey ??
              pageWords[0]?.key;
            return (
              <>
                <button
                  className="btn btn-primary wide"
                  onClick={() => chooseEngine('browser', startKey)}
                  disabled={!speechSupported}
                >
                  <Mic size={18} aria-hidden /> ابدأ بالتعرّف الصوتي
                </button>
                {!speechSupported ? (
                  <p className="muted small center">
                    هذا المتصفح لا يوفّر التعرّف الصوتي، لذا سيعمل التتبّع اليدوي فقط.
                  </p>
                ) : null}
                <button
                  className="btn btn-secondary wide"
                  onClick={() => chooseEngine('manual', startKey)}
                >
                  <Keyboard size={18} aria-hidden /> ابدأ بالتتبّع اليدوي
                </button>
              </>
            );
          })()}
        </div>
      </Sheet>

      <Sheet
        open={mistakesOpen}
        title={sessionId || lastSessionId ? 'أخطاء الجلسة' : 'سجل الأخطاء'}
        onClose={() => setMistakesOpen(false)}
      >
        <MistakesList
          mistakes={scopeMistakes}
          onRemove={removeMistake}
          onRestore={restoreMistake}
          onOpenWord={(m) => {
            setMistakesOpen(false);
            setHistoryWord(m.wordKey);
          }}
        />
      </Sheet>

      <Sheet
        open={!!historyWord}
        title="سجل الكلمة"
        onClose={closeHistory}
      >
        {historyWord ? (
          <WordHistoryPanel
            wordKey={historyWord}
            onRemove={removeMistake}
            onRestore={restoreMistake}
            onMarkHarakat={
              phase === 'live' &&
              !paused &&
              historyPosition >= 0 &&
              historyPosition < cursor
                ? () => markTashkeelWord(historyWord)
                : undefined
            }
            harakatMarked={statuses[historyWord] === 'tashkeel'}
            onResync={
              phase === 'live' && !paused
                ? () => resyncFrom(historyWord)
                : undefined
            }
          />
        ) : null}
      </Sheet>

      <Sheet
        open={!!seekWord}
        title="إعادة المزامنة"
        onClose={() => setSeekWord(null)}
      >
        {seekWord ? (() => {
          const [, a, i] = seekWord.split(':').map(Number);
          return (
            <div className="seek-panel">
              <p className="center">
                الكلمة {arabicNumber(i + 1)} في الآية {arabicNumber(a)} — مخفية،
                لن نكشف نصّها.
              </p>
              <button
                className="btn wide btn-primary"
                onClick={() => resyncFrom(seekWord)}
              >
                <Crosshair size={16} aria-hidden /> تابع التتبّع من هذه الكلمة
              </button>
              <p className="muted small center">
                ينتقل المؤشّر إلى هنا دون تسجيل خطأ، ثم تابع التلاوة بصوتك.
              </p>
            </div>
          );
        })() : null}
      </Sheet>

      <Sheet open={navOpen} title="انتقل إلى" onClose={() => setNavOpen(false)}>
        <div className="nav-form">
          <label>
            السورة
            <select
              value={firstAyah.surah}
              onChange={(e) => goPage(pageOf(Number(e.target.value), 1))}
            >
              {surahs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}. {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            الصفحة
            <input
              type="number"
              min={1}
              max={TOTAL_MUSHAF_PAGES}
              value={page}
              onChange={(e) => goPage(Number(e.target.value) || 1)}
            />
          </label>
        </div>
        <p className="muted small">كل صفحة تعرض صفحة المصحف كاملة من ١ إلى ٦٠٤.</p>
      </Sheet>

      <Sheet
        open={!!summary}
        title="خلاصة الجلسة"
        onClose={() => setSummary(null)}
        footer={
          <div className="row">
            <button className="btn btn-ghost" onClick={() => setSummary(null)}>
              تم
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                setSummary(null);
                openStart();
              }}
            >
              جلسة أخرى
            </button>
          </div>
        }
      >
        {summary ? (
          <div className="summary">
            <div className="stat-grid">
              <div className="stat">
                <strong>{arabicNumber(summary.ayahs)}</strong>
                <span>آية أُتمّت</span>
              </div>
              <div className="stat">
                <strong>{arabicNumber(summary.words)}</strong>
                <span>كلمة صحيحة</span>
              </div>
              <div className="stat is-bad">
                <strong>{arabicNumber(summary.errors)}</strong>
                <span>خطأ</span>
              </div>
              <div className="stat">
                <strong>{arabicNumber(summary.minutes)}</strong>
                <span>دقيقة</span>
              </div>
            </div>
            <button
              className="btn btn-secondary wide"
              onClick={() => {
                setMistakesOpen(true);
                setSummary(null);
              }}
            >
              راجع أخطاء هذه الجلسة
            </button>
            <p className="muted small center">
              اليوم: {todaySessions.length} جلسة · سلسلة {getState().streak.current} يوم
            </p>
          </div>
        ) : null}
      </Sheet>

      <Sheet
        open={colorsOpen}
        title="ألوان الأخطاء والحركات"
        onClose={() => setColorsOpen(false)}
      >
        <ErrorColorControls
          settings={settings}
          onChange={(patch) => updateSettings(patch)}
        />
      </Sheet>
    </div>
  );
}
