mod asr;
mod audio;
mod gateway;
pub(crate) use gateway::test_saved_settings;
mod socket;
use crate::AppState;
pub use asr::{init, status as speech_status};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Value, json};
pub use socket::Hub;
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;
type Error = (StatusCode, Json<Value>);
type Api<T> = Result<T, Error>;
fn err(n: u16, msg: &str) -> Error {
    (
        StatusCode::from_u16(n).unwrap(),
        Json(json!({"detail":msg})),
    )
}
fn db_err(_: rusqlite::Error) -> Error {
    err(500, "Không thể truy cập cơ sở dữ liệu.")
}
fn envnum(k: &str, d: usize, min: usize, max: usize) -> usize {
    std::env::var(k)
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(d)
        .clamp(min, max)
}
pub(crate) fn digest(h: &HeaderMap) -> Api<String> {
    use sha2::{Digest, Sha256};
    let token = if let Some(auth) = h.get("authorization") {
        let raw = auth
            .to_str()
            .ok()
            .map(str::trim)
            .ok_or_else(|| err(401, "Vui lòng đăng nhập để tiếp tục."))?;
        let (scheme, value) = raw
            .split_once(char::is_whitespace)
            .ok_or_else(|| err(401, "Vui lòng đăng nhập để tiếp tục."))?;
        let value = value.trim();
        if !scheme.eq_ignore_ascii_case("bearer")
            || value.is_empty()
            || value.chars().any(char::is_whitespace)
        {
            return Err(err(401, "Vui lòng đăng nhập để tiếp tục."));
        }
        value
    } else {
        h.get("cookie")
            .and_then(|v| v.to_str().ok())
            .and_then(|c| {
                c.split(';')
                    .map(str::trim)
                    .find_map(|p| p.strip_prefix("songngu_session="))
            })
            .filter(|s| !s.is_empty())
            .ok_or_else(|| err(401, "Vui lòng đăng nhập để tiếp tục."))?
    };
    Ok(hex::encode(Sha256::digest(token)))
}
pub(crate) fn user(db: &Connection, d: &str) -> Api<String> {
    db.query_row("SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=?1 AND julianday(s.expires_at)>julianday('now') AND u.is_active",[d],|r|r.get(0)).optional().map_err(db_err)?.ok_or_else(||err(401,"Vui lòng đăng nhập để tiếp tục."))
}
pub(crate) const COLS: &str = "id,sequence,room_id,author_id,client_message_id,source,speaker,source_language,target_language,text,translation,status,error_code,version,created_at,updated_at";
fn iso(s: String) -> String {
    format!("{}Z", s.replace(' ', "T").trim_end_matches('Z'))
}
pub(crate) fn row(r: &Row) -> rusqlite::Result<Value> {
    let mut o = serde_json::Map::new();
    for (i, k) in COLS.split(',').enumerate() {
        o.insert(
            k.to_owned(),
            match k {
                "sequence" | "version" => json!(r.get::<_, i64>(i)?),
                "created_at" | "updated_at" => json!(iso(r.get(i)?)),
                _ => json!(r.get::<_, Option<String>>(i)?),
            },
        );
    }
    Ok(Value::Object(o))
}
fn message(db: &Connection, id: &str) -> rusqlite::Result<Value> {
    db.query_row(
        &format!("SELECT {COLS} FROM messages WHERE id=?1"),
        [id],
        row,
    )
}
pub(crate) fn room(db: &Connection, id: &str, uid: &str) -> Api<Value> {
    let mut v=db.query_row("SELECT r.title,r.mode,r.language_a,r.language_b,r.owner_id,m.side,r.created_at,r.updated_at FROM rooms r JOIN memberships m ON m.room_id=r.id WHERE r.id=?1 AND m.user_id=?2",[id,uid],|r|Ok(json!({"id":id,"title":r.get::<_,String>(0)?,"mode":r.get::<_,String>(1)?,"language_a":r.get::<_,String>(2)?,"language_b":r.get::<_,String>(3)?,"owner_id":r.get::<_,String>(4)?,"side":r.get::<_,String>(5)?,"created_at":iso(r.get(6)?),"updated_at":iso(r.get(7)?)}))).optional().map_err(db_err)?.ok_or_else(||err(404,"Không tìm thấy cuộc hội thoại."))?;
    let mut st=db.prepare("SELECT m.side,u.username,coalesce(nullif(u.name,''),u.username) FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.room_id=?1 ORDER BY m.side").map_err(db_err)?;
    v["members"]=Value::Array(st.query_map([id],|r|Ok(json!({"side":r.get::<_,String>(0)?,"username":r.get::<_,String>(1)?,"name":r.get::<_,String>(2)?}))).map_err(db_err)?.collect::<rusqlite::Result<_>>().map_err(db_err)?);
    Ok(v)
}
fn direction<'a>(room: &'a Value, side: Option<&str>) -> (Option<&'a str>, Option<&'a str>) {
    match side {
        Some("A") => (room["language_a"].as_str(), room["language_b"].as_str()),
        Some("B") => (room["language_b"].as_str(), room["language_a"].as_str()),
        _ => (None, None),
    }
}
fn submit(s: &AppState, rid: &str, auth: &str, v: &Value, voice: bool) -> Api<Value> {
    let mut db = s.db.lock().unwrap();
    let tx = db.transaction().map_err(db_err)?;
    let uid = user(&tx, auth)?;
    let r = room(&tx, rid, &uid)?;
    let id = v["client_message_id"]
        .as_str()
        .filter(|s| (8..=100).contains(&s.chars().count()))
        .ok_or_else(|| err(422, "Mã câu không hợp lệ."))?;
    let text = v["text"]
        .as_str()
        .filter(|s| voice || s.chars().count() <= 4000)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| err(422, "Nội dung không hợp lệ."))?;
    let mut side = v["speaker"].as_str();
    if !v["speaker"].is_null() && !matches!(side, Some("A" | "B")) {
        return Err(err(422, "Người nói không hợp lệ."));
    }
    if r["mode"] == "remote" {
        if side.is_some() && side != r["side"].as_str() {
            return Err(err(403, "Bạn chỉ có thể gửi lời của mình."));
        }
        side = r["side"].as_str();
    } else if !voice && side.is_none() {
        return Err(err(422, "Vui lòng chọn người A hoặc B."));
    }
    let source = if voice { "voice" } else { "text" };
    if let Some(old)=tx.query_row(&format!("SELECT {COLS} FROM messages WHERE room_id=?1 AND author_id=?2 AND client_message_id=?3"),params![rid,uid,id],row).optional().map_err(db_err)?{if old["text"]!=text||old["source"]!=source||(!voice&&old["speaker"].as_str()!=side){return Err(err(409,"Mã câu đã được sử dụng cho nội dung khác."))}return Ok(old)}
    let mid = Uuid::new_v4().to_string();
    let (src, dst) = direction(&r, side);
    let now = chrono::Utc::now().naive_utc().to_string();
    tx.execute("INSERT INTO messages(id,room_id,author_id,client_message_id,source,speaker,source_language,target_language,text,status,version,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,1,?11,?11)",params![mid,rid,uid,id,source,side,src,dst,text,if side.is_some(){"pending"}else{"needs_speaker"},now]).map_err(db_err)?;
    tx.execute(
        "UPDATE rooms SET updated_at=?1 WHERE id=?2",
        params![now, rid],
    )
    .map_err(db_err)?;
    let m = message(&tx, &mid).map_err(db_err)?;
    tx.commit().map_err(db_err)?;
    drop(db);
    send_message(s, rid, &m);
    Ok(m)
}
fn send_message(s: &AppState, rid: &str, m: &Value) {
    s.realtime
        .broadcast(rid, json!({"type":"message.upsert","message":m}));
    if m["status"] == "pending" {
        gateway::enqueue(s.clone(), m.clone());
    }
}
async fn new_message(
    State(s): State<AppState>,
    Path(rid): Path<String>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Api<(StatusCode, Json<Value>)> {
    Ok((
        StatusCode::CREATED,
        Json(submit(&s, &rid, &digest(&h)?, &v, false)?),
    ))
}
fn retry(s: &AppState, rid: &str, mid: &str, h: HeaderMap, side: Option<&str>) -> Api<Json<Value>> {
    let mut db = s.db.lock().unwrap();
    let tx = db.transaction().map_err(db_err)?;
    let uid = user(&tx, &digest(&h)?)?;
    let r = room(&tx, rid, &uid)?;
    let m = tx
        .query_row(
            &format!("SELECT {COLS} FROM messages WHERE room_id=?1 AND id=?2"),
            [rid, mid],
            row,
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err(404, "Không tìm thấy câu hội thoại."))?;
    if let Some(side) = side {
        if r["mode"] != "shared" {
            return Err(err(409, "Câu này đã xác định người nói."));
        }
        let reassignable = m["status"] == "needs_speaker"
            || (matches!(m["status"].as_str(), Some("translated" | "error"))
                && m["speaker"].as_str() != Some(side));
        if !reassignable {
            return Err(err(409, "Câu này đã xác định người nói."));
        }
        if m["author_id"] != uid {
            return Err(err(403, "Bạn không thể thay đổi câu này."));
        }
        let (src, dst) = direction(&r, Some(side));
        tx.execute(
            "UPDATE messages SET speaker=?1,source_language=?2,target_language=?3,translation=NULL WHERE id=?4",
            params![side, src, dst, mid],
        )
        .map_err(db_err)?;
    } else if m["status"] != "error" {
        return Ok(Json(m));
    }
    tx.execute("UPDATE messages SET status='pending', error_code=NULL,version=version+1,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1",[mid]).map_err(db_err)?;
    let updated = message(&tx, mid).map_err(db_err)?;
    tx.commit().map_err(db_err)?;
    drop(db);
    send_message(s, rid, &updated);
    Ok(Json(updated))
}
async fn retry_message(
    State(s): State<AppState>,
    Path((r, m)): Path<(String, String)>,
    h: HeaderMap,
) -> Api<Json<Value>> {
    retry(&s, &r, &m, h, None)
}
async fn speaker(
    State(s): State<AppState>,
    Path((r, m)): Path<(String, String)>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Api<Json<Value>> {
    let side = v["speaker"]
        .as_str()
        .filter(|s| matches!(*s, "A" | "B"))
        .ok_or_else(|| err(422, "Người nói không hợp lệ."))?;
    retry(&s, &r, &m, h, Some(side))
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/rooms/{id}/messages", post(new_message))
        .route("/api/rooms/{id}/messages/{mid}/retry", post(retry_message))
        .route("/api/rooms/{id}/messages/{mid}/speaker", post(speaker))
        .route("/ws/rooms/{id}", get(socket::upgrade))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    fn digest_supports_bearer_and_cookie_with_strict_precedence() {
        let expected = |token: &str| hex::encode(Sha256::digest(token));

        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer mobile-token-123".parse().unwrap());
        assert_eq!(digest(&h).unwrap(), expected("mobile-token-123"));

        let mut h = HeaderMap::new();
        h.insert("authorization", "bearer   lower-token".parse().unwrap());
        assert_eq!(digest(&h).unwrap(), expected("lower-token"));

        // Authorization takes precedence over Cookie.
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer preferred".parse().unwrap());
        h.insert("cookie", "songngu_session=fallback".parse().unwrap());
        assert_eq!(digest(&h).unwrap(), expected("preferred"));

        // Malformed Authorization must reject instead of falling back to Cookie.
        for bad in ["Basic abc", "Bearer", "Bearer   ", "Bearer two parts"] {
            let mut h = HeaderMap::new();
            h.insert("authorization", bad.parse().unwrap());
            h.insert("cookie", "songngu_session=fallback".parse().unwrap());
            assert_eq!(digest(&h).unwrap_err().0, StatusCode::UNAUTHORIZED, "{bad}");
        }

        // Absent Authorization still reads the browser session cookie.
        let mut h = HeaderMap::new();
        h.insert("cookie", "other=1; songngu_session=web-cookie".parse().unwrap());
        assert_eq!(digest(&h).unwrap(), expected("web-cookie"));
    }
}
