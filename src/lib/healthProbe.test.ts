import { describe, expect, it } from 'vitest';
import { classifyNotifyProbe } from './healthProbe';

describe('classifyNotifyProbe', () => {
  it('treats 405 from email-dispatch as reachable and healthy', () => {
    expect(classifyNotifyProbe(405).state).toBe('ok');
  });

  it('treats 2xx as healthy', () => {
    expect(classifyNotifyProbe(200).state).toBe('ok');
  });

  it('never treats 401 as healthy (the old false positive)', () => {
    const result = classifyNotifyProbe(401);
    expect(result.state).toBe('fail');
    expect(result.label).toContain('未授权');
  });

  it('treats 403 as failure', () => {
    expect(classifyNotifyProbe(403).state).toBe('fail');
  });

  it('treats 404 (missing function) as failure', () => {
    expect(classifyNotifyProbe(404).state).toBe('fail');
  });

  it('treats 503 (mail not configured) as warning', () => {
    expect(classifyNotifyProbe(503).state).toBe('warn');
  });

  it('treats other 5xx as failure with the status in the label', () => {
    const result = classifyNotifyProbe(500);
    expect(result.state).toBe('fail');
    expect(result.label).toContain('500');
  });

  it('treats a network failure (null) as failure', () => {
    expect(classifyNotifyProbe(null).state).toBe('fail');
  });
});
