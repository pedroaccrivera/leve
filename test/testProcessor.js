import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDir = path.join(__dirname, 'temp_test');

const SUPPORTED_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff', '.tif', '.gif', '.svg'
]);

function determineOutputPath(inputPath, config) {
  const parsed = path.parse(inputPath);
  const dir = parsed.dir;
  const name = parsed.name;
  let targetExt = parsed.ext.toLowerCase();

  if (config.outputFormat === 'jpeg') {
    targetExt = '.jpg';
  } else if (config.outputFormat === 'png') {
    targetExt = '.png';
  } else if (config.outputFormat === 'webp') {
    targetExt = '.webp';
  } else if (config.outputFormat === 'avif') {
    targetExt = '.avif';
  }

  if (config.destinationMode === 'custom_folder' && config.customFolderPath) {
    return path.join(config.customFolderPath, `${name}${targetExt}`);
  }

  if (config.destinationMode === 'subfolder') {
    const subfolder = config.subfolderName?.trim() || 'resized';
    return path.join(dir, subfolder, `${name}${targetExt}`);
  }

  const suffix = config.suffix ?? '-resized';
  return path.join(dir, `${name}${suffix}${targetExt}`);
}

async function getImageMetadata(filePath) {
  const meta = await sharp(filePath).metadata();
  const stats = await fs.stat(filePath);
  return {
    width: meta.width,
    height: meta.height,
    size: stats.size,
    format: meta.format,
  };
}

/** Reads one pixel so flattened transparency can be asserted. */
async function readPixel(filePath, left = 0, top = 0) {
  const { data, info } = await sharp(filePath)
    .extract({ left, top, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    r: data[0],
    g: data[1],
    b: data[2],
    alpha: info.channels > 3 ? data[3] : undefined,
    channels: info.channels,
  };
}

/** Deterministic noise: compresses very differently per codec, on purpose. */
function noiseBuffer(width, height, channels = 3) {
  const buffer = Buffer.alloc(width * height * channels);
  let seed = 123456789;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = 0; i < buffer.length; i++) buffer[i] = Math.floor(random() * 256);
  return buffer;
}

