/**
 * Deterministic Server-Side FFmpeg Assembler (Option A)
 * Produces uniform 24 fps masters with:
 * - Optional 12 fps "on twos" posterization inside a 24 fps container
 * - Optional high-contrast inverted B&W impact frames at hit timestamps
 * - Clean scale/pad to 1920x1080 (16:9), 1080x1920 (9:16), or 3840x2160 (4K)
 * - Sidechain ducking + loudnorm=I=-14:TP=-1.5:LRA=11 (YouTube standard)
 * - H.264/AAC (yuv420p, -movflags +faststart) or ProRes intermediate
 */
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AssembleMasterRequest } from '../src/schemas/animePipeline';
import { resolveSafeAssetPath } from './animeWorkerService';

export interface FfmpegCommandPlan {
  bin: string;
  args: string[];
  outputFilename: string;
  outputPath: string;
  targetWidth: number;
  targetHeight: number;
}

export function getTargetDimensions(
  aspectRatio: '16:9' | '9:16',
  resolution: '1080p' | '4k'
): { width: number; height: number } {
  if (resolution === '4k') {
    return aspectRatio === '9:16'
      ? { width: 2160, height: 3840 }
      : { width: 3840, height: 2160 };
  }
  return aspectRatio === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

/**
 * Pure, unit-testable builder for the FFmpeg CLI invocation.
 */
export function buildFfmpegAssembleCommand(
  req: AssembleMasterRequest,
  options: { assetDir: string; ffmpegPath?: string; outputFilename?: string }
): FfmpegCommandPlan {
  const { width: targetWidth, height: targetHeight } = getTargetDimensions(
    req.aspectRatio,
    req.resolution
  );
  const bin = options.ffmpegPath || 'ffmpeg';
  const slug = req.projectTitle
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'novacut_master';
  const ext = req.codec === 'prores' ? 'mov' : 'mp4';
  const outputFilename =
    options.outputFilename || `${slug}_${req.resolution}_${crypto.randomUUID().slice(0, 6)}.${ext}`;
  const outputPath = resolveSafeAssetPath(options.assetDir, outputFilename);

  const args: string[] = ['-y'];
  const filterParts: string[] = [];
  const concatInputs: string[] = [];
  let inputIdx = 0;

  // Video shot inputs
  for (let i = 0; i < req.shots.length; i++) {
    const shot = req.shots[i];
    const shotPath = resolveSafeAssetPath(options.assetDir, shot.assetFilename);
    args.push('-i', shotPath);

    const vIdx = inputIdx++;
    const chain: string[] = [];

    // Japanese sakuga "on twos": hold frames at 12 fps inside a 24 fps timeline
    if (shot.animationCadence === 'on_twos_12fps') {
      chain.push('fps=12', 'fps=24');
    } else if (shot.animationCadence === 'mixed_sakuga') {
      chain.push('fps=24');
    } else {
      chain.push('fps=24');
    }

    // Scale + pad cleanly without distortion
    chain.push(
      `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
      `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:color=black`,
      'setsar=1'
    );

    // Impact frames: 2 inverted high-contrast B&W frames at hit timestamp
    if (shot.impactFrames) {
      const hitSec = shot.impactTimestampSec ?? 0.5;
      const startFrame = Math.max(0, Math.round(hitSec * 24));
      const endFrame = startFrame + 1;
      chain.push(`negate=enable='between(n,${startFrame},${endFrame})'`);
      chain.push(`hue=s=0:enable='between(n,${startFrame},${endFrame})'`);
      chain.push(`eq=contrast=2.2:enable='between(n,${startFrame},${endFrame})'`);
    }

    if (shot.durationSec) {
      chain.push(`trim=duration=${shot.durationSec.toFixed(3)}`, 'setpts=PTS-STARTPTS');
    }

    filterParts.push(`[${vIdx}:v]${chain.join(',')}[v${i}]`);
    concatInputs.push(`[v${i}]`);
  }

  // Concat all video shots
  filterParts.push(`${concatInputs.join('')}concat=n=${req.shots.length}:v=1:a=0[vout]`);

  // Optional audio stems (voice, SFX, background score)
  const voiceIndices: number[] = [];
  const sfxIndices: number[] = [];
  let musicIndex: number | null = null;

  for (const shot of req.shots) {
    if (shot.voiceAssetFilename) {
      args.push('-i', resolveSafeAssetPath(options.assetDir, shot.voiceAssetFilename));
      voiceIndices.push(inputIdx++);
    }
    if (shot.sfxAssetFilename) {
      args.push('-i', resolveSafeAssetPath(options.assetDir, shot.sfxAssetFilename));
      sfxIndices.push(inputIdx++);
    }
  }
  if (req.musicAssetFilename) {
    args.push('-i', resolveSafeAssetPath(options.assetDir, req.musicAssetFilename));
    musicIndex = inputIdx++;
  }

  let hasAudioOutput = false;
  const mixInputs: string[] = [];

  if (voiceIndices.length > 0 && musicIndex !== null) {
    // Mix all dialogue stems, then sidechain-duck the music bed
    if (voiceIndices.length === 1) {
      filterParts.push(`[${voiceIndices[0]}:a]anull[vox]`);
    } else {
      const vLabels = voiceIndices.map((idx) => `[${idx}:a]`).join('');
      filterParts.push(`${vLabels}amix=inputs=${voiceIndices.length}:normalize=0[vox]`);
    }
    filterParts.push(
      `[${musicIndex}:a][vox]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=250[ducked_music]`
    );
    mixInputs.push('[vox]', '[ducked_music]');
    for (const sIdx of sfxIndices) mixInputs.push(`[${sIdx}:a]`);
    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
    );
    hasAudioOutput = true;
  } else if (voiceIndices.length > 0 || sfxIndices.length > 0 || musicIndex !== null) {
    const allAudio = [...voiceIndices, ...sfxIndices, ...(musicIndex !== null ? [musicIndex] : [])];
    const labels = allAudio.map((idx) => `[${idx}:a]`).join('');
    filterParts.push(
      `${labels}amix=inputs=${allAudio.length}:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
    );
    hasAudioOutput = true;
  }

  args.push('-filter_complex', filterParts.join(';'));
  args.push('-map', '[vout]');
  if (hasAudioOutput) {
    args.push('-map', '[aout]');
  }

  if (req.codec === 'prores') {
    args.push('-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le');
    if (hasAudioOutput) args.push('-c:a', 'pcm_s16le');
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    );
    if (hasAudioOutput) args.push('-c:a', 'aac', '-b:a', '192k');
  }

  args.push('-r', '24', outputPath);

  return { bin, args, outputFilename, outputPath, targetWidth, targetHeight };
}

