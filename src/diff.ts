import { type ModelScore, passFor, type RepoScore } from "./scoring/scorer";

// Hidden marker the upsert finds the bot's own comment by; changing it orphans every existing comment.
export const COMMENT_MARKER = "<!-- agent-friendly-action -->";

export function renderDiffComment(base: RepoScore, head: RepoScore, link: string): string {
  const overallDelta = head.overall - base.overall;
  const lines: string[] = [];

  lines.push(COMMENT_MARKER);
  lines.push("## Agent Friendly Code — score diff");
  lines.push("");
  lines.push(`**Overall**: ${base.overall.toFixed(1)} → ${head.overall.toFixed(1)} (${formatDelta(overallDelta)})`);
  lines.push("");

  lines.push("### Per agent");
  lines.push("");
  lines.push("| Agent | Base | Head | Δ |");
  lines.push("| --- | ---: | ---: | ---: |");

  for (const row of perModelRows(base.modelScores, head.modelScores)) {
    lines.push(`| ${row.label} | ${row.base.toFixed(1)} | ${row.head.toFixed(1)} | ${formatDelta(row.delta)} |`);
  }

  const changed = changedSignals(base, head);

  if (changed.length > 0) {
    lines.push("");
    lines.push("### Checks that changed");
    lines.push("");

    for (const c of changed) {
      const shared = c.head === c.base ? "" : ` ${movement(c)}`;
      const listed = shared ? c.agents : c.agents.filter((a) => a.base !== a.head);
      const agents = listed.map((a) => `${a.label} ${movement(a)}`).join("; ");
      const perAgent = !agents ? "" : shared ? ` (${agents})` : ` — ${agents}`;

      lines.push(`- **${c.label}**${shared}${perAgent} — ${codeSpan(c.detail)}`);
    }
  } else {
    lines.push("");
    lines.push("_No checks changed between base and head._");
  }

  lines.push("");
  lines.push("---");
  lines.push(`${link} · _Posted by [agent-friendly-action](https://github.com/hsnice16/agent-friendly-action)._`);

  return lines.join("\n");
}

// Scores are computed from the checks alone, so none can move without one of these.
export function hasChanges(base: RepoScore, head: RepoScore): boolean {
  return changedSignals(base, head).length > 0;
}

type ModelRow = { label: string; base: number; head: number; delta: number };

function perModelRows(baseScores: ModelScore[], headScores: ModelScore[]): ModelRow[] {
  const baseById = new Map(baseScores.map((m) => [m.modelId, m]));
  const headById = new Map(headScores.map((m) => [m.modelId, m]));

  const ids = Array.from(new Set([...baseById.keys(), ...headById.keys()]));

  return ids.map((id) => {
    const b = baseById.get(id);
    const h = headById.get(id);
    const baseScore = b?.score ?? 0;
    const headScore = h?.score ?? 0;

    return {
      base: baseScore,
      head: headScore,
      delta: headScore - baseScore,
      label: h?.modelLabel ?? b?.modelLabel ?? id,
    };
  });
}

type Move = { base: number; head: number };
type AgentMove = Move & { label: string };
type SignalRow = Move & { label: string; detail: string; agents: AgentMove[] };

function movement({ base, head }: Move): string {
  if (base === head) return `unchanged at ${base.toFixed(2)}`;
  return `${head > base ? "↑" : "↓"} ${base.toFixed(2)} → ${head.toFixed(2)}`;
}

// A check can pass differently per agent (`byModel`): an agent whose own move
// differs from the shared one is listed, so a check that moved only for some
// agents still shows and one that moved for all but some isn't overstated.
function changedSignals(base: RepoScore, head: RepoScore): SignalRow[] {
  const baseById = new Map(base.signals.map((s) => [s.id, s]));
  const agents = new Map([...base.modelScores, ...head.modelScores].map((m) => [m.modelId as string, m.modelLabel]));
  const out: SignalRow[] = [];

  for (const h of head.signals) {
    const b = baseById.get(h.id);
    const shared = { base: b?.pass ?? 0, head: h.pass };
    const agentMoves: AgentMove[] = [];

    for (const [id, label] of agents) {
      const own = { base: b ? passFor(b, id) : 0, head: passFor(h, id) };
      if (own.base !== shared.base || own.head !== shared.head) {
        agentMoves.push({ ...own, label });
      }
    }

    if (shared.base !== shared.head || agentMoves.some((a) => a.base !== a.head)) {
      out.push({ ...shared, label: h.label, detail: h.detail, agents: agentMoves });
    }
  }

  const size = (r: SignalRow) => Math.max(Math.abs(r.head - r.base), ...r.agents.map((a) => Math.abs(a.head - a.base)));
  out.sort((a, b) => size(b) - size(a));
  return out;
}

function formatDelta(n: number): string {
  const rounded = n.toFixed(1);
  if (rounded === "0.0" || rounded === "-0.0") {
    return "±0.0";
  }

  const sign = n > 0 ? "+" : "";
  return `**${sign}${rounded}**`;
}

// A detail can carry file names from the PR, so it renders as a code span:
// no Markdown, HTML, autolinks or @-mentions. The fence outgrows any backtick
// run inside, and newlines would end the list item.
export function codeSpan(text: string): string {
  const flat = text.replace(/[\r\n]+/g, " ").trim();
  if (!flat) return "";
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = flat.startsWith("`") || flat.endsWith("`") ? " " : "";
  return `${fence}${pad}${flat}${pad}${fence}`;
}
