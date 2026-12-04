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

import DarkModeIcon from '@mui/icons-material/DarkMode';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import LightModeIcon from '@mui/icons-material/LightMode';
import GitHubIcon from '@mui/icons-material/GitHub';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  AppBar,
  Autocomplete,
  Box,
  Button,
  CssBaseline,
  Dialog,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Link,
  Stack,
  TextField,
  Toolbar,
  ThemeProvider,
  Tooltip,
  Typography,
  createTheme,
} from '@mui/material';
import type { EditorView } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Group, Panel, Separator, type PanelProps } from 'react-resizable-panels';
import OptionsPanel from './components/OptionsPanel';
import ResultsPanel from './components/ResultsPanel';
import SdpEditor from './components/SdpEditor';
import {
  applyEdit,
  documentUrl,
  emptyDocument,
  lineEndingsAvailable,
  linkTarget,
  openOriginal,
  reset,
  validationInput,
  type SDPDocument,
} from './document/document';
import { type Link as LinkParameters, linkParameters, parseLink } from './document/link';
import amwaLogo from './assets/AMWA-logo.png';
import { setDiagnostics, showLine } from './editor/diagnostics';
import { defaultOptions } from './validation/defaults';
import { detectLineEndings } from './validation/lines';
import { validateSDP } from './validation/sdpoker';
import type { ValidationOptions, ValidationResult } from './validation/types';

const repositoryUrl = 'https://github.com/AMWA-TV/sdpoker';

// The session storage item that keeps the SDP from a link, and whether its line endings are the original ones
const linkStorageKey = 'sdpoker-link';

// The colours of the AMWA specification pages
const amwaBlue = '#418ab3';
const amwaLightBlue = '#a5cadf';
const amwaHeaderText = '#d1e4ef';

interface ManifestEntry {
  id: string;
  group: string;
  name: string;
  path: string;
}

// An SDP file that could not be fetched, with the error response, if there was one
interface Unreachable {
  url: string;
  reason?: string;
  open: boolean;
}

function fetchText(url: string): Promise<string> {
  return fetch(url).then((response) => {
    if (!response.ok) {
      // An HTTP/2 response has no reason phrase
      throw new Error(`the server responded ${[response.status, response.statusText].filter(Boolean).join(' ')}`);
    }
    return response.text();
  });
}

