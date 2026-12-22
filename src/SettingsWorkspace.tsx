import { displayProfileName } from './profile';
import { useUnsavedChanges } from './useUnsavedChanges';
import { UserAvatar } from './UserAvatar';
import { ConnectorsSettings, ConnectorGlyph } from './connectors/Connectors';
import { t } from './i18n';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Bootstrap } from '../shared/contracts';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { AppearanceSettings } from './AppearanceSettings';
import { GeneralSettings } from './GeneralSettings';
import type { Appearance, AppearanceStatus } from './appearance';
import {
  Download,
  ApiKey,
  MoonSunSystem,
  User,
  Desktop,
  Folder,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Group,
  Document,
  SettingsSlider,
} from '@openai/apps-sdk-ui/components/Icon';
import { ErrorNotice, Field } from './components';
import { apiUrl, write, messageOf } from './api';
import { LocalSpaces } from './LocalSpaces';
import './settings.css';
import './settings-mobile.css';
import { ModelSettings } from './models/ModelSettings';
import { RecentChatArchives } from './RecentChatArchives';
import { MemoryImportEntry } from './cognition/MemoryImport';
import { TwinMcpSettings } from './cognition/TwinMcpSettings';
import { ComputerSettings } from './ComputerSettings';

export type Theme = 'light' | 'dark' | 'system';
type SettingsCategory =
  'general' | 'personal' | 'model' | 'computer' | 'appearance' | 'data' | 'connectors';
const getCategories = () =>
  [
    { id: 'general', label: t('通用', 'General'), Icon: SettingsSlider },
    { id: 'personal', label: t('个人信息', 'Profile'), Icon: User },
    { id: 'model', label: t('模型连接', 'Model connections'), Icon: ApiKey },
    { id: 'connectors', label: t('连接器', 'Connectors'), Icon: ConnectorGlyph },
    { id: 'computer', label: t('电脑', 'Computers'), Icon: Desktop },
    { id: 'appearance', label: t('外观', 'Appearance'), Icon: MoonSunSystem },
    { id: 'data', label: t('资料', 'Your data'), Icon: Folder },
  ] as const;

function PanelHeading({
  id,
  title,
  description,
  status,
}: {
  id: string;
  title: string;
  description: string;
  status?: ReactNode;
}) {
  return (
    <header className="settings-panel-heading">
      <div className="settings-title-row">
        <h2 id={id}>{title}</h2>
        {status}
      </div>
      <p>{description}</p>
    </header>
  );
}

