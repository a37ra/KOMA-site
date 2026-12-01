CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    banner_url TEXT,
    social_links_json TEXT NOT NULL DEFAULT '{}',
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    synopsis TEXT NOT NULL DEFAULT '',
    author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_username TEXT NOT NULL DEFAULT 'koma_studio',
    author_name TEXT NOT NULL DEFAULT 'KOMA Studio',
    primary_format TEXT NOT NULL,
    theme_preset TEXT NOT NULL DEFAULT 'midnight-berry',
    release_status TEXT NOT NULL DEFAULT 'ongoing',
    age_rating TEXT NOT NULL DEFAULT '12+',
    estimated_minutes INTEGER NOT NULL DEFAULT 15,
    tags_json TEXT NOT NULL DEFAULT '[]',
    content_warnings_json TEXT NOT NULL DEFAULT '[]',
    likes_count INTEGER NOT NULL DEFAULT 0,
    views_count INTEGER NOT NULL DEFAULT 0,
    cover_url TEXT,
    cover_thumbhash TEXT,
    is_featured INTEGER NOT NULL DEFAULT 0,
    is_published INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    chapter_number INTEGER NOT NULL,
    story_graph TEXT NOT NULL,
    draft_story_graph TEXT,
    validation_report TEXT NOT NULL,
    release_status TEXT NOT NULL DEFAULT 'published',
    publish_at TEXT,
    preview_token TEXT NOT NULL DEFAULT '',
    is_published INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (project_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_chapters_project_number
    ON chapters (project_id, chapter_number);

CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    asset_kind TEXT NOT NULL DEFAULT 'image',
    audio_url TEXT,
    original_filename TEXT NOT NULL,
    original_width INTEGER NOT NULL,
    original_height INTEGER NOT NULL,
    tile_count INTEGER NOT NULL,
    manifest_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
