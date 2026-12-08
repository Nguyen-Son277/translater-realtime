export const currentVersion = '1.2.0';

// Newest first. Do not invent release dates: add a date only when confirmed.
export const releases = [{
  version: '1.2.0',
  title: {
    vi: 'Nền tảng xác thực Bearer cho ứng dụng di động',
    en: 'Bearer authentication foundation for mobile apps',
    'zh-CN': '面向移动端的 Bearer 认证基础架构',
  },
  features: {
    vi: [
      'Hỗ trợ xác thực bằng Bearer Token (Authorization: Bearer) song song cookie trình duyệt trên toàn bộ REST API và WebSocket phòng hội thoại.',
      'Bổ sung cơ chế cấp phiên chuyên biệt cho ứng dụng di động (X-Auth-Mode: bearer) khi đăng nhập, đăng ký và tham gia phòng bằng mã mời khách mà không ảnh hưởng bảo mật HttpOnly trên web.',
    ],
    en: [
      'Added Bearer Token authentication (Authorization: Bearer) alongside browser cookies across all REST APIs and room WebSocket connections.',
      'Added opt-in mobile session issuance (X-Auth-Mode: bearer) for login, registration and guest invite joins without changing HttpOnly cookie security on web.',
    ],
    'zh-CN': [
      '在所有 REST 接口与房间 WebSocket 连接中新增 Bearer Token（Authorization: Bearer）认证支持，与浏览器 Cookie 并行工作。',
      '为登录、注册和访客邀请加入新增移动端按需令牌模式（X-Auth-Mode: bearer），同时保持网页端 HttpOnly Cookie 安全性不变。',
    ],
  },
  improvements: {
    vi: [
      'Chuẩn hóa đặc tả OpenAPI (BearerAuth, X-Auth-Mode) và bổ sung tài liệu giao thức API/WebSocket/PCM 16 kHz cho ứng dụng di động.',
      'Bổ sung kiểm thử tự động end-to-end cho luồng phiên Bearer trên HTTP và WebSocket, bảo đảm thu hồi phiên đồng bộ khi đổi mật khẩu hoặc đăng xuất.',
    ],
    en: [
      'Updated the OpenAPI specification (BearerAuth, X-Auth-Mode) and added a mobile API, WebSocket and 16 kHz PCM protocol specification.',
      'Added end-to-end automated tests for mobile Bearer sessions over HTTP and WebSocket, verifying synchronized revocation on password change and logout.',
    ],
    'zh-CN': [
      '更新 OpenAPI 规范（BearerAuth、X-Auth-Mode）并补充移动端 API、WebSocket 与 16 kHz PCM 音频协议文档。',
      '补充移动端 Bearer 会话在 HTTP 与 WebSocket 上的端到端自动化测试，确保修改密码和退出登录时同步吊销会话。',
    ],
  },
}, {
  version: '1.1.1',
  title: {
    vi: 'Phụ đề realtime mượt hơn, giữ trọn chữ cuối & tối giản giao diện',
    en: 'Smoother real-time captions, complete final words & cleaner room UI',
    'zh-CN': '更流畅的实时字幕、完整尾字识别与简洁界面',
  },
  features: {
    vi: [
      'Phụ đề tạm hiển thị liên tục theo thời gian thực ngay trong lúc đang nói nhờ hàng đợi 2 làn tách biệt bản xem trước và bản chốt.',
      'Giữ ổn định bản dịch nháp trên khung phụ trong lúc cùng một người đang tiếp tục nói, không còn chớp tắt giữa câu.',
    ],
    en: [
      'Continuous real-time live captions while speaking via a two-lane queue separating previews from final commits.',
      'Keeps the latest draft translation visible in the live caption box while the same speaker continues talking instead of flashing blank.',
    ],
    'zh-CN': [
      '通过分离预览与定稿的双通道队列，在说话过程中持续实时滚动显示字幕。',
      '同一说话人继续发言时保持最新草稿译文稳定显示，不再频繁闪烁清空。',
    ],
  },
  improvements: {
    vi: [
      'Áp dụng kiến trúc lai: dùng streaming với encoder INT8 khi đang nói và giải mã toàn ngữ cảnh khi chốt câu để vừa nhanh vừa đủ dấu câu.',
      'Tắt mặc định dịch streaming (SSE) sang phản hồi JSON tiêu chuẩn để tương thích tốt hơn với các gateway dịch không hỗ trợ SSE.',
      'Gỡ bỏ thanh chọn người nói thủ công A / B thừa thãi ở phòng dùng chung và dọn sạch mã nguồn không còn sử dụng.',
    ],
    en: [
      'Adopted a hybrid ASR pass: INT8-encoder streaming during speech and full-context decoding on finalization for both speed and accurate punctuation.',
      'Disabled translation SSE streaming by default in favor of standard JSON responses for gateways that do not support streaming.',
      'Removed the redundant manual A / B speaker switcher in shared rooms and cleaned up unused code.',
    ],
    'zh-CN': [
      '采用混合识别策略：说话时使用 INT8 编码器流式输出，句末使用完整上下文定稿，兼顾速度与标点准确度。',
      '默认关闭翻译 SSE 流式传输，改用标准 JSON 响应以兼容不支持流式的翻译网关。',
      '移除共用设备房间多余的手动 A / B 切换栏并清理未使用的代码。',
    ],
  },
  fixes: {
    vi: [
      'Khắc phục lỗi phụ đề tạm bị bỏ qua khi gói xem trước kế tiếp đến sớm, khiến chữ trước đây chỉ hiện sau khi nói xong.',
      'Sửa lỗi mất nửa chữ hoặc mất âm tiết cuối câu bằng cách tăng đệm âm cuối lên 320 ms và chốt câu toàn ngữ cảnh.',
      'Khắc phục lỗi suy giảm độ chính xác streaming khi lượng tử hóa INT8 bằng cách giữ decoder và joint ở độ chính xác FP32.',
    ],
    en: [
      'Fixed live partial captions being dropped whenever the next preview arrived early, which previously delayed text until after speech ended.',
      'Fixed clipped final syllables by preserving a 320 ms acoustic tail and running full-context decoding on final commits.',
      'Fixed streaming accuracy degradation under INT8 quantization by keeping the decoder and joint network in FP32.',
    ],
    'zh-CN': [
      '修复新预览分片提前到达时丢弃实时字幕、导致说完才显示文字的问题。',
      '通过保留 320 毫秒尾音缓冲并在定稿时执行完整上下文解码，修复句末丢字或半截词问题。',
      '保持 decoder 与 joint 网络为 FP32 精度，修复 INT8 量化下流式识别准确度下降的问题。',
    ],
  },
}, {
  version: '1.1.0',
  title: {
    vi: 'Tăng tốc nhận diện giọng nói & phân biệt Người A / Người B',
    en: 'Faster speech recognition & improved Person A / B detection',
    'zh-CN': '更快语音识别与更精准的说话人 A / B 识别',
  },
  features: {
    vi: [
      'Nút Đổi sang Người A / Người B ngay trên câu thoại đã dịch trong phòng dùng chung để đổi chiều và dịch lại chỉ với một chạm.',
      'Thanh sóng âm trên nút micro phản hồi theo âm lượng giọng nói thực tế khi đang thu.',
    ],
    en: [
      'One-tap Switch to Person A / Person B action on translated messages in shared rooms to flip direction and re-translate.',
      'Live microphone level bars that respond to actual voice input while listening.',
    ],
    'zh-CN': [
      '共用设备房间已翻译消息新增一键切换说话人 A / B 按钮，快速纠正方向并重新翻译。',
      '麦克风按钮声波条随实际语音音量实时响应。',
    ],
  },
  improvements: {
    vi: [
      'Bật mặc định nhận diện tăng dần (streaming) kết hợp lượng tử hóa INT8 trên CPU giúp giảm độ trễ nhận dạng.',
      'Giảm kích thước gói thu âm trình duyệt từ 100 ms xuống 40 ms, thêm bộ đệm mở đầu chống mất chữ đầu câu khi vừa bấm micro vừa nói.',
      'Cập nhật ngưỡng im lặng đề xuất xuống 560 ms và rút ngắn độ trễ cập nhật dịch nháp trực tiếp.',
    ],
    en: [
      'Enabled incremental streaming recognition with CPU INT8 quantization by default to lower recognition latency.',
      'Reduced browser audio packet size from 100 ms to 40 ms and added a startup pre-buffer to prevent clipping opening syllables.',
      'Lowered the recommended silence threshold to 560 ms and sped up live draft translation updates.',
    ],
    'zh-CN': [
      '默认启用增量流式识别与 CPU INT8 量化以降低识别延迟。',
      '将浏览器音频分包从 100 毫秒降至 40 毫秒，并增加启动预缓冲，避免刚按下麦克风就说话时丢失首字。',
      '将推荐静音阈值优化为 560 毫秒，并加快实时草稿翻译更新频率。',
    ],
  },
  fixes: {
    vi: [
      'Khắc phục lỗi không nhận diện được Người A / Người B trên câu ngắn, phụ đề tạm hoặc câu thiếu tag ngôn ngữ nhờ bộ phân loại lai theo chữ viết và cặp ngôn ngữ của phòng.',
      'Sửa lỗi lượt nói dài nhiều đoạn bị mất thông tin người nói khi đoạn cuối không rõ ngôn ngữ, đồng thời tự tách lượt khi hai người nói nối tiếp nhau.',
      'Cải thiện khả năng bắt các câu trả lời ngắn một âm tiết thay vì bị bỏ qua như nhiễu nền.',
    ],
    en: [
      'Fixed shared-room speaker A / B misdetection on short phrases, live partials and missing language tags using hybrid script and language-pair classification.',
      'Fixed multi-segment turns losing their detected speaker when a short trailing segment was uncertain, and automatically split turns when speakers change mid-stream.',
      'Improved capture of short one-syllable replies so they are not discarded as background noise.',
    ],
    'zh-CN': [
      '通过结合文字体系与房间语言对的混合语言分类，修复短句、实时字幕及缺少语言标签时无法识别说话人 A / B 的问题。',
      '修复长句分段时末尾短段不确定导致整轮丢失说话人的问题，并在说话人切换时自动分轮。',
      '改进单音节简短回复的捕获，避免被误判为背景噪音而丢弃。',
    ],
  },
}, {
  version: '1.0.0',
  title: { vi: 'Phiên bản đầu tiên', en: 'First release', 'zh-CN': '首个版本' },
  features: {
    vi: [
      'Hội thoại song ngữ với nhận diện giọng nói và bản dịch.',
      'Tạo cuộc trò chuyện, mời người khác tham gia và xem lại lịch sử.',
      'Hướng dẫn sử dụng và giao diện tiếng Việt, Anh, Trung.',
      'Gửi feedback công khai, xem lịch sử phiên bản và ủng hộ phát triển ứng dụng.',
    ],
    en: [
      'Bilingual conversations with speech recognition and translation.',
      'Create conversations, invite others and revisit conversation history.',
      'User guides and Vietnamese, English and Chinese interfaces.',
      'Public feedback, release history and support for app development.',
    ],
    'zh-CN': [
      '支持语音识别和翻译的双语会话。',
      '创建会话、邀请他人加入并查看历史记录。',
      '使用指南及越南语、英语和中文界面。',
      '公开反馈、版本历史及应用开发支持页面。',
    ],
  },
  improvements: {
    vi: ['Bộ nhận diện Transqora thiết kế riêng với biểu tượng, logo và favicon đồng bộ.'],
    en: ['Custom Transqora branding with a consistent symbol, logo and favicon.'],
    'zh-CN': ['采用专属 Transqora 品牌设计，统一标志、徽标和网站图标。'],
  },
}];
