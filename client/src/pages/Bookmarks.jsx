import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { PostCard } from '../components.jsx';

export default function Bookmarks() {
  const [posts, setPosts] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    api('/me/bookmarks')
      .then((d) => setPosts(d.posts))
      .catch((e) => setError(e.message));
  }, []);

  // Search by location, SID, password or address
  const filtered = useMemo(() => {
    if (!posts) return null;
    const q = query.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter((p) =>
      [p.location.name, p.ssid, p.password, p.location.address || ''].some((field) => field.toLowerCase().includes(q))
    );
  }, [posts, query]);

  return (
    <div className="page">
      <h1 className="page-title">🔖 Saved passwords</h1>
      <p className="muted">Only you can see this list. Bookmark a password from any location page.</p>

      {error && <div className="card empty"><h3>{error}</h3></div>}
      {posts === null && !error && <div className="card skeleton tall" />}

      {posts && posts.length > 0 && (
        <div className="search saved-search">
          <span className="search-icon">🔎</span>
          <input
            type="search"
            placeholder="Search by place, SID, password or address…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search saved passwords"
          />
        </div>
      )}

      {posts && posts.length === 0 && (
        <div className="card empty">
          <div className="big-emoji float">🏷️</div>
          <h3>Nothing saved yet</h3>
          <p className="muted">Tap the Bookmark button on a password to save it here.</p>
          <Link className="btn primary" to="/">Find a hotspot</Link>
        </div>
      )}

      {filtered && posts.length > 0 && filtered.length === 0 && (
        <p className="muted center">No saved password matches “{query}”.</p>
      )}

      <div className="post-list">
        {filtered?.map((p, i) => (
          <PostCard key={p.id} post={p} showLocation index={i} />
        ))}
      </div>
    </div>
  );
}
