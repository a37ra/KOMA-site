use chrono::{DateTime, Duration, Utc};
use uuid::Uuid;

use crate::models::{NotificationDto, SocialLinks, UserPublic};
use crate::repo::{DbPool, RepoError};

#[derive(sqlx::FromRow)]
struct TextUserRow {
    id: String,
    username: String,
    email: String,
    password_hash: Option<String>,
    display_name: String,
    bio: String,
    avatar_url: Option<String>,
    banner_url: Option<String>,
    social_links_json: String,
    is_admin: i64,
    is_root: i64,
    is_banned: i64,
    ban_reason: String,
    followers_count: i64,
    created_at: String,
}

fn parse_user_row(r: TextUserRow) -> Result<(UserPublic, Option<String>), RepoError> {
    let user = UserPublic {
        id: Uuid::parse_str(&r.id)?,
        username: r.username,
        email: r.email,
        display_name: r.display_name,
        bio: r.bio,
        avatar_url: r.avatar_url,
        banner_url: r.banner_url,
        social_links: serde_json::from_str(&r.social_links_json).unwrap_or_default(),
        is_admin: r.is_admin != 0,
        is_root: r.is_root != 0,
        is_banned: r.is_banned != 0,
        ban_reason: r.ban_reason,
        followers_count: r.followers_count,
        created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
    };
    Ok((user, r.password_hash))
}

const SQLITE_USER_SELECT: &str = "SELECT u.id, u.username, u.email, u.password_hash, u.display_name, u.bio, u.avatar_url, u.banner_url, u.social_links_json, u.is_admin, COALESCE(u.is_root, 0) AS is_root, COALESCE(u.is_banned, 0) AS is_banned, COALESCE(u.ban_reason, '') AS ban_reason, (SELECT COUNT(*) FROM author_follows f WHERE f.author_id = u.id) AS followers_count, u.created_at FROM users u";

const PG_USER_SELECT: &str = "SELECT u.id::text AS id, u.username, u.email, u.password_hash, u.display_name, u.bio, u.avatar_url, u.banner_url, u.social_links_json::text AS social_links_json, CASE WHEN u.is_admin THEN 1::bigint ELSE 0::bigint END AS is_admin, CASE WHEN COALESCE(u.is_root, FALSE) THEN 1::bigint ELSE 0::bigint END AS is_root, CASE WHEN COALESCE(u.is_banned, FALSE) THEN 1::bigint ELSE 0::bigint END AS is_banned, COALESCE(u.ban_reason, '') AS ban_reason, (SELECT COUNT(*)::bigint FROM author_follows f WHERE f.author_id = u.id) AS followers_count, to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM users u";

pub async fn get_user_by_username(
    pool: &DbPool,
    username: &str,
) -> Result<Option<UserPublic>, RepoError> {
    let clean = username.trim().to_lowercase();
    let row: Option<TextUserRow> = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_as(&format!("{SQLITE_USER_SELECT} WHERE lower(u.username) = ?"))
                .bind(&clean)
                .fetch_optional(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_as(&format!("{PG_USER_SELECT} WHERE lower(u.username) = $1"))
                .bind(&clean)
                .fetch_optional(p)
                .await?
        }
    };
    Ok(row.map(parse_user_row).transpose()?.map(|(u, _)| u))
}

pub async fn get_user_by_id(pool: &DbPool, id: Uuid) -> Result<Option<UserPublic>, RepoError> {
    let row: Option<TextUserRow> = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_as(&format!("{SQLITE_USER_SELECT} WHERE u.id = ?"))
                .bind(id.to_string())
                .fetch_optional(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_as(&format!("{PG_USER_SELECT} WHERE u.id = $1"))
                .bind(id)
                .fetch_optional(p)
                .await?
        }
    };
    Ok(row.map(parse_user_row).transpose()?.map(|(u, _)| u))
}

pub async fn find_user_for_login(
    pool: &DbPool,
    login_or_email: &str,
) -> Result<Option<(UserPublic, Option<String>)>, RepoError> {
    let clean = login_or_email.trim().trim_start_matches('@').to_lowercase();
    let row: Option<TextUserRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(&format!(
            "{SQLITE_USER_SELECT} WHERE lower(u.username) = ? OR lower(u.email) = ?"
        ))
        .bind(&clean)
        .bind(&clean)
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(&format!(
            "{PG_USER_SELECT} WHERE lower(u.username) = $1 OR lower(u.email) = $1"
        ))
        .bind(&clean)
        .fetch_optional(p)
        .await?,
    };
    row.map(parse_user_row).transpose()
}

