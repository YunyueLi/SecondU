import { ComposerToolRow, useComposerToolView } from './composer/ComposerToolNavigation';
import type { Bootstrap } from '../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Check, ChevronDown, Folder } from '@openai/apps-sdk-ui/components/Icon';
import { t } from './i18n';
import './project-picker.css';

export function ProjectPicker({
  data,
  value,
  onChange,
  disabled = false,
}: {
  data: Pick<Bootstrap, 'projects'>;
  value?: string;
  onChange: (id: string | undefined) => void;
  disabled?: boolean;
}) {
  const mobile = useComposerToolView(t('所属项目', 'Project'));
  const projects = (data.projects || []).filter(
    project => !project.archived || project.id === value,
  );
  const selected = projects.find(project => project.id === value);
  const label = selected?.name || t('选择项目', 'Choose project');
  if (mobile)
    return mobile.hidden ? null : mobile.active ? (
      <div
        className="composer-tool-options"
        role="radiogroup"
        aria-label={t('所属项目', 'Project')}
      >
        {[{ id: '', name: t('不关联项目', 'No project') }, ...projects].map(project => (
          <Button
            type="button"
            key={project.id}
            color="secondary"
            variant="ghost"
            pill={false}
            className="composer-tool-option"
            role="radio"
            aria-checked={(value || '') === project.id}
            disabled={disabled}
            onClick={() => {
              onChange(project.id || undefined);
              mobile.back();
            }}
          >
            <Folder />
            <span className="composer-tool-copy">
              <strong>{project.name}</strong>
            </span>
            <span className="composer-tool-check">{(value || '') === project.id && <Check />}</span>
          </Button>
        ))}
      </div>
    ) : (
      <ComposerToolRow
        icon={<Folder />}
        label={t('所属项目', 'Project')}
        detail={selected?.name || t('未关联', 'No project')}
        disabled={disabled}
        onClick={mobile.show}
      />
    );
  return (
    <Menu>
      <Menu.Trigger>
        <Button
          type="button"
          color="secondary"
          variant="ghost"
          size="sm"
          pill={false}
          className="project-picker"
          disabled={disabled}
          aria-label={t(`所属项目：${label}`, `Project: ${label}`)}
        >
          <Folder />
          <span>{label}</span>
          <ChevronDown />
        </Button>
      </Menu.Trigger>
      <Menu.Content side="top" align="start" minWidth={210} maxHeight={320}>
        <Menu.RadioGroup
          value={value || 'none'}
          onChange={next => onChange(next === 'none' ? undefined : next)}
        >
          <Menu.RadioItem className="project-picker-option" value="none">
            <span className="project-picker-option-copy">
              <Folder />
              <span>{t('不关联项目', 'No project')}</span>
            </span>
            <span className="project-picker-option-check" aria-hidden="true">
              {!value && <Check />}
            </span>
          </Menu.RadioItem>
          {projects.map(project => (
            <Menu.RadioItem className="project-picker-option" key={project.id} value={project.id}>
              <span className="project-picker-option-copy">
                <Folder />
                <span>
                  {project.name}
                  {project.archived ? t('（已归档）', ' (archived)') : ''}
                </span>
              </span>
              <span className="project-picker-option-check" aria-hidden="true">
                {value === project.id && <Check />}
              </span>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu>
  );
}
