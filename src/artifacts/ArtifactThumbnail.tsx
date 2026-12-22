import { useMemo } from 'react';
import {
  Code,
  Document,
  FileImage,
  FileSpreadsheet,
  Globe,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Artifact } from '../../shared/contracts';
import { artifactFormat, embeddedFileByteLength, type ArtifactFormat } from './format.mjs';
import './artifacts.css';

export type ArtifactInput = Pick<Artifact, 'name'> &
  Partial<Pick<Artifact, 'id' | 'version' | 'type' | 'content'>>;

export function ArtifactIcon({ format }: { format: ArtifactFormat }) {
  const Icon =
    format.kind === 'table' || format.label === 'XLSX' || format.label === 'XLS'
      ? FileSpreadsheet
      : ['image', 'svg'].includes(format.kind)
        ? FileImage
        : format.kind === 'html'
          ? Globe
          : format.kind === 'code'
            ? Code
            : Document;
  return <Icon />;
}

export function ArtifactThumbnail({
  artifact,
  large = false,
}: {
  artifact: ArtifactInput;
  large?: boolean;
}) {
  const format = artifactFormat(artifact);
  const content = artifact.content || '';
  const hasImage = useMemo(
    () => format.kind === 'image' && embeddedFileByteLength(content, format.mime) !== undefined,
    [content, format.kind, format.mime],
  );
  return (
    <span
      className={`artifact-thumbnail ${large ? 'is-large' : ''}`}
      data-kind={format.kind}
      aria-hidden="true"
    >
      {hasImage ? (
        <img src={content.trim()} alt="" loading="lazy" />
      ) : (
        <>
          <ArtifactIcon format={format} />
          {large && (
            <span className="artifact-thumbnail-lines">
              {format.editable
                ? content
                    .replace(/<[^>]*>/g, '')
                    .replace(/[#*>`]/g, '')
                    .slice(0, 240)
                : format.label}
            </span>
          )}
        </>
      )}
      {large && <span className="artifact-thumbnail-format">{format.label}</span>}
    </span>
  );
}
