-- Personal Top-6 Favorite Showcase with 1-line reader notes (Steam / Letterboxd style)
CREATE TABLE IF NOT EXISTS user_showcase_entries (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    personal_note TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_showcase_user_pos ON user_showcase_entries(user_id, position);