#[allow(clippy::too_many_arguments)]
pub async fn create_user(
    pool: &DbPool,
    id: Uuid,
    username: &str,
    email: &str,
    password_hash: Option<&str>,
    display_name: &str,
    bio: &str,
    avatar_url: Option<&str>,
    banner_url: Option<&str>,
    social_links: &SocialLinks,
    is_admin: bool,
) -> Result<UserPublic, RepoError> {
    let now = Utc::now();
    let now_str = now.to_rfc3339();
    let links_json = serde_json::to_string(social_links)?;
    let uname = username.trim().to_lowercase();
    let em = email.trim().to_lowercase();

    let res = match pool {
        DbPool::Sqlite(s) => sqlx::query(
            "INSERT INTO users (id, username, email, password_hash, display_name, bio, avatar_url, banner_url, social_links_json, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id.to_string())
        .bind(&uname)
        .bind(&em)
        .bind(password_hash)
        .bind(display_name)
        .bind(bio)
        .bind(avatar_url)
        .bind(banner_url)
        .bind(&links_json)
        .bind(if is_admin { 1_i64 } else { 0_i64 })
        .bind(&now_str)
        .bind(&now_str)
        .execute(s)
        .await
        .map(|_| ()),
        DbPool::Postgres(p) => sqlx::query(
            "INSERT INTO users (id, username, email, password_hash, display_name, bio, avatar_url, banner_url, social_links_json, is_admin) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)",
        )
        .bind(id)
        .bind(&uname)
        .bind(&em)
        .bind(password_hash)
        .bind(display_name)
        .bind(bio)
        .bind(avatar_url)
        .bind(banner_url)
        .bind(&links_json)
        .bind(is_admin)
        .execute(p)
        .await
        .map(|_| ()),
    };

    if let Err(sqlx::Error::Database(db_err)) = &res {
        if db_err.is_unique_violation() {
            return Err(RepoError::Conflict(
                "Имя пользователя или e-mail уже заняты.".to_string(),
            ));
        }
    }
    res?;

    Ok(UserPublic {
        id,
        username: uname,
        email: em,
        display_name: display_name.to_string(),
        bio: bio.to_string(),
        avatar_url: avatar_url.map(|s| s.to_string()),
        banner_url: banner_url.map(|s| s.to_string()),
        social_links: social_links.clone(),
        is_admin,
        is_root: false,
        is_banned: false,
        ban_reason: String::new(),
        followers_count: 0,
        created_at: now,
    })
}

pub async fn upsert_oauth_user(
    pool: &DbPool,
    provider: &str,
    provider_user_id: &str,
    provider_username: &str,
    email_hint: &str,
    display_name: &str,
) -> Result<UserPublic, RepoError> {
    // 1. Check existing oauth_accounts link
    let existing_uid: Option<String> = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?",
        )
        .bind(provider)
        .bind(provider_user_id)
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT user_id::text FROM oauth_accounts WHERE provider = $1 AND provider_user_id = $2",
        )
        .bind(provider)
        .bind(provider_user_id)
        .fetch_optional(p)
        .await?,
    };

    if let Some(uid_str) = existing_uid {
        if let Ok(uid) = Uuid::parse_str(&uid_str) {
            if let Some(user) = get_user_by_id(pool, uid).await? {
                return Ok(user);
            }
        }
    }

    // 2. Check existing user by email_hint so OAuth seamlessly merges into existing account
    let user = if let Some((existing_user, _)) = find_user_for_login(pool, email_hint).await? {
        existing_user
    } else {
        let base_uname: String = provider_username
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect::<String>()
            .to_lowercase();
        let candidate = if base_uname.len() >= 3 {
            base_uname
        } else {
            format!("{provider}_reader")
        };
        let unique_uname = if get_user_by_username(pool, &candidate).await?.is_some() {
            format!("{}_{}", candidate, &Uuid::new_v4().to_string()[..4])
        } else {
            candidate
        };
        create_user(
            pool,
            Uuid::new_v4(),
            &unique_uname,
            email_hint,
            None,
            display_name,
            "Читатель и исследователь интерактивных историй KOMA.",
            None,
            None,
            &SocialLinks::default(),
            false,
        )
        .await?
    };

    let oa_id = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, provider_username, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(provider, provider_user_id) DO NOTHING",
            )
            .bind(oa_id.to_string())
            .bind(user.id.to_string())
            .bind(provider)
            .bind(provider_user_id)
            .bind(provider_username)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, provider_username) VALUES ($1, $2, $3, $4, $5) ON CONFLICT(provider, provider_user_id) DO NOTHING",
            )
            .bind(oa_id)
            .bind(user.id)
            .bind(provider)
            .bind(provider_user_id)
            .bind(provider_username)
            .execute(p)
            .await?;
        }
    }

    Ok(user)
}