function PersonalSpace({ data, onRefresh }: { data: Bootstrap; onRefresh: () => Promise<void> }) {
  const [name, setName] = useState(data.profile.name);
  const [description, setDescription] = useState(data.profile.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [avatar, setAvatar] = useState<string>();
  const [readingImage, setReadingImage] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
  const imageRequest = useRef(0);
  useEffect(
    () => () => {
      imageRequest.current++;
    },
    [],
  );
  const dirty =
    name !== data.profile.name || description !== data.profile.description || avatar !== undefined;
  useUnsavedChanges({ unsaved: dirty, busy: busy || readingImage });

  async function chooseAvatar(file?: File) {
    if (!file) return;
    const request = ++imageRequest.current;
    setError('');
    setReadingImage(true);
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw new Error(t('请选择 PNG、JPEG 或 WebP 图片', 'Choose a PNG, JPEG, or WebP image.'));
      if (file.size > 3 * 1024 * 1024)
        throw new Error(t('头像图片不能超过 3 MB', 'Avatar images must be 3 MB or smaller.'));
      const bitmap = await createImageBitmap(file);
      const valid =
        bitmap.width > 0 &&
        bitmap.height > 0 &&
        bitmap.width <= 16384 &&
        bitmap.height <= 16384 &&
        bitmap.width * bitmap.height <= 40_000_000;
      bitmap.close();
      if (!valid)
        throw new Error(
          t('图片尺寸过大，请选择较小的图片。', 'This image is too large. Choose a smaller image.'),
        );
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(
            new Error(
              t(
                '图片读取失败，请重新选择。',
                'The image could not be read. Try selecting it again.',
              ),
            ),
          );
        reader.readAsDataURL(file);
      });
      if (request === imageRequest.current) setAvatar(image);
    } catch (e) {
      if (request === imageRequest.current) setError(messageOf(e));
    } finally {
      if (request === imageRequest.current) setReadingImage(false);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      await write(
        '/profile',
        {
          name: name.trim(),
          description: description.trim(),
          demo: data.profile.demo,
          ...(avatar === '' ? { clearAvatar: true } : avatar ? { avatarDataUrl: avatar } : {}),
        },
        'PUT',
      );
      await onRefresh();
      setName(name.trim());
      setDescription(description.trim());
      setAvatar(undefined);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="settings-profile-heading">
        <PanelHeading
          id="settings-personal-title"
          title={t('个人信息', 'Profile')}
          description=""
        />
      </div>
      {data.profile.demo && <LocalSpaces compact />}

      <div className="settings-avatar-editor">
        <UserAvatar src={avatar ?? data.profile.avatarImage} size={64} />
        <div>
          <strong>{t('个人头像', 'Your avatar')}</strong>
          <div className="settings-avatar-actions">
            <input
              ref={avatarInput}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              aria-label={t('选择个人头像', 'Choose your avatar')}
              onChange={event => {
                void chooseAvatar(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button
              color="secondary"
              variant="outline"
              size="sm"
              disabled={busy || readingImage}
              loading={readingImage}
              onClick={() => avatarInput.current?.click()}
            >
              {t('上传图片', 'Upload image')}
            </Button>
            {(avatar ?? data.profile.avatarImage) && (
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                disabled={busy || readingImage}
                onClick={() => {
                  setAvatar(data.profile.avatarImage ? '' : undefined);
                }}
              >
                {t('恢复默认', 'Use default')}
              </Button>
            )}
          </div>
          <p>
            {t(
              'PNG、JPEG 或 WebP，最大 3 MB。保存后用于当前空间。',
              'PNG, JPEG or WebP, up to 3 MB. Saved in this workspace.',
            )}
          </p>
        </div>
      </div>
      <div className="settings-form">
        <Field label={t('怎么称呼你', 'What should we call you?')}>
          <Input
            size="md"
            aria-label={t('我的称呼', 'Your name')}
            value={name}
            disabled={busy}
            onChange={event => {
              setName(event.target.value);
            }}
            placeholder={t('你的名字或习惯的称呼', 'Your name or preferred name')}
          />
        </Field>
        <Field
          label={t('简单介绍自己', 'A little about you')}
          hint={t(
            '写下你正在做的事，以及目前对你重要的事。',
            'Share what you are working on and what matters to you.',
          )}
        >
          <Textarea
            size="md"
            aria-label={t('个人介绍', 'Personal introduction')}
            value={description}
            disabled={busy}
            onChange={event => {
              setDescription(event.target.value);
            }}
            rows={4}
            placeholder={t(
              '你正在做什么，什么对你比较重要',
              'What are you working on? What matters to you?',
            )}
          />
        </Field>
      </div>
      <ErrorNotice error={error} />
      <div className="settings-save-row">
        <Button
          color="primary"
          size="md"
          disabled={busy || readingImage || !name.trim() || !dirty}
          loading={busy}
          onClick={save}
        >
          {t('保存', 'Save')}
        </Button>
        <span className="settings-save-status" role="status">
          {dirty ? t('有未保存的修改', 'Unsaved changes') : ''}
        </span>
      </div>
    </>
  );
}

export function SettingsWorkspace({
  data,
  onRefresh,
  theme,
  onTheme,
  initialCategory,
  appearance,
  appearanceStatus,
  onAppearance,
  presentation = 'desktop',
}: {
  presentation?: 'desktop' | 'mobile';
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  initialCategory?: string;
  appearance: Appearance;
  appearanceStatus: AppearanceStatus;
  onAppearance: (update: Partial<Appearance>) => void;
}) {
  const categories = getCategories();
  const mobile = presentation === 'mobile';
  const mobileDetail = mobile && categories.some(item => item.id === initialCategory);
  const [category, setCategory] = useState<SettingsCategory>(() =>
    categories.some(item => item.id === initialCategory)
      ? (initialCategory as SettingsCategory)
      : 'general',
  );
  useEffect(() => {
    if (categories.some(item => item.id === initialCategory))
      setCategory(initialCategory as SettingsCategory);
  }, [initialCategory]);
  const currentCategory = categories.find(item => item.id === category)!;
  function selectCategory(value: string) {
    if (!categories.some(item => item.id === value)) return;
    setCategory(value as SettingsCategory);
    location.hash = `settings/${value}`;
  }

  return (
    <div className={`settings-workspace settings-type-scale${mobile ? ' is-mobile' : ''}`}>
      {!mobile && (
        <nav
          className="settings-compact-navigation"
          aria-label={t('设置分类', 'Settings categories')}
        >
          <Menu>
            <Menu.Trigger>
              <Button
                color="secondary"
                variant="ghost"
                size="md"
                pill={false}
                className="settings-category-picker"
                aria-label={t(
                  `设置分类：${currentCategory.label}`,
                  `Settings category: ${currentCategory.label}`,
                )}
              >
                <span>{currentCategory.label}</span>
                <ChevronDown />
              </Button>
            </Menu.Trigger>
            <Menu.Content align="start" minWidth={224} maxHeight={360}>
              <Menu.RadioGroup value={category} onChange={selectCategory}>
                {categories.map(({ id, label, Icon }) => (
                  <Menu.RadioItem className="settings-category-option" key={id} value={id}>
                    <span className="settings-category-option-label">
                      <Icon />
                      <span>{label}</span>
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Content>
          </Menu>
        </nav>
      )}
      <div className="settings-layout">
        <aside className="settings-navigation" hidden={mobileDetail}>
          <h1>{t('设置', 'Settings')}</h1>
          <nav aria-label={t('设置分类', 'Settings categories')}>
            {categories.map(({ id, label, Icon }) => (
              <Button
                key={id}
                color="secondary"
                variant="ghost"
                size="md"
                pill={false}
                className="settings-category"
                selected={!mobile && category === id}
                aria-current={!mobile && category === id ? 'page' : undefined}
                aria-controls={!mobile ? `settings-${id}` : undefined}
                onClick={() => selectCategory(id)}
              >
                <Icon />
                <span className="settings-category-label">{label}</span>
                {mobile && (
                  <ChevronRight className="settings-category-chevron" aria-hidden="true" />
                )}
              </Button>
            ))}
          </nav>
          <div className="settings-space-note">
            <span>
              {data.profile.demo ? t('示例空间', 'Demo space') : t('个人空间', 'Personal space')}
            </span>
            <strong>{displayProfileName(data.profile)}</strong>
            <p>{t('资料保存在当前电脑', 'Data stays on this computer')}</p>
          </div>
        </aside>
        <div className="settings-detail" hidden={mobile && !mobileDetail}>
          {/* Keep each category mounted with its own scroll container, preserving unsaved input and reading position. */}
          <section
            id="settings-general"
            className="settings-panel"
            hidden={category !== 'general'}
            aria-labelledby="settings-general-title"
          >
            <GeneralSettings
              value={appearance}
              status={appearanceStatus}
              onChange={onAppearance}
              data={data}
              onRefresh={onRefresh}
            />
          </section>
          <section
            id="settings-personal"
            className="settings-panel"
            hidden={category !== 'personal'}
            aria-labelledby="settings-personal-title"
          >
            <PersonalSpace data={data} onRefresh={onRefresh} />
          </section>

          <section
            id="settings-model"
            className="settings-panel"
            hidden={category !== 'model'}
            aria-labelledby="settings-model-title"
          >
            <ModelSettings data={data} onRefresh={onRefresh} presentation={presentation} />
          </section>

          <section
            id="settings-connectors"
            className="settings-panel"
            hidden={category !== 'connectors'}
            aria-labelledby="settings-connectors-title"
          >
            <ConnectorsSettings data={data} onRefresh={onRefresh} presentation={presentation} />
          </section>

          <section
            id="settings-computer"
            className="settings-panel"
            hidden={category !== 'computer'}
            aria-labelledby="settings-computer-title"
          >
            <ComputerSettings data={data} onRefresh={onRefresh} />
          </section>

          <section
            id="settings-appearance"
            className="settings-panel"
            hidden={category !== 'appearance'}
            aria-labelledby="settings-appearance-title"
          >
            <AppearanceSettings
              theme={theme}
              onTheme={onTheme}
              value={appearance}
              status={appearanceStatus}
              onChange={onAppearance}
            />
          </section>

          <section
            id="settings-data"
            className="settings-panel"
            hidden={category !== 'data'}
            aria-labelledby="settings-data-title"
          >
            <PanelHeading
              id="settings-data-title"
              title={t('你的资料', 'Your data')}
              description={t(
                '保存在这台电脑，随时整理或导出。',
                'Kept on this computer, ready to organize or export.',
              )}
            />
            {!data.profile.demo && <MemoryImportEntry onRefresh={onRefresh} />}
            <div className="settings-data-summary">
              <div className="settings-data-space">
                <Folder />
                <div>
                  <strong>{displayProfileName(data.profile)}</strong>
                  <p>
                    {data.profile.demo
                      ? t('包含虚构示例资料', 'Contains fictional demo data')
                      : t('你的个人空间', 'Your personal space')}
                  </p>
                </div>
                <span>{t('本地保存', 'Stored locally')}</span>
              </div>
              <div className="settings-data-counts">
                <span>{t(`${data.sources.length} 份来源`, `${data.sources.length} sources`)}</span>
                <span>{t(`${data.facts.length} 条认识`, `${data.facts.length} insights`)}</span>
                <span>{t(`${data.people.length} 位人物`, `${data.people.length} people`)}</span>
                <span>
                  {t(
                    `${data.relationships.length} 条关系`,
                    `${data.relationships.length} relationships`,
                  )}
                </span>
                <span>{t(`${data.tasks.length} 个任务`, `${data.tasks.length} tasks`)}</span>
                <span>
                  {t(`${data.artifacts.length} 份成果`, `${data.artifacts.length} files`)}
                </span>
              </div>
            </div>
            <div className="settings-data-actions">
              <RecentChatArchives data={data} onRefresh={onRefresh} />
              <div className="settings-data-action">
                <span className="settings-action-icon">
                  <Document />
                </span>
                <div>
                  <h3>{t('资料库', 'Library')}</h3>
                  <p>
                    {t(
                      '导入文件，查看来源与已创建的内容。',
                      'Import files and review your sources and created content.',
                    )}
                  </p>
                </div>
                <ButtonLink as="a" color="secondary" variant="ghost" size="sm" href="#artifacts">
                  {t('打开', 'Open')}
                  <ArrowRight />
                </ButtonLink>
              </div>
              <div className="settings-data-action">
                <span className="settings-action-icon">
                  <Group />
                </span>
                <div>
                  <h3>{t('联系人记录', 'Contact records')}</h3>
                  <p>
                    {t(
                      '预览并导入微信、飞书、Slack、Discord 等外部聊天导出文件。',
                      'Preview and import exported chat records from WeChat, Feishu, Slack, Discord, and more.',
                    )}
                  </p>
                </div>
                <ButtonLink
                  as="a"
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  href="#conversations"
                >
                  {t('导入', 'Import')}
                  <ArrowRight />
                </ButtonLink>
              </div>
              <div className="settings-data-action">
                <span className="settings-action-icon">
                  <Download />
                </span>
                <div>
                  <h3>{t('导出资料副本', 'Export a copy')}</h3>
                  <p>
                    {t(
                      '包含来源、认识、关系、任务与成果。',
                      'Includes sources, insights, relationships, tasks, and files.',
                    )}
                  </p>
                </div>
                <ButtonLink
                  as="a"
                  color="secondary"
                  variant="outline"
                  size="sm"
                  href={apiUrl('/export')}
                >
                  {t('导出', 'Export')}
                </ButtonLink>
              </div>
            </div>
            <TwinMcpSettings
              active={category === 'data'}
              showcase={data.executionPolicy === 'showcase'}
            />
            <p className="settings-data-note">
              {t(
                '模型密钥只保存在本机，不包含在资料导出中。',
                'Model keys stay on this computer and are excluded from data exports.',
              )}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
