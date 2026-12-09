import type { Locale } from './types';

type LocalizedEntry = Partial<Record<Locale, string>>;

export const errorMessages: Record<string, LocalizedEntry> = {
  'Không kết nối được máy chủ. Nội dung của bạn vẫn được giữ lại.': {
    en: 'Unable to connect to the server. Your content has been preserved.',
    'zh-CN': '无法连接到服务器。您的内容已被保留。',
  },
  'Có lỗi xảy ra. Vui lòng thử lại.': {
    en: 'An error occurred. Please try again.',
    'zh-CN': '发生错误，请重试。',
  },
  'Mật khẩu nhập lại chưa khớp.': {
    en: 'Passwords do not match.',
    'zh-CN': '两次输入的密码不一致。',
  },
  'Thông tin không hợp lệ.': {
    en: 'Invalid information. Please check your input.',
    'zh-CN': '输入的信息无效，请检查后重试。',
  },
  'Nguồn yêu cầu không được phép.': {
    en: 'Origin not allowed.',
    'zh-CN': '请求来源不允许。',
  },
  'Bạn đã thử nhiều lần. Vui lòng đợi một phút.': {
    en: 'Too many attempts. Please wait a minute.',
    'zh-CN': '尝试次数过多，请稍候一分钟。',
  },
  'Tên đăng nhập hoặc email đã được sử dụng.': {
    en: 'Username or email is already in use.',
    'zh-CN': '用户名或电子邮箱已被使用。',
  },
  'Tên đăng nhập hoặc mật khẩu chưa đúng.': {
    en: 'Incorrect username or password.',
    'zh-CN': '用户名或密码不正确。',
  },
  'Vui lòng đăng nhập để tiếp tục.': {
    en: 'Please sign in to continue.',
    'zh-CN': '请登录以继续。',
  },
  'Tài khoản khách không được thực hiện thao tác này.': {
    en: 'Guest sessions cannot perform this action.',
    'zh-CN': '访客会话无法执行此操作。',
  },
  'Bạn không có quyền quản trị.': {
    en: 'You do not have administrator permission.',
    'zh-CN': '您没有管理员权限。',
  },
  'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.': {
    en: 'This account has been locked. Please contact an administrator.',
    'zh-CN': '该账户已被锁定。请联系管理员。',
  },
  'Mật khẩu hiện tại chưa đúng.': {
    en: 'Current password is incorrect.',
    'zh-CN': '当前密码不正确。',
  },
  'Mật khẩu mới phải khác mật khẩu hiện tại.': {
    en: 'New password must be different from the current password.',
    'zh-CN': '新密码必须与当前密码不同。',
  },
  'Tài khoản khách không có mật khẩu.': {
    en: 'Guest accounts do not have a password.',
    'zh-CN': '访客账户没有密码。',
  },
  'Không tìm thấy tài khoản.': {
    en: 'Account not found.',
    'zh-CN': '未找到该账户。',
  },
  'Email đã được sử dụng.': {
    en: 'Email is already in use.',
    'zh-CN': '电子邮箱已被使用。',
  },
  'Mã mời không hợp lệ.': {
    en: 'Invalid invitation code.',
    'zh-CN': '邀请码无效。',
  },
  'Lời mời không hợp lệ hoặc đã hết hạn. Hãy xin liên kết mới.': {
    en: 'Invalid or expired invitation. Please request a new link.',
    'zh-CN': '邀请无效或已过期，请索取新链接。',
  },
  'Phòng đã có đủ hai người.': {
    en: 'Room already has two participants.',
    'zh-CN': '房间已有两人加入。',
  },
  'Chỉ chủ phòng hai điện thoại có thể tạo lời mời.': {
    en: 'Only the room owner can create an invitation.',
    'zh-CN': '仅两台手机模式的房主可创建邀请。',
  },
  'Chỉ chủ phòng được xóa cuộc hội thoại.': {
    en: 'Only the room owner can delete this conversation.',
    'zh-CN': '仅房主可删除此对话。',
  },
  'Không tìm thấy cuộc hội thoại.': {
    en: 'Conversation not found.',
    'zh-CN': '未找到该对话。',
  },
  'Phiên đăng nhập đã hết hạn.': {
    en: 'Your session has expired.',
    'zh-CN': '登录会话已过期。',
  },
  'Bạn chưa cho phép dùng micro. Hãy cấp quyền micro trong cài đặt thiết bị, rồi bấm Bắt đầu nghe để thử lại.': {
    en: 'Microphone permission denied. Please allow microphone access in device settings, then tap Start listening to try again.',
    'zh-CN': '您尚未允许使用麦克风。请在设备设置中开启权限后重试。',
  },
  'Chưa kết nối được phòng. Hãy thử lại sau.': {
    en: 'Could not connect to the room. Please try again later.',
    'zh-CN': '无法连接到房间，请稍后重试。',
  },
  'Chưa xác nhận được việc tắt micro. Đang kết nối lại; hãy bấm bắt đầu để nghe tiếp.': {
    en: 'Could not confirm that the microphone stopped. Reconnecting; tap start to listen again.',
    'zh-CN': '未能确认麦克风已关闭。正在重连，请点击开始继续聆听。',
  },
  'Micro đã dừng vì mất kết nối. Phần lời nói chưa gửi có thể bị mất; hãy nói lại sau khi kết nối và bấm bắt đầu.': {
    en: 'The microphone stopped because the connection was lost. Unsent speech may be missing; speak again after reconnecting.',
    'zh-CN': '由于连接断开，麦克风已停止。未发送的语音可能丢失，请重连后重新发言。',
  },
  'Micro đã dừng vì mạng chậm. Âm thanh chưa gửi không được phát lại; hãy kết nối lại rồi nói lại.': {
    en: 'The microphone stopped because the network is slow. Unsent audio is not replayed; reconnect and speak again.',
    'zh-CN': '由于网络缓慢，麦克风已停止。未发送的音频不会重放，请重连后再说一次。',
  },
  'Chưa mở được phiên nhận giọng nói. Hãy thử lại.': {
    en: 'Could not open a speech recognition session. Please try again.',
    'zh-CN': '未能开启语音识别会话，请重试。',
  },
  'Micro đã tạm dừng khi bạn chuyển ứng dụng hoặc khóa màn hình. Bấm bắt đầu để nghe tiếp.': {
    en: 'The microphone paused when you switched apps or locked the screen. Tap start to keep listening.',
    'zh-CN': '切换应用或锁屏时麦克风已暂停。请点击开始继续聆听。',
  },
  'Nhận giọng nói chưa sẵn sàng. Bạn có thể nhập chữ.': {
    en: 'Speech recognition is not ready yet. You can type instead.',
    'zh-CN': '语音识别尚未就绪，您可以先输入文字。',
  },
  'Micro đang được sử dụng trong một cửa sổ khác.': {
    en: 'The microphone is currently in use on another device or tab.',
    'zh-CN': '麦克风正在另一台设备或窗口中使用。',
  },
  'Phiên micro trước vẫn đang xử lý.': {
    en: 'The previous microphone session is still finishing.',
    'zh-CN': '上一段语音仍在处理中，请稍候。',
  },
  'Nhận giọng nói đang quá tải. Hãy tạm dừng rồi thử lại.': {
    en: 'Speech recognition is overloaded. Please pause and try again.',
    'zh-CN': '语音识别正忙，请暂停后重试。',
  },
  'Không nhận dạng được đoạn nói.': {
    en: 'Could not recognize that speech segment.',
    'zh-CN': '未能识别该段语音。',
  },
  'Không nhận dạng được đoạn nói. Hãy thử lại hoặc nhập chữ.': {
    en: 'Could not recognize speech. Please try again or type instead.',
    'zh-CN': '未能识别语音，请重试或输入文字。',
  },
  'Một đoạn nói trước chưa xử lý xong do quá tải. Hãy kiểm tra hội thoại và nói lại phần bị thiếu.': {
    en: 'A previous speech segment timed out under load. Check the conversation and repeat any missing part.',
    'zh-CN': '因系统繁忙上一段语音未能处理完成，请检查对话并补充缺失内容。',
  },
  not_configured: {
    vi: 'Dịch thuật chưa được cấu hình.',
    en: 'Translation has not been configured.',
    'zh-CN': '翻译服务尚未配置。',
  },
  upstream_auth: {
    vi: 'Dịch vụ dịch chưa chấp nhận kết nối.',
    en: 'Translation service rejected connection.',
    'zh-CN': '翻译服务未接受连接。',
  },
  rate_limited: {
    vi: 'Dịch vụ đang bận, hãy thử lại sau.',
    en: 'Service is busy, please try again later.',
    'zh-CN': '服务繁忙，请稍后重试。',
  },
  timeout: {
    vi: 'Dịch lâu hơn dự kiến, hãy thử lại.',
    en: 'Translation timed out, please try again.',
    'zh-CN': '翻译超时，请重试。',
  },
  unavailable: {
    vi: 'Chưa kết nối được dịch vụ dịch.',
    en: 'Unable to connect to translation service.',
    'zh-CN': '无法连接翻译服务。',
  },
  interrupted: {
    vi: 'Việc dịch đã bị gián đoạn.',
    en: 'Translation was interrupted.',
    'zh-CN': '翻译已被中断。',
  },
};

export function localizeErrorMessage(message: string | null | undefined, locale: Locale): string {
  if (!message) return '';
  const entry = errorMessages[message];
  if (!entry) return message;
  return entry[locale] ?? (locale === 'vi' ? message : entry.en ?? message);
}
