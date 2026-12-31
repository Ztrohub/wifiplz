import {
  ArrowLeft, ArrowRight, Award, Ban, Bookmark, Check, ChevronRight, CircleCheck, Clock, Compass, Copy, Download, EllipsisVertical, Flag,
  Flame, Gamepad2, Globe, Hourglass, House, IdCard, Inbox, Info, KeyRound, Lock, LockOpen, LogOut, MapPin, Megaphone, MessageSquare,
  Moon, PartyPopper, Pencil, Plus, QrCode, RefreshCw, Scale, Search, Settings, Share2, ShieldCheck, Sparkles, Star, ThumbsDown,
  ThumbsUp, Trash2, TriangleAlert, Trophy, Undo2, User, Vote, Wifi, WifiOff, X,
} from 'lucide-react';

// The one icon set of the app. Toasts, dialogs and buttons use these names, so icons look the same on every phone.
const ICONS = {
  add: Plus, admin: ShieldCheck, ads: Megaphone, alert: TriangleAlert, back: ArrowLeft, ban: Ban, bookmark: Bookmark, check: Check,
  clock: Clock, compass: Compass, copy: Copy, delete: Trash2, down: ThumbsDown, download: Download, edit: Pencil, feedback: MessageSquare,
  flag: Flag, flame: Flame, game: Gamepad2, globe: Globe, home: House, hourglass: Hourglass, id: IdCard, inbox: Inbox, info: Info,
  key: KeyRound, lock: Lock, logout: LogOut, more: EllipsisVertical, moon: Moon, next: ChevronRight, open: LockOpen, party: PartyPopper,
  pin: MapPin, qr: QrCode, refresh: RefreshCw, right: ArrowRight, search: Search, settings: Settings, share: Share2, sparkles: Sparkles,
  star: Star, success: CircleCheck, trophy: Trophy, undo: Undo2, up: ThumbsUp, user: User, vote: Vote, wifi: Wifi, offline: WifiOff, close: X,
  // Achievements, by their code on the server
  first_post: Wifi, posts_5: House, posts_25: Award, first_vote: ThumbsUp, votes_25: Scale, post_10_votes: Flame, post_10_up: Star,
  useful_3: ShieldCheck, google_login: KeyRound,
};

export function Icon({ name, size = 18, filled = false, className = '' }) {
  const Shape = ICONS[name] || Info;
  return <Shape className={`icon ${className}`} size={size} strokeWidth={2} fill={filled ? 'currentColor' : 'none'} aria-hidden="true" />;
}
