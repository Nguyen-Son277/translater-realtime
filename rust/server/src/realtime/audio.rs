use super::*;
use socket::Out;
use std::collections::VecDeque;
use tokio::{sync::{Notify, mpsc}, task::JoinHandle};
use webrtc_vad::{SampleRate, Vad, VadMode};

const MIN_VOICED_COMMIT: usize = 6; // 120 ms: catches short replies ("Có", "好", "No")
const MIN_VOICED_PREVIEW: usize = 8; // 160 ms
const TRAILING_SILENCE_KEEP_MS: usize = 320; // Preserve soft final consonants (-t/-p/-c) while trimming excess silence

struct Detector(Vad);
// libfvad owns one allocation per detector, with no thread-local state. It is
// only ever accessed by &mut self in one capture; we never share it across tasks.
unsafe impl Send for Detector {}

struct Piece {
    segment: String,
    turn: String,
    pcm: Vec<u8>,
    commit: bool,
    end: bool,
}

struct Segmenter {
    vad: Detector,
    tail: Vec<u8>,
    preroll: VecDeque<Vec<u8>>,
    frames: Vec<u8>,
    voiced: usize,
    silence: usize,
    preview: usize,
    segment: String,
    turn: String,
    continuation: bool,
    intervals: [usize; 3],
}

impl Segmenter {
    fn new(intervals: [usize; 3]) -> Self {
        Self {
            vad: Detector(Vad::new_with_rate_and_mode(
                SampleRate::Rate16kHz,
                VadMode::Aggressive,
            )),
            tail: vec![],
            preroll: VecDeque::new(),
            frames: vec![],
            voiced: 0,
            silence: 0,
            preview: 0,
            segment: String::new(),
            turn: String::new(),
            continuation: false,
            intervals,
        }
    }

    fn feed(&mut self, data: &[u8]) -> Vec<Piece> {
        self.tail.extend_from_slice(data);
        let raw = std::mem::take(&mut self.tail);
        let mut frames = raw.chunks_exact(640);
        let mut out = vec![];
        for frame in &mut frames {
            let mut pcm = [0i16; 320];
            for (sample, bytes) in pcm.iter_mut().zip(frame.chunks_exact(2)) {
                *sample = i16::from_le_bytes([bytes[0], bytes[1]])
            }
            let voice = self.vad.0.is_voice_segment(&pcm).expect("fixed 20ms frame");
            if let Some(p) = self.frame(frame, voice) {
                out.push(p)
            }
        }
        self.tail.extend_from_slice(frames.remainder());
        out
    }

    fn frame(&mut self, f: &[u8], voice: bool) -> Option<Piece> {
        if self.frames.is_empty() {
            if !voice && self.turn.is_empty() {
                if self.preroll.len() == 10 {
                    self.preroll.pop_front();
                }
                self.preroll.push_back(f.to_vec());
                return None;
            }
            for pre in self.preroll.drain(..) {
                self.frames.extend(pre)
            }
            self.segment = Uuid::new_v4().to_string();
            if self.turn.is_empty() {
                self.turn = self.segment.clone()
            }
        }
        self.frames.extend_from_slice(f);
        self.voiced += usize::from(voice);
        self.silence = if voice { 0 } else { self.silence + 20 };
        let duration = self.frames.len() / 32;
        let [silence, cap, preview] = self.intervals;
        if self.silence >= silence || duration >= cap {
            return self.flush(self.silence >= silence);
        }
        if (voice || self.silence == 20)
            && duration - self.preview >= preview
            && self.voiced >= MIN_VOICED_PREVIEW
        {
            self.preview = duration;
            return Some(Piece {
                segment: self.segment.clone(),
                turn: self.turn.clone(),
                pcm: self.frames.clone(),
                commit: false,
                end: false,
            });
        }
        None
    }

    fn flush(&mut self, end: bool) -> Option<Piece> {
        let mut data = std::mem::take(&mut self.frames);
        if end && self.voiced > 0 && self.silence > TRAILING_SILENCE_KEEP_MS {
            let trim_bytes = (self.silence - TRAILING_SILENCE_KEEP_MS) * 32;
            if data.len() > trim_bytes {
                data.truncate(data.len() - trim_bytes);
            }
        }
        let p = (self.voiced >= MIN_VOICED_COMMIT
            || self.continuation && (self.voiced > 0 || end))
            .then(|| Piece {
                segment: self.segment.clone(),
                turn: self.turn.clone(),
                pcm: if self.voiced > 0 { data } else { vec![] },
                commit: true,
                end,
            });
        if end || (p.is_none() && !self.continuation) {
            self.turn.clear();
            self.silence = 0;
            self.continuation = false
        } else if p.is_some() {
            self.continuation = true
        }
        self.voiced = 0;
        self.preview = 0;
        p
    }
}

