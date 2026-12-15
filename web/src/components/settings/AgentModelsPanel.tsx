import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Undo2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import type {
  AgentId,
  AgentModelsStatus,
  AgentStatus,
  PreviewResult,
  RestoreResult,
} from '../../../../server/agent-models/types';
import { api, ApiError, type AgentModel } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

function canRestore(agent: AgentStatus) {
  return agent.state === 'switched' || agent.state === 'drifted';
}

function describeState(agent: AgentStatus, zh: boolean) {
  switch (agent.state) {
    case 'not-installed': return zh ? '未安装' : 'Not installed';
    case 'unsupported': return zh ? '不支持' : 'Unsupported';
    case 'original': return zh ? '原配置' : 'Original configuration';
    case 'drifted': return zh ? '配置被外部改动' : 'Configuration changed externally';
    case 'switched': return [zh ? '已切到 GO' : 'Using GO', agent.model].filter(Boolean).join(' · ');
  }
}

function errorCode(error: unknown) {
  if (error instanceof ApiError) {
    return (error.body as { error?: { code?: string } } | undefined)?.error?.code;
  }
}

function describeError(code: string | undefined, zh: boolean) {
  switch (code) {
    case 'not_signed_in': return zh ? '请先登录 OpenDesign GO。' : 'Sign in to OpenDesign GO first.';
    case 'key_missing': return zh ? '请重新授权 OpenDesign GO。' : 'Reauthorize OpenDesign GO to continue.';
    case 'unsupported': return zh ? '此 Agent 暂不支持切换。' : 'This Agent does not support switching.';
    case 'conflict': return zh ? '配置已变动，请刷新后重试。' : 'Configuration changed. Refresh and try again.';
    case 'preview_expired': return zh ? '预览已过期，请重新预览。' : 'Preview expired. Preview the changes again.';
    case 'write_failed': return zh ? '无法写入配置，请检查文件权限。' : 'Could not save changes. Check file permissions.';
    default: return zh ? '操作失败，请刷新状态后重试。' : 'Operation failed. Refresh the status and try again.';
  }
}