async function processSingleImage(item, config) {
  try {
    const convert = config.mode === 'convert';
    const outputPath = determineOutputPath(item.path, config);
    const outputDir = path.dirname(outputPath);
    await fs.mkdir(outputDir, { recursive: true });

    let pipeline = sharp(item.path, { failOnError: false });

    if (!config.stripMetadata) {
      pipeline = pipeline.withMetadata();
    }

    if (!convert && config.targetWidth && config.targetWidth > 0) {
      pipeline = pipeline.resize({
        width: Math.round(config.targetWidth),
        withoutEnlargement: config.withoutEnlargement,
        fit: 'inside',
      });
    }

    const parsed = path.parse(item.path);
    const originalExt = parsed.ext.toLowerCase();
    let format = config.outputFormat;
    if (format === 'original') {
      if (convert) {
        return {
          id: item.id,
          success: false,
          error: 'Choose a target format to convert this image.',
        };
      }
      if (['.jpg', '.jpeg'].includes(originalExt)) format = 'jpeg';
      else if (originalExt === '.png') format = 'png';
      else if (originalExt === '.webp') format = 'webp';
      else if (originalExt === '.avif') format = 'avif';
      else format = 'jpeg';
    }

    if (convert) {
      if (format === 'jpeg') {
        const meta = await sharp(item.path).metadata().catch(() => ({ hasAlpha: false }));
        if (meta.hasAlpha) pipeline = pipeline.flatten({ background: '#FFFFFF' });
        pipeline = pipeline.jpeg({
          quality: 95,
          mozjpeg: true,
          progressive: true,
          chromaSubsampling: '4:4:4',
        });
      } else if (format === 'webp') {
        pipeline = pipeline.webp({ quality: 95, effort: 6, smartSubsample: true });
      } else if (format === 'png') {
        pipeline = pipeline.png({ compressionLevel: 9, palette: false, progressive: true });
      } else if (format === 'avif') {
        pipeline = pipeline.avif({ quality: 80, effort: 4, chromaSubsampling: '4:4:4' });
      }
    } else if (format === 'jpeg') {
      let quality = 80;
      if (config.compressionLevel === 'light') quality = 90;
      else if (config.compressionLevel === 'aggressive') quality = 65;
      else if (config.compressionLevel === 'lossless') quality = 100;

      pipeline = pipeline.jpeg({ quality, mozjpeg: true, progressive: true });
    } else if (format === 'webp') {
      let quality = 80;
      let lossless = false;
      if (config.compressionLevel === 'light') quality = 90;
      else if (config.compressionLevel === 'aggressive') quality = 65;
      else if (config.compressionLevel === 'lossless') {
        lossless = true;
        quality = 100;
      }
      pipeline = pipeline.webp({ quality, lossless, effort: 4 });
    } else if (format === 'png') {
      let compressionLevel = 8;
      let palette = false;
      if (config.compressionLevel === 'light') compressionLevel = 6;
      else if (config.compressionLevel === 'aggressive') {
        compressionLevel = 9;
        palette = true;
      } else if (config.compressionLevel === 'lossless') {
        compressionLevel = 9;
      }
      pipeline = pipeline.png({ compressionLevel, palette, progressive: true });
    } else if (format === 'avif') {
      let quality = 55;
      let lossless = false;
      if (config.compressionLevel === 'light') quality = 65;
      else if (config.compressionLevel === 'aggressive') quality = 40;
      else if (config.compressionLevel === 'lossless') {
        lossless = true;
        quality = 100;
      }
      pipeline = pipeline.avif({ quality, lossless, effort: 4 });
    }

    await pipeline.toFile(outputPath);
    const newStats = await fs.stat(outputPath);

    // Mirror of the oversized-output guard in electron/services/imageProcessor.ts
    if (!convert && item.size > 0 && newStats.size >= item.size) {
      await fs.unlink(outputPath).catch(() => undefined);
      return { id: item.id, success: false, skipped: true };
    }

    const newMeta = await sharp(outputPath).metadata();

    return {
      id: item.id,
      success: true,
      outputPath,
      newSize: newStats.size,
      newWidth: newMeta.width,
      newHeight: newMeta.height,
    };
  } catch (err) {
    return {
      id: item.id,
      success: false,
      error: err.message || 'Error processing image',
    };
  }
}

