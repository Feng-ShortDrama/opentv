import { connectedSources } from '@shared/stitch-sources';
import RiCrosshair2Line from 'open-design-ui/icons/crosshair-2-line';
import { Button } from 'open-design-ui/button';
import type { CanvasNode } from '@shared/types';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { displayNodeLabel } from '../../utils/nodeVisuals';

export function StitchNotice({ nodes, hint, onLocate }: {
  nodes: CanvasNode[];
  hint?: string;
  onLocate?: (id: string) => void;
}) {
  const copy = useI18n().exportTask;
  const focusNode = useAppStore(s => s.requestFocusNode);
  return (
    <div className="otv-muted" role="status" style={{
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--od-space-6)',
      maxHeight: 112, overflow: 'auto', overflowWrap: 'anywhere',
    }}>
      {hint && <div style={{ width: '100%' }}>{hint}</div>}
      {nodes.length > 0 && <span>{copy.unfinished}</span>}
      {nodes.map(node => (
        <Button key={node.id} type="button" size="xs" variant="secondary" title={copy.locate}
          style={{ maxWidth: '100%' }} icon={<RiCrosshair2Line size={12} aria-hidden="true" />}
          data-testid={`stitch-locate-${node.id}`} onClick={event => {
            event.stopPropagation();
            (onLocate ?? focusNode)(node.id);
          }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayNodeLabel(node.data) || node.id}</span>
        </Button>
      ))}
    </div>
  );
}

export function TimelineStitchNotice({ editorId, onClose }: { editorId: string; onClose: () => void }) {
  const canvas = useAppStore(s => s.getActiveCanvas());
  const { missingNodes } = connectedSources(canvas, editorId);
  if (!missingNodes.length) return null;
  return <StitchNotice nodes={missingNodes} onLocate={id => {
    useAppStore.getState().requestFocusNode(id);
    onClose();
  }} />;
}
