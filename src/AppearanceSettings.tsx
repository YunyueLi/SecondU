import { t } from './i18n';
import { useUnsavedChanges } from './useUnsavedChanges';
import { compactSelectProps } from './compactSelect';
import { useEffect, useRef, useState } from 'react';
import { WelcomeLettering } from './WelcomeLettering';
import { useArtwork } from './artwork';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Slider } from '@openai/apps-sdk-ui/components/Slider';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import {
  Check,
  Sun,
  Moon,
  MoonSunSystem,
  ArrowRotateCw,
  FileUpload,
  Plus,
} from '@openai/apps-sdk-ui/components/Icon';
import { defaultAppearance, type Appearance, type AppearanceStatus } from './appearance';
import {
  activityEffectOptions,
  appearanceAccentOptions,
  appearanceAccentColor,
  isAppearanceAccent,
  surfaceStyleOptions,
} from '../shared/appearance-options.mjs';
import type { Theme } from './SettingsWorkspace';

function CustomAccent({
  value,
  onChange,
}: {
  value: Appearance['accent'];
  onChange: (accent: Appearance['accent']) => void;
}) {
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState(appearanceAccentColor(value));
  const valid = /^#[0-9a-f]{6}$/i.test(draft),
    selected = value.startsWith('#');
  const apply = () => {
    if (valid && isAppearanceAccent(draft)) {
      onChange(draft.toLowerCase() as Appearance['accent']);
      setOpen(false);
    }
  };
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (next) setDraft(appearanceAccentColor(value));
        setOpen(next);
      }}
    >
      <Popover.Trigger>
        <button
          type="button"
          className={`accent-custom ${selected ? 'selected' : ''}`}
          aria-label={t('自定义强调色', 'Custom accent color')}
          title={
            selected
              ? `${t('自定义', 'Custom')} ${value}`
              : t('自定义强调色', 'Custom accent color')
          }
          aria-pressed={selected}
          style={selected ? { background: value } : undefined}
        >
          <Plus />
        </button>
      </Popover.Trigger>
      <Popover.Content
        side="bottom"
        align="end"
        width={270}
        minWidth="auto"
        className="custom-accent-popover"
      >
        <label htmlFor="appearance-custom-hex">{t('自定义强调色', 'Custom accent color')}</label>
        <div className="custom-accent-fields">
          <input
            type="color"
            aria-label={t('选取颜色', 'Pick a color')}
            value={valid ? draft : appearanceAccentColor(value)}
            onChange={event => setDraft(event.target.value)}
          />
          <Input
            id="appearance-custom-hex"
            aria-label={t('十六进制颜色', 'Hex color')}
            value={draft}
            placeholder="#347bf5"
            maxLength={7}
            autoComplete="off"
            spellCheck={false}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                apply();
              }
            }}
          />
        </div>
        <Button color="primary" disabled={!valid} onClick={apply}>
          {t('应用', 'Apply')}
        </Button>
      </Popover.Content>
    </Popover>
  );
}

function NativeGlassStatusBadge() {
  const [active, setActive] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.dataset.nativeGlass === 'ns-glass',
  );
  useEffect(() => {
    const bridge = window.hitherDesktop?.nativeGlass;
    if (!bridge) return;
    let mounted = true;
    void bridge
      .get()
      .then(state => {
        if (mounted) setActive(state?.mode === 'ns-glass');
      })
      .catch(() => {});
    const stop = bridge.onChange(state => {
      if (mounted) setActive(state?.mode === 'ns-glass');
    });
    return () => {
      mounted = false;
      stop();
    };
  }, []);
  if (!active) return null;
  return (
    <span className="native-glass-badge">
      <span className="native-glass-badge-dot" aria-hidden="true" />
      {t('macOS 26 原生 NSGlassEffectView 已启用', 'macOS 26 Native NSGlassEffectView active')}
    </span>
  );
}

