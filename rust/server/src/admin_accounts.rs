//! Administrator account lifecycle. Revocations update the database first and
//! disconnect matching live clients only after the transaction commits.
use crate::{
    AppState,
    account_routes::{R, err, hash, invalid, length, profile, sql, user},
    realtime,
};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch, post},
};
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Value, json};
pub(crate) fn admin(c: &Connection, h: &HeaderMap) -> R<()> {
    if user(c, h, false)?["is_admin"] == true {
        Ok(())
    } else {
        Err(err(403, "Bạn không có quyền quản trị."))
    }
}
fn full(c: &Connection, id: &str) -> R<Value> {
    let mut u = profile(c, id)?;
    let (active,created,sessions,rooms)=c.query_row("SELECT is_active,created_at,(SELECT count(*) FROM sessions WHERE user_id=u.id AND julianday(expires_at)>julianday('now')),(SELECT count(*) FROM memberships WHERE user_id=u.id) FROM users u WHERE u.id=?1",[id],|r|Ok((r.get::<_,bool>(0)?,r.get::<_,String>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?))).map_err(sql)?;
    u["is_active"] = json!(active);
    u["created_at"] = json!(format!("{}Z", created.replace(' ', "T")));
    u["session_count"] = json!(sessions);
    u["room_count"] = json!(rooms);
    Ok(u)
}
fn target(c: &Connection, h: &HeaderMap, id: &str) -> R<Value> {
    admin(c, h)?;
    let u = profile(c, id)?;
    if u["is_admin"] == true {
        return Err(err(403, "Không thể thao tác trên tài khoản quản trị."));
    }
    Ok(u)
}
#[derive(Deserialize)]
struct List {
    page: Option<i64>,
    page_size: Option<i64>,
    status: Option<String>,
    role: Option<String>,
    query: Option<String>,
}
async fn list(State(s): State<AppState>, h: HeaderMap, Query(q): Query<List>) -> R<Json<Value>> {
    let c = s.db.lock().unwrap();
    admin(&c, &h)?;
    let page = q.page.unwrap_or(1);
    let size = q.page_size.unwrap_or(25);
    let status = q.status.as_deref().unwrap_or("all");
    let role = q.role.as_deref().unwrap_or("all");
    let query = q.query.as_deref().unwrap_or("").trim().to_lowercase();
    if page < 1
        || !(1..=100).contains(&size)
        || !matches!(status, "all" | "active" | "locked")
        || !matches!(role, "all" | "admin" | "guest" | "user")
        || query.chars().count() > 100
    {
        return Err(invalid());
    }
    let from = "FROM users WHERE (?1='all' OR is_active=(?1='active')) AND (?2='all' OR (?2='admin' AND is_admin AND NOT is_guest) OR (?2='guest' AND is_guest) OR (?2='user' AND NOT is_admin AND NOT is_guest)) AND (instr(lower(username),?3)>0 OR instr(lower(name),?3)>0 OR instr(lower(email),?3)>0)";
    let total = c
        .query_row(
            &format!("SELECT count(*) {from}"),
            params![status, role, query],
            |r| r.get::<_, i64>(0),
        )
        .map_err(sql)?;
    let ids = c
        .prepare(&format!(
            "SELECT id {from} ORDER BY created_at DESC,username LIMIT ?4 OFFSET ?5"
        ))
        .map_err(sql)?
        .query_map(
            params![status, role, query, size, (page - 1).saturating_mul(size)],
            |r| r.get::<_, String>(0),
        )
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    let items = ids.iter().map(|id| full(&c, id)).collect::<R<Vec<_>>>()?;
    Ok(Json(
        json!({"items":items,"total":total,"page_size":size,"page":page}),
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Status {
    is_active: bool,
}
async fn status(
    State(s): State<AppState>,
    Path(id): Path<String>,
    h: HeaderMap,
    Json(v): Json<Status>,
) -> R<Json<Value>> {
    let mut c = s.db.lock().unwrap();
    let t = c.transaction().map_err(sql)?;
    target(&t, &h, &id)?;
    t.execute(
        "UPDATE users SET is_active=?1 WHERE id=?2",
        params![v.is_active, id],
    )
    .map_err(sql)?;
    if !v.is_active {
        t.execute("DELETE FROM sessions WHERE user_id=?1", [&id])
            .map_err(sql)?;
    }
    let u = full(&t, &id)?;
    t.commit().map_err(sql)?;
    if !v.is_active {
        s.realtime.close_user(&id)
    }
    Ok(Json(u))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reset {
    new_password: String,
    new_password_confirmation: String,
}
async fn reset(
    State(s): State<AppState>,
    Path(id): Path<String>,
    h: HeaderMap,
    Json(v): Json<Reset>,
) -> R<Json<Value>> {
    if !length(&v.new_password, 8, 128) || v.new_password != v.new_password_confirmation {
        return Err(invalid());
    }
    if target(&s.db.lock().unwrap(), &h, &id)?["is_guest"] == true {
        return Err(err(409, "Tài khoản khách không có mật khẩu."));
    }
    let pw = hash(v.new_password).await?;
    let mut c = s.db.lock().unwrap();
    let t = c.transaction().map_err(sql)?;
    target(&t, &h, &id)?;
    t.execute(
        "UPDATE users SET password_hash=?1,must_change_password=1 WHERE id=?2",
        [&pw, &id],
    )
    .map_err(sql)?;
    t.execute("DELETE FROM sessions WHERE user_id=?1", [&id])
        .map_err(sql)?;
    let u = full(&t, &id)?;
    t.commit().map_err(sql)?;
    s.realtime.close_user(&id);
    Ok(Json(u))
}
async fn delete(State(s): State<AppState>, Path(id): Path<String>, h: HeaderMap) -> R<StatusCode> {
    let mut c = s.db.lock().unwrap();
    let tx = c.transaction().map_err(sql)?;
    target(&tx, &h, &id)?;
    let rooms=tx.prepare("SELECT r.id,r.owner_id FROM rooms r JOIN memberships m ON m.room_id=r.id WHERE m.user_id=?1").map_err(sql)?.query_map([&id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).map_err(sql)?.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)?;
    tx.execute("DELETE FROM users WHERE id=?1", [&id])
        .map_err(sql)?;
    tx.commit().map_err(sql)?;
    s.realtime.close_user(&id);
    for (r, owner) in rooms {
        if owner == id {
            s.realtime.broadcast(&r, json!({"type":"room.deleted"}));
            s.realtime.close_room(&r)
        } else {
            let room = realtime::room(&c, &r, &owner)?;
            s.realtime
                .broadcast(&r, json!({"type":"room.members","members":room["members"]}))
        }
    }
    Ok(StatusCode::NO_CONTENT)
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/accounts", get(list))
        .route("/api/admin/accounts/{id}", patch(status).delete(delete))
        .route("/api/admin/accounts/{id}/password", post(reset))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[tokio::test]
    async fn lock_and_reset_revoke_sessions_and_protect_admin() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::migrations::upgrade(&mut c).unwrap();
        let make = |id, is_admin| {
            c.execute("INSERT INTO users(id,username,name,password_hash,is_admin,created_at) VALUES(?1,?1,?1,'fixture',?2,CURRENT_TIMESTAMP)", params![id,is_admin]).unwrap();
            let cookie = crate::account_routes::session(&c, id).unwrap().cookie;
            let mut h = HeaderMap::new();
            h.insert("cookie", cookie.split(';').next().unwrap().parse().unwrap());
            h
        };
        let admin = make("admin", true);
        let member = make("member", false);
        let s = AppState {
            db: Arc::new(Mutex::new(c)),
            realtime: Default::default(),
        };
        let change = |id: &str, h, active| {
            status(
                State(s.clone()),
                Path(id.to_owned()),
                h,
                Json(Status { is_active: active }),
            )
        };
        assert_eq!(
            change("member", member.clone(), false).await.unwrap_err().0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            change("admin", admin.clone(), false).await.unwrap_err().0,
            StatusCode::FORBIDDEN
        );
        let locked = change("member", admin.clone(), false).await.unwrap().0;
        assert_eq!(locked["is_active"], false);
        assert_eq!(locked["session_count"], 0);
        let _ = change("member", admin.clone(), true).await.unwrap();
        assert_eq!(
            user(&s.db.lock().unwrap(), &member, false).unwrap_err().0,
            StatusCode::UNAUTHORIZED
        );
        let new_pw = "different-password";
        let u = reset(
            State(s.clone()),
            Path("member".to_owned()),
            admin.clone(),
            Json(Reset {
                new_password: new_pw.into(),
                new_password_confirmation: new_pw.into(),
            }),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(u["must_change_password"], true);
        assert_eq!(
            delete(State(s.clone()), Path("member".to_owned()), admin)
                .await
                .unwrap(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            profile(&s.db.lock().unwrap(), "member").unwrap_err().0,
            StatusCode::NOT_FOUND
        );
    }
}
