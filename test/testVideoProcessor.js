import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';
import { path as ffprobePath } from 'ffprobe-static';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDir = path.join(__dirname, 'temp_video_test');

const FFMPEG = String(ffmpegStatic);
const FFPROBE = ffprobePath;

// --- Inline mirror of electron/services/videoProcessor.ts logic --------------

function determineVideoOutputPath(inputPath, config) {
  const parsed = path.parse(inputPath);
  const targetExt = config.outputFormat === 'webm' ? '.webm' : '.mp4';
  if (config.destinationMode === 'custom_folder' && config.customFolderPath) {
    return path.join(config.customFolderPath, `${parsed.name}${targetExt}`);
  }
  if (config.destinationMode === 'subfolder') {
    const subfolder = config.subfolderName?.trim() || 'compressed';
    return path.join(parsed.dir, subfolder, `${parsed.name}${targetExt}`);
  }
  const suffix = config.suffix ?? '-web';
  return path.join(parsed.dir, `${parsed.name}${suffix}${targetExt}`);
}

function buildFfmpegArgs(inputPath, outputPath, config) {
  const args = ['-y', '-v', 'error', '-i', inputPath];
  const maxW = Math.max(16, Math.round(config.maxWidth || 1280));
  args.push('-vf', `scale=min(iw\\,${maxW}):-2`);
  if (config.outputFormat === 'webm') {
    const crf = config.quality === 'light' ? '15'
      : config.quality === 'aggressive' ? '38' : '30';
    args.push('-c:v', 'libvpx-vp9', '-crf', crf, '-b:v', '0');
    if (config.muteAudio) args.push('-an');
    else args.push('-c:a', 'libopus', '-b:a', '96k');
  } else {
    const crf = config.quality === 'light' ? '18'
      : config.quality === 'aggressive' ? '28' : '23';
    const preset = config.quality === 'light' ? 'slow'
      : config.quality === 'aggressive' ? 'veryfast' : 'medium';
    args.push('-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', 'yuv420p');
    if (config.muteAudio) args.push('-an');
    else args.push('-c:a', 'aac', '-b:a', '128k');
    args.push('-movflags', '+faststart');
  }
  if (config.stripMetadata) args.push('-map_metadata', '-1');
  args.push(outputPath);
  return args;
}

