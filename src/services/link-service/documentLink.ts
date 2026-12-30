/**
 * Resolve a Markdown inline link destination into something the desktop app
 * can act on: a local document, an external URL, or an unsupported target
 * that should surface an explicit error instead of failing silently.
 *
 * Relative destinations are resolved against the directory of the document
 * that contains the link, which is the Markdown-native behaviour and is what
 * index/README documents rely on.
 */

import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export const LINKABLE_DOCUMENT_EXTENSIONS = ['md', 'markdown', 'mdown', 'txt'] as const;

export type ResolvedDocumentLink =
  | { kind: 'local'; path: string; anchor: string | null }
  | { kind: 'external'; url: string; anchor: string | null }
  | { kind: 'invalid'; reason: string };

const EXTERNAL_PROTOCOL = /^(?:https?:|mailto:|tel:|ftp:|file:)/i;
const WINDOWS_DRIVE = /^[a-zA-Z]:[\\/]/;
const UNC_PREFIX = /^(?:\\\\|\/\/)/;

function decodeDestination(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // Keep the raw value when it contains an invalid percent escape.
    return value;
  }
}

function parentDirOf(filePath: string): string {
  const separator = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return separator > 0 ? filePath.slice(0, separator) : '';
}

function normalizeRelativePath(baseDir: string, relative: string): string {
  const separator = baseDir.includes('\\') ? '\\' : '/';
  const stack = baseDir.split(/[\\/]+/);

  for (const part of relative.split(/[\\/]+/)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      // Never walk past a drive letter or the filesystem root.
      if (stack.length > 1) stack.pop();
      continue;
    }
    stack.push(part);
  }

  return stack.join(separator);
}

function fileNameOf(path: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return separator >= 0 ? path.slice(separator + 1) : path;
}

/** Whether the last path segment already carries a file extension. */
export function hasFileExtension(path: string): boolean {
  const name = fileNameOf(path);
  return name.lastIndexOf('.') > 0;
}

function hasDocumentExtension(path: string): boolean {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return false;
  const extension = name.slice(dot + 1).toLowerCase();
  return (LINKABLE_DOCUMENT_EXTENSIONS as readonly string[]).includes(extension);
}

export function resolveDocumentLink(
  href: string,
  sourceFilePath: string | null,
  language: Language = 'zh-CN',
): ResolvedDocumentLink {
  const trimmed = href.trim();
  if (!trimmed) {
    return { kind: 'invalid', reason: translate(language, 'health.linkReason.empty') };
  }

  // Markdown allows wrapping a destination that contains spaces in <...>.
  let destination = trimmed;
  if (destination.startsWith('<') && destination.endsWith('>')) {
    destination = destination.slice(1, -1);
  }

  let anchor: string | null = null;
  const hashIndex = destination.indexOf('#');
  if (hashIndex >= 0) {
    anchor = decodeDestination(destination.slice(hashIndex + 1)) || null;
    destination = destination.slice(0, hashIndex);
  }

  const decoded = decodeDestination(destination.trim());
  if (!decoded) {
    return anchor
      ? { kind: 'local', path: sourceFilePath ?? '', anchor }
      : { kind: 'invalid', reason: translate(language, 'health.linkReason.empty') };
  }

  if (EXTERNAL_PROTOCOL.test(decoded)) {
    return { kind: 'external', url: decoded, anchor };
  }

  // A Windows drive letter is not a URL scheme. Everything else that looks
  // like a scheme is not safe to guess as a local path.
  if (!WINDOWS_DRIVE.test(decoded) && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) {
    return {
      kind: 'invalid',
      reason: translate(language, 'health.linkReason.unsupportedProtocol', {
        protocol: decoded.slice(0, decoded.indexOf(':') + 1),
      }),
    };
  }

  let localPath: string;
  if (WINDOWS_DRIVE.test(decoded) || UNC_PREFIX.test(decoded) || decoded.startsWith('/')) {
    localPath = decoded.replace(/\//g, UNC_PREFIX.test(decoded) ? '\\' : '/');
    if (WINDOWS_DRIVE.test(localPath)) {
      localPath = localPath.replace(/\//g, '\\');
    }
  } else {
    const baseDir = sourceFilePath ? parentDirOf(sourceFilePath) : '';
    if (!baseDir) {
      return { kind: 'invalid', reason: translate(language, 'health.linkReason.unsavedDocument') };
    }
    localPath = normalizeRelativePath(baseDir, decoded);
  }

  // A bare name (no extension) is kept as a local candidate so callers can
  // retry with `.md`; an explicit non-document extension is rejected.
  const fileName = fileNameOf(localPath);
  if (fileName.includes('.') && !hasDocumentExtension(localPath)) {
    return {
      kind: 'invalid',
      reason: translate(language, 'health.linkReason.unsupportedType', { path: localPath }),
    };
  }

  return { kind: 'local', path: localPath, anchor };
}
