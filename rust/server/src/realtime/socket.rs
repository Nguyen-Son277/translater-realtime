use super::*;
use axum::{
    extract::{
        Query,
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
    },
    response::Response,
};
use std::{collections::HashMap, time::Instant};
use tokio::sync::mpsc;
#[derive(Clone, Default)]
pub struct Hub {
    inner: Arc<Mutex<Inner>>,
}
#[derive(Default)]
struct Inner {
    peers: HashMap<Uuid, Peer>,
    drains: HashMap<(String, String), usize>,
}
struct Peer {
    room: String,
    user: String,
    digest: String,
    side: String,
    out: mpsc::Sender<Out>,
    recording: bool,
}
pub(super) enum Out {
    Event(Value),
    Close(u16),
}
impl Hub {
    pub fn broadcast(&self, r: &str, v: Value) {
        let mut inner = self.inner.lock().unwrap();
        inner
            .peers
            .retain(|_, p| p.room != r || p.out.try_send(Out::Event(v.clone())).is_ok());
    }
    fn presence(&self, r: &str) -> Value {
        let inner = self.inner.lock().unwrap();
        Value::Array(["A","B"].into_iter().map(|side|{let peers=||inner.peers.values().filter(|p|p.side==side&&p.room==r);json!({"side":side,"online":peers().next().is_some(),"recording":peers().any(|p|p.recording)})}).collect())
    }
    fn presence_update(&self, r: &str, except: Uuid) {
        let v = json!({"type":"room.presence","members":self.presence(r)});
        let mut inner = self.inner.lock().unwrap();
        inner.peers.retain(|id, p| {
            *id == except || p.room != r || p.out.try_send(Out::Event(v.clone())).is_ok()
        });
    }
    fn disconnect(&self, f: impl Fn(&Peer) -> bool, code: u16) {
        let mut inner = self.inner.lock().unwrap();
        inner.peers.retain(|_, p| {
            if f(p) {
                let _ = p.out.try_send(Out::Close(code));
                false
            } else {
                true
            }
        })
    }
    pub fn close_room(&self, r: &str) {
        self.disconnect(|p| p.room == r, 1000)
    }
    pub fn close_user(&self, u: &str) {
        self.disconnect(|p| p.user == u, 4401)
    }
    pub fn close_user_except(&self, u: &str, d: &str) {
        self.disconnect(|p| p.user == u && p.digest != d, 4401)
    }
    pub fn close_session(&self, d: &str) {
        self.disconnect(|p| p.digest == d, 4401)
    }
    fn start(&self, id: Uuid, key: &(String, String)) -> Result<(), &'static str> {
        let mut inner = self.inner.lock().unwrap();
        if inner.drains.get(key).copied().unwrap_or(0) >= 2 {
            return Err("capture_busy");
        }
        if inner
            .peers
            .values()
            .any(|p| p.room == key.0 && p.recording && (key.1 == "shared" || p.side == key.1))
        {
            return Err("capture_in_use");
        }
        inner.peers.get_mut(&id).ok_or("capture_busy")?.recording = true;
        Ok(())
    }
    fn detach(&self, id: Uuid, key: &(String, String), c: audio::Capture, flush: bool) {
        let mut inner = self.inner.lock().unwrap();
        if let Some(p) = inner.peers.get_mut(&id) {
            p.recording = false
        }
        *inner.drains.entry(key.clone()).or_default() += 1;
        let key = key.clone();
        let hub = self.clone();
        tokio::spawn(async move {
            c.stop(flush).await;
            let mut inner = hub.inner.lock().unwrap();
            if let Some(n) = inner.drains.get_mut(&key) {
                *n -= 1;
                if *n == 0 {
                    inner.drains.remove(&key);
                }
            }
        });
    }
}
pub(super) async fn upgrade(
    State(s): State<AppState>,
    Path(rid): Path<String>,
    h: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> Api<Response> {
    let auth = digest(&h)?;
    let (uid, r) = {
        let db = s.db.lock().unwrap();
        let u = user(&db, &auth)?;
        let r = room(&db, &rid, &u)?;
        (u, r)
    };
    let from = q
        .get("from_sequence")
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v > 0);
    Ok(ws
        .max_frame_size(32768)
        .max_message_size(32768)
        .on_upgrade(move |sock| run(sock, s, uid, auth, r, from)))
}
fn snapshot(s: &AppState, r: &Value, uid: &str, from: Option<i64>) -> Api<Value> {
    let rid = r["id"].as_str().unwrap();
    let db = s.db.lock().unwrap();
    let r = room(&db, rid, uid)?;
    let rows = |sql: &str, from: i64| -> rusqlite::Result<Vec<Value>> {
        db.prepare(sql)?
            .query_map(params![rid, from], row)?
            .collect()
    };
    let (messages, more) = if let Some(n) = from {
        (rows(&format!("SELECT {COLS} FROM messages WHERE room_id=?1 AND sequence>=?2 ORDER BY sequence"),n).map_err(db_err)?,db.query_row("SELECT EXISTS(SELECT 1 FROM messages WHERE room_id=?1 AND sequence<?2)",params![rid,n],|r|r.get::<_,bool>(0)).map_err(db_err)?)
    } else {
        let mut all = rows(
            &format!(
                "SELECT {COLS} FROM messages WHERE room_id=?1 ORDER BY sequence DESC LIMIT ?2"
            ),
            51,
        )
        .map_err(db_err)?;
        let more = all.len() > 50;
        all.truncate(50);
        all.reverse();
        (all, more)
    };
    Ok(
        json!({"type":"room.snapshot","room":r,"messages":messages,"has_more":more,"presence":s.realtime.presence(rid)}),
    )
}
async fn send(sock: &mut WebSocket, v: Value) -> Result<(), ()> {
    tokio::time::timeout(
        Duration::from_secs(5),
        sock.send(Message::Text(v.to_string().into())),
    )
    .await
    .map_err(|_| ())?
    .map_err(|_| ())
}
fn correlated(mut v: Value, cap: Option<&str>) -> Value {
    if let Some(id) = cap {
        v["capture_id"] = json!(id)
    }
    v
}
fn parse_speaker(v: &Value, shared: bool) -> Result<Option<String>, ()> {
    if !shared {
        return Ok(None);
    }
    match v.get("speaker") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s == "auto" => Ok(None),
        Some(Value::String(s)) if s == "A" || s == "B" => Ok(Some(s.clone())),
        _ => Err(()),
    }
}
fn audio_state(recording: bool, cid: Option<&str>, speaker: Option<&str>) -> Value {
    let mut v = json!({"type":"audio.state","recording":recording});
    if let Some(s) = speaker {
        v["speaker"] = json!(s);
    }
    correlated(v, cid)
}
fn error(code: &str, cap: Option<&str>) -> Value {
    correlated(
        json!({"type":"error","code":code,"detail":match code{"speech_unavailable"=>"Nhận giọng nói chưa sẵn sàng. Bạn có thể nhập chữ.","capture_in_use"=>"Micro đang được sử dụng trong một cửa sổ khác.","capture_busy"=>"Phiên micro trước vẫn đang xử lý.","audio_queue_full"=>"Nhận giọng nói đang quá tải. Hãy tạm dừng rồi thử lại.","speech_failed"=>"Không nhận dạng được đoạn nói.","invalid_audio"=>"Gói âm thanh không hợp lệ.","audio_not_started"=>"Hãy bắt đầu micro trước khi gửi âm thanh.",_=>"Dữ liệu gửi lên không hợp lệ."}}),
        cap,
    )
}
async fn run(
    mut sock: WebSocket,
    s: AppState,
    uid: String,
    auth: String,
    r: Value,
    from: Option<i64>,
) {
    let id = Uuid::new_v4();
    let rid = r["id"].as_str().unwrap();
    let side = r["side"].as_str().unwrap();
    let key = (
        rid.to_owned(),
        if r["mode"] == "shared" {
            "shared"
        } else {
            side
        }
        .to_owned(),
    );
    let (tx, mut rx) = mpsc::channel(128);
    s.realtime.inner.lock().unwrap().peers.insert(
        id,
        Peer {
            user: uid.clone(),
            room: rid.into(),
            digest: auth.clone(),
            side: side.into(),
            out: tx.clone(),
            recording: false,
        },
    );
    s.realtime.presence_update(rid, id);
    let seconds = |k, d: f64, max: f64| {
        std::env::var(k)
            .ok()
            .and_then(|s| s.parse::<f64>().ok())
            .filter(|v| v.is_finite())
            .unwrap_or(d)
            .clamp(0.01, max)
    };
    let mut ping = tokio::time::interval(Duration::from_secs_f64(seconds(
        "WS_PING_INTERVAL",
        10.,
        60.,
    )));
    ping.tick().await;
    let deadline = Duration::from_secs_f64(seconds("WS_PONG_DEADLINE", 30., 120.));
    let mut pong = Instant::now();
    let mut cap: Option<audio::Capture> = None;
    let snapshot = snapshot(&s, &r, &uid, from);
    let mut close = 1000;
    if let Ok(v) = snapshot
        && send(&mut sock, v).await.is_ok()
    {
        loop {
            let event = tokio::select! {
                out = rx.recv() => match out {
                    Some(Out::Event(v)) => {
                        if user(&s.db.lock().unwrap(), &auth).is_err(){close=4401;break}
                        if send(&mut sock, v).await.is_err(){break}
                        continue;
                    }
                    Some(Out::Close(code)) => {close=code; break;}
                    None=>break,
                },
                _ = ping.tick() => {
                    if pong.elapsed()>=deadline || !s.realtime.inner.lock().unwrap().peers.contains_key(&id){break}
                    if user(&s.db.lock().unwrap(), &auth).is_err(){close=4401;break}
                    if send(&mut sock,json!({"type":"ping"})).await.is_err(){break}
                    continue;
                },
                packet = sock.recv() => match packet {Some(Ok(p))=>p, _=>break},
            };
            if !s.realtime.inner.lock().unwrap().peers.contains_key(&id) {
                break;
            }
            if user(&s.db.lock().unwrap(), &auth).is_err() {
                close = 4401;
                break;
            }
            let response = match event {
                Message::Binary(p) => {
                    if let Some(c) = cap.as_mut() {
                        let cid = c.id.clone();
                        if p.len() > 32000 || p.len() % 2 != 0 {
                            let _ = send(&mut sock, error("invalid_audio", cid.as_deref())).await;
                            close = 4400;
                            break;
                        }
                        if c.feed(&p).is_err() {
                            s.realtime.detach(id, &key, cap.take().unwrap(), false);
                            let _ =
                                send(&mut sock, error("audio_queue_full", cid.as_deref())).await;
                            s.realtime.presence_update(rid, id);
                            correlated(
                                json!({"type":"audio.state","recording":false}),
                                cid.as_deref(),
                            )
                        } else {
                            continue;
                        }
                    } else {
                        error("audio_not_started", None)
                    }
                }
                Message::Text(text) => {
                    let v = if text.len() <= 20000 {
                        serde_json::from_str::<Value>(&text).ok()
                    } else {
                        None
                    }
                    .unwrap_or(Value::Null);
                    let cid = v["capture_id"].as_str();
                    let valid = v["capture_id"].is_null()
                        || cid.is_some_and(|s| (1..=128).contains(&s.chars().count()));
                    match v["type"].as_str() {
                        Some("pong") => {
                            pong = Instant::now();
                            continue;
                        }
                        Some("audio.start" | "audio.stop" | "audio.speaker") if !valid => {
                            error("invalid_event", None)
                        }
                        Some("audio.start") => {
                            let Ok(speaker) = parse_speaker(&v, r["mode"] == "shared") else {
                                if send(&mut sock, error("invalid_event", cid)).await.is_err() {
                                    break;
                                }
                                continue;
                            };
                            if let Some(c) = cap.as_ref() {
                                if cid.is_some() && cid != c.id.as_deref() {
                                    error("capture_busy", cid)
                                } else {
                                    audio_state(true, cid, c.speaker())
                                }
                            } else if asr::status() != "ready" {
                                error("speech_unavailable", cid)
                            } else if let Err(code) = s.realtime.start(id, &key) {
                                error(code, cid)
                            } else {
                                let initial_speaker = speaker.clone();
                                cap = Some(audio::Capture::new(
                                    s.clone(),
                                    uid.clone(),
                                    auth.clone(),
                                    r.clone(),
                                    cid.map(str::to_owned),
                                    speaker,
                                    tx.clone(),
                                ));
                                s.realtime.presence_update(rid, id);
                                audio_state(true, cid, initial_speaker.as_deref())
                            }
                        }
                        Some("audio.speaker") => {
                            let Ok(next_speaker) = parse_speaker(&v, r["mode"] == "shared") else {
                                if send(&mut sock, error("invalid_event", cid)).await.is_err() {
                                    break;
                                }
                                continue;
                            };
                            if let Some(c) = cap.as_mut() {
                                if cid.is_some() && cid != c.id.as_deref() {
                                    continue;
                                }
                                if c.set_speaker(next_speaker.clone()).is_err() {
                                    s.realtime.detach(id, &key, cap.take().unwrap(), false);
                                    let _ = send(&mut sock, error("audio_queue_full", cid)).await;
                                    s.realtime.presence_update(rid, id);
                                    audio_state(false, cid, None)
                                } else {
                                    audio_state(true, cid, c.speaker())
                                }
                            } else {
                                error("audio_not_started", cid)
                            }
                        }
                        Some("audio.stop") => {
                            if let Some(c) = cap.as_ref()
                                && cid.is_some()
                                && cid != c.id.as_deref()
                            {
                                continue;
                            }
                            if let Some(c) = cap.take() {
                                s.realtime.detach(id, &key, c, true);
                                s.realtime.presence_update(rid, id);
                            }
                            correlated(json!({"type":"audio.state","recording":false}), cid)
                        }
                        Some("text.submit") => match submit(&s, rid, &auth, &v, false) {
                            Ok(m) => json!({"type":"message.ack","message":m}),
                            Err((st, e)) => {
                                json!({"type":"error","code":if st==422{"invalid_event"}else{"request_failed"},"detail":e["detail"]})
                            }
                        },
                        _ => error("invalid_event", None),
                    }
                }
                Message::Close(_) => break,
                _ => continue,
            };
            if send(&mut sock, response).await.is_err() {
                break;
            }
        }
    }
    if let Some(c) = cap.take() {
        s.realtime.detach(id, &key, c, false)
    }
    s.realtime.inner.lock().unwrap().peers.remove(&id);
    s.realtime.presence_update(rid, id);
    let _ = tokio::time::timeout(
        Duration::from_secs(1),
        sock.send(Message::Close(Some(CloseFrame {
            code: close,
            reason: "".into(),
        }))),
    )
    .await;
}
