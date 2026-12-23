import { dialogueText, editedLines } from '../../../../../shared/scene-dialogue.ts';
import type { ScriptShot } from '../../../../../shared/types.ts';

export function shotScene(shot: { scene?: string; visualPrompt: string }) {
  // Older shots may omit the field. An empty string is an explicitly cleared scene.
  return shot.scene ?? shot.visualPrompt;
}

export function shotDialogue(shot: ScriptShot) {
  return shot.lines?.length ? dialogueText(shot.lines) : shot.dialogue ?? '';
}

export function validShot(scene: string, dialogue: string, durationSec: number) {
  return Number.isFinite(durationSec) && durationSec > 0 && Boolean(scene.trim() || dialogue.trim());
}

export function editShot(shot: ScriptShot, fields: Pick<ScriptShot, 'title' | 'scene' | 'camera' | 'durationSec' | 'dialogue'>) {
  const { scene, durationSec, dialogue = '' } = fields;
  if (!validShot(scene, dialogue, durationSec)) return;
  const title = fields.title === shot.title ? shot.title : fields.title.trim() || shot.title;
  const timingChanged = dialogue !== shotDialogue(shot) || durationSec !== shot.durationSec;
  if (!timingChanged && title === shot.title && scene === shotScene(shot) &&
      (fields.camera ?? '') === (shot.camera ?? '')) return shot;
  const next = { ...shot, ...fields, title };
  // Keep a distinct image prompt and all downstream node bindings intact.
  if (!shot.visualPrompt || shot.visualPrompt === shot.scene) next.visualPrompt = scene;
  if (shot.lines && timingChanged) {
    next.lines = editedLines(dialogue, shot.lines, durationSec);
    next.dialogue = dialogueText(next.lines);
  }
  return next;
}

export function scriptShotPatch(shots: ScriptShot[], editor: { shot: ScriptShot; position?: number }, next: ScriptShot) {
  if (editor.position === undefined) return manualScript([...shots, next]);
  if (next === editor.shot || shots[editor.position]?.id !== editor.shot.id) return;
  return manualScript(shots.with(editor.position, next));
}

export function manualScript(shots: ScriptShot[]) {
  const outputText = shots.map(shot => [
    '#' + shot.index + ' ' + shot.title + ' (' + shot.durationSec + 's)',
    shot.camera, shotScene(shot), shotDialogue(shot),
  ].filter(Boolean).join(' · ')).join('\n');
  return { mode: 'manual', scriptShots: shots, outputText };
}
