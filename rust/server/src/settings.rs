//! Read the same encrypted singleton and revision counters as the Python backend.
use crate::AppState;
use anyhow::{Context, Result, ensure};
use axum::{
    Json, Router,
    extract::{Request, State},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use fernet::Fernet;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::env;

type HttpResult = std::result::Result<Json<Value>, (axum::http::StatusCode, Json<Value>)>;
fn err(status: u16, detail: &'static str) -> (axum::http::StatusCode, Json<Value>) {
    (
        axum::http::StatusCode::from_u16(status).unwrap(),
        Json(json!({"detail":detail})),
    )
}
fn internal<T>(_: T) -> (axum::http::StatusCode, Json<Value>) {
    err(500, "settings_unavailable")
}
fn invalid() -> (axum::http::StatusCode, Json<Value>) {
    err(422, "invalid_settings")
}
fn cipher() -> Result<Fernet> {
    Fernet::new(&env::var("SETTINGS_ENCRYPTION_KEY").unwrap_or_default())
        .context("SETTINGS_ENCRYPTION_KEY must be a valid Fernet key")
}
pub struct Gateway {
    pub base_url: String,
    pub model: String,
    pub api_key: String,
    revision: i64,
}
impl Gateway {
    fn public(&self) -> Value {
        json!({"base_url":self.base_url,"model":self.model,"api_key_configured":!self.api_key.is_empty(),"revision":self.revision,"configured":!self.base_url.is_empty()&&!self.model.is_empty()})
    }
    fn valid(&self) -> bool {
        let u = &self.base_url;
        let valid_url = u.is_empty()
            || (u.len() <= 2048
                && !u.contains(['?', '#', '\\'])
                && !u.chars().any(|c| c.is_control() || c.is_whitespace())
                && !u
                    .split_once("://")
                    .map(|(_, r)| r.split('/').next().unwrap_or("").contains('@'))
                    .unwrap_or(true)
                && url::Url::parse(u).is_ok_and(|v| {
                    matches!(v.scheme(), "http" | "https")
                        && v.host().is_some()
                        && v.port() != Some(0)
                }));
        valid_url
            && self.model.chars().count() <= 200
            && self.api_key.len() <= 8192
            && !self.api_key.contains(['\n', '\r', '\0'])
    }
}
pub fn gateway(db: &Connection) -> Result<Gateway> {
    let (base_url, model, encrypted, revision): (String, String, Option<String>, i64) = db
        .query_row(
            "SELECT base_url,model,api_key_encrypted,revision FROM translation_settings WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
    let f = cipher()?;
    let api_key = match encrypted {
        None => String::new(),
        Some(s) => String::from_utf8(
            f.decrypt(&s)
                .map_err(|_| anyhow::anyhow!("Cannot decrypt saved gateway credentials"))?,
        )?,
    };
    Ok(Gateway {
        base_url,
        model,
        api_key,
        revision,
    })
}
fn valid_speech(v: [i64; 3]) -> bool {
    let [s, m, p] = v;
    (200..=2000).contains(&s)
        && (1000..=10000).contains(&m)
        && (400..=5000).contains(&p)
        && s < m
        && p < m
        && v.iter().all(|i| i % 20 == 0)
}
fn intervals(db: &Connection) -> Result<([i64; 3], i64)> {
    Ok(db.query_row(
        "SELECT silence_ms,max_segment_ms,preview_ms,revision FROM speech_settings WHERE id=1",
        [],
        |r| Ok(([r.get(0)?, r.get(1)?, r.get(2)?], r.get(3)?)),
    )?)
}
fn speech_json(([s, m, p], rev): ([i64; 3], i64)) -> Value {
    json!({"silence_ms":s,"max_segment_ms":m,"preview_ms":p,"revision":rev})
}
pub fn init(db: &mut Connection) -> Result<()> {
    let tx = db.transaction()?;
    let f = cipher()?;
    if !tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM translation_settings WHERE id=1)",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        let e = |k| env::var(k).unwrap_or_default();
        let g = Gateway {
            base_url: e("TRANSLATION_BASE_URL")
                .trim()
                .trim_end_matches('/')
                .into(),
            model: e("TRANSLATION_MODEL").trim().into(),
            api_key: e("TRANSLATION_API_KEY"),
            revision: 0,
        };
        ensure!(g.valid(), "Invalid initial gateway settings");
        tx.execute("INSERT INTO translation_settings(id,base_url,model,api_key_encrypted) VALUES(1,?1,?2,?3)",params![g.base_url,g.model,(!g.api_key.is_empty()).then(||f.encrypt(g.api_key.as_bytes()))])?;
    }
    gateway(&tx)?;
    if !tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM speech_settings WHERE id=1)",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        let env_ms = |key, default| -> Result<i64> {
            Ok(match env::var(key) {
                Ok(v) => v.parse().context("invalid speech interval")?,
                Err(_) => default,
            })
        };
        let v = [
            env_ms("SPEECH_SILENCE_MS", 560)?,
            env_ms("SPEECH_MAX_SEGMENT_MS", 6000)?,
            env_ms("SPEECH_PREVIEW_MS", 800)?,
        ];
        ensure!(valid_speech(v), "Invalid initial speech settings");
        tx.execute("INSERT INTO speech_settings(id,silence_ms,max_segment_ms,preview_ms) VALUES(1,?1,?2,?3)",v)?;
    }
    ensure!(
        valid_speech(intervals(&tx)?.0),
        "Invalid stored speech settings"
    );
    tx.commit()?;
    Ok(())
}
fn revision(v: &Value, fields: &[&str]) -> Option<i64> {
    let o = v.as_object()?;
    if o.keys()
        .any(|k| k != "revision" && !fields.contains(&k.as_str()))
    {
        return None;
    }
    v["revision"].as_i64().filter(|x| *x >= 0)
}
async fn read_gateway(State(s): State<AppState>) -> HttpResult {
    Ok(Json(
        gateway(&*s.db.lock().map_err(internal)?)
            .map_err(internal)?
            .public(),
    ))
}
async fn write_gateway(State(s): State<AppState>, Json(v): Json<Value>) -> HttpResult {
    let rev = revision(&v, &["api_key", "model", "base_url"]).ok_or_else(invalid)?;
    let db = s.db.lock().map_err(internal)?;
    let mut g = gateway(&db).map_err(internal)?;
    if let Some(b) = v.get("base_url") {
        g.base_url = b
            .as_str()
            .ok_or_else(invalid)?
            .trim()
            .trim_end_matches('/')
            .into()
    };
    if let Some(b) = v.get("model") {
        g.model = b.as_str().ok_or_else(invalid)?.trim().into()
    };
    if !v["api_key"].is_null() {
        g.api_key = v["api_key"].as_str().ok_or_else(invalid)?.into()
    };
    if !g.valid() {
        return Err(invalid());
    };
    let f = cipher().map_err(internal)?;
    let changed=db.execute("UPDATE translation_settings SET base_url=?1,model=?2,api_key_encrypted=?3,revision=revision+1 WHERE id=1 AND revision=?4",params![g.base_url,g.model,(!g.api_key.is_empty()).then(||f.encrypt(g.api_key.as_bytes())),rev]).map_err(internal)?;
    if changed != 1 {
        return Err(err(409, "settings_conflict"));
    }
    g.revision = rev + 1;
    Ok(Json(g.public()))
}
async fn read_speech(State(s): State<AppState>) -> HttpResult {
    Ok(Json(speech_json(
        intervals(&*s.db.lock().map_err(internal)?).map_err(internal)?,
    )))
}
async fn write_speech(State(s): State<AppState>, Json(v): Json<Value>) -> HttpResult {
    let keys = ["silence_ms", "max_segment_ms", "preview_ms"];
    let rev = revision(&v, &keys).ok_or_else(invalid)?;
    let db = s.db.lock().map_err(internal)?;
    let (mut vals, r) = intervals(&db).map_err(internal)?;
    if r != rev {
        return Err(err(409, "settings_conflict"));
    }
    for (i, k) in keys.iter().enumerate() {
        if let Some(x) = v.get(k) {
            vals[i] = x.as_i64().ok_or_else(invalid)?
        }
    }
    if !valid_speech(vals) {
        return Err(err(422, "invalid_speech_settings"));
    }
    let [s, m, p] = vals;
    let n=db.execute("UPDATE speech_settings SET silence_ms=?1,max_segment_ms=?2,preview_ms=?3,revision=revision+1 WHERE id=1 AND revision=?4",params![s,m,p,rev]).map_err(internal)?;
    if n != 1 {
        return Err(err(409, "settings_conflict"));
    }
    Ok(Json(speech_json((vals, rev + 1))))
}
async fn test_gateway(State(s): State<AppState>) -> HttpResult {
    crate::realtime::test_saved_settings(&s)
        .await
        .map_err(|reason| err(502, reason))?;
    Ok(Json(json!({"status":"ok"})))
}
async fn admin(State(s): State<AppState>, r: Request, n: Next) -> Response {
    if let Err(e) = crate::authorize(&s, r.headers(), true) {
        return e.into_response();
    }
    n.run(r).await
}
pub fn router(s: AppState) -> Router<AppState> {
    Router::new()
        .route(
            "/api/admin/settings/speech",
            get(read_speech).patch(write_speech),
        )
        .route(
            "/api/admin/settings/translation",
            get(read_gateway).patch(write_gateway),
        )
        .route("/api/admin/settings/translation/test", post(test_gateway))
        .route_layer(middleware::from_fn_with_state(s, admin))
}
