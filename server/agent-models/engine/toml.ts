import { parseTOML, type AST } from 'toml-eslint-parser';
import { stringify } from 'smol-toml';
import type { FieldEdit } from '../types.ts';

type Key = FieldEdit['path'];
const prefix = (keys: Key, path: Key) => keys.every((k, i) => path[i] === k);
const keyText = (key: string | number) => /^[\w-]+$/.test(String(key)) ? String(key) : JSON.stringify(key);

function literal(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(literal).join(', ') + ']';
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return '{ ' + Object.entries(value).map(([k, v]) => keyText(k) + ' = ' + literal(v)).join(', ') + ' }';
  }
  return stringify({ x: value }).trim().replace(/^x = /, '');
}

// Use parser ranges, never line matching: multiline strings may contain apparent
// keys and table headers. Only render the requested value or a new assignment.
export function patchToml(text: string, { path, value }: FieldEdit, eol: string): string {
  const body = parseTOML(text).body[0].body;
  const replace = (start: number, end: number, next: string) => text.slice(0, start) + next + text.slice(end);
  const insert = (offset: number, line: string) =>
    replace(offset, offset, (offset && text[offset - 1] !== '\n' ? eol : '') + line + eol);
  const assignment = (keys: Key) => keys.map(keyText).join('.') + ' = ' + literal(value);

  function editPair(pair: AST.TOMLKeyValue, parent: Key): string | undefined {
    const keys = [...parent, ...pair.key.keys.map(k => k.type === 'TOMLBare' ? k.name : k.value)];
    if (!prefix(keys, path)) return;
    const node = pair.value;
    if (keys.length === path.length) {
      if (value !== undefined) return replace(...node.range, literal(value));
      if (pair.parent.type === 'TOMLInlineTable') {
        const siblings = pair.parent.body;
        const index = siblings.indexOf(pair);
        const next = siblings[index + 1];
        const prev = siblings[index - 1];
        return replace(!next && prev ? prev.range[1] : pair.range[0], next?.range[0] ?? pair.range[1], '');
      }
      return replace(...pair.range, '');
    }
    if (node.type === 'TOMLInlineTable') {
      for (const child of node.body) {
        const result = editPair(child, keys);
        if (result !== undefined) return result;
      }
      const end = node.body.at(-1)?.range[1] ?? node.range[0] + 1;
      return replace(end, end, (node.body.length ? ', ' : '') + assignment(path.slice(keys.length)));
    }
    if (node.type === 'TOMLArray' && path.length === keys.length + 1) {
      const item = node.elements[Number(path.at(-1))];
      if (item && value !== undefined) return replace(...item.range, literal(value));
    }
    throw new Error('Incompatible TOML path');
  }

  let table: AST.TOMLTable | undefined;
  let end = text.length;
  let dotted = false;
  for (const node of body) {
    if (node.type === 'TOMLTable') {
      if (end === text.length) end = text.lastIndexOf('\n', node.range[0] - 1) + 1;
      if (!prefix(node.resolvedKey, path)) continue;
      if (node.resolvedKey.length === path.length) {
        const next = value === undefined ? '' : stringify(value).trim().replace(/\n/g, eol);
        return replace(...node.range, next ? '[' + path.map(keyText).join('.') + ']' + eol + next : '');
      }
      table = node;
      for (const pair of node.body) {
        const result = editPair(pair, node.resolvedKey);
        if (result !== undefined) return result;
      }
    } else {
      const result = editPair(node, []);
      if (result !== undefined) return result;
      const first = node.key.keys[0];
      if ((first.type === 'TOMLBare' ? first.name : first.value) === path[0]) dotted = true;
    }
  }
  if (value === undefined) throw new Error('Missing TOML assignment');
  if (table) {
    const lineEnd = text.indexOf('\n', table.range[1]);
    return insert(lineEnd < 0 ? text.length : lineEnd + 1, assignment(path.slice(table.resolvedKey.length)));
  }
  if (path.length === 1 || dotted) return insert(end, assignment(path));
  return insert(text.length, '[' + path.slice(0, -1).map(keyText).join('.') + ']' + eol + assignment(path.slice(-1)));
}
