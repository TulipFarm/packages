import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { latestEntries, loadCatalog } from '../src/lib/catalog.ts';

const execute = promisify(execFile);
const root = process.cwd();
const origin = 'https://packages.tulipfarm.ai';
const entries = await loadCatalog();
const latest = latestEntries(entries);
test('Sales Assistant starts with read-only Leads access and no workflow', () => {
  const entry = entries.find(item => item.slug === 'sales-assistant' && item.version === '1.0.0');
  assert.ok(entry);
  const resources = entry.document.resources;
  const leads = resources
    .filter(item => item.kind === 'seed-row')
    .map(item => item.values as Record<string, { value: string }>);
  assert.equal(leads.length, 3);
  assert.deepEqual(
    leads.filter(row => row['follow-up'].value < '2026-12-20').map(row => row.name.value),
    ['Kavya Chaturvedi'],
  );
  assert.ok(leads.every(row => !row.draft));
  assert.ok(!resources.some(item => item.kind === 'workflow'));
  const assistant = resources.find(item => item.kind === 'agent');
  assert.ok(assistant);
  assert.deepEqual(assistant.scope, [
    { table: { kind: 'resource', resourceKind: 'table', key: 'leads' }, permissions: ['table.row.read'] },
  ]);
  assert.deepEqual(assistant.limits, assistant.scope);
  assert.ok(assistant.definition && 'tools' in assistant.definition);
  assert.deepEqual(assistant.definition.tools, ['schema.inspect', 'rows.list']);
});

const built = (path: string) => readFile(resolve(root, 'dist', path.replace(/^\//, '')), 'utf8');
const indexable =
  process.env.SITE_INDEXING === 'true' && (!process.env.CF_PAGES_BRANCH || process.env.CF_PAGES_BRANCH === 'main');

test('public feed and version endpoints preserve the validated source bytes', async () => {
  const feed = JSON.parse(await built('catalog.json')) as {
    packages: Array<{ name: string; version: string; title: string; url: string; page: string }>;
  };
  assert.equal(feed.packages.length, entries.length);
  for (const entry of entries) {
    const item = feed.packages.find(candidate => candidate.name === entry.slug && candidate.version === entry.version);
    assert.ok(item, entry.slug);
    assert.equal(item.title, entry.document.package.title);
    assert.equal(item.url, entry.downloadPath);
    assert.equal(await built(item.url), entry.raw);
  }
});

test('catalog feed keeps the versioned page links that TulipFarm apps validate', async () => {
  const feed = JSON.parse(await built('catalog.json'));
  const catalogUrl = `${origin}/catalog.json`;
  for (const item of feed.packages) {
    const base = `${origin}/packages/${item.name}/${item.version}/`;
    assert.equal(new URL(item.page, catalogUrl).href, base, item.name);
    assert.equal(new URL(item.url, catalogUrl).href, `${base}package.json`, item.name);
  }
  const redirects = await readFile(resolve(root, 'public/_redirects'), 'utf8');
  assert.match(redirects, /^\/packages\/:slug\/:version\/ \/packages\/:slug\/ 301$/m);
});

test('details expose real resource groups and exact package chat links without JavaScript', async () => {
  for (const entry of latest) {
    const html = await built(`${entry.detailPath}index.html`);
    const anchor = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].find(match =>
      match[2].includes('Install to workspace'),
    );
    assert.ok(anchor, entry.slug);
    const hrefMatch = anchor[1].match(/href="([^"]+)"/);
    assert.ok(hrefMatch, entry.slug);
    const destination = new URL(hrefMatch[1].replaceAll('&amp;', '&'));
    assert.equal(destination.origin, 'https://app.tulipfarm.ai');
    assert.equal(destination.pathname, '/_chat');
    assert.deepEqual(Object.fromEntries(destination.searchParams), {
      intent: 'install-package',
      packageName: entry.slug,
      packageVersion: entry.version,
    });
    assert.doesNotMatch(anchor[1], /\b(?:disabled|aria-disabled)/);
    assert.doesNotMatch(html, /Install link not available yet/);
    for (const resource of entry.resources) {
      assert.ok(html.includes(`contents-${resource.kind}`), `${entry.slug}: ${resource.kind}`);
    }
    assert.doesNotMatch(html, /PlanOutline|Download JSON|templates/i);
    assert.match(html, /data-theme-toggle/);
  }
});

test('canonical metadata, structured data and social images exist for every public page', async () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const path of ['/', ...latest.map(entry => entry.detailPath)]) {
    const html = await built(`${path}index.html`);
    assert.ok(html.includes(`<link rel="canonical" href="${origin}${path}"`), path);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    const robots = html.match(/name="robots" content="([^"]+)"/)?.[1];
    assert.equal(robots, indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow');
    titles.add(html.match(/<title>(.*?)<\/title>/)?.[1]);
    descriptions.add(html.match(/name="description" content="([^"]+)"/)?.[1]);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '');
    assert.equal(graph['@context'], 'https://schema.org');
    assert.ok(Array.isArray(graph['@graph']));
    const image = new URL(html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '');
    assert.equal(image.origin, origin);
    const bytes = await readFile(join(root, 'dist', image.pathname));
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    assert.equal(bytes.readUInt32BE(16), 1200);
    assert.equal(bytes.readUInt32BE(20), 630);
  }
  assert.equal(titles.size, latest.length + 1);
  assert.equal(descriptions.size, latest.length + 1);
  const sitemap = await built('sitemap.xml');
  assert.equal([...sitemap.matchAll(/<loc>/g)].length, indexable ? latest.length + 1 : 0);
  assert.match(await built('robots.txt'), indexable ? /Allow: \// : /Disallow: \//);
  const missing = await built('404.html');
  assert.match(missing, /name="robots" content="noindex, follow"/);
  assert.doesNotMatch(missing, /rel="canonical"/);
});

