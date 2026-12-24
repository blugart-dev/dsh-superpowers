/**
 * Read DeepSeek Harness session logs.
 *
 * DSH appends each session to `<dshHome>/sessions/<workspace-slug>/<id>/session.v4.jsonl.zstd`:
 * JSONL events, written as a sequence of independent zstd frames. Reading only
 * the first frame silently drops most of the session, so every frame is decoded.
 */

import { zstdDecompressSync } from 'node:zlib';

import { GATED_TOOLS, targetPaths } from '../../src/gate/policy.js';

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/**
 * The gate's denial sentence (src/gate/policy.js denialMessage). Unanchored: the
 * Host may wrap a guard's reason in its own text.
 */
const GATE_DENIAL = /Superpowers workflow gate: "[^"]+" on .+ is blocked until this session has loaded a skill/;

/**
 * Decode a multi-frame zstd session log into events.
 *
 * @param {Buffer} buffer - the raw .zstd file.
 * @returns {object[]} parsed events; malformed lines are skipped.
 */
export function decodeSessionLog(buffer) {
  const starts = [];
  for (let at = buffer.indexOf(ZSTD_MAGIC); at !== -1; at = buffer.indexOf(ZSTD_MAGIC, at + 4)) starts.push(at);
  const parts = [];
  for (let i = 0; i < starts.length; i += 1) {
    try {
      parts.push(zstdDecompressSync(buffer.subarray(starts[i], starts[i + 1] ?? buffer.length)));
    } catch {
      // A magic-number match inside compressed data is not a frame start.
    }
  }
  const events = [];
  for (const line of Buffer.concat(parts).toString('utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      /* partial trailing line of a live session */
    }
  }
  return events;
}

/**
 * Parse `inspect-session` arguments: `[<id-or-prefix>] [--workspace <name>] [--subagents]`.
 *
 * @param {string[]} args - argv after the script name.
 * @returns {{ wanted: string | undefined, workspace: string | undefined, subagents: boolean }}
 */
export function parseInspectArgs(args) {
  const workspaceIndex = args.indexOf('--workspace');
  const workspace = workspaceIndex === -1 ? undefined : args[workspaceIndex + 1];
  const wanted = args.find(
    (arg, i) => !arg.startsWith('--') && (workspaceIndex === -1 || i !== workspaceIndex + 1)
  );
  return { wanted, workspace, subagents: args.includes('--subagents') };
}

/** @param {unknown} content - a message content array. */
function textOf(content) {
  return Array.isArray(content) ? content.map((part) => (part?.type === 'text' ? part.text : '')).join('') : '';
}

/** @param {string} raw - tool-call arguments JSON. */
function parseArguments(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/**
 * Every settled or pending tool call, in log order.
 *
 * A direct call is a `tool/call` plus a later `tool/result`. A call nested in a
 * `run_code` program (DSH's PTC mode) is one `tool/ptc-dispatch` event that carries
 * its own result.
 *
 * @param {object[]} events - decoded events.
 * @returns {Array<{ name: string, args: object, time: number, result: { isError: boolean, text: string } | undefined }>}
 */
export function toolCalls(events) {
  const results = new Map();
  for (const e of events) {
    if (e.type !== 'tool/result') continue;
    const message = e.data?.message ?? {};
    results.set(message.toolCallId, { isError: message.isError === true, text: textOf(message.content) });
  }
  const calls = [];
  for (const e of events) {
    if (e.type === 'tool/call') {
      calls.push({ name: e.data?.name, args: parseArguments(e.data?.arguments ?? ''), time: e.time, result: results.get(e.data?.callId) });
    } else if (e.type === 'tool/ptc-dispatch') {
      const { name, arguments: args, isError, content } = e.data ?? {};
      calls.push({ name, args: args ?? {}, time: e.time, result: { isError: isError === true, text: textOf(content) } });
    }
  }
  return calls;
}

/**
 * The files a call writes, one entry per file; empty for any other tool.
 *
 * @param {{ name: string, args: object }} call - one of toolCalls().
 * @returns {Array<string | undefined>} paths; a write with no readable path is `[undefined]`.
 */
export function writtenPaths({ name, args }) {
  if (!GATED_TOOLS.includes(name)) return [];
  const paths = targetPaths(name, args);
  return paths.length > 0 ? paths : [undefined];
}

/**
 * Summarize what matters for verifying Superpowers in a session.
 *
 * @param {object[]} events - decoded events.
 * @returns {object} summary.
 */
export function summarizeSession(events) {
  const header = events.find((e) => e.type === 'session') ?? {};
  const systemPrompts = events.filter((e) => e.type === 'system/message').map((e) => textOf(e.data?.message?.content));
  const lastPrompt = systemPrompts[systemPrompts.length - 1] ?? '';

  const skillLoads = [];
  const writes = [];
  const shellCommands = [];
  for (const call of toolCalls(events)) {
    const { name, args, time, result } = call;
    if (name === 'skill') {
      skillLoads.push({ name: args.name, time, ok: result ? !result.isError : undefined });
    }
    for (const path of writtenPaths(call)) {
      writes.push({
        tool: name,
        path,
        time,
        // The gate's denial text is fixed by policy.denialMessage(); match its
        // opening sentence rather than isError, because a denied call can
        // commit as a successful tool result.
        denied: result === undefined ? undefined : GATE_DENIAL.test(result.text)
      });
    }
    if (['pwsh', 'bash', 'shell'].includes(name)) {
      // DSH marks a failing command with "[exit code: N]" in its output, not
      // with isError; no marker on a completed command means exit 0.
      const output = result?.text ?? '';
      const marker = output.match(/\[exit code: (-?\d+)\]/);
      shellCommands.push({
        command: String(args.command ?? ''),
        time,
        isError: result?.isError,
        exitCode: result === undefined ? undefined : marker ? Number(marker[1]) : 0,
        output
      });
    }
  }

  return {
    id: header.id,
    cwd: header.cwd,
    createdAt: header.createdAt,
    origin: header.origin,
    bootstrapCount: (lastPrompt.match(/You have superpowers\./g) ?? []).length,
    skillLoads,
    writes,
    shellCommands,
    firstSkillLoadTime: skillLoads[0]?.time,
    firstWriteTime: writes[0]?.time,
    userMessages: events.filter((e) => e.type === 'user/message' && e.data?.source?.kind === 'user').length,
    userMessageTimes: events.filter((e) => e.type === 'user/message' && e.data?.source?.kind === 'user').map((e) => e.time),
    turns: events.filter((e) => e.type === 'turn/end').length
  };
}
