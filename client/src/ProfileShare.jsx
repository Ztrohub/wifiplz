import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Modal } from './components.jsx';
import { Icon } from './icons.jsx';
import { useToast } from './state.jsx';
import { API_BASE } from './api.js';

// Share card: 1080 x 1350 (portrait, works for posts and as an image to upload to an Instagram or Threads story).
// Drawn in the browser with a canvas, so nothing is sent to another service.
const W = 1080;
const H = 1350;
const COL = { bg1: '#f7f3ea', bg2: '#dfeee7', ink: '#1f2a2e', muted: '#6b7478', primary: '#2f6f5e', soft: '#e4efea', accent: '#c9a46a', accentSoft: '#f6eddc', line: '#e7e2d7' };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Word-wraps text to a width and returns the lines (max lines, extra text is cut with an ellipsis).
function wrap(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) line = test;
    else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    // Google photos come through our API: Google's own photo host does not allow the canvas to read them.
    if (/^https:\/\/[^/]*googleusercontent\.com\//.test(src)) src = `${API_BASE}/avatar?u=${encodeURIComponent(src)}`;
    const img = new Image();
    // Only ask for CORS on other hosts (e.g. the API in the app). Local files (the app's own assets, the badge)
    // are same-origin; in the Android WebView a CORS request for them can fail silently and drop the image.
    const isLocal = src.startsWith('/') || src.startsWith(window.location.origin);
    if (!isLocal) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn('Could not load image for the share card:', src);
      resolve(null);
    };
    img.src = src;
  });
}

