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

// The options that the query parameters of a link can set, in the order of the options panel
const linkOptions = optionGroups.flatMap(({ options }) => options.map(({ key }) => key));

export interface Link {
  // The 'url' query parameter, as given
  url?: string;
  options: ValidationOptions;
  // Why query parameters were ignored or options were not set
  warnings: string[];
}

export function parseLink(search: string): Link {
  const params = new URLSearchParams(search);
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
    if (name === 'url') {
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
  const url = params.has('url') ? lastValue('url') : undefined;
  return { url, options, warnings };
}

// The query string of the link to the SDP file at url, if there is one, with the options that differ from the defaults
export function linkSearch(url: string | undefined, options: ValidationOptions): string {
  const params = new URLSearchParams();
  if (url !== undefined) {
    params.set('url', url);
  }
  for (const key of linkOptions) {
    if (options[key] !== defaultOptions[key]) {
      params.set(key, options[key] ? '1' : '0');
    }
  }
  return params.toString();
}