test('support desk keeps the published starter and adds opt-in triage and resolution review', async () => {
  const original = entries.find(entry => entry.slug === 'support-desk' && entry.version === '1.0.0');
  assert.ok(original);
  assert.equal(
    createHash('sha256').update(original.raw).digest('hex'),
    'cc0b6187ec76a31a2154ab233299462d032a58a64c08bc0ecda4df825c4be608',
  );
  const current = latest.find(entry => entry.slug === 'support-desk');
  const previous = entries.find(entry => entry.slug === 'support-desk' && entry.version === '1.1.0');
  assert.ok(previous);
  assert.equal(
    createHash('sha256').update(previous.raw).digest('hex'),
    '4941b58e77eca4e3688f2cb20886596c8e2db49005a71b43280c683fa2caadac',
  );
  assert.equal(current?.version, '1.2.0');
  const intake = current.document.resources.find(resource => resource.key === 'support-desk-triage');
  assert.ok(intake && intake.kind === 'workflow');
  const steps = intake.steps as Array<{
    id: string;
    kind: string;
    when?: { left: { path: unknown[] } };
    ifMet?: string[];
  }>;
  const gate = steps.find(
    step => step.when?.left.path[1] && JSON.stringify(step.when.left.path[1]) === '{"field":"fulfillment-enabled"}',
  );
  assert.ok(gate && steps.some(step => step.kind === 'agent' && gate.ifMet?.includes(step.id)));
  const workflows = current.document.resources.filter(resource => resource.kind === 'workflow');
  assert.ok(workflows.every(workflow => workflow.requestedState === 'saved' && workflow.sponsor === null));
  const rowSteps = (event: string) => {
    const workflow = workflows.find(resource => {
      const trigger = resource.trigger as { kind: string; event: string };
      return trigger.kind === 'row' && trigger.event === event;
    });
    assert.ok(workflow, event);
    const steps = workflow.steps as Array<{
      id: string;
      kind: string;
      when?: { left: { path: [string, { field: string }] }; op: string };
      ifMet: string[];
      otherwise: string[];
      fields?: { value: { option: string } }[];
    }>;
    const fields =
      event === 'created'
        ? ['owner', 'executor', 'next-actor', 'backup', 'checkpoint']
        : [
            'case-result-ref',
            'sent-message-ref',
            'charge-ref',
            'refund-minor-units',
            'refund-currency',
            'refund-approval-ref',
            'refund-ledger-ref',
          ];
    let next = event === 'created' ? 'ready' : 'review_refund';
    for (const field of fields.reverse()) {
      const gate = steps.find(step => step.when?.op === 'not-empty' && step.when.left.path[1].field === field);
      assert.ok(gate, field);
      if (event === 'created') assert.deepEqual(gate.ifMet, [next]);
      next = gate.id;
      const fallback = steps.find(step => step.id === gate.otherwise[0]);
      assert.ok(fallback && steps.filter(step => step.otherwise?.includes(fallback.id)).length === 1);
      if (event === 'created') assert.equal(fallback.fields?.[0]?.value.option, 'blocked');
      else assert.equal(fallback.kind, 'human');
    }
    if (event === 'created') assert.deepEqual(steps.find(step => step.id === 'route_routine')?.ifMet, [next]);
    return (workflow.steps as Array<{ kind: string }>).map(step => step.kind);
  };
  const triage = rowSteps('created');
  assert.ok(triage.includes('agent') && triage.includes('update-row'));
  const review = rowSteps('updated');
  assert.ok(review.includes('human') && review.every(kind => kind === 'condition' || kind === 'human'));
  const html = await built('packages/support-desk/index.html');
  assert.match(html, /A draft does not count as sent/);
});

