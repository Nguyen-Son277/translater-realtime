import { roomReduce } from './web-core.js';

export function invitationWarning({ protocol, hostname }) {
  if (roomReduce('invitation', { protocol, host: hostname })) return 'Địa chỉ hiện tại là HTTP hoặc địa chỉ nội bộ. Người ở mạng khác có thể không mở được lời mời. Hãy mở ứng dụng bằng URL HTTPS công khai rồi tạo liên kết mời từ URL đó.';
  return '';
}