// The absolute URL of an HTTP or HTTPS URL, which may be relative to the page
// An empty value is a relative URL of the page itself, so it is rejected
function httpUrl(value: string): string | undefined {
  if (!value.trim()) {
    return undefined;
  }
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

// A panel only allows touch panning across the direction in which it resizes,
// so its content scrolls in a box of its own
function ScrollingPanel({ children, ...props }: PanelProps) {
  return (
    <Panel {...props}>
      <Box sx={{ height: '100%', overflow: 'auto' }}>{children}</Box>
    </Panel>
  );
}

interface Checked {
  result: ValidationResult;
  options: ValidationOptions;
  editorText: string;
  // The line-ending check was selected, but the original line endings were not known
  endingsSkipped: boolean;
}

function checkResult(checkedDocument: SDPDocument, checkedOptions: ValidationOptions): Checked {
  const input = validationInput(checkedDocument, checkedOptions);
  const result = validateSDP(input.text, input.options);
  return {
    result,
    options: input.options,
    editorText: checkedDocument.editorText,
    endingsSkipped: checkedOptions.checkEndings && !lineEndingsAvailable(checkedDocument),
  };
}

// The address does not keep the SDP from a link, so the SDP is kept for the tab, so that reloading the page opens it again
function linkedDocument(link: LinkParameters): SDPDocument {
  const stored = sessionStorage.getItem(linkStorageKey);
  const linked: { sdp: string; originalEndings: boolean } | undefined =
    link.sdp !== undefined
      ? { sdp: link.sdp, originalEndings: link.originalEndings }
      : link.url === undefined && stored !== null
        ? JSON.parse(stored)
        : undefined;
  if (!linked) {
    return emptyDocument;
  }
  sessionStorage.setItem(linkStorageKey, JSON.stringify(linked));
  return openOriginal('link', 'SDP from link', linked.sdp, undefined, linked.originalEndings);
}

export default function App() {
  // The SDP or SDP file to open and the options to use when the page loads, from the link's parameters
  const [link] = useState(() => parseLink(window.location.search, window.location.hash));
  const [linkWarnings, setLinkWarnings] = useState(link.warnings);
  const [document, setDocument] = useState(() => linkedDocument(link));
  const [options, setOptions] = useState<ValidationOptions>(link.options);
  // SDP from a link is checked at once
  const [checked, setChecked] = useState(() =>
    document.originalText !== undefined ? checkResult(document, options) : undefined,
  );
  const [manifest, setManifest] = useState<ManifestEntry[]>([]);
  const [urlParameter] = useState(() =>
    link.url !== undefined ? { value: link.url, url: httpUrl(link.url) } : undefined,
  );
  // The address keeps the 'url' parameter until another SDP file is opened or the SDP is edited,
  // so that reloading the page tries to fetch it again
  const [pendingUrl, setPendingUrl] = useState(link.url);
  const [loadError, setLoadError] = useState(() =>
    urlParameter && !urlParameter.url
      ? `The url parameter '${urlParameter.value}' is not an HTTP or HTTPS URL.`
      : undefined,
  );
  const [unreachable, setUnreachable] = useState<Unreachable>();
  const [copied, setCopied] = useState(false);
  const [uncopied, setUncopied] = useState<{ href: string; open: boolean }>();
  const closeUnreachable = () => setUnreachable((current) => current && { ...current, open: false });
  const closeUncopied = () => setUncopied((current) => current && { ...current, open: false });
  const latestLoad = useRef(0);
  const view = useRef<EditorView>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(() => localStorage.getItem('sdpoker-theme') === 'dark');
  const theme = useMemo(
    () =>
      createTheme({
        palette: { mode: dark ? 'dark' : 'light', primary: { main: dark ? amwaLightBlue : amwaBlue } },
      }),
    [dark],
  );

  useEffect(() => localStorage.setItem('sdpoker-theme', dark ? 'dark' : 'light'), [dark]);

  const check = (checkedDocument: SDPDocument, checkedOptions: ValidationOptions) =>
    setChecked(checkResult(checkedDocument, checkedOptions));

  // The editor receives the text of a loaded document when it renders, so mark the lines after that
  useEffect(() => {
    view.current?.dispatch({ effects: setDiagnostics.of(checked?.result.diagnostics ?? []) });
  }, [checked]);

  // An opened file, example, fetched SDP or SDP from a link is checked at once
  const load = (next: SDPDocument) => {
    setLoadError(undefined);
    setPendingUrl(undefined);
    setDocument(next);
    if (next.source !== 'link') {
      sessionStorage.removeItem(linkStorageKey);
    }
    if (next.originalText !== undefined) {
      check(next, options);
    } else {
      setChecked(undefined);
    }
  };

  // Only the file, example or URL asked for last is opened, so a slow read cannot replace a later one,
  // or SDP that is edited or reverted after it was asked for
  const loadLatest = (
    name: string,
    next: Promise<SDPDocument>,
    failed = (e: Error) => setLoadError(`${name} could not be opened: ${e.message}`),
  ) => {
    const request = ++latestLoad.current;
    next.then(
      (loaded) => request === latestLoad.current && load(loaded),
      (e) => request === latestLoad.current && failed(e),
    );
  };

  const openFile = (file: File) => {
    loadLatest(
      file.name,
      file.text().then((text) => openOriginal('file', file.name, text)),
    );
  };

  const openExample = (entry: ManifestEntry) => {
    loadLatest(
      entry.name,
      fetchText(`./sdp/${entry.path}`).then((text) => openOriginal('example', entry.name, text, entry.path)),
    );
  };

  // A failed fetch keeps the SDP that is open
  const openUrl = (url: string) => {
    loadLatest(
      url,
      fetchText(url).then((text) => openOriginal('url', url, text)),
      // A failed fetch, as opposed to an error response, can be due to the network or to browser security restrictions,
      // which browsers do not distinguish
      (e) => setUnreachable({ url, reason: e instanceof TypeError ? undefined : e.message, open: true }),
    );
  };
  useEffect(() => {
    const manifestRead: Promise<ManifestEntry[]> = fetch('./sdp/manifest.json')
      .then((response) => response.json())
      .catch(() => []);
    manifestRead.then(setManifest);
    const url = urlParameter?.url;
    if (url) {
      // Nothing is opened if another SDP file is asked for while the manifest is read
      const request = latestLoad.current;
      manifestRead.then((entries) => {
        if (request === latestLoad.current) {
          // A link to an example opens the example
          const entry = entries.find((entry) => new URL(`sdp/${entry.path}`, window.location.href).href === url);
          if (entry) {
            openExample(entry);
          } else {
            openUrl(url);
          }
        }
      });
    }
    // The page opens the SDP or SDP file given by the link once, when it loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A browser does not reload the page when only the fragment of the address changes, so a new link is opened by reloading
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  useEffect(() => {
    if (copied) {
      const timeout = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timeout);
    }
  }, [copied]);

  const clear = () => {
    latestLoad.current++;
    load(emptyDocument);
  };
  const example = document.source === 'example' ? manifest.find((entry) => entry.path === document.path) : undefined;

  const validate = () => check(document, options);

  const endingsAvailable = lineEndingsAvailable(document);
  const lineEndings = endingsAvailable ? detectLineEndings(document.originalText!) : undefined;
  // The results are out of date when the SDP, or the options that its check would use, have changed
  const checkedOptions = validationInput(document, options).options;
  const stale =
    checked !== undefined &&
    (checked.editorText !== document.editorText ||
      (Object.keys(checkedOptions) as (keyof ValidationOptions)[]).some(
        (key) => checkedOptions[key] !== checked.options[key],
      ));
  const changedOptions = (Object.keys(defaultOptions) as (keyof ValidationOptions)[]).filter(
    (key) => options[key] !== defaultOptions[key],
  ).length;
  const lineCount = document.editorText === '' ? 0 : document.editorText.split('\n').length;

  // The address is a link to the SDP file that is open, if there is one, with the options
  // The parameters are in the fragment, which the browser does not send to the server
  // The address is replaced, rather than added to the history, so that the back button leaves the page
  const url = documentUrl(document) ?? pendingUrl;
  const parameters = linkParameters(url !== undefined ? { url } : undefined, options);
  useEffect(() => {
    const address = new URL(window.location.href);
    address.search = '';
    address.hash = parameters;
    if (address.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [parameters]);

  // A link to what is open, which can include the SDP itself
  const target = linkTarget(document);
  const copyLink = () => {
    const address = new URL(window.location.href);
    address.search = '';
    address.hash = linkParameters(target, options);
    const showLink = () => setUncopied({ href: address.href, open: true });
    // Browsers provide the clipboard only to a secure context, so not over HTTP from another machine
    if (navigator.clipboard) {
      navigator.clipboard.writeText(address.href).then(() => setCopied(true), showLink);
    } else {
      showLink();
    }
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
        <AppBar position="static" elevation={0} enableColorOnDark sx={{ bgcolor: amwaBlue, color: amwaHeaderText }}>
          <Toolbar variant="dense">
            <Link href="https://www.amwa.tv" sx={{ display: 'flex', mr: 1.5 }}>
              <Box
                component="img"
                src={amwaLogo}
                alt="AMWA logo"
                sx={{ height: { xs: 25, sm: 31 }, display: 'block' }}
              />
            </Link>
            <Typography variant="h6" component="h1" sx={{ flexGrow: 1, fontWeight: 'bold' }}>
              SDPoker
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                {' '}
                · SMPTE ST 2110 SDP checker
              </Box>
            </Typography>
            <IconButton
              color="inherit"
              onClick={() => setDark(!dark)}
              aria-label={dark ? 'Use light mode' : 'Use dark mode'}
            >
              {dark ? <LightModeIcon /> : <DarkModeIcon />}
            </IconButton>
            <IconButton color="inherit" href={repositoryUrl} aria-label="SDPoker on GitHub">
              <GitHubIcon />
            </IconButton>
          </Toolbar>
        </AppBar>

        <Box component="main" sx={{ p: 1, flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button variant="outlined" onClick={() => fileInput.current?.click()}>
              Open SDP file
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".sdp,application/sdp,text/plain"
              hidden
              data-testid="file-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  openFile(file);
                }
                event.target.value = '';
              }}
            />
            <Autocomplete
              sx={{ width: { xs: '100%', sm: 380 } }}
              size="small"
              options={manifest}
              groupBy={(entry) => entry.group}
              getOptionLabel={(entry) => entry.name}
              disableClearable
              // The box is empty when the document is not an example
              value={example ?? (null as unknown as ManifestEntry)}
              onChange={(_, entry) => openExample(entry)}
              renderInput={(params) => <TextField {...params} label="Load an example or test fixture" />}
            />
            <Button variant="outlined" onClick={clear}>
              Clear
            </Button>
            <Box sx={{ flexGrow: 1 }} />
            <Button variant="contained" onClick={validate}>
              Validate
            </Button>
          </Stack>
          {loadError && (
            <Alert severity="error" sx={{ mb: 1 }} onClose={() => setLoadError(undefined)} data-testid="load-error">
              {loadError}
            </Alert>
          )}
          {linkWarnings.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1 }} onClose={() => setLinkWarnings([])} data-testid="link-warnings">
              Some of the link&apos;s parameters were not used:
              <Box component="ul" sx={{ my: 0, pl: 2 }}>
                {linkWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </Box>
            </Alert>
          )}
          <Dialog open={unreachable?.open ?? false} onClose={closeUnreachable} aria-labelledby="unreachable-title">
            <DialogTitle id="unreachable-title" sx={{ pr: 6 }}>
              Unable to load SDP file
            </DialogTitle>
            <IconButton aria-label="Close" onClick={closeUnreachable} sx={{ position: 'absolute', right: 8, top: 8 }}>
              <CloseIcon />
            </IconButton>
            <DialogContent>
              <DialogContentText>SDPoker couldn't retrieve the SDP file from:</DialogContentText>
              <DialogContentText sx={{ my: 1, fontFamily: 'monospace', overflowWrap: 'anywhere' }}>
                {unreachable?.url}
              </DialogContentText>
              <DialogContentText>
                {unreachable?.reason
                  ? `This is because ${unreachable.reason}.`
                  : 'This may be due to a network problem, or to browser security restrictions such as CORS, mixed content or local network access.'}
              </DialogContentText>
              <Stack spacing={2} sx={{ mt: 3, alignItems: 'flex-start' }}>
                <Box>
                  <Button
                    variant="contained"
                    component="a"
                    href={unreachable?.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in new tab
                  </Button>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    Save the SDP file from the new tab, then use Open SDP file to check it in SDPoker.
                  </Typography>
                </Box>
                {/* The file picker opens in the click, because browsers block one opened later */}
                <Button
                  variant="outlined"
                  onClick={() => {
                    closeUnreachable();
                    fileInput.current?.click();
                  }}
                >
                  Open SDP file
                </Button>
              </Stack>
            </DialogContent>
          </Dialog>
          <Dialog open={uncopied?.open ?? false} onClose={closeUncopied} fullWidth aria-labelledby="uncopied-title">
            <DialogTitle id="uncopied-title" sx={{ pr: 6 }}>
              Copy link
            </DialogTitle>
            <IconButton aria-label="Close" onClick={closeUncopied} sx={{ position: 'absolute', right: 8, top: 8 }}>
              <CloseIcon />
            </IconButton>
            <DialogContent>
              <DialogContentText sx={{ mb: 2 }}>
                SDPoker couldn't copy the link to the clipboard. Copy it from here instead:
              </DialogContentText>
              <TextField
                value={uncopied?.href ?? ''}
                label="Link"
                multiline
                rows={4}
                fullWidth
                autoFocus
                onFocus={(e) => e.target.select()}
                slotProps={{ htmlInput: { readOnly: true, sx: { fontFamily: 'monospace' } } }}
              />
            </DialogContent>
          </Dialog>

          <Group orientation="vertical" style={{ flexGrow: 1, minHeight: 0 }}>
            <Panel id="editor" defaultSize="55" minSize="15" style={{ display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ flexGrow: 1, minHeight: 0, border: 1, borderColor: 'divider' }} data-testid="editor-panel">
                <SdpEditor
                  value={document.editorText}
                  onEdit={(text, paste) => {
                    latestLoad.current++;
                    setPendingUrl(undefined);
                    setDocument((current) => applyEdit(current, text, paste));
                  }}
                  onDropFile={openFile}
                  onValidate={validate}
                  onCreateEditor={(editor) => (view.current = editor)}
                  dark={dark}
                />
              </Box>
              <Stack
                direction="row"
                spacing={2}
                useFlexGap
                sx={{ px: 1, py: 0.5, alignItems: 'center', flexWrap: 'wrap', rowGap: 0 }}
                data-testid="status"
              >
                <Typography variant="body2">
                  {document.name ?? (document.source === 'paste' ? 'Pasted SDP' : 'New SDP')}
                </Typography>
                <Typography variant="body2">
                  {lineCount} line{lineCount === 1 ? '' : 's'}
                </Typography>
                {/* RFC 4566 Section 5 ends each line with CRLF */}
                <Typography
                  variant="body2"
                  color={lineEndings !== undefined && lineEndings !== 'CRLF' ? 'error' : undefined}
                  data-testid="line-endings"
                >
                  {lineEndings !== undefined
                    ? `Original line endings (${lineEndings})`
                    : 'Original line endings unknown'}
                </Typography>
                {document.path && (
                  <Link
                    variant="body2"
                    href={`${repositoryUrl}/blob/master/${document.path}`}
                    data-testid="github-link"
                  >
                    {document.path} on GitHub
                  </Link>
                )}
                <Box sx={{ flexGrow: 1 }} />
                {document.modified && document.originalText !== undefined && (
                  <Tooltip title={`Revert to ${document.name} as opened`} describeChild>
                    <Button
                      size="small"
                      sx={{ py: 0 }}
                      onClick={() => {
                        latestLoad.current++;
                        load(reset(document));
                      }}
                    >
                      Revert to original
                    </Button>
                  </Tooltip>
                )}
                {target && (
                  <Tooltip title="Copy a link that opens this SDP with the validation options" describeChild>
                    <Button size="small" sx={{ py: 0 }} onClick={copyLink}>
                      {copied ? 'Link copied' : 'Copy link'}
                    </Button>
                  </Tooltip>
                )}
              </Stack>
            </Panel>
            <Separator aria-label="Resize the editor and results">
              <Box
                sx={{
                  height: 14,
                  display: 'flex',
                  alignItems: 'center',
                  cursor: 'row-resize',
                  '&::before': { content: '""', flexGrow: 1, height: 4, bgcolor: 'divider' },
                  '&:hover::before, &:active::before, :focus-visible > &::before': { bgcolor: 'primary.main' },
                }}
              />
            </Separator>
            <ScrollingPanel id="results" minSize="15">
              <Accordion disableGutters variant="outlined">
                <AccordionSummary
                  expandIcon={<ChevronRightIcon />}
                  sx={{
                    flexDirection: 'row-reverse',
                    '& .MuiAccordionSummary-expandIconWrapper.Mui-expanded': { transform: 'rotate(90deg)' },
                    '& .MuiAccordionSummary-content': { ml: 1, alignItems: 'baseline' },
                  }}
                >
                  <Typography variant="subtitle1" component="h2">
                    Validation options
                  </Typography>
                  {changedOptions > 0 && (
                    <Typography component="span" color="text.secondary" sx={{ ml: 1 }} data-testid="changed-options">
                      · {changedOptions} changed from defaults
                    </Typography>
                  )}
                </AccordionSummary>
                <AccordionDetails sx={{ p: 0 }}>
                  <OptionsPanel
                    options={options}
                    endingsAvailable={endingsAvailable}
                    onChange={setOptions}
                    canReset={changedOptions > 0}
                    onReset={() => setOptions(defaultOptions)}
                  />
                </AccordionDetails>
              </Accordion>

              <ResultsPanel
                result={checked?.result}
                options={checked?.options}
                endingsSkipped={checked?.endingsSkipped ?? false}
                stale={stale}
                onShowLine={(line) => view.current && showLine(view.current, line)}
              />
            </ScrollingPanel>
          </Group>
        </Box>

        <Box component="footer" sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
          <Typography variant="caption" component="p" color="text.secondary" data-testid="privacy">
            SDP validation is performed entirely within your browser. Your SDP contents are not uploaded to a server.
          </Typography>
          <Typography variant="caption" component="p" color="text.secondary" data-testid="version">
            SDPoker {__SDPOKER_VERSION__}, built from{' '}
            <Link href={`${repositoryUrl}/commit/${__SDPOKER_COMMIT__}`}>{__SDPOKER_COMMIT__}</Link>
          </Typography>
        </Box>
      </Box>
    </ThemeProvider>
  );
}