test('employee onboarding passes only the new hire record ID to a read-only readiness assistant', () => {
  const entry = latest.find(item => item.slug === 'employee-onboarding');
  assert.equal(entry?.version, '1.0.0');
  const { resources } = entry.document;
  const hires = resources.find(resource => resource.kind === 'table' && resource.key === 'hires');
  assert.ok(hires?.fields);
  for (const key of ['hire-ref', 'offer-ref', 'device-ref', 'access-role', 'offer-state', 'generation']) {
    assert.ok(
      hires.fields.some(candidate => candidate.key === key && candidate.kind === 'text' && candidate.required),
      key,
    );
  }
  const table = { kind: 'resource', resourceKind: 'table', key: 'hires' };
  const agent = resources.find(resource => resource.key === 'employee-onboarding-assistant');
  assert.equal(agent?.kind, 'agent');
  assert.deepEqual(agent.scope, [{ table, permissions: ['table.row.read'] }]);
  assert.deepEqual(agent.limits, agent.scope);
  const workflow = resources.find(resource => resource.key === 'employee-onboarding-readiness');
  assert.equal(workflow?.kind, 'workflow');
  assert.equal(workflow.requestedState, 'saved');
  assert.equal(workflow.sponsor, null);
  assert.deepEqual(workflow.trigger, { kind: 'row', table, event: 'created' });
  assert.deepEqual(workflow.steps, [
    {
      id: 'readiness',
      kind: 'agent',
      agent: { kind: 'resource', resourceKind: 'agent', key: agent.key },
      prompt: { kind: 'input', path: ['recordId'] },
      limits: agent.taskLimits,
    },
  ]);
});

test('sales execution passes only the new opportunity ID to a read-only assistant', () => {
  const entry = entries.find(item => item.slug === 'sales-execution' && item.version === '1.0.0');
  assert.ok(entry);
  const { resources } = entry.document;
  const table = { kind: 'resource', resourceKind: 'table', key: 'opportunities' };
  const opportunities = resources.find(resource => resource.kind === 'table' && resource.key === table.key);
  assert.ok(opportunities?.fields);
  const keys = ['lead-ref', 'buyer-ref', 'offer-ref', 'revision', 'cents', 'currency', 'terms', 'payment'];
  for (const key of keys) {
    assert.ok(
      opportunities.fields.some(field => field.key === key && field.kind === 'text' && field.required),
      key,
    );
  }
  const agent = resources.find(resource => resource.key === 'sales-execution-assistant');
  assert.equal(agent?.kind, 'agent');
  assert.ok(agent.definition && 'tools' in agent.definition);
  assert.deepEqual(agent.definition.tools, ['schema.inspect', 'rows.list', 'rows.get']);
  assert.deepEqual(agent.scope, [{ table, permissions: ['table.row.read'] }]);
  assert.deepEqual(agent.limits, agent.scope);
  const workflow = resources.find(resource => resource.key === 'sales-execution-order');
  assert.equal(workflow?.kind, 'workflow');
  assert.equal(workflow.requestedState, 'saved');
  assert.equal(workflow.sponsor, null);
  assert.deepEqual(workflow.trigger, { kind: 'row', table, event: 'created' });
  assert.deepEqual(workflow.steps, [
    {
      id: 'execute',
      kind: 'agent',
      agent: { kind: 'resource', resourceKind: 'agent', key: agent.key },
      prompt: { kind: 'input', path: ['recordId'] },
      limits: agent.taskLimits,
    },
  ]);
});