/** Execute the assembled FFmpeg command and return metadata on completion. */
export async function executeFfmpegAssemble(
  plan: FfmpegCommandPlan
): Promise<{ outputFilename: string; outputPath: string; sizeBytes: number }> {
  fs.mkdirSync(path.dirname(plan.outputPath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(plan.bin, plan.args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn FFmpeg (${plan.bin}): ${err.message}`));
    });
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-500)}`));
      }
    });
  });

  const stat = fs.statSync(plan.outputPath);
  return {
    outputFilename: plan.outputFilename,
    outputPath: plan.outputPath,
    sizeBytes: stat.size,
  };
}

/** Map aspect ratio + resolution to the matching YouTube QA delivery profile. */
export function resolveYoutubeProfile(
  aspectRatio: '16:9' | '9:16',
  resolution: '1080p' | '4k'
): string {
  if (aspectRatio === '9:16') {
    return 'youtube_shorts_1080p';
  }
  if (resolution === '4k') {
    return 'youtube_4k';
  }
  return 'youtube_1080p';
}

export interface RunVideoQaOptions {
  expectedNarrationSec: number;
  sceneCount: number;
  youtubeProfile: string;
  contactSheetPath?: string;
  pythonBin?: string;
}

/**
 * Invoke backend/services/video_qa.py CLI and return the parsed JSON report.
 * Non-zero exit code 1 with valid JSON stdout is treated as a valid FAIL QA report.
 */
export async function runVideoQa(
  videoPath: string,
  opts: RunVideoQaOptions
): Promise<Record<string, unknown>> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const scriptPath = path.resolve(currentDir, '..', 'backend', 'services', 'video_qa.py');
  const pythonBin =
    opts.pythonBin || process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

  const args: string[] = [
    scriptPath,
    '--video',
    videoPath,
    '--narration-sec',
    String(opts.expectedNarrationSec),
    '--scenes',
    String(opts.sceneCount),
    '--youtube-profile',
    opts.youtubeProfile,
  ];
  if (opts.contactSheetPath) {
    args.push('--contact-sheet', opts.contactSheetPath);
  }

  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const proc = spawn(pythonBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn video QA (${pythonBin}): ${err.message}`));
    });
    proc.on('close', (code) => {
      const trimmed = stdout.trim();
      if (trimmed) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            resolve(parsed as Record<string, unknown>);
            return;
          }
        } catch {
          // Fall through to error handling below when stdout is not valid JSON.
        }
      }
      if (code === 0) {
        reject(new Error(`video_qa.py exited 0 but returned invalid JSON: ${trimmed.slice(0, 500)}`));
      } else {
        reject(
          new Error(
            `video_qa.py exited with code ${code}: ${stderr.slice(-500) || trimmed.slice(0, 500)}`
          )
        );
      }
    });
  });
}
