import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { doctorFindings } from '../src/index.js';

// doctor-vectors.json (contract B23, ADR 0002) is generated from this SDK's doctorFindings
// (scripts/doctor-vectors.mjs) and carried byte for byte by the Android, Flutter, Swift and Unity
// SDKs. A wording change here means: regenerate it and copy it to each of them.
const { vectors } = JSON.parse(readFileSync(new URL('./doctor-vectors.json', import.meta.url), 'utf8'));

describe('doctor-vectors.json', () => {
  it('has a vector for every ADR row', () => expect(vectors.length).toBeGreaterThanOrEqual(40));
  it.each(vectors.map((v: any) => [v.name, v]))('%s', (_name, v: any) => {
    const { file, appId, ...rest } = v.input;
    const report = doctorFindings({
      ...rest,
      appId: appId ?? undefined,
      file: file === null ? undefined : { status: file.status ?? undefined, body: file.body ?? undefined },
    });
    expect(report).toEqual({ ok: v.ok, findings: v.findings });
  });
  // ADR 0002 amendment (10 Dec 2026, S7 item 6, V13 names): a developer without a dashboard account fixes the
  // app's IDs on step 2 of their developer page (book B9, B9f); keys and the link domain are on step 1.
  it('sends app fixes to step 2 of the developer page, and names no retired dashboard screen', () => {
    const fixes = vectors.flatMap((v: any) => v.findings.map((f: any) => [f.id, f.fix] as const));
    const appFixes = fixes.filter(([id]: any) => ['app.none', 'app.missing', 'cert.missing'].includes(id));
    expect(appFixes.length).toBeGreaterThan(5);
    for (const [, fix] of appFixes) expect(fix).toMatch(/step 2 of your developer page or Settings › Your app and website/);
    for (const [, fix] of fixes) expect(fix).not.toMatch(/Dashboard|Get started|Secret keys|Apps & stores|Setup → /);
  });
});
