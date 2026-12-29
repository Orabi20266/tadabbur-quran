import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock3,
  Copy,
  Globe2,
  Link2,
  MoonStar,
  PencilLine,
  RefreshCw,
  Share2,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  defaultPrayerTimes,
  setPrayerGroup,
  setPrayerReminders,
  todayKey,
  updatePrayerLocation,
  updatePrayerRecord,
  updatePrayerTimes,
  useApp,
} from '../lib/store';
import { CALCULATION_METHODS, calculatePrayerTimes } from '../lib/prayerTimes';
import {
  checkIn,
  createGroup,
  fetchLeaderboard,
  inviteLink,
  joinCodeFromLocation,
  joinGroup,
  performed,
  shareInvite,
  toMembership,
} from '../lib/prayerGroups';
import type { BoardEntry, LeaderboardResponse } from '../lib/prayerGroups';
import {
  PRAYER_NAMES,
  PRAYER_ORDER,
  duePrayer,
  requestReminderPermission,
  showPrayerNotification,
} from '../lib/prayerReminders';
import type {
  DailyPrayerLog,
  PrayerAsrSchool,
  PrayerCalculationMethod,
  PrayerId,
  PrayerRecord,
  PrayerStatus,
} from '../lib/types';

const PRAYERS: { id: PrayerId; name: string; hint: string }[] = [
  { id: 'fajr', name: 'الفجر', hint: 'بداية اليوم' },
  { id: 'dhuhr', name: 'الظهر', hint: 'منتصف النهار' },
  { id: 'asr', name: 'العصر', hint: 'بعد الظهر' },
  { id: 'maghrib', name: 'المغرب', hint: 'عند الغروب' },
  { id: 'isha', name: 'العشاء', hint: 'آخر اليوم' },
];

const STATUS_OPTIONS: { value: PrayerStatus; label: string }[] = [
  { value: 'none', label: 'لم تُسجَّل' },
  { value: 'on_time', label: 'في الوقت' },
  { value: 'mosque', label: 'في المسجد' },
  { value: 'late', label: 'متأخرة' },
  { value: 'missed', label: 'فاتت' },
];

const REMINDER_STORAGE_KEY = 'tadabbur.prayer-reminders';

function statusLabel(s: PrayerStatus) {
  return STATUS_OPTIONS.find((o) => o.value === s)?.label ?? 'لم تُسجَّل';
}

function statusTone(s: PrayerStatus) {
  if (s === 'on_time' || s === 'mosque') return 'good';
  if (s === 'late') return 'warn';
  if (s === 'missed') return 'bad';
  return 'muted';
}

function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isLate(scheduled: string, actual: string) {
  if (!scheduled || !actual) return false;
  return actual > scheduled;
}

function formatDateAr(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ar-SA', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function emptyRecord(id: PrayerId, scheduledTime: string): PrayerRecord {
  return { prayerId: id, status: 'none', scheduledTime, updatedAt: 0 };
}

