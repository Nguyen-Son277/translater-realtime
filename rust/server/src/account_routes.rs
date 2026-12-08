//! Sessions remain compatible with existing browser cookies and Argon2 hashes.
use crate::{AppState, realtime};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::Engine;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
pub(super) type E = (StatusCode, Json<Value>);
pub(super) type R<T> = Result<T, E>;
pub(super) fn err(s: u16, m: &str) -> E {
    (StatusCode::from_u16(s).unwrap(), Json(json!({"detail":m})))
}
pub(super) fn sql(_: rusqlite::Error) -> E {
    err(500, "database_unavailable")
}
fn conflict(e: rusqlite::Error) -> E {
    if e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation) {
        err(409, "Tên đăng nhập hoặc email đã được sử dụng.")
    } else {
        sql(e)
    }
}
pub(super) fn invalid() -> E {
    err(422, "Thông tin không hợp lệ.")
}
pub(super) fn length(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.chars().count())
}
fn username(s: &str) -> R<String> {
    let s = s.trim().to_ascii_lowercase();
    if !length(&s, 3, 32)
        || !s
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_.-".contains(&c))
    {
        Err(invalid())
    } else {
        Ok(s)
    }
}
fn email(s: &str) -> R<String> {
    let s = s.trim().to_lowercase();
    let Some((local, domain)) = s.rsplit_once('@') else {
        return Err(invalid());
    };
    if s.len() > 254
        || local.is_empty()
        || local.len() > 64
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
        || local
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "@(),:;<>[]\"".contains(c))
        || !domain.contains('.')
        || !domain.split('.').all(|v| {
            !v.is_empty()
                && v.len() <= 63
                && !v.starts_with('-')
                && !v.ends_with('-')
                && v.chars().all(|c| c.is_alphanumeric() || c == '-')
        })
    {
        return Err(invalid());
    }
    Ok(s)
}
fn secure() -> bool {
    std::env::var("COOKIE_SECURE")
        .is_ok_and(|s| matches!(s.to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
}
fn cookie(token: &str, age: i64) -> String {
    format!(
        "songngu_session={token}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax{}",
        if secure() { "; Secure" } else { "" }
    )
}
pub(crate) struct IssuedSession {
    pub token: String,
    pub cookie: String,
    pub expires_at: String,
}
pub(crate) fn wants_bearer(h: &HeaderMap) -> bool {
    h.get("x-auth-mode")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("bearer"))
}
pub(crate) fn attach_session(
    code: StatusCode,
    mut body: Value,
    issued: IssuedSession,
    bearer: bool,
) -> Response {
    if bearer {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("session_token".into(), json!(issued.token));
            obj.insert("session_expires_at".into(), json!(issued.expires_at));
        }
        return (code, Json(body)).into_response();
    }
    let mut r = (code, Json(body)).into_response();
    r.headers_mut()
        .insert("set-cookie", issued.cookie.parse().unwrap());
    r
}
pub(crate) fn session(c: &Connection, id: &str) -> R<IssuedSession> {
    let t = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>());
    let days = std::env::var("SESSION_DAYS")
        .ok()
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(7)
        .clamp(1, 30);
    let exp = (chrono::Utc::now() + chrono::Duration::days(days)).naive_utc();
    c.execute(
        "INSERT INTO sessions(digest,user_id,expires_at) VALUES(?1,?2,?3)",
        params![hex::encode(Sha256::digest(&t)), id, exp],
    )
    .map_err(sql)?;
    Ok(IssuedSession {
        cookie: cookie(&t, days * 86400),
        expires_at: exp.and_utc().to_rfc3339(),
        token: t,
    })
}
pub(crate) fn profile(c: &Connection, id: &str) -> R<Value> {
    c.query_row("SELECT username,coalesce(nullif(name,''),username),email,is_guest,(is_admin AND NOT is_guest),must_change_password FROM users WHERE id=?1",[id],|r|Ok(json!({"id":id,"username":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,"email":r.get::<_,Option<String>>(2)?,"is_guest":r.get::<_,bool>(3)?,"is_admin":r.get::<_,bool>(4)?,"must_change_password":r.get::<_,bool>(5)?}))).optional().map_err(sql)?.ok_or_else(||err(404,"Không tìm thấy tài khoản."))
}
pub(crate) fn user(c: &Connection, h: &HeaderMap, account: bool) -> R<Value> {
    let u = profile(c, &realtime::user(c, &realtime::digest(h)?)?)?;
    if account && u["is_guest"] == true {
        return Err(err(
            403,
            "Tài khoản khách không được thực hiện thao tác này.",
        ));
    }
    Ok(u)
}
pub(super) async fn hash(p: String) -> R<String> {
    tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(p.as_bytes(), &SaltString::generate(&mut rand::rngs::OsRng))
            .map(|h| h.to_string())
            .map_err(|_| err(500, "password_hash_failed"))
    })
    .await
    .map_err(|_| err(500, "password_hash_failed"))?
}
async fn verify(p: String, h: String) -> R<bool> {
    tokio::task::spawn_blocking(move || {
        PasswordHash::new(&h)
            .is_ok_and(|h| Argon2::default().verify_password(p.as_bytes(), &h).is_ok())
    })
    .await
    .map_err(|_| err(500, "password_verification_failed"))
}
#[derive(Deserialize)]
struct Register {
    username: String,
    password: String,
    password_confirmation: String,
    name: String,
    email: String,
}
async fn register(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(v): Json<Register>,
) -> R<Response> {
    let name = v.name.trim();
    let un = username(&v.username)?;
    let em = email(&v.email)?;
    if !length(name, 1, 100)
        || !length(&v.password, 8, 128)
        || v.password != v.password_confirmation
    {
        return Err(invalid());
    }
    let pw = hash(v.password).await?;
    let mut c = s.db.lock().unwrap();
    let tx = c.transaction().map_err(sql)?;
    let id = uuid::Uuid::new_v4().to_string();
    tx.execute("INSERT INTO users(id,username,name,email,password_hash,created_at) VALUES(?1,?2,?3,?4,?5,CURRENT_TIMESTAMP)",params![id,un,name,em,pw]).map_err(conflict)?;
    let issued = session(&tx, &id)?;
    let u = profile(&tx, &id)?;
    tx.commit().map_err(sql)?;
    Ok(attach_session(
        StatusCode::CREATED,
        u,
        issued,
        wants_bearer(&h),
    ))
}
#[derive(Deserialize)]
struct Login {
    username: String,
    password: String,
}
async fn login(State(s): State<AppState>, h: HeaderMap, Json(v): Json<Login>) -> R<Response> {
    let un = username(&v.username)?;
    if !length(&v.password, 8, 128) {
        return Err(invalid());
    }
    let record =
        s.db.lock()
            .unwrap()
            .query_row(
                "SELECT id,password_hash FROM users WHERE username=?1 AND NOT is_guest",
                [un],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(sql)?;
    let bad = || err(401, "Tên đăng nhập hoặc mật khẩu chưa đúng.");
    let Some((id, pwh)) = record else {
        hash(v.password).await?;
        return Err(bad());
    };
    if !verify(v.password, pwh.clone()).await? {
        return Err(bad());
    }
    let mut c = s.db.lock().unwrap();
    let tx = c.transaction().map_err(sql)?;
    let active = tx
        .query_row(
            "SELECT is_active FROM users WHERE id=?1 AND password_hash=?2",
            params![id, pwh],
            |r| r.get::<_, bool>(0),
        )
        .optional()
        .map_err(sql)?
        .ok_or_else(bad)?;
    if !active {
        return Err(err(
            403,
            "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.",
        ));
    }
    let issued = session(&tx, &id)?;
    let u = profile(&tx, &id)?;
    tx.commit().map_err(sql)?;
    Ok(attach_session(
        StatusCode::OK,
        u,
        issued,
        wants_bearer(&h),
    ))
}
async fn me(State(s): State<AppState>, h: HeaderMap) -> R<Json<Value>> {
    Ok(Json(user(&s.db.lock().unwrap(), &h, false)?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Email {
    email: String,
}
async fn update(State(s): State<AppState>, h: HeaderMap, Json(v): Json<Email>) -> R<Json<Value>> {
    let em = email(&v.email)?;
    let c = s.db.lock().unwrap();
    let u = user(&c, &h, true)?;
    let id = u["id"].as_str().unwrap();
    c.execute("UPDATE users SET email=?1 WHERE id=?2", [&em, id])
        .map_err(conflict)?;
    Ok(Json(profile(&c, id)?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    current_password: String,
    new_password: String,
    new_password_confirmation: String,
}
async fn password(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(v): Json<Change>,
) -> R<Json<Value>> {
    if !length(&v.current_password, 8, 128)
        || !length(&v.new_password, 8, 128)
        || v.new_password != v.new_password_confirmation
        || v.new_password == v.current_password
    {
        return Err(invalid());
    }
    let digest = realtime::digest(&h)?;
    let (id, old) = {
        let c = s.db.lock().unwrap();
        let u = user(&c, &h, true)?;
        let id = u["id"].as_str().unwrap().to_owned();
        let old = c
            .query_row("SELECT password_hash FROM users WHERE id=?1", [&id], |r| {
                r.get::<_, String>(0)
            })
            .map_err(sql)?;
        (id, old)
    };
    if !verify(v.current_password, old.clone()).await? {
        return Err(err(403, "Mật khẩu hiện tại chưa đúng."));
    }
    let pw = hash(v.new_password).await?;
    let mut c = s.db.lock().unwrap();
    let tx = c.transaction().map_err(sql)?;
    realtime::user(&tx, &digest)?;
    if tx.execute("UPDATE users SET password_hash=?1,must_change_password=0 WHERE id=?2 AND password_hash=?3 AND is_active",params![pw,id,old]).map_err(sql)?!=1{return Err(err(401,"Vui lòng đăng nhập để tiếp tục."))}
    tx.execute(
        "DELETE FROM sessions WHERE user_id=?1 AND digest<>?2",
        [&id, &digest],
    )
    .map_err(sql)?;
    let u = profile(&tx, &id)?;
    tx.commit().map_err(sql)?;
    s.realtime.close_user_except(&id, &digest);
    Ok(Json(u))
}
async fn logout(State(s): State<AppState>, h: HeaderMap) -> R<Response> {
    if let Ok(d) = realtime::digest(&h) {
        s.db.lock()
            .unwrap()
            .execute("DELETE FROM sessions WHERE digest=?1", [&d])
            .map_err(sql)?;
        s.realtime.close_session(&d)
    }
    let mut r = StatusCode::NO_CONTENT.into_response();
    if !wants_bearer(&h) {
        r.headers_mut()
            .insert("set-cookie", cookie("", 0).parse().unwrap());
    }
    Ok(r)
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/register", post(register))
        .route("/api/auth/login", post(login))
        .route("/api/auth/me", get(me).patch(update))
        .route("/api/auth/password", post(password))
        .route("/api/auth/logout", post(logout))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use std::sync::{Arc, Mutex};

    async fn json_body(res: Response) -> Value {
        let bytes = to_bytes(res.into_body(), 1024 * 64).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn bearer_and_cookie_sessions_lifecycle() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::migrations::upgrade(&mut c).unwrap();
        let s = AppState {
            db: Arc::new(Mutex::new(c)),
            realtime: Default::default(),
        };

        // 1. Register with X-Auth-Mode: bearer returns token & no Set-Cookie.
        let mut bearer_req = HeaderMap::new();
        bearer_req.insert("x-auth-mode", "bearer".parse().unwrap());
        let reg = register(
            State(s.clone()),
            bearer_req.clone(),
            Json(Register {
                username: "mobileuser".into(),
                password: "password-123".into(),
                password_confirmation: "password-123".into(),
                name: "Mobile User".into(),
                email: "mobile@example.com".into(),
            }),
        )
        .await
        .unwrap();
        assert_eq!(reg.status(), StatusCode::CREATED);
        assert!(reg.headers().get("set-cookie").is_none());
        let reg_body = json_body(reg).await;
        let mobile_token = reg_body["session_token"].as_str().unwrap().to_owned();
        assert!(!mobile_token.is_empty());
        assert!(reg_body["session_expires_at"].as_str().unwrap().ends_with("+00:00"));

        // 2. Login without X-Auth-Mode returns Set-Cookie and never exposes session_token.
        let web_login = login(
            State(s.clone()),
            HeaderMap::new(),
            Json(Login {
                username: "mobileuser".into(),
                password: "password-123".into(),
            }),
        )
        .await
        .unwrap();
        assert_eq!(web_login.status(), StatusCode::OK);
        let web_cookie = web_login.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        let web_body = json_body(web_login).await;
        assert!(web_body.get("session_token").is_none());
        assert!(web_body.get("session_expires_at").is_none());

        // 3. Bearer token authenticates /me and /password (preserving current session, revoking web session).
        let mut mobile_auth = HeaderMap::new();
        mobile_auth.insert(
            "authorization",
            format!("Bearer {mobile_token}").parse().unwrap(),
        );
        let mut web_auth = HeaderMap::new();
        web_auth.insert("cookie", web_cookie.parse().unwrap());

        assert_eq!(
            me(State(s.clone()), mobile_auth.clone()).await.unwrap().0["username"],
            "mobileuser"
        );
        assert_eq!(
            me(State(s.clone()), web_auth.clone()).await.unwrap().0["username"],
            "mobileuser"
        );

        let _ = password(
            State(s.clone()),
            mobile_auth.clone(),
            Json(Change {
                current_password: "password-123".into(),
                new_password: "new-password-456".into(),
                new_password_confirmation: "new-password-456".into(),
            }),
        )
        .await
        .unwrap();
        assert_eq!(
            me(State(s.clone()), mobile_auth.clone()).await.unwrap().0["username"],
            "mobileuser"
        );
        assert_eq!(
            me(State(s.clone()), web_auth).await.unwrap_err().0,
            StatusCode::UNAUTHORIZED
        );

        // 4. Logout with Bearer revokes session and omits Set-Cookie when X-Auth-Mode: bearer is set.
        let mut logout_headers = mobile_auth.clone();
        logout_headers.insert("x-auth-mode", "bearer".parse().unwrap());
        let out = logout(State(s.clone()), logout_headers).await.unwrap();
        assert_eq!(out.status(), StatusCode::NO_CONTENT);
        assert!(out.headers().get("set-cookie").is_none());
        assert_eq!(
            me(State(s.clone()), mobile_auth).await.unwrap_err().0,
            StatusCode::UNAUTHORIZED
        );
    }
}
