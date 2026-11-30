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

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const test = require('tape');
const { getSDP } = require('../index.js');

const fixtureBody = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'valid', 'st2110-20.sdp'),
  'utf8'
);

// getSDP's HTTP path (used by the CLI for http(s) URLs) is otherwise untested;
// these cases exercise success, Content-Type checks, and non-success responses.
function startServer(requestHandler) {
  const server = http.createServer(requestHandler);
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', err => {
      if (err) {
        reject(err);
        return;
      }
      resolve(server);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close(err => (err ? reject(err) : resolve()));
  });
}

function serverUrl(server, requestPath = '/') {
  return `http://127.0.0.1:${server.address().port}${requestPath}`;
}

test('getSDP downloads an SDP over HTTP when Content-Type is application/sdp', async t => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/sdp' });
    response.end(fixtureBody);
  });

  try {
    const sdp = await getSDP(serverUrl(server, '/st2110-10.sdp'));
    t.equal(sdp, fixtureBody, 'returns the SDP response body');
  } finally {
    await closeServer(server);
    t.end();
  }
});

test('getSDP accepts application/sdp with a charset parameter', async t => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/sdp; charset=utf-8' });
    response.end(fixtureBody);
  });

  try {
    const sdp = await getSDP(serverUrl(server, '/st2110-10.sdp'));
    t.equal(sdp, fixtureBody, 'returns the SDP response body');
  } finally {
    await closeServer(server);
    t.end();
  }
});

test('getSDP rejects responses that are not application/sdp', async t => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.end(fixtureBody);
  });

  try {
    await getSDP(serverUrl(server, '/st2110-10.sdp'));
    t.fail('expected getSDP to reject a non-SDP Content-Type');
  } catch (error) {
    t.ok(
      /The Content-Type of the SDP file must be 'application\/sdp'/.test(error.message),
      'rejects with a Content-Type / media type error'
    );
  } finally {
    await closeServer(server);
    t.end();
  }
});

test('getSDP reads a file whose relative path starts with http', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sdpoker-getsdp-'));
  const workingDirectory = process.cwd();

  try {
    fs.writeFileSync(path.join(directory, 'http-stream.sdp'), fixtureBody);
    process.chdir(directory);
    const sdp = await getSDP('http-stream.sdp');
    t.equal(sdp, fixtureBody, 'returns the contents of the file');
  } finally {
    process.chdir(workingDirectory);
    fs.rmSync(directory, { recursive: true, force: true });
    t.end();
  }
});

test('getSDP rejects non-success HTTP responses', async t => {
  const server = await startServer((_request, response) => {
    response.writeHead(404, { 'Content-Type': 'application/sdp' });
    response.end('not found');
  });

  try {
    await getSDP(serverUrl(server, '/missing.sdp'));
    t.fail('expected getSDP to reject a non-success status');
  } catch (error) {
    t.ok(error instanceof Error, 'rejects with an Error');
  } finally {
    await closeServer(server);
    t.end();
  }
});
