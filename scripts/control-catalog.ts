import { createHash } from 'node:crypto';
import { readFileSync, globSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

// Only build-time constants may cross the DOM boundary. Never derive an ID
// from rendered labels, user content, hrefs, paths, or interpolated test IDs.
export function instrumentControls(code: string, file: string) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const seen = new Map<string, number>();
  const controls: { id: string; file: string; line: number; tag: string; hint: string }[] = [];
  let output = '';
  let offset = 0;
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      const attr = (key: string) => attrs.find(a => a.name.getText(source) === key)?.initializer;
      const literal = (key: string) => {
        const value = attr(key);
        return value && ts.isStringLiteral(value) ? value.text : '';
      };
      const click = attr('onClick');
      if (click || /^(button|a|summary|Button|IconButton|Link|NavLink|TabsTrigger|Switch|Checkbox|MenuItem|DropdownMenuItem|Toggle|Radio|SelectTrigger)$/.test(tag) ||
        /^(button|tab|menuitem|switch|option)$/.test(literal('role')) ||
        (tag === 'input' && /^(submit|button|reset|radio|checkbox)$/.test(literal('type')))) {
        const handler = click?.getText(source).match(/(?:=>\s*(?:void\s+)?|^\{)([a-zA-Z_$][\w$]*)/)?.[1];
        const hint = literal('data-testid') || literal('id') || handler || literal('className') || tag;
        const key = [file, tag, hint].join(':');
        const ordinal = seen.get(key) ?? 0;
        seen.set(key, ordinal + 1);
        const id = createHash('sha256').update(key + ':' + ordinal).digest('hex').slice(0, 12);
        controls.push({ id, file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, tag, hint });
        const pos = node.typeArguments?.length ? code.indexOf('>', node.typeArguments.end) + 1 : node.tagName.end;
        output += code.slice(offset, pos) + ' data-otv-control="' + id + '" data-tracert-spm-c="control" data-tracert-spm-d="' + id + '"';
        offset = pos;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { code: output + code.slice(offset), controls };
}

export function controlCatalog() {
  const files = globSync('web/src/**/*.tsx').sort();
  return files.flatMap(file => instrumentControls(readFileSync(file, 'utf8'), file.replaceAll('\\', '/')).controls);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(controlCatalog(), null, 2));
}
