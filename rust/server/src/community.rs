//! Public feedback and support pages; moderation, revision checks and normalized QR images.
use crate::{AppState, ErrorBody, authorize, detail, realtime};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, patch},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageDecoder, ImageFormat, Limits};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Value, json};
use std::{collections::HashMap, io::Cursor};

type R<T> = Result<T, ErrorBody>;
fn err(status: StatusCode, text: &str) -> ErrorBody {
    detail(status, text)
}
fn sql(_: rusqlite::Error) -> ErrorBody {
    err(StatusCode::INTERNAL_SERVER_ERROR, "database_unavailable")
}
fn invalid() -> ErrorBody {
    err(
        StatusCode::UNPROCESSABLE_ENTITY,
        "Nội dung yêu cầu không hợp lệ.",
    )
}
fn fields(v: &Value, allowed: &[&str]) -> R<()> {
    if v.as_object()
        .is_some_and(|o| o.keys().all(|k| allowed.contains(&k.as_str())))
    {
        Ok(())
    } else {
        Err(invalid())
    }
}
fn text<'a>(v: &'a Value, k: &str, min: usize, max: usize) -> R<&'a str> {
    v[k].as_str()
        .map(str::trim)
        .filter(|s| (min..=max).contains(&s.chars().count()))
        .ok_or_else(invalid)
}
fn feedback(r: &Row, admin: bool) -> rusqlite::Result<Value> {
    let mut v = json!({"id":r.get::<_,String>(0)?,"author_name":r.get::<_,String>(1)?,"content":r.get::<_,String>(2)?,"created_at":format!("{}+00:00",r.get::<_,String>(3)?.replace(' ',"T"))});
    if admin {
        v["is_hidden"] = json!(r.get::<_, bool>(4)?)
    }
    Ok(v)
}
const COLS: &str = "id,author_name,content,created_at,is_hidden";
fn list(db: &Connection, q: HashMap<String, String>, admin: bool) -> R<Json<Value>> {
    let num = |key, default: &str| {
        q.get(key)
            .map(|s| s.as_str())
            .unwrap_or(default)
            .parse::<i64>()
            .map_err(|_| invalid())
    };
    let page = num("page", "1")?;
    let size = num("page_size", "20")?;
    if page < 1 || !(1..=100).contains(&size) {
        return Err(invalid());
    }
    let filter = match if admin {
        q.get("status").map(String::as_str).unwrap_or("all")
    } else {
        "visible"
    } {
        "all" => "1",
        "visible" => "is_hidden=0",
        "hidden" => "is_hidden=1",
        _ => return Err(invalid()),
    };
    let total: i64 = db
        .query_row(
            &format!("SELECT count(*) FROM feedback WHERE {filter}"),
            [],
            |r| r.get(0),
        )
        .map_err(sql)?;
    let mut st=db.prepare(&format!("SELECT {COLS} FROM feedback WHERE {filter} ORDER BY created_at DESC,id DESC LIMIT ?1 OFFSET ?2")).map_err(sql)?;
    let items = st
        .query_map(params![size, (page - 1).saturating_mul(size)], |r| {
            feedback(r, admin)
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    Ok(Json(
        json!({"items":items,"total":total,"page":page,"page_size":size}),
    ))
}
async fn public_list(
    State(s): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> R<Json<Value>> {
    list(&s.db.lock().unwrap(), q, false)
}
async fn admin_list(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> R<Json<Value>> {
    authorize(&s, &h, true)?;
    list(&s.db.lock().unwrap(), q, true)
}
async fn post_feedback(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> R<Response> {
    let mut db = s.db.lock().unwrap();
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let id = realtime::user(&tx, &realtime::digest(&h)?)?;
    let (guest, name): (bool, String) = tx
        .query_row(
            "SELECT is_guest,coalesce(nullif(name,''),username) FROM users WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(sql)?;
    if guest {
        return Err(err(
            StatusCode::FORBIDDEN,
            "Tài khoản khách không được thực hiện thao tác này.",
        ));
    }
    fields(&v, &["content", "client_request_id"])?;
    let content = text(&v, "content", 10, 2000)?;
    let key = text(&v, "client_request_id", 8, 100)?;
    if let Some(old) = tx
        .query_row(
            &format!("SELECT {COLS} FROM feedback WHERE author_id=?1 AND client_request_id=?2"),
            params![id, key],
            |r| feedback(r, false),
        )
        .optional()
        .map_err(sql)?
    {
        if old["content"] != content {
            return Err(err(
                StatusCode::CONFLICT,
                "Mã yêu cầu đã được sử dụng cho nội dung khác.",
            ));
        }
        return Ok(Json(old).into_response());
    }
    let count:i64=tx.query_row("SELECT count(*) FROM feedback WHERE author_id=?1 AND julianday(created_at)>julianday('now','-1 minute')",[&id],|r|r.get(0)).map_err(sql)?;
    if count >= 5 {
        return Ok((
            StatusCode::TOO_MANY_REQUESTS,
            [("retry-after", "60")],
            Json(json!({"detail":"Bạn chỉ có thể gửi 5 góp ý mới mỗi phút."})),
        )
            .into_response());
    }
    let fid = uuid::Uuid::new_v4().to_string();
    tx.execute("INSERT INTO feedback (id,author_id,author_name,content,client_request_id,created_at) VALUES(?1,?2,?3,?4,?5,?6)",params![fid,id,name,content,key,chrono::Utc::now().naive_utc()]).map_err(sql)?;
    let row = tx
        .query_row(
            &format!("SELECT {COLS} FROM feedback WHERE id=?1"),
            [fid],
            |r| feedback(r, false),
        )
        .map_err(sql)?;
    tx.commit().map_err(sql)?;
    Ok((StatusCode::CREATED, Json(row)).into_response())
}
async fn moderate(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(v): Json<Value>,
) -> R<Json<Value>> {
    authorize(&s, &h, true)?;
    fields(&v, &["is_hidden"])?;
    let hide = v["is_hidden"].as_bool().ok_or_else(invalid)?;
    let db = s.db.lock().unwrap();
    if db
        .execute(
            "UPDATE feedback SET is_hidden=?1 WHERE id=?2",
            params![hide, id],
        )
        .map_err(sql)?
        == 0
    {
        return Err(err(StatusCode::NOT_FOUND, "Không tìm thấy góp ý."));
    }
    Ok(Json(
        db.query_row(
            &format!("SELECT {COLS} FROM feedback WHERE id=?1"),
            [id],
            |r| feedback(r, true),
        )
        .map_err(sql)?,
    ))
}
fn support(db: &Connection) -> R<Json<Value>> {
    Ok(Json(db.query_row("SELECT content,revision,qr_image IS NOT NULL FROM support_settings WHERE id=1",[],|r|{let revision:i64=r.get(1)?;Ok(json!({"content":r.get::<_,String>(0)?,"revision":revision,"qr_url":r.get::<_,bool>(2)?.then(||format!("/api/support/qr?revision={revision}"))}))}).map_err(sql)?))
}
async fn read(State(s): State<AppState>) -> R<Json<Value>> {
    support(&s.db.lock().unwrap())
}
async fn admin_read(State(s): State<AppState>, h: HeaderMap) -> R<Json<Value>> {
    authorize(&s, &h, true)?;
    support(&s.db.lock().unwrap())
}
async fn qr(State(s): State<AppState>) -> R<Response> {
    let db = s.db.lock().unwrap();
    let (bytes, mime): (Option<Vec<u8>>, Option<String>) = db
        .query_row(
            "SELECT qr_image,qr_media_type FROM support_settings WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(sql)?;
    let (Some(bytes), Some(mime)) = (bytes, mime) else {
        return Err(err(StatusCode::NOT_FOUND, "Chưa thiết lập ảnh QR."));
    };
    Ok((
        [
            ("content-type", mime.as_str()),
            ("content-disposition", "inline; filename=\"support-qr\""),
        ],
        bytes,
    )
        .into_response())
}
const MAX: usize = 2 * 1024 * 1024;
fn image_limits() -> Limits {
    let mut limits = Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(128 * 1024 * 1024);
    limits
}
fn decode(mut d: impl ImageDecoder) -> Option<DynamicImage> {
    let (w, h) = d.dimensions();
    if !(1..=4096).contains(&w) || !(1..=4096).contains(&h) {
        return None;
    }
    d.set_limits(image_limits()).ok()?;
    let orientation = d.orientation().ok()?;
    let mut img = DynamicImage::from_decoder(d).ok()?;
    img.apply_orientation(orientation);
    Some(img)
}
fn normalized(encoded: &str) -> Option<(Vec<u8>, &'static str)> {
    if encoded.len() > MAX.div_ceil(3) * 4 {
        return None;
    }
    let raw = STANDARD.decode(encoded).ok()?;
    if raw.is_empty() || raw.len() > MAX {
        return None;
    }
    let format = image::guess_format(&raw).ok()?;
    let c = Cursor::new(raw);
    let (img, mime) = match format {
        ImageFormat::Png => {
            let d = image::codecs::png::PngDecoder::with_limits(c, image_limits()).ok()?;
            if d.is_apng().ok()? {
                return None;
            }
            (decode(d)?, "image/png")
        }
        ImageFormat::WebP => {
            let d = image::codecs::webp::WebPDecoder::new(c).ok()?;
            if d.has_animation() {
                return None;
            }
            (decode(d)?, "image/webp")
        }
        ImageFormat::Jpeg => (
            decode(image::codecs::jpeg::JpegDecoder::new(c).ok()?)?,
            "image/jpeg",
        ),
        _ => return None,
    };
    let mut out = Cursor::new(Vec::new());
    if format == ImageFormat::Jpeg {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90)
            .encode_image(&img.into_rgb8())
            .ok()?;
    } else {
        DynamicImage::ImageRgba8(img.into_rgba8())
            .write_to(&mut out, format)
            .ok()?;
    }
    Some((out.into_inner(), mime))
}
async fn update(State(s): State<AppState>, h: HeaderMap, Json(v): Json<Value>) -> R<Json<Value>> {
    authorize(&s, &h, true)?;
    fields(&v, &["content", "revision", "qr_base64"])?;
    let content = text(&v, "content", 1, 5000)?;
    let rev = v["revision"]
        .as_i64()
        .filter(|v| *v >= 0)
        .ok_or_else(invalid)?;
    let image = match v.get("qr_base64") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(enc)) => {
            let enc = enc.to_owned();
            Some(Some(tokio::task::spawn_blocking(move||normalized(&enc)).await.map_err(|_|invalid())?.ok_or_else(||err(StatusCode::UNPROCESSABLE_ENTITY,"Dùng ảnh PNG, JPEG hoặc WebP hợp lệ, không động, tối đa 4096 px mỗi chiều."))?))
        }
        _ => return Err(invalid()),
    };
    authorize(&s, &h, true)?;
    let db = s.db.lock().unwrap();
    let update = image.is_some();
    let (blob, mime) = image
        .flatten()
        .map_or((None, None), |(b, m)| (Some(b), Some(m)));
    if db.execute("UPDATE support_settings SET content=?1,revision=revision+1,updated_at=?2,qr_image=CASE WHEN ?3 THEN ?4 ELSE qr_image END,qr_media_type=CASE WHEN ?3 THEN ?5 ELSE qr_media_type END WHERE id=1 AND revision=?6",params![content,chrono::Utc::now().naive_utc(),update,blob,mime,rev]).map_err(sql)?!=1{return Err(err(StatusCode::CONFLICT,"Nội dung đã được cập nhật. Vui lòng tải lại và thử lại."))}
    support(&db)
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/feedback", get(public_list).post(post_feedback))
        .route("/api/admin/feedback", get(admin_list))
        .route("/api/admin/feedback/{id}", patch(moderate))
        .layer(DefaultBodyLimit::max(32768))
        .route("/api/support", get(read))
        .route("/api/support/qr", get(qr))
        .route(
            "/api/admin/support",
            get(admin_read)
                .patch(update)
                .layer(DefaultBodyLimit::max(3 * 1024 * 1024)),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{GenericImageView, Rgb, RgbImage};
    #[test]
    fn reencodes_allowed_images_and_discards_upload_tail() {
        let pixels = DynamicImage::ImageRgb8(RgbImage::from_pixel(19, 31, Rgb([100, 16, 24])));
        for (f, typ) in [
            (ImageFormat::Png, "image/png"),
            (ImageFormat::Jpeg, "image/jpeg"),
            (ImageFormat::WebP, "image/webp"),
        ] {
            let mut out = Cursor::new(Vec::new());
            pixels.write_to(&mut out, f).unwrap();
            let mut raw = out.into_inner();
            raw.extend_from_slice(b"private-upload-metadata");
            let (clean, mime) = normalized(&STANDARD.encode(raw)).unwrap();
            assert_eq!(mime, typ);
            assert_eq!(
                image::load_from_memory(&clean).unwrap().dimensions(),
                (19, 31)
            );
            assert!(!clean.windows(23).any(|w| w == b"private-upload-metadata"));
        }
    }
    #[test]
    fn rejects_invalid_formats_and_extreme_dimensions() {
        assert!(normalized("?").is_none());
        assert!(normalized(&STANDARD.encode(b"<svg/>")).is_none());
        let mut out = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(4097, 1)
            .write_to(&mut out, ImageFormat::Png)
            .unwrap();
        assert!(normalized(&STANDARD.encode(out.into_inner())).is_none());
    }

    #[tokio::test]
    async fn feedback_replay_moderation_quota_and_revision_conflicts() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        let mut h = HeaderMap::new();
        h.insert("cookie", "songngu_session=secret".parse().unwrap());
        db.execute("INSERT INTO users(id,username,name,password_hash,created_at,is_admin) VALUES('u','tester','Tester','unused',CURRENT_TIMESTAMP,1)",[]).unwrap();
        db.execute("INSERT INTO sessions(digest,user_id,expires_at) VALUES(?1,'u',datetime('now','+1 hour'))",[realtime::digest(&h).unwrap()]).unwrap();
        db.execute("INSERT INTO support_settings(id,content,updated_at) VALUES(1,'Original',CURRENT_TIMESTAMP)",[]).unwrap();
        let s = AppState {
            db: std::sync::Arc::new(std::sync::Mutex::new(db)),
            realtime: Default::default(),
        };
        let post = |i| {
            post_feedback(
                State(s.clone()),
                h.clone(),
                Json(
                    json!({"content":"a useful suggestion","client_request_id":format!("request-{i}")}),
                ),
            )
        };
        assert_eq!(post(0).await.unwrap().status(), 201);
        assert_eq!(post(0).await.unwrap().status(), 200);
        for i in 1..5 {
            assert_eq!(post(i).await.unwrap().status(), 201);
        }
        let limited = post(5).await.unwrap();
        assert_eq!(limited.status(), 429);
        assert_eq!(limited.headers()["retry-after"], "60");
        let all = public_list(State(s.clone()), Query(HashMap::new()))
            .await
            .unwrap()
            .0;
        let id = all["items"][0]["id"].as_str().unwrap();
        assert_eq!(all["total"], 5);
        let hidden = moderate(
            State(s.clone()),
            h.clone(),
            Path(id.to_owned()),
            Json(json!({"is_hidden":true})),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(hidden["is_hidden"], true);
        assert_eq!(
            public_list(State(s.clone()), Query(HashMap::new()))
                .await
                .unwrap()
                .0["total"],
            4
        );
        let change = || {
            update(
                State(s.clone()),
                h.clone(),
                Json(json!({"content":" Edit ","revision":0})),
            )
        };
        assert_eq!(
            change().await.unwrap().0,
            json!({"content":"Edit","revision":1,"qr_url":null})
        );
        assert_eq!(change().await.unwrap_err().0, 409);
        s.db.lock()
            .unwrap()
            .execute("UPDATE users SET is_guest=1 WHERE id='u'", [])
            .unwrap();
        assert_eq!(post(10).await.unwrap_err().0, 403);
        assert_eq!(change().await.unwrap_err().0, 403);
    }
}