pub async fn create_session(
    pool: &DbPool,
    token_hash: &str,
    user_id: Uuid,
    user_agent: &str,
    ttl_days: i64,
) -> Result<(), RepoError> {
    let now = Utc::now();
    let expires = now + Duration::days(ttl_days);
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO auth_sessions (token_hash, user_id, user_agent, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(token_hash)
            .bind(user_id.to_string())
            .bind(user_agent)
            .bind(expires.to_rfc3339())
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO auth_sessions (token_hash, user_id, user_agent, expires_at) VALUES ($1, $2, $3, $4)",
            )
            .bind(token_hash)
            .bind(user_id)
            .bind(user_agent)
            .bind(expires)
            .execute(p)
            .await?;
        }
    }
    Ok(())
}

pub async fn get_user_by_session_hash(
    pool: &DbPool,
    token_hash: &str,
) -> Result<Option<UserPublic>, RepoError> {
    let now = Utc::now();
    let row: Option<TextUserRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(&format!(
            "{SQLITE_USER_SELECT} INNER JOIN auth_sessions s ON s.user_id = u.id WHERE s.token_hash = ? AND s.expires_at > ?"
        ))
        .bind(token_hash)
        .bind(now.to_rfc3339())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(&format!(
            "{PG_USER_SELECT} INNER JOIN auth_sessions s ON s.user_id = u.id WHERE s.token_hash = $1 AND s.expires_at > $2"
        ))
        .bind(token_hash)
        .bind(now)
        .fetch_optional(p)
        .await?,
    };
    let Some((user, _)) = row.map(parse_user_row).transpose()? else {
        return Ok(None);
    };
    if user.is_banned {
        let _ = delete_session(pool, token_hash).await;
        return Ok(None);
    }
    Ok(Some(user))
}

pub async fn delete_session(pool: &DbPool, token_hash: &str) -> Result<(), RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM auth_sessions WHERE token_hash = ?")
                .bind(token_hash)
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM auth_sessions WHERE token_hash = $1")
                .bind(token_hash)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

pub async fn delete_all_user_sessions(pool: &DbPool, user_id: Uuid) -> Result<u64, RepoError> {
    let affected = match pool {
        DbPool::Sqlite(s) => sqlx::query("DELETE FROM auth_sessions WHERE user_id = ?")
            .bind(user_id.to_string())
            .execute(s)
            .await?
            .rows_affected(),
        DbPool::Postgres(p) => sqlx::query("DELETE FROM auth_sessions WHERE user_id = $1")
            .bind(user_id)
            .execute(p)
            .await?
            .rows_affected(),
    };
    Ok(affected)
}

pub async fn delete_other_user_sessions(
    pool: &DbPool,
    user_id: Uuid,
    keep_token_hash: Option<&str>,
) -> Result<u64, RepoError> {
    let Some(keep) = keep_token_hash else {
        return delete_all_user_sessions(pool, user_id).await;
    };
    let affected = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?")
                .bind(user_id.to_string())
                .bind(keep)
                .execute(s)
                .await?
                .rows_affected()
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM auth_sessions WHERE user_id = $1 AND token_hash != $2")
                .bind(user_id)
                .bind(keep)
                .execute(p)
                .await?
                .rows_affected()
        }
    };
    Ok(affected)
}