async function runTest() {
  console.log('--- Starting Image Processing Verification Tests ---');

  await fs.mkdir(testDir, { recursive: true });

  // 1. Create a sample image (3000x2000 px)
  const testImagePath = path.join(testDir, 'source_sample.png');
  await sharp({
    create: {
      width: 3000,
      height: 2000,
      channels: 4,
      background: { r: 50, g: 120, b: 240, alpha: 1 },
    },
  })
    .png()
    .toFile(testImagePath);

  const initialStat = await fs.stat(testImagePath);
  console.log(`✓ Generated dummy test image (3000x2000 px, size: ${(initialStat.size / 1024).toFixed(1)} KB)`);

  // Test 1: Resize to 1200px width with Balanced WebP compression
  console.log('\n[Test 1] Resize to 1200px (Balanced WebP, Subfolder mode)...');
  const item1 = {
    id: 'test-1',
    path: testImagePath,
    name: 'source_sample.png',
    size: initialStat.size,
  };

  const config1 = {
    targetWidth: 1200,
    withoutEnlargement: true,
    compressionLevel: 'balanced',
    stripMetadata: true,
    outputFormat: 'webp',
    destinationMode: 'subfolder',
    subfolderName: 'resized_test',
    suffix: '-resized',
  };

  const res1 = await processSingleImage(item1, config1);
  console.log('Result 1:', res1);

  if (!res1.success || !res1.outputPath) {
    throw new Error('Test 1 failed to process');
  }

  const meta1 = await getImageMetadata(res1.outputPath);
  console.log(`Output 1 metadata: ${meta1.width}x${meta1.height} px, ${(meta1.size / 1024).toFixed(1)} KB, format: ${meta1.format}`);

  if (meta1.width !== 1200 || meta1.height !== 800) {
    throw new Error(`Expected dimensions 1200x800, got ${meta1.width}x${meta1.height}`);
  }
  console.log('✓ Proportional height maintained: 3000x2000 -> 1200x800 px (exact 3:2 ratio)!');

  // Test 2: Resize to 800px width with Suffix mode and JPG format
  console.log('\n[Test 2] Resize to 800px (Aggressive JPG, Suffix mode)...');
  const config2 = {
    targetWidth: 800,
    withoutEnlargement: true,
    compressionLevel: 'aggressive',
    stripMetadata: true,
    outputFormat: 'jpeg',
    destinationMode: 'suffix',
    suffix: '-small',
    subfolderName: 'resized',
  };

  const res2 = await processSingleImage(item1, config2);
  console.log('Result 2:', res2);

  const meta2 = await getImageMetadata(res2.outputPath);
  console.log(`Output 2 metadata: ${meta2.width}x${meta2.height} px, ${(meta2.size / 1024).toFixed(1)} KB, format: ${meta2.format}`);

  if (meta2.width !== 800 || meta2.height !== 533) {
    throw new Error(`Expected dimensions 800x533, got ${meta2.width}x${meta2.height}`);
  }
  console.log('✓ Proportional height maintained: 3000x2000 -> 800x533 px!');

  // Test 3: already-optimized input must be refused (skipped), not enlarged
  console.log('\n[Test 3] Already-optimized PNG re-encoded at same size (expect skip)...');
  const tinyPath = path.join(testDir, 'tiny_opt.png');
  await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r: 10, g: 10, b: 10, alpha: 1 },
    },
  })
    .png({ compressionLevel: 9 })
    .toFile(tinyPath);
  const tinyStat = await fs.stat(tinyPath);
  const tinyItem = { id: 'test-3', path: tinyPath, name: 'tiny_opt.png', size: tinyStat.size };
  const res3 = await processSingleImage(tinyItem, {
    targetWidth: 4096, // larger than source + withoutEnlargement → no resize
    withoutEnlargement: true,
    compressionLevel: 'light', // weaker zlib level than the source
    stripMetadata: true,
    outputFormat: 'png',
    destinationMode: 'suffix',
    suffix: '-resized',
    subfolderName: 'resized',
  });
  console.log('Result 3:', res3);
  if (!res3.skipped) {
    throw new Error(`Expected skipped=true, got ${JSON.stringify(res3)}`);
  }
  const skippedOutputPath = path.join(testDir, 'tiny_opt-resized.png');
  const stillExists = await fs.stat(skippedOutputPath).then(() => true).catch(() => false);
  if (stillExists) {
    throw new Error('Oversized output was not discarded');
  }
  console.log(`✓ Refused to enlarge ${tinyStat.size} B file (output discarded, skipped=true)`);

  // Test 4: Original width (targetWidth 0) keeps the source dimensions and still compresses
  console.log('\n[Test 4] Original width (targetWidth 0, JPEG light, subfolder mode)...');
  const res4 = await processSingleImage(item1, {
    targetWidth: 0,
    withoutEnlargement: false,
    compressionLevel: 'light',
    stripMetadata: false,
    outputFormat: 'jpeg',
    destinationMode: 'subfolder',
    subfolderName: 'resized',
    suffix: '-resized',
  });
  console.log('Result 4:', res4);

  const meta4 = await getImageMetadata(res4.outputPath);
  console.log(`Output 4 metadata: ${meta4.width}x${meta4.height} px, ${(meta4.size / 1024).toFixed(1)} KB, format: ${meta4.format}`);

  if (meta4.width !== 3000 || meta4.height !== 2000) {
    throw new Error(`Expected original dimensions 3000x2000, got ${meta4.width}x${meta4.height}`);
  }
  if (meta4.format !== 'jpeg') {
    throw new Error(`Expected format jpeg, got ${meta4.format}`);
  }
  if (meta4.size >= initialStat.size) {
    throw new Error(`Expected compression to shrink the file, got ${meta4.size} B vs source ${initialStat.size} B`);
  }
  console.log(`✓ Original dimensions kept: 3000x2000 px, compressed to ${(meta4.size / 1024).toFixed(1)} KB!`);

  // Test 5: pure conversion keeps growth (WEBP -> JPG may get bigger)
  console.log('\n[Test 5] Convert a compressed WEBP to JPG even if it grows...');
  const grownSource = path.join(testDir, 'photo-grown.webp');
  await sharp(noiseBuffer(800, 600), { raw: { width: 800, height: 600, channels: 3 } })
    .webp({ quality: 20, effort: 4 })
    .toFile(grownSource);
  const grownStat = await fs.stat(grownSource);
  const convertBase = {
    mode: 'convert',
    targetWidth: 640, // must be ignored in convert mode
    withoutEnlargement: true,
    compressionLevel: 'aggressive', // must be ignored in convert mode
    stripMetadata: true,
    destinationMode: 'suffix',
    suffix: '-converted',
    subfolderName: 'resized',
  };
  const res5 = await processSingleImage(
    { id: 'test-5', path: grownSource, name: 'photo-grown.webp', size: grownStat.size },
    { ...convertBase, outputFormat: 'jpeg' }
  );
  console.log('Result 5:', res5);

  if (!res5.success || res5.skipped || !res5.outputPath) {
    throw new Error(`Expected a saved conversion, got ${JSON.stringify(res5)}`);
  }
  const exists5 = await fs.stat(res5.outputPath).then(() => true).catch(() => false);
  if (!exists5) throw new Error('Converted file is missing from disk');
  const meta5 = await getImageMetadata(res5.outputPath);
  if (meta5.width !== 800 || meta5.height !== 600) {
    throw new Error(`Convert must not resize: expected 800x600, got ${meta5.width}x${meta5.height}`);
  }
  if (meta5.size <= grownStat.size) {
    throw new Error(`Expected the JPG to be larger than the WEBP, got ${meta5.size} B vs ${grownStat.size} B`);
  }
  console.log(`✓ Kept 800x600 and grew ${(grownStat.size / 1024).toFixed(1)} KB -> ${(meta5.size / 1024).toFixed(1)} KB (no skip)`);

  // Test 6: transparency flattened onto white for JPG
  console.log('\n[Test 6] Convert transparent PNG to JPG (flatten onto white)...');
  const alphaSource = path.join(testDir, 'alpha-sticker.png');
  await sharp({
    create: { width: 120, height: 80, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toFile(alphaSource);
  const alphaStat = await fs.stat(alphaSource);
  const alphaItem = { id: 'test-6', path: alphaSource, name: 'alpha-sticker.png', size: alphaStat.size };
  const res6 = await processSingleImage(alphaItem, {
    ...convertBase,
    suffix: '-converted',
    outputFormat: 'jpeg',
  });
  console.log('Result 6:', res6);
  if (!res6.success) throw new Error(`Alpha to JPG failed: ${JSON.stringify(res6)}`);
  const pixel6 = await readPixel(res6.outputPath);
  if (pixel6.channels !== 3) {
    throw new Error(`JPG must have 3 channels, got ${pixel6.channels}`);
  }
  if (pixel6.r < 245 || pixel6.g < 245 || pixel6.b < 245) {
    throw new Error(`Expected transparency flattened onto white, got rgb(${pixel6.r}, ${pixel6.g}, ${pixel6.b})`);
  }
  console.log(`✓ Transparent pixel became rgb(${pixel6.r}, ${pixel6.g}, ${pixel6.b}) instead of black`);

  // Test 7: alpha preserved in WebP and AVIF
  console.log('\n[Test 7] Convert transparent PNG to WebP and AVIF (alpha kept)...');
  for (const [format, suffix] of [['webp', '-alpha-webp'], ['avif', '-alpha-avif']]) {
    const run = await processSingleImage(alphaItem, {
      ...convertBase,
      suffix,
      outputFormat: format,
    });
    console.log(`Result 7 (${format}):`, run);
    if (!run.success) throw new Error(`${format} conversion failed: ${JSON.stringify(run)}`);
    const meta = await sharp(run.outputPath).metadata();
    if (!meta.hasAlpha) throw new Error(`${format} output lost its alpha channel`);
    const pixel = await readPixel(run.outputPath);
    if (pixel.alpha !== 0) {
      throw new Error(`${format} expected alpha 0 on the transparent corner, got ${pixel.alpha}`);
    }
    console.log(`✓ ${format.toUpperCase()} kept alpha (${pixel.alpha}) and format ${meta.format}`);
  }

  // Test 8: JPG -> PNG keeps dimensions even with a target width set
  console.log('\n[Test 8] Convert JPG to PNG without resizing...');
  const jpgSource = path.join(testDir, 'photo-flat.jpg');
  await sharp(noiseBuffer(1200, 800), { raw: { width: 1200, height: 800, channels: 3 } })
    .jpeg({ quality: 90 })
    .toFile(jpgSource);
  const jpgStat = await fs.stat(jpgSource);
  const res8 = await processSingleImage(
    { id: 'test-8', path: jpgSource, name: 'photo-flat.jpg', size: jpgStat.size },
    {
      ...convertBase,
      targetWidth: 100, // ignored in convert mode
      outputFormat: 'png',
    }
  );
  console.log('Result 8:', res8);
  if (!res8.success) throw new Error(`JPG to PNG failed: ${JSON.stringify(res8)}`);
  const meta8 = await getImageMetadata(res8.outputPath);
  if (meta8.format !== 'png') throw new Error(`Expected png, got ${meta8.format}`);
  if (meta8.width !== 1200 || meta8.height !== 800) {
    throw new Error(`Expected 1200x800, got ${meta8.width}x${meta8.height}`);
  }
  console.log(`✓ PNG container with 1200x800 preserved (${(meta8.size / 1024).toFixed(1)} KB)`);

  // Test 9: AVIF as an output format
  console.log('\n[Test 9] Convert JPG to AVIF...');
  const res9 = await processSingleImage(
    { id: 'test-9', path: jpgSource, name: 'photo-flat.jpg', size: jpgStat.size },
    {
      ...convertBase,
      outputFormat: 'avif',
    }
  );
  console.log('Result 9:', res9);
  if (!res9.success) throw new Error(`JPG to AVIF failed: ${JSON.stringify(res9)}`);
  if (!res9.outputPath.endsWith('.avif')) throw new Error(`Expected .avif path, got ${res9.outputPath}`);
  const meta9 = await getImageMetadata(res9.outputPath);
  if (!['avif', 'heif'].includes(meta9.format)) {
    throw new Error(`Expected an AVIF-decodable file, sharp reported ${meta9.format}`);
  }
  if (meta9.width !== 1200 || meta9.height !== 800) {
    throw new Error(`Expected 1200x800, got ${meta9.width}x${meta9.height}`);
  }
  console.log(`✓ Wrote a decodable AVIF (${(meta9.size / 1024).toFixed(1)} KB)`);

  // Test 10: "original" is not a conversion target
  console.log('\n[Test 10] Refuse "original" format in convert mode...');
  const res10 = await processSingleImage(alphaItem, {
    ...convertBase,
    outputFormat: 'original',
  });
  console.log('Result 10:', res10);
  if (res10.success || res10.skipped || !res10.error) {
    throw new Error(`Expected a clear failure, got ${JSON.stringify(res10)}`);
  }
  console.log(`✓ Actionable error: "${res10.error}"`);

  // Test 11: metadata kept or stripped in convert mode
  console.log('\n[Test 11] Convert with and without metadata...');
  const exifSource = path.join(testDir, 'exif-photo.jpg');
  await sharp({ create: { width: 96, height: 96, channels: 3, background: '#336699' } })
    .withMetadata({ exif: { IFD0: { Copyright: 'leve-test' } } })
    .jpeg()
    .toFile(exifSource);
  const exifStat = await fs.stat(exifSource);
  const exifItem = { id: 'test-11', path: exifSource, name: 'exif-photo.jpg', size: exifStat.size };
  const res11Kept = await processSingleImage(exifItem, {
    ...convertBase,
    stripMetadata: false,
    suffix: '-meta-kept',
    outputFormat: 'png',
  });
  const res11Stripped = await processSingleImage(exifItem, {
    ...convertBase,
    stripMetadata: true,
    suffix: '-meta-stripped',
    outputFormat: 'png',
  });
  const keptMeta = await sharp(res11Kept.outputPath).metadata();
  const strippedMeta = await sharp(res11Stripped.outputPath).metadata();
  console.log(`EXIF kept: ${Boolean(keptMeta.exif)} · stripped: ${Boolean(strippedMeta.exif)}`);
  if (!keptMeta.exif) throw new Error('Expected EXIF to be preserved when stripMetadata is false');
  if (strippedMeta.exif) throw new Error('Expected EXIF to be removed when stripMetadata is true');
  console.log('✓ Metadata follows the existing checkbox in convert mode');

  // Test 12: suffix naming next to the source
  console.log('\n[Test 12] Convert writes photo-converted.jpg next to photo.webp...');
  const res12 = await processSingleImage(
    { id: 'test-12', path: grownSource, name: 'photo-grown.webp', size: grownStat.size },
    { ...convertBase, suffix: '-converted', outputFormat: 'jpeg' }
  );
  console.log('Result 12:', res12);
  const expected12 = path.join(testDir, 'photo-grown-converted.jpg');
  if (res12.outputPath !== expected12) {
    throw new Error(`Expected ${expected12}, got ${res12.outputPath}`);
  }
  console.log(`✓ Suffix naming: ${path.basename(res12.outputPath)}`);

  // Test 13: subfolder and custom folder destinations
  console.log('\n[Test 13] Convert into a subfolder and a custom folder...');
  const res13a = await processSingleImage(
    { id: 'test-13a', path: jpgSource, name: 'photo-flat.jpg', size: jpgStat.size },
    {
      ...convertBase,
      destinationMode: 'subfolder',
      subfolderName: 'converted',
      outputFormat: 'webp',
    }
  );
  const customDir = path.join(testDir, 'exports-custom');
  const res13b = await processSingleImage(
    { id: 'test-13b', path: jpgSource, name: 'photo-flat.jpg', size: jpgStat.size },
    {
      ...convertBase,
      destinationMode: 'custom_folder',
      customFolderPath: customDir,
      outputFormat: 'webp',
    }
  );
  console.log('Result 13a:', res13a.outputPath);
  console.log('Result 13b:', res13b.outputPath);
  if (res13a.outputPath !== path.join(testDir, 'converted', 'photo-flat.webp')) {
    throw new Error(`Subfolder output wrong: ${res13a.outputPath}`);
  }
  if (res13b.outputPath !== path.join(customDir, 'photo-flat.webp')) {
    throw new Error(`Custom folder output wrong: ${res13b.outputPath}`);
  }
  for (const output of [res13a.outputPath, res13b.outputPath]) {
    const exists = await fs.stat(output).then(() => true).catch(() => false);
    if (!exists) throw new Error(`Missing output: ${output}`);
  }
  console.log('✓ Subfolder and custom folder both received the converted copy');

  // Cleanup test artifacts
  await fs.rm(testDir, { recursive: true, force: true });
  console.log('\n✓ All image processing tests passed successfully!');
}

runTest().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
