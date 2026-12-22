import { Select } from '@openai/apps-sdk-ui/components/Select';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import type { Appearance, AppearanceStatus } from './appearance';
import { compactSelectProps } from './compactSelect';
import { useDeveloperMode } from './developerMode';
import { t } from './i18n';
import { useState } from 'react';
import type { ApprovalMode, Bootstrap } from '../shared/contracts';
import { approvalOptions } from './composer/ExecutionControls';
import { write, messageOf } from './api';
import { UpdateSettings } from './UpdateSettings';
import { useUnsavedChanges } from './useUnsavedChanges';
import { ProactiveContactSetting } from './ProactiveContactSetting';

export function GeneralSettings({
  value,
  status,
  onChange,
  data,
  onRefresh,
}: {
  value: Appearance;
  status: AppearanceStatus;
  onChange: (update: Partial<Appearance>) => void;
  data: Bootstrap;
  onRefresh: () => Promise<void>;
}) {
  const [executionSaving, setExecutionSaving] = useState(false),
    [executionError, setExecutionError] = useState('');
  const [developerMode, setDeveloperMode] = useDeveloperMode();
  useUnsavedChanges({ unsaved: false, busy: executionSaving });
  const options = approvalOptions();
  const approvalMode = data.executionSettings?.approvalMode || 'ask';
  async function changeApproval(value: ApprovalMode) {
    setExecutionSaving(true);
    setExecutionError('');
    try {
      await write('/settings/execution', { approvalMode: value }, 'PUT');
      await onRefresh();
    } catch (error) {
      setExecutionError(messageOf(error));
    } finally {
      setExecutionSaving(false);
    }
  }
  return (
    <>
      <header className="settings-panel-heading">
        <h2 id="settings-general-title">{t('通用', 'General')}</h2>
      </header>
      <div className="preferences-group general-preferences">
        <div className="preference-line">
          <div>
            <h3>
              <label htmlFor="settings-language">{t('界面语言', 'Language')}</label>
            </h3>
            <p>{t('个人资料与对话保留原文', 'Your data and conversations stay as written')}</p>
          </div>
          <Select
            {...compactSelectProps}
            id="settings-language"
            value={value.language}
            onChange={option => onChange({ language: option.value as Appearance['language'] })}
            options={[
              { value: 'zh-CN', label: '简体中文' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
        <div className="preference-line">
          <div>
            <h3>
              <label htmlFor="settings-send-key">{t('发送消息', 'Send messages')}</label>
            </h3>
            <p>{t('Shift + Enter 始终换行', 'Shift + Enter always adds a new line')}</p>
          </div>
          <Select
            {...compactSelectProps}
            id="settings-send-key"
            value={value.sendKey}
            onChange={option => onChange({ sendKey: option.value as Appearance['sendKey'] })}
            options={[
              { value: 'enter', label: 'Enter' },
              { value: 'modifier', label: '⌘ / Ctrl + Enter' },
            ]}
          />
        </div>
        <div className="preference-line">
          <div>
            <h3>
              <label htmlFor="settings-approval-mode">
                {t('默认操作权限', 'Default permissions')}
              </label>
            </h3>
            <p>{options.find(option => option.value === approvalMode)?.description}</p>
          </div>
          <Select
            {...compactSelectProps}
            id="settings-approval-mode"
            value={approvalMode}
            disabled={executionSaving}
            onChange={option => {
              void changeApproval(option.value as ApprovalMode);
            }}
            options={options.map(({ value, label }) => ({ value, label }))}
          />
        </div>
        <ProactiveContactSetting data={data} onRefresh={onRefresh} />
        <div className="preference-line">
          <div>
            <h3>
              <label htmlFor="settings-developer-mode">{t('开发者视图', 'Developer mode')}</label>
            </h3>
            <p>
              {t(
                '显示开发记录、组件规范与实验性功能入口',
                'Show development history, component catalogue, and experimental views',
              )}
            </p>
          </div>
          <Switch
            id="settings-developer-mode"
            checked={developerMode}
            onCheckedChange={setDeveloperMode}
          />
        </div>
      </div>
      {executionError && (
        <p role="alert" className="artwork-error">
          {executionError}
        </p>
      )}
      {status.error && (
        <p role="alert" className="artwork-error">
          {status.error}
        </p>
      )}
      <UpdateSettings />
    </>
  );
}
