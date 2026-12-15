import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOpenDesignImagePayload,
  buildOpenDesignVideoPayload,
  normalizeOpenDesignRow,
} from '../server/providers/opendesign.ts';

const SEEDANCE_FLASH_ROW = {
  model: 'doubao-seedance-2-5-flash-261115',
  kind: 'video',
  display_name: 'Seedance 2.5 Flash',
  description: 'Fast 480p/720p text-to-video and image-to-video',
  recommended_capabilities: ['text_to_video', 'image_to_video', 'fast'],
  capabilities: {
    max_input_images: 1,
    durations: { values: [5, 4, 6, 7, 8, 9, 10], default: 5 },
    resolutions: { values: ['720p', '480p'], default: '720p' },
    ratios: { values: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'], default: '16:9' },
  },
};

const WAN_27_ROW = {
  model: 'wan-2.7',
  kind: 'video',
  display_name: 'Wan 2.7',
  capabilities: {
    max_input_images: 1,
    durations: { values: [5, 4, 6, 8, 10], default: 5 },
    resolutions: { values: ['720p', '1080p'], default: '720p' },
    ratios: { values: ['16:9', '9:16', '1:1', '4:3', '3:4', 'adaptive'], default: '16:9' },
  },
};

const MAGI_2_ROW = {
  model: 'magi-2',
  kind: 'video',
  display_name: 'MAGI-2',
  capabilities: {
    max_input_images: 10,
    durations: { values: [5, 10], default: 5 },
    resolutions: { values: ['1080p'], default: '1080p' },
    ratios: { values: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], default: '16:9' },
  },
};

const NANO_BANANA_3_ROW = {
  model: 'nano-banana-3',
  kind: 'image',
  display_name: 'Nano Banana 3',
  capabilities: {
    edits: true,
    max_input_images: 14,
    sizes: { values: ['1K', '2K', '4K'], default: '1K' },
    profiles: {
      generations: {
        profiles: [
          { aspect_ratio: '16:9', resolution: '1K' },
          { aspect_ratio: '16:9', resolution: '2K' },
          { aspect_ratio: '9:16', resolution: '1K' },
        ],
        default: { aspect_ratio: '16:9', resolution: '1K' },
      },
    },
  },
};

const SEEDREAM_FLASH_ROW = {
  model: 'seedream-5.0-flash',
  kind: 'image',
  display_name: 'Seedream 5.0 Flash',
  capabilities: {
    edits: true,
    max_input_images: 10,
    sizes: { values: ['1K', '1.5K', '2K'], default: '1K' },
  },
};

