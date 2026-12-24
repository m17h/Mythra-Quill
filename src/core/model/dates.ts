/** Word date tokens, including quoted literal text. Locale is deliberately stable across platforms. */
export function formatDate(date: Date, wordFormat: string): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const pad = (v: number) => String(v).padStart(2, '0')
  const hour12 = date.getHours() % 12 || 12
  const tokens: Record<string, string> = { yyyy: String(date.getFullYear()), yy: pad(date.getFullYear() % 100), MMMM: months[date.getMonth()], MMM: months[date.getMonth()].slice(0, 3), MM: pad(date.getMonth() + 1), M: String(date.getMonth() + 1), dddd: days[date.getDay()], ddd: days[date.getDay()].slice(0, 3), dd: pad(date.getDate()), d: String(date.getDate()), HH: pad(date.getHours()), H: String(date.getHours()), hh: pad(hour12), h: String(hour12), mm: pad(date.getMinutes()), m: String(date.getMinutes()), ss: pad(date.getSeconds()), s: String(date.getSeconds()), 'am/pm': date.getHours() < 12 ? 'am' : 'pm', 'AM/PM': date.getHours() < 12 ? 'AM' : 'PM' }
  return wordFormat.replace(/"[^"]*"|'[^']*'|AM\/PM|am\/pm|yyyy|MMMM|dddd|MMM|ddd|yy|MM|dd|HH|hh|mm|ss|M|d|H|h|m|s/g, token => token.startsWith('"') || token.startsWith("'") ? token.slice(1, -1) : tokens[token])
}
