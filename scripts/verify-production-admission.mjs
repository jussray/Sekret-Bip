import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

function reject(code) {
  const error = new Error(code);
  error.code = 'BIP_PRODUCTION_ADMISSION_REJECTED';
  throw error;
}
const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');

function probe(file, kind) {
  if (!file || !isAbsolute(file)) reject(kind + '_ABSOLUTE_PATH_REQUIRED');
  const result = spawnSync(process.env.FFPROBE_BIN || 'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (result.status !== 0) reject(kind + '_MEDIA_PROBE_FAILED');
  let parsed;
  try { parsed = JSON.parse(result.stdout); }
  catch { reject(kind + '_MEDIA_PROBE_INVALID'); }
  const type = kind === 'SOURCE' ? 'video' : 'audio';
  const stream = parsed.streams?.find((item) => item.codec_type === type);
  if (!stream) reject(kind + '_' + type.toUpperCase() + '_STREAM_REQUIRED');
  const seconds = Number(stream.duration || parsed.format?.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) reject(kind + '_DURATION_INVALID');
  return { seconds, codec: stream.codec_name };
}

/** Media admission is NOT FCR authorization. Only the server-side authority ledger can approve publication. */
export async function verifyProductionAdmission({ manifest, sources, audioPath }) {
  if (manifest?.productionProfile !== 'youtube-short-60s') reject('PRODUCTION_PROFILE_REQUIRED');
  if (manifest?.$schema !== 'sekret-bip-video-master@v1') reject('MANIFEST_SCHEMA_INVALID');
  if (Number(manifest?.master?.durationSeconds) !== 60) reject('DURATION_NOT_60_SECONDS');
  if (!Array.isArray(sources) || sources.length === 0) reject('PRODUCTION_SOURCES_REQUIRED');
  if (!audioPath) reject('PRODUCTION_AUDIO_REQUIRED');
  const hashes = [];
  let total = 0;
  for (const source of sources) {
    if (source?.synthetic !== false) reject('SYNTHETIC_SOURCE_OR_UNVERIFIED_PROVENANCE');
    if (source?.approved !== true) reject('UNAPPROVED_SOURCE');
    if (!/^[0-9a-f]{64}$/i.test(String(source.sha256))) reject('SOURCE_HASH_REQUIRED');
    const actual = await sha256(source.path).catch(() => reject('SOURCE_MEDIA_UNREADABLE'));
    if (actual !== source.sha256.toLowerCase()) reject('SOURCE_HASH_MISMATCH');
    const receipt = source.approvalReceipt;
    if (receipt?.sourceSha256 !== actual || receipt?.decision !== 'APPROVED'
      || receipt?.authority !== 'FCR-exact-content') reject('APPROVAL_RECEIPT_UNBOUND');
    total += probe(source.path, 'SOURCE').seconds;
    hashes.push(actual);
  }
  if (total < 59.95) reject('INSUFFICIENT_REAL_FOOTAGE');
  const audioSeconds = probe(audioPath, 'AUDIO').seconds;
  if (audioSeconds < 59.95) reject('INSUFFICIENT_REAL_AUDIO');
  const scan = spawnSync(process.env.FFMPEG_BIN || 'ffmpeg',
    ['-hide_banner', '-nostdin', '-i', audioPath, '-map', '0:a:0',
      '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (scan.status !== 0) reject('PRODUCTION_AUDIO_SCAN_FAILED');
  const volume = /max_volume:\s*(-?(?:\d+\.?\d*|\.\d+))\s*dB/.exec(scan.stderr || '');
  if (!volume) reject('PRODUCTION_AUDIO_LEVEL_UNVERIFIED');
  if (Number(volume[1]) <= -60) reject('PRODUCTION_AUDIO_IS_SILENT');
  return {
    schema: 'sekret-bip-production-admission@v1',
    mediaProbeVerified: true,
    verifiedVideoSeconds: total,
    verifiedAudioSeconds: audioSeconds,
    verifiedAudioSha256: await sha256(audioPath).catch(() => reject('PRODUCTION_AUDIO_UNREADABLE')),
    sourceHashes: hashes,
    approvalReceiptBoundToMedia: true,
    fcrAuthorityLedgerVerified: false,
    outputApprovalEligible: false,
    publicationAllowed: false
  };
}
