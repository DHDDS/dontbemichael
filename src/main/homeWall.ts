/**
 * What stays open when the owner's home folder is closed to the team
 * (shared/folderAccess.ts HomeWall, owner 2026-12-27). A short list by name:
 * a program folder missing here fails with "Operation not permitted", which is
 * the safe way to be wrong.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { HomeWall } from '../shared/folderAccess';

/** Programs, their caches and plain settings, never a folder that also keeps
 *  keys (`~/.config`, `~/.docker`, `~/.aws`) or shell startup files, which
 *  often hold them. */
const PROGRAMS = [
  '.local/bin', '.local/lib', '.local/pipx', '.local/share/claude/versions', '.local/share/mise', '.local/share/pipx', '.local/share/uv',
  '.cache/chroma', '.cache/fontconfig', '.cache/huggingface', '.cache/torch', '.cache/uv',
  '.mempalace/config.json', '.mempalace/locks',
  '.asdf', '.bun', '.cargo/bin', '.deno', '.fnm', '.npm-global', '.nvm', '.pyenv', '.rbenv', '.rustup', '.sdkman', '.volta',
  'miniconda3', 'anaconda3', 'miniforge3', 'opt/anaconda3', 'opt/miniconda3',
  '.gitconfig', '.config/git/config', '.config/git/ignore', '.gitignore_global',
  // Skills the owner installed for Claude, which members may run.
  '.claude/skills',
  'Library/Python', 'Library/Fonts', 'Library/pnpm',
  'AppData/Local/Programs', 'AppData/Roaming/npm', 'scoop'
];

const real = (p: string): string => { try { return realpathSync.native(p); } catch { return resolve(p); } };

/** Programs in the home folder: the list above and every PATH folder there. */
export function programsAtHome(home = homedir(), path = process.env.PATH ?? ''): string[] {
  const listed = PROGRAMS.map((p) => join(home, p));
  // Never the home folder itself, which some PATHs name.
  const onPath = path.split(delimiter).filter((p) => isAbsolute(p) && resolve(p) !== resolve(home));
  return Array.from(new Set([...listed, ...onPath].filter((p) => existsSync(p)).flatMap((p) => [p, real(p)])));
}

/** Parts of the app's folder no shell opens but through its own rule: the
 *  private folder, code mirrors, Research's desk, scratch folders, settings
 *  copies and everyone's hive folder. */
const APP_CLOSED = new Set(['private', 'git', 'research-desk', 'agent-tmp', 'hive', 'roster-backups']);
const HIVE_CLOSED = new Set(['agents', '.git', 'backups', 'crashes', 'areas']);
/** Shared files the app may write after an agent has started. */
const HIVE_SHARED = ['PROTOCOL.md', 'COMMANDS.md', 'registry.json', 'board.md', 'tasks.json', 'fleet.json', 'log.jsonl', 'bin', 'triage'];

/** The app's folder, part by part, so nothing closed sits inside a folder
 *  opened here: which of the two wins has changed between Claude Code versions. */
export function appOpenPaths(appHome: string, platform: string = process.platform): string[] {
  const list = (dir: string, closed: Set<string>) => {
    try { return readdirSync(dir).filter((n) => !closed.has(n) && !n.includes('.tmp')).map((n) => join(dir, n)); } catch { return []; }
  };
  const hive = join(appHome, 'hive');
  const all = Array.from(new Set([...list(appHome, APP_CLOSED), ...list(hive, HIVE_CLOSED), ...HIVE_SHARED.map((n) => join(hive, n))]));
  // Linux mounts each path, so it takes only what is there.
  return platform === 'linux' ? all.filter((p) => existsSync(p)) : all;
}

/** The repository a work folder is part of, and the one its worktree was made
 *  from: git reads a repository from its top, and fails when that is closed.
 *  Never one that holds the business folder or a teammate's folder (`others`),
 *  nor one inside the business folder, whose history has every member's files. */
export function repoOf(cwd: string, business: string | undefined, others: string[], home = homedir()): string[] {
  const kept = [...(business ? [business] : []), ...others].map(real);
  const own = real(cwd);
  const top = real(home);
  const holds = (a: string, b: string) => b === a || b.startsWith(a + sep);
  for (let dir = own; dir !== top && dirname(dir) !== dir; dir = dirname(dir)) {
    const git = join(dir, '.git');
    if (!existsSync(git)) continue;
    const out = [dir];
    try {
      if (statSync(git).isFile()) {
        const to = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(git, 'utf8'))?.[1];
        const at = to ? resolve(dir, to) : '';
        // A worktree's own part is <repo>/.git/worktrees/<name>.
        if (at) out.push(dirname(at).endsWith(`${sep}.git${sep}worktrees`) ? dirname(dirname(at)) : at);
      }
    } catch { /* unreadable: git says so itself */ }
    return out.map(real).filter((p) => !holds(p, top)
      && !kept.some((k) => k !== own && holds(p, k))
      && !(business && holds(real(business), p) && p !== own));
  }
  return [];
}

/** The wall one agent starts with. `extra` is what this office and this agent
 *  add: company knowledge, the app's own program files, its code repository. */
export function homeWallFor(appHome: string | undefined, extra: Array<string | undefined>, home = homedir(), path?: string): HomeWall {
  const more = extra.filter((p): p is string => !!p && isAbsolute(p)).flatMap((p) => [p, real(p)]);
  return {
    home: real(home),
    open: Array.from(new Set([...programsAtHome(home, path), ...(appHome ? appOpenPaths(real(appHome)) : []), ...more])),
    ...(appHome ? { app: real(appHome) } : {})
  };
}
