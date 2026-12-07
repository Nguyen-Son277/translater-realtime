export const currentVersion = '1.1.0';

// Newest first. Do not invent release dates: add a date only when confirmed.
export const releases = [{
  version: '1.1.0',
  title: {
    vi: 'Tăng tốc nhận diện giọng nói & phân biệt Người A / Người B',
    en: 'Faster speech recognition & improved Person A / B detection',
    'zh-CN': '更快语音识别与更精准的说话人 A / B 识别',
  },
  features: {
    vi: [
      'Thanh chọn nhanh Tự động, Người A hoặc Người B ngay trong phòng dùng chung để khóa đúng ngôn ngữ và chuyển lượt tức thì mà không cần tắt micro.',
      'Nút Đổi sang Người A / Người B ngay trên câu thoại đã dịch trong phòng dùng chung để đổi chiều và dịch lại chỉ với một chạm.',
      'Thanh sóng âm trên nút micro phản hồi theo âm lượng giọng nói thực tế khi đang thu.',
    ],
    en: [
      'Quick Auto, Person A and Person B selector in shared rooms to lock the speaking language and switch turns instantly without stopping the microphone.',
      'One-tap Switch to Person A / Person B action on translated messages in shared rooms to flip direction and re-translate.',
      'Live microphone level bars that respond to actual voice input while listening.',
    ],
    'zh-CN': [
      '共用设备房间新增自动、说话人 A 与说话人 B 快捷切换栏，无需关闭麦克风即可锁定语言并立即切轮。',
      '共用设备房间已翻译消息新增一键切换说话人 A / B 按钮，快速纠正方向并重新翻译。',
      '麦克风按钮声波条随实际语音音量实时响应。',
    ],
  },
  improvements: {
    vi: [
      'Bật mặc định nhận diện tăng dần (streaming) kết hợp lượng tử hóa INT8 trên CPU, giúp hiện chữ tạm sớm hơn và chốt câu nhanh hơn nhiều lần.',
      'Giảm kích thước gói thu âm trình duyệt từ 100 ms xuống 40 ms, thêm bộ đệm mở đầu chống mất chữ đầu câu khi vừa bấm micro vừa nói.',
      'Cắt bỏ khoảng im lặng thừa ở cuối đoạn trước khi nhận diện, cập nhật ngưỡng im lặng đề xuất xuống 560 ms và rút ngắn độ trễ dịch nháp trực tiếp.',
    ],
    en: [
      'Enabled incremental streaming recognition with CPU INT8 quantization by default for earlier live captions and much faster finalization.',
      'Reduced browser audio packet size from 100 ms to 40 ms and added a startup pre-buffer to prevent clipping opening syllables.',
      'Trimmed excess trailing silence before inference, lowered the recommended silence threshold to 560 ms and sped up live draft translation updates.',
    ],
    'zh-CN': [
      '默认启用增量流式识别与 CPU INT8 量化，更早显示实时字幕并显著缩短句末定稿耗时。',
      '将浏览器音频分包从 100 毫秒降至 40 毫秒，并增加启动预缓冲，避免刚按下麦克风就说话时丢失首字。',
      '识别前裁剪句末多余静音，将推荐静音阈值优化为 560 毫秒，并加快实时草稿翻译更新频率。',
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