export function AgentModelsPanel() {
  const zh = useAppStore((s) => s.locale === 'zh-CN');
  const setSection = useAppStore((s) => s.setSettingsSection);
  const [status, setStatus] = useState<AgentModelsStatus>();
  const [selected, setSelected] = useState<AgentStatus>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflicts, setConflicts] = useState<RestoreResult['conflicts']>([]);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError('');
    setNotice('');
    api.getAgentModelsStatus().then((result) => {
      if (!Array.isArray(result?.agents)) throw new Error('Invalid Agent status');
      if (!cancelled) setStatus(result);
    }).catch(() => {
      if (!cancelled) {
        setStatus(undefined);
        setError(zh ? '无法读取本机 Agent 状态，请刷新重试。' : 'Could not load Agent status. Refresh to retry.');
      }
    }).finally(() => {
      if (!cancelled) setBusy(false);
    });
    return () => { cancelled = true; };
  }, [refresh, zh]);

  function updateAgents(updates: AgentStatus[]) {
    // A single-agent restore can return only the affected row.
    setStatus((prev) => prev && ({
      ...prev,
      agents: prev.agents.map((row) => updates.find((item) => item.id === row.id) ?? row),
    }));
  }

  async function restore(id: AgentId | 'all') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.restoreAgentModels(id);
      updateAgents(result.agents);
      setConflicts(result.conflicts);
      if (!result.conflicts.length) {
        setNotice(zh ? '已恢复原配置。' : 'Original configuration restored.');
      }
    } catch (err) {
      setError(describeError(errorCode(err), zh));
    } finally {
      setBusy(false);
    }
  }

  const authError = !status?.signedIn ? 'not_signed_in' : !status.keyReady ? 'key_missing' : undefined;
  const refreshLabel = zh ? '刷新状态' : 'Refresh status';
  return (
    <>
      <div className="otv-sc-page-header">
        <h1 className="otv-sc-page-title">OpenDesign GO</h1>
        <p className="otv-sc-page-desc">
          {zh ? '为本机 Agent 切换默认模型。终端中也会生效，可随时恢复原配置。'
            : 'Change default models on this computer, including in the terminal. Restore your original settings anytime.'}
        </p>
      </div>
      {status && authError && (
        <div className="otv-sc-section-bar otv-go-notice">
          {describeError(authError, zh)}
          <Button variant="secondary" onClick={() => setSection('account')}>
            {zh ? '前往账号设置' : 'Account settings'}
          </Button>
        </div>
      )}
      {error && <div role="alert" className="otv-go-notice">{error}</div>}
      {notice && <div role="status" className="otv-go-notice otv-go-success">{notice}</div>}
      {conflicts.length > 0 && (
        <div role="alert" className="otv-go-notice">
          {conflicts.map(({ agent, file, field }) => (
            <div key={JSON.stringify([agent, file, field])}>
              <strong>{status?.agents.find((a) => a.id === agent)?.displayName ?? agent}</strong>
              {' · '}<code>{file} · {field}</code>
              <div>{zh ? '这个字段之后被改过，未自动恢复。' : 'This field was changed later and was not restored automatically.'}</div>
            </div>
          ))}
        </div>
      )}
      <section className="otv-sc-card otv-go">
        <div className="otv-sc-card-head">
          <div className="otv-sc-row-actions">
            <h2 className="otv-sc-card-title">{zh ? '本机 Agent' : 'Local Agents'}</h2>
            <IconButton variant="ghost" size="sm" title={refreshLabel} aria-label={refreshLabel}
              icon={<RefreshCw size={13} />} disabled={busy} onClick={() => setRefresh((n) => n + 1)} />
          </div>
          <Button variant="secondary" icon={<Undo2 size={13} />}
            disabled={busy || !status?.agents.some(canRestore)} onClick={() => void restore('all')}>
            {zh ? '全部恢复' : 'Restore all'}
          </Button>
        </div>
        {!status && busy && <div className="otv-sc-empty">{zh ? '正在检测…' : 'Checking Agents…'}</div>}
        {status?.agents.length === 0 && (
          <div className="otv-sc-empty">
            {zh ? '暂无可管理的 Agent。' : 'No Agents available to manage.'}
          </div>
        )}
        {status?.agents.map((agent) => (
          <div key={agent.id} className="otv-sc-row" data-agent={agent.id}>
            <div className="otv-sc-row-info">
              <div className="otv-sc-detail-title-row">
                <strong className="otv-sc-row-label">{agent.displayName}</strong>
                {agent.installed && (
                  <span className="otv-sc-pill otv-sc-pill--success">{zh ? '已安装' : 'Installed'}</span>
                )}
              </div>
              <div className="otv-sc-row-desc" data-state={agent.state}>{describeState(agent, zh)}</div>
              {agent.notes.map((note, i) => <div key={i} className="otv-sc-row-desc">{note}</div>)}
            </div>
            {canRestore(agent) ? (
              <Button variant="secondary" disabled={busy} onClick={() => void restore(agent.id)}>
                {zh ? '恢复原配置' : 'Restore original'}
              </Button>
            ) : (
              <Button variant="primary" disabled={busy || !!authError || !agent.installed || agent.state !== 'original'}
                onClick={() => setSelected(agent)}>
                {zh ? '使用 OpenDesign GO' : 'Use OpenDesign GO'}
              </Button>
            )}
          </div>
        ))}
      </section>
      {selected && (
        <SwitchDialog agent={selected} zh={zh} onClose={() => setSelected(undefined)}
          onAuthError={(signedIn) => {
            setStatus((prev) => prev && ({ ...prev, signedIn, keyReady: false }));
            setSelected(undefined);
          }}
          onEnabled={(agent) => {
            updateAgents([agent]);
            setSelected(undefined);
            setConflicts([]);
            setError('');
            setNotice([agent.displayName, describeState(agent, zh), agent.restartHint].filter(Boolean).join(' · '));
          }} />
      )}
    </>
  );
}

interface SwitchDialogProps {
  agent: AgentStatus;
  zh: boolean;
  onClose: () => void;
  onAuthError: (signedIn: boolean) => void;
  onEnabled: (agent: AgentStatus) => void;
}

