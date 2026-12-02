import { basename } from "node:path";
import type { AiOverlapGroup, AiOverlapSkill, AiSkillEntry, AiSkillOrigin } from "../shared/contracts";

/** Words that appear in nearly every skill description and say nothing about what the skill does. */
const STOP = new Set((
  "a an and any are as at be been by can do does for from has have how if in into is it its of on one or our that the their them then there these this to " +
  "use used using uses when whenever where which while who will with you your user users should must need needs want wants also ask asks asked " +
  "skill skills claude codex agent agents tool tools task tasks request requests mention mentions mentioned trigger triggers triggered " +
  "create creating build building write writing work working make making help helps new all any each every other more most only both"
).split(" "));

/** Cuts the plural and common verb endings so "testing", "tests" and "tested" meet. */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function tokens(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)).map(stem);
}

type Candidate = {
  key: string; name: string; entries: AiSkillEntry[]; vector: Map<string, number>; norm: number;
  /** Distinctive words of the description. */
  said: Set<string>;
  /** Words in the name. Every name is unique, so they only add a small bonus when two names share a word. */
  named: Set<string>;
};

function reason(keep: AiOverlapSkill, all: AiOverlapSkill[]): string {
  if (keep.origin === "matrix") return "it is one of your Matrix standards";
  if (all.some((s) => s !== keep && keep.tools.length > s.tools.length)) return "it is installed in more tools";
  return "its description is the most complete";
}

/**
 * Finds different skills that read as doing the same job, by comparing descriptions (a shared word in the names adds a little).
 * Skills that are the same folder or share a name are the Duplicates tab's business, so they are never paired here.
 */
