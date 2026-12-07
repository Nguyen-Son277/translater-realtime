//! Initialize the database before exposing the listener. Bootstrap credentials
//! are only consulted if no durable, non-guest administrator exists.
use anyhow::{Context, Result, ensure};
use argon2::{Argon2, PasswordHasher, password_hash::SaltString};
use rusqlite::{Connection, OptionalExtension, params};
use std::{env, time::Duration};
const SUPPORT: &str = "Ủng hộ admin phát triển ứng dụng mobile và đưa ứng dụng lên Google Play (CH Play) và App Store. Mọi sự ủng hộ đều giúp duy trì và cải thiện Transqora. Xin cảm ơn bạn!";
pub fn open(path: &str) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(30))?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;")?;
    crate::migrations::upgrade(&mut db)?;
    let tx = db.transaction()?;
    tx.execute("INSERT OR IGNORE INTO support_settings(id,content,updated_at) VALUES(1,?1,CURRENT_TIMESTAMP)",[SUPPORT])?;
    if !tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM users WHERE is_admin AND NOT is_guest)",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        let get = |a, b| env::var(a).or_else(|_| env::var(b)).unwrap_or_default();
        let username = get("BOOTSTRAP_ADMIN_USERNAME", "ADMIN_USERNAME")
            .trim()
            .to_ascii_lowercase();
        ensure!(
            (3..=32).contains(&username.len())
                && username
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_.-".contains(&c)),
            "A valid ADMIN_USERNAME is required during initial setup"
        );
        let existing = tx
            .query_row(
                "SELECT is_guest FROM users WHERE username=?1",
                [&username],
                |r| r.get::<_, bool>(0),
            )
            .optional()?;
        match existing {
            Some(true) => anyhow::bail!("A guest cannot be promoted"),
            Some(false) => {
                tx.execute("UPDATE users SET is_admin=1 WHERE username=?1", [username])?;
            }
            None => {
                let pw = get("BOOTSTRAP_ADMIN_PASSWORD", "ADMIN_PASSWORD");
                ensure!(
                    (8..=128).contains(&pw.chars().count()),
                    "A valid ADMIN_PASSWORD is required during initial setup"
                );
                let name =
                    env::var("BOOTSTRAP_ADMIN_NAME").unwrap_or_else(|_| "Administrator".into());
                ensure!(
                    (1..=100).contains(&name.trim().chars().count()),
                    "Invalid bootstrap administrator name"
                );
                let salt = SaltString::generate(&mut rand::rngs::OsRng);
                let hash = Argon2::default()
                    .hash_password(pw.as_bytes(), &salt)
                    .ok()
                    .context("password hashing failed")?
                    .to_string();
                let email = env::var("BOOTSTRAP_ADMIN_EMAIL")
                    .ok()
                    .map(|s| s.trim().to_lowercase())
                    .filter(|s| !s.is_empty());
                if let Some(v) = &email {
                    ensure!(
                        v.len() <= 254 && v.contains('@') && !v.chars().any(char::is_whitespace),
                        "Invalid bootstrap administrator email"
                    );
                }
                tx.execute("INSERT INTO users(id,username,name,email,password_hash,is_admin,created_at) VALUES(?1,?2,?3,?4,?5,1,CURRENT_TIMESTAMP)",params![uuid::Uuid::new_v4().to_string(),username,name.trim(),email,hash])?;
            }
        }
    }
    tx.commit()?;
    Ok(db)
}
