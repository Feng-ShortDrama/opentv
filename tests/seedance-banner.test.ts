import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ModelDescriptor } from '../shared/types.ts';
import {
  buildSeedanceBannerNodeData,
  resolveSeedanceBannerModel,
  SEEDANCE_BANNER_MEDIA,
} from '../web/src/components/home/seedanceBannerHelper.ts';

function makeModel(overrides: Partial<ModelDescriptor>): ModelDescriptor {
  return {
    id: 'opendesign:test',
    name: 'test',
    displayName: 'Test Model',
    providerId: 'opendesign-account',
    providerKind: 'opendesign-account',
    modality: 'video',
    categories: ['video'],
    costTier: 'standard',
    supportedModes: ['text-to-video', 'image-to-video'],
    ...overrides,
  };
}

describe('seedanceBannerHelper', () => {
  it('exposes an HTTPS poster and mp4 video with no internal hosts', () => {
    assert.match(SEEDANCE_BANNER_MEDIA.posterUrl, /^https:\/\//);
    assert.match(SEEDANCE_BANNER_MEDIA.videoUrl, /^https:\/\/.*\.mp4$/);
    assert.doesNotMatch(
      SEEDANCE_BANNER_MEDIA.posterUrl + SEEDANCE_BANNER_MEDIA.videoUrl,
      /powerformer/i,
    );
  });

  it('prefers available Seedance 2.6 Flagship -> 2.6 Flash -> 2.5 and skips disabled models', () => {
    const sd25 = makeModel({ id: 'opendesign:doubao-seedance-2-5-260628', displayName: 'Seedance 2.5' });
    const sd25Flash = makeModel({ id: 'opendesign:doubao-seedance-2-5-flash-261115', displayName: 'Seedance 2.5 Flash' });
    const sd26Flash = makeModel({ id: 'opendesign:doubao-seedance-2-6-flash', displayName: 'Seedance 2.6 Flash' });
    const sd26 = makeModel({ id: 'opendesign:doubao-seedance-2-6', displayName: 'Seedance 2.6' });
    const sd26Unavailable = makeModel({
      id: 'opendesign:doubao-seedance-2-6-unavail',
      displayName: 'Seedance 2.6',
      available: false,
    });
    const happywan = makeModel({ id: 'opendesign:happywan', displayName: 'HappyWan' });
    const i2vOnly = makeModel({
      id: 'opendesign:doubao-seedance-2-6-i2v',
      displayName: 'Seedance 2.6 I2V',
      supportedModes: ['image-to-video'],
    });
    const imageModel = makeModel({
      id: 'opendesign:seedance-2-6-img',
      displayName: 'Seedance 2.6 Image',
      modality: 'image',
      supportedModes: ['text-to-image'],
    });

    assert.deepEqual(resolveSeedanceBannerModel([happywan, imageModel]), { model: undefined, tier: 'none' });
    assert.deepEqual(resolveSeedanceBannerModel([sd26Unavailable, happywan]), { model: undefined, tier: 'none' });
    assert.equal(resolveSeedanceBannerModel([happywan, sd25Flash, sd25]).model?.id, sd25.id);
    assert.equal(resolveSeedanceBannerModel([happywan, sd25Flash, sd25]).tier, 'fallback-seedance');
    assert.equal(resolveSeedanceBannerModel([sd26Unavailable, sd25]).model?.id, sd25.id);
    assert.equal(resolveSeedanceBannerModel([sd26Unavailable, sd25]).tier, 'fallback-seedance');
    assert.equal(resolveSeedanceBannerModel([sd25, sd26Flash, i2vOnly]).model?.id, sd26Flash.id);
    assert.equal(resolveSeedanceBannerModel([sd25, sd26Flash, i2vOnly]).tier, 'exact-2-6');
    assert.equal(resolveSeedanceBannerModel([sd25, sd26Flash, sd26]).model?.id, sd26.id);
    assert.equal(resolveSeedanceBannerModel([sd25, sd26Flash, sd26]).tier, 'exact-2-6');
  });

  it('builds text-to-video 16:9 node data with reconciled model or leaves default specs untouched', () => {
    const sd26 = makeModel({ id: 'opendesign:doubao-seedance-2-6', providerId: 'opendesign-account' });
    const matched = buildSeedanceBannerNodeData({
      label: 'Seedance 2.6 Video Node',
      prompt: 'A colossal sea serpent rises inside a storm wave vortex.',
      model: sd26,
    });
    assert.equal(matched.mode, 'text-to-video');
    assert.equal(matched.aspectRatio, '16:9');
    assert.equal(matched.model, sd26.id);
    assert.equal(matched.providerId, sd26.providerId);
    assert.equal(matched.prompt, 'A colossal sea serpent rises inside a storm wave vortex.');

    const generic = buildSeedanceBannerNodeData({
      label: 'Video Node',
      prompt: 'A colossal sea serpent rises inside a storm wave vortex.',
    });
    assert.equal(generic.mode, 'text-to-video');
    assert.equal(generic.aspectRatio, undefined);
    assert.equal(generic.resolution, undefined);
    assert.equal(generic.durationSec, undefined);
    assert.equal(generic.generateAudio, undefined);
  });
});
