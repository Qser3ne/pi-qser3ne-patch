import { FooterComponent, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { visibleWidth, type Component, type TUI } from "@earendil-works/pi-tui";
import { STATUS_KEY as TOKEN_SPEED_STATUS_KEY } from "./token-speed.ts";

const STATUS_KEY = "today-token-usage";
const WIDGET_KEY = "qser3ne:find-native-footer";

function findNative(root: Component): FooterComponent | undefined {
  type Tree = Component & { children?: readonly Component[] };
  // Stock Pi mounts footerContainer directly on TUI, with the native instance
  // as its only child. Do not traverse into another extension's wrapper.
  const candidates = ((root as Tree).children ?? []).flatMap(slot => {
    const children = (slot as Tree).children;
    return children?.length === 1 && children[0] instanceof FooterComponent ? [children[0]] : [];
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Fill alignment whitespace only; never truncate or reconstruct native information. */
function insertToday(line: string, text: string): string {
  if (!text) return line;
  const required = visibleWidth(text) + 2;
  // Native stats use single separators; only the FIRST multi-space run is
  // stats/model padding. Later runs can be literal spaces inside a model ID.
  const gap = / {2,}/.exec(line);
  if (!gap || gap[0].length < required) return line;
  return line.slice(0, gap.index) + " " + text + " ".repeat(gap[0].length - visibleWidth(text) - 1)
    + line.slice(gap.index + gap[0].length);
}

/** Hide session counters/fee only in native stats, never model IDs or extension statuses. */
function hideSessionStats(line: string): string {
  const gap = / {2,}/.exec(line);
  const prefix = gap ? line.slice(0, gap.index) : line;
  // Accept incomplete numeric/subscription fragments too: native truncation may
  // already have shortened the fee on a narrow terminal before we see the row.
  const cleaned = prefix
    .replace(/\$(?:\d+(?:\.\d*)?)?(?: \((?:sub\)?|su|s)?)? ?/, "")
    // Counters are a leading, single-spaced run before context usage. Keep ANSI
    // styles and accept terminal-truncated values/labels (including a lone C).
    .replace(/^((?:\x1b\[[\d;]*m)*)(?:(?:[↑↓RW]|CH)[\d.kM%]*(?: |(?=\x1b|$))|C\.{0,3}(?=\x1b|$))+/, "$1");
  if (cleaned === prefix) return line;
  if (!gap) return cleaned;
  // Return the removed columns to alignment padding, preserving model position.
  return cleaned + " ".repeat(gap[0].length + visibleWidth(prefix) - visibleWidth(cleaned))
    + line.slice(gap.index + gap[0].length);
}

/** Mirror the host's single-line status sanitization so published text matches the rendered row. */
function sanitizeStatus(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim();
}

/** Move token-speed onto its own row between native stats and the remaining statuses. */
function splitTokenSpeed(lines: string[], native: FooterComponent): string[] {
  const row = lines[2];
  if (row === undefined) return lines;
  // footerData is TS-private but a plain field; stay defensive against host changes.
  const provider = (native as unknown as { footerData?: { getExtensionStatuses?: () => ReadonlyMap<string, string> } }).footerData;
  const raw = provider?.getExtensionStatuses?.().get(TOKEN_SPEED_STATUS_KEY);
  if (typeof raw !== "string") return lines;
  const speed = sanitizeStatus(raw);
  if (!speed) return lines;
  const at = row.indexOf(speed);
  if (at < 0) return lines; // Truncated or restyled by the host: keep native rendering.
  const before = row.slice(0, at).trimEnd();
  const after = row.slice(at + speed.length).replace(/^ /, "");
  const rest = [before, after].filter(Boolean).join(" ");
  return rest ? [lines[0], lines[1], speed, rest] : [lines[0], lines[1], speed];
}

/** Reuse the host-owned instance, including its live session and settings. */
export function attachNativeFooterToday(ctx: ExtensionContext): { setText(text: string): void; dispose(): void } {
  let native: FooterComponent | undefined;
  let tui: TUI | undefined;
  let text = "";
  let active = true;
  let installed = false;
  try {
    // setFooter clears the native container before invoking its factory, so capture first.
    ctx.ui.setWidget(WIDGET_KEY, (root) => {
      tui = root;
      native = findNative(root);
      return { render: () => [], invalidate() {} };
    });
  } catch {
    // A setter can reject even after invoking its factory; do not trust partial capture.
    native = undefined;
    tui = undefined;
  } finally {
    try { ctx.ui.setWidget?.(WIDGET_KEY, undefined); } catch { /* Best-effort cleanup on unsupported hosts. */ }
  }
  if (native && tui) {
    const original = native;
    try {
      ctx.ui.setFooter(() => {
        installed = true;
        return {
          render(width) {
            const lines = original.render(width);
            // Leading/trailing model whitespace makes the real padding boundary ambiguous.
            const ambiguous = /^\s|\s$/.test(ctx.model?.id ?? "");
            if (active && lines[1] !== undefined) {
              lines[1] = hideSessionStats(lines[1]);
              if (!ambiguous) lines[1] = insertToday(lines[1], text);
            }
            return active ? splitTokenSpeed(lines, original) : lines;
          },
          invalidate: () => original.invalidate(),
          dispose() { active = false; }, // The native instance belongs to Pi, not this extension.
        };
      });
    } catch {
      installed = false;
      active = true;
    }
  }
  if (!installed) ctx.ui.notify?.("今日统计无法定位原版 footer，已回退扩展状态行（未移至第二行）。", "warning");
  return {
    setText(next) {
      if (!active) return;
      text = next;
      if (installed) tui?.requestRender();
      else ctx.ui.setStatus(STATUS_KEY, text);
    },
    dispose() {
      if (!active) return;
      active = false;
      if (installed) ctx.ui.setFooter(undefined);
      else ctx.ui.setStatus(STATUS_KEY, undefined);
    },
  };
}