describe('OpenDesign AMR media model contracts & wire parameter mapping', () => {
  it('populates supportedModes, defaultParams, paramSpecs, and capabilities for Seedance 2.5 Flash', () => {
    const desc = normalizeOpenDesignRow(SEEDANCE_FLASH_ROW);
    assert.ok(desc);
    assert.equal(desc.id, 'opendesign:doubao-seedance-2-5-flash-261115');
    assert.deepEqual(desc.supportedModes, ['text-to-video', 'image-to-video']);
    assert.equal(desc.supportsReferenceImages, true);
    assert.equal(desc.supportsFirstLastFrame, false);
    assert.equal(desc.supportsAudioOutput, true);
    assert.equal(desc.defaultParams?.aspectRatio, '16:9');
    assert.equal(desc.defaultParams?.resolution, '720p');
    assert.equal(desc.defaultParams?.durationSec, 5);

    const ratioSpec = desc.paramSpecs?.find((s) => s.key === 'aspectRatio');
    assert.ok(ratioSpec, 'Expected aspectRatio paramSpec');
    assert.ok(ratioSpec.options?.includes('16:9'));
    assert.ok(ratioSpec.options?.includes('auto'));
    assert.ok(ratioSpec.description?.includes('adaptive'));

    const resSpec = desc.paramSpecs?.find((s) => s.key === 'resolution');
    assert.deepEqual(resSpec?.options, ['720p', '480p']);

    const durSpec = desc.paramSpecs?.find((s) => s.key === 'durationSec');
    assert.equal(durSpec?.type, 'number');
    assert.equal(durSpec?.min, 4);
    assert.equal(durSpec?.max, 10);

    const audioSpec = desc.paramSpecs?.find((s) => s.key === 'generateAudio');
    assert.equal(audioSpec?.type, 'boolean');
  });

  it('sends AMR `ratio` (never `aspect_ratio`) for text-to-video requests', () => {
    const desc = normalizeOpenDesignRow(SEEDANCE_FLASH_ROW)!;
    const payload = buildOpenDesignVideoPayload(
      {
        modelId: 'doubao-seedance-2-5-flash-261115',
        prompt: 'Wide 16:9 tracking shot over neon harbor',
        aspectRatio: '16:9',
        resolution: '720p',
        duration: 5,
        generateAudio: true,
      },
      desc,
    );

    assert.equal(payload.ratio, '16:9');
    assert.equal('aspect_ratio' in payload, false, 'Must not send unsupported aspect_ratio key');
    assert.equal(payload.resolution, '720p');
    assert.equal(payload.duration, 5);
    assert.equal(payload.generate_audio, true);
  });

  it('uses ratio="adaptive" when first_frame is attached on first-frame-ratio video models', () => {
    const seedance = normalizeOpenDesignRow(SEEDANCE_FLASH_ROW)!;
    const payload = buildOpenDesignVideoPayload(
      {
        modelId: 'doubao-seedance-2-5-flash-261115',
        prompt: 'Slow dolly push-in',
        images: [{ asset_id: 'asset-123', role: 'first_frame' }],
        aspectRatio: '16:9',
        resolution: '720p',
        duration: 5,
      },
      seedance,
    );
    assert.equal(payload.ratio, 'adaptive');
    assert.equal('aspect_ratio' in payload, false);

    // Reference-only images (not first_frame/last_frame) keep the requested fixed ratio.
    const refPayload = buildOpenDesignVideoPayload(
      {
        modelId: 'doubao-seedance-2-5-flash-261115',
        prompt: 'Character walking across bridge',
        images: [{ asset_id: 'asset-ref', role: 'reference' }],
        aspectRatio: '16:9',
      },
      seedance,
    );
    assert.equal(refPayload.ratio, '16:9');
  });

  it('respects per-model generate_audio constraints for wan-2.7 and magi-2', () => {
    const wan = normalizeOpenDesignRow(WAN_27_ROW)!;
    const wanPayload = buildOpenDesignVideoPayload(
      {
        modelId: 'wan-2.7',
        prompt: 'Ocean waves at dawn',
        aspectRatio: '16:9',
        resolution: '1080p',
        duration: 5,
        generateAudio: false,
      },
      wan,
    );
    assert.equal(wanPayload.ratio, '16:9');
    assert.equal('generate_audio' in wanPayload, false, 'wan-2.7 does not accept generate_audio');

    const magi = normalizeOpenDesignRow(MAGI_2_ROW)!;
    const magiFalsePayload = buildOpenDesignVideoPayload(
      {
        modelId: 'magi-2',
        prompt: 'Sword duel in rain',
        aspectRatio: '16:9',
        resolution: '720p',
        duration: 5,
        generateAudio: false,
      },
      magi,
    );
    assert.equal(magiFalsePayload.ratio, '16:9');
    assert.equal(magiFalsePayload.resolution, '1080p');
    assert.equal('generate_audio' in magiFalsePayload, false, 'magi-2 rejects generate_audio=false');

    const magiTruePayload = buildOpenDesignVideoPayload(
      {
        modelId: 'magi-2',
        prompt: 'Sword duel in rain',
        aspectRatio: '16:9',
        generateAudio: true,
      },
      magi,
    );
    assert.equal(magiTruePayload.generate_audio, true);
  });

  it('maps image output profiles and size fallback with uppercase resolution normalization', () => {
    const nb3 = normalizeOpenDesignRow(NANO_BANANA_3_ROW)!;
    assert.deepEqual(nb3.supportedModes, ['text-to-image', 'image-to-image']);
    const nbPayload = buildOpenDesignImagePayload(
      {
        modelId: 'nano-banana-3',
        prompt: 'Cinematic cyberpunk alley',
        aspectRatio: '16:9',
        resolution: '2k',
      },
      nb3,
    );
    assert.deepEqual(nbPayload.output, { aspect_ratio: '16:9', resolution: '2K' });

    const seedream = normalizeOpenDesignRow(SEEDREAM_FLASH_ROW)!;
    const sizeOnlyPayload = buildOpenDesignImagePayload(
      {
        modelId: 'seedream-5.0-flash',
        prompt: 'Minimalist studio portrait',
        resolution: '1.5k',
      },
      seedream,
    );
    assert.equal(sizeOnlyPayload.size, '1.5K');
    assert.equal('output' in sizeOnlyPayload, false);

    // Unsupported resolution on a sizes-only model clamps to defaultResolution instead of echoing invalid size.
    const clampedSizePayload = buildOpenDesignImagePayload(
      {
        modelId: 'seedream-5.0-flash',
        prompt: 'Minimalist studio portrait',
        resolution: '4K',
      },
      seedream,
    );
    assert.equal(clampedSizePayload.size, '1K');

    // Models publishing no image sizes omit `size` rather than forwarding an unvalidated value.
    const noSizesModel = normalizeOpenDesignRow({
      model: 'custom-image',
      kind: 'image',
      capabilities: {},
    })!;
    const noSizePayload = buildOpenDesignImagePayload(
      {
        modelId: 'custom-image',
        prompt: 'Studio product shot',
        resolution: '4K',
      },
      noSizesModel,
    );
    assert.equal('size' in noSizePayload, false);
  });
});
