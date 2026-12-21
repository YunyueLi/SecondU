import { useMemo } from 'react';
import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { PageNavigation, PageNavigationContext } from './components';
import { RelationshipGraph } from './cognition/RelationshipGraph';
import { getGraphFixture } from './cognition/graphFixture';
import { t, useLocale } from './i18n';

export function AppGraphLab() {
  const locale = useLocale();
  const graphFixture = useMemo(() => getGraphFixture(locale), [locale]);
  const summary = t(
    `${graphFixture.people.length} 位虚构人物，${graphFixture.relationships.length.toLocaleString()} 条关系，仅供交互体验`,
    `${graphFixture.people.length} fictional people and ${graphFixture.relationships.length.toLocaleString()} connections for interaction testing`,
  );

  return (
    <section className="graph-lab">
      <header>
        <PageNavigation />
        <ButtonLink as="a" href="#components" color="secondary" variant="ghost" size="sm">
          {t('返回组件目录', 'Back to components')}
        </ButtonLink>
        <span>{summary}</span>
      </header>
      <p className="graph-lab-caption">{summary}</p>
      <PageNavigationContext.Provider value={null}>
        <RelationshipGraph
          data={graphFixture}
          refs={() => null}
          onRefresh={async () => {}}
          readOnly
        />
      </PageNavigationContext.Provider>
    </section>
  );
}
