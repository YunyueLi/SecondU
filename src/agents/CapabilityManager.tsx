import { useEffect, useRef, useState } from 'react';
import type { Bootstrap } from '../../shared/contracts';
import type {
  CapabilityPackage,
  CapabilityPreview,
  CapabilitySnapshot,
} from '../../shared/capabilities';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Plus, FileUpload, Download, ArrowRight } from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, ErrorNotice, Field } from '../components';
import { api, apiUrl, write, messageOf } from '../api';
import { t } from '../i18n';
import { skillStatus, skillTitle, skillDescription } from './CapabilityFields';
import './capabilities.css';

const empty: CapabilitySnapshot = { packages: [], skills: [] };
const packageTitle = (pack: CapabilityPackage) =>
  ({
    'secondu-core': t('SecondU 专业工作流', 'SecondU professional workflows'),
    'secondu-office': t('Office 文件能力', 'Office document tools'),
    'agency-methods': t('Agency 专业方法', 'Agency professional methods'),
  })[pack.id] ?? pack.name;
const packageDescription = (pack: CapabilityPackage) =>
  ({
    'secondu-core': t(
      '围绕 18 个专业领域，明确输入、工作步骤、交付物和复核标准。',
      'Workflows across 18 domains with inputs, methods, deliverables and review criteria.',
    ),
    'secondu-office': t(
      '适配 DeepSeek Harness 的 Office 工作流，提供文件制作、公式重算、页面渲染和 PDF 导出。',
      'Office workflows adapted from DeepSeek Harness with authoring, recalculation, rendering and PDF export.',
    ),
    'agency-methods': t(
      '从 Agency Agents 选取 13 组专业方法，保留来源与版本，并适配实际工具与任务范围。',
      '13 professional methods from Agency Agents, with pinned sources and task-scoped tool adaptation.',
    ),
  })[pack.id] ?? pack.description;
type FileView = { path: string; content: string; truncated: boolean };

