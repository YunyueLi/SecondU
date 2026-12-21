import { useEffect, useState } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Download, Hamburger } from '@openai/apps-sdk-ui/components/Icon';
import { useSiteLanguage } from './site-language';
import { openProductRoute } from './product-navigation';
import review from '../../docs/review.json';
import './site-header.css';

const desktopDownload = `https://github.com/YunyueLi/SecondU/releases/download/${review.latestRelease.version}/SecondU-${review.latestRelease.version}-macos-arm64.zip`;

const sectionIds = ['experience', 'capabilities', 'future', 'benchmark', 'build'];

function GitHubMark() {
  return (
    <svg
      className="site-masthead-octocat"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export default function SiteHeader() {
  const { t } = useSiteLanguage();
  const [scrolled, setScrolled] = useState(() => window.scrollY > 16);
  const [activeSection, setActiveSection] = useState('');
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 16);
    window.addEventListener('scroll', update, { passive: true });
    update();
    return () => window.removeEventListener('scroll', update);
  }, []);
  useEffect(() => {
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const active = sectionIds.filter(id => visible.has(id)).at(-1);
        if (active) setActiveSection(active);
        else if (window.scrollY < 200) setActiveSection('');
      },
      { rootMargin: '-90px 0px -45% 0px' },
    );
    for (const id of sectionIds) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    const clearAtTop = () => {
      if (window.scrollY < 200) setActiveSection('');
    };
    window.addEventListener('scroll', clearAtTop, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', clearAtTop);
    };
  }, []);
  const links = [
    { href: '#experience', label: t('体验产品', 'Experience') },
    { href: '#capabilities', label: t('产品能力', 'Capabilities') },
    { href: '#future', label: t('未来方向', 'Future directions') },
    { href: '#benchmark', label: t('评测', 'Benchmark') },
    { href: '#build', label: t('开发进展', 'Development') },
  ];
  return (
    <header className={`site-masthead${scrolled ? ' is-scrolled' : ''}`}>
      <span className="site-masthead-glass" aria-hidden="true" />
      <div className="site-masthead-in">
        <a className="site-brand" href="#" aria-label={t('SecondU 首页', 'SecondU home')}>
          <img src="./assets/secondu-mark.svg" alt="" />
          <img src="./assets/secondu-wordmark.svg" alt="SecondU" />
        </a>
        <nav className="site-masthead-links" aria-label={t('网站导航', 'Website navigation')}>
          {links.map(link => (
            <a
              key={link.href}
              href={link.href}
              aria-current={activeSection === link.href.slice(1) ? 'location' : undefined}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="site-masthead-tools">
          <a
            className="site-masthead-github"
            href="https://github.com/YunyueLi/SecondU"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub"
            title="GitHub"
          >
            <GitHubMark />
          </a>
          <ButtonLink
            as="a"
            className="site-masthead-download"
            href={desktopDownload}
            color="secondary"
            variant="ghost"
            pill={false}
            uniform
            size="md"
            aria-label={t('下载 SecondU macOS 版', 'Download SecondU for macOS')}
            title={t('下载 macOS 版（Apple 芯片）', 'Download for macOS (Apple silicon)')}
          >
            <Download />
          </ButtonLink>
          <button
            type="button"
            className="site-masthead-try"
            onClick={event => openProductRoute('assistant', event.currentTarget)}
          >
            {t('体验 SecondU', 'Try SecondU')}
          </button>
          <div className="site-masthead-mobile">
            <Menu>
              <Menu.Trigger>
                <Button
                  uniform
                  pill={false}
                  color="secondary"
                  variant="ghost"
                  size="md"
                  aria-label={t('打开网站导航', 'Open website navigation')}
                >
                  <Hamburger />
                </Button>
              </Menu.Trigger>
              <Menu.Content align="end" minWidth={240}>
                <div className="site-masthead-menu">
                  {links.map(link => (
                    <Menu.Link
                      as="a"
                      href={link.href}
                      key={link.href}
                      aria-current={activeSection === link.href.slice(1) ? 'location' : undefined}
                    >
                      {link.label}
                    </Menu.Link>
                  ))}
                  <Menu.Separator />
                  <Menu.Link as="a" href={desktopDownload}>
                    <Download />
                    {t('下载桌面版', 'Download for desktop')}
                  </Menu.Link>
                  <Menu.Link
                    as="a"
                    href="https://github.com/YunyueLi/SecondU"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <GitHubMark />
                    GitHub
                  </Menu.Link>
                </div>
              </Menu.Content>
            </Menu>
          </div>
        </div>
      </div>
    </header>
  );
}
