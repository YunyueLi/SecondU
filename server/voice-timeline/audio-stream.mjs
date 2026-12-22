import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from '../store.mjs';

const MAX_COMMAND_OUTPUT = 64 * 1024;

const MAX_PLAYABLE_CACHE = 256;
const webPlayableCache = new Map();
const webPlayableInFlight = new Map();
const demoWavCache = new Map();

export function audioMimeType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.aac') return 'audio/aac';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.webm') return 'audio/webm';
  if (ext === '.caf') return 'audio/x-caf';
  return 'application/octet-stream';
}

function runCommand(cmd, args, timeoutMs = 90_000) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = status => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* Process may have already exited before timeout cleanup. */
      }
      finish(-1);
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', chunk => {
      if (stdout.length < MAX_COMMAND_OUTPUT) {
        stdout += chunk.toString('utf8').slice(0, MAX_COMMAND_OUTPUT - stdout.length);
      }
    });
    child.stderr.on('data', chunk => {
      if (stderr.length < MAX_COMMAND_OUTPUT) {
        stderr += chunk.toString('utf8').slice(0, MAX_COMMAND_OUTPUT - stderr.length);
      }
    });
    child.on('error', () => finish(-1));
    child.on('close', code => finish(code ?? -1));
  });
}

/**
 * Converts macOS CoreAudio (.caf / .aif / .aiff) files to browser-playable .m4a
 * inside the space's private cache directory using /usr/bin/afconvert.
 */
export async function ensureWebPlayableAudio(filePath, cacheDir) {
  if (!filePath || !existsSync(filePath)) return filePath;
  const ext = path.extname(filePath).toLowerCase();
  if (!['.caf', '.aif', '.aiff'].includes(ext) || process.platform !== 'darwin') {
    return filePath;
  }
  const cacheKey = `${cacheDir}|${filePath}`;
  const cached = webPlayableCache.get(cacheKey);
  if (cached && existsSync(cached)) return cached;

  const inflight = webPlayableInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async () => {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const st = statSync(filePath);
    const hash = createHash('sha256')
      .update(`${filePath}|${st.size}|${st.mtimeMs}`)
      .digest('hex')
      .slice(0, 24);
    const target = path.join(cacheDir, `${hash}.m4a`);
    if (existsSync(target) && statSync(target).size > 256) {
      webPlayableCache.set(cacheKey, target);
      return target;
    }
    const tmp = `${target}.${randomUUID()}.tmp.m4a`;
    const result = await runCommand('/usr/bin/afconvert', [
      '-f',
      'm4af',
      '-d',
      'aac',
      '-b',
      '96000',
      filePath,
      tmp,
    ]);
    if (result.status === 0 && existsSync(tmp) && statSync(tmp).size > 256) {
      renameSync(tmp, target);
      if (webPlayableCache.size >= MAX_PLAYABLE_CACHE) {
        const oldest = webPlayableCache.keys().next().value;
        if (oldest !== undefined) webPlayableCache.delete(oldest);
      }
      webPlayableCache.set(cacheKey, target);
      return target;
    }
    try {
      if (existsSync(tmp)) unlinkSync(tmp);
    } catch {
      /* Ignore cleanup error on failed transcode temp file. */
    }
    return filePath;
  })();

  webPlayableInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    webPlayableInFlight.delete(cacheKey);
  }
}

function parseRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const [startStr, endStr] = spec.split('-');
  let start = startStr === '' ? totalSize - Number(endStr) : Number(startStr);
  let end = endStr === '' || endStr === undefined ? totalSize - 1 : Number(endStr);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  start = Math.max(0, start);
  end = Math.min(totalSize - 1, end);
  if (start > end || start >= totalSize) return { invalid: true };
  return { start, end };
}

export function streamAudioBuffer(req, res, buffer, contentType = 'audio/wav') {
  const totalSize = buffer.length;
  const range = parseRangeHeader(req.headers.range, totalSize);
  if (range?.invalid) {
    res.writeHead(416, {
      'Content-Range': `bytes */${totalSize}`,
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  const commonHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=60',
    'X-Content-Type-Options': 'nosniff',
  };
  if (range) {
    const slice = buffer.subarray(range.start, range.end + 1);
    res.writeHead(206, {
      ...commonHeaders,
      'Content-Range': `bytes ${range.start}-${range.end}/${totalSize}`,
      'Content-Length': slice.length,
    });
    res.end(req.method === 'HEAD' ? undefined : slice);
    return;
  }
  res.writeHead(200, { ...commonHeaders, 'Content-Length': totalSize });
  res.end(req.method === 'HEAD' ? undefined : buffer);
}

function pipeFileRange(res, filePath, options) {
  const stream = createReadStream(filePath, options);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  res.once('close', cleanup);
  stream.once('error', () => {
    if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
}

export function streamAudioFile(req, res, filePath) {
  let st;
  try {
    st = statSync(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new HttpError(404, '音频文件不存在。', 'audio_not_found');
    }
    throw error;
  }
  if (!st.isFile()) {
    throw new HttpError(404, '音频文件不存在。', 'audio_not_found');
  }
  const totalSize = st.size;
  const contentType = audioMimeType(filePath);
  const range = parseRangeHeader(req.headers.range, totalSize);
  if (range?.invalid) {
    res.writeHead(416, {
      'Content-Range': `bytes */${totalSize}`,
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  const commonHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=60',
    'X-Content-Type-Options': 'nosniff',
  };
  if (range) {
    const chunkSize = range.end - range.start + 1;
    res.writeHead(206, {
      ...commonHeaders,
      'Content-Range': `bytes ${range.start}-${range.end}/${totalSize}`,
      'Content-Length': chunkSize,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    pipeFileRange(res, filePath, { start: range.start, end: range.end });
    return;
  }
  res.writeHead(200, { ...commonHeaders, 'Content-Length': totalSize });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  pipeFileRange(res, filePath);
}

/**
 * Synthesizes a subtle, pleasant mono PCM WAV tone bed for fictional demo episodes
 * so interactive seeking, playback progress, and active-line sync work out of the box
 * without checking binary audio files into git.
 */
export function synthesizeDemoVoiceWav(durationSeconds = 24, variant = 0) {
  const sampleRate = 8000;
  const seconds = Math.max(4, Math.min(90, Math.round(durationSeconds)));
  const normalizedVariant = Math.abs(variant) % 3;
  const cacheKey = `${seconds}:${normalizedVariant}`;
  const cached = demoWavCache.get(cacheKey);
  if (cached) return cached;
  const totalSamples = sampleRate * seconds;
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  const chordSets = [
    [261.63, 329.63, 392.0],
    [293.66, 349.23, 440.0],
    [246.94, 329.63, 392.0],
  ];
  const notes = chordSets[Math.abs(variant) % chordSets.length];

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const phrase = t % 4;
    const pulse = phrase < 0.7 ? Math.sin((Math.PI * phrase) / 0.7) : 0.08;
    const freq = notes[Math.floor(t / 4) % notes.length];
    const fade = t < 0.15 ? t / 0.15 : t > seconds - 0.2 ? Math.max(0, (seconds - t) / 0.2) : 1;
    const sample =
      (Math.sin(2 * Math.PI * freq * t) * 0.65 + Math.sin(2 * Math.PI * freq * 1.5 * t) * 0.25) *
      pulse *
      fade *
      0.16;
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  if (demoWavCache.size >= 16) {
    const oldest = demoWavCache.keys().next().value;
    if (oldest !== undefined) demoWavCache.delete(oldest);
  }
  demoWavCache.set(cacheKey, buf);
  return buf;
}
