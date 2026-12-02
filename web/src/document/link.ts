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

import { defaultOptions } from '../validation/defaults';
import { exclusive, optionGroups, skips } from '../validation/optionInfo';
import type { ValidationOptions } from '../validation/types';

// The options that the parameters of a link can set, in the order of the options panel
const linkOptions = optionGroups.flatMap(({ options }) => options.map(({ key }) => key));

// The SDP that a link opens: the URL of an SDP file, or the SDP itself
// originalEndings is false when the line endings of the SDP are not those of a file,
// for example after an edit, so that the application that opens the link does not check them
export type LinkTarget = { url: string } | { sdp: string; originalEndings: boolean };

export interface Link {
  // The 'url' parameter, as given
  url?: string;
  // The SDP decoded from the 'sdp' parameter
  sdp?: string;
  originalEndings: boolean;
  options: ValidationOptions;
  // Why parameters were ignored or options were not set
  warnings: string[];
}

// URL-safe base64 of the UTF-8 bytes, without padding, as in RFC 4648 Section 5,
// so that the line endings are kept and the value needs no percent-encoding
export function encodeSdp(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function decodeSdp(value: string): string | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) {
    return undefined;
  }
  try {
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

// The parameters of a link are those of the query, then those of the fragment,
// so a parameter in the fragment overrides the same parameter in the query
export function parseLink(search: string, hash = ''): Link {
  const params = new URLSearchParams(search);
  new URLSearchParams(hash.replace(/^#/, '')).forEach((value, name) => params.append(name, value));
  const options = { ...defaultOptions };
  const warnings: string[] = [];
  const lastValue = (name: string) => {
    const values = params.getAll(name);
    if (values.length > 1) {
      warnings.push(`'${name}' is given more than once, so the last value is used.`);
    }
    return values.at(-1);
  };
  for (const name of new Set(params.keys())) {
    if (['url', 'sdp', 'originalEndings'].includes(name)) {
      continue;
    }
    const key = linkOptions.find((option) => option === name);
    if (!key) {
      warnings.push(`'${name}' is not a validation option that a link can set, so it is ignored.`);
      continue;
    }
    const value = lastValue(name);
    if (value === '1' || value === '0') {
      options[key] = value === '1';
    } else {
      warnings.push(`'${name}=${value}' is ignored, because the value of an option is 1 or 0.`);
    }
  }
  for (const [a, b] of exclusive) {
    if (options[a] && options[b]) {
      options[a] = options[b] = false;
      warnings.push(`'${a}' and '${b}' cannot both be 1, so neither is set.`);
    }
  }
  if (skips.every((skip) => options[skip])) {
    skips.forEach((skip) => (options[skip] = false));
    const names = skips.map((skip) => `'${skip}'`);
    warnings.push(
      `${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${names.at(-1)} cannot all be 1, so none is set.`,
    );
  }
  let url = params.has('url') ? lastValue('url') : undefined;
  let sdp: string | undefined;
  if (params.has('sdp')) {
    sdp = decodeSdp(lastValue('sdp')!);
    if (sdp === undefined) {
      warnings.push("'sdp' is ignored, because it is not URL-safe base64 of UTF-8 text.");
    } else if (url !== undefined) {
      warnings.push("'url' is ignored, because 'sdp' is given.");
      url = undefined;
    }
  }
  let originalEndings = true;
  if (params.has('originalEndings')) {
    const value = lastValue('originalEndings');
    if (sdp === undefined) {
      warnings.push("'originalEndings' is ignored, because it is used only with 'sdp'.");
    } else if (value === '1' || value === '0') {
      originalEndings = value === '1';
    } else {
      warnings.push(`'originalEndings=${value}' is ignored, because its value is 1 or 0.`);
    }
  }
  return { url, sdp, originalEndings, options, warnings };
}

// The parameters of a link to the SDP, if there is any, with the options that differ from the defaults
export function linkParameters(target: LinkTarget | undefined, options: ValidationOptions): string {
  const params = new URLSearchParams();
  if (target && 'url' in target) {
    params.set('url', target.url);
  } else if (target) {
    params.set('sdp', encodeSdp(target.sdp));
    if (!target.originalEndings) {
      params.set('originalEndings', '0');
    }
  }
  for (const key of linkOptions) {
    if (options[key] !== defaultOptions[key]) {
      params.set(key, options[key] ? '1' : '0');
    }
  }
  return params.toString();
}
