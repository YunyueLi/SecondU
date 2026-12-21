import { useContext, useEffect, useReducer, useRef, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { ArrowRight, Check, Reload } from '@openai/apps-sdk-ui/components/Icon';
import { t } from './i18n';
import { PageHeading, PageNavigationContext } from './components';
import {
  deviceSimulationReducer,
  initialDeviceSimulation,
  type SimDevice,
} from './deviceSimulation';
import {
  errorCodes,
  eventText,
  sceneNote,
  starterDictation,
  starterIntention,
  storyDraft,
} from './deviceSimulatorCopy';
import {
  DeviceAdvancedControls,
  DeviceContextLedger,
  DeviceStoryControls,
  DeviceStoryVisual,
} from './DeviceSimulatorPanels';
import './devices.css';

export function DeviceSimulator({
  embedded = false,
  onComplete,
}: { embedded?: boolean; onComplete?: () => void } = {}) {
  const pageNavigation = useContext(PageNavigationContext);
  const completed = useRef(onComplete);
  completed.current = onComplete;
  const [state, dispatch] = useReducer(deviceSimulationReducer, undefined, () => {
    const initial = initialDeviceSimulation();
    return embedded
      ? { ...initial, capabilities: { ...initial.capabilities, camera: true } }
      : initial;
  });
  const [showContext, setShowContext] = useState(false);
  const [device, setDevice] = useState<SimDevice>('glasses');
  const [noisy, setNoisy] = useState(false);
  const [dictation, setDictation] = useState(starterDictation);
  const [answer, setAnswer] = useState(starterIntention);
  const [draft, setDraft] = useState('');

  useEffect(() => setDraft(state.draft), [state.draft]);
  useEffect(() => {
    if (state.status === 'complete') completed.current?.();
  }, [state.status]);

  const finished = ['cancelled', 'complete'].includes(state.status);
  const hasDraft = !!state.draft;
  const dirty = draft !== state.draft;
  const stale =
    !!state.review &&
    (state.review.revision !== state.revision || state.review.expires <= state.clock);
  const scene = sceneNote();

  const reset = () => {
    dispatch({ type: 'reset' });
    if (embedded) dispatch({ type: 'capability', capability: 'camera', enabled: true });
    setDevice('glasses');
    setAnswer(starterIntention());
    setDictation(starterDictation());
    setNoisy(false);
  };

  function toDesktop() {
    dispatch({ type: 'clarify', answer });
    if (state.online.glasses && answer.trim()) {
      dispatch({
        type: 'prepare',
        content: storyDraft(
          state.inputs.map(item => item.content).join('\n\n') || state.brief,
          answer,
        ),
      });
      setDevice('desktop');
    }
  }

  function toPhone() {
    if (dirty) dispatch({ type: 'revise', content: draft });
    dispatch({ type: 'review' });
    setDevice('phone');
  }

  return (
    <section className="device-simulator device-story">
      <PageNavigationContext.Provider value={embedded ? null : pageNavigation}>
        <PageHeading
          className="device-page-heading"
          title={
            embedded
              ? t('工作台试点评审', 'Workspace pilot review')
              : t('随身接续', 'Pick up where you left off')
          }
          description={
            <Badge size="sm" color="secondary" variant="outline">
              {t('交互演示', 'Interactive demo')}
            </Badge>
          }
          action={
            <Button size="sm" color="secondary" variant="ghost" onClick={reset}>
              {t('重新体验', 'Start again')}
            </Button>
          }
          compactAction={
            <Button
              uniform
              color="secondary"
              variant="ghost"
              onClick={reset}
              aria-label={t('重新体验', 'Start again')}
              title={t('重新体验', 'Start again')}
            >
              <Reload />
            </Button>
          }
        />
      </PageNavigationContext.Provider>
      <div className="device-shared-context">
        <div>
          <strong>{t('同一任务上下文', 'One shared task context')}</strong>
          <span>
            {t(
              '项目资料、现场输入与成果版本连续保留',
              'Project sources, field inputs and result revisions stay together',
            )}
          </span>
        </div>
        <Button
          color="secondary"
          variant="ghost"
          size="sm"
          onClick={() => setShowContext(!showContext)}
          aria-expanded={showContext}
        >
          {t(
            `${3 + state.inputs.length} 项来源与状态`,
            `${3 + state.inputs.length} sources and state records`,
          )}
          <ArrowRight />
        </Button>
      </div>
      {showContext && <DeviceContextLedger state={state} hasDraft={hasDraft} />}
      <nav className="device-story-steps" aria-label={t('三个接续场景', 'Three connected moments')}>
        {(['glasses', 'desktop', 'phone'] as const).map((item, index) => (
          <Button
            key={item}
            size="sm"
            color="secondary"
            variant="ghost"
            className={device === item ? 'is-active' : ''}
            aria-pressed={device === item}
            onClick={() => setDevice(item)}
          >
            <span className="device-story-step-content">
              <span className="device-story-step-number">
                {state.status === 'complete' ? <Check /> : index + 1}
              </span>
              <span>
                {item === 'glasses'
                  ? t('现场记下', 'Capture outside')
                  : item === 'desktop'
                    ? t('桌面改稿', 'Edit at your desk')
                    : t('手机确认', 'Review on your phone')}
              </span>
            </span>
          </Button>
        ))}
      </nav>
      <div className={`device-story-scene is-${device}`}>
        <DeviceStoryControls
          device={device}
          state={state}
          finished={finished}
          hasDraft={hasDraft}
          dirty={dirty}
          noisy={noisy}
          dictation={dictation}
          answer={answer}
          draft={draft}
          scene={scene}
          onSetDevice={setDevice}
          onSetDictation={setDictation}
          onSetAnswer={setAnswer}
          onReset={reset}
          onToDesktop={toDesktop}
          onToPhone={toPhone}
          dispatch={dispatch}
        />
        <DeviceStoryVisual
          device={device}
          state={state}
          dictation={dictation}
          hasDraft={hasDraft}
          draft={draft}
          dirty={dirty}
          stale={stale}
          onSetDraft={setDraft}
          dispatch={dispatch}
        />
      </div>
      {state.notice && errorCodes.has(state.notice) && (
        <p className="device-story-error" role="alert">
          {eventText(state.notice)}
        </p>
      )}
      <footer className="device-story-footnote">
        {t(
          '跨设备交互示例，使用虚构内容。',
          'A cross-device interaction example with fictional content.',
        )}
      </footer>
      <DeviceAdvancedControls
        state={state}
        finished={finished}
        noisy={noisy}
        dictation={dictation}
        scene={scene}
        onSetNoisy={setNoisy}
        onSetDevice={setDevice}
        dispatch={dispatch}
      />
    </section>
  );
}
