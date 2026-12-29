import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Document, X } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultDocumentContent } from '../../../shared/contracts';
import { Busy, ErrorNotice } from '../../components';
import { RichText } from '../../RichText';
import { t } from '../../i18n';
import { twinVaultApi } from './useTwinVault';
import { useVaultRedact } from './VaultRedactContext';
import './VaultStyles.css';

export function VaultDocumentModal({
  docPath,
  onClose,
}: {
  docPath: string | null;
  onClose: () => void;
}) {
  const { redacted } = useVaultRedact();
  const [doc, setDoc] = useState<TwinVaultDocumentContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!docPath) {
      setDoc(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .readDocument(docPath, 0, 400, redacted)
      .then(res => {
        if (active) setDoc(res);
      })
      .catch(err => {
        if (active)
          setError(
            err instanceof Error ? err.message : t('文档读取失败', 'Failed to read document'),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [docPath, redacted]);

  useEffect(() => {
    if (!docPath) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [docPath, onClose]);

  if (!docPath || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="vault-doc-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={doc?.title || docPath}
      onClick={onClose}
    >
      <div className="vault-doc-sheet" onClick={e => e.stopPropagation()}>
        <header className="vault-doc-header">
          <div className="vault-doc-heading">
            <Document />
            <div>
              <h2>
                {doc?.title ||
                  (redacted ? t('已脱敏文档', 'Redacted document') : docPath.split('/').pop())}
              </h2>
              <small>{redacted ? doc?.category || t('脱敏视图', 'Redacted view') : docPath}</small>
            </div>
          </div>
          <button
            type="button"
            className="vault-icon-pill"
            aria-label={t('关闭文档', 'Close document')}
            onClick={onClose}
          >
            <X />
          </button>
        </header>
        <div className="vault-doc-body">
          {loading ? (
            <Busy label={t('正在读取文档', 'Reading document')} />
          ) : error ? (
            <ErrorNotice error={error} />
          ) : doc ? (
            <div className="vault-prose">
              <RichText>{doc.content}</RichText>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
