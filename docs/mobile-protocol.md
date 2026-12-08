# Đặc tả API & WebSocket cho App Mobile (React Native / Expo)

Tài liệu này mô tả hợp đồng giao tiếp giữa ứng dụng mobile **Transqora (Expo)** và máy chủ mặc định **Rust Axum (`rust/server`)**.

- **REST Base URL:** `https://<domain>/api`
- **WebSocket Base URL:** `wss://<domain>/ws`
- **Lưu ý Reverse Proxy / Nginx:** Qua domain công khai (`frontend/nginx.conf`), chỉ `/api/*` và `/ws/*` được proxy vào backend; các endpoint nội bộ `/health/live`, `/health/ready` không công khai qua Nginx. Mobile dùng `GET /api/auth/me` (200/401) để kiểm tra phiên và `GET /api/config` để kiểm tra trạng thái ASR (`speech`) và gateway dịch.
- **Lưu ý Origin:** Ứng dụng native (React Native `fetch` / `WebSocket`) **không gửi header `Origin`**. Middleware bảo vệ Origin trên server tự động cho phép các request không có `Origin` trong khi vẫn giữ chống CSRF chặt chẽ cho trình duyệt web.

---

## 1. Xác thực phiên (Bearer Token)

Máy chủ hỗ trợ song song Cookie `HttpOnly` (cho Web) và `Authorization: Bearer <token>` (cho Mobile) trên **cùng bảng `sessions`** (lưu digest SHA-256).

### Khởi tạo phiên (Opt-in cho Mobile)
Gửi kèm header `X-Auth-Mode: bearer` ở 3 endpoint khởi tạo phiên:
- `POST /api/auth/login`
- `POST /api/auth/register`
- `POST /api/rooms/join` *(khi người chưa đăng nhập tham gia bằng mã mời khách)*

**Hành vi máy chủ khi có `X-Auth-Mode: bearer`:**
- **Không** trả header `Set-Cookie` (giữ sạch cookie jar ngầm của iOS `NSURLSession` / Android `OkHttp`).
- Bổ sung 2 trường vào JSON trả về:
  - `session_token`: chuỗi token bí mật (lưu ngay vào `expo-secure-store`).
  - `session_expires_at`: thời điểm hết hạn ISO-8601 UTC (mặc định theo `SESSION_DAYS`, 7–30 ngày).
- Nếu user **đã đăng nhập** (gửi kèm `Authorization: Bearer <token>`) gọi `POST /api/rooms/join`, máy chủ không tạo khách mới và không trả `session_token` mới.