function runBin(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += String(d); });
    child.stderr.on('data', (d) => { err += String(d); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${bin} exited ${code}: ${err.slice(-300)}`));
    });
  });
}

async function probe(filePath) {
  const { out } = await runBin(FFPROBE, [
    '-v', 'error',
    '-show_entries', 'stream=width,height,codec_type,codec_name:format=duration',
    '-of', 'json',
    filePath,
  ]);
  return JSON.parse(out);
}

async function processVideo(item, config, onProgress) {
  const outputPath = determineVideoOutputPath(item.path, config);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const meta = await probe(item.path);
  const totalSec = meta.format?.duration ? Number(meta.format.duration) : undefined;
  const args = buildFfmpegArgs(item.path, outputPath, config);

  await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args);
    let stderr = '';
    let lastSent = -1;
    child.stderr.on('data', (d) => {
      const text = String(d);
      stderr += text;
      if (!totalSec || !onProgress) return;
      const m = text.match(/time=(\d+:\d{2}:\d{2}(?:\.\d+)?)/);
      if (!m) return;
      const [h, mi, s] = m[1].split(':').map(Number);
      const pct = Math.max(0, Math.min(100, Math.round(((h * 3600 + mi * 60 + s) / totalSec) * 100)));
      if (pct !== lastSent) {
        lastSent = pct;
        onProgress(pct);
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300)));
      }
    });
  });

  const newStats = await fs.stat(outputPath);
  // Mirror of the oversized-output guard in electron/services/videoProcessor.ts
  if (item.size > 0 && newStats.size >= item.size) {
    await fs.unlink(outputPath).catch(() => undefined);
    return { id: item.id, success: false, skipped: true };
  }
  const newMeta = await probe(outputPath);
  const vStream = (newMeta.streams || []).find((s) => s.codec_type === 'video') || {};
  const result = {
    success: true,
    outputPath,
    newSize: newStats.size,
    newWidth: vStream.width,
    newHeight: vStream.height,
  };

  // Mirror of the poster-frame step in electron/services/videoProcessor.ts
  if (config.savePosterFrame) {
    try {
      const poster = await writePosterFrame(outputPath);
      result.thumbnailPath = poster.path;
      result.thumbnailFormat = poster.format;
      result.thumbnailBytes = poster.bytes;
    } catch (err) {
      result.thumbnailError = err?.message || 'Poster frame failed';
    }
  }

  return result;
}

// --- Poster frame mirror -----------------------------------------------------

function extractFirstFramePng(videoPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, [
      '-v', 'error', '-i', videoPath, '-frames:v', '1', '-an',
      '-f', 'image2pipe', '-c:v', 'png', '-',
    ]);
    const chunks = [];
    let stderr = '';
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => { stderr += String(d); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && chunks.length) resolve(Buffer.concat(chunks));
      else reject(new Error(stderr.trim().slice(-300) || `poster extraction exited ${code}`));
    });
  });
}

function encodeCandidates(frame) {
  const image = sharp(frame, { failOnError: false });
  return Promise.all([
    image.clone().webp({ quality: 82, effort: 4 }).toBuffer(),
    image.clone().avif({ quality: 50, effort: 4 }).toBuffer(),
    image.clone().jpeg({ quality: 82, mozjpeg: true, progressive: true }).toBuffer(),
  ]).then(([webp, avif, jpg]) => [
    { format: 'webp', ext: 'webp', buffer: webp },
    { format: 'avif', ext: 'avif', buffer: avif },
    { format: 'jpg', ext: 'jpg', buffer: jpg },
  ]);
}

function pickSmallest(candidates) {
  let winner = candidates[0];
  for (const candidate of candidates) {
    if (candidate.buffer.length < winner.buffer.length) winner = candidate;
  }
  return winner;
}

async function writePosterFrame(videoOutputPath) {
  const frame = await extractFirstFramePng(videoOutputPath);
  const winner = pickSmallest(await encodeCandidates(frame));
  const base = path.join(
    path.dirname(videoOutputPath),
    `${path.parse(videoOutputPath).name}-thumb`
  );
  await Promise.all(
    ['webp', 'avif', 'jpg', 'jpeg', 'png'].map((ext) =>
      fs.unlink(`${base}.${ext}`).catch(() => undefined)
    )
  );
  const posterPath = `${base}.${winner.ext}`;
  await fs.writeFile(posterPath, winner.buffer);
  return { path: posterPath, format: winner.format, bytes: winner.buffer.length };
}

async function thumbFiles(dir) {
  const entries = await fs.readdir(dir).catch(() => []);
  return entries.filter((name) => /-thumb\.(webp|avif|jpg|jpeg|png)$/i.test(name));
}

// --- Tests -------------------------------------------------------------------

async function runTest() {
  console.log('--- Starting Video Processing Verification Tests ---');
  await fs.mkdir(testDir, { recursive: true });

  // 0. Generate a 1280x720 5s sample with audio
  const samplePath = path.join(testDir, 'source_sample.mov');
  await runBin(FFMPEG, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5',
    '-pix_fmt', 'yuv420p', samplePath,
  ]);
  const sampleStat = await fs.stat(samplePath);
  console.log(`✓ Generated sample video (1280x720, 5s, ${(sampleStat.size / 1024).toFixed(1)} KB)`);
  const item = { id: 'vtest-1', path: samplePath, name: 'source_sample.mov', size: sampleStat.size };

  // Test 1: MP4 balanced, maxWidth 640, subfolder mode
  console.log('\n[Test 1] MP4 balanced, maxWidth 640 (subfolder mode)...');
  const progressSeen = [];
  const res1 = await processVideo(item, {
    maxWidth: 640,
    withoutEnlargement: true,
    quality: 'balanced',
    outputFormat: 'mp4',
    stripMetadata: true,
    muteAudio: false,
    destinationMode: 'subfolder',
    subfolderName: 'compressed_test',
    suffix: '-web',
  }, (p) => progressSeen.push(p));
  console.log('Result 1:', res1);
  if (!res1.success) throw new Error('Test 1 failed to process');
  if (res1.newWidth !== 640 || res1.newHeight !== 360) {
    throw new Error(`Expected 640x360, got ${res1.newWidth}x${res1.newHeight}`);
  }
  const probe1 = await probe(res1.outputPath);
  const dur1 = Number(probe1.format.duration);
  if (Math.abs(dur1 - 5) > 1) throw new Error(`Duration not preserved: ${dur1}s`);
  const hasAudio1 = (probe1.streams || []).some((s) => s.codec_type === 'audio');
  if (!hasAudio1) throw new Error('Expected audio track to be kept');
  if (!progressSeen.length || progressSeen[progressSeen.length - 1] !== 100) {
    throw new Error(`Progress callback broken: [${progressSeen.join(',')}]`);
  }
  console.log(`✓ 1280x720 -> 640x360, duration ~5s, audio kept, progress events: ${progressSeen.length} (final 100)`);

  // Test 2: WebM balanced + mute, suffix mode
  console.log('\n[Test 2] WebM balanced + mute (suffix mode)...');
  const res2 = await processVideo(item, {
    maxWidth: 1920,
    withoutEnlargement: true,
    quality: 'balanced',
    outputFormat: 'webm',
    stripMetadata: true,
    muteAudio: true,
    destinationMode: 'suffix',
    subfolderName: 'compressed',
    suffix: '-web',
  });
  console.log('Result 2:', res2);
  if (!res2.success || !res2.outputPath.endsWith('-web.webm')) {
    throw new Error(`Unexpected output path: ${res2.outputPath}`);
  }
  const probe2 = await probe(res2.outputPath);
  const vCodec = (probe2.streams || []).find((s) => s.codec_type === 'video')?.codec_name;
  const hasAudio2 = (probe2.streams || []).some((s) => s.codec_type === 'audio');
  if (vCodec !== 'vp9') throw new Error(`Expected vp9, got ${vCodec}`);
  if (hasAudio2) throw new Error('Expected audio track to be removed');
  // withoutEnlargement parity: 1280 < 1920 → untouched width
  if (res2.newWidth !== 1280) throw new Error(`Expected untouched 1280 width, got ${res2.newWidth}`);
  console.log('✓ VP9 WebM, audio removed, width untouched (1280 < maxWidth 1920)');

  // Test 3: thumbnail generation
  console.log('\n[Test 3] Thumbnail generation...');
  const thumbTmp = path.join(os.tmpdir(), `leve-test-thumb-${Date.now()}.jpg`);
  await runBin(FFMPEG, [
    '-y', '-v', 'error', '-ss', '1', '-i', samplePath,
    '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '4', thumbTmp,
  ]);
  const thumbBuf = await fs.readFile(thumbTmp);
  await fs.unlink(thumbTmp).catch(() => undefined);
  if (!thumbBuf.length) throw new Error('Empty thumbnail');
  console.log(`✓ Thumbnail generated (${(thumbBuf.length / 1024).toFixed(1)} KB JPEG)`);

  // Test 4: already-optimized input must be refused (skipped), not enlarged
  console.log('\n[Test 4] Already-compressed video re-encoded at higher quality (expect skip)...');
  const tinySample = path.join(testDir, 'tiny_sample.mp4');
  await runBin(FFMPEG, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=1',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32',
    '-pix_fmt', 'yuv420p', '-an', tinySample,
  ]);
  const tinyStat = await fs.stat(tinySample);
  const tinyItem = { id: 'vtest-4', path: tinySample, name: 'tiny_sample.mp4', size: tinyStat.size };
  const res4 = await processVideo(tinyItem, {
    maxWidth: 640, // larger than source → no downscale
    withoutEnlargement: true,
    quality: 'light', // CRF 18 slow + 128k AAC: heavier than the source
    outputFormat: 'mp4',
    stripMetadata: true,
    muteAudio: false,
    destinationMode: 'suffix',
    subfolderName: 'compressed',
    suffix: '-web',
  });
  console.log('Result 4:', res4);
  if (!res4.skipped) {
    throw new Error(`Expected skipped=true, got ${JSON.stringify(res4)}`);
  }
  const tinyOutput = path.join(testDir, 'tiny_sample-web.mp4');
  const tinyExists = await fs.stat(tinyOutput).then(() => true).catch(() => false);
  if (tinyExists) {
    throw new Error('Oversized output was not discarded');
  }
  console.log(`✓ Refused to enlarge ${(tinyStat.size / 1024).toFixed(1)} KB file (output discarded, skipped=true)`);

  // Test 5: poster frame opt-in, naming, dimensions and measured format
  console.log('\n[Test 5] Poster frame opt-in (suffix mode)...');
  const res5 = await processVideo(item, {
    maxWidth: 640,
    withoutEnlargement: true,
    quality: 'balanced',
    outputFormat: 'mp4',
    stripMetadata: true,
    muteAudio: false,
    savePosterFrame: true,
    destinationMode: 'suffix',
    subfolderName: 'compressed',
    suffix: '-poster',
  });
  if (!res5.success || !res5.thumbnailPath || !res5.thumbnailFormat) {
    throw new Error(`Expected a poster frame, got ${JSON.stringify(res5)}`);
  }
  if (!res5.thumbnailPath.endsWith(`-poster-thumb.${res5.thumbnailFormat}`)) {
    throw new Error(`Unexpected poster name: ${res5.thumbnailPath}`);
  }
  if (path.dirname(res5.thumbnailPath) !== path.dirname(res5.outputPath)) {
    throw new Error('Poster is not a sibling of the video');
  }
  const posterStat = await fs.stat(res5.thumbnailPath);
  if (posterStat.size !== res5.thumbnailBytes || posterStat.size === 0) {
    throw new Error(`Poster bytes mismatch: ${posterStat.size} vs ${res5.thumbnailBytes}`);
  }
  const posterMeta = await sharp(res5.thumbnailPath).metadata();
  if (posterMeta.width !== res5.newWidth || posterMeta.height !== res5.newHeight) {
    throw new Error(
      `Poster dimensions ${posterMeta.width}x${posterMeta.height} != video ${res5.newWidth}x${res5.newHeight}`
    );
  }
  // The format must be the measured winner, not a hard-coded extension.
  const frame5 = await extractFirstFramePng(res5.outputPath);
  const winner5 = pickSmallest(await encodeCandidates(frame5));
  if (winner5.format !== res5.thumbnailFormat || winner5.buffer.length !== res5.thumbnailBytes) {
    throw new Error(
      `Expected measured winner ${winner5.format} (${winner5.buffer.length} B), got ${res5.thumbnailFormat} (${res5.thumbnailBytes} B)`
    );
  }
  console.log(
    `✓ ${path.basename(res5.thumbnailPath)} · ${res5.thumbnailFormat} won against WebP/AVIF/JPEG · ${(posterStat.size / 1024).toFixed(1)} KB · ${posterMeta.width}x${posterMeta.height}`
  );

  // Test 6: opt-out writes no poster
  console.log('\n[Test 6] Poster opt-out...');
  const res6 = await processVideo(item, {
    maxWidth: 640,
    withoutEnlargement: true,
    quality: 'balanced',
    outputFormat: 'mp4',
    stripMetadata: true,
    muteAudio: false,
    savePosterFrame: false,
    destinationMode: 'suffix',
    subfolderName: 'compressed',
    suffix: '-noposter',
  });
  if (!res6.success || res6.thumbnailPath) {
    throw new Error(`Opt-out produced a poster: ${JSON.stringify(res6)}`);
  }
  const leftover6 = await fs.readdir(testDir);
  if (leftover6.some((name) => name.startsWith('source_sample-noposter-thumb'))) {
    throw new Error('Opt-out left a poster file behind');
  }
  console.log('✓ No poster file without the opt-in');

  // Test 7: skipped videos get no poster
  console.log('\n[Test 7] Skipped video must not write a poster...');
  const res7 = await processVideo(tinyItem, {
    maxWidth: 640,
    withoutEnlargement: true,
    quality: 'light',
    outputFormat: 'mp4',
    stripMetadata: true,
    muteAudio: false,
    savePosterFrame: true,
    destinationMode: 'suffix',
    subfolderName: 'compressed',
    suffix: '-skipposter',
  });
  if (!res7.skipped || res7.thumbnailPath) {
    throw new Error(`Skipped job wrote a poster: ${JSON.stringify(res7)}`);
  }
  const leftover7 = await fs.readdir(testDir);
  if (leftover7.some((name) => name.startsWith('tiny_sample-skipposter-thumb'))) {
    throw new Error('Skipped job left a poster file behind');
  }
  console.log('✓ Skipped video stays without a poster');

  // Test 8: vertical source keeps its orientation and dimensions
  console.log('\n[Test 8] Vertical sample (360x640, subfolder mode)...');
  const verticalPath = path.join(testDir, 'vertical_sample.mp4');
  await runBin(FFMPEG, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=15:duration=1',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
    '-pix_fmt', 'yuv420p', '-an', verticalPath,
  ]);
  const verticalStat = await fs.stat(verticalPath);
  const res8 = await processVideo(
    { id: 'vtest-8', path: verticalPath, name: 'vertical_sample.mp4', size: verticalStat.size },
    {
      maxWidth: 1920,
      withoutEnlargement: true,
      quality: 'aggressive',
      outputFormat: 'mp4',
      stripMetadata: true,
      muteAudio: true,
      savePosterFrame: true,
      destinationMode: 'subfolder',
      subfolderName: 'posters',
      suffix: '-web',
    }
  );
  if (!res8.success || !res8.thumbnailPath) {
    throw new Error(`Vertical poster missing: ${JSON.stringify(res8)}`);
  }
  if (path.dirname(res8.thumbnailPath) !== path.dirname(res8.outputPath)) {
    throw new Error('Poster did not follow the subfolder destination');
  }
  const verticalMeta = await sharp(res8.thumbnailPath).metadata();
  if (verticalMeta.width !== 360 || verticalMeta.height !== 640) {
    throw new Error(`Vertical poster is ${verticalMeta.width}x${verticalMeta.height}, expected 360x640`);
  }
  console.log(`✓ Vertical poster ${verticalMeta.width}x${verticalMeta.height}, sibling in posters/`);

  // Test 9: one poster per video — stale variants are removed
  console.log('\n[Test 9] Stale poster variants are cleaned up...');
  const posterBase = path.join(
    path.dirname(res5.outputPath),
    `${path.parse(res5.outputPath).name}-thumb`
  );
  await fs.writeFile(`${posterBase}.png`, Buffer.from('stale'));
  await fs.writeFile(`${posterBase}.jpeg`, Buffer.from('stale'));
  const repostered = await writePosterFrame(res5.outputPath);
  if (repostered.format !== res5.thumbnailFormat) {
    throw new Error(`Re-run changed the winning format: ${repostered.format}`);
  }
  const siblings9 = (await thumbFiles(path.dirname(res5.outputPath))).filter((name) =>
    name.startsWith(`${path.parse(res5.outputPath).name}-thumb.`)
  );
  if (siblings9.length !== 1) {
    throw new Error(`Expected one poster, found ${siblings9.join(', ')}`);
  }
  console.log(`✓ Single thumbnail kept: ${siblings9[0]}`);

  // Test 10: poster helper fails loudly on a non-video input
  console.log('\n[Test 10] Poster helper rejects an invalid source...');
  const bogusPath = path.join(testDir, 'not-a-video.txt');
  await fs.writeFile(bogusPath, 'not a video');
  let rejected10 = false;
  try {
    await writePosterFrame(bogusPath);
  } catch {
    rejected10 = true;
  }
  if (!rejected10) throw new Error('Poster helper accepted an invalid video');
  console.log('✓ Invalid source rejects (video path would report thumbnailError)');

  // Test 11: 4K poster cost and dimensions
  console.log('\n[Test 11] 4K poster (cost + dimensions)...');
  const sample4k = path.join(testDir, 'sample_4k.mp4');
  await runBin(FFMPEG, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=3840x2160:rate=30:duration=1',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
    '-pix_fmt', 'yuv420p', '-an', sample4k,
  ]);
  const t4k = Date.now();
  const poster4k = await writePosterFrame(sample4k);
  const elapsed4k = Date.now() - t4k;
  const meta4k = await sharp(poster4k.path).metadata();
  if (meta4k.width !== 3840 || meta4k.height !== 2160) {
    throw new Error(`4K poster is ${meta4k.width}x${meta4k.height}`);
  }
  console.log(
    `✓ 4K poster ${meta4k.width}x${meta4k.height} · ${poster4k.format} · ${(poster4k.bytes / 1024).toFixed(0)} KB · ${elapsed4k} ms`
  );
  if (elapsed4k > 3000) {
    console.warn(`! 4K poster took ${elapsed4k} ms (> 3000 ms): consider AVIF effort 2`);
  }

  await fs.rm(testDir, { recursive: true, force: true });
  console.log('\n✓ All video processing tests passed successfully!');
}

runTest().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
