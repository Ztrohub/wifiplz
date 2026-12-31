-- WifiPlz schema. Safe to run multiple times.

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_type     TEXT NOT NULL CHECK (auth_type IN ('guest', 'google')),
  display_name  TEXT NOT NULL,
  google_sub    TEXT UNIQUE,
  avatar_url    TEXT,
  device_id     TEXT UNIQUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  normalized_name  TEXT NOT NULL,
  address          TEXT,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS posts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id    UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ssid           TEXT NOT NULL,
  password_enc   TEXT NOT NULL,
  address        TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS posts_location_idx ON posts (location_id);
CREATE INDEX IF NOT EXISTS posts_user_idx ON posts (user_id);

-- One vote per device per post (device_id is stored in the browser).
CREATE TABLE IF NOT EXISTS votes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  device_id   TEXT NOT NULL,
  value       SMALLINT NOT NULL CHECK (value IN (1, -1)),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (post_id, device_id)
);
CREATE INDEX IF NOT EXISTS votes_user_idx ON votes (user_id);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code         TEXT NOT NULL,
  unlocked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);

-- Duplicate guard: HMAC of (location, SSID, password). Added after the first release.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS posts_dedupe_idx ON posts (dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Optional login username for networks that need one. Encrypted like the password. NULL means no username.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS username_enc TEXT;

-- Bookmarks: private to the user who saved them.
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

-- Guided tour: set once the user has finished or skipped it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_done BOOLEAN NOT NULL DEFAULT false;

-- Addresses belong to the location, not to each post. Anyone can suggest a correction;
-- the address with the most agreeing devices is the one shown. The first address is the
-- creator's own suggestion (author:<id> vote), like the author's thumbs up on posts.
CREATE TABLE IF NOT EXISTS location_addresses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id  UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  address      TEXT NOT NULL,
  normalized   TEXT NOT NULL,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (location_id, normalized)
);
CREATE TABLE IF NOT EXISTS location_address_votes (
  address_id  UUID NOT NULL REFERENCES location_addresses(id) ON DELETE CASCADE,
  device_id   TEXT NOT NULL,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (address_id, device_id)
);

-- Move existing location addresses into the new table (safe to run again).
INSERT INTO location_addresses (location_id, address, normalized, user_id)
SELECT id, address, lower(trim(address)), created_by FROM locations
WHERE address IS NOT NULL AND trim(address) <> ''
ON CONFLICT DO NOTHING;
INSERT INTO location_address_votes (address_id, device_id, user_id)
SELECT id, 'author:' || id, user_id FROM location_addresses
ON CONFLICT DO NOTHING;

