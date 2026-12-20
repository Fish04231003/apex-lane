/**
 * 基礎 HTML 安全消毒工具（防止玩家自訂暱稱、聊天文字、房間名觸發 XSS 注入）
 */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
