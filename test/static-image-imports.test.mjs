import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditStaticImages } from '../scripts/check-static-image-imports.mjs';

test('reports all missing or wrongly cased static image imports in one pass', () => {
  const root = mkdtempSync(join(tmpdir(), 'bip-assets-'));
  try {
    mkdirSync(join(root, 'app'), { recursive: true });
    mkdirSync(join(root, 'assets/images'), { recursive: true });
    writeFileSync(join(root, 'assets/images/cloud.png'), 'fixture');
    writeFileSync(join(root, 'assets/images/rylane-window.png'), 'fixture');
    const source = [
      "const cloud = require('../assets/images/cloud.png');",
      "const happy = require('../assets/images/rylane-happy.png');",
      "import window from '../assets/images/Rylane-window.png';",
      "const data = '../assets/images/not-an-import.png';",
      "// require('../assets/images/comment.png');",
      "const generated = require('../assets/generated/family-scene/cloud.png');",
    ].join('\n');
    writeFileSync(join(root, 'app/index.tsx'), source);
    const result = auditStaticImages(root);
    assert.equal(result.checked, 3);
    assert.deepEqual(result.missing.map(x => x.asset), ['assets/images/rylane-happy.png', 'assets/images/Rylane-window.png']);
    writeFileSync(join(root, 'assets/images/rylane-happy.png'), 'fixture');
    writeFileSync(join(root, 'app/index.tsx'), source.replace('Rylane-window.png', 'rylane-window.png'));
    assert.deepEqual(auditStaticImages(root).missing, []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('does not silently ignore mis-cased images directories', () => {
  const root = mkdtempSync(join(tmpdir(), 'bip-assets-case-'));
  try {
    mkdirSync(join(root, 'app'), { recursive: true });
    mkdirSync(join(root, 'assets/images'), { recursive: true });
    writeFileSync(join(root, 'assets/images/cloud.png'), 'fixture');
    writeFileSync(join(root, 'app/index.tsx'), [
      "const alias = require('@/Assets/images/cloud.png');",
      "import relativeImage from '../assets/Images/cloud.png';",
    ].join('\n'));
    const result = auditStaticImages(root);
    assert.equal(result.checked, 2);
    assert.deepEqual(result.missing.map(x => x.asset), ['Assets/images/cloud.png', 'assets/Images/cloud.png']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
