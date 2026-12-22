import { lazy, Suspense } from 'react';

const RichTextMarkdown = lazy(() => import('./RichTextMarkdown'));

export function RichText({ children, className }: { children: string; className?: string }) {
  return (
    <Suspense fallback={<div className={`rich-text ${className || ''}`}>{children}</div>}>
      <RichTextMarkdown className={className}>{children}</RichTextMarkdown>
    </Suspense>
  );
}
