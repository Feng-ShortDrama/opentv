import type { ProjectMetadata } from './types.ts';

export interface ProjectListIssue {
  code: 'corrupt_metadata' | 'invalid_schema' | 'permission_denied' | 'linked_registry_corrupt'
    | 'linked_missing' | 'read_error';
  entry?: string;
}

export interface ProjectListResponse {
  projects: ProjectMetadata[];
  warnings?: string[];
  issues?: ProjectListIssue[];
}

export function normalizeProjectList(data: ProjectListResponse | ProjectMetadata[]) {
  const { projects, issues, warnings } = Array.isArray(data) ? { projects: data } : data;
  if (!Array.isArray(projects)) throw new Error('Invalid project list');
  return {
    projects,
    issues: issues?.length ? issues : warnings?.map((): ProjectListIssue => ({ code: 'read_error' })) ?? [],
  };
}