pub async fn update_user_password(
    pool: &DbPool,
    user_id: Uuid,
    new_password_hash: &str,
) -> Result<(), RepoError> {
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
                .bind(new_password_hash)
                .bind(&now_str)
                .bind(user_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2")
                .bind(new_password_hash)
                .bind(user_id)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

pub async fn update_user_profile(
    pool: &DbPool,
    user_id: Uuid,
    display_name: Option<String>,
    bio: Option<String>,
    avatar_url: Option<String>,
    banner_url: Option<String>,
    social_links: Option<SocialLinks>,
) -> Result<Option<UserPublic>, RepoError> {
    let Some(existing) = get_user_by_id(pool, user_id).await? else {
        return Ok(None);
    };
    let next_name = display_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.display_name);
    let next_bio = bio.unwrap_or(existing.bio);
    let next_avatar = match avatar_url {
        Some(s) if s.trim().is_empty() => None,
        Some(s) => Some(s),
        None => existing.avatar_url,
    };
    let next_banner = match banner_url {
        Some(s) if s.trim().is_empty() => None,
        Some(s) => Some(s),
        None => existing.banner_url,
    };
    let next_links = social_links.unwrap_or(existing.social_links);
    let links_json = serde_json::to_string(&next_links)?;
    let now_str = Utc::now().to_rfc3339();

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "UPDATE users SET display_name = ?, bio = ?, avatar_url = ?, banner_url = ?, social_links_json = ?, updated_at = ? WHERE id = ?",
            )
            .bind(&next_name)
            .bind(&next_bio)
            .bind(&next_avatar)
            .bind(&next_banner)
            .bind(&links_json)
            .bind(&now_str)
            .bind(user_id.to_string())
            .execute(s)
            .await?;

            sqlx::query("UPDATE projects SET author_name = ? WHERE author_id = ?")
                .bind(&next_name)
                .bind(user_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "UPDATE users SET display_name = $1, bio = $2, avatar_url = $3, banner_url = $4, social_links_json = $5::jsonb, updated_at = NOW() WHERE id = $6",
            )
            .bind(&next_name)
            .bind(&next_bio)
            .bind(&next_avatar)
            .bind(&next_banner)
            .bind(&links_json)
            .bind(user_id)
            .execute(p)
            .await?;

            sqlx::query("UPDATE projects SET author_name = $1 WHERE author_id = $2")
                .bind(&next_name)
                .bind(user_id)
                .execute(p)
                .await?;
        }
    }

    get_user_by_id(pool, user_id).await
}

pub async fn is_following_author(
    pool: &DbPool,
    follower_id: Uuid,
    author_id: Uuid,
) -> Result<bool, RepoError> {
    let count: i64 = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM author_follows WHERE follower_id = ? AND author_id = ?",
        )
        .bind(follower_id.to_string())
        .bind(author_id.to_string())
        .fetch_one(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM author_follows WHERE follower_id = $1 AND author_id = $2",
        )
        .bind(follower_id)
        .bind(author_id)
        .fetch_one(p)
        .await?,
    };
    Ok(count > 0)
}

pub async fn toggle_follow_author(
    pool: &DbPool,
    follower_id: Uuid,
    author_id: Uuid,
) -> Result<bool, RepoError> {
    if is_following_author(pool, follower_id, author_id).await? {
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query("DELETE FROM author_follows WHERE follower_id = ? AND author_id = ?")
                    .bind(follower_id.to_string())
                    .bind(author_id.to_string())
                    .execute(s)
                    .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query("DELETE FROM author_follows WHERE follower_id = $1 AND author_id = $2")
                    .bind(follower_id)
                    .bind(author_id)
                    .execute(p)
                    .await?;
            }
        }
        Ok(false)
    } else {
        let now_str = Utc::now().to_rfc3339();
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query(
                    "INSERT INTO author_follows (follower_id, author_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                )
                .bind(follower_id.to_string())
                .bind(author_id.to_string())
                .bind(&now_str)
                .execute(s)
                .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query(
                    "INSERT INTO author_follows (follower_id, author_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                )
                .bind(follower_id)
                .bind(author_id)
                .execute(p)
                .await?;
            }
        }
        Ok(true)
    }
}

