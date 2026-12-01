CREATE TABLE IF NOT EXISTS chapter_reactions (
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_slug TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reaction TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, chapter_slug, user_id, reaction)
);

CREATE INDEX IF NOT EXISTS idx_chapter_reactions_lookup
    ON chapter_reactions (project_id, chapter_slug);

CREATE TABLE IF NOT EXISTS telegram_subscriptions (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    chat_id TEXT NOT NULL DEFAULT '',
    bind_code TEXT UNIQUE NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
