/* Copyright 2018 Streampunk Media Ltd.
   Copyright (C) 2019 Advanced Media Workflow Association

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

const { splitLines, LineError } = require('./lines.js');
const { isAcceptableAttribute } = require('./checkRFC4566.js');

const sourceFilterPattern = /^a=source-filter:\s(incl|excl)\sIN\s(IP4|IP6|\*)\s(\S+)(?:\s(\S+))+$/;
const cPattern = /^c=IN\s+(IP[46])\s+([^\s/]+)(\/\d+)?(\/[1-9]\d*)?\s*$/;
const ip4Pattern = /^([1-9]\d?\d?)\.(\d\d?\d?)\.(\d\d?\d?)\.(\d\d?\d?)$/;
// IP6-address = hexpart [ ":" IP4-address ], as per RFC 4566 Section 9
const ip6Pattern = /^([0-9a-f]{1,4}(:[0-9a-f]{1,4})*|([0-9a-f]{1,4}(:[0-9a-f]{1,4})*)?::([0-9a-f]{1,4}(:[0-9a-f]{1,4})*)?)(:\d{1,3}(\.\d{1,3}){3})?$/i;

// An IP address must be of the address type before it. A domain name is
// accepted with either address type, and cannot contain ':'.
const addressTypeMismatch = (addrtype, address) => addrtype === 'IP4' ?
  address.includes(':') :
  ip4Pattern.test(address) || (address.includes(':') && !ip6Pattern.test(address));
const addressTypeName = { IP4: 'an IPv4 address', IP6: 'an IPv6 address' };

// Connection and source filter addresses can be written in more than one form. IPv6 addresses can use upper or lower case
// hexadecimal digits, as per RFC 4566 Section 9, and can omit leading zeros and compress zeros, as per RFC 4291 Section 2.2,
// so compare their canonical form, as per RFC 5952 Section 4. Domain names are case-insensitive, as per RFC 4343.
const canonicalAddress = address => {
  try {
    return address.includes(':') ? new URL(`http://[${address}]`).hostname.slice(1, -1) : address.toLowerCase();
  } catch {
    return address.toLowerCase();
  }
};

// RFC 4570 Section 3 Test 1 - Source filter addresses match the address type
const test_30_1 = (sdp, params) => {
  let lines = splitLines(sdp);
  let errors = [];
  let streamCount = 0;
  for ( let x = 0 ; x < lines.length ; x++ ) {
    if (lines[x].startsWith('m=')) {
      streamCount++;
    }
    if (lines[x].startsWith('a=source-filter') && isAcceptableAttribute(lines[x])) {
      let sourceFilterMatch = lines[x].match(sourceFilterPattern);
      if (!sourceFilterMatch) {
        // The pattern is checked by RFC 4566 Section 6 Test 2
        continue;
      }
      let attribute = streamCount ? `For stream ${streamCount}, attribute` : 'Attribute';
      let addrtype = sourceFilterMatch[2];
      let destAddr = sourceFilterMatch[3];
      if (addrtype === '*') {
        if (ip4Pattern.test(destAddr) || destAddr.includes(':')) {
          errors.push(new LineError(x + 1, `${attribute} 'source-filter' destination address '${destAddr}' must be a domain name or '*' when the address type is '*', as per RFC 4570 Section 3.1.`));
        }
        continue;
      }
      // The destination address is followed by the source addresses
      for (let address of lines[x].split(/\s/).slice(4)) {
        if (addressTypeMismatch(addrtype, address)) {
          errors.push(new LineError(x + 1, `${attribute} 'source-filter' address '${address}' must be ${addressTypeName[addrtype]} to match address type '${addrtype}', as per RFC 4570 Section 3.`));
        }
      }
    }
  }
  if (params.verbose && errors.length == 0) {
    console.log('Test Passed: RFC 4570 Section 3 Test 1 - Source filter addresses match the address type.');
  }
  return errors;
};

// RFC 4570 Section 3 Test 2 is now ST 2110-10:2022 Section 8.4 Tests 1 and 2
// RFC 4570 Section 3 Test 3 - Source filter destination addresses match a connection address
// A media-level source filter can match the session-level connection address, and a session-level source filter
// can match the session-level or any media-level connection address, as per RFC 4570 Section 3.
const test_30_3 = (sdp, params) => {
  let lines = splitLines(sdp);
  let errors = [];
  let globalAddr = null;
  let mediaAddr = null;
  let mediaAddrs = [];
  let globalFilters = [];
  let inMedia = false;
  let streamCount = 0;
  for ( let x = 0 ; x < lines.length ; x++ ) {
    if (lines[x].startsWith('c=')) {
      let addrMatch = lines[x].match(cPattern);
      if (!addrMatch) {
        continue;
      }
      if (!inMedia) {
        globalAddr = canonicalAddress(addrMatch[2]);
      } else {
        mediaAddr = canonicalAddress(addrMatch[2]);
        mediaAddrs.push(mediaAddr);
      }
    }
    if (lines[x].startsWith('m=')) {
      inMedia = true;
      mediaAddr = null;
      streamCount++;
    }
    if (lines[x].startsWith('a=source-filter:') && isAcceptableAttribute(lines[x])) {
      let sourceFilterMatch = lines[x].match(sourceFilterPattern);
      if (!sourceFilterMatch) {
        continue;
      }
      let destAddr = canonicalAddress(sourceFilterMatch[3]);
      if (!inMedia) {
        globalFilters.push({ line: x + 1, destAddr });
      } else if (destAddr != globalAddr && destAddr != mediaAddr && destAddr != '*') {
        errors.push(new LineError(x + 1, `For stream ${streamCount}, source filter destination addresses must match one or more connection addresses, as per RFC 4570 Section 3.`));
      }
    }
  }
  for (let { line, destAddr } of globalFilters) {
    if (destAddr != globalAddr && !mediaAddrs.includes(destAddr) && destAddr != '*') {
      errors.push(new LineError(line, 'Source filter destination addresses must match one or more connection addresses, as per RFC 4570 Section 3.'));
    }
  }
  if (params.verbose && errors.length == 0) {
    console.log('Test Passed: RFC 4570 Section 3 Test 3 - Source filter destination addresses match a connection address.');
  }
  return errors;
};

const section_30 = (sdp, params) => {
  let tests = [ test_30_1, test_30_3 ];
  return tests.flatMap(t => t(sdp, params));
};

const allSections = (sdp, params) => {
  let sections = [ section_30 ];
  return sections.flatMap(s => s(sdp, params));
};

module.exports = {
  allSections,
  section_30
};
