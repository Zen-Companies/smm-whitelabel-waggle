// robots.txt (RFC 9309), enough for one bot: the group for "WaggleBot" if there is one, else
// "*"; the longest matching Allow/Disallow wins, Allow on a tie; "*" and "$" in paths. Pure.

export const WAGGLE_BOT = "WaggleBot";

interface Rule {
  allow: boolean;
  path: string;
}

function groups(txt: string): { agents: string[]; rules: Rule[] }[] {
  const out: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        out.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      // An empty Disallow allows everything: no rule.
      if (value && value.length <= RULE_MAX_CHARS && current.rules.length < RULES_MAX) {
        current.rules.push({ allow: key === "allow", path: value });
      }
    } else {
      lastWasAgent = false;
    }
  }
  return out;
}

/** Longer rules are ignored (a real one is a path, never kilobytes). */
export const RULE_MAX_CHARS = 1_000;
/** At most this many rules are read from one robots.txt; the rest are ignored. */
export const RULES_MAX = 2_000;

/**
 * Does a robots.txt path pattern match `path`? "*" is any run of characters, a final "$" anchors
 * the end. Without regular expressions (staging QA, 10 Dec: a rule with many "*" built a regex
 * that backtracked for minutes): each piece between "*" is found at its earliest place after the
 * one before, which is enough for "*" alone, so the time grows with the path, not exponentially.
 */
export function robotsPatternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  const first = parts[0];
  if (parts.length === 1) return anchored ? path === first : path.startsWith(first);
  if (!path.startsWith(first)) return false;
  let at = first.length;
  const last = parts[parts.length - 1];
  for (let i = 1; i < parts.length - 1; i += 1) {
    const part = parts[i];
    if (!part) continue;
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (anchored) return path.length - last.length >= at && path.endsWith(last);
  return !last || path.indexOf(last, at) >= 0;
}

/** May WaggleBot read `path` (path + query) under this robots.txt? */
export function robotsAllows(txt: string, path: string, agent = WAGGLE_BOT): boolean {
  const all = groups(txt);
  const mine = all.filter((g) => g.agents.includes(agent.toLowerCase()));
  const chosen = mine.length ? mine : all.filter((g) => g.agents.includes("*"));
  let best: Rule | null = null;
  for (const rule of chosen.flatMap((g) => g.rules)) {
    if (!robotsPatternMatches(rule.path, path)) continue;
    if (
      !best ||
      rule.path.length > best.path.length ||
      (rule.path.length === best.path.length && rule.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}