function SwitchDialog({ agent, zh, onClose, onAuthError, onEnabled }: SwitchDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [models, setModels] = useState<AgentModel[]>([]);
  const [model, setModel] = useState('');
  const [preview, setPreview] = useState<PreviewResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let cancelled = false;
    api.listAgentModels(agent.id).then(({ models }) => {
      if (cancelled) return;
      setModels(models);
      setModel((models.find((m) => m.recommended) ?? models[0])?.id ?? '');
      if (!models.length) setError(zh ? '暂无可用模型。' : 'No models available.');
    }).catch((err) => {
      if (!cancelled) handleFailure(err);
    });
    return () => {
      cancelled = true;
      element.close();
    };
  }, [agent.id]);

  function handleFailure(err: unknown) {
    const code = errorCode(err);
    if (code === 'not_signed_in' || code === 'key_missing') {
      onAuthError(code === 'key_missing');
      return;
    }
    setPreview(undefined);
    setError(describeError(code, zh));
  }

  async function advance() {
    setBusy(true);
    setError('');
    try {
      if (preview) {
        onEnabled(await api.enableAgentModel(agent.id, model, preview.previewId));
      } else {
        setPreview(await api.previewAgentModel(agent.id, model));
      }
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog className="otv-go-dialog" ref={dialog} aria-labelledby="go-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 className="otv-sc-detail-title" id="go-title">
        {agent.displayName} · {preview ? (zh ? '确认切换' : 'Confirm switch') : (zh ? '选择模型' : 'Choose a model')}
      </h2>
      {preview ? (
        <>
          <p>{zh
            ? `将把这台电脑上 ${agent.displayName} 的默认模型改为 ${model}（OpenDesign GO），终端里也会生效。可随时恢复原配置。`
            : `This changes the default model for ${agent.displayName} on this computer to ${model} (OpenDesign GO), including in the terminal. You can restore the original configuration anytime.`}</p>
          <div className="otv-go-notice">
            <div>{zh ? '套餐额度用完后，会从钱包按量扣费。' : 'Once your plan allowance runs out, usage will be charged to your wallet.'}</div>
            {agent.id === 'antigravity' && (
              <div>{zh ? '使用 GO 网关期间，Antigravity 无法使用 Google 登录。' : 'Google sign-in is unavailable in Antigravity while using the GO gateway.'}</div>
            )}
            {preview.warnings.map((warning, i) => <div key={i}>{warning}</div>)}
          </div>
          <h3 className="otv-sc-card-title">{zh ? '配置变更预览' : 'Configuration changes'}</h3>
          {preview.files.map(({ path, changes }) => (
            <div key={path} className="otv-go-file">
              <strong>{path}</strong>
              {changes.map(({ field, before, after }, i) => {
                const sensitive = /key|token|secret|password|credential|authorization/i.test(field);
                return (
                  <div key={i}>
                    <code>{field}</code>
                    <span>{sensitive ? '••••••' : `${before ?? '—'} → ${after ?? '—'}`}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </>
      ) : (
        <label className="otv-sc-field">
          <span>OpenDesign GO</span>
          <select className="otv-sc-select" value={model} disabled={busy || !models.length}
            onChange={(event) => setModel(event.target.value)}>
            {!models.length && <option value="">{error ? '—' : zh ? '加载中…' : 'Loading…'}</option>}
            {models.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name || m.id}{m.recommended ? (zh ? '（推荐）' : ' (Recommended)') : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <div role="alert" className="otv-go-notice">{error}</div>}
      <footer>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
        {preview && <Button variant="secondary" disabled={busy} onClick={() => setPreview(undefined)}>
          {zh ? '上一步' : 'Back'}
        </Button>}
        <Button variant="primary" loading={busy} disabled={busy || !model || (!!preview && !preview.previewId)}
          onClick={() => void advance()}>
          {preview ? (zh ? '确认切换' : 'Confirm switch') : (zh ? '预览更改' : 'Preview changes')}
        </Button>
      </footer>
    </dialog>
  );
}
