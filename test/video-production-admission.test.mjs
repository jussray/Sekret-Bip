import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyProductionAdmission } from '../scripts/verify-production-admission.mjs';

const ffmpeg = process.env.FFMPEG_BIN || 'ffmpeg';
const ffprobe = process.env.FFPROBE_BIN || 'ffprobe';
const capable = spawnSync(ffmpeg, ['-version']).status === 0 && spawnSync(ffprobe, ['-version']).status === 0;
const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex');
const generate = (args) => {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
async function withMedia(callback) {
  const dir = await mkdtemp(join(tmpdir(), 'bip-production-admission-'));
  try {
    const video = join(dir, 'shot.mp4');
    const audioPath = join(dir, 'narration.wav');
    generate(['-f', 'lavfi', '-i', 'color=c=black:s=160x288:r=24:d=60',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=16000',
      '-t', '60', '-c:a', 'pcm_s16le', audioPath]);
    const hash = await sha256(video);
    const sources = [{ shot: 1, path: video, sha256: hash, approved: true, synthetic: false,
      approvalReceipt: { sourceSha256: hash, decision: 'APPROVED', authority: 'FCR-exact-content' } }];
    const manifest = { $schema: 'sekret-bip-video-master@v1',
      productionProfile: 'youtube-short-60s', master: { durationSeconds: 60 } };
    await callback({ manifest, sources, audioPath });
  } finally { await rm(dir, { recursive: true, force: true }); }
}
test('media probe never grants FCR authority', { skip: !capable, timeout: 120000 }, async () => {
  await withMedia(async (input) => {
    const proof = await verifyProductionAdmission(input);
    assert.equal(proof.mediaProbeVerified, true);
    assert.equal(proof.fcrAuthorityLedgerVerified, false);
    assert.equal(proof.publicationAllowed, false);
    assert.equal(proof.outputApprovalEligible, false);
    assert.equal(proof.verifiedAudioSha256, await sha256(input.audioPath));
  });
});
test('rejects synthetic clips and mismatched approval receipts', { skip: !capable, timeout: 120000 }, async () => {
  await withMedia(async (input) => {
    input.sources[0].synthetic = true;
    await assert.rejects(verifyProductionAdmission(input), /SYNTHETIC_SOURCE/);
    input.sources[0].synthetic = false;
    input.sources[0].approvalReceipt.sourceSha256 = '0'.repeat(64);
    await assert.rejects(verifyProductionAdmission(input), /APPROVAL_RECEIPT_UNBOUND/);
  });
});
test('rejects short actual footage despite forged duration metadata', { skip: !capable, timeout: 120000 }, async () => {
  await withMedia(async (input) => {
    const path = input.sources[0].path;
    generate(['-f','lavfi','-i','color=c=black:s=160x288:r=24:d=1',
      '-c:v','libx264','-pix_fmt','yuv420p',path]);
    const hash = await sha256(path);
    input.sources[0].sha256 = hash;
    input.sources[0].approvalReceipt.sourceSha256 = hash;
    input.sources[0].seconds = 60;
    await assert.rejects(verifyProductionAdmission(input), /INSUFFICIENT_REAL_FOOTAGE/);
  });
});
test('rejects missing audio and all-silence audio', { skip: !capable, timeout: 120000 }, async () => {
  await withMedia(async (input) => {
    await assert.rejects(verifyProductionAdmission({ ...input, audioPath: null }), /PRODUCTION_AUDIO_REQUIRED/);
    generate(['-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=16000',
      '-t','60','-c:a','pcm_s16le',input.audioPath]);
    await assert.rejects(verifyProductionAdmission(input), /PRODUCTION_AUDIO_IS_SILENT/);
  });
});
