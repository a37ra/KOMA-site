CREATE TABLE IF NOT EXISTS comic_jams (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    theme TEXT NOT NULL,
    tagline TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    rules_summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    page_limit_min INTEGER NOT NULL DEFAULT 8,
    page_limit_max INTEGER NOT NULL DEFAULT 16,
    allowed_formats_json TEXT NOT NULL DEFAULT '[]',
    prize_pool TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    host_username TEXT NOT NULL DEFAULT 'koma_studio',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comic_jams_status
    ON comic_jams (status, ends_at DESC);

CREATE TABLE IF NOT EXISTS jam_submissions (
    id TEXT PRIMARY KEY NOT NULL,
    jam_id TEXT NOT NULL REFERENCES comic_jams(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pitch_note TEXT NOT NULL DEFAULT '',
    votes_count INTEGER NOT NULL DEFAULT 0,
    is_winner INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE (jam_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_jam_submissions_jam
    ON jam_submissions (jam_id, votes_count DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS jam_submission_votes (
    submission_id TEXT NOT NULL REFERENCES jam_submissions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (submission_id, user_id)
);

CREATE TABLE IF NOT EXISTS collab_posts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    looking_for_role TEXT NOT NULL,
    author_specialty TEXT NOT NULL DEFAULT '',
    headline TEXT NOT NULL,
    pitch_synopsis TEXT NOT NULL,
    project_scale TEXT NOT NULL DEFAULT 'oneshot_jam',
    compensation TEXT NOT NULL DEFAULT 'enthusiasm',
    genres_json TEXT NOT NULL DEFAULT '[]',
    sample_images_json TEXT NOT NULL DEFAULT '[]',
    attached_slugs_json TEXT NOT NULL DEFAULT '[]',
    telegram_url TEXT NOT NULL DEFAULT '',
    discord_handle TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collab_posts_filter
    ON collab_posts (status, looking_for_role, created_at DESC);
