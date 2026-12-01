CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    banner_url TEXT,
    social_links_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    synopsis TEXT NOT NULL DEFAULT '',
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    author_username TEXT NOT NULL DEFAULT 'koma_studio',
    author_name TEXT NOT NULL DEFAULT 'KOMA Studio',
    primary_format TEXT NOT NULL,
    theme_preset TEXT NOT NULL DEFAULT 'midnight-berry',
    release_status TEXT NOT NULL DEFAULT 'ongoing',
    age_rating TEXT NOT NULL DEFAULT '12+',
    estimated_minutes INTEGER NOT NULL DEFAULT 15,
    tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    content_warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    likes_count INTEGER NOT NULL DEFAULT 0,
    views_count INTEGER NOT NULL DEFAULT 0,
    cover_url TEXT,
    cover_thumbhash TEXT,
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chapters (
    id UUID PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    chapter_number INTEGER NOT NULL,
    story_graph JSONB NOT NULL,
    draft_story_graph JSONB,
    validation_report JSONB NOT NULL,
    release_status TEXT NOT NULL DEFAULT 'published',
    publish_at TIMESTAMPTZ,
    preview_token TEXT NOT NULL DEFAULT '',
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_chapters_project_number
    ON chapters (project_id, chapter_number);

CREATE INDEX IF NOT EXISTS idx_chapters_graph_gin
    ON chapters USING GIN (story_graph);

CREATE TABLE IF NOT EXISTS media_assets (
    id UUID PRIMARY KEY,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    asset_kind TEXT NOT NULL DEFAULT 'image',
    audio_url TEXT,
    original_filename TEXT NOT NULL,
    original_width INTEGER NOT NULL,
    original_height INTEGER NOT NULL,
    tile_count INTEGER NOT NULL,
    manifest_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
