//! One isolated inference process; dropping a socket never cancels a partially read reply.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    process::Stdio,
    sync::{
        Arc, OnceLock,
        atomic::{AtomicU8, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::{mpsc, oneshot},
};

struct Job {
    request: Value,
    done: oneshot::Sender<Result<Value, ()>>,
}
struct Service {
    status: Arc<AtomicU8>,
    queue: mpsc::Sender<Job>,
}
static SERVICE: OnceLock<Service> = OnceLock::new();
pub(super) fn flag(name: &str, fallback: bool) -> bool {
    std::env::var(name).map_or(fallback, |s| {
        matches!(s.to_ascii_lowercase().as_str(), "1" | "true" | "on" | "yes")
    })
}
pub fn init() {
    SERVICE.get_or_init(service);
}
fn service() -> Service {
    let enabled = flag("SPEECH_ENABLED", true);
    let status = Arc::new(AtomicU8::new(if enabled { 1 } else { 0 }));
    let (queue, receiver) = mpsc::channel::<Job>(16);
    if enabled {
        let state = status.clone();
        tokio::spawn(async move {
            let result = worker(&state, receiver).await;
            state.store(3, Ordering::Release);
            if let Err(error) = result {
                eprintln!("ASR unavailable: {error}");
            }
        });
    }
    Service { status, queue }
}
async fn worker(state: &AtomicU8, mut jobs: mpsc::Receiver<Job>) -> anyhow::Result<()> {
    let backend = std::env::var_os("TRANSQORA_PYTHONPATH").unwrap_or_else(|| "backend".into());
    let python = std::env::var_os("TRANSQORA_PYTHON").unwrap_or_else(|| {
        if std::path::Path::new(".venv/bin/python").exists() {
            ".venv/bin/python".into()
        } else {
            "python3".into()
        }
    });
    let mut command = Command::new(python);
    // Inference needs model/cache settings, not database or application secrets.
    for key in [
        "TRANSLATION_API_KEY",
        "SETTINGS_ENCRYPTION_KEY",
        "ADMIN_PASSWORD",
        "BOOTSTRAP_ADMIN_PASSWORD",
        "CLOUDFLARE_TUNNEL_TOKEN",
        "DATABASE_URL",
    ] {
        command.env_remove(key);
    }
    let mut child = command
        .args(["-u", "-m", "scripts.rust_asr"])
        .env("PYTHONPATH", backend)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    let mut stdin = child.stdin.take().unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let start: Value = serde_json::from_str(
        &lines
            .next_line()
            .await?
            .ok_or_else(|| anyhow::anyhow!("worker exited during startup"))?,
    )?;
    anyhow::ensure!(start["ready"] == true, "model failed to initialize");
    state.store(2, Ordering::Release);
    loop {
        let job = tokio::select! {
            job = jobs.recv() => match job { Some(job) => job, None => break },
            _ = child.wait() => anyhow::bail!("worker exited"),
        };
        if job.done.is_closed() {
            continue;
        }
        let response = tokio::time::timeout(Duration::from_secs(120), async {
            stdin.write_all(job.request.to_string().as_bytes()).await?;
            stdin.write_all(b"\n").await?;
            stdin.flush().await?;
            let line = lines
                .next_line()
                .await?
                .ok_or_else(|| anyhow::anyhow!("worker exited during inference"))?;
            Ok::<Value, anyhow::Error>(serde_json::from_str(&line)?)
        })
        .await??;
        let _ = job.done.send(if response["text"].is_string() {
            Ok(response)
        } else {
            Err(())
        });
    }
    Ok(())
}
pub fn status() -> &'static str {
    match SERVICE.get().map(|s| s.status.load(Ordering::Acquire)) {
        Some(0) => "disabled",
        Some(2) => "ready",
        Some(3) => "error",
        _ => "loading",
    }
}
pub async fn infer(
    pcm: &[u8],
    language: &Value,
    segment: &str,
    final_piece: bool,
) -> Result<Option<Value>, ()> {
    let service = SERVICE.get().ok_or(())?;
    if status() != "ready" {
        return Err(());
    }
    if !final_piece && service.queue.capacity() != service.queue.max_capacity() {
        return Ok(None);
    }
    let (done, rx) = oneshot::channel();
    service.queue.send(Job{request:json!({"pcm":STANDARD.encode(pcm),"language":language,"segment":segment,"final":final_piece}),done}).await.map_err(|_|())?;
    rx.await.map_err(|_| ())?.map(Some)
}
