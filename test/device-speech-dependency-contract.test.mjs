import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const deviceSpeech = fs.readFileSync('utils/deviceSpeech.ts', 'utf8');

test('native device speech dependency is installed and locked for the selected Expo SDK', () => {
  const expo = pkg.dependencies?.expo;
  const sdk = /^\^56\.0\.\d+$/.test(expo) ? 56 : expo === '^57.0.9' ? 57 : null;
  assert.ok(sdk, 'Unreviewed Expo SDK range');
  const version = sdk === 56 ? '56.0.3' : '57.0.3';
  const integrity = sdk === 56
    ? 'sha512-NkO7RX+BgJCALrjL/6C9AsyenkmJD9EBDIKAQmSN6BLrcXxwZnyQ9TSo/ZTSDSY9Y28aStXHfEBQogt2qUrP9w=='
    : 'sha512-rcO8izKziksrV4X3qQ5g+prFNTZmLYDEGEVnTvuvpOZDwjzP9nsdoaFymhY+qj9AJfMcpvR7Wshm+zpislyJBg==';
  assert.equal(pkg.dependencies?.['expo-speech'], '~' + version);
  assert.equal(lock.packages?.['']?.dependencies?.['expo-speech'], '~' + version);
  const locked = lock.packages?.['node_modules/expo-speech'];
  assert.equal(locked?.version, version);
  assert.equal(locked?.resolved, 'https://registry.npmjs.org/expo-speech/-/expo-speech-' + version + '.tgz');
  assert.equal(locked?.integrity, integrity);
});

test('device speech continues to bind the ExpoSpeech native module', () => {
  assert.match(deviceSpeech, /requireNativeModule\(['"]ExpoSpeech['"]\)/);
  assert.match(deviceSpeech, /nativeSpeech\.speak\(/);
});