struct Pending {
    finals: VecDeque<Piece>,
    preview: Option<Piece>,
    closed: bool,
    limit: usize,
}

/// Two-lane audio queue: bounded finals strictly preempt a single coalescing preview slot.
/// Never drops a completed preview result just because a newer preview arrived.
struct AudioQueue {
    state: Mutex<Pending>,
    wake: Notify,
}

impl AudioQueue {
    fn new(limit: usize) -> Self {
        Self {
            state: Mutex::new(Pending {
                finals: VecDeque::new(),
                preview: None,
                closed: false,
                limit,
            }),
            wake: Notify::new(),
        }
    }

    fn offer(&self, piece: Piece) -> Result<(), ()> {
        let mut q = self.state.lock().unwrap();
        if q.closed {
            return Ok(());
        }
        if piece.commit {
            if q.finals.len() >= q.limit {
                return Err(());
            }
            if q.preview
                .as_ref()
                .is_some_and(|p| p.segment == piece.segment)
            {
                q.preview = None;
            }
            q.finals.push_back(piece);
        } else {
            if !q.finals.is_empty() {
                return Ok(());
            }
            // Coalesce: always keep the freshest live audio snapshot.
            q.preview = Some(piece);
        }
        drop(q);
        self.wake.notify_one();
        Ok(())
    }

    fn close(&self, tail: Option<Piece>) {
        let mut q = self.state.lock().unwrap();
        q.closed = true;
        q.preview = None;
        if let Some(p) = tail {
            // Reserve drain tail even when the bounded queue is full; no more audio arrives after close.
            q.finals.push_back(p);
        }
        drop(q);
        self.wake.notify_one();
    }

    async fn next(&self) -> Option<Piece> {
        loop {
            let notified = self.wake.notified();
            {
                let mut q = self.state.lock().unwrap();
                if let Some(p) = q.finals.pop_front() {
                    return Some(p);
                }
                if !q.closed
                    && let Some(p) = q.preview.take()
                {
                    return Some(p);
                }
                if q.closed {
                    return None;
                }
            }
            notified.await;
        }
    }

    fn preview_superseded(&self, segment: &str) -> bool {
        let q = self.state.lock().unwrap();
        q.closed || q.finals.iter().any(|p| p.segment == segment)
    }
}

pub(super) struct Capture {
    pub id: Option<String>,
    segmenter: Segmenter,
    queue: Arc<AudioQueue>,
    out: mpsc::Sender<Out>,
    worker: JoinHandle<()>,
}

struct Context {
    s: AppState,
    uid: String,
    auth: String,
    r: Value,
    cid: Option<String>,
    out: mpsc::Sender<Out>,
}

impl Capture {
    pub fn new(
        s: AppState,
        uid: String,
        auth: String,
        r: Value,
        cid: Option<String>,
        out: mpsc::Sender<Out>,
    ) -> Self {
        let mut intervals =
            s.db.lock()
                .unwrap()
                .query_row(
                    "SELECT silence_ms,max_segment_ms,preview_ms FROM speech_settings WHERE id=1",
                    [],
                    |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?]),
                )
                .unwrap_or([560, 6000, 800]);
        if asr::flag("SPEECH_STREAMING", true) {
            intervals[2] = 320
        }
        let limit = envnum("AUDIO_QUEUE_SIZE", 4, 1, 16);
        let queue = Arc::new(AudioQueue::new(limit));
        Self {
            id: cid.clone(),
            segmenter: Segmenter::new(intervals),
            out: out.clone(),
            queue: queue.clone(),
            worker: tokio::spawn(run(
                Context {
                    s,
                    uid,
                    auth,
                    r,
                    cid,
                    out,
                },
                queue,
            )),
        }
    }

    pub fn feed(&mut self, data: &[u8]) -> Result<(), ()> {
        for p in self.segmenter.feed(data) {
            self.queue.offer(p)?;
        }
        Ok(())
    }

    pub async fn stop(mut self, flush: bool) {
        let tail = if flush {
            self.segmenter.flush(true)
        } else {
            None
        };
        self.queue.close(tail);
        if tokio::time::timeout(Duration::from_secs(15), &mut self.worker)
            .await
            .is_err()
        {
            let mut event = json!({"type":"error","code":"speech_drain_timeout","detail":"Một đoạn nói trước chưa xử lý xong do quá tải. Hãy kiểm tra hội thoại và nói lại phần bị thiếu."});
            if let Some(id) = self.id {
                event["capture_id"] = json!(id)
            }
            let _ = self.out.try_send(Out::Event(event));
            self.worker.abort();
            let _ = self.worker.await;
        }
    }
}

