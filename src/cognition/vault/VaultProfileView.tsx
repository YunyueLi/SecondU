import { useEffect, useState } from 'react';
import { ChatCompose } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultProfile } from '../../../shared/contracts';
import { Busy, Empty, ErrorNotice, when } from '../../components';
import { RichText } from '../../RichText';
import { t, useLocale } from '../../i18n';
import { twinVaultApi } from './useTwinVault';
import { VaultRedactToggle, useVaultRedact } from './VaultRedactContext';
import './VaultStyles.css';

export function VaultProfileView({
  onCreateTask,
}: {
  onCreateTask?: (prompt: string) => void | Promise<void>;
}) {
  useLocale();
  const { redacted } = useVaultRedact();
  const [profile, setProfile] = useState<TwinVaultProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeSectionId, setActiveSectionId] = useState<string>('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .getProfile(redacted)
      .then(res => {
        if (!active) return;
        setProfile(res);
        setActiveSectionId(res.sections[0]?.id || '');
      })
      .catch(err => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : t('个人档案加载失败', 'Failed to load profile'),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [redacted]);

  // Track active section while scrolling
  useEffect(() => {
    if (!profile || profile.sections.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const elements = profile.sections
      .map(sec => document.getElementById(`vault-profile-sec-${sec.id}`))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const topEntry = visible[0];
        const secId = topEntry?.target.getAttribute('data-section-id');
        if (secId) setActiveSectionId(secId);
      },
      { rootMargin: '-12% 0px -70% 0px', threshold: 0 },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [profile]);

  function scrollToSection(id: string) {
    setActiveSectionId(id);
    const target = document.getElementById(`vault-profile-sec-${id}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (loading) {
    return (
      <div className="vault-page">
        <Busy label={t('正在读取个人档案', 'Loading profile')} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="vault-page">
        <ErrorNotice error={error} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="vault-page">
        <Empty
          title={t('暂无个人档案', 'No profile found')}
          description={t(
            '连接本地记忆库后，这里会展示你的个人档案与长期背景。',
            'Connect a local vault to read your personal profile.',
          )}
        />
      </div>
    );
  }

  const hasSections = profile.sections.length > 0;

  return (
    <div className="vault-page is-profile">
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{profile.title || t('个人档案', 'Profile')}</h1>
          <span className="vault-topbar-meta">
            {redacted ? t('脱敏视图', 'Redacted view') : profile.sourcePath}
            {profile.updatedAt ? `  ${when(profile.updatedAt)}` : ''}
          </span>
        </div>

        <div className="vault-topbar-right">
          <VaultRedactToggle compact />
          {onCreateTask && (
            <button
              type="button"
              className="vault-pill-btn"
              onClick={() =>
                void onCreateTask(
                  t(
                    `参考我的个人档案（${profile.title}），帮我梳理当前阶段最重要的长期目标与决策原则。`,
                    `Using my profile (${profile.title}), help me review my core goals and decision principles for this stage.`,
                  ),
                )
              }
            >
              <ChatCompose />
              <span>{t('带入新对话', 'Use in new chat')}</span>
            </button>
          )}
        </div>
      </header>

      {profile.subtitle && (
        <p className="vault-subtitle" style={{ marginTop: -8 }}>
          {profile.subtitle}
        </p>
      )}

      {hasSections ? (
        <div className="vault-profile-layout">
          <nav className="vault-profile-toc" aria-label={t('档案目录', 'Profile sections')}>
            {profile.sections.map(sec => {
              const cleanTitle = sec.title.replace(/`([^`]+)`/g, '$1');
              return (
                <button
                  key={sec.id}
                  type="button"
                  className={`vault-profile-toc-btn${sec.level >= 3 ? ' is-sub' : ''}${
                    activeSectionId === sec.id ? ' is-active' : ''
                  }`}
                  onClick={() => scrollToSection(sec.id)}
                >
                  {cleanTitle}
                </button>
              );
            })}
          </nav>

          <article className="vault-prose">
            {profile.sections.map((sec, idx) => {
              const cleanTitle = sec.title.replace(/`([^`]+)`/g, '$1');
              return (
                <section
                  key={sec.id}
                  id={`vault-profile-sec-${sec.id}`}
                  data-section-id={sec.id}
                  style={{ scrollMarginTop: 76 }}
                >
                  {sec.level >= 3 ? (
                    <h3>{cleanTitle}</h3>
                  ) : (
                    <h2 style={idx === 0 ? { marginTop: 0 } : undefined}>{cleanTitle}</h2>
                  )}
                  {sec.body.trim() && <RichText>{sec.body}</RichText>}
                </section>
              );
            })}
          </article>
        </div>
      ) : (
        <article className="vault-prose">
          <RichText>{profile.markdown}</RichText>
        </article>
      )}
    </div>
  );
}
