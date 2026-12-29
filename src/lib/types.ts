export type Theme = 'light' | 'dark' | 'system';

export type EventType = 'correct' | 'wrong' | 'tashkeel' | 'peek';
export type WordStatus = 'neutral' | EventType;
export type SpeechEngine = 'browser' | 'manual';

export interface Settings {
  theme: Theme;
  fontSize: number;
  /** Scale each complete mushaf page to fit the available screen. */
  autoFitPage: boolean;
  /** User-chosen highlight colours for word mistakes and vowel mistakes. */
  wordErrorColor: string;
  tashkeelErrorColor: string;
  detectMistakes: boolean;
  detectTashkeel: boolean;
  hideAyahMarkers: boolean;
  highlightHistory: boolean;
  errorRate: number;
  paceMs: number;
  goalAyahs: number;
  /** Which tracker to use for a live session. */
  speechEngine: SpeechEngine;
  /** The reader has seen the browser speech disclosure and chosen an engine. */
  speechConsent: boolean;
}

export interface Mistake {
  id: string;
  sessionId: string | null;
  surah: number;
  ayah: number;
  wordIndex: number;
  wordKey: string;
  type: Exclude<EventType, 'correct'>;
  correctText: string;
  recitedText?: string;
  confidence?: number;
  at: number;
  removed: boolean;
}

export interface Session {
  id: string;
  surah: number;
  fromAyah: number;
  toAyah: number;
  startedAt: number;
  endedAt: number;
  hidden: boolean;
  wordsRevealed: number;
  ayahsRevealed: number;
  mistakes: number;
}

export interface WordStat {
  recited: number;
  correct: number;
  wrong: number;
  streak: number;
  lastAt: number;
}

export interface DailyStat {
  ayahs: number;
  sessions: number;
  minutes: number;
}

export interface Streak {
  current: number;
  longest: number;
  lastDay: string | null;
  days: string[];
}

export type PrayerId = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type PrayerStatus = 'on_time' | 'mosque' | 'late' | 'missed' | 'none';
export type PrayerCalculationMethod = 'mwl' | 'ummalqura' | 'isna' | 'egypt' | 'karachi' | 'tehran';
export type PrayerAsrSchool = 'standard' | 'hanafi';

export interface PrayerLocationSettings {
  /** Automatically calculate the five daily times from the device location. */
  auto: boolean;
  lat?: number;
  lon?: number;
  label?: string;
  method: PrayerCalculationMethod;
  asr: PrayerAsrSchool;
  updatedAt?: number;
}

export interface PrayerGroupMembership {
  code: string;
  name: string;
  groupName: string;
  memberId: string;
  memberName: string;
  token: string;
  joinedAt: number;
}

export interface PrayerGroupState {
  active: PrayerGroupMembership | null;
  /** Local reminders at the five prayer times. */
  remindersEnabled: boolean;
}

export interface PrayerRecord {
  prayerId: PrayerId;
  status: PrayerStatus;
  scheduledTime: string; // HH:mm
  actualTime?: string; // HH:mm
  delayReason?: string; // العذر عند التأخير
  notes?: string;
  updatedAt: number;
}

export type DailyPrayerLog = Record<PrayerId, PrayerRecord>;

export interface AppState {
  schema: 1;
  onboarded: boolean;
  settings: Settings;
  sessions: Session[];
  mistakes: Mistake[];
  wordStats: Record<string, WordStat>;
  marks: Record<string, number[]>;
  daily: Record<string, DailyStat>;
  prayers: Record<string, DailyPrayerLog>; // dateKey -> DailyPrayerLog
  prayerTimes: Record<PrayerId, string>; // default times HH:mm
  prayerLocation: PrayerLocationSettings;
  prayerGroup: PrayerGroupState;
  streak: Streak;
  lastRead: { surah: number; ayah: number };
}

export interface DetectorWord {
  key: string;
  surah: number;
  ayah: number;
  index: number;
}

export interface WordEvent extends DetectorWord {
  type: EventType;
  at: number;
}

export interface LessonExample {
  /** المثال كما يُكتب في المصحف. */
  text: string;
  /** الحكم الظاهر في المثال. */
  rule: string;
  note?: string;
}

export interface LessonSection {
  heading: string;
  body: string;
  bullets?: string[];
  examples?: LessonExample[];
}

export interface LessonQuestion {
  q: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface Lesson {
  id: number;
  title: string;
  icon: string;
  desc: string;
  sections: LessonSection[];
  questions: LessonQuestion[];
}