function loadReminded(): Set<string> {
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function timesEqual(a: Record<PrayerId, string>, b: Record<PrayerId, string>) {
  return PRAYER_ORDER.every((id) => a[id] === b[id]);
}

export function Prayers() {
  const day = todayKey();
  const prayers = useApp((s) => s.prayers);
  const prayerTimes = useApp((s) => s.prayerTimes);
  const prayerLocation = useApp((s) => s.prayerLocation);
  const prayerGroup = useApp((s) => s.prayerGroup);
  const [selected, setSelected] = useState<PrayerId>('fajr');
  const [editingTimes, setEditingTimes] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [reminderNote, setReminderNote] = useState('');
  const [reminderBanner, setReminderBanner] = useState<PrayerId | null>(null);
  const remindedRef = useRef<Set<string>>(loadReminded());

  const [groupTab, setGroupTab] = useState<'create' | 'join'>(
    () => (joinCodeFromLocation() ? 'join' : 'create'),
  );
  const [groupName, setGroupName] = useState('');
  const [memberName, setMemberName] = useState('');
  const [joinCode, setJoinCode] = useState(() => joinCodeFromLocation() ?? '');
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState('');
  const [groupNotice, setGroupNotice] = useState('');
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const syncedRef = useRef<string | null>(null);

  const membership = prayerGroup.active;
  const dayLog = (prayers[day] ?? {}) as Partial<DailyPrayerLog>;

  const records = useMemo(() => {
    return PRAYERS.map((p) => {
      const scheduled = prayerTimes[p.id] ?? defaultPrayerTimes[p.id];
      return { ...p, scheduled, record: dayLog[p.id] ?? emptyRecord(p.id, scheduled) };
    });
  }, [dayLog, prayerTimes]);

  const current = records.find((r) => r.id === selected) ?? records[0];
  const doneCount = records.filter((r) => r.record.status === 'on_time' || r.record.status === 'mosque' || r.record.status === 'late').length;
  const missedCount = records.filter((r) => r.record.status === 'missed').length;
  const lateCount = records.filter((r) => r.record.status === 'late').length;

  // Recalculate the five daily times whenever location, method or day changes.
  useEffect(() => {
    if (!prayerLocation.auto || prayerLocation.lat === undefined || prayerLocation.lon === undefined) return;
    const calculated = calculatePrayerTimes(new Date(), {
      lat: prayerLocation.lat,
      lon: prayerLocation.lon,
      method: prayerLocation.method,
      asr: prayerLocation.asr,
      timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
    });
    if (calculated && !timesEqual(calculated, prayerTimes)) {
      updatePrayerTimes(calculated);
    }
  }, [prayerLocation, day, prayerTimes]);

  const locate = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('المتصفح لا يدعم تحديد الموقع؛ يمكنك إدخال المواقيت يدوياً.');
      return;
    }
    setLocating(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        updatePrayerLocation({
          auto: true,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: 'موقعي الحالي',
          updatedAt: Date.now(),
        });
      },
      () => {
        setLocating(false);
        setLocationError('تعذّر تحديد الموقع. اسمح بالإذن من المتصفح أو حدد المواقيت يدوياً.');
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 },
    );
  }, []);

  // Request location automatically when auto mode is on and no coordinates exist.
  useEffect(() => {
    if (prayerLocation.auto && prayerLocation.lat === undefined && !locating && !locationError) {
      locate();
    }
  }, [prayerLocation.auto, prayerLocation.lat, locate, locating, locationError]);

  const refreshBoard = useCallback(async (code: string) => {
    try {
      setBoard(await fetchLeaderboard(code, todayKey()));
    } catch {
      /* keep the last known board when offline */
    }
  }, []);

  useEffect(() => {
    if (!membership) {
      setBoard(null);
      syncedRef.current = null;
      return;
    }
    if (syncedRef.current !== membership.token) {
      syncedRef.current = membership.token;
      // Publish today's already-logged prayers when joining an existing group.
      for (const id of PRAYER_ORDER) {
        const status = dayLog[id]?.status;
        if (status && performed(status)) {
          checkIn(membership.code, membership.token, day, id, status).catch(() => {});
        }
      }
    }
    refreshBoard(membership.code);
    const timer = window.setInterval(() => refreshBoard(membership.code), 60000);
    return () => window.clearInterval(timer);
  }, [membership, refreshBoard, day, dayLog]);

  // Reminders at prayer times (in-app banner + system notification when allowed).
  useEffect(() => {
    if (!prayerGroup.remindersEnabled) return;
    const tick = () => {
      const due = duePrayer(prayerTimes, new Date(), remindedRef.current, day);
      if (!due) return;
      remindedRef.current.add(due.key);
      const list = [...remindedRef.current].slice(-60);
      try {
        localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(list));
      } catch {
        /* ignore storage failures */
      }
      setReminderBanner(due.id);
      showPrayerNotification(
        `حان وقت صلاة ${due.name}`,
        membership
          ? `تذكير مجموعة «${membership.name}» — سجّل صلاتك وتنافس مع أصدقائك`
          : 'سجّل أداء الصلاة في تطبيق تدبّر',
      );
    };
    tick();
    const timer = window.setInterval(tick, 30000);
    return () => window.clearInterval(timer);
  }, [prayerGroup.remindersEnabled, prayerTimes, day, membership]);

  const syncCheckIn = (prayerId: PrayerId, status: PrayerStatus) => {
    if (!membership) return;
    checkIn(membership.code, membership.token, day, prayerId, status)
      .then(setBoard)
      .catch(() => {});
  };

  const setField = (patch: Partial<PrayerRecord>) => {
    updatePrayerRecord(day, current.id, {
      ...patch,
      scheduledTime: current.scheduled,
    });
    if (patch.status) syncCheckIn(current.id, patch.status);
  };

  const markNow = (status: PrayerStatus) => {
    const actual = nowHHMM();
    const late = status === 'on_time' && isLate(current.scheduled, actual);
    const finalStatus = late ? 'late' : status;
    setField({
      status: finalStatus,
      actualTime: actual,
      scheduledTime: current.scheduled,
      delayReason: late ? (current.record.delayReason ?? '') : current.record.delayReason,
    });
  };

  const editTime = (id: PrayerId, value: string) => {
    updatePrayerTimes({ [id]: value });
    if (prayerLocation.auto) updatePrayerLocation({ auto: false });
  };

  const toggleReminders = async () => {
    if (prayerGroup.remindersEnabled) {
      setPrayerReminders(false);
      setReminderNote('');
      return;
    }
    const result = await requestReminderPermission();
    setPrayerReminders(true);
    setReminderNote(
      result === 'granted'
        ? 'ستصلك إشعارات عند مواقيت الصلوات الخمس.'
        : result === 'unsupported'
          ? 'ستظهر تذكيرات داخل التطبيق عند مواقيت الصلوات.'
          : 'ستظهر تذكيرات داخل التطبيق؛ لتفعيل إشعارات النظام اسمح بالإشعارات من إعدادات المتصفح.',
    );
  };

  const submitGroup = async () => {
    setGroupError('');
    setGroupNotice('');
    if (!memberName.trim()) {
      setGroupError('أدخل اسمك أولاً');
      return;
    }
    setGroupBusy(true);
    try {
      const data = groupTab === 'create'
        ? await createGroup(groupName.trim(), memberName.trim())
        : await joinGroup(joinCode.trim(), memberName.trim());
      const next = toMembership(data);
      setPrayerGroup(next);
      setBoard({ group: data.group, day, leaderboard: [] });
      setPrayerReminders(true);
      await requestReminderPermission();
      setGroupNotice(groupTab === 'create' ? 'تم إنشاء المجموعة' : `انضممت إلى «${data.group.name}»`);
    } catch (err) {
      setGroupError((err as Error).message || 'تعذّر إتمام الطلب');
    } finally {
      setGroupBusy(false);
    }
  };

  const invite = async () => {
    if (!membership) return;
    try {
      const mode = await shareInvite(membership.code, membership.name);
      setGroupNotice(mode === 'shared' ? 'تمت مشاركة رابط الدعوة' : 'تم نسخ رابط الدعوة');
    } catch {
      setGroupNotice(inviteLink(membership.code));
    }
  };

  const copyCode = async () => {
    if (!membership) return;
    try {
      await navigator.clipboard.writeText(membership.code);
      setGroupNotice('تم نسخ رمز المجموعة');
    } catch {
      setGroupNotice(`رمز المجموعة: ${membership.code}`);
    }
  };

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow"><MoonStar size={14} aria-hidden /> متابعة يومية</p>
          <h1>الصلوات</h1>
          <p className="muted small" style={{ marginTop: 6 }}>{formatDateAr(day)}</p>
        </div>
        <span className="pill">{doneCount} / 5</span>
      </header>

      {reminderBanner && (
        <section className="card prayer-reminder-banner" role="alert">
          <BellRing size={20} aria-hidden />
          <div className="prayer-reminder-text">
            <strong>حان وقت صلاة {PRAYER_NAMES[reminderBanner]}</strong>
            <p className="muted small">سجّل أداءها الآن لتُحتسب في متابعتك ومجموعتك</p>
          </div>
          <button
            type="button"
            className="btn btn-primary small-btn"
            onClick={() => {
              setSelected(reminderBanner);
              setReminderBanner(null);
            }}
          >
            تسجيل
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setReminderBanner(null)}
            aria-label="إغلاق التذكير"
          >
            <X size={16} />
          </button>
        </section>
      )}

      <section className="card" style={{ padding: 16 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <div className="pill" style={{ background: 'var(--surface-2)' }}>المؤداة: {doneCount}</div>
          <div className="pill" style={{ background: 'var(--surface-2)' }}>المتأخرة: {lateCount}</div>
          <div className="pill" style={{ background: 'var(--surface-2)' }}>الفائتة: {missedCount}</div>
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={() => setEditingTimes((v) => !v)}>
            <PencilLine size={16} aria-hidden /> {editingTimes ? 'حفظ المواقيت' : 'تعديل المواقيت'}
          </button>
        </div>
      </section>

      {/* Automatic times from the device's location */}
      <section className="card" style={{ padding: 16 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8 }}>
            <Globe2 size={18} aria-hidden />
            <div>
              <strong>المواقيت التلقائية حسب الموقع</strong>
              <p className="muted small" style={{ marginTop: 2 }}>
                {prayerLocation.auto
                  ? prayerLocation.lat !== undefined
                    ? `${prayerLocation.label ?? 'موقعك الحالي'} · ${prayerLocation.lat.toFixed(2)}, ${prayerLocation.lon?.toFixed(2)}`
                    : 'بانتظار تحديد الموقع…'
                  : 'تُستخدم المواقيت اليدوية'}
              </p>
            </div>
          </div>
          <div className="spacer" />
          <label className="toggle-inline">
            <input
              type="checkbox"
              checked={prayerLocation.auto}
              onChange={(e) => updatePrayerLocation({ auto: e.target.checked })}
            />
            <span>تلقائي</span>
          </label>
        </div>

        {prayerLocation.auto && (
          <div className="prayer-location-controls">
            <div className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn btn-secondary small-btn" onClick={locate} disabled={locating}>
                <RefreshCw size={14} aria-hidden /> {locating ? 'جارٍ التحديد…' : 'تحديد موقعي'}
              </button>
              <label className="prayer-field prayer-field-inline">
                <span>طريقة الحساب</span>
                <select
                  value={prayerLocation.method}
                  onChange={(e) =>
                    updatePrayerLocation({ method: e.target.value as PrayerCalculationMethod })
                  }
                >
                  {CALCULATION_METHODS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </label>
              <label className="prayer-field prayer-field-inline">
                <span>مذهب العصر</span>
                <select
                  value={prayerLocation.asr}
                  onChange={(e) => updatePrayerLocation({ asr: e.target.value as PrayerAsrSchool })}
                >
                  <option value="standard">الجمهور (الشافعي/المالكي/الحنبلي)</option>
                  <option value="hanafi">الحنفي</option>
                </select>
              </label>
            </div>
            {locationError && <p className="small" style={{ color: 'var(--warn, #b45309)' }}>{locationError}</p>}
          </div>
        )}
      </section>

      {/* Reminders */}
      <section className="card" style={{ padding: 16 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <BellRing size={18} aria-hidden />
          <div>
            <strong>التذكير بأوقات الصلوات</strong>
            <p className="muted small" style={{ marginTop: 2 }}>تنبيه عند حلول كل صلاة مع حفظ سجل التذكيرات</p>
          </div>
          <div className="spacer" />
          <label className="toggle-inline">
            <input
              type="checkbox"
              checked={prayerGroup.remindersEnabled}
              onChange={() => void toggleReminders()}
            />
            <span>مفعّل</span>
          </label>
        </div>
        {reminderNote && <p className="muted small" style={{ marginTop: 8 }}>{reminderNote}</p>}
      </section>

      <section className="card" style={{ padding: 12 }}>
        <div className="prayer-grid">
          {records.map((r) => {
            const tone = statusTone(r.record.status);
            const active = r.id === selected;
            return (
              <button
                key={r.id}
                type="button"
                className={`prayer-tile ${active ? 'is-active' : ''}`}
                onClick={() => setSelected(r.id)}
              >
                <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <strong>{r.name}</strong>
                  <span className={`prayer-dot tone-${tone}`} aria-hidden />
                </div>
                <div className="muted small">{r.scheduled}</div>
                <div className={`small prayer-status tone-${tone}`}>{statusLabel(r.record.status)}</div>
              </button>
            );
          })}
        </div>
      </section>

      {editingTimes && (
        <section className="card" style={{ padding: 16 }}>
          <h2 style={{ fontSize: 18, marginBottom: 10 }}>مواقيت الصلاة</h2>
          <p className="muted small" style={{ marginBottom: 12 }}>عدّل الوقت المحدد لكل صلاة حسب مدينتك أو حسب جدولك.</p>
          <div className="prayer-times-editor">
            {PRAYERS.map((p) => (
              <label key={p.id} className="prayer-time-row">
                <span>{p.name}</span>
                <input
                  type="time"
                  value={prayerTimes[p.id] ?? defaultPrayerTimes[p.id]}
                  onChange={(e) => editTime(p.id, e.target.value)}
                />
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="card" style={{ padding: 16 }}>
        <div className="row wrap" style={{ marginBottom: 12, gap: 8 }}>
          <div>
            <p className="eyebrow">تفاصيل الصلاة</p>
            <h2 style={{ fontSize: 22, marginTop: 4 }}>{current.name}</h2>
          </div>
          <div className="spacer" />
          <span className="pill"><Clock3 size={14} aria-hidden /> الموعد {current.scheduled}</span>
        </div>

        <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
          <button type="button" className="btn btn-primary" onClick={() => markNow('on_time')}>
            <CheckCircle2 size={16} aria-hidden /> صليتها الآن
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => markNow('mosque')}>في المسجد</button>
          <button type="button" className="btn btn-ghost" onClick={() => setField({ status: 'missed', actualTime: current.record.actualTime })}>فاتت</button>
        </div>

        <div className="prayer-form">
          <label className="prayer-field">
            <span>الحالة</span>
            <select
              value={current.record.status}
              onChange={(e) => setField({ status: e.target.value as PrayerStatus })}
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>

          <label className="prayer-field">
            <span>وقت الصلاة المحدد</span>
            <input
              type="time"
              value={current.scheduled}
              onChange={(e) => editTime(current.id, e.target.value)}
            />
          </label>

          <label className="prayer-field">
            <span>وقت الأداء الفعلي</span>
            <input
              type="time"
              value={current.record.actualTime ?? ''}
              onChange={(e) => {
                const actualTime = e.target.value;
                const late = isLate(current.scheduled, actualTime);
                const nextStatus = current.record.status === 'none' || current.record.status === 'on_time'
                  ? (late ? 'late' : 'on_time')
                  : current.record.status;
                setField({ actualTime, status: nextStatus });
              }}
            />
            <small className="muted">اتركه فارغاً إذا لم تؤدِّها بعد.</small>
          </label>

          <label className="prayer-field prayer-field-full">
            <span>العذر / السبب (عند التأخير أو الفوات)</span>
            <textarea
              rows={3}
              placeholder="مثال: كنت في العمل، أو تأخرت بسبب المواصلات..."
              value={current.record.delayReason ?? ''}
              onChange={(e) => setField({ delayReason: e.target.value })}
            />
            {(current.record.status === 'late' || current.record.status === 'missed') && !current.record.delayReason?.trim() && (
              <small style={{ color: 'var(--warn, #b45309)' }}>يفضل كتابة العذر حتى تتابع سبب التأخير.</small>
            )}
          </label>

          <label className="prayer-field prayer-field-full">
            <span>ملاحظة (اختياري)</span>
            <input
              type="text"
              placeholder="مثال: صليتها في البيت / جماعة"
              value={current.record.notes ?? ''}
              onChange={(e) => setField({ notes: e.target.value })}
            />
          </label>
        </div>

        {current.record.actualTime && isLate(current.scheduled, current.record.actualTime) && current.record.status !== 'missed' && (
          <p className="small" style={{ marginTop: 12, color: 'var(--warn, #b45309)' }}>
            تم تسجيل الأداء بعد الموعد ({current.scheduled} → {current.record.actualTime}). يمكنك كتابة العذر بالأعلى.
          </p>
        )}
      </section>

      {/* Groups: reminders + competition */}
      <section className="card prayer-group-card" style={{ padding: 16 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <Users size={18} aria-hidden />
          <div>
            <p className="eyebrow">التذكير الجماعي والتنافس</p>
            <h2 style={{ fontSize: 19, marginTop: 2 }}>مجموعات الصلوات</h2>
          </div>
        </div>

        {groupNotice && <p className="prayer-group-notice">{groupNotice}</p>}
        {groupError && <p className="prayer-group-error">{groupError}</p>}

        {membership ? (
          <div className="prayer-group-active">
            <div className="prayer-group-head">
              <div>
                <strong>{membership.name}</strong>
                <p className="muted small">رمز الانضمام: <b dir="ltr">{membership.code}</b> · باسم {membership.memberName}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => refreshBoard(membership.code)}
                aria-label="تحديث الترتيب"
                title="تحديث الترتيب"
              >
                <RefreshCw size={16} />
              </button>
            </div>

            <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-primary small-btn" onClick={() => void invite()}>
                <Share2 size={15} aria-hidden /> دعوة الأصدقاء
              </button>
              <button type="button" className="btn btn-ghost small-btn" onClick={() => void copyCode()}>
                <Copy size={14} aria-hidden /> نسخ الرمز
              </button>
              <button
                type="button"
                className="btn btn-ghost small-btn"
                onClick={() => {
                  setPrayerGroup(null);
                  setBoard(null);
                  setGroupNotice('غادرت المجموعة');
                }}
              >
                مغادرة
              </button>
            </div>

            <p className="muted small" style={{ marginTop: 10 }}>
              شارك رابط الانضمام أو رمز المجموعة مع أصدقائك داخل التطبيق أو عبر أي وسيلة.
              تُسجَّل صلاتك تلقائياً في ترتيب المجموعة (في الوقت/المسجد: نقطتان، متأخرة: نقطة).
            </p>

            <div className="prayer-board">
              <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                <Trophy size={15} aria-hidden />
                <strong>ترتيب اليوم</strong>
                <span className="spacer" />
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setGroupTab('join')}
                  title="الانضمام بمجموعة أخرى"
                >
                  <UserPlus size={13} aria-hidden /> الانضمام لمجموعة أخرى
                </button>
              </div>
              {board?.leaderboard.length ? (
                <ol className="prayer-board-list">
                  {board.leaderboard.map((entry: BoardEntry, i: number) => (
                    <li
                      key={entry.memberId}
                      className={`prayer-board-row${entry.memberId === membership.memberId ? ' is-me' : ''}`}
                    >
                      <span className="prayer-rank">{i + 1}</span>
                      <span className="prayer-member">
                        {entry.name}
                        {entry.memberId === membership.memberId ? <small className="muted"> (أنت)</small> : null}
                      </span>
                      <span className="muted small">{entry.done}/5 صلوات · أسبوع {entry.weekScore}</span>
                      <strong className="prayer-score">{entry.score} نقطة</strong>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted small">لا توجد مشاركات بعد — سجّل أول صلاة لتبدأ المنافسة.</p>
              )}
            </div>
          </div>
        ) : (
          <div className="prayer-group-setup">
            <div className="prayer-group-tabs">
              <button
                type="button"
                className={`chip-btn${groupTab === 'create' ? ' is-active' : ''}`}
                onClick={() => { setGroupTab('create'); setGroupError(''); }}
              >
                إنشاء مجموعة
              </button>
              <button
                type="button"
                className={`chip-btn${groupTab === 'join' ? ' is-active' : ''}`}
                onClick={() => { setGroupTab('join'); setGroupError(''); }}
              >
                <Link2 size={13} aria-hidden /> الانضمام برمز أو رابط
              </button>
            </div>
            <div className="prayer-form">
              <label className="prayer-field">
                <span>اسمك في المجموعة</span>
                <input
                  type="text"
                  maxLength={24}
                  placeholder="مثال: أحمد"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                />
              </label>
              {groupTab === 'create' ? (
                <label className="prayer-field">
                  <span>اسم المجموعة</span>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder="مثال: مجموعة العائلة"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                  />
                </label>
              ) : (
                <label className="prayer-field">
                  <span>رمز المجموعة (من رابط الدعوة أو الرمز)</span>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={16}
                    placeholder="ABCD2345"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  />
                </label>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary small-btn"
              style={{ marginTop: 12 }}
              disabled={groupBusy}
              onClick={() => void submitGroup()}
            >
              {groupBusy
                ? 'جارٍ الاتصال…'
                : groupTab === 'create'
                  ? 'إنشاء المجموعة وتفعيل التذكير'
                  : 'انضمام إلى المجموعة'}
            </button>
            {joinCode && groupTab !== 'join' && (
              <p className="muted small" style={{ marginTop: 8 }}>
                لديك رمز دعوة؟ <button type="button" className="chip-btn" onClick={() => setGroupTab('join')}>انضم الآن</button>
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
