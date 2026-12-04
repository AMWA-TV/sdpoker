/* Copyright (C) 2026 Advanced Media Workflow Association

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
*/

import type { ValidationOptions } from '../validation/types';
import type { LinkTarget } from './link';

export type InputSource = 'paste' | 'file' | 'example' | 'url' | 'link' | 'manual';

export interface SDPDocument {
  source: InputSource;
  name?: string;
  // Repository path of an example or test fixture
  path?: string;
  // The file, example, fetched SDP or SDP from a link as read, before the editor normalises its line endings
  originalText?: string;
  // False when the line endings of originalText are not those of a file, as for SDP from a link to edited SDP
  originalEndings?: boolean;
  editorText: string;
  modified: boolean;
}

export const emptyDocument: SDPDocument = { source: 'manual', editorText: '', modified: false };

export function openOriginal(
  source: 'file' | 'example' | 'url' | 'link',
  name: string,
  text: string,
  path?: string,
  originalEndings = true,
): SDPDocument {
  return { source, name, path, originalText: text, originalEndings, editorText: text, modified: false };
}

export function applyEdit(document: SDPDocument, editorText: string, paste: boolean): SDPDocument {
  if (paste && document.editorText === '') {
    return { source: 'paste', editorText, modified: false };
  }
  return { ...document, editorText, modified: true };
}

export function reset(document: SDPDocument): SDPDocument {
  return document.originalText !== undefined
    ? { ...document, editorText: document.originalText, modified: false }
    : document;
}

// The URL, which may be relative to the page, that opens an unmodified example or fetched SDP file again
export function documentUrl(document: SDPDocument): string | undefined {
  if (document.modified) {
    return undefined;
  }
  return document.source === 'example' ? `sdp/${document.path}` : document.source === 'url' ? document.name : undefined;
}

// The original line endings are known only for an unmodified file, example, fetched SDP or SDP from a link
export function lineEndingsAvailable(document: SDPDocument): boolean {
  return document.originalText !== undefined && document.originalEndings !== false && !document.modified;
}

// A link opens an unmodified example or fetched SDP file from its URL, and anything else from the SDP itself
export function linkTarget(document: SDPDocument): LinkTarget | undefined {
  const url = documentUrl(document);
  if (url !== undefined) {
    return { url };
  }
  if (document.editorText === '') {
    return undefined;
  }
  return lineEndingsAvailable(document)
    ? { sdp: document.originalText!, originalEndings: true }
    : { sdp: document.editorText, originalEndings: false };
}

export function validationInput(document: SDPDocument, options: ValidationOptions) {
  const original = lineEndingsAvailable(document);
  return {
    text: original ? document.originalText! : document.editorText,
    options: { ...options, checkEndings: original && options.checkEndings },
  };
}
