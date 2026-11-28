import { describe, expect, it } from 'vitest';
import { pickMode, readProbe } from './mode';

describe('pickMode', () => {
  const no = { usedSite: false, choseDevice: false };
  it('keeps the list on the device when the site has no shared list set up', () => {
    expect(pickMode('none', no)).toBe('device');
    expect(pickMode('none', { usedSite: true, choseDevice: false })).toBe('device');
  });
  it('uses the shared list when signed in', () => {
    expect(pickMode('signedIn', no)).toBe('site');
  });
  it('asks for the passphrase when the site has one and nobody is signed in', () => {
    expect(pickMode('signedOut', no)).toBe('signin');
  });
  it('stays on the device for someone who chose that, signed in or not', () => {
    expect(pickMode('signedOut', { usedSite: false, choseDevice: true })).toBe('device');
    expect(pickMode('signedIn', { usedSite: true, choseDevice: true })).toBe('device');
  });
  it('never falls back to the device by itself for someone who has used the shared list here', () => {
    expect(pickMode('unreachable', { usedSite: true, choseDevice: false })).toBe('unreachable');
    expect(pickMode('unreachable', no)).toBe('device');
    expect(pickMode('unreachable', { usedSite: true, choseDevice: true })).toBe('device');
  });
});

describe('readProbe', () => {
  it('reads the site’s answer', () => {
    expect(readProbe(200, { configured: true, signedIn: true })).toBe('signedIn');
    expect(readProbe(200, { configured: true, signedIn: false })).toBe('signedOut');
    expect(readProbe(200, { configured: false, signedIn: false })).toBe('none');
  });
  it('takes anything else to mean there is no site side: a plain page, a missing address', () => {
    expect(readProbe(200, null)).toBe('none');
    expect(readProbe(404, null)).toBe('none');
    expect(readProbe(200, { something: 'else' })).toBe('none');
  });
  it('takes a refusal for now or a broken site as not reachable, not as absent', () => {
    expect(readProbe(429, null)).toBe('unreachable');
    expect(readProbe(500, null)).toBe('unreachable');
    expect(readProbe(503, null)).toBe('unreachable');
  });
});
