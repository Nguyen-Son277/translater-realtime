mod account_routes;
mod admin_accounts;
mod api;
mod community;
mod db;
mod migrations;
mod realtime;
mod room_routes;
mod settings;
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, VecDeque},
    env,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub realtime: realtime::Hub,
}
type ErrorBody = (StatusCode, Json<Value>);
fn detail(s: StatusCode, msg: &str) -> ErrorBody {
    (s, Json(json!({"detail":msg})))
}
fn authorize(s: &AppState, h: &HeaderMap, admin: bool) -> std::result::Result<(), ErrorBody> {
    let db =
        s.db.lock()
            .map_err(|_| detail(StatusCode::INTERNAL_SERVER_ERROR, "database_unavailable"))?;
    if admin {
        admin_accounts::admin(&db, h)?;
    } else {
        realtime::user(&db, &realtime::digest(h)?)?;
    }
    Ok(())
}
async fn config(
    State(s): State<AppState>,
    h: HeaderMap,
) -> std::result::Result<Json<Value>, ErrorBody> {
    authorize(&s, &h, false)?;
    let db =
        s.db.lock()
            .map_err(|_| detail(StatusCode::INTERNAL_SERVER_ERROR, "database_unavailable"))?;
    let g = settings::gateway(&db)
        .map_err(|_| detail(StatusCode::INTERNAL_SERVER_ERROR, "settings_unavailable"))?;
    Ok(Json(
        json!({"languages":{"vi":"Tiếng Việt","en":"English","ja":"日本語","ko":"한국어","zh":"中文","fr":"Français","de":"Deutsch","es":"Español"},"translation_configured":!g.base_url.is_empty()&&!g.model.is_empty(),"speech":realtime::speech_status()}),
    ))
}
async fn ready() -> impl IntoResponse {
    let speech = realtime::speech_status();
    let ok = matches!(speech, "ready" | "disabled");
    (
        if ok {
            StatusCode::OK
        } else {
            StatusCode::SERVICE_UNAVAILABLE
        },
        Json(json!({"status":if ok{"ready"}else{"warming_up"},"speech":speech})),
    )
}
#[derive(Clone)]
struct Guard {
    trusted: Vec<String>,
    limit: usize,
    attempts: Arc<Mutex<HashMap<IpAddr, VecDeque<Instant>>>>,
    proxy: bool,
}
fn allowed(h: &HeaderMap, trusted: &[String]) -> bool {
    let Some(raw) = h.get("origin") else {
        return true;
    };
    let Ok(origin) = raw.to_str() else {
        return false;
    };
    let Ok(uri) = origin.parse::<axum::http::Uri>() else {
        return false;
    };
    let Some(a) = uri.authority() else {
        return false;
    };
    if !matches!(uri.scheme_str(), Some("http" | "https"))
        || a.as_str().contains('@')
        || uri.path() != "/"
        || uri.query().is_some()
    {
        return false;
    }
    h.get("host")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|host| a.as_str().eq_ignore_ascii_case(host))
        || trusted.iter().any(|t| {
            t.trim_end_matches('/')
                .eq_ignore_ascii_case(origin.trim_end_matches('/'))
                || t.strip_prefix("*.").is_some_and(|suffix| {
                    a.as_str()
                        .to_lowercase()
                        .ends_with(&format!(".{}", suffix.to_lowercase()))
                })
        })
}
async fn guard(State(g): State<Guard>, r: Request, n: Next) -> Response {
    let p = r.uri().path();
    let read = matches!(*r.method(), Method::GET | Method::OPTIONS | Method::HEAD);
    if (!read || p.starts_with("/ws/")) && !allowed(r.headers(), &g.trusted) {
        return detail(StatusCode::FORBIDDEN, "Nguồn yêu cầu không được phép.").into_response();
    }
    if !read
        && (matches!(
            p,
            "/api/auth/login" | "/api/auth/register" | "/api/auth/password" | "/api/rooms/join"
        ) || p.starts_with("/api/admin/accounts/")
            || p.starts_with("/api/admin/settings/"))
    {
        let peer = r
            .extensions()
            .get::<ConnectInfo<SocketAddr>>()
            .map(|v| v.0.ip())
            .unwrap_or_else(|| IpAddr::from([127, 0, 0, 1]));
        let ip = if g.proxy {
            r.headers()
                .get("x-forwarded-for")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse().ok())
                .unwrap_or(peer)
        } else {
            peer
        };
        let now = Instant::now();
        let mut buckets = g.attempts.lock().unwrap();
        if buckets.len() >= 10000 {
            buckets.retain(|_, v| {
                v.back()
                    .is_some_and(|t| now.duration_since(*t) < Duration::from_secs(60))
            });
            if buckets.len() >= 10000 && !buckets.contains_key(&ip) {
                return detail(StatusCode::TOO_MANY_REQUESTS, "rate_limited").into_response();
            }
        }
        let b = buckets.entry(ip).or_default();
        while b
            .front()
            .is_some_and(|t| now.duration_since(*t) >= Duration::from_secs(60))
        {
            b.pop_front();
        }
        if b.len() >= g.limit {
            return detail(
                StatusCode::TOO_MANY_REQUESTS,
                "Bạn đã thử nhiều lần. Vui lòng đợi một phút.",
            )
            .into_response();
        }
        b.push_back(now);
    }
    let mut resp = n.run(r).await;
    for (k, v) in [
        ("cache-control", "no-store"),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "same-origin"),
    ] {
        resp.headers_mut().insert(k, HeaderValue::from_static(v));
    }
    resp
}
#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let url = env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite:///./data/app.db".into());
    let path = url
        .strip_prefix("sqlite:///")
        .context("DATABASE_URL must use sqlite:///")?;
    if let Some(parent) = std::path::Path::new(path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
    {
        std::fs::create_dir_all(parent)?
    }
    let mut db = db::open(path)?;
    settings::init(&mut db)?;
    db.execute_batch("DELETE FROM sessions WHERE julianday(expires_at)<=julianday('now'); UPDATE messages SET status='error',error_code='interrupted',version=version+1,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE status='pending';")?;
    let s = AppState {
        db: Arc::new(Mutex::new(db)),
        realtime: realtime::Hub::default(),
    };
    let g = Guard {
        trusted: env::var("ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect(),
        limit: env::var("AUTH_RATE_LIMIT")
            .unwrap_or_else(|_| "60".into())
            .parse()
            .context("invalid AUTH_RATE_LIMIT")?,
        attempts: Default::default(),
        proxy: env::var("TRUST_PROXY").as_deref() == Ok("true"),
    };
    let app = Router::new()
        .merge(api::router())
        .merge(realtime::router())
        .merge(settings::router(s.clone()))
        .route(
            "/openapi.json",
            get(|| async {
                (
                    [("content-type", "application/json")],
                    include_str!("openapi.json"),
                )
            }),
        )
        .route(
            "/health/live",
            get(|| async { Json(json!({"status":"ok"})) }),
        )
        .route("/health/ready", get(ready))
        .route("/api/config", get(config))
        .layer(middleware::from_fn_with_state(g, guard))
        .with_state(s);
    let listener = tokio::net::TcpListener::bind(
        env::var("TRANSQORA_BIND").unwrap_or_else(|_| "127.0.0.1:8000".into()),
    )
    .await?;
    realtime::init();
    eprintln!("Transqora listening on {}", listener.local_addr()?);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    Ok(())
}
async fn shutdown() {
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("signal handler");
    tokio::select! {_=tokio::signal::ctrl_c()=>(),_=term.recv()=>()}
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_browser_origin() {
        assert!(allowed(&HeaderMap::new(), &[]));
        let mut h = HeaderMap::new();
        h.insert("host", "localhost:8000".parse().unwrap());
        assert!(allowed(&h, &[]));
        for (origin, ok) in [
            ("http://localhost:8000", true),
            ("https://localhost:8001", false),
            ("null", false),
            ("https://sub.example.com", true),
            ("https://example.com", false),
            ("https://badexample.com", false),
        ] {
            h.insert("origin", origin.parse().unwrap());
            assert_eq!(allowed(&h, &["*.example.com".into()]), ok, "{origin}");
        }
    }
}