pub async fn notify_author_followers(
    pool: &DbPool,
    author_id: Uuid,
    kind: &str,
    title: &str,
    body: &str,
    link_url: &str,
) -> Result<(), RepoError> {
    let follower_ids: Vec<String> = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT follower_id FROM author_follows WHERE author_id = ?")
                .bind(author_id.to_string())
                .fetch_all(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT follower_id::text FROM author_follows WHERE author_id = $1")
                .bind(author_id)
                .fetch_all(p)
                .await?
        }
    };

    let now_str = Utc::now().to_rfc3339();
    let mut parsed_followers = Vec::new();
    for fid_str in follower_ids {
        let Ok(fid) = Uuid::parse_str(&fid_str) else {
            continue;
        };
        parsed_followers.push(fid);
        let nid = Uuid::new_v4();
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query(
                    "INSERT INTO notifications (id, user_id, kind, title, body, link_url, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
                )
                .bind(nid.to_string())
                .bind(fid.to_string())
                .bind(kind)
                .bind(title)
                .bind(body)
                .bind(link_url)
                .bind(&now_str)
                .execute(s)
                .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query(
                    "INSERT INTO notifications (id, user_id, kind, title, body, link_url, is_read) VALUES ($1, $2, $3, $4, $5, $6, FALSE)",
                )
                .bind(nid)
                .bind(fid)
                .bind(kind)
                .bind(title)
                .bind(body)
                .bind(link_url)
                .execute(p)
                .await?;
            }
        }
    }
    crate::db_incubator::dispatch_telegram_to_users(
        pool,
        &parsed_followers,
        &format!("📖 {title}\n{body}"),
        link_url,
    )
    .await;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct TextNotifRow {
    id: String,
    kind: String,
    title: String,
    body: String,
    link_url: String,
    is_read: i64,
    created_at: String,
}

pub async fn list_notifications(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<Vec<NotificationDto>, RepoError> {
    let rows: Vec<TextNotifRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT id, kind, title, body, link_url, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT id::text AS id, kind, title, body, link_url, CASE WHEN is_read THEN 1::bigint ELSE 0::bigint END AS is_read, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(NotificationDto {
                id: Uuid::parse_str(&r.id)?,
                kind: r.kind,
                title: r.title,
                body: r.body,
                link_url: r.link_url,
                is_read: r.is_read != 0,
                created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

pub async fn mark_all_notifications_read(pool: &DbPool, user_id: Uuid) -> Result<(), RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("UPDATE notifications SET is_read = 1 WHERE user_id = ?")
                .bind(user_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("UPDATE notifications SET is_read = TRUE WHERE user_id = $1")
                .bind(user_id)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

pub async fn notify_user(
    pool: &DbPool,
    user_id: Uuid,
    kind: &str,
    title: &str,
    body: &str,
    link_url: &str,
) -> Result<(), RepoError> {
    let nid = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO notifications (id, user_id, kind, title, body, link_url, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
            )
            .bind(nid.to_string())
            .bind(user_id.to_string())
            .bind(kind)
            .bind(title)
            .bind(body)
            .bind(link_url)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO notifications (id, user_id, kind, title, body, link_url, is_read) VALUES ($1, $2, $3, $4, $5, $6, FALSE)",
            )
            .bind(nid)
            .bind(user_id)
            .bind(kind)
            .bind(title)
            .bind(body)
            .bind(link_url)
            .execute(p)
            .await?;
        }
    }
    Ok(())
}

pub async fn notify_all_admins(
    pool: &DbPool,
    kind: &str,
    title: &str,
    body: &str,
    link_url: &str,
) -> Result<(), RepoError> {
    let admin_ids: Vec<String> = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT id FROM users WHERE is_admin = 1")
                .fetch_all(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT id::text FROM users WHERE is_admin = TRUE")
                .fetch_all(p)
                .await?
        }
    };
    for id_str in admin_ids {
        if let Ok(uid) = Uuid::parse_str(&id_str) {
            let _ = notify_user(pool, uid, kind, title, body, link_url).await;
        }
    }
    Ok(())
}

pub async fn delete_user_account(pool: &DbPool, user_id: Uuid) -> Result<bool, RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            let uid = user_id.to_string();
            let _ = sqlx::query("DELETE FROM projects WHERE author_id = ?")
                .bind(&uid)
                .execute(s)
                .await?;
            let res = sqlx::query("DELETE FROM users WHERE id = ?")
                .bind(&uid)
                .execute(s)
                .await?;
            Ok(res.rows_affected() > 0)
        }
        DbPool::Postgres(p) => {
            let _ = sqlx::query("DELETE FROM projects WHERE author_id = $1")
                .bind(user_id)
                .execute(p)
                .await?;
            let res = sqlx::query("DELETE FROM users WHERE id = $1")
                .bind(user_id)
                .execute(p)
                .await?;
            Ok(res.rows_affected() > 0)
        }
    }
}