### Sử dụng & Thu hồi phiên
- Gắn header `Authorization: Bearer <session_token>` cho **mọi** request REST cần đăng nhập và cả handshake WebSocket:
  ```ts
  const ws = new WebSocket(
    `wss://${HOST}/ws/rooms/${roomId}${fromSeq ? `?from_sequence=${fromSeq}` : ''}`,
    undefined,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  ```
- **Thứ tự ưu tiên:** Nếu request có header `Authorization`, máy chủ chỉ kiểm tra `Bearer <token>` (sai định dạng trả ngay `401`, không rơi xuống cookie).
- **Đăng xuất:** Gọi `POST /api/auth/logout` với `Authorization: Bearer <token>` và `X-Auth-Mode: bearer` → xóa phiên trong SQLite, đóng WebSocket đang mở bằng mã `4401`, trả `204 No Content`.
- **Đổi mật khẩu (`POST /api/auth/password`):** Giữ lại đúng phiên Bearer hiện tại và tự động thu hồi tất cả phiên khác (web/thiết bị khác).
- **Xử lý hết hạn / bị thu hồi:** Khi nhận HTTP `401` (ngoài `/api/auth/login`) hoặc WebSocket đóng với mã `4401`, xóa `session_token` trong `expo-secure-store` và đưa người dùng về màn hình đăng nhập.

---

## 2. Danh mục REST API cho Mobile MVP

### Trạng thái máy chủ & cấu hình
| Method | Path | Auth | Mô tả |
|---|---|---|---|
| `GET` | `/health/live` | Không | Kiểm tra máy chủ HTTP sống (`{"status":"ok"}`) |
| `GET` | `/health/ready` | Không | Trạng thái sẵn sàng ASR: `200` (`"ready"`) hoặc `503` (`"warming_up"`) |
| `GET` | `/api/config` | Bearer | Danh sách 8 ngôn ngữ (`languages`), `translation_configured`, `speech` (`"ready" \| "loading" \| "disabled" \| "error"`) |

### Tài khoản & Phiên
| Method | Path | Auth | Body / Ghi chú |
|---|---|---|---|
| `POST` | `/api/auth/register` | Không (+ `X-Auth-Mode: bearer`) | `{ username, password, password_confirmation, name, email }` → `201` User + `session_token` |
| `POST` | `/api/auth/login` | Không (+ `X-Auth-Mode: bearer`) | `{ username, password }` → `200` User + `session_token` |
| `GET` | `/api/auth/me` | Bearer | Trả hồ sơ user hiện tại (`id, username, name, email, is_guest, is_admin, must_change_password`) |
| `PATCH` | `/api/auth/me` | Bearer (không phải khách) | `{ email }` → `200` User |
| `POST` | `/api/auth/password` | Bearer (không phải khách) | `{ current_password, new_password, new_password_confirmation }` → `200` User |
| `POST` | `/api/auth/logout` | Bearer (+ `X-Auth-Mode: bearer`) | `204 No Content` |

### Phòng hội thoại, Lời mời & Tin nhắn
| Method | Path | Auth | Body / Ghi chú |
|---|---|---|---|
| `GET` | `/api/rooms` | Bearer | Danh sách phòng user đang tham gia (sắp xếp theo `updated_at DESC`) |
| `POST` | `/api/rooms` | Bearer (không phải khách) | `{ title?, mode: "shared"\|"remote", language_a, language_b }` → `201` Room |
| `GET` | `/api/rooms/{id}` | Bearer | Thông tin chi tiết phòng + `members` + `side` (`"A"` hoặc `"B"`) |
| `DELETE` | `/api/rooms/{id}` | Bearer (chủ phòng) | Xóa phòng, broadcast `room.deleted` và đóng WS (`1000`) → `204` |
| `POST` | `/api/rooms/{id}/invite` | Bearer (chủ phòng `remote`) | Tạo token mời dùng 1 lần (hết hạn 24h) → `{ token, expires_at }`. Link web chuẩn: `https://<domain>/join#token=<token>` |
| `POST` | `/api/rooms/join` | Không hoặc Bearer (+ `X-Auth-Mode: bearer`) | `{ token }` → `200` Room (+ `session_token`, `session_expires_at` nếu tạo phiên khách mới) |
| `GET` | `/api/rooms/{id}/messages` | Bearer | Phân trang lịch sử: `?before=<sequence>&limit=50` (1–100) → `{ messages, has_more }` |
| `POST` | `/api/rooms/{id}/messages` | Bearer | Gửi tin nhắn chữ: `{ client_message_id, text, speaker? }` → `201` Message |
| `POST` | `/api/rooms/{id}/messages/{mid}/retry` | Bearer | Thử dịch lại câu bị lỗi (`status === "error"`) → `200` Message |
| `POST` | `/api/rooms/{id}/messages/{mid}/speaker` | Bearer (`shared`) | Gán/đổi người nói `{ speaker: "A"\|"B" }` → `200` Message |

### Cộng đồng (tùy chọn trên Mobile)
| Method | Path | Auth | Mô tả |
|---|---|---|---|
| `GET` | `/api/feedback` | Không | Danh sách góp ý công khai (`?page=1&page_size=20`) |
| `POST` | `/api/feedback` | Bearer (không phải khách) | `{ content, client_request_id }` (10–2000 ký tự, tối đa 5 góp ý/phút) |

---

## 3. Giao thức WebSocket `/ws/rooms/{id}`

### Kết nối & Đồng bộ lại lịch sử
- URL: `wss://<domain>/ws/rooms/{id}` (khi reconnect đã có tin trong RAM, truyền `?from_sequence=<min_loaded_sequence>` để đồng bộ lại toàn bộ bản cập nhật).
- Header bắt buộc: `Authorization: Bearer <session_token>`.
- Ngay khi mở kết nối thành công, server gửi sự kiện đầu tiên là `room.snapshot`.

### Heartbeat (Ping / Pong)
- Server gửi JSON `{"type":"ping"}` mỗi **10 giây** (`WS_PING_INTERVAL`).
- Client **bắt buộc** trả lời ngay `{"type":"pong"}`. Nếu quá **30 giây** (`WS_PONG_DEADLINE`) không nhận `pong`, server sẽ ngắt kết nối.
- **Lưu ý:** Gửi frame audio binary **không** thay thế cho `pong`.