export function AppearanceSettings({
  theme,
  onTheme,
  value,
  onChange,
  status,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  value: Appearance;
  status: AppearanceStatus;
  onChange: (update: Partial<Appearance>) => void;
}) {
  const artwork = useArtwork();
  const fileInput = useRef<HTMLInputElement>(null);
  useUnsavedChanges({ unsaved: status.pendingChanges, busy: artwork.busy || status.saving });
  return (
    <>
      <header className="settings-panel-heading">
        <h2 id="settings-appearance-title">{t('外观', 'Appearance')}</h2>
        <p>
          {t(
            '自定义界面外观，修改自动保存。',
            'Customize the interface appearance. Changes save automatically.',
          )}
        </p>
      </header>
      <div className="appearance-block">
        <h3>{t('界面模式', 'Color mode')}</h3>
        <div className="theme-options">
          {(
            [
              { id: 'system', label: t('跟随系统', 'System'), Icon: MoonSunSystem },
              { id: 'light', label: t('月之亮面', 'Light side of the moon'), Icon: Sun },
              { id: 'dark', label: t('月之暗面', 'Dark side of the moon'), Icon: Moon },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`theme-option ${theme === id ? 'selected' : ''}`}
              aria-pressed={theme === id}
              onClick={() => onTheme(id)}
            >
              <div className={`theme-mini theme-mini-${id}`} aria-hidden="true">
                <aside>
                  <i />
                  <i />
                  <i />
                </aside>
                <section>
                  <i />
                  <i />
                  <div />
                  <span />
                </section>
              </div>
              <span>
                <Icon />
                {label}
                {theme === id && <Check />}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-block">
        <h3>{t('空间氛围', 'Atmosphere')}</h3>
        <div className="atmosphere-options">
          {(
            [
              { id: 'plain', label: t('纯净', 'Clean') },
              { id: 'pencil', label: t('纸上花园', 'Paper garden') },
              { id: 'tidal', label: t('潮汐之间', 'Between tides') },
              { id: 'night', label: t('月下远行', 'Moonlit journey') },
            ] as const
          ).map(item => (
            <button
              key={item.id}
              className={`atmosphere-option ${value.atmosphere === item.id ? 'selected' : ''}`}
              aria-pressed={value.atmosphere === item.id}
              onClick={() => onChange({ atmosphere: item.id })}
            >
              <div className={`atmosphere-preview atmosphere-${item.id}`}>
                <WelcomeLettering preview />
              </div>
              <span>
                {item.label}
                {value.atmosphere === item.id && <Check />}
              </span>
            </button>
          ))}
        </div>
        <div className="custom-artwork-row">
          {artwork.url && (
            <button
              className={`custom-artwork-preview ${value.atmosphere === 'custom' ? 'selected' : ''}`}
              aria-label={t('使用自己的图片', 'Use your own image')}
              aria-pressed={value.atmosphere === 'custom'}
              onClick={() => onChange({ atmosphere: 'custom' })}
            >
              <img
                src={artwork.url}
                alt={t('你上传的背景预览', 'Preview of your uploaded background')}
              />
              {value.atmosphere === 'custom' && <Check />}
            </button>
          )}
          <div>
            <h3>{t('自己的图片', 'Your own image')}</h3>
            <p>
              {t(
                '支持 PNG、JPEG、WebP、AVIF，最大 8 MB，本地保存。',
                'PNG, JPEG, WebP, or AVIF up to 8 MB, stored locally.',
              )}
            </p>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            aria-label={t('上传本地背景图片', 'Upload a local background image')}
            hidden
            onChange={async event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && (await artwork.save(file))) onChange({ atmosphere: 'custom' });
            }}
          />
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            loading={artwork.busy}
            onClick={() => fileInput.current?.click()}
          >
            <FileUpload />
            {artwork.url ? t('替换图片', 'Replace image') : t('上传图片', 'Upload image')}
          </Button>
        </div>
        {artwork.error && (
          <p role="alert" className="artwork-error">
            {artwork.error}
          </p>
        )}
        <p className="settings-action-hint">
          {t(
            '插画只出现在欢迎页与局部背景，阅读和工作区域保持清晰。',
            'Illustrations appear on the welcome page and selected backgrounds, keeping work areas clear.',
          )}
        </p>
      </div>
      <div className="preferences-group">
        <div className="preference-line appearance-choice-preference">
          <div>
            <h3 id="appearance-surface-style-label">{t('界面材质', 'Surface style')}</h3>
            <p>
              {t(
                '液态玻璃提供通透浮层与独立浮岛；经典简约保持平实留白与清晰细线，便于在 macOS 15 等旧系统或偏好极简时自由切换',
                'Liquid Glass adds translucent floating controls and split islands; Classic preserves the flat quiet-studio layout for macOS 15 or minimal setups.',
              )}
            </p>
            <NativeGlassStatusBadge />
          </div>
          <SegmentedControl<Appearance['surfaceStyle']>
            value={value.surfaceStyle || defaultAppearance.surfaceStyle}
            onChange={surfaceStyle => onChange({ surfaceStyle })}
            aria-label={t('界面材质', 'Surface style')}
          >
            {surfaceStyleOptions.map(item => (
              <SegmentedControl.Option key={item.id} value={item.id}>
                {t(item.labelZh, item.labelEn)}
              </SegmentedControl.Option>
            ))}
          </SegmentedControl>
        </div>
        <div className="preference-line settings-toggle-preference">
          <div>
            <h3>{t('装饰素材', 'Decorative artwork')}</h3>
            <p>{t('在页面标题旁显示小幅插画', 'Show small illustrations beside page headings')}</p>
          </div>
          <Switch
            aria-label={t('装饰素材', 'Decorative artwork')}
            checked={value.decorativeArtwork}
            onCheckedChange={decorativeArtwork => onChange({ decorativeArtwork })}
          />
        </div>
        <div className="preference-line appearance-choice-preference">
          <div>
            <h3 id="appearance-accent-label">{t('强调色', 'Accent color')}</h3>
            <p>{t('用于选中、聚焦和呼吸柔光', 'For selection, focus, and ambient glow')}</p>
          </div>
          <div className="accent-options" role="group" aria-labelledby="appearance-accent-label">
            {appearanceAccentOptions.map(item => (
              <button
                key={item.id}
                type="button"
                title={t(item.labelZh, item.labelEn)}
                aria-label={t(item.labelZh, item.labelEn)}
                aria-pressed={value.accent === item.id}
                className={value.accent === item.id ? 'selected' : ''}
                style={{ background: item.swatch || item.color }}
                onClick={() => onChange({ accent: item.id })}
              >
                {value.accent === item.id && <Check />}
              </button>
            ))}
            <CustomAccent value={value.accent} onChange={accent => onChange({ accent })} />
          </div>
        </div>
        <div className="preference-line appearance-choice-preference">
          <div>
            <h3 id="appearance-activity-effect-label">{t('呼吸柔光', 'Ambient glow')}</h3>
            <p>
              {t(
                '用于对话与任务处理中的活动提示',
                'Indicate ongoing conversation and task activity',
              )}
            </p>
          </div>
          <SegmentedControl<Appearance['activityEffect']>
            value={value.activityEffect}
            onChange={activityEffect => onChange({ activityEffect })}
            aria-label={t('呼吸柔光', 'Ambient glow')}
          >
            {activityEffectOptions.map(item => (
              <SegmentedControl.Option key={item.id} value={item.id}>
                {t(item.labelZh, item.labelEn)}
              </SegmentedControl.Option>
            ))}
          </SegmentedControl>
        </div>
        <div className="preference-line slider-preference">
          <div>
            <h3>{t('面板不透明度', 'Panel opacity')}</h3>
            <p>
              {t('侧栏、输入框与浮层的材质浓度', 'Opacity of sidebars, composers, and overlays')}
            </p>
          </div>
          <Slider
            label={t('面板不透明度', 'Panel opacity')}
            value={value.opacity}
            min={70}
            max={100}
            step={1}
            unit="%"
            resetValue={96}
            onChange={opacity => onChange({ opacity })}
          />
        </div>
        <div className="preference-line slider-preference">
          <div>
            <h3>{t('界面字号', 'Text size')}</h3>
            <p>
              {t('调整正文、导航与辅助信息', 'Adjust text, navigation, and supporting details')}
            </p>
          </div>
          <Slider
            label={t('界面字号', 'Text size')}
            value={value.fontSize}
            min={12}
            max={18}
            step={1}
            unit="px"
            resetValue={14}
            onChange={fontSize => onChange({ fontSize })}
          />
        </div>
        <div className="preference-line">
          <div>
            <h3>
              <label htmlFor="settings-motion">{t('减少动态效果', 'Reduce motion')}</label>
            </h3>
            <p>{t('关闭装饰动画与平滑滚动', 'Reduce decorative animation and smooth scrolling')}</p>
          </div>
          <Select
            {...compactSelectProps}
            id="settings-motion"
            value={value.motion}
            onChange={option => onChange({ motion: option.value as Appearance['motion'] })}
            options={[
              { value: 'system', label: t('跟随系统', 'System') },
              { value: 'reduced', label: t('开启', 'On') },
            ]}
          />
        </div>
      </div>
      {status.error && (
        <p role="alert" className="artwork-error">
          {status.error}
        </p>
      )}
      <Button
        color="secondary"
        variant="ghost"
        size="sm"
        className="appearance-reset"
        onClick={() => {
          onTheme('system');
          onChange({ ...defaultAppearance, language: value.language, sendKey: value.sendKey });
        }}
      >
        <ArrowRotateCw />
        {t('恢复默认外观', 'Reset appearance')}
      </Button>
    </>
  );
}
