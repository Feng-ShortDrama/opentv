import { Button } from 'open-design-ui/button';
import { useNavigate } from 'react-router';
import { cloudEnabled } from '@/api/cloud';
import { useOpenConversation } from '@/layouts/CloudStudio';
import { useI18n } from '@/store/useI18n';
import { useProjectActions } from '../chrome/ProjectActions';

export function CloudHomeModes() {
  const openConversation = useOpenConversation();
  const { busy, handleQuickNew } = useProjectActions();
  const navigate = useNavigate();
  const t = useI18n();
  return <section className="otv-cloud-actions" aria-label={t.cloud.studio}>
    <Button onClick={openConversation}>{t.cloud.idea}</Button>
    {cloudEnabled('AdaptStudio') && <Button onClick={() => void navigate('/remake')}>{t.app.adaptDrama}</Button>}
    {cloudEnabled('InteractiveStudio') && <Button onClick={() => void navigate('/interactive')}>{t.app.interactiveFilm}</Button>}
    <Button disabled={busy} onClick={() => void handleQuickNew()}>{t.cloud.blank}</Button>
    <Button variant="ghost" onClick={() => void navigate('/featured')}>{t.cloud.templates}</Button>
    <Button variant="ghost" onClick={() => void navigate('/projects')}>{t.app.projects}</Button>
  </section>;
}
