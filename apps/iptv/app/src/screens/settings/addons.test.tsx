// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { savedAddons } from '../../addons/saved';
import { urlOf, withAddons, type AddonKit } from '../../addons/testkit';
import { lockNow, unlock } from '../../data/access';
import type { BuildTarget } from '../../contracts';
import { init } from '../../focus';
import { AddonsSection } from './Addons';
import { PREF } from '../../settings/prefs';
import { strings } from '../../features/settings/strings';
import { WEB, harness, renderWith } from './testkit';

beforeAll(() => { init(); });
afterEach(() => { cleanup(); lockNow(); vi.restoreAllMocks(); });
const s = strings.en;
const pause = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = async (id: string) => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); await pause(10); };
const typeUrl = (v: string) => { fireEvent.change(screen.getByTestId('addons-url'), { target: { value: v } }); };

async function open(o: { accepted?: boolean; unlocked?: boolean; target?: BuildTarget; prepare?(kit: AddonKit): Promise<unknown> } = {}) {
  const h = harness(o.target ? { target: o.target } : {});
  const kit = withAddons(h.services, o.accepted === undefined ? {} : { accepted: o.accepted });
  await o.prepare?.(kit);
  const r = renderWith(h, <AddonsSection unlocked={!!o.unlocked} />);
  await pause(10);
  return { h, kit, ...r };
}

describe('Settings → Add-ons', () => {
  it('a first run: says what is supported, asks to accept first, and requests nothing', async () => {
    const { kit } = await open({ accepted: false });
    expect(screen.getByTestId('addons-intro').textContent).toBe(s.addonsIntro);
    expect([screen.queryByTestId('addons-url'), screen.getByTestId('addons-none').textContent]).toEqual([null, s.addonsNone]);
    await click('addons-auto');                          // off until it was accepted
    expect(kit.settings.get(PREF.addonsAuto)).toBeUndefined();
    await click('addons-accept');
    expect([screen.getByTestId('addons-url').getAttribute('type'), kit.requests]).toEqual(['password', []]);
    await click('addons-auto');
    expect(kit.settings.get(PREF.addonsAuto)).toBe(true);
  });

  it('adds with a stremio:// link, shows name and host only, turns off, and removes after a question', async () => {
    const { kit } = await open();
    kit.addons.a = { asked: [] };
    typeUrl(urlOf('a').replace('https:', 'stremio:'));
    await click('addons-add');
    expect(screen.getByTestId('addons-msg').textContent).toBe('Added: Addon a');
    const [a] = savedAddons(kit.settings);
    const panel = screen.getByTestId(`addon-${a!.id}`);
    expect([panel.textContent!.indexOf('Addon aa.example.org'), (screen.getByTestId('addons-url') as HTMLInputElement).value]).toEqual([0, '']);
    expect(document.body.innerHTML).not.toContain('S3cret');
    await click(`addon-${a!.id}-enabled`);
    expect(savedAddons(kit.settings)[0]!.enabled).toBe(false);
    await click(`addon-${a!.id}-remove`);
    await click(`addon-${a!.id}-remove-no`);
    expect(savedAddons(kit.settings)).toHaveLength(1);
    await click(`addon-${a!.id}-remove`);
    await click(`addon-${a!.id}-remove-yes`);
    expect([savedAddons(kit.settings), kit.settings.secrets.has(PREF.addonUrl(a!.id)), screen.queryByTestId(`addon-${a!.id}`)]).toEqual([[], false, null]);
    expect(kit.requests).toEqual([urlOf('a')]);
  });

  it('says why one cannot be added, and keeps what was typed', async () => {
    const { kit } = await open();
    typeUrl('https://a.example.org/S3cret');
    await click('addons-add');
    expect(screen.getByTestId('addons-msg').textContent).toBe('The address of an add-on ends with /manifest.json.');
    expect((screen.getByTestId('addons-url') as HTMLInputElement).value).toBe('https://a.example.org/S3cret');
    typeUrl(urlOf('nowhere'));
    await click('addons-add');
    expect(screen.getByTestId('addons-msg').textContent).toContain('CORS');
    expect(savedAddons(kit.settings)).toEqual([]);
  });

  it.each([['web', 1], ['tizen', 0]] as const)('%s: the configuration address is shown, and opened only by a press', async (id, buttons) => {
    const win = vi.spyOn(window, 'open').mockReturnValue(null);
    const { kit } = await open({ target: { ...WEB, id } });
    kit.addons.c = { asked: [], manifest: { behaviorHints: { configurationRequired: true } } };
    typeUrl(urlOf('c'));
    await click('addons-add');
    expect(screen.getByTestId('addons-configure-url').textContent).toBe('https://c.example.org/S3cretConf/configure');
    expect([savedAddons(kit.settings), win.mock.calls, screen.queryAllByTestId('addons-configure').length]).toEqual([[], [], buttons]);
    if (!buttons) return;
    await click('addons-configure');
    expect(win.mock.calls).toEqual([['https://c.example.org/S3cretConf/configure', '_blank', 'noopener,noreferrer']]);
  });

  it('an adult add-on has no name, host, id or button until the PIN is entered in Settings', async () => {
    const { kit, h, rerender } = await open();
    kit.addons.x = { asked: [], manifest: { behaviorHints: { adult: true } } };
    typeUrl(urlOf('x'));
    await click('addons-add');
    const { id } = savedAddons(kit.settings)[0]!;
    expect(screen.getByTestId('addons-msg').textContent).toBe(s.addonsAddedAdult);
    expect(screen.getByTestId('addon-hidden-0').textContent).toBe(s.addonHidden);
    for (const part of ['Addon x', 'x.example', id]) expect(document.body.innerHTML).not.toContain(part);
    await act(async () => { unlock(); });
    expect(screen.queryByTestId(`addon-${id}`)).toBeNull();
    const { ServicesContext } = await import('../../services');
    rerender(<ServicesContext.Provider value={h.services}><AddonsSection unlocked /></ServicesContext.Provider>);
    expect(screen.getByTestId(`addon-${id}`).textContent).toContain('Addon x');
  });

  it('leaving ends the check; a removal that fails says so', async () => {
    const { kit, unmount, h } = await open({ prepare: (k) => k.install('a') });
    const rt = await h.services.addons!.load();
    vi.spyOn(rt, 'remove').mockRejectedValue(new Error('disk'));
    const { id } = savedAddons(kit.settings)[0]!;
    await click(`addon-${id}-remove`);
    await click(`addon-${id}-remove-yes`);
    expect(screen.getByTestId(`addon-${id}-failed`).textContent).toBe(s.addonsFailed);
    kit.addons.b = { asked: [] };
    typeUrl(urlOf('b'));
    fireEvent.click(screen.getByTestId('addons-add'));
    unmount();
    await pause(60);
    expect(savedAddons(kit.settings).map((y) => y.id)).toEqual([id]);
  });
});
