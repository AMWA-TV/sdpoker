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

import { describe, expect, it } from 'vitest';
import { linkSearch, parseLink } from '../../src/document/link';
import { defaultOptions } from '../../src/validation/defaults';

describe('links', () => {
  it('has the url and the options that differ from the defaults, in the order of the options panel', () => {
    const options = { ...defaultOptions, ipmx: true, checkEndings: true, should: true, noCopy: false };
    const search = linkSearch('https://sdp.example.com/a.sdp?x=1', options);
    expect(search).toBe('url=https%3A%2F%2Fsdp.example.com%2Fa.sdp%3Fx%3D1&should=1&checkEndings=1&noCopy=0&ipmx=1');
    expect(parseLink(search)).toEqual({ url: 'https://sdp.example.com/a.sdp?x=1', options, warnings: [] });
  });

  it('is empty for the default options and no SDP file', () => {
    expect(linkSearch(undefined, defaultOptions)).toBe('');
    expect(parseLink('')).toEqual({ url: undefined, options: defaultOptions, warnings: [] });
  });

  it('ignores unknown parameters and values other than 1 or 0', () => {
    const link = parseLink('?foo=1&should=true&ipmx&shaping=0');
    expect(link.options).toEqual({ ...defaultOptions, shaping: false });
    expect(link.warnings).toEqual([
      "'foo' is not a validation option that a link can set, so it is ignored.",
      "'should=true' is ignored, because the value of an option is 1 or 0.",
      "'ipmx=' is ignored, because the value of an option is 1 or 0.",
    ]);
  });

  it('uses the last value of a repeated option', () => {
    const link = parseLink('?should=1&should=0');
    expect(link.options.should).toBe(false);
    expect(link.warnings).toEqual(["'should' is given more than once, so the last value is used."]);
  });

  it('uses the last value of a repeated url', () => {
    const link = parseLink('?url=a.sdp&url=b.sdp');
    expect(link.url).toBe('b.sdp');
    expect(link.warnings).toEqual(["'url' is given more than once, so the last value is used."]);
  });

  it('sets neither of two options that cannot both be set, and none of the skips if all are set', () => {
    const link = parseLink('?useIP4=1&useIP6=1&multicast=1&skipRFC4566=1&skipRFC4570=1&skipST2110=1');
    expect(link.options).toEqual({ ...defaultOptions, multicast: true });
    expect(link.warnings).toEqual([
      "'useIP4' and 'useIP6' cannot both be 1, so neither is set.",
      "'skipRFC4566', 'skipRFC4570' and 'skipST2110' cannot all be 1, so none is set.",
    ]);
  });
});
