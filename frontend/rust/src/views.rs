//! Render static community pages into a small tree. The browser adapter creates ordinary
//! React elements; text, including article markup, is never interpreted as HTML.
use serde_json::{json, Value as V};
fn el(tag: &str, props: V, children: Vec<V>) -> V {
    json!([tag, props, children])
}
fn plain(tag: &str, children: Vec<V>) -> V {
    el(tag, json!({}), children)
}
fn array(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn inline(s: &str) -> Vec<V> {
    let mut parts = Vec::new();
    let mut pos = 0;
    let mut literal = String::new();
    while pos < s.len() {
        let tail = &s[pos..];
        let mark = if tail.starts_with("**") {
            "**"
        } else if tail.starts_with('*') {
            "*"
        } else if tail.starts_with(char::from(96)) {
            "\u{60}"
        } else {
            ""
        };
        if !mark.is_empty() {
            if let Some(end) = tail[mark.len()..].find(mark) {
                let inner = &tail[mark.len()..mark.len() + end];
                if !inner.is_empty() && (!mark.starts_with('*') || !inner.contains('*')) {
                    if !literal.is_empty() {
                        parts.push(json!(std::mem::take(&mut literal)));
                    }
                    parts.push(plain(
                        match mark {
                            "**" => "strong",
                            "*" => "em",
                            _ => "code",
                        },
                        vec![json!(inner)],
                    ));
                    pos += mark.len() * 2 + end;
                    continue;
                }
            }
        }
        let c = tail.chars().next().unwrap();
        literal.push(c);
        pos += c.len_utf8();
    }
    if !literal.is_empty() {
        parts.push(json!(literal));
    }
    parts
}
pub fn guide(blocks: &V) -> V {
    let mut children = Vec::new();
    for block in array(blocks) {
        let text = block["text"].as_str().unwrap_or_default();
        let node = match block["type"].as_str() {
            Some("p") => {
                let t = text.trim();
                if let Some(head) = t
                    .strip_prefix("**")
                    .and_then(|v| v.strip_suffix("**"))
                    .filter(|v| !v.is_empty() && !v.contains('*'))
                {
                    el(
                        "h3",
                        json!({"className":"guide-subhead"}),
                        vec![json!(head)],
                    )
                } else {
                    plain("p", inline(text))
                }
            }
            Some(kind @ ("list" | "steps")) => el(
                if kind == "list" { "ul" } else { "ol" },
                json!({"className":if kind=="list"{"guide-list"}else{"guide-steps"}}),
                array(&block["items"])
                    .iter()
                    .map(|v| plain("li", inline(v.as_str().unwrap_or_default())))
                    .collect(),
            ),
            Some("note") => {
                let warn = block["tone"] == "warning";
                el(
                    "p",
                    json!({"className":if warn{"guide-callout warning"}else{"guide-callout "},"role":"note"}),
                    vec![
                        el(
                            if warn { "CircleHelp" } else { "Info" },
                            json!({"size":17,"aria-hidden":true}),
                            vec![],
                        ),
                        plain("span", inline(text)),
                    ],
                )
            }
            Some("table") => {
                let heads = array(&block["head"])
                    .iter()
                    .map(|c| {
                        el(
                            "th",
                            json!({"scope":"col"}),
                            inline(c.as_str().unwrap_or_default()),
                        )
                    })
                    .collect();
                let rows = array(&block["rows"])
                    .iter()
                    .map(|r| {
                        plain(
                            "tr",
                            array(r)
                                .iter()
                                .enumerate()
                                .map(|(i, c)| {
                                    if i == 0 {
                                        el(
                                            "th",
                                            json!({"scope":"row"}),
                                            inline(c.as_str().unwrap_or_default()),
                                        )
                                    } else {
                                        plain("td", inline(c.as_str().unwrap_or_default()))
                                    }
                                })
                                .collect(),
                        )
                    })
                    .collect();
                el(
                    "div",
                    json!({"className":"guide-table-wrap"}),
                    vec![plain(
                        "table",
                        vec![
                            plain("thead", vec![plain("tr", heads)]),
                            plain("tbody", rows),
                        ],
                    )],
                )
            }
            _ => continue,
        };
        children.push(node);
    }
    el("div", json!({"className":"guide-content"}), children)
}
pub fn updates(a: &V) -> V {
    let mut cards = Vec::new();
    let locale = a["locale"].as_str().unwrap_or("vi");
    for r in array(&a["releases"]) {
        let version = r["version"].as_str().unwrap_or_default();
        let mut header = vec![
            el(
                "span",
                json!({"className":"release-version"}),
                vec![json!(format!("v{version}"))],
            ),
            plain("h2", vec![r["title"][locale].clone()]),
        ];
        if let Some(date) = r["date"].as_str() {
            header.push(el(
                "time",
                json!({"dateTime":date}),
                vec![a["dates"][date].clone()],
            ));
        }
        let mut sections = vec![plain("header", header)];
        for group in ["features", "improvements", "fixes"] {
            let items = array(&r[group][locale]);
            if !items.is_empty() {
                sections.push(plain(
                    "section",
                    vec![
                        plain("h3", vec![a["labels"][group].clone()]),
                        plain(
                            "ul",
                            items.iter().map(|v| plain("li", vec![v.clone()])).collect(),
                        ),
                    ],
                ));
            }
        }
        cards.push(el(
            "article",
            json!({"className":"community-card release-card"}),
            sections,
        ));
    }
    el("div", json!({"className":"release-timeline"}), cards)
}

pub fn message(a: &V) -> V {
    let m = &a["message"];
    let tr = &a["labels"];
    let side = m["speaker"].as_str().unwrap_or("unknown");
    let preferred = a["language"] == m["source_language"];
    let icon = |name: &str, size: u8| el(name, json!({"size":size}), vec![]);
    let mut time = vec![];
    if m["source"] == "voice" {
        time.push(icon("Mic", 11));
    }
    time.push(a["time"].clone());
    let mut nodes = vec![el(
        "div",
        json!({"className":"message-meta"}),
        vec![
            plain(
                "span",
                vec![
                    el(
                        "span",
                        json!({"className":if side=="B"{"speaker-dot purple"}else{"speaker-dot "}}),
                        vec![],
                    ),
                    a["speakerLabel"].clone(),
                ],
            ),
            plain("span", time),
        ],
    )];
    let translated = m["translation"].as_str().is_some_and(|s| !s.is_empty());
    nodes.push(el("p",json!({"className":if preferred||!translated{"message-text preferred"}else{"message-text "},"lang":m["source_language"]}),vec![m["text"].clone()]));
    if translated {
        nodes.push(el("div",json!({"className":if !preferred{"message-translation preferred"}else{"message-translation "}}),vec![el("span",json!({"className":"translation-tag"}),vec![a["targetShort"].clone()]),el("p",json!({"lang":m["target_language"]}),vec![m["translation"].clone()])]));
    }
    match m["status"].as_str() {
        Some("pending") => nodes.push(el(
            "div",
            json!({"className":"message-status"}),
            vec![
                el(
                    "span",
                    json!({"className":"typing-dots"}),
                    (0..3).map(|_| plain("i", vec![])).collect(),
                ),
                json!(" "),
                tr["translating"].clone(),
            ],
        )),
        Some("error") => nodes.push(el(
            "div",
            json!({"className":"message-error"}),
            vec![
                plain("span", vec![tr["translationError"].clone()]),
                el(
                    "button",
                    json!({"disabled":a["busy"],"action":"retry"}),
                    vec![icon("RefreshCw", 12), json!(" "), tr["retry"].clone()],
                ),
            ],
        )),
        Some("needs_speaker") => nodes.push(el(
            "div",
            json!({"className":"assign-speaker"}),
            vec![
                plain("span", vec![tr["chooseSpeaker"].clone()]),
                plain(
                    "div",
                    ["A", "B"]
                        .iter()
                        .map(|side| {
                            el(
                                "button",
                                json!({"disabled":a["busy"],"action":side}),
                                vec![json!(format!(
                                    "{} · {}",
                                    side,
                                    a["names"][*side].as_str().unwrap_or_default()
                                ))],
                            )
                        })
                        .collect(),
                ),
            ],
        )),
        _ => {}
    }
    if a["canSwapSpeaker"] == true
        && matches!(side, "A" | "B")
        && matches!(m["status"].as_str(), Some("translated" | "error"))
    {
        nodes.push(el(
            "div",
            json!({"className":"message-actions"}),
            vec![el(
                "button",
                json!({"className":"swap-speaker-btn","disabled":a["busy"],"action":"swap"}),
                vec![
                    icon("ArrowLeftRight", 12),
                    json!(" "),
                    tr["swapSpeaker"].clone(),
                ],
            )],
        ));
    }
    if a["error"].as_str().is_some_and(|s| !s.is_empty()) {
        nodes.push(el(
            "p",
            json!({"className":"conversation-error","role":"alert"}),
            vec![a["error"].clone()],
        ));
    }
    el(
        "article",
        json!({"className":format!("message speaker-{}",side.to_ascii_lowercase()),"data-message-id":m["id"]}),
        nodes,
    )
}
