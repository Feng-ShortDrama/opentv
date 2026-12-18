import { useEffect, useState } from 'react';
import { Button } from 'open-design-ui/button';
import { remoteMcpPath, workspaceHeader } from '@shared/cloud-contracts';
import { cloudScope, isCloud } from '../api/cloud';
import { api, type CloudCredential } from '../api/client';
import { useI18n } from '../store/useI18n';
import { McpView } from '../components/home/McpView';
import { useAppStore } from '../store/useAppStore';

function RemoteMcp({ project }: { project: string }) {
  const t = useI18n();
  const [credentials, setCredentials] = useState<CloudCredential[]>([]);
  const [secret, setSecret] = useState('');
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const scope = cloudScope()!;
  useEffect(() => {
    let current = true;
    void api.listCredentials(project).then(data => {
      if (current) setCredentials(data.credentials);
    }).catch(() => { if (current) setFailed(true); }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [project]);

  async function change(id?: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setSecret('');
    try {
      if (id) await api.revokeCredential(project, id);
      else setSecret((await api.createCredential(project, write)).token);
      scope.controller.signal.throwIfAborted();
      setCredentials((await api.listCredentials(project)).credentials);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <p><code>{new URL(remoteMcpPath, window.location.origin).href}</code></p>
    <p><code>{workspaceHeader} = {scope.id}</code></p>
    <div className="otv-cloud-actions">
      <label><input type="checkbox" checked={write} onChange={e => setWrite(e.target.checked)} />{t.cloud.write}</label>
      <Button disabled={busy} onClick={() => void change()}>{t.cloud.token}</Button>
    </div>
    {failed && <p role="alert">{t.cloud.failed}</p>}
    {secret && <p>{t.cloud.secret} <code>{secret}</code> <Button onClick={() => setSecret('')}>{t.app.close}</Button></p>}
    {credentials.filter(item => !item.revokedAt).map(item =>
      <div className="otv-cloud-actions" key={item.credentialId}>
        <code>{item.credentialId}</code>
        <span>{item.canWrite ? t.cloud.write : t.cloud.read}</span>
        <time>{item.expiresAt}</time>
        <Button disabled={busy} onClick={() => void change(item.credentialId)}>{t.cloud.revoke}</Button>
      </div>)}
  </section>;
}

export function McpPage() {
  const projects = useAppStore(s => s.projects);
  const t = useI18n();
  const [selected, select] = useState('');
  const project = projects.find(p => p.id === selected) ?? projects[0];
  const refreshAgents = useAppStore((s) => s.refreshAgents);
  const refreshMcpConfig = useAppStore((s) => s.refreshMcpConfig);

  useEffect(() => {
    if (isCloud()) return;
    void refreshAgents();
    void refreshMcpConfig();
  }, [refreshAgents, refreshMcpConfig]);

  if (isCloud()) return <>
    <h1>{t.app.mcp}</h1>
    {project ? <>
      <select aria-label={t.app.projects} value={project.id} onChange={e => select(e.target.value)}>
        {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <RemoteMcp key={project.id} project={project.id} />
    </> : t.home.noProjects}
  </>;
  return <McpView />;
}

export default McpPage;
