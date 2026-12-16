// The feed belongs to the build, even when a candidate switches API environments.
export function updateConfig(apiEnv, version) {
  if (!['prod', 'test'].includes(apiEnv)) throw new Error('Expected OPENTV_API_ENV=prod or test');
  const channel = apiEnv === 'test' || /^\d+\.\d+\.\d+-/.test(version) ? 'test' : 'stable';
  return {
    publish: {
      provider: 'generic',
      url: `https://releases.open-design.ai/opentv/desktop/${channel}/`,
      // Prereleases must also generate and read latest[-mac].yml.
      channel: 'latest',
      // Request each changed byte range separately on R2.
      useMultipleRangeRequest: false,
    },
  };
}
