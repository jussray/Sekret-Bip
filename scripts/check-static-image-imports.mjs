import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const roots = ['app', 'components', 'constants', 'hooks', 'screens', 'services', 'utils', 'src'];
const code = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const image = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const slash = value => value.split(sep).join('/');
function walk(directory, skipTests = false) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return skipTests && ['__tests__', '__fixtures__', 'test', 'tests', 'node_modules'].includes(entry.name) ? [] : walk(path, skipTests);
    return entry.isFile() ? [path] : [];
  });
}
export function auditStaticImages(root) {
  root = resolve(root);
  const available = new Set(walk(join(root, 'assets/images')).map(file => slash(relative(root, file))));
  const missing = [];
  let checked = 0;
  for (const file of roots.flatMap(dir => walk(join(root, dir), true)).filter(file => code.test(file) && !/\.(?:test|spec)\.[^.]+$/.test(file))) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function inspect(node) {
      if (!node || !ts.isStringLiteralLike(node)) return;
      const value = node.text;
      if (!image.test(value)) return;
      const target = value.toLowerCase().startsWith('@/assets/images/') ? resolve(root, value.slice(2)) : value.startsWith('.') ? resolve(dirname(file), value) : null;
      if (!target) return;
      const asset = slash(relative(root, target));
      // Check membership case-insensitively, then require the exact tracked spelling.
      if (!asset.toLowerCase().startsWith('assets/images/')) return;
      checked++;
      if (!available.has(asset)) missing.push({ file: slash(relative(root, file)), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, asset });
    }
    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) inspect(node.moduleSpecifier);
      if (ts.isCallExpression(node) && node.arguments.length === 1 && ((ts.isIdentifier(node.expression) && node.expression.text === 'require') || node.expression.kind === ts.SyntaxKind.ImportKeyword)) inspect(node.arguments[0]);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return { checked, missing };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = auditStaticImages(resolve(import.meta.dirname, '..'));
  const reportPath = resolve(import.meta.dirname, '../artifacts/static-image-imports.json');
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
  if (!result.checked || result.missing.length) {
    console.error('STATIC_IMAGE_IMPORT_AUDIT_BLOCKED');
    process.exitCode = 1;
  } else {
    console.log('STATIC_IMAGE_IMPORT_AUDIT_CLEAR');
  }
}
