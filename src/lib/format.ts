/** Number formatting shared by every screen, so money always looks the same. */

export function money(value: number, opts: { cents?: boolean; sign?: boolean } = {}) {
  const cents = opts.cents ?? true;
  const abs = Math.abs(value);
  const digits = cents ? (abs > 0 && abs < 1 ? 4 : 2) : 0;
  const body = abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const sign = value < 0 ? "−" : opts.sign && value > 0 ? "+" : "";
  return `${sign}$${body}`;
}

/** $1.2K, $3.4M: for market caps and big totals in tight columns. */
export function compactMoney(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return money(value);
}

export function percent(value: number, opts: { sign?: boolean; digits?: number } = {}) {
  const digits = opts.digits ?? 2;
  const sign = value < 0 ? "−" : (opts.sign ?? true) && value > 0 ? "+" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

export function count(value: number) {
  return value.toLocaleString("en-US");
}

export function timeAgo(date: string | number | Date) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function duration(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, "0")}s`;
  return `${s}s`;
}
