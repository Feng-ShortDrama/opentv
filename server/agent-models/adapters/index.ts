import type { AgentAdapter } from '../types.ts';
import { hermesAdapter } from './hermes.ts';
import { opencodeAdapter } from './opencode.ts';

export const ADAPTERS: AgentAdapter[] = [
  opencodeAdapter,
  hermesAdapter,
];
