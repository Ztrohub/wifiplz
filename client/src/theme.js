import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

// Light, dark, or the same as the phone. index.html sets the first theme before the page is drawn.
const KEY = 'wifiplz.theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function getTheme() {
  const saved = localStorage.getItem(KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

export const isDark = () => document.documentElement.dataset.theme === 'dark';

function apply() {
  const choice = getTheme();
  const dark = choice === 'dark' || (choice === 'system' && systemDark.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#12181a' : '#f6f4ef');
  // The clock and battery icons must stay readable on the app's own background.
  if (Capacitor.isNativePlatform()) {
    SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

export function setTheme(choice) {
  if (choice === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  apply();
}

export function startTheme() {
  apply();
  systemDark.addEventListener('change', apply);
}