export function skillOverlaps(skills: AiSkillEntry[], threshold = 0.3, debug = false): AiOverlapGroup[] {
  const byName = new Map<string, AiSkillEntry[]>();
  for (const s of skills) if (s.kind === "skill" && !s.broken) byName.set(s.name.toLowerCase(), [...(byName.get(s.name.toLowerCase()) ?? []), s]);
  const entriesOf = [...byName.entries()];
  if (entriesOf.length < 2) return [];

  // Inverse document frequency: a word only a few skills use says far more than one most of them use.
  const docs = entriesOf.map(([key, entries]) => {
    const described = entries.find((e) => e.description) ?? entries[0];
    const counts = new Map<string, number>();
    for (const t of tokens(described.description)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { key, entries, counts, said: new Set(counts.keys()), named: new Set(tokens(entries[0].name)) };
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + docs.length / (df.get(t) ?? 1));
  // Words most skills share ("Enforces Matrix Technology … conventions") are boilerplate: counting them makes every pair look alike.
  const common = Math.max(6, Math.floor(docs.length * 0.06));
  const candidates: Candidate[] = docs
    // A description of a couple of words cannot be compared fairly.
    .filter((d) => [...d.counts.keys()].filter((t) => (df.get(t) ?? 0) <= common).length >= 3)
    .map((d) => {
      const vector = new Map<string, number>();
      for (const [t, c] of d.counts) if ((df.get(t) ?? 0) <= common) vector.set(t, (1 + Math.log(c)) * idf(t));
      return { key: d.key, name: d.entries[0].name, entries: d.entries, vector, norm: Math.hypot(...vector.values()), said: d.said, named: d.named };
    });

  const cosine = (a: Candidate, b: Candidate) => {
    let dot = 0;
    for (const [t, w] of a.vector) { const o = b.vector.get(t); if (o) dot += w * o; }
    return dot / (a.norm * b.norm || 1);
  };
  const folders = (c: Candidate) => new Set(c.entries.flatMap((e) => [e.realPath ?? e.path, basename(e.realPath ?? e.path).toLowerCase()]));

  // A description that names the other skill ("see golang-uber-fx") is pointing at a companion, not repeating it.
  const text = new Map(entriesOf.map(([key, entries]) => [key, (entries.find((e) => e.description) ?? entries[0]).description.toLowerCase()]));
  const refers = (a: Candidate, b: Candidate) => text.get(a.key)!.includes(b.key) || text.get(b.key)!.includes(a.key);

  const pairs: { i: number; j: number; score: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const fi = folders(candidates[i]);
    for (let j = i + 1; j < candidates.length; j++) {
      if ([...folders(candidates[j])].some((f) => fi.has(f)) || refers(candidates[i], candidates[j])) continue;
      const sharedName = [...candidates[i].named].some((t) => candidates[j].named.has(t) && (df.get(t) ?? 0) <= common);
      const score = Math.min(1, cosine(candidates[i], candidates[j]) + (sharedName ? 0.1 : 0));
      // One shared word, even a rare one, is a coincidence; a topic needs at least two.
      const together = [...candidates[i].vector.keys()].filter((t) => candidates[j].vector.has(t) && candidates[i].said.has(t) && candidates[j].said.has(t)).length;
      if (score >= threshold && together >= 2) pairs.push({ i, j, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  if (debug) for (const p of pairs) console.log(p.score.toFixed(2), candidates[p.i].name, "|", candidates[p.j].name);
  const scoreOf = new Map(pairs.map((p) => [`${p.i}:${p.j}`, p.score]));
  const similar = (a: number, b: number) => scoreOf.has(a < b ? `${a}:${b}` : `${b}:${a}`);
  // Strongest pairs first, and a skill joins a cluster only when it resembles every member: a chain of
  // look-alikes (A is like B, B is like C) does not make A like C.
  const clusterOf = new Map<number, number[]>();
  for (const { i, j } of pairs) {
    const ci = clusterOf.get(i), cj = clusterOf.get(j);
    if (!ci && !cj) { const c = [i, j]; clusterOf.set(i, c); clusterOf.set(j, c); }
    else if (ci && !cj) { if (ci.every((m) => similar(m, j))) { ci.push(j); clusterOf.set(j, ci); } }
    else if (cj && !ci) { if (cj.every((m) => similar(m, i))) { cj.push(i); clusterOf.set(i, cj); } }
  }
  const clusters = [...new Set(clusterOf.values())];
  const pairScore = scoreOf;
  const originRank: AiSkillOrigin[] = ["matrix", "other", "installed", "built-in"];
  const groups: AiOverlapGroup[] = [];
  for (const members of clusters) {
    const list = members.map((i) => candidates[i]);
    const score = Math.max(...[...pairScore].filter(([k]) => k.split(":").every((n) => members.includes(Number(n)))).map(([, v]) => v));
    const shared = [...new Set(list.flatMap((c) => [...c.vector.keys()]).filter((t) => list.filter((c) => c.vector.has(t)).length >= 2))]
      .sort((a, b) => list.filter((c) => c.vector.has(b)).length * idf(b) - list.filter((c) => c.vector.has(a)).length * idf(a)).slice(0, 6);
    const view: AiOverlapSkill[] = list.map((c) => {
      const described = c.entries.find((e) => e.description) ?? c.entries[0];
      const removable = c.entries.filter((e) => e.removable && !e.managed);
      return {
        name: c.name, description: described.description, origin: [...c.entries].sort((a, b) => originRank.indexOf(a.origin) - originRank.indexOf(b.origin))[0].origin,
        tools: [...new Set(c.entries.map((e) => e.tool))], itemIds: removable.map((e) => e.id), removable: removable.length > 0 && removable.length === c.entries.length,
        bytes: c.entries.reduce((a, e) => a + e.bytes, 0), reclaimBytes: removable.reduce((a, e) => a + e.reclaimBytes, 0),
      };
    });
    // Keep your own standards first, then whichever is wired into the most tools, then the one that explains itself best.
    const keep = [...view].sort((a, b) => originRank.indexOf(a.origin) - originRank.indexOf(b.origin) || b.tools.length - a.tools.length || b.description.length - a.description.length || a.name.localeCompare(b.name))[0];
    view.sort((a, b) => (a === keep ? -1 : b === keep ? 1 : a.name.localeCompare(b.name)));
    groups.push({
      id: `overlap:${view.map((v) => v.name.toLowerCase()).sort().join("+")}`,
      name: shared.slice(0, 3).join(" · ") || keep.name,
      skills: view, keepName: keep.name, score: Math.round(score * 100), shared,
      note: `${view.length} skills that read as doing the same job. ${keep.name} is suggested because ${reason(keep, view)}. Read them before removing anything: similar wording is a lead, not proof.`,
    });
  }
  return groups.sort((a, b) => b.score - a.score || b.skills.length - a.skills.length);
}
