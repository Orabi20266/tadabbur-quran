import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BookMarked,
  BookOpen,
  BookOpenText,
  GraduationCap,
  History,
  House,
  Menu,
  MessagesSquare,
  MoonStar,
  Settings,
  X,
} from 'lucide-react';

const tabs = [
  { to: '/', label: 'الرئيسية', icon: House, end: true },
  { to: '/prayers', label: 'الصلوات', icon: MoonStar },
  { to: '/memorize', label: 'الحفظ', icon: BookOpenText },
  { to: '/tajweed', label: 'التجويد', icon: GraduationCap },
  { to: '/hadith', label: 'الحديث', icon: BookMarked },
  { to: '/ask', label: 'المحادثة', icon: MessagesSquare },
  { to: '/tafsir', label: 'التفسير', icon: BookOpen },
  { to: '/activity', label: 'السجل', icon: History },
  { to: '/settings', label: 'الإعدادات', icon: Settings },
];

export function Layout({
  children,
  chat = false,
}: {
  children: ReactNode;
  /** الصفحة تدير ارتفاعها بنفسها (محادثة تملأ الشاشة). */
  chat?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className={`app-shell${chat ? ' is-chat' : ''}`}>
      <div className="side-topbar">
        <button
          type="button"
          className="icon-btn side-menu-btn"
          onClick={() => setOpen((v) => !v)}
          aria-label="القائمة"
          aria-expanded={open}
          aria-controls="side-nav"
        >
          <Menu size={22} aria-hidden />
        </button>
        <span className="side-brand">تدبّر</span>
      </div>

      <main className="page">{children}</main>

      {open ? (
        <button
          type="button"
          className="side-scrim"
          aria-label="إغلاق القائمة"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <nav id="side-nav" className={`side-nav${open ? ' is-open' : ''}`} aria-label="القائمة الجانبية">
        <div className="side-nav-head">
          <span className="brand-mark side-brand-mark" aria-label="تدبّر">تدبّر</span>
          <button
            type="button"
            className="icon-btn side-close-btn"
            onClick={() => setOpen(false)}
            aria-label="إغلاق القائمة"
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}
          >
            <Icon size={20} strokeWidth={1.9} aria-hidden />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