struct Display {
    version: i64,
    active: bool,
    translation: String,
    source: String,
    side: Option<String>,
}

struct Turn {
    id: String,
    parts: Vec<String>,
    votes_a: usize,
    votes_b: usize,
    display: Arc<Mutex<Display>>,
    draft: Option<JoinHandle<()>>,
}

impl Turn {
    fn new(id: &str) -> Self {
        Self {
            id: id.into(),
            parts: vec![],
            votes_a: 0,
            votes_b: 0,
            display: Arc::new(Mutex::new(Display {
                version: 0,
                active: true,
                translation: String::new(),
                source: String::new(),
                side: None,
            })),
            draft: None,
        }
    }

    fn record_vote(&mut self, side: Option<&str>, weight: usize) {
        let w = weight.max(1);
        match side {
            Some("A") => self.votes_a += w,
            Some("B") => self.votes_b += w,
            _ => {}
        }
    }

    fn committed_speaker(&self) -> Option<String> {
        resolve_speaker(self.votes_a, self.votes_b, None, 0)
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.display.lock().unwrap().active = false;
        if let Some(h) = self.draft.take() {
            h.abort();
        }
    }
}

/// Resolve the turn's speaker from accumulated character-weighted votes without letting
/// an uncertain (`None`) tail segment erase a previously identified speaker.
fn resolve_speaker(
    votes_a: usize,
    votes_b: usize,
    pending_side: Option<&str>,
    pending_weight: usize,
) -> Option<String> {
    let mut a = votes_a;
    let mut b = votes_b;
    if pending_weight > 0 {
        match pending_side {
            Some("A") => a += pending_weight,
            Some("B") => b += pending_weight,
            _ => {}
        }
    }
    if a > 0 && b == 0 {
        Some("A".into())
    } else if b > 0 && a == 0 {
        Some("B".into())
    } else if a > 0 && b > 0 {
        if a >= b * 3 {
            Some("A".into())
        } else if b >= a * 3 {
            Some("B".into())
        } else {
            None
        }
    } else {
        None
    }
}

fn publish(c: &Context, id: &str, d: &mut Display, phase: &str, translation: &str) {
    d.version += 1;
    c.s.realtime.broadcast(
        c.r["id"].as_str().unwrap(),
        json!({"type":"transcript.partial","segment_id":id,"turn_id":id,"version":d.version,"phase":phase,"text":d.source,"speaker":d.side,"translation":translation,"user_id":c.uid}),
    );
}

fn join_parts(parts: &[String], extra: &str, src: Option<&str>) -> String {
    parts
        .iter()
        .map(String::as_str)
        .chain((!extra.is_empty()).then_some(extra))
        .collect::<Vec<_>>()
        .join(if matches!(src, Some("zh" | "ja")) {
            ""
        } else {
            " "
        })
}

