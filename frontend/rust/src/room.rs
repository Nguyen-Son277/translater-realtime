//! Browser room state: reducers are pure. JS owns browser handles (sockets, timers and media).
use serde_json::{json, Value as V};
use std::{cell::RefCell, collections::HashMap, net::IpAddr};

fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn id(v: &V) -> &str {
    v["id"].as_str().unwrap_or_default()
}
fn turn(v: &V) -> Option<&str> {
    (v["source"] == "voice")
        .then(|| v["client_message_id"].as_str()?.strip_prefix("audio:"))
        .flatten()
        .filter(|s| !s.is_empty())
}
fn merge(current: &[V], incoming: &[V]) -> Vec<V> {
    let mut messages = current.to_vec();
    let mut index: HashMap<String, usize> = messages
        .iter()
        .enumerate()
        .map(|(i, m)| (id(m).to_owned(), i))
        .collect();
    for item in incoming {
        if let Some(&i) = index.get(id(item)) {
            if messages[i]["version"].as_i64() <= item["version"].as_i64() {
                messages[i] = item.clone();
            }
        } else {
            index.insert(id(item).to_owned(), messages.len());
            messages.push(item.clone());
        }
    }
    messages.sort_by_key(|m| m["sequence"].as_i64().unwrap_or_default());
    messages
}
fn feed(a: &V) -> V {
    let messages = arr(&a["messages"]);
    let mut progress = a["progress"].as_object().cloned().unwrap_or_default();
    let event = &a["action"];
    match event["type"].as_str() {
        Some("reset") => json!({"messages":[], "progress":{}}),
        Some("disconnect") => json!({"messages":messages, "progress":{}}),
        Some("upsert") => {
            let items = arr(&event["items"]);
            for m in items {
                if let Some(old) = progress.get(id(m)) {
                    if m["version"].as_i64() > old["version"].as_i64()
                        || (m["version"] == old["version"] && m["status"] != "pending")
                    {
                        progress.remove(id(m));
                    }
                }
            }
            json!({"messages":merge(messages,items), "progress":progress})
        }
        Some("translation.progress") => {
            let mid = event["message_id"].as_str().unwrap_or_default();
            if !event["translation"].as_str().is_some_and(|s| !s.is_empty()) {
                return V::Null;
            }
            let Some(message) = messages.iter().find(|m| {
                id(m) == mid && m["room_id"] == event["room_id"] && m["status"] == "pending"
            }) else {
                return V::Null;
            };
            let prev = progress
                .get(mid)
                .and_then(|p| p["seq"].as_f64())
                .unwrap_or(-1.);
            if !super::accept_progress(
                message["version"].as_f64().unwrap_or(-1.),
                prev,
                event["version"].as_f64().unwrap_or(-1.),
                event["seq"].as_f64().unwrap_or(-1.),
            ) {
                return V::Null;
            }
            // Return only the changed prefix. React keeps the message list and its DOM keys.
            json!({"id":mid, "prefix":{"version":event["version"],"seq":event["seq"],"translation":event["translation"]}})
        }
        _ => V::Null,
    }
}
fn view(a: &V) -> V {
    let mut live = a["partials"].as_object().cloned().unwrap_or_default();
    let mut history = Vec::new();
    for (i, m) in arr(&a["messages"]).iter().enumerate() {
        let prefix = a["progress"][id(m)]["translation"]
            .as_str()
            .filter(|s| !s.is_empty());
        if let Some(t) = turn(m) {
            if m["status"] == "pending" {
                let mut v = live.remove(t).unwrap_or_else(|| json!({}));
                v["phase"] = json!("finalizing");
                v["turn_id"] = json!(t);
                for key in ["text", "speaker"] {
                    if let Some(value) = m.get(key) {
                        v[key] = value.clone();
                    }
                }
                if let Some(p) = prefix {
                    v["translation"] = json!(p);
                    v["streaming"] = json!(true);
                }
                live.insert(t.to_owned(), v);
                continue;
            }
            live.remove(t);
        }
        history.push(json!([i, prefix]));
    }
    json!({"history":history,"partials":live})
}
fn peers(a: &V) -> V {
    let room = &a["room"];
    let side_a = room["side"] == "A";
    let other = if side_a { "B" } else { "A" };
    let m = arr(&room["members"]).iter().find(|m| m["side"] == other);
    let p = arr(&a["presence"]).iter().find(|p| p["side"] == other);
    let connected = a["connection"] == "connected";
    let label = if m.is_none() {
        "room.peerNotJoined"
    } else if !connected {
        "room.peerUnknown"
    } else if !p.is_some_and(|v| v["online"] == true) {
        "room.peerOffline"
    } else if p.is_some_and(|v| v["recording"] == true) {
        "room.peerRecording"
    } else {
        "room.peerOnline"
    };
    json!({"otherMember":m,"statusKey":label,"shared":room["mode"]=="shared","connected":connected,"listening":a["mic"]=="listening","canSpeak":connected && a["speech"]=="ready", "ownLanguage":room[if side_a{"language_a"}else{"language_b"}], "otherLanguage":room[if side_a{"language_b"}else{"language_a"}]})
}
fn invitation(a: &V) -> bool {
    let raw = a["host"].as_str().unwrap_or_default().to_ascii_lowercase();
    let host = raw.trim_matches(['[', ']']);
    if a["protocol"] != "https:"
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
    {
        return true;
    }
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => {
            ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.octets()[0] == 0
                || (ip.octets()[0] == 100 && (64..=127).contains(&ip.octets()[1]))
        }
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
        Err(_) => !host.contains('.'),
    }
}
fn socket_event(a: &V) -> V {
    let event = &a["event"];
    let command = match event["type"].as_str() {
        Some("room.snapshot") if event["room"].is_object() && event["messages"].is_array() => {
            "snapshot"
        }
        Some("room.presence") if event["members"].is_array() => "presence",
        Some("message.upsert" | "message.ack") if event["message"]["room_id"] == a["roomId"] => {
            "message"
        }
        Some("translation.progress")
            if a["snapshot"] == true && event["room_id"] == a["roomId"] =>
        {
            "progress"
        }
        Some("room.members") if event["members"].is_array() => "members",
        Some("transcript.partial") => "caption",
        Some("ping") => "pong",
        Some("room.deleted") => "deleted",
        _ => "ignore",
    };
    json!(command)
}
fn dispatch(a: &V) -> V {
    match a["op"].as_str() {
        Some("event") => socket_event(a),
        Some("authRoute") => json!(if a["loading"] == true {
            "loading"
        } else if a["error"] == true {
            "error"
        } else if a["user"].is_null() {
            "/login"
        } else if a["user"]["must_change_password"] == true && a["path"] != "/change-password" {
            "/change-password"
        } else if a["admin"] == true && a["user"]["is_admin"] != true {
            "/"
        } else {
            "render"
        }),
        Some("messageView") => super::views::message(a),
        Some("guide") => super::views::guide(&a["blocks"]),
        Some("updates") => super::views::updates(a),
        Some("merge") => json!(merge(arr(&a["messages"]), arr(&a["items"]))),
        Some("feed") => feed(a),
        Some("view") => view(a),
        Some("peers") => peers(a),
        Some("invitation") => json!(invitation(a)),
        _ => V::Null,
    }
}
// UTF-8 ABI: buffers belong to this module; JS copies the result before the next request.
thread_local! { static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; }
#[no_mangle]
pub extern "C" fn room_input(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|b| {
        b.resize(len, 0);
        b.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn room_reduce() -> usize {
    INPUT.with_borrow(|input| {
        OUTPUT.with_borrow_mut(|out| {
            out.clear();
            let value = serde_json::from_slice(input)
                .map(|v: V| dispatch(&v))
                .unwrap_or(V::Null);
            serde_json::to_writer(&mut *out, &value).expect("serialize to Vec");
            out.len()
        })
    })
}
#[no_mangle]
pub extern "C" fn room_output() -> *const u8 {
    OUTPUT.with_borrow(|out| out.as_ptr())
}
#[no_mangle]
pub extern "C" fn reconnect_ms(attempt: u32, jitter: f64) -> f64 {
    (1000_u32 << attempt.min(4)).min(10000) as f64 * (0.8 + jitter.clamp(0., 1.) * 0.2)
}