### Quy chuẩn luồng Audio (Binary WebSocket Frame)
- **Định dạng:** PCM raw không header WAV — **16-bit signed little-endian (`s16le`)**, **1 kênh (mono)**, **16.000 Hz**.
- **Kích thước gói:** Độ dài byte phải là **số chẵn** và **`<= 32.000` bytes** (tối đa 1 giây âm thanh/gói; giới hạn frame WS là 32.768 bytes).
- **Khuyến nghị mobile:** Gửi mỗi gói **~100 ms = 3.200 bytes** (hoặc bội số của buffer thiết bị như 4.096 / 6.400 bytes — server tự gom thành từng frame VAD 20 ms = 640 bytes).
- **Trình tự bắt buộc:**
  1. Gửi JSON `{"type":"audio.start","capture_id":"<uuid>"}`.
  2. Chờ nhận `{"type":"audio.state","recording":true,"capture_id":"<uuid>"}` rồi mới stream các gói Binary PCM.
  3. Khi người dùng bấm dừng mic, chuyển ứng dụng xuống nền, khóa màn hình hoặc mất mạng: dừng thu âm native ngay và gửi `{"type":"audio.stop","capture_id":"<uuid>"}` (nếu socket còn mở). **Không tự bật lại micro** khi app quay lại nền trước.

### Sự kiện Client → Server (Text JSON)
| `type` | Payload | Mô tả |
|---|---|---|
| `pong` | `{"type":"pong"}` | Phản hồi `ping` từ server |
| `audio.start` | `{"type":"audio.start","capture_id":"<1..128 chars>"}` | Bắt đầu phiên thu âm |
| `audio.stop` | `{"type":"audio.stop","capture_id":"<1..128 chars>"}` | Dừng phiên thu âm và xử lý nốt đoạn cuối |
| `text.submit` | `{"type":"text.submit","client_message_id":"<8..100 chars>","text":"...","speaker":"A"\|"B"?}` | Gửi tin nhắn chữ qua WS |

### Sự kiện Server → Client (Text JSON)
| `type` | Trường chính | Ý nghĩa |
|---|---|---|
| `room.snapshot` | `room, messages, has_more, presence` | Ảnh chụp ban đầu khi vừa mở/reconnect WS |
| `room.presence` | `members: [{ side, online, recording }]` | Trạng thái trực tuyến / đang nói của bên A và B |
| `room.members` | `members` | Cập nhật danh sách thành viên (khi người B vừa vào phòng) |
| `room.deleted` | — | Phòng đã bị xóa; đóng màn hình phòng và quay về danh sách |
| `audio.state` | `recording: bool, capture_id?` | Xác nhận trạng thái thu âm trên server |
| `transcript.partial` | `segment_id, turn_id, version, phase, text, speaker, translation, user_id` | Phụ đề tạm (`phase`: `"listening"` / `"finalizing"`) kèm bản dịch nháp nếu bật |
| `translation.progress` | `room_id, message_id, version, seq, translation` | Dòng dịch chính thức đang stream SSE |
| `message.upsert` | `message` | Thêm mới hoặc cập nhật tin nhắn chính thức (hợp nhất theo `id` và `version`) |
| `message.ack` | `message` | Xác nhận riêng cho `text.submit` |
| `ping` | — | Kiểm tra kết nối; client đáp `{"type":"pong"}` |
| `error` | `code, detail, capture_id?` | Lỗi nghiệp vụ/âm thanh (xem bảng mã lỗi bên dưới) |

### Mã lỗi WebSocket (`error.code`) & Mã đóng kết nối (`close.code`)
- **Mã đóng WS:**
  - `1000`: Đóng bình thường (hoặc phòng bị xóa).
  - `4400`: Gói audio không hợp lệ (`> 32000` bytes hoặc độ dài lẻ).
  - `4401`: Phiên hết hạn, đã đăng xuất hoặc tài khoản bị khóa → **không** reconnect, chuyển về màn hình đăng nhập.
- **Mã lỗi `error.code` phổ biến:**
  - `speech_unavailable`: ASR đang khởi động hoặc tắt.
  - `capture_in_use`: Micro phòng/bên này đang được dùng ở thiết bị/tab khác.
  - `capture_busy`: Phiên micro trước vẫn đang xử lý nốt (tối đa 2 phiên drain).
  - `audio_queue_full`: Quá tải hàng đợi ASR (server tự dừng recording và phát `audio.state { recording: false }`).
  - `speech_failed` / `speech_drain_timeout`: Không nhận dạng được đoạn nói hoặc xử lý quá hạn.
  - `invalid_audio` / `audio_not_started` / `invalid_event` / `request_failed`.
