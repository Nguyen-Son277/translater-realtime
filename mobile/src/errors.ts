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
