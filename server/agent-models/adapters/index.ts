import type { AgentAdapter } from '../types.ts';
import { codexAdapter } from './codex.ts';
import { claudeAdapter } from './claude.ts';
import { antigravityAdapter } from './antigravity.ts';

export const ADAPTERS: AgentAdapter[] = [codexAdapter, claudeAdapter, antigravityAdapter];