test('deployment includes public JSON CORS and preview noindex headers', async () => {
  const headers = await built('_headers');
  for (const path of ['/catalog.json', '/packages/:slug/:version/package.json']) {
    assert.ok(headers.includes(`${path}\n  Access-Control-Allow-Origin: *`));
  }
  assert.match(headers, /https:\/\/:project\.pages\.dev\/\*\n  X-Robots-Tag: noindex/);
});

test('theme preferences override the OS with explicit Sprout markers and follow cross-tab changes', async () => {
  const html = await built('index.html');
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1])
    .find(source => source.includes("const storageKey = 'tulipfarm-theme'"));
  assert.ok(script);
  for (const osDark of [false, true]) {
    for (const stored of [null, 'light', 'dark']) {
      const classes = new Set<string>();
      const media: {
        matches: boolean;
        change?: () => void;
        addEventListener: (_event: string, listener: () => void) => void;
      } = {
        matches: osDark,
        addEventListener: (_event, listener) => {
          media.change = listener;
        },
      };
      const events: Record<string, (event: unknown) => void> = {};
      let preference: string | null = stored;
      const root = {
        dataset: {},
        classList: {
          toggle: (name: string, enabled: boolean) => (enabled ? classes.add(name) : classes.delete(name)),
          contains: (name: string) => classes.has(name),
        },
      };
      class Toggle {
        closest() {
          return this;
        }
      }
      runInNewContext(script, {
        document: {
          documentElement: root,
          addEventListener: (name: string, listener: (event: unknown) => void) => {
            events[name] = listener;
          },
        },
        window: {
          addEventListener: (name: string, listener: (event: unknown) => void) => {
            events[name] = listener;
          },
        },
        matchMedia: () => media,
        localStorage: {
          getItem: () => preference,
          setItem: (_key: string, value: string) => {
            preference = value;
          },
        },
        Element: Toggle,
      });
      const assertTheme = (dark: boolean) => assert.deepEqual([...classes], [dark ? 'dark' : 'light']);
      const initialDark = stored ? stored === 'dark' : osDark;
      assertTheme(initialDark);
      events.click({ target: new Toggle() });
      assertTheme(!initialDark);
      assert.equal(preference, initialDark ? 'light' : 'dark');
      media.matches = !osDark;
      media.change?.();
      assertTheme(!initialDark);
      events.storage({ key: 'tulipfarm-theme', newValue: 'light' });
      assertTheme(false);
      events.storage({ key: 'tulipfarm-theme', newValue: null });
      assertTheme(media.matches);
    }
  }
});

test('catalog rejects invalid identities, references, asset bytes and schema pins', async () => {
  const cases: Array<[string, (data: any) => void, RegExp]> = [
    ['catalog/catalog.json', data => data.push(data[0]), /Duplicate package identities/],
    [
      'packages/leave-management/1.0.0/package.json',
      data => {
        data.package.version = '9.0.0';
      },
      /identity or license mismatch/,
    ],
    [
      'packages/leave-management/1.0.0/package.json',
      data => {
        data.outputs[0].resource.key = 'missing';
      },
      /Invalid typed reference/,
    ],
    [
      'packages/leave-management/1.0.0/package.json',
      data => {
        data.assets[0].content += '\nchanged';
      },
      /Asset integrity mismatch/,
    ],
    [
      'packages/leave-management/1.0.0/package.json',
      data => {
        delete data.requires;
      },
      /required/,
    ],
    [
      'catalog/schema-pin.json',
      data => {
        data.sha256 = '0'.repeat(64);
      },
      /Schema cache digest mismatch/,
    ],
  ];
  for (const [path, mutate, message] of cases) {
    const fixture = await mkdtemp(join(tmpdir(), 'tulipfarm-packages-test-'));
    try {
      for (const directory of ['catalog', 'packages']) {
        await cp(join(root, directory), join(fixture, directory), { recursive: true });
      }
      const file = join(fixture, path);
      const data = JSON.parse(await readFile(file, 'utf8'));
      mutate(data);
      await writeFile(file, JSON.stringify(data));
      await assert.rejects(
        execute(process.execPath, [join(root, 'scripts/validate-packages.ts')], { cwd: fixture }),
        (error: Error & { stderr?: string }) => {
          assert.match(error.stderr ?? '', message);
          return true;
        },
      );
    } finally {
      await rm(fixture, { recursive: true });
    }
  }
});
