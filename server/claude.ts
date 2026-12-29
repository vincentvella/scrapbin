// Structured `claude -p` calls on the user's Claude Code login (no API key).
import { homedir } from 'node:os';
import { dirname } from 'node:path';

import { IDEAS_SCHEMA, IDEAS_SYSTEM } from '../src/lib/ideas';
import { SCHEMA, SYSTEM, settleDrawings } from '../src/lib/vision';

// An app opened from Finder doesn't get the PATH a terminal has, so look where Claude Code installs itself too.
const PATH = `${process.env.PATH}:${homedir()}/.local/bin:/opt/homebrew/bin:/usr/local/bin`;
const findClaude = () => process.env.SCRAPBIN_CLAUDE ?? Bun.which('claude', { PATH }); // overridable so tests can use a fake
const TIMEOUT_MS = 300_000;

type Run = { prompt: string; system: string; schema: object; readDir?: string };

/** Runs one prompt and returns the JSON text of its structured output; throws with a readable message. */
export async function runClaude({ prompt, system, schema, readDir }: Run): Promise<string> {
  const tools = readDir
    ? ['--tools', 'Read', '--allowedTools', `Read(${readDir}/**)`] // only the Read tool, only inside this folder
    : ['--tools', ''];
  const claude = findClaude();
  if (!claude) throw new Error('Claude Code is not installed on this Mac.');
  const proc = Bun.spawn(
    [
      claude, '-p', prompt,
      '--system-prompt', system,
      '--json-schema', JSON.stringify(schema),
      '--output-format', 'json',
      ...tools,
      '--strict-mcp-config', // no MCP servers
      '--no-session-persistence',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const timer = setTimeout(() => proc.kill(), TIMEOUT_MS);
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  clearTimeout(timer);
  if (proc.signalCode) throw new Error('Claude took too long. Try again.');
  let res: { is_error?: boolean; result?: unknown; structured_output?: unknown };
  try {
    res = JSON.parse(out);
  } catch {
    const why = (err || out).trim().split('\n').pop() || `exit code ${code}`;
    throw new Error(`Claude Code failed: ${why}`);
  }
  if (res.is_error || res.structured_output == null) {
    throw new Error(`Claude Code failed: ${typeof res.result === 'string' ? res.result : 'no structured output'}`);
  }
  return JSON.stringify(res.structured_output);
}

/** The JSON text of `{parts: [...]}` for a photo. */
export const identifyParts = async (photoPath: string) =>
  settleDrawings(await runClaude({
    prompt: `Read the image at ${photoPath}, then list the electronic parts in it.`,
    system: SYSTEM,
    schema: SCHEMA,
    readDir: dirname(photoPath),
  }));

/** The JSON text of `{ideas: [...]}` for an inventory listing and an optional request. */
const tastePart = (taste: string) =>
  taste ? `\n\nWhat I've told you about my taste, newest first. Follow it, and don't repeat ideas I liked or didn't:\n${taste}` : '';

export const brainstormIdeas = (inventory: string, request: string, taste: string) =>
  runClaude({
    prompt: `My parts inventory, one part per line (#id | name | category | value | package | quantity):\n${inventory}${tastePart(taste)}\n\n${
      request.trim() ? `What I'd like to build: ${request.trim()}` : 'Suggest a varied set of projects.'
    }`,
    system: IDEAS_SYSTEM,
    schema: IDEAS_SCHEMA,
  });

/** The JSON text of `{ideas: [one revised idea]}`: an existing idea reworked per the user's feedback. */
export const refineIdea = (inventory: string, idea: object, feedback: string, taste: string) =>
  runClaude({
    prompt: `My parts inventory, one part per line (#id | name | category | value | package | quantity):\n${inventory}${tastePart(taste)}\n\nRevise this project idea:\n${JSON.stringify(idea)}\n\nMy feedback: ${feedback.trim()}\n\nReturn exactly one idea: the revised version.`,
    system: IDEAS_SYSTEM,
    schema: IDEAS_SCHEMA,
  });
