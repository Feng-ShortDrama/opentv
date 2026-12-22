import { standaloneApiPrefix } from '../../shared/api-prefix.ts';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  buildSkillResourceUri, detectSkillCoverImage, isSafeSkillRelativePath, isSkillRasterImagePath,
  type SkillInstallTargetInfo, type SkillCatalogEntry, type SkillOrigin, type SkillRecord,
} from '../../shared/skill-catalog.ts';

export function skillRecord(
  targets: SkillInstallTargetInfo[],
  entry: SkillCatalogEntry,
  origin: SkillOrigin,
  disabledIds: Set<string>,
): SkillRecord {
  if (origin !== 'custom' && entry.author?.official === false) origin = 'community';
  const installedHosts = targets.filter(target =>
    existsSync(path.join(target.skillsDirectory, entry.id, 'SKILL.md'))).map(target => target.id);
  const coverPath =
    entry.coverImage &&
    isSafeSkillRelativePath(entry.coverImage) &&
    isSkillRasterImagePath(entry.coverImage) &&
    entry.files.some((f) => f.path === entry.coverImage)
      ? entry.coverImage
      : detectSkillCoverImage(entry.files);
  const coverFile = coverPath ? entry.files.find((f) => f.path === coverPath) : undefined;
  const coverUrl =
    coverPath && coverFile
      ? `${standaloneApiPrefix}/skills/${encodeURIComponent(entry.id)}/asset?path=${encodeURIComponent(coverPath)}&v=${coverFile.sha256.slice(0, 12)}`
      : undefined;

  return {
    ...entry,
    ...(coverPath ? { coverImage: coverPath } : {}),
    origin,
    enabled: !disabledIds.has(entry.id) && (origin !== 'community' || installedHosts.length > 0),
    installedHosts,
    resourceUri: buildSkillResourceUri(entry.resourceSlug),
    ...(coverUrl ? { coverUrl } : {}),
  };
}