-- Admin, feedback and takedown requests
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS taken_down_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS feedback (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  message     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS takedown_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id  UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  note         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS takedown_pending_idx ON takedown_requests (location_id, user_id) WHERE status = 'pending';

ALTER TABLE takedown_requests ADD COLUMN IF NOT EXISTS owner_confirmed BOOLEAN NOT NULL DEFAULT false;

-- Country / state / city reference data (imported once from src/data/geo.json; source: dr5hn/countries-states-cities-database, ODbL).
CREATE TABLE IF NOT EXISTS geo_countries (
  id    INT PRIMARY KEY,
  iso2  TEXT NOT NULL,
  name  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS geo_states (
  id          INT PRIMARY KEY,
  country_id  INT NOT NULL REFERENCES geo_countries(id),
  name        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS geo_cities (
  id          INT PRIMARY KEY,
  state_id    INT NOT NULL REFERENCES geo_states(id),
  country_id  INT NOT NULL REFERENCES geo_countries(id),
  name        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS geo_states_country_idx ON geo_states (country_id, name);
CREATE INDEX IF NOT EXISTS geo_cities_state_idx ON geo_cities (state_id, name);

-- A user's default region (set on first visit, editable in profile).
ALTER TABLE users ADD COLUMN IF NOT EXISTS country_id INT REFERENCES geo_countries(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS state_id INT REFERENCES geo_states(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS city_id INT REFERENCES geo_cities(id);

-- A location's region. Set when the location is created; corrected together with its address.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS country_id INT REFERENCES geo_countries(id);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS state_id INT REFERENCES geo_states(id);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS city_id INT REFERENCES geo_cities(id);
CREATE INDEX IF NOT EXISTS locations_city_idx ON locations (city_id);

-- A name is unique per region, not worldwide: "Starbucks" in Bandung and in Jakarta are two locations.
ALTER TABLE locations DROP CONSTRAINT IF EXISTS locations_normalized_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS locations_name_region_idx ON locations (normalized_name, COALESCE(country_id, 0), COALESCE(state_id, 0), COALESCE(city_id, 0));

-- An address suggestion can carry a region too: the address and region are corrected together.
-- The location's region follows the top-voted suggestion (see syncLocationRegion in routes.js).
ALTER TABLE location_addresses ADD COLUMN IF NOT EXISTS country_id INT REFERENCES geo_countries(id);
ALTER TABLE location_addresses ADD COLUMN IF NOT EXISTS state_id INT REFERENCES geo_states(id);
ALTER TABLE location_addresses ADD COLUMN IF NOT EXISTS city_id INT REFERENCES geo_cities(id);
ALTER TABLE location_addresses DROP CONSTRAINT IF EXISTS location_addresses_location_id_normalized_key;
CREATE UNIQUE INDEX IF NOT EXISTS location_addresses_dedupe_idx ON location_addresses (location_id, normalized, COALESCE(country_id, 0), COALESCE(state_id, 0), COALESCE(city_id, 0));

-- Moderation: banned users' posts are hidden from others; reports on posts.
ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS post_reports (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  reason       TEXT NOT NULL,
  note         TEXT,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dismissed')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ,
  UNIQUE (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_reports_status_idx ON post_reports (status, created_at);
-- Same username, saved on the report when its post is deleted (so the admin still sees it).
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_username_enc TEXT;

-- Reports on user accounts (reviewed in the Admin panel).
CREATE TABLE IF NOT EXISTS user_reports (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reported_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id            UUID REFERENCES users(id) ON DELETE SET NULL,
  reason             TEXT NOT NULL,
  note               TEXT,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dismissed')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at         TIMESTAMPTZ,
  UNIQUE (reported_user_id, user_id)
);

-- Players a user has blocked. Their posts are hidden from the blocker only.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

-- Read flags for the admin inbox (mark as read; actions mark items as read too).
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE takedown_requests ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Reports survive deleted posts: the post link is cleared and the details are kept.
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_ssid TEXT;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_location TEXT;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_author TEXT;
ALTER TABLE post_reports ALTER COLUMN post_id DROP NOT NULL;
ALTER TABLE post_reports DROP CONSTRAINT IF EXISTS post_reports_post_id_fkey;
ALTER TABLE post_reports ADD CONSTRAINT post_reports_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE SET NULL;

-- Report cards keep their links and the password after the post is deleted.
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_location_id UUID;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_author_id UUID;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS snap_password_enc TEXT;

-- Admin-controlled settings (one row per key). The ads row decides which ad types the Android app may show.
CREATE TABLE IF NOT EXISTS app_settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);
INSERT INTO app_settings (key, value) VALUES ('ads', '{"native": false, "interstitial": true}')
  ON CONFLICT (key) DO NOTHING;

-- A Google account never keeps a device id: the device belongs to the guest it started as. Older rows are cleared here.
UPDATE users SET device_id = NULL WHERE auth_type = 'google' AND device_id IS NOT NULL;


-- One vote per account per post, on top of one per device (a device id can be made up, an account cannot vote twice).
-- Older double votes are removed first: the newest vote of each account stays. Author votes ('author:...') are separate.
DELETE FROM votes v USING votes newer
WHERE v.post_id = newer.post_id AND v.user_id = newer.user_id
  AND v.device_id NOT LIKE 'author:%' AND newer.device_id NOT LIKE 'author:%'
  AND (v.created_at, v.id) < (newer.created_at, newer.id);
CREATE UNIQUE INDEX IF NOT EXISTS votes_post_user_idx ON votes (post_id, user_id) WHERE user_id IS NOT NULL AND device_id NOT LIKE 'author:%';

-- How people get online: 'wpa' (password), 'open' (no password), 'portal' (login page after joining),
-- 'enterprise' (username and password asked by the phone).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS security TEXT NOT NULL DEFAULT 'wpa';
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_security_check;
ALTER TABLE posts ADD CONSTRAINT posts_security_check CHECK (security IN ('wpa', 'open', 'portal', 'enterprise'));

-- When the network details were last edited. NULL means never. Votes start again at that moment.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ;
