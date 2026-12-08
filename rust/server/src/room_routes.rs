//! HTTP room lifecycle. Invitation claim and guest allocation commit together.
use crate::{AppState, realtime};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use uuid::Uuid;
type Error = (StatusCode, Json<Value>);
type R<T> = Result<T, Error>;
fn err(s: u16, m: &str) -> Error {
    (StatusCode::from_u16(s).unwrap(), Json(json!({"detail":m})))
}
fn sql(_: rusqlite::Error) -> Error {
    err(500, "database_unavailable")
}
fn uid(db: &Connection, h: &HeaderMap) -> R<String> {
    realtime::user(db, &realtime::digest(h)?)
}
fn account(db: &Connection, h: &HeaderMap) -> R<String> {
    let u = uid(db, h)?;
    if db
        .query_row("SELECT is_guest FROM users WHERE id=?1", [&u], |r| {
            r.get::<_, bool>(0)
        })
        .map_err(sql)?
    {
        return Err(err(
            403,
            "Tài khoản khách không được thực hiện thao tác này.",
        ));
    }
    Ok(u)
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
fn token() -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}
async fn list(State(s): State<AppState>, h: HeaderMap) -> R<Json<Value>> {
    let db = s.db.lock().unwrap();
    let u = uid(&db, &h)?;
    let ids=db.prepare("SELECT r.id FROM rooms r JOIN memberships m ON m.room_id=r.id WHERE m.user_id=?1 ORDER BY r.updated_at DESC").map_err(sql)?.query_map([&u],|r|r.get::<_,String>(0)).map_err(sql)?.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)?;
    Ok(Json(Value::Array(
        ids.iter()
            .map(|r| realtime::room(&db, r, &u))
            .collect::<R<Vec<_>>>()?,
    )))
}
#[derive(Deserialize)]
struct Create {
    title: Option<String>,
    mode: Option<String>,
    language_a: Option<String>,
    language_b: Option<String>,
}
async fn create(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(v): Json<Create>,
) -> R<(StatusCode, Json<Value>)> {
    let mut db = s.db.lock().unwrap();
    let u = account(&db, &h)?;
    let tx = db.transaction().map_err(sql)?;
    let title = v.title.as_deref().unwrap_or("").trim();
    let mode = v.mode.as_deref().unwrap_or("shared");
    let a = v.language_a.as_deref().unwrap_or("vi");
    let b = v.language_b.as_deref().unwrap_or("en");
    let langs = ["en", "vi", "ja", "de", "es", "fr", "zh", "ko"];
    if title.chars().count() > 100
        || !matches!(mode, "shared" | "remote")
        || !langs.contains(&a)
        || !langs.contains(&b)
        || a == b
    {
        return Err(err(422, "Thông tin phòng không hợp lệ."));
    }
    let rid = id();
    tx.execute("INSERT INTO rooms(id,owner_id,title,mode,language_a,language_b,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",params![rid,u,if title.is_empty(){"Cuộc trò chuyện mới"}else{title},mode,a,b]).map_err(sql)?;
    tx.execute(
        "INSERT INTO memberships(id,room_id,user_id,side) VALUES(?1,?2,?3,'A')",
        params![id(), rid, u],
    )
    .map_err(sql)?;
    let r = realtime::room(&tx, &rid, &u)?;
    tx.commit().map_err(sql)?;
    Ok((StatusCode::CREATED, Json(r)))
}
async fn read(State(s): State<AppState>, Path(r): Path<String>, h: HeaderMap) -> R<Json<Value>> {
    let db = s.db.lock().unwrap();
    Ok(Json(realtime::room(&db, &r, &uid(&db, &h)?)?))
}
async fn delete(State(s): State<AppState>, Path(r): Path<String>, h: HeaderMap) -> R<StatusCode> {
    let db = s.db.lock().unwrap();
    let u = account(&db, &h)?;
    if realtime::room(&db, &r, &u)?["owner_id"] != u {
        return Err(err(403, "Chỉ chủ phòng được xóa cuộc hội thoại."));
    }
    db.execute("DELETE FROM rooms WHERE id=?1", [&r])
        .map_err(sql)?;
    s.realtime.broadcast(&r, json!({"type":"room.deleted"}));
    s.realtime.close_room(&r);
    Ok(StatusCode::NO_CONTENT)
}
async fn invite(State(s): State<AppState>, Path(r): Path<String>, h: HeaderMap) -> R<Json<Value>> {
    let db = s.db.lock().unwrap();
    let u = account(&db, &h)?;
    let room = realtime::room(&db, &r, &u)?;
    if room["owner_id"] != u || room["mode"] != "remote" {
        return Err(err(403, "Chỉ chủ phòng hai điện thoại có thể tạo lời mời."));
    }
    if room["members"].as_array().unwrap().len() > 1 {
        return Err(err(409, "Phòng đã có đủ hai người."));
    }
    let t = token();
    let exp = (chrono::Utc::now() + chrono::Duration::days(1)).naive_utc();
    db.execute(
        "UPDATE rooms SET invite_digest=?1,invite_expires_at=?2 WHERE id=?3",
        params![hex::encode(Sha256::digest(&t)), exp, r],
    )
    .map_err(sql)?;
    Ok(Json(
        json!({"token":t,"expires_at":exp.and_utc().to_rfc3339()}),
    ))
}
async fn join(State(s): State<AppState>, h: HeaderMap, Json(v): Json<Value>) -> R<Response> {
    let t = v["token"]
        .as_str()
        .filter(|v| (20..=100).contains(&v.len()))
        .ok_or_else(|| err(422, "Mã mời không hợp lệ."))?;
    let mut db = s.db.lock().unwrap();
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let digest = hex::encode(Sha256::digest(t));
    let r=tx.query_row("SELECT id FROM rooms WHERE mode='remote' AND invite_digest=?1 AND julianday(invite_expires_at)>julianday('now')",[digest],|r|r.get::<_,String>(0)).optional().map_err(sql)?.ok_or_else(||err(404,"Lời mời không hợp lệ hoặc đã hết hạn. Hãy xin liên kết mới."))?;
    let existing = uid(&tx, &h).ok();
    if let Some(u) = &existing
        && let Ok(room) = realtime::room(&tx, &r, u)
    {
        return Ok(Json(room).into_response());
    }
    let mut issued = None;
    let u = match existing {
        Some(u) => u,
        None => {
            let u = id();
            tx.execute("INSERT INTO users(id,username,name,password_hash,is_guest,created_at) VALUES(?1,?2,'Khách','!guest',1,CURRENT_TIMESTAMP)",params![u,format!("guest_{}",&Uuid::new_v4().simple().to_string()[..26])]).map_err(sql)?;
            issued = Some(crate::account_routes::session(&tx, &u)?);
            u
        }
    };
    tx.execute(
        "INSERT INTO memberships(id,room_id,user_id,side) VALUES(?1,?2,?3,'B')",
        params![id(), r, u],
    )
    .map_err(|_| err(409, "Phòng đã có đủ hai người."))?;
    tx.execute(
        "UPDATE rooms SET invite_digest=NULL,invite_expires_at=NULL WHERE id=?1",
        [&r],
    )
    .map_err(sql)?;
    let room = realtime::room(&tx, &r, &u)?;
    tx.commit().map_err(sql)?;
    s.realtime
        .broadcast(&r, json!({"type":"room.members","members":room["members"]}));
    let response = if let Some(s) = issued {
        crate::account_routes::attach_session(
            StatusCode::OK,
            room,
            s,
            crate::account_routes::wants_bearer(&h),
        )
    } else {
        Json(room).into_response()
    };
    Ok(response)
}
#[derive(Deserialize)]
struct Page {
    before: Option<i64>,
    limit: Option<i64>,
}
async fn history(
    State(s): State<AppState>,
    Path(r): Path<String>,
    h: HeaderMap,
    Query(q): Query<Page>,
) -> R<Json<Value>> {
    let db = s.db.lock().unwrap();
    realtime::room(&db, &r, &uid(&db, &h)?)?;
    let l = q.limit.unwrap_or(50);
    if !(1..=100).contains(&l) || q.before.is_some_and(|n| n < 1) {
        return Err(err(422, "Invalid page"));
    }
    let mut rows=db.prepare(&format!("SELECT {} FROM messages WHERE room_id=?1 AND (?2 IS NULL OR sequence<?2) ORDER BY sequence DESC LIMIT ?3",realtime::COLS)).map_err(sql)?.query_map(params![r,q.before,l+1],realtime::row).map_err(sql)?.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)?;
    let more = rows.len() > l as usize;
    rows.truncate(l as usize);
    rows.reverse();
    Ok(Json(json!({"messages":rows,"has_more":more})))
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/rooms", get(list).post(create))
        .route("/api/rooms/join", post(join))
        .route("/api/rooms/{id}", get(read).delete(delete))
        .route("/api/rooms/{id}/invite", post(invite))
        .route("/api/rooms/{id}/messages", get(history))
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
    async fn guest_and_member_join_with_bearer_mode() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::migrations::upgrade(&mut c).unwrap();
        let make_user = |c: &Connection, id: &str| {
            c.execute(
                "INSERT INTO users(id,username,name,password_hash,created_at) VALUES(?1,?1,?1,'fixture',CURRENT_TIMESTAMP)",
                [id],
            )
            .unwrap();
            let issued = crate::account_routes::session(c, id).unwrap();
            let mut h = HeaderMap::new();
            h.insert(
                "authorization",
                format!("Bearer {}", issued.token).parse().unwrap(),
            );
            h
        };
        let owner = make_user(&c, "owner");
        let existing_member = make_user(&c, "peer");
        let s = AppState {
            db: Arc::new(Mutex::new(c)),
            realtime: Default::default(),
        };

        // Guest joins room 1 with X-Auth-Mode: bearer.
        let r1 = create(
            State(s.clone()),
            owner.clone(),
            Json(Create {
                title: Some("Remote 1".into()),
                mode: Some("remote".into()),
                language_a: Some("vi".into()),
                language_b: Some("en".into()),
            }),
        )
        .await
        .unwrap()
        .1
        .0;
        let rid1 = r1["id"].as_str().unwrap().to_owned();
        let inv1 = invite(State(s.clone()), Path(rid1.clone()), owner.clone())
            .await
            .unwrap()
            .0;
        let mut guest_req = HeaderMap::new();
        guest_req.insert("x-auth-mode", "bearer".parse().unwrap());
        let joined = join(
            State(s.clone()),
            guest_req,
            Json(json!({"token": inv1["token"]})),
        )
        .await
        .unwrap();
        assert_eq!(joined.status(), StatusCode::OK);
        assert!(joined.headers().get("set-cookie").is_none());
        let joined_body = json_body(joined).await;
        assert_eq!(joined_body["side"], "B");
        let guest_token = joined_body["session_token"].as_str().unwrap().to_owned();
        assert!(joined_body["session_expires_at"].as_str().is_some());

        // Guest bearer token can read the invited room, but cannot create rooms.
        let mut guest_auth = HeaderMap::new();
        guest_auth.insert(
            "authorization",
            format!("Bearer {guest_token}").parse().unwrap(),
        );
        assert_eq!(
            read(State(s.clone()), Path(rid1), guest_auth.clone())
                .await
                .unwrap()
                .0["side"],
            "B"
        );
        assert_eq!(
            create(
                State(s.clone()),
                guest_auth,
                Json(Create {
                    title: None,
                    mode: None,
                    language_a: None,
                    language_b: None,
                }),
            )
            .await
            .unwrap_err()
            .0,
            StatusCode::FORBIDDEN
        );

        // Authenticated bearer user joins room 2 without creating a new guest session.
        let r2 = create(
            State(s.clone()),
            owner.clone(),
            Json(Create {
                title: Some("Remote 2".into()),
                mode: Some("remote".into()),
                language_a: Some("vi".into()),
                language_b: Some("en".into()),
            }),
        )
        .await
        .unwrap()
        .1
        .0;
        let rid2 = r2["id"].as_str().unwrap().to_owned();
        let inv2 = invite(State(s.clone()), Path(rid2), owner)
            .await
            .unwrap()
            .0;
        let mut peer_join = existing_member.clone();
        peer_join.insert("x-auth-mode", "bearer".parse().unwrap());
        let joined2 = join(
            State(s.clone()),
            peer_join,
            Json(json!({"token": inv2["token"]})),
        )
        .await
        .unwrap();
        assert!(joined2.headers().get("set-cookie").is_none());
        let joined2_body = json_body(joined2).await;
        assert_eq!(joined2_body["side"], "B");
        assert!(joined2_body.get("session_token").is_none());
    }
}
