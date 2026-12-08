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
import { decodeSdp, encodeSdp, linkParameters, parseLink } from '../../src/document/link';
import { defaultOptions } from '../../src/validation/defaults';

describe('links', () => {
  it('has the url and the options that differ from the defaults, in the order of the options panel', () => {
    const options = { ...defaultOptions, ipmx: true, checkEndings: true, should: true, noCopy: false };
    const parameters = linkParameters({ url: 'https://sdp.example.com/a.sdp?x=1' }, options);
    expect(parameters).toBe(
      'url=https%3A%2F%2Fsdp.example.com%2Fa.sdp%3Fx%3D1&should=1&checkEndings=1&noCopy=0&ipmx=1',
    );
    expect(parseLink('', `#${parameters}`)).toEqual({
      url: 'https://sdp.example.com/a.sdp?x=1',
      sdp: undefined,
      originalEndings: true,
      options,
      warnings: [],
    });
  });

  it('is empty for the default options and no SDP file', () => {
    expect(linkParameters(undefined, defaultOptions)).toBe('');
    expect(parseLink('')).toEqual({
      url: undefined,
      sdp: undefined,
      originalEndings: true,
      options: defaultOptions,
      warnings: [],
    });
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

  it('reads the query, then the fragment, so the fragment overrides the query', () => {
    const link = parseLink('?url=a.sdp&should=1&noCopy=0', '#should=0');
    expect(link.url).toBe('a.sdp');
    expect(link.options).toEqual({ ...defaultOptions, noCopy: false });
    expect(link.warnings).toEqual(["'should' is given more than once, so the last value is used."]);
  });

  it('has the SDP itself, and whether its line endings are the original ones', () => {
    const sdp = 'v=0\r\ns=Caf\u00e9 \u{1f3a5}\r\n';
    for (const originalEndings of [true, false]) {
      const parameters = linkParameters({ sdp, originalEndings }, { ...defaultOptions, should: true });
      expect(parameters).toBe(`sdp=${encodeSdp(sdp)}${originalEndings ? '' : '&originalEndings=0'}&should=1`);
      expect(parseLink('', `#${parameters}`)).toEqual({
        url: undefined,
        sdp,
        originalEndings,
        options: { ...defaultOptions, should: true },
        warnings: [],
      });
    }
  });

  it('encodes the SDP as URL-safe base64 without padding, keeping its line endings', () => {
    for (const sdp of ['v=0\r\n', 'v=0\n', 'v=0\r', '\u00ff\u00fe\u00fd>?', '']) {
      const value = encodeSdp(sdp);
      expect(value).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(decodeSdp(value)).toBe(sdp);
    }
    expect(encodeSdp('v=0\r\n')).toBe('dj0wDQo');
  });

  it('ignores an sdp parameter that is not URL-safe base64, and opens the url instead', () => {
    for (const value of ['dj0wDQo=', 'dj0w+DQo', 'dj0w/DQo', 'd']) {
      const link = parseLink('', `#url=a.sdp&sdp=${encodeURIComponent(value)}`);
      expect(link.sdp).toBeUndefined();
      expect(link.url).toBe('a.sdp');
      expect(link.warnings).toEqual(["'sdp' is ignored, because it is not URL-safe base64."]);
    }
  });

  it('opens an sdp parameter whose bytes are not valid UTF-8, with U+FFFD in place of them, for the checks to report', () => {
    const link = parseLink('', '#sdp=_w');
    expect(link.sdp).toBe('\uFFFD');
    expect(link.warnings).toEqual([]);
  });

  it('opens the sdp parameter rather than the url parameter, from the query or the fragment', () => {
    const link = parseLink('?url=a.sdp', '#sdp=dj0wDQo');
    expect(link).toMatchObject({ url: undefined, sdp: 'v=0\r\n' });
    expect(link.warnings).toEqual(["'url' is ignored, because 'sdp' is given."]);
  });

  it('uses originalEndings only with the sdp parameter, and only with a value of 1 or 0', () => {
    expect(parseLink('', '#url=a.sdp&originalEndings=0')).toMatchObject({
      originalEndings: true,
      warnings: ["'originalEndings' is ignored, because it is used only with 'sdp'."],
    });
    expect(parseLink('', '#sdp=dj0wDQo&originalEndings=no')).toMatchObject({
      originalEndings: true,
      warnings: ["'originalEndings=no' is ignored, because its value is 1 or 0."],
    });
  });
});
