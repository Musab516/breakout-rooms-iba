import { useEffect, useState } from 'react';
import { IconMoon, IconSun } from '@tabler/icons-react';

const KEY = 'br.theme';

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function saved() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || saved() || systemTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const follow = e => { if (!saved()) setTheme(e.matches ? 'dark' : 'light'); };
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
    document.documentElement.classList.add('theme-switching');
    setTheme(next);
    setTimeout(() => document.documentElement.classList.remove('theme-switching'), 350);
  }

  const dark = theme === 'dark';
  return (
    <button type="button" className="theme-toggle" onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
      <span className={`theme-toggle__icon${dark ? '' : ' theme-toggle__icon--on'}`}><IconSun size={17} stroke={1.6} /></span>
      <span className={`theme-toggle__icon${dark ? ' theme-toggle__icon--on' : ''}`}><IconMoon size={17} stroke={1.6} /></span>
    </button>
  );
}
