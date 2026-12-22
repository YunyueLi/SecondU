import brand from '../shared/brand.json' with { type: 'json' };
import { lstatSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { HttpError, id, now } from './store.mjs';
import { addEvent } from './domain.mjs';
import { workspaceFiles, sensitiveWorkspaceContent } from './workspace-files.mjs';
import {
  artifactContentMetadata,
  binaryArtifactMime,
  encodeBinaryArtifact,
  BINARY_ARTIFACT_LIMIT,
  ARTIFACT_COLLECTION_LIMIT,
} from './artifact-content.mjs';
import { officeType, officeInspectionContent } from './office-content.mjs';

export function saveArtifact(
  runner,
  taskId,
  name,
  content,
  author = `${brand.name}`,
  expectedVersion,
  { pending = false, origin = 'workspace' } = {},
) {
  const task = runner.store.require('tasks', taskId);
  const old = (task.artifactIds ?? [])
    .map(aid => runner.store.get('artifacts', aid))
    .find(a => a && a.taskId === taskId && a.name === name);
  const stamp = now(),
    version = (old?.version ?? 0) + 1;
  if (expectedVersion !== undefined && (old?.version ?? 0) !== expectedVersion) {
    throw new HttpError(
      409,
      `${name} 在本轮执行期间已被修改。已保留用户版本，请检查后继续。`,
      'version_conflict',
    );
  }
  const metadata = artifactContentMetadata(name, content);
  const artifact = {
    classification: 'artifact',
    origin: { kind: author === '用户' ? 'user' : origin },
    id: old?.id ?? id('artifact'),
    taskId,
    name,
    type: name.endsWith('.html') ? 'html' : name.endsWith('.md') ? 'markdown' : 'text',
    content,
    ...metadata,
    version,
    versions: [
      ...(old?.versions ?? []),
      { version, content, ...metadata, createdAt: stamp, author },
    ],
    updatedAt: stamp,
    reviewStatus: pending ? 'pending' : 'ready',
  };
  if (artifact.origin.kind === 'workspace') {
    runner.store.put('artifacts', artifact);
  } else {
    if (
      !old &&
      runner.store.require('tasks', taskId).projectId &&
      existsSync(runner.store.artifactPath(artifact))
    ) {
      throw new HttpError(409, '项目中已有同名文件，请更换文件名，避免覆盖。', 'file_exists');
    }
    runner.store.writeArtifact(artifact);
  }
  runner.mutate(taskId, t => {
    if (!t.artifactIds.includes(artifact.id)) t.artifactIds.push(artifact.id);
    addEvent(
      t,
      pending ? 'artifact_pending' : 'artifact_saved',
      pending ? `待验收产物：${name}` : `已保存 ${name}`,
      `版本 ${version}，${author}${pending ? '，本轮未成功完成，内容可能不完整。' : ''}`,
    );
  });
  return artifact;
}

export function collectWorkspace(
  runner,
  taskId,
  versions,
  { pending = false, exclude = [], baseline } = {},
) {
  const task = runner.store.require('tasks', taskId),
    workspace = runner.store.taskWorkspace(taskId),
    project = !!task.projectId;
  if (project && (!baseline || !baseline.complete)) {
    runner.event(
      taskId,
      'artifact_collection_warning',
      '项目文件未自动收录',
      '执行前目录快照不完整。项目文件仍在原位置，请在项目中检查；未把既有文件误当成新成果。',
    );
    return { count: 0, bytes: 0, skipped: 0 };
  }
  const scan = workspaceFiles(workspace, { recursive: project }),
    artifactIds = [];
  const existingByName = new Map();
  for (const aid of task.artifactIds ?? []) {
    const artifact = runner.store.get('artifacts', aid);
    if (artifact && artifact.taskId === taskId) existingByName.set(artifact.name, artifact);
  }
  let count = 0,
    bytes = 0,
    textBytes = 0,
    skipped = 0;
  for (const [name, metadata] of scan.files) {
    if (
      exclude.includes(name) ||
      (project && baseline.files.get(name)?.fingerprint === metadata.fingerprint)
    )
      continue;
    const file = path.join(workspace, name),
      binary = !!binaryArtifactMime(name);
    let stat, buffer;
    try {
      stat = lstatSync(file);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        skipped++;
        continue;
      }
      throw error;
    }
    if (
      stat.isSymbolicLink() ||
      !stat.isFile() ||
      stat.size > (binary ? BINARY_ARTIFACT_LIMIT : 1024 * 1024) ||
      count >= 50 ||
      bytes + stat.size > ARTIFACT_COLLECTION_LIMIT ||
      (!binary && textBytes + stat.size > 5 * 1024 * 1024)
    ) {
      skipped++;
      continue;
    }
    try {
      buffer = readFileSync(file);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        skipped++;
        continue;
      }
      throw error;
    }
    let content;
    try {
      if (binary) content = encodeBinaryArtifact(name, buffer).content;
      else {
        if (buffer.includes(0)) throw new Error('binary');
        content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
      }
    } catch {
      skipped++;
      continue;
    }
    const inspect = officeType(name)
      ? officeInspectionContent(name, buffer)
      : [binary ? buffer.toString('utf8') : content];
    const secrets = Object.values(runner.store.getKeys());
    if (inspect.some(value => sensitiveWorkspaceContent(value, secrets))) {
      skipped++;
      continue;
    }
    const existing = existingByName.get(name);
    if (existing?.content === content) {
      if (
        pending &&
        existing.version > (versions.get(name) ?? 0) &&
        existing.versions.at(-1)?.author !== '用户'
      ) {
        const updated = { ...existing, reviewStatus: 'pending' };
        runner.store.put('artifacts', updated);
        existingByName.set(name, updated);
        runner.event(
          taskId,
          'artifact_pending',
          `待验收产物：${name}`,
          '文件已保存，但本轮未成功完成，请核对完整性。',
        );
      }
      continue;
    }
    if (existing && existing.version !== (versions.get(name) ?? 0)) {
      if (!project) runner.store.writeArtifact(existing);
      runner.event(
        taskId,
        'artifact_conflict',
        `已保留用户版本：${name}`,
        '本轮文件与已记录的新版本冲突，没有替换记录。项目原文件保留，请核对。',
      );
      continue;
    }
    const saved = runner.saveArtifact(
      taskId,
      name,
      content,
      pending ? '执行器（待验收）' : '执行器',
      versions.get(name) ?? 0,
      { pending },
    );
    existingByName.set(name, saved);
    artifactIds.push(saved.id);
    count++;
    bytes += stat.size;
    if (!binary) textBytes += stat.size;
  }
  if (skipped || !scan.complete) {
    runner.event(
      taskId,
      'artifact_collection_warning',
      '部分文件未自动收录',
      '部分文件含敏感字段、格式无效或超过收录限额；原文件保留在工作目录。',
    );
  }
  return { count, bytes, skipped, artifactIds };
}