async fn run(c: Context, queue: Arc<AudioQueue>) {
    let c = Arc::new(c);
    let rid = c.r["id"].as_str().unwrap();
    let remote = c.r["mode"] == "remote";
    let mut turn: Option<Turn> = None;
    let mut failed = String::new();
    let error = || {
        let mut e = json!({"type":"error","code":"speech_failed","detail":"Không nhận dạng được đoạn nói. Hãy thử lại hoặc nhập chữ."});
        if let Some(id) = &c.cid {
            e["capture_id"] = json!(id)
        }
        let _ = c.out.try_send(Out::Event(e));
    };
    let confidence = std::env::var("LANGUAGE_CONFIDENCE")
        .ok()
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(0.6);
    let draft_interval = Duration::from_millis(
        envnum("LIVE_DRAFT_INTERVAL_MS", 650, 250, 3000) as u64,
    );
    let lang = if remote {
        json!(direction(&c.r, c.r["side"].as_str()).0)
    } else {
        json!([c.r["language_a"], c.r["language_b"]])
    };
    while let Some(p) = queue.next().await {
        if p.turn == failed || (!p.commit && queue.preview_superseded(&p.segment)) {
            continue;
        }
        let result = if p.pcm.is_empty() {
            Ok(Some(json!({"text":""})))
        } else {
            asr::infer(&p.pcm, &lang, &p.segment, p.commit).await
        };
        let result = match result {
            Ok(Some(v)) => v,
            Ok(None) => continue,
            Err(()) => {
                error();
                if p.commit {
                    failed = p.turn;
                    if let Some(t) = turn.take() {
                        let mut d = t.display.lock().unwrap();
                        d.source.clear();
                        publish(&c, &t.id, &mut d, "closed", "");
                    }
                }
                continue;
            }
        };
        if !p.commit && queue.preview_superseded(&p.segment) {
            continue;
        }
        let side = if remote {
            c.r["side"].as_str()
        } else if result["confidence"].as_f64().unwrap_or(0.) < confidence {
            None
        } else if result["language"] == c.r["language_a"] {
            Some("A")
        } else if result["language"] == c.r["language_b"] {
            Some("B")
        } else {
            None
        }
        .map(str::to_owned);
        let text = result["text"].as_str().unwrap_or("").trim();

        // In shared auto mode, if a committed continuation segment clearly switches
        // to the other speaker (e.g. Person B spoke right after Person A without a long pause),
        // close Person A's turn cleanly first instead of merging both into `needs_speaker`.
        if !remote && p.commit && !text.is_empty() {
            let switched = turn.as_ref().is_some_and(|t| {
                !t.parts.is_empty()
                    && matches!(
                        (t.committed_speaker().as_deref(), side.as_deref()),
                        (Some("A"), Some("B")) | (Some("B"), Some("A"))
                    )
            });
            if switched && let Some(prev) = turn.take() {
                let prev_speaker = prev.committed_speaker();
                let (prev_src, _) = direction(&c.r, prev_speaker.as_deref());
                let prev_text = join_parts(&prev.parts, "", prev_src);
                {
                    let mut d = prev.display.lock().unwrap();
                    d.source = prev_text.clone();
                    d.side = prev_speaker.clone();
                    d.active = false;
                    let tr = d.translation.clone();
                    publish(&c, &prev.id, &mut d, "finalizing", &tr);
                }
                if !prev_text.is_empty()
                    && submit(
                        &c.s,
                        rid,
                        &c.auth,
                        &json!({"text":prev_text,"speaker":prev_speaker,"client_message_id":format!("audio:{}",prev.id)}),
                        true,
                    )
                    .is_err()
                {
                    error();
                }
            }
        }

        let turn_id_for_new = if turn.is_none() && p.turn != p.segment {
            p.segment.as_str()
        } else {
            p.turn.as_str()
        };
        let t = turn.get_or_insert_with(|| Turn::new(turn_id_for_new));
        let text_weight = text.chars().count();
        let speaker = if remote {
            c.r["side"].as_str().map(str::to_owned)
        } else {
            resolve_speaker(t.votes_a, t.votes_b, side.as_deref(), text_weight)
        };
        let (src, dst) = direction(&c.r, speaker.as_deref());
        let source = join_parts(&t.parts, text, src);
        if p.commit && !text.is_empty() {
            t.parts.push(text.into());
            t.record_vote(side.as_deref(), text_weight);
        }
        let active_turn_id = t.id.clone();
        let mut d = t.display.lock().unwrap();
        let changed = d.source != source || d.side != speaker;
        if d.side != speaker {
            // Only clear live draft translation when speaker/direction changed; keep
            // the latest draft visible while the same speaker keeps talking.
            d.translation.clear();
        }
        let translation = d.translation.clone();
        d.source = source.clone();
        d.side = speaker.clone();
        d.active = !p.end;
        if !source.is_empty() {
            publish(
                &c,
                &active_turn_id,
                &mut d,
                if p.end { "finalizing" } else { "listening" },
                &translation,
            );
        }
        drop(d);
        if p.end {
            if !source.is_empty()
                && submit(
                    &c.s,
                    rid,
                    &c.auth,
                    &json!({"text":source,"speaker":speaker,"client_message_id":format!("audio:{active_turn_id}")}),
                    true,
                )
                .is_err()
            {
                error();
            }
            turn = None;
        } else if changed
            && asr::flag("LIVE_TRANSLATION_DRAFTS", true)
            && !source.is_empty()
            && source.chars().count() <= 4000
            && src.is_some()
            && dst.is_some()
            && t.draft.as_ref().is_none_or(|task| task.is_finished())
        {
            let display = t.display.clone();
            let c = c.clone();
            let id = active_turn_id;
            // Coalesce rapid source changes; one request at a time per turn.
            t.draft = Some(tokio::spawn(async move {
                loop {
                    let (source, side) = {
                        let d = display.lock().unwrap();
                        if !d.active {
                            break;
                        }
                        (d.source.clone(), d.side.clone())
                    };
                    let (Some(src), Some(dst)) = direction(&c.r, side.as_deref()) else {
                        break;
                    };
                    if source.is_empty() || source.chars().count() > 4000 {
                        break;
                    }
                    let start = tokio::time::Instant::now();
                    if let Some(tr) =
                        gateway::draft(&c.s, c.r["id"].as_str().unwrap(), &source, src, dst).await
                    {
                        let mut d = display.lock().unwrap();
                        if d.active && d.source == source && d.side == side {
                            d.translation = tr.clone();
                            publish(&c, &id, &mut d, "listening", &tr);
                        }
                    }
                    tokio::time::sleep_until(start + draft_interval).await;
                    let d = display.lock().unwrap();
                    if !d.active || d.source == source && d.side == side {
                        break;
                    }
                }
            }));
        }
    }
    if let Some(t) = turn {
        let mut d = t.display.lock().unwrap();
        d.source.clear();
        publish(&c, &t.id, &mut d, "closed", "");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segment_cap_does_not_close_turn_and_silence_crosses_boundary() {
        let mut s = Segmenter::new([400, 1000, 600]);
        let f = [0; 640];
        let mut pieces = vec![];
        for i in 0..65 {
            if let Some(p) = s.frame(&f, i < 45) {
                pieces.push(p)
            }
        }
        let commits = pieces.iter().filter(|p| p.commit).collect::<Vec<_>>();
        assert_eq!(commits.len(), 2);
        assert!(!commits[0].end && commits[1].end);
        assert_eq!(commits[0].turn, commits[1].turn);
        assert!(commits[1].pcm.is_empty());
    }

    #[test]
    fn short_noise_does_not_create_turn() {
        let mut s = Segmenter::new([200, 1000, 400]);
        for _ in 0..5 {
            assert!(s.frame(&[0; 640], true).is_none());
        }
        assert!(s.flush(true).is_none());
    }

    #[test]
    fn short_reply_creates_turn() {
        let mut s = Segmenter::new([200, 1000, 400]);
        for _ in 0..6 {
            assert!(s.frame(&[0; 640], true).is_none());
        }
        let piece = s.flush(true).expect("120ms short reply should commit");
        assert!(piece.commit && piece.end);
    }

    #[test]
    fn trailing_silence_is_trimmed_to_acoustic_tail() {
        let mut s = Segmenter::new([600, 4000, 1000]);
        let f = [0; 640];
        let mut final_piece = None;
        // 20 frames (400 ms) voice + 30 frames (600 ms) silence triggers end.
        for i in 0..50 {
            if let Some(p) = s.frame(&f, i < 20) {
                if p.commit {
                    final_piece = Some(p);
                }
            }
        }
        let piece = final_piece.expect("should finalize after 600ms silence");
        // Kept = 400 ms voice + 160 ms tail = 560 ms = 17920 bytes (trimmed 440 ms).
        assert_eq!(piece.pcm.len(), (400 + TRAILING_SILENCE_KEEP_MS) * 32);
    }

    #[test]
    fn uncertain_tail_segment_does_not_poison_known_speaker() {
        let mut t = Turn::new("t1");
        t.record_vote(Some("A"), 20);
        // Second segment returns None -> speaker must remain A.
        assert_eq!(
            resolve_speaker(t.votes_a, t.votes_b, None, 4).as_deref(),
            Some("A")
        );
        // Strong dominance still resolves; balanced conflict stays None.
        assert_eq!(
            resolve_speaker(24, 0, Some("B"), 6).as_deref(),
            Some("A")
        );
        assert_eq!(resolve_speaker(10, 0, Some("B"), 10), None);
    }

    #[test]
    fn newer_preview_does_not_suppress_in_flight_preview_but_same_segment_final_does() {
        let q = AudioQueue::new(4);
        let mk = |seg: &str, commit: bool, pcm_len: usize| Piece {
            segment: seg.into(),
            turn: "t1".into(),
            pcm: vec![0; pcm_len],
            commit,
            end: commit,
        };
        // Worker already popped preview #1; preview #2 arrives while #1 is in ASR.
        q.offer(mk("s1", false, 640)).unwrap();
        assert!(!q.preview_superseded("s1"));
        // Preview #3 coalesces over #2 (always keeping the freshest snapshot).
        q.offer(mk("s1", false, 1280)).unwrap();
        assert_eq!(q.state.lock().unwrap().preview.as_ref().unwrap().pcm.len(), 1280);
        assert!(!q.preview_superseded("s1"));
        // Once final for s1 arrives, stale preview for s1 IS superseded and queued preview is cleared.
        q.offer(mk("s1", true, 1600)).unwrap();
        assert!(q.state.lock().unwrap().preview.is_none());
        assert!(q.preview_superseded("s1"));
    }
}
