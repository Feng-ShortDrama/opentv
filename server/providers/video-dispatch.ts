import type { ModelDescriptor, ProviderConfig } from '../../shared/types.ts';
import { isBailianBaseUrl } from '../../shared/bailian.ts';
import { generateBailianVideo } from './bailian.ts';
import { generateCompatibleVideo } from './compatible-video.ts';
import type { VideoGenerationRequest } from './store.ts';
import type { VideoSubmissions } from './video-submission.ts';

/** Route an OpenAI-compatible video request to Bailian's native API or the generic senders. */
export function generateOpenAICompatibleVideo(
  req: VideoGenerationRequest,
  provider: ProviderConfig,
  modelId: string,
  model: ModelDescriptor,
  tasks: VideoSubmissions,
) {
  const baseUrl = provider.baseUrl ?? '';
  return isBailianBaseUrl(baseUrl)
    ? generateBailianVideo({ ...req, baseUrl, apiKey: provider.apiKey ?? '', model: modelId }, {}, tasks)
    : generateCompatibleVideo({ ...req, providerId: provider.id, baseUrl, apiKey: provider.apiKey, model: modelId, descriptor: model }, tasks);
}
