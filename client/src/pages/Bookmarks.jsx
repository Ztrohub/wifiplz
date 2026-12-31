import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { ConnectionNotice, EmptyCard, SearchBox } from '../components.jsx';
import PostCard from '../PostCard.jsx';

export default function Bookmarks() {
  const [posts, setPosts] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');

  const load = useCallback(() => {
    setError(null);
    api('/me/bookmarks')
      .then((d) => setPosts(d.posts))
      .catch(setError);
  }, []);
  useEffect(load, [load]);

  // Search by location, network name, password or address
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
      <h1 className="page-title">Saved</h1>
      <p className="muted">Only you can see this list.</p>

      {error && <ConnectionNotice error={error} onRetry={load} />}
      {posts === null && !error && <div className="card skeleton tall" />}

      {posts?.length > 0 && (
        <SearchBox value={query} onChange={setQuery} placeholder="Search your saved passwords" label="Search saved passwords" className="saved-search" />
      )}

      {posts?.length === 0 && (
        <EmptyCard icon="bookmark" title="Nothing saved yet" action={<Link className="btn primary" to="/">Find a hotspot</Link>}>
          Tap the bookmark on any password to keep it here.
        </EmptyCard>
      )}

      {posts?.length > 0 && filtered.length === 0 && <p className="muted center">No saved password matches “{query}”.</p>}

      <div className="post-list">
        {filtered?.map((p, i) => (
          <PostCard key={p.id} post={p} showLocation index={i} />
        ))}
      </div>
    </div>
  );
}
