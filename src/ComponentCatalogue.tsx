import { t, getLocale } from './i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { TextLink } from '@openai/apps-sdk-ui/components/TextLink';
import { Search, ArrowRight, ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { PageHeading } from './components';
import {
  catalogueGroupFromHash,
  catalogueGroupAtScroll,
  normalizeCatalogueQuery,
} from './catalogue/catalogue-model.mjs';
import {
  CatalogueQuery,
  getGroups,
  getSpecs,
  matches,
  type GroupId,
} from './catalogue/catalogueSpecs';
import { Foundations, Controls, Navigation, Feedback, Motion } from './catalogue/CoreSections';
import { BusinessPatternsSection } from './catalogue/BusinessPatternsSection';
import type { Appearance } from './appearance';
import './catalogue.css';

export function ComponentCatalogue({ appearance }: { appearance?: Partial<Appearance> }) {
  const groups = getGroups(),
    specs = getSpecs();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<GroupId | null>(
    () =>
      catalogueGroupFromHash(
        location.hash,
        getGroups().map(group => group.id),
      ) || 'foundations',
  );
  const [revision, setRevision] = useState(0);
  const [destination, setDestination] = useState<{ id: GroupId; initial: boolean } | null>(null);
  const catalogueRef = useRef<HTMLDivElement>(null);
  const locale = getLocale();
  const resultCount = specs.filter(spec => matches(spec, query)).length;

  const requestNavigation = useCallback((id: GroupId, initial = false) => {
    // A direct section link must also work when the current filter hides it.
    setQuery(current =>
      getSpecs().some(spec => spec[1] === id && matches(spec, current)) ? current : '',
    );
    setActive(id);
    setDestination({ id, initial });
  }, []);

  useEffect(() => {
    const followHash = (initial = false) => {
      const id = catalogueGroupFromHash(
        location.hash,
        getGroups().map(group => group.id),
      );
      if (id) requestNavigation(id, initial);
    };
    followHash(true);
    const onHashChange = () => followHash();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [requestNavigation]);

  useEffect(() => {
    if (!destination) return;
    const frame = requestAnimationFrame(() => {
      const heading = catalogueRef.current?.querySelector<HTMLElement>(
        `#ui-heading-${destination.id}`,
      );
      if (heading) {
        const reduced =
          document.documentElement.dataset.motion === 'reduced' ||
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        heading.scrollIntoView({
          block: 'start',
          behavior: destination.initial || reduced ? 'auto' : 'smooth',
        });
        heading.focus({ preventScroll: true });
      }
      setDestination(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [destination]);

  useEffect(() => {
    const catalogue = catalogueRef.current;
    if (!catalogue) return;
    const viewport = catalogue.closest<HTMLElement>('.main-workspace');
    const scrollTarget = viewport || window;
    let frame = 0;
    const update = () => {
      frame = 0;
      const headings = getGroups().flatMap(group => {
        const heading = catalogue.querySelector<HTMLElement>(`#ui-heading-${group.id}`);
        return heading ? [{ id: group.id, top: heading.getBoundingClientRect().top }] : [];
      });
      const readingLine = Math.max(0, viewport?.getBoundingClientRect().top || 0) + 32;
      setActive(catalogueGroupAtScroll(headings, readingLine) || null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    scrollTarget.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(catalogue);
    schedule();
    return () => {
      scrollTarget.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [query, revision, locale]);

  return (
    <div className="page-content ui-catalogue" ref={catalogueRef}>
      <PageHeading
        title={t('界面规范', 'UI guidelines')}
        description={t(
          '一套让理解、操作与反馈保持一致的界面语言。',
          'A consistent language for content, controls, and feedback.',
        )}
        action={
          <Button
            color="secondary"
            variant="outline"
            size="lg"
            onClick={() => {
              setRevision(value => value + 1);
              setQuery('');
            }}
          >
            {t('重置演示', 'Reset demos')}
          </Button>
        }
      />
      <div className="ui-catalogue-intro">
        <p>
          {t(
            `${specs.length} 项交互示例，操作仅在本页生效。`,
            `${specs.length} interactive examples. Changes stay on this page.`,
          )}
        </p>
        <ButtonLink as="a" href="#graph-lab" color="secondary" variant="outline" size="sm">
          {t('关系图演示', 'Graph demo')}
          <ArrowRight />
        </ButtonLink>
      </div>
      <CatalogueQuery value={query}>
        <div className="ui-catalogue-layout">
          <aside
            className="ui-catalogue-nav"
            aria-label={t('界面规范分类', 'UI guideline categories')}
          >
            <Input
              aria-label={t('查找组件或模式', 'Find a component or pattern')}
              size="lg"
              variant="soft"
              startAdornment={<Search />}
              placeholder={t('查找组件', 'Find components')}
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
            <nav>
              {groups.map(group => {
                const count = specs.filter(
                  spec => spec[1] === group.id && matches(spec, query),
                ).length;
                const href = `#components/${group.id}`;
                return (
                  <TextLink
                    key={group.id}
                    as="a"
                    href={href}
                    underline={false}
                    className={active === group.id ? 'is-active' : ''}
                    aria-current={active === group.id ? 'location' : undefined}
                    aria-disabled={!count}
                    onClick={event => {
                      if (!count) {
                        event.preventDefault();
                        return;
                      }
                      if (
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey &&
                        location.hash === href
                      ) {
                        event.preventDefault();
                        requestNavigation(group.id);
                      }
                    }}
                  >
                    <span>{group.title}</span>
                    <small>{count}</small>
                  </TextLink>
                );
              })}
            </nav>
            <details className="ui-catalogue-about">
              <summary>
                {t('组件与演示说明', 'About these examples')}
                <ChevronDown />
              </summary>
              <p>
                {t(
                  '页面复用应用实际组件与官方 Apps SDK UI，所有交互均在当前页面内独立演示。',
                  'Uses the app’s real components and official Apps SDK UI; all interactions stay local to this page.',
                )}
              </p>
              <p>
                {t(
                  '悬停查看反馈，按 Tab 检查焦点。明暗主题跟随应用设置。',
                  'Hover to inspect feedback and press Tab to check focus. The theme follows app settings.',
                )}
              </p>
            </details>
          </aside>
          <div className="ui-catalogue-content" key={`${revision}-${getLocale()}`}>
            {normalizeCatalogueQuery(query) && (
              <div className="ui-search-result" role="status">
                {t(`找到 ${resultCount} 项匹配`, `${resultCount} matches`)}
                <Button color="secondary" variant="ghost" size="sm" onClick={() => setQuery('')}>
                  {t('清除搜索', 'Clear search')}
                </Button>
              </div>
            )}
            {resultCount ? (
              <>
                <Foundations />
                <Controls />
                <Navigation />
                <Feedback />
                <Motion />
                <BusinessPatternsSection appearance={appearance} />
              </>
            ) : (
              <EmptyMessage fill="none">
                <EmptyMessage.Icon>
                  <Search />
                </EmptyMessage.Icon>
                <EmptyMessage.Title>
                  {t('没有找到对应模式', 'No matching patterns')}
                </EmptyMessage.Title>
                <EmptyMessage.Description>
                  {t(
                    '试试“输入”“审批”或组件英文名。',
                    'Try “input”, “approval”, or a component name.',
                  )}
                </EmptyMessage.Description>
                <EmptyMessage.ActionRow>
                  <Button color="secondary" variant="outline" onClick={() => setQuery('')}>
                    {t('查看全部', 'View all')}
                  </Button>
                </EmptyMessage.ActionRow>
              </EmptyMessage>
            )}
          </div>
        </div>
      </CatalogueQuery>
    </div>
  );
}