export function CapabilityManager({
  data,
  onRefresh,
}: {
  data: Bootstrap;
  onRefresh: () => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState(data.capabilities ?? empty),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>(),
    [importing, setImporting] = useState<{ existingId?: string }>(),
    [file, setFile] = useState<FileView>();
  const [rollback, setRollback] = useState(''),
    [environment, setEnvironment] = useState<Record<string, string>>({});
  const pack = snapshot.packages.find(item => item.id === selected);
  useEffect(() => {
    let active = true;
    api<CapabilitySnapshot>('/capabilities')
      .then(value => {
        if (active) setSnapshot(value);
      })
      .catch(err => {
        if (active) setError(messageOf(err));
      });
    return () => {
      active = false;
    };
  }, []);
  async function refresh() {
    const value = await api<CapabilitySnapshot>('/capabilities');
    setSnapshot(value);
    await onRefresh();
  }
  async function change(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function readFile(packageId: string, path: string) {
    try {
      setFile(
        await api<FileView>(`/capabilities/${packageId}/file?path=${encodeURIComponent(path)}`),
      );
    } catch (err) {
      setError(messageOf(err));
    }
  }
  const environmentNames = [
    ...new Set(
      pack?.skills.flatMap(skill =>
        skill.requirements.filter(req => req.kind === 'environment').map(req => req.name),
      ) ?? [],
    ),
  ];
  return (
    <div className="capability-manager">
      <div className="capability-manager-toolbar">
        <p className="ag-muted">
          {t(
            '查看工作流、运行依赖和来源，再绑定给需要它的专家。',
            'Review workflows, dependencies and sources, then bind them to the experts that need them.',
          )}
        </p>
        <Button color="primary" onClick={() => setImporting({})}>
          <Plus />
          {t('添加能力包', 'Add package')}
        </Button>
      </div>
      <ErrorNotice error={error} />
      <div className="capability-package-list">
        {snapshot.packages.map(item => (
          <article className="capability-package-row" key={item.id}>
            <div className="capability-package-copy">
              <h3>{packageTitle(item)}</h3>
              <p>{packageDescription(item)}</p>
              <div className="capability-package-meta">
                <span>{item.version}</span>
                <span>
                  {item.skills.length} {t('项技能', 'skills')}
                </span>
                <span>{item.license ?? t('未声明许可', 'License unspecified')}</span>
                <span>{item.builtin ? t('随应用提供', 'Bundled') : item.source.label}</span>
              </div>
            </div>
            <div className="capability-package-actions">
              <Badge color="secondary" variant="soft">
                {!item.enabled
                  ? t('已停用', 'Disabled')
                  : item.skills.some(skill => skill.status === 'needs_setup')
                    ? t('部分待配置', 'Setup needed')
                    : t('已安装', 'Installed')}
              </Badge>
              <Button
                color="secondary"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelected(item.id);
                  setEnvironment({});
                  setRollback('');
                }}
              >
                {t('查看与配置', 'Details and settings')}
                <ArrowRight />
              </Button>
            </div>
          </article>
        ))}
      </div>
      {!snapshot.packages.length && !error && (
        <p className="ag-muted">
          {t(
            '暂无能力包。添加包含 SKILL.md 的文件夹或 ZIP，或从公开 GitHub 仓库导入。',
            'No packages yet. Add a folder or ZIP containing SKILL.md, or import a public GitHub repository.',
          )}
        </p>
      )}
      {!!snapshot.archived?.length && (
        <details className="capability-disclosure">
          <summary>
            {t('已移除的能力包', 'Removed packages')}
            <span>{snapshot.archived.length}</span>
          </summary>
          {snapshot.archived.map(item => (
            <div className="capability-package-row" key={item.id}>
              <span className="capability-package-copy meta-inline">
                <span>{item.name}</span>
                <span>{item.version}</span>
              </span>
              <Button
                color="secondary"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void change(() => write(`/capabilities/${item.id}/restore`, {}))}
              >
                {t('恢复', 'Restore')}
              </Button>
            </div>
          ))}
        </details>
      )}
      {pack && (
        <Dialog
          className="capability-dialog configuration-dialog settings-type-scale"
          title={packageTitle(pack)}
          onClose={() => {
            if (!busy) setSelected(undefined);
          }}
        >
          <div className="capability-package-detail">
            <p className="ag-muted">{packageDescription(pack)}</p>
            <div className="capability-source">
              <strong>{t('来源与版本', 'Source and version')}</strong>
              <div className="meta-inline">
                <span>
                  {pack.source.url ? (
                    <a href={pack.source.url} target="_blank" rel="noreferrer">
                      {pack.source.label}
                    </a>
                  ) : (
                    pack.source.label
                  )}
                </span>
                <span>{pack.version}</span>
                <span>{pack.license ?? t('未声明许可', 'License unspecified')}</span>
              </div>
              {pack.source.revision && <div>{pack.source.revision}</div>}
              {pack.upstream && (
                <>
                  <p className="meta-inline">
                    <a href={pack.upstream.url} target="_blank" rel="noreferrer">
                      {t('查看上游来源', 'Upstream source')}
                    </a>
                    <span>{pack.upstream.license}</span>
                  </p>
                  {pack.upstream.revision && <p>{pack.upstream.revision}</p>}
                </>
              )}
              <details>
                <summary>{t('内容指纹', 'Content fingerprint')}</summary>
                <code>{pack.digest}</code>
              </details>
            </div>
            <Checkbox
              label={t('启用能力包', 'Enable package')}
              checked={pack.enabled}
              disabled={busy}
              onCheckedChange={value =>
                void change(() =>
                  write(`/capabilities/${pack.id}`, { enabled: value === true }, 'PUT'),
                )
              }
            />
            {pack.warnings.map(message => (
              <p className="capability-notice" key={message}>
                {message}
              </p>
            ))}
            <div>
              {pack.skills.map(skill => (
                <section className="capability-skill-row" key={skill.id}>
                  <header>
                    <Checkbox
                      label={skillTitle(skill)}
                      checked={skill.enabled}
                      disabled={busy || !pack.enabled}
                      onCheckedChange={checked =>
                        void change(() =>
                          write(
                            `/capabilities/${pack.id}`,
                            {
                              disabledSkills: pack.skills
                                .filter(item => (item.id === skill.id ? !checked : !item.enabled))
                                .map(item => item.id),
                            },
                            'PUT',
                          ),
                        )
                      }
                    />
                    <Badge
                      color={skill.status === 'available' ? 'secondary' : 'warning'}
                      size="sm"
                      variant="soft"
                    >
                      {skillStatus(skill)}
                    </Badge>
                  </header>
                  <p>{skillDescription(skill)}</p>
                  {!!skill.checks.length && (
                    <ul className="capability-skill-checks">
                      {skill.checks.map(check => (
                        <li key={`${check.kind}:${check.name}`}>
                          {check.name} — {check.detail}
                          {check.optional ? t('（可选）', ' (optional)') : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="capability-file-list">
                    <Button
                      size="sm"
                      color="secondary"
                      variant="ghost"
                      onClick={() => void readFile(pack.id, skill.path)}
                    >
                      SKILL.md
                    </Button>
                    {skill.resources
                      .filter(name => /\.(?:md|json|[cm]?js|py|ya?ml|sh)$/i.test(name))
                      .map(name => (
                        <Button
                          key={name}
                          size="sm"
                          color="secondary"
                          variant="ghost"
                          onClick={() =>
                            void readFile(pack.id, skill.path.replace(/SKILL\.md$/, name))
                          }
                        >
                          {name}
                        </Button>
                      ))}
                  </div>
                </section>
              ))}
            </div>
            {!!pack.connectors.length && (
              <section>
                <h3>{t('配套连接器', 'Companion connectors')}</h3>
                <p className="ag-muted">
                  {t(
                    '导入只保留连接说明；账号授权和启用在连接器设置中完成。',
                    'Import preserves connection declarations. Authorize accounts and enable services in connector settings.',
                  )}
                </p>
                {pack.connectors.map(connector => (
                  <p className="capability-source meta-inline" key={connector.name}>
                    <span>{connector.name}</span>
                    <span>{connector.transport}</span>
                    <span>{connector.url ?? connector.command}</span>
                  </p>
                ))}
                <a href="#settings/connectors" onClick={() => setSelected(undefined)}>
                  {t('打开连接器设置', 'Open connector settings')}
                </a>
              </section>
            )}
            {!!environmentNames.length && (
              <form
                onSubmit={event => {
                  event.preventDefault();
                  void change(async () => {
                    await write(
                      `/capabilities/${pack.id}/environment`,
                      { values: environment },
                      'PUT',
                    );
                    setEnvironment({});
                  });
                }}
              >
                <h3>{t('本空间的技能凭据', 'Skill credentials for this space')}</h3>
                {environmentNames.map(name => (
                  <Field
                    key={name}
                    label={name}
                    hint={t(
                      '已保存的值不会显示。输入空值后保存会清除这一项。',
                      'Saved values are never displayed. Saving an edited empty value clears it.',
                    )}
                  >
                    <Input
                      type="password"
                      autoComplete="off"
                      value={environment[name] ?? ''}
                      onChange={event =>
                        setEnvironment({ ...environment, [name]: event.target.value })
                      }
                      disabled={busy}
                    />
                  </Field>
                ))}
                <Button
                  type="submit"
                  color="secondary"
                  variant="outline"
                  disabled={busy || !Object.keys(environment).length}
                >
                  {t('保存凭据', 'Save credentials')}
                </Button>
              </form>
            )}
            {!pack.builtin && pack.versions.length > 1 && (
              <div>
                <Field label={t('恢复已安装的版本', 'Restore an installed version')}>
                  <Select
                    value={rollback}
                    placeholder={t('选择历史版本', 'Choose a prior version')}
                    onChange={option => setRollback(option.value)}
                    options={pack.versions
                      .filter(item => item.digest !== pack.digest)
                      .map(item => ({
                        value: item.digest,
                        label: `${item.version} (${item.installedAt.slice(0, 10)}, ${item.digest.slice(0, 8)})`,
                      }))}
                  />
                </Field>
                <Button
                  color="secondary"
                  variant="outline"
                  disabled={busy || !rollback}
                  onClick={() =>
                    void change(() =>
                      write(`/capabilities/${pack.id}/rollback`, { digest: rollback }),
                    )
                  }
                >
                  {t('恢复此版本', 'Restore version')}
                </Button>
              </div>
            )}
            <footer>
              <ButtonLink
                href={apiUrl(`/capabilities/${pack.id}/export`)}
                download={`${pack.id}.zip`}
                color="secondary"
                variant="ghost"
              >
                <Download />
                {t('导出', 'Export')}
              </ButtonLink>
              {!pack.builtin && (
                <>
                  <Button
                    color="secondary"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setImporting({ existingId: pack.id });
                      setSelected(undefined);
                    }}
                  >
                    {t('更新', 'Update')}
                  </Button>
                  <Button
                    color="secondary"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void change(async () => {
                        await write(`/capabilities/${pack.id}`, {}, 'DELETE');
                        setSelected(undefined);
                      })
                    }
                  >
                    {t('移除并保留历史', 'Remove, keep history')}
                  </Button>
                </>
              )}
            </footer>
          </div>
        </Dialog>
      )}
      {importing && (
        <PackageImport
          existingId={importing.existingId}
          onClose={() => setImporting(undefined)}
          onInstalled={async () => {
            await refresh();
            setImporting(undefined);
          }}
        />
      )}
      {file && (
        <Dialog className="capability-dialog" title={file.path} onClose={() => setFile(undefined)}>
          <pre className="capability-file-content">{file.content}</pre>
          {file.truncated && (
            <p className="ag-muted">
              {t(
                '内容较长，仅显示前 80,000 个字符；导出能力包可查看完整文件。',
                'Showing the first 80,000 characters. Export the package for the complete file.',
              )}
            </p>
          )}
        </Dialog>
      )}
    </div>
  );
}

export function PackageImport({
  existingId,
  initialPreview,
  onClose,
  onInstalled,
}: {
  existingId?: string;
  initialPreview?: CapabilityPreview;
  onClose: () => void;
  onInstalled: () => Promise<void>;
}) {
  const [url, setUrl] = useState(''),
    [ref, setRef] = useState(''),
    [preview, setPreview] = useState<CapabilityPreview | undefined>(initialPreview),
    [file, setFile] = useState<FileView>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const zipInput = useRef<HTMLInputElement>(null),
    folderInput = useRef<HTMLInputElement>(null),
    previewId = useRef<string | undefined>(initialPreview?.previewId);
  useEffect(
    () => () => {
      if (previewId.current)
        void write(`/capabilities/preview/${previewId.current}`, {}, 'DELETE').catch(() => {});
    },
    [],
  );
  async function inspect(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (previewId.current) {
        await write(`/capabilities/preview/${previewId.current}`, {}, 'DELETE');
        previewId.current = undefined;
      }
      const value = await write<CapabilityPreview>('/capabilities/preview', {
        ...body,
        ...(existingId ? { existingId } : {}),
      });
      previewId.current = value.previewId;
      setPreview(value);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function upload(files: FileList | null, archive: boolean) {
    if (!files?.length) return;
    try {
      const values = Array.from(files);
      if (
        values.length > 2000 ||
        values.reduce((sum, item) => sum + item.size, 0) > (archive ? 12 : 20) * 1024 * 1024
      )
        throw new Error(
          t('文件数量或大小超过能力包上限。', 'The selection exceeds package limits.'),
        );
      const base64 = async (file: File) => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let result = '';
        for (let offset = 0; offset < bytes.length; offset += 32768)
          result += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        return btoa(result);
      };
      if (archive) await inspect({ name: values[0].name, archiveBase64: await base64(values[0]) });
      else
        await inspect({
          name: values[0].webkitRelativePath.split('/')[0],
          files: await Promise.all(
            values.map(async file => ({
              path: file.webkitRelativePath.split('/').slice(1).join('/') || file.name,
              content: await base64(file),
              encoding: 'base64',
            })),
          ),
        });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      if (zipInput.current) zipInput.current.value = '';
      if (folderInput.current) folderInput.current.value = '';
    }
  }
  async function read(path: string) {
    if (!preview) return;
    try {
      setFile(
        await api<FileView>(
          `/capabilities/preview/${preview.previewId}?path=${encodeURIComponent(path)}`,
        ),
      );
    } catch (err) {
      setError(messageOf(err));
    }
  }
  return (
    <Dialog
      className="capability-dialog configuration-dialog settings-type-scale"
      title={
        existingId || initialPreview?.existingId
          ? t('更新能力包', 'Update package')
          : t('添加能力包', 'Add a capability package')
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="capability-import">
        {!preview ? (
          <>
            <p className="ag-muted">
              {t(
                '支持标准技能包、专家与专家团包，以及 Codex、Claude、WorkBuddy 和通用插件包。先检查来源、文件与依赖，再安装。',
                'Supports skill, expert and team packages, including Codex, Claude, WorkBuddy and portable plugin formats. Review sources, files and dependencies before installation.',
              )}
            </p>
            <div className="capability-package-actions">
              <Button
                color="secondary"
                variant="outline"
                disabled={busy}
                onClick={() => zipInput.current?.click()}
              >
                <FileUpload />
                {t('选择 ZIP', 'Choose ZIP')}
              </Button>
              <Button
                color="secondary"
                variant="outline"
                disabled={busy}
                onClick={() => folderInput.current?.click()}
              >
                {t('选择技能文件夹', 'Choose skill folder')}
              </Button>
            </div>
            <input
              type="file"
              hidden
              accept=".zip"
              ref={zipInput}
              onChange={event => void upload(event.target.files, true)}
            />
            <input
              type="file"
              hidden
              multiple
              ref={element => {
                folderInput.current = element;
                element?.setAttribute('webkitdirectory', '');
              }}
              onChange={event => void upload(event.target.files, false)}
            />
            <form
              onSubmit={event => {
                event.preventDefault();
                void inspect({ url, ...(ref.trim() ? { ref: ref.trim() } : {}) });
              }}
            >
              <Field
                label={t(
                  '公开 GitHub 仓库或技能目录',
                  'Public GitHub repository or skill directory',
                )}
              >
                <Input
                  placeholder="https://github.com/owner/repository"
                  value={url}
                  onChange={event => setUrl(event.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field
                label={t('指定版本（选填）', 'Revision (optional)')}
                hint={t(
                  '导入时解析并固定到完整提交编号。',
                  'Resolved and pinned to a complete commit revision on import.',
                )}
              >
                <Input
                  value={ref}
                  onChange={event => setRef(event.target.value)}
                  placeholder={t('分支、标签或提交编号', 'Branch, tag or commit')}
                  disabled={busy}
                />
              </Field>
              <Button type="submit" color="primary" disabled={!url.trim() || busy} loading={busy}>
                {t('读取并预览', 'Fetch preview')}
              </Button>
            </form>
          </>
        ) : (
          <>
            <div className="capability-import-summary">
              <h3 className="meta-inline">
                <span>{preview.package.name}</span>
                <span>{preview.package.version}</span>
              </h3>
              <p>{preview.package.description}</p>
              <p className="meta-inline">
                <span>
                  {preview.fileCount} {t('个文件', 'files')}
                </span>
                <span>{(preview.size / 1024).toFixed(0)} KB</span>
                <span>{preview.package.license ?? t('未声明许可', 'License unspecified')}</span>
              </p>
              <p className="capability-source meta-inline">
                <span>{preview.package.source.url ?? preview.package.source.label}</span>
                {preview.package.source.revision && <span>{preview.package.source.revision}</span>}
              </p>
              {preview.changes && (
                <p>
                  {t(
                    `新增 ${preview.changes.added.length}，修改 ${preview.changes.changed.length}，移除 ${preview.changes.removed.length} 个文件。`,
                    `Files: ${preview.changes.added.length} added, ${preview.changes.changed.length} changed, ${preview.changes.removed.length} removed.`,
                  )}
                </p>
              )}
            </div>
            {preview.package.warnings.map(message => (
              <p className="capability-notice" key={message}>
                {message}
              </p>
            ))}
            {!!preview.package.experts?.length && (
              <section>
                <h3 className="settings-type-heading">{t('专家定义', 'Expert definitions')}</h3>
                {preview.package.experts.map(expert => (
                  <details className="capability-disclosure" key={expert.id}>
                    <summary className="meta-inline">
                      <span>{expert.title.zh || expert.name}</span>
                      <span>{expert.role.zh}</span>
                    </summary>
                    <pre className="capability-file-content">{expert.instructions}</pre>
                    <p className="capability-source">
                      {[...expert.skillIds, ...expert.unresolvedSkills].join(', ')}
                    </p>
                  </details>
                ))}
              </section>
            )}
            {!!preview.package.teams?.length && (
              <section>
                <h3 className="settings-type-heading">{t('团队流程', 'Team workflows')}</h3>
                {preview.package.teams.map(team => (
                  <div key={team.id}>
                    <strong>{team.title.zh}</strong>
                    <ol className="capability-team-stages">
                      {team.workflow?.map(stage => (
                        <li key={stage.id}>
                          <strong>{stage.title.zh}</strong>
                          <p>{stage.description.zh}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </section>
            )}
            {preview.package.skills.map(skill => (
              <section className="capability-skill-row" key={skill.id}>
                <header>
                  <h4>{skillTitle(skill)}</h4>
                  <Badge color="secondary" variant="soft" size="sm">
                    {skillStatus(skill)}
                  </Badge>
                </header>
                <p>{skillDescription(skill)}</p>
                <div className="capability-file-list">
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="sm"
                    onClick={() => void read(skill.path)}
                  >
                    SKILL.md
                  </Button>
                  {skill.resources.map(name => (
                    <Button
                      color="secondary"
                      variant="ghost"
                      size="sm"
                      key={name}
                      onClick={() => void read(skill.path.replace(/SKILL\.md$/, name))}
                    >
                      {name}
                    </Button>
                  ))}
                </div>
                {skill.checks
                  .filter(check => !check.available)
                  .map(check => (
                    <p key={`${check.kind}:${check.name}`}>
                      {check.name} — {check.detail}
                    </p>
                  ))}
              </section>
            ))}
            <p className="ag-muted">
              {t(
                '安装保存能力定义与技能文件。安装后可在专家库创建独立副本、配置依赖和绑定资料；此步骤不会运行脚本或连接账号。',
                'Installation saves capability definitions and skill files. Then create a copy in the library and configure its dependencies and sources. This step does not run scripts or connect accounts.',
              )}
            </p>
            <footer>
              <Button
                color="secondary"
                variant="ghost"
                disabled={busy}
                onClick={() => setPreview(undefined)}
              >
                {t('重新选择', 'Choose another')}
              </Button>
              <Button
                color="primary"
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await write('/capabilities/install', { previewId: preview.previewId });
                    previewId.current = undefined;
                    await onInstalled();
                  } catch (err) {
                    setError(messageOf(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {existingId || preview.existingId
                  ? t('安装此更新', 'Install update')
                  : t('安装能力包', 'Install package')}
              </Button>
            </footer>
          </>
        )}
        <ErrorNotice error={error} />
        {file && (
          <Dialog
            className="capability-dialog"
            title={file.path}
            onClose={() => setFile(undefined)}
          >
            <pre className="capability-file-content">{file.content}</pre>
            {file.truncated && (
              <p>{t('仅显示前 80,000 个字符。', 'Showing the first 80,000 characters.')}</p>
            )}
          </Dialog>
        )}
      </div>
    </Dialog>
  );
}
