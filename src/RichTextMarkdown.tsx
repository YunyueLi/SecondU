import type React from 'react';
import { Markdown } from '@openai/apps-sdk-ui/components/Markdown';
import { TextLink } from '@openai/apps-sdk-ui/components/TextLink';
import { LinkChip } from './composer/LinkChip';
import { remarkHitherLinks } from './composer/remarkLinks';
import { t } from './i18n';

const contentComponents = {
  a: ({ href, children }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <LinkChip href={href}>{children}</LinkChip>
  ),
  table: ({ children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="rich-table-wrap">
      <table {...props}>{children}</table>
    </div>
  ),
  img: ({ src, alt }: React.ImgHTMLAttributes<HTMLImageElement>) => (
    <TextLink
      as="a"
      href={typeof src === 'string' ? src : undefined}
      target="_blank"
      rel="noopener noreferrer"
    >
      {alt || t('查看图片', 'View image')}
    </TextLink>
  ),
};

export default function RichTextMarkdown({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <Markdown
      className={`rich-text ${className || ''}`}
      components={contentComponents}
      remarkPlugins={[remarkHitherLinks]}
    >
      {children}
    </Markdown>
  );
}
