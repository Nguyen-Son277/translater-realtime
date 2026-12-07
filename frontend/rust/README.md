Thư viện WebAssembly của Transqora đảm nhiệm các phần sau:

- Thu âm: chuyển mẫu micro sang PCM 16 kHz, gom gói khoảng 100 ms và gửi phần dư lúc tắt mic. Mỗi worklet tạo một Wasm instance riêng để giữ nhịp lấy mẫu.
- Phòng: định tuyến sự kiện WebSocket, hợp nhất lịch sử theo mã và phiên bản, loại phụ đề/bản dịch đến muộn, khôi phục lượt đang chốt khi kết nối lại, tính thời gian thử kết nối, hiển thị trạng thái người đối diện và kiểm tra địa chỉ trong lời mời.
- Giao diện: quyết định chuyển trang khi chưa đăng nhập hoặc cần đổi mật khẩu; dựng các tin trong hội thoại (kể cả trạng thái đang dịch, thử lại và chọn người nói), nội dung 18 bài hướng dẫn và các mục trong lịch sử phát hành. React gắn các phần tử vào DOM. Các trang tương tác, quyền micro, WebSocket, bộ hẹn giờ và tương tác bàn phím/cảm ứng vẫn sử dụng React/JavaScript.

Sau khi sửa Rust, chạy từ thư mục frontend:

    rustup target add wasm32-unknown-unknown
    npm run build:wasm
    npm test
    npm run build
    node scripts/check-wasm-microphone.mjs

Bước cuối cần Chromium của Playwright. Nó phát tín hiệu thử 44,1 kHz qua AudioWorklet và kiểm tra một gói PCM; không yêu cầu quyền micro. Bản Wasm được đóng gói trong src/web-core.generated.js để npm và Docker build được trên máy không cài Rust. Đưa cả file đã tạo vào commit khi sửa Rust; prebuild, predev và pretest kiểm tra dấu vân tay mã nguồn, manifest và lockfile.