// An icon of the app as an image, so the card can draw it.
function iconImage(name, color) {
  const box = document.createElement('div');
  const root = createRoot(box);
  flushSync(() => root.render(<Icon name={name} size={96} />));
  const svg = box.innerHTML.replaceAll('currentColor', color);
  root.unmount();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export async function drawProfileCard(profile) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const serif = '"Fraunces Variable", Georgia, serif';
  const sans = '"Inter Variable", system-ui, sans-serif';
  // A canvas does not wait for web fonts, so load them first. Without them the fallback fonts are used.
  await Promise.all([document.fonts.load(`700 40px ${serif}`), document.fonts.load(`600 30px ${sans}`)]).catch(() => {});

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, COL.bg1);
  bg.addColorStop(1, COL.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(201, 164, 106, 0.18)';
  ctx.beginPath();
  ctx.arc(W - 120, 140, 260, 0, Math.PI * 2);
  ctx.fill();

  // Wordmark
  // Logo: "Wifi" in ink, "Plz" in italic green (same as the app's hero logo), drawn once
  ctx.font = `700 46px ${serif}`;
  ctx.fillStyle = COL.ink;
  ctx.fillText('Wifi', 80, 110);
  const wifiW = ctx.measureText('Wifi').width;
  ctx.fillStyle = COL.primary;
  ctx.font = `italic 700 46px ${serif}`;
  ctx.fillText('Plz', 80 + wifiW, 110);

  // Card
  roundRect(ctx, 60, 150, W - 120, H - 210, 42);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = COL.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Avatar (Google picture when it can be drawn, otherwise initials)
  const cx = 230;
  const cy = 340;
  const r = 105;
  const img = await loadImage(profile.user.avatarUrl);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (img) {
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = COL.soft;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const initials = profile.user.displayName.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
    ctx.fillStyle = COL.primary;
    ctx.font = `700 96px ${serif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 4);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // Name, level, account type
  const textX = 380;
  // Shrink the name until it fits (a single long word cannot wrap)
  const maxNameW = W - textX - 80;
  let nameSize = 74;
  ctx.font = `700 ${nameSize}px ${serif}`;
  while (ctx.measureText(profile.user.displayName).width > maxNameW && nameSize > 34) {
    nameSize -= 2;
    ctx.font = `700 ${nameSize}px ${serif}`;
  }
  ctx.fillStyle = COL.ink;
  const nameLines = wrap(ctx, profile.user.displayName, maxNameW, 2);
  nameLines.forEach((line, i) => ctx.fillText(line, textX, 300 + i * 84));
  const afterName = 300 + (nameLines.length - 1) * 84;

  const level = `Level ${profile.level}`;
  ctx.font = `700 40px ${sans}`;
  const lw = ctx.measureText(level).width + 56;
  roundRect(ctx, textX, afterName + 40, lw, 70, 35);
  ctx.fillStyle = COL.accentSoft;
  ctx.fill();
  ctx.fillStyle = '#7a5a24';
  ctx.fillText(level, textX + 28, afterName + 88);

  const kind = profile.user.authType === 'google' ? 'Google account' : 'Guest player';
  ctx.font = `600 32px ${sans}`;
  ctx.fillStyle = COL.muted;
  ctx.fillText(kind, textX + lw + 26, afterName + 88);

  // XP bar
  const barY = 520;
  const barW = W - 2 * 110;
  ctx.fillStyle = COL.soft;
  roundRect(ctx, 110, barY, barW, 34, 17);
  ctx.fill();
  // progress.pct is a 0–1 ratio from the server
  const pct = Math.max(0, Math.min(100, (profile.progress?.pct ?? 0) * 100));
  if (pct > 0) {
    const grad = ctx.createLinearGradient(110, 0, 110 + barW, 0);
    grad.addColorStop(0, COL.primary);
    grad.addColorStop(1, '#5aa08a');
    ctx.fillStyle = grad;
    roundRect(ctx, 110, barY, Math.max(34, (barW * pct) / 100), 34, 17);
    ctx.fill();
  }
  ctx.font = `600 32px ${sans}`;
  ctx.fillStyle = COL.muted;
  ctx.fillText(`${profile.progress?.current ?? 0} / ${profile.progress?.needed ?? 0} EXP to next level`, 110, barY + 88);

  // Stats
  const stats = [
    [profile.stats.posts, 'Passwords shared'],
    [profile.stats.votes, 'Votes cast'],
    [profile.stats.useful, 'Trusted posts'],
  ];
  const boxW = (W - 220 - 40) / 3;
  stats.forEach(([value, label], i) => {
    const x = 110 + i * (boxW + 20);
    roundRect(ctx, x, 660, boxW, 190, 28);
    ctx.fillStyle = COL.bg1;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = COL.primary;
    ctx.font = `700 84px ${serif}`;
    ctx.fillText(String(value), x + boxW / 2, 750);
    ctx.fillStyle = COL.muted;
    ctx.font = `600 28px ${sans}`;
    ctx.fillText(label, x + boxW / 2, 800);
    ctx.textAlign = 'left';
  });

  // Achievements (unlocked first, up to 8)
  const unlocked = profile.achievements.filter((a) => a.unlocked);
  ctx.fillStyle = COL.ink;
  ctx.font = `700 40px ${sans}`;
  ctx.fillText('Achievements', 110, 920);
  ctx.fillStyle = COL.muted;
  ctx.font = `600 30px ${sans}`;
  ctx.fillText(`${unlocked.length} of ${profile.achievements.length} unlocked`, 110 + ctx.measureText('Achievements  ').width + 220, 920);
  const shown = unlocked.slice(0, 8);
  if (shown.length === 0) {
    ctx.font = `500 30px ${sans}`;
    ctx.fillStyle = COL.muted;
    ctx.fillText('No achievements yet. Share a password to start.', 110, 990);
  }
  const icons = await Promise.all(shown.map((a) => iconImage(a.code, '#7a5a24')));
  shown.forEach((a, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = 110 + col * ((W - 220 - 3 * 20) / 4 + 20);
    const y = 960 + row * 150;
    const w = (W - 220 - 3 * 20) / 4;
    roundRect(ctx, x, y, w, 130, 24);
    ctx.fillStyle = COL.accentSoft;
    ctx.fill();
    ctx.textAlign = 'center';
    if (icons[i]) ctx.drawImage(icons[i], x + w / 2 - 24, y + 18, 48, 48);
    ctx.fillStyle = COL.ink;
    ctx.font = `600 22px ${sans}`;
    wrap(ctx, a.name, w - 16, 2).forEach((line, j) => ctx.fillText(line, x + w / 2, y + 100 + j * 26));
    ctx.textAlign = 'left';
  });

  // Footer
  ctx.fillStyle = COL.muted;
  ctx.font = `600 30px ${sans}`;
  ctx.fillText(`Joined ${new Date(profile.user.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`, 110, H - 130);
  ctx.textAlign = 'right';
  ctx.fillText('Find the password. Share the signal.', W - 110, H - 130);
  ctx.textAlign = 'left';

  // Official "Get it on Google Play" badge, top right, level with the WifiPlz logo (baseline y=110, text ~y 75-110).
  // Placed unchanged (Google's guidelines forbid editing it). Height 60px is above the 28px minimum; the width
  // follows the PNG's own ratio (478 x 142). Right edge mirrors the logo's left margin (x=80).
  const badge = await loadImage('/Badge_GetItOnGP_enus_Digital_Fullcolor_GooglePlay.png');
  if (badge) {
    const badgeH = 78;
    const badgeW = Math.round((badgeH * badge.naturalWidth) / badge.naturalHeight);
    ctx.drawImage(badge, W - 80 - badgeW, 43, badgeW, badgeH);
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the card'))), 'image/png'));
}

// Popup: preview of the card with share and download options.
export function ProfileShareModal({ profile, onClose }) {
  const { toast } = useToast();
  const [blob, setBlob] = useState(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    drawProfileCard(profile)
      .then((b) => {
        if (!live) return;
        setBlob(b);
        setUrl(URL.createObjectURL(b));
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [profile]);

  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);

  const fileName = `wifiplz-${profile.user.displayName.replace(/[^\w-]+/g, '_')}.png`;
  const text = `${profile.user.displayName} · Level ${profile.level} on WifiPlz · ${profile.stats.posts} passwords shared`;

  // In the Android app, the browser download and share APIs do not work. The PNG is written to the app's
  // cache folder and handed to Android's own share sheet instead (the user can also pick "Save to Files").
  const native = Capacitor.isNativePlatform();
  const writeToCache = async () => {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache, recursive: true });
    return uri;
  };

  const isCancel = (err) => String(err?.message || '').toLowerCase().includes('cancel');

  const download = async () => {
    if (native) {
      try {
        const uri = await writeToCache();
        await Share.share({ title: fileName, files: [uri], dialogTitle: 'Save image' });
      } catch (err) {
        if (!isCancel(err)) toast({ type: 'error', title: 'Could not save image', message: err.message });
      }
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  };

  const nativeShare = async () => {
    if (native) {
      try {
        const uri = await writeToCache();
        await Share.share({ title: 'My WifiPlz profile', text, files: [uri], dialogTitle: 'Share your profile' });
      } catch (err) {
        if (!isCancel(err)) toast({ type: 'error', title: 'Could not share', message: err.message });
      }
      return;
    }
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'My WifiPlz profile', text });
      } catch (err) {
        if (err.name !== 'AbortError') toast({ type: 'error', title: 'Could not share', message: err.message });
      }
    } else {
      download();
      toast({ type: 'success', title: 'Image saved', message: 'Your browser cannot share images directly. Upload the saved picture from your gallery.', icon: 'download' });
    }
  };

  return (
    <Modal open onClose={onClose} title="Share your profile" wide>
      <div className="share-preview">
        {error && <p className="error">{error}</p>}
        {!error && !url && <p className="muted">Drawing your card…</p>}
        {url && <img src={url} alt={`Profile card for ${profile.user.displayName}`} />}
      </div>
      <div className="share-actions">
        <button className="btn primary" onClick={nativeShare} disabled={!blob}><Icon name="share" /> Share image</button>
        <button className="btn share-download" onClick={download} disabled={!blob}><Icon name="download" /> Download</button>
      </div>
    </Modal>
  );
}
